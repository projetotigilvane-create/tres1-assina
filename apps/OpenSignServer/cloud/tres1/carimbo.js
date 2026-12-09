// O servidor grava as respostas no PDF guardado. O navegador manda só o que a pessoa preencheu:
// o arquivo, o lugar de cada campo e o que é fixo vêm sempre do documento enviado.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import fontkit from '@pdf-lib/fontkit';
import moment from 'moment';
import { degrees, PDFArray, PDFDict, PDFDocument, PDFName, rgb } from 'pdf-lib';
import sharp from 'sharp';
import { resolveBrandContext } from '../../utils/brandContext.js';
import { dia, erro } from './base.js';
import { SeloGovbr } from './govbr.js';

const IMAGENS = ['signature', 'stamp', 'initials', 'image', 'draw'];
const TEXTOS = ['text', 'text input', 'cells', 'name', 'company', 'job title', 'date', 'email'];
const VARIAS_LINHAS = ['text', 'text input'];
const ESCOLHAS = ['dropdown', 'radio button'];
const TAMANHOS = {
  checkbox: [15, 19], cells: [112, 22], dropdown: [120, 22], initials: [50, 50], date: [100, 20],
  image: [70, 70], 'radio button': [5, 10], 'text input': [150, 19], text: [150, 19], name: [150, 19],
  company: [150, 19], 'job title': [150, 19], email: [150, 19],
};
const CORES = { red: rgb(1, 0, 0), blue: rgb(0, 0, 1), yellow: rgb(0.9, 1, 0) };
const vazio = v => v === null || v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);
const invalido = () => erro('Um dos campos foi preenchido de um jeito que não reconhecemos. Recarregue a página e tente de novo.');

// Figura do navegador: aceita só PNG ou JPEG de verdade e regrava em PNG.
async function figura(v) {
  const m = /^data:image\/(?:png|jpe?g);base64,([A-Za-z0-9+/=]+)$/.exec(typeof v === 'string' ? v : '');
  if (!m || m[1].length > 8e6) throw invalido();
  try {
    const lida = sharp(Buffer.from(m[1], 'base64'), { limitInputPixels: 25e6 });
    if (!['png', 'jpeg'].includes((await lida.metadata()).format)) throw invalido();
    return await lida.resize({ width: 600, height: 600, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
  } catch {
    throw invalido();
  }
}

// Largura de cada letra, guardada: medir a linha inteira a cada letra travaria o servidor.
const bytesDaFonte = fs.readFileSync(new URL('../../font/Tinos-Regular.ttf', import.meta.url));
const letras = fontkit.create(bytesDaFonte);
const larguras = new Map();
const larguraDe = letra => {
  if (!larguras.has(letra)) {
    const total = [...letra].reduce((n, l) => n + letras.glyphForCodePoint(l.codePointAt(0)).advanceWidth, 0);
    if (larguras.size > 5000) larguras.clear();
    larguras.set(letra, total / letras.unitsPerEm);
  }
  return larguras.get(letra);
};
const medir = (texto, tam) => [...texto].reduce((n, l) => n + larguraDe(l), 0) * tam;

// Quem assina só escreve dentro do próprio campo: a letra diminui até caber, e o que não cabe é recusado.
function ajustar(campo, texto) {
  const [largura, altura] = medidas(campo);
  for (let tam = Number.parseInt(campo.options?.fontSize) || 12; tam >= 6; tam--) {
    const passo = tam * 1.15;
    if (quebrar(texto, largura, tam).length * passo <= Math.max(altura, passo) + 2) return { tam, passo };
  }
  throw erro('Um dos textos não cabe no campo. Escreva um texto menor.');
}

async function valorDe(campo, resposta, figuras) {
  const o = campo.options || {};
  const guardado = vazio(o.response) ? o.defaultValue : o.response;
  // Campo travado por quem enviou: o que veio no documento vale mais que o navegador.
  const v = o.isReadOnly || resposta === undefined || resposta === null ? guardado : resposta;
  if (campo.type === 'checkbox') {
    const marcados = vazio(v) ? [] : v;
    const total = o.values?.length || 0;
    if (!Array.isArray(marcados) || marcados.some(n => !Number.isInteger(n) || n < 0 || n >= total)) throw invalido();
    const unicos = [...new Set(marcados)];
    const minimo = Number.parseInt(o.validation?.minRequiredCount) || 0;
    const maximo = Number.parseInt(o.validation?.maxRequiredCount) || 0;
    if (!o.isReadOnly && (unicos.length < minimo || (maximo && unicos.length > maximo))) {
      throw erro('Confira as caixas de marcar: falta marcar alguma ou há marcadas a mais.');
    }
    return unicos;
  }
  const obrigatorio = campo.type === 'signature' || !campo.type || (o.status === 'required' && !o.isReadOnly);
  if (vazio(v)) {
    if (obrigatorio) throw erro('Falta preencher um campo obrigatório.');
    return;
  }
  if (!campo.type || IMAGENS.includes(campo.type)) {
    // Selo do gov.br: só o servidor cria este valor; o que vem do navegador é sempre texto.
    if (v instanceof SeloGovbr) return v;
    // A mesma rubrica em várias páginas é uma figura só.
    if (!figuras.has(v)) {
      if (figuras.size >= 20) throw erro('São permitidas até 20 figuras diferentes.');
      figuras.set(v, await figura(v));
    }
    return figuras.get(v);
  }
  if (!['string', 'number'].includes(typeof v) || String(v).length > 5000) throw invalido();
  if (ESCOLHAS.includes(campo.type)) {
    if (!o.values?.includes(v)) throw invalido();
    return v;
  }
  if (!TEXTOS.includes(campo.type)) throw invalido();
  if (campo.type === 'date' && v === 'today') return hoje(o.validation?.format);
  const texto = String(v).replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ');
  return VARIAS_LINHAS.includes(campo.type) ? texto : texto.replaceAll('\n', ' ');
}

const FORMATOS = { 'MM/dd/yyyy': 'L', 'MMMM dd, yyyy': 'LL' };
const hoje = formato =>
  moment(dia()).format(FORMATOS[formato] || (formato || 'dd/MM/yyyy').replace('dd', 'DD').replace('yyyy', 'YYYY'));

// Confere tudo antes de registrar a assinatura. `paginas` é [{ pageNumber, pos: [campo] }].
export async function conferirCampos(paginas, respostas) {
  if (!Array.isArray(respostas) || respostas.length > 2000) {
    throw erro('O sistema foi atualizado. Recarregue a página e assine de novo.');
  }
  const chave = (pagina, campo) => `${pagina}|${campo}`;
  const dadas = new Map(respostas.map(r => [chave(r?.pagina, r?.campo), r?.valor]));
  const prontos = [];
  const figuras = new Map();
  for (const p of paginas || []) {
    for (const campo of p.pos || []) {
      const resposta = dadas.get(chave(p.pageNumber, campo.key));
      const valor = await valorDe(campo, resposta, figuras);
      if (valor === undefined) continue;
      const o = campo.options || {};
      const doRemetente =
        o.isReadOnly || vazio(resposta) || String(resposta) === String((vazio(o.response) ? o.defaultValue : o.response) ?? '');
      const livre = TEXTOS.includes(campo.type) && campo.type !== 'cells' && !doRemetente;
      prontos.push({ pagina: p.pageNumber, campo, valor, letra: livre ? ajustar(campo, valor) : undefined });
    }
  }
  const assinatura = prontos.find(x => x.campo.type === 'signature' || !x.campo.type)?.valor;
  return { prontos, assinatura: Buffer.isBuffer(assinatura) ? assinatura.toString('base64') : '' };
}

// Do canto de cima da página, como na tela, para as medidas do PDF (também em página girada).
function lugar(pagina, x, y, altura) {
  const c = pagina.getCropBox();
  const [L, A] = [c.width, c.height + c.y];
  const giro = ((pagina.getRotation().angle % 360) + 360) % 360;
  const base = (giro % 180 ? L : A) - (y + altura);
  const [px, py] = { 90: [L - base, x], 180: [L - x, A - base], 270: [base, A - x] }[giro] || [x, base];
  return { x: px, y: py, rotate: pagina.getRotation() };
}

function quebrar(texto, largura, tam) {
  return texto.split('\n').flatMap(paragrafo => {
    const linhas = [''];
    let usado = 0;
    const nova = () => {
      linhas.push('');
      usado = 0;
    };
    const por = (t, l) => {
      linhas[linhas.length - 1] += t;
      usado += l;
    };
    const espaco = medir(' ', tam);
    for (const [i, palavra] of paragrafo.split(' ').entries()) {
      const l = medir(palavra, tam);
      if (i && linhas.at(-1) && usado + espaco + l <= largura) {
        por(` ${palavra}`, espaco + l);
        continue;
      }
      if (linhas.at(-1)) nova();
      if (l <= largura) {
        por(palavra, l);
        continue;
      }
      for (const letra of palavra) {
        const n = medir(letra, tam);
        if (usado && usado + n > largura) nova();
        por(letra, n);
      }
    }
    return linhas;
  });
}

// Documentos antigos preparados no celular guardam as medidas na escala da tela.
const escalaDe = campo => (campo.isMobile && campo.scale ? campo.scale : 1);
function medidas(campo) {
  const [largura, altura] = TAMANHOS[campo.type] || [150, 60];
  const vezes = campo.IsResize ? 1 : escalaDe(campo);
  return [(campo.Width || largura) * vezes, (campo.Height || altura) * vezes];
}

async function desenhar(pdf, fonte, figuras, { pagina: numero, campo, valor, letra: ajuste }) {
  const pagina = pdf.getPages()[numero - 1];
  if (!pagina) throw new Error(`página ${numero} não existe`);
  const form = pdf.getForm();
  const o = campo.options || {};
  const escala = escalaDe(campo);
  const [largura, altura] = medidas(campo);
  let x = campo.xPosition * escala;
  let y = campo.yPosition * escala;
  const tam = ajuste?.tam || Number.parseInt(o.fontSize) || 12;
  const cor = CORES[o.fontColor] || rgb(0, 0, 0);
  const escrever = (t, tx, ty) =>
    t && pagina.drawText(t, { ...lugar(pagina, tx, ty, tam), font: fonte, size: tam, color: cor });

  if (TEXTOS.includes(campo.type)) {
    y += escala === 1 ? 2 : -4;
    if (campo.type === 'cells') {
      const casas = o.cellCount || valor.length || 1;
      const casa = largura / casas;
      [...valor].slice(0, casas).forEach((letra, i) =>
        escrever(letra, x + casa * i + (casa - fonte.widthOfTextAtSize(letra, tam)) / 2, y)
      );
    } else {
      const passo = ajuste?.passo || tam * 1.5;
      quebrar(valor, largura, tam).forEach((linha, i) => escrever(linha, x, y + i * passo));
    }
    return;
  }

  if (campo.type === 'checkbox' || campo.type === 'radio button') {
    const caixa = campo.type === 'checkbox';
    const lado = caixa ? tam - 1 : tam;
    const vao = tam + (caixa ? 3.4 : 3);
    const grupo = caixa ? null : form.createRadioGroup(`radio${randomUUID()}`);
    x += caixa ? 0 : 2;
    y += caixa ? 2 : 3;
    (o.values || []).forEach((opcao, i) => {
      if (!o.isHideLabel) escrever(opcao, x + vao, y - (caixa ? 3 : 2));
      const onde = { ...lugar(pagina, x, y, lado), width: lado, height: lado };
      if (caixa) {
        const c = form.createCheckBox(`checkbox${randomUUID()}`);
        c.addToPage(pagina, onde);
        if (valor.includes(i)) c.check();
      } else grupo.addOptionToPage(opcao, pagina, onde);
      if (o.layout === 'horizontal') {
        x += lado + vao + (o.isHideLabel ? (caixa ? -5 : -6) : fonte.widthOfTextAtSize(opcao, tam));
      } else y += tam + (caixa ? 5.5 : 5);
    });
    grupo?.select(valor);
    return;
  }

  if (campo.type === 'dropdown') {
    const lista = form.createDropdown(`dropdown${randomUUID()}`);
    lista.addOptions(o.values);
    lista.select(valor);
    lista.acroField.setDefaultAppearance(`/Helv ${tam} Tf 0 g`);
    lista.setFontSize(tam);
    lista.defaultUpdateAppearances(fonte);
    lista.addToPage(pagina, { ...lugar(pagina, x, y, altura), width: largura, height: altura, font: fonte, textColor: cor });
    return;
  }

  if (valor instanceof SeloGovbr) {
    desenharSelo(pagina, fonte, valor.linhas, x, y, largura, altura);
    return;
  }

  const giro = o.rotation || 0;
  const deitada = giro === 90 || giro === 270;
  const [vl, va] = deitada ? [altura, largura] : [largura, altura];
  const onde = lugar(pagina, x, y, va);
  if (giro === 90) onde.y += va;
  if (giro === 180) {
    onde.x += vl;
    onde.y += va;
  }
  if (giro === 270) onde.x += vl;
  if (giro) onde.rotate = degrees(onde.rotate.angle - giro);
  if (!figuras.has(valor)) figuras.set(valor, await pdf.embedPng(valor));
  pagina.drawImage(figuras.get(valor), { ...onde, width: largura, height: altura });
}

// Caixa com quem assinou pelo gov.br, no lugar da assinatura desenhada.
function desenharSelo(pagina, fonte, linhas, x, y, largura, altura) {
  const azul = rgb(0.08, 0.2, 0.42);
  pagina.drawRectangle({ ...lugar(pagina, x, y, altura), width: largura, height: altura, borderColor: azul, borderWidth: 0.8 });
  let tam = Math.min(10, (altura - 4) / (linhas.length * 1.2));
  while (tam > 3 && Math.max(...linhas.map(l => fonte.widthOfTextAtSize(l, tam))) > largura - 6) tam -= 0.25;
  const passo = tam * 1.2;
  const topo = y + Math.max(2, (altura - passo * linhas.length) / 2);
  linhas.forEach((l, i) =>
    pagina.drawText(l, { ...lugar(pagina, x + 3, topo + i * passo, tam), font: fonte, size: tam, color: azul })
  );
}

// Campos de formulário viram desenho fixo: ninguém edita depois.
function fixar(pdf) {
  pdf.getForm().flatten();
  for (const pagina of pdf.getPages()) {
    const notas = pagina.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!notas) continue;
    const ficam = notas.asArray().filter(ref => {
      const nota = pdf.context.lookup(ref);
      return nota && !(nota instanceof PDFDict && nota.get(PDFName.of('Subtype'))?.toString() === '/Widget');
    });
    if (ficam.length) pagina.node.set(PDFName.of('Annots'), pdf.context.obj(ficam));
    else pagina.node.delete(PDFName.of('Annots'));
  }
  pdf.catalog.delete(PDFName.of('AcroForm'));
}

// `codigo` é o número do documento, escrito no alto das páginas na primeira assinatura.
// `anexo` (gov.br): o PDF assinado no governo vai dentro do documento, como arquivo anexado.
export async function carimbar(original, prontos, codigo, anexo) {
  const pdf = await PDFDocument.load(original);
  pdf.registerFontkit(fontkit);
  const fonte = await pdf.embedFont(bytesDaFonte, { subset: true });
  if (codigo) {
    const texto = `${resolveBrandContext({}).productName}, documento ${codigo}`;
    for (const p of pdf.getPages()) {
      p.drawText(texto, { ...lugar(p, 10, 5, 10), font: fonte, size: 10, color: rgb(0.5, 0.5, 0.5) });
    }
  }
  const figuras = new Map();
  for (const item of prontos) await desenhar(pdf, fonte, figuras, item);
  fixar(pdf);
  if (anexo) {
    await pdf.attach(anexo.bytes, anexo.nome, {
      mimeType: 'application/pdf',
      description: anexo.descricao,
      creationDate: new Date(),
      modificationDate: new Date(),
    });
  }
  return Buffer.from(await pdf.save({ useObjectStreams: false }));
}
