// Assinatura feita no gov.br (ou com certificado ICP-Brasil) e devolvida aqui.
// A pessoa baixa o PDF do Tres1, assina no site do governo e envia o arquivo assinado.
// Conferimos três coisas antes de aceitar:
//   1. é o mesmo arquivo que ela baixou, byte a byte, com a assinatura acrescentada no fim;
//   2. a assinatura digital cobre o arquivo inteiro e confere matematicamente;
//   3. o certificado de quem assinou vem do gov.br ou da ICP-Brasil (raízes oficiais do ITI).
// Só usa o crypto do próprio Node. Revogação (lista de certificados cancelados) não é consultada.
import fs from 'node:fs';
import { X509Certificate, createHash, verify, constants } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { erro } from './base.js';

// ---------- leitor de DER (só o necessário para o CMS de um PDF assinado) ----------
function tlv(buf, pos) {
  const inicio = pos;
  const tag = buf[pos++];
  if ((tag & 0x1f) === 0x1f) throw new Error('tag longa');
  let tam = buf[pos++];
  if (tam === 0x80) throw new Error('tamanho indefinido');
  if (tam & 0x80) {
    const n = tam & 0x7f;
    if (n > 4) throw new Error('tamanho grande demais');
    tam = 0;
    for (let i = 0; i < n; i++) tam = tam * 256 + buf[pos++];
  }
  const fim = pos + tam;
  if (fim > buf.length) throw new Error('fora do arquivo');
  return { tag, inicio, corpo: pos, fim, cru: buf.subarray(inicio, fim), valor: buf.subarray(pos, fim) };
}
function filhos(buf, no) {
  const lista = [];
  for (let p = no.corpo; p < no.fim; ) {
    const f = tlv(buf, p);
    lista.push(f);
    p = f.fim;
  }
  return lista;
}
function oid(valor) {
  const partes = [Math.floor(valor[0] / 40), valor[0] % 40];
  let n = 0;
  for (let i = 1; i < valor.length; i++) {
    n = n * 128 + (valor[i] & 0x7f);
    if (!(valor[i] & 0x80)) {
      partes.push(n);
      n = 0;
    }
  }
  return partes.join('.');
}

const RESUMOS = {
  '2.16.840.1.101.3.4.2.1': 'sha256',
  '2.16.840.1.101.3.4.2.2': 'sha384',
  '2.16.840.1.101.3.4.2.3': 'sha512',
};
const MESSAGE_DIGEST = '1.2.840.113549.1.9.4';
const SIGNING_TIME = '1.2.840.113549.1.9.5';
const RSA_PSS = '1.2.840.113549.1.1.10';

// ---------- raízes confiáveis ----------
const PASTA = new URL('./raizes/', import.meta.url);
const blocos = texto => texto.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
// O tipo (gov.br ou ICP-Brasil) vem do arquivo de onde a raiz saiu, não do nome dela.
const tipoDoArquivo = n => (n.startsWith('govbr') ? 'gov.br' : 'ICP-Brasil');
const lerPem = (texto, tipo) => blocos(texto).map(p => Object.assign(new X509Certificate(p), { tipo }));

function separar(todos) {
  // Algumas raízes usam curvas que o Node não lê (ICP-Brasil v7): ficam de fora, com aviso.
  const legiveis = todos.filter(c => {
    try {
      return Boolean(c.publicKey);
    } catch {
      console.warn('gov.br: raiz sem leitura neste servidor:', c.subject.split(/\n/).pop());
      return false;
    }
  });
  const raizes = legiveis.filter(c => c.ca && c.issuer === c.subject && c.verify(c.publicKey));
  return { raizes, intermediarios: legiveis.filter(c => c.ca && !raizes.includes(c)) };
}
let oficiais;
const deOficio = () =>
  (oficiais ??= fs
    .readdirSync(PASTA)
    .filter(n => n.endsWith('.pem'))
    .flatMap(n => lerPem(fs.readFileSync(new URL(n, PASTA), 'utf8'), tipoDoArquivo(n))));

// Raiz de mentira dos testes automáticos: só quando o endereço público é este computador.
// Nunca vale na nuvem nem no teste aberto pelo túnel (que também apaga a variável).
function deTeste() {
  const arquivo = process.env.TRES1_RAIZ_TESTE;
  if (!arquivo) return [];
  try {
    const onde = new URL(process.env.PUBLIC_URL || process.env.SERVER_URL || 'https://nuvem').hostname;
    if (!['localhost', '127.0.0.1'].includes(onde) || process.env.RENDER) return [];
    return lerPem(fs.readFileSync(arquivo, 'utf8'), 'gov.br');
  } catch {
    return [];
  }
}
const confiaveis = () => separar([...deOficio(), ...deTeste()]);

function cadeia(assinante, doCms, quando) {
  const { raizes, intermediarios } = confiaveis();
  const pool = [...doCms, ...intermediarios];
  const valido = c => new Date(c.validFrom) <= quando && quando <= new Date(c.validTo);
  let atual = assinante;
  const caminho = [atual];
  for (let passo = 0; passo < 8; passo++) {
    if (!valido(atual)) return null;
    const raiz = raizes.find(r => atual.checkIssued(r) && atual.verify(r.publicKey));
    if (raiz) return valido(raiz) ? [...caminho, raiz] : null;
    const acima = pool.find(c => c !== atual && c.ca && atual.checkIssued(c) && atual.verify(c.publicKey));
    if (!acima || caminho.includes(acima)) return null;
    caminho.push(acima);
    atual = acima;
  }
  return null;
}

const campoDe = (texto, nome) => new RegExp(`(?:^|\\n)${nome}=([^\\n]+)`).exec(texto || '')?.[1]?.trim();
const mascararCpf = cpf => `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`;

function quemAssinou(cert, caminho) {
  const cn = campoDe(cert.subject, 'CN') || '';
  const [nome, numero] = cn.split(':');
  const cpf = /^\d{11}$/.test(numero || '') ? mascararCpf(numero) : '';
  const tipo = caminho.at(-1).tipo || 'ICP-Brasil';
  return { nome: nome.trim(), cpf, tipo, emissor: campoDe(cert.issuer, 'CN') || '' };
}

// Confere uma assinatura (/ByteRange + /Contents) do PDF. Devolve quem assinou ou null.
const MAX_BURACO = 128 * 1024; // o espaço da assinatura (/Contents) não passa disso
const SERVIDOR_TLS = '1.3.6.1.5.5.7.3.1';
function conferirUma(pdf, faixa, inicioDoAcrescimo) {
  const [a, b, c, d] = faixa;
  if (a !== 0 || b < inicioDoAcrescimo || c <= b || c - b > MAX_BURACO || d < 0 || c + d !== pdf.length) return null;
  const hex = pdf.subarray(b, c).toString('latin1').replace(/^</, '').replace(/>$/, '').replace(/\s+/g, '');
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2) return null;
  const der = Buffer.from(hex, 'hex');
  const info = tlv(der, 0);
  const [tipo, explicito] = filhos(der, info);
  if (oid(tipo.valor) !== '1.2.840.113549.1.7.2' || !explicito) return null;
  const signedData = filhos(der, filhos(der, explicito)[0]);
  const certs = signedData
    .filter(n => n.tag === 0xa0)
    .flatMap(n => filhos(der, n))
    .filter(n => n.tag === 0x30)
    .map(n => {
      try {
        return new X509Certificate(n.cru);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  const signerInfos = signedData.at(-1);
  if (signerInfos.tag !== 0x31 || certs.length > 20) return null;
  const assinantes = filhos(der, signerInfos);
  if (!assinantes.length || assinantes.length > 2) return null;

  const resumos = new Map();
  const resumoDe = alg => {
    if (!resumos.has(alg)) resumos.set(alg, createHash(alg).update(pdf.subarray(a, a + b)).update(pdf.subarray(c, c + d)).digest());
    return resumos.get(alg);
  };
  for (const si of assinantes) {
    const partes = filhos(der, si);
    const algResumo = RESUMOS[oid(filhos(der, partes[2])[0].valor)];
    const atributos = partes.find(p => p.tag === 0xa0);
    const iAtributos = partes.indexOf(atributos);
    if (!algResumo || !atributos) continue;
    const algAssinatura = oid(filhos(der, partes[iAtributos + 1])[0].valor);
    const assinatura = partes[iAtributos + 2].valor;
    let resumoDeclarado;
    let quando;
    for (const at of filhos(der, atributos)) {
      const [tipoAt, valores] = filhos(der, at);
      const primeiro = filhos(der, valores)[0];
      if (oid(tipoAt.valor) === MESSAGE_DIGEST) resumoDeclarado = primeiro.valor;
      if (oid(tipoAt.valor) === SIGNING_TIME) {
        const t = primeiro.valor.toString('latin1');
        const m = /^(\d{2,4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(t);
        if (m) quando = new Date(Date.UTC(m[1].length === 2 ? 2000 + Number(m[1]) : Number(m[1]), m[2] - 1, m[3], m[4], m[5], m[6]));
      }
    }
    if (!resumoDeclarado?.equals(resumoDe(algResumo))) continue;
    // A data vem de quem assinou: só vale se for de agora (até 1 dia de diferença).
    if (quando && Math.abs(Date.now() - quando.getTime()) > 86400e3) return { dataRuim: true };
    // A assinatura é sobre os atributos com a marca de SET (0x31), não a [0] do envelope.
    const assinado = Buffer.from(atributos.cru);
    assinado[0] = 0x31;
    const pss = algAssinatura === RSA_PSS;
    for (const cert of certs) {
      const chave = pss
        ? { key: cert.publicKey, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_AUTO }
        : cert.publicKey;
      let confere = false;
      try {
        confere = verify(algResumo, assinado, chave, assinatura);
      } catch {
        confere = false;
      }
      if (!confere) continue;
      // Certificado de pessoa: não pode ser de AC nem só de site/servidor.
      const usos = cert.keyUsage || [];
      if (cert.ca || (usos.length && usos.every(u => u === SERVIDOR_TLS))) return { semCadeia: true };
      // Validade conferida no relógio do servidor, não na data que veio no arquivo.
      const caminho = cadeia(cert, certs, new Date());
      if (!caminho) return { semCadeia: true, nome: campoDe(cert.subject, 'CN') || '' };
      return { ...quemAssinou(cert, caminho), quando: new Date() };
    }
  }
  return null;
}

// `original` é o PDF que a pessoa baixou; `enviado`, o que voltou do gov.br.
export function conferirGovbr(original, enviado) {
  if (!Buffer.isBuffer(enviado) || enviado.subarray(0, 5).toString('latin1') !== '%PDF-') {
    throw erro('O arquivo enviado não é um PDF.');
  }
  if (enviado.length <= original.length || !enviado.subarray(0, original.length).equals(original)) {
    throw erro(
      'Este PDF não é o documento baixado aqui, ou foi alterado. Baixe o documento de novo pelo botão "Baixar o documento", assine no gov.br e envie o arquivo que o gov.br devolver, sem abrir nem salvar em outro programa.'
    );
  }
  // Só olhamos o que foi acrescentado ao documento: no máximo 2 revisões e 2 assinaturas.
  const acrescimo = enviado.subarray(original.length).toString('latin1');
  const faixas = [...acrescimo.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)].map(m =>
    m.slice(1, 5).map(Number)
  );
  if (!faixas.length) throw erro('Não encontramos assinatura digital neste PDF. Assine no gov.br e envie o arquivo que ele devolver.');
  if (faixas.length > 2 || (acrescimo.match(/%%EOF/g) || []).length > 2) {
    throw erro('Este PDF foi alterado além da assinatura do gov.br. Baixe o documento de novo e assine sem outras mudanças.');
  }
  // A última assinatura precisa cobrir o arquivo até o fim: nada acrescentado depois dela.
  const ultima = faixas.find(([, , c, d]) => c + d === enviado.length);
  if (!ultima) throw erro('Este PDF foi alterado depois de assinado. Envie o arquivo exatamente como o gov.br devolveu.');
  let r = null;
  try {
    r = conferirUma(enviado, ultima, original.length);
  } catch {
    r = null;
  }
  if (r?.dataRuim) throw erro('A data desta assinatura não é de agora. Assine de novo no gov.br e envie o arquivo em seguida.');
  if (r?.semCadeia) {
    throw erro('A assinatura deste PDF não é do gov.br nem de um certificado ICP-Brasil de pessoa que conseguimos conferir.');
  }
  if (!r) throw erro('A assinatura digital deste PDF não confere. Assine de novo no gov.br e envie o arquivo devolvido.');
  return r;
}

// O acréscimo do gov.br pode pôr o campo e a figura da assinatura, mas não mudar o que a página mostra.
export async function conferirPaginas(original, enviado) {
  const lib = await import('pdf-lib');
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFRef, PDFRawStream, PDFStream, PDFObjectParser } = lib;
  const mudou = () =>
    erro('Este PDF foi alterado além da assinatura do gov.br. Baixe o documento de novo e assine sem outras mudanças.');
  const antes = await PDFDocument.load(original, { updateMetadata: false });
  const ler = texto => {
    try {
      return PDFObjectParser.forBytes(Buffer.from(texto, 'latin1'), antes.context).parseObject();
    } catch {
      return null;
    }
  };
  const nome = (d, k) => (d instanceof PDFDict ? String(d.get(PDFName.of(k)) || '') : '');
  const ANOTACOES = /^\/(Text|Link|FreeText|Line|Square|Circle|Polygon|PolyLine|Highlight|Underline|Squiggly|StrikeOut|Stamp|Caret|Ink|Popup|FileAttachment|Sound|Movie|Screen|PrinterMark|TrapNet|Watermark|3D|Redact|RichMedia|Projection)$/;
  const paginas = new Map(antes.getPages().map(p => [p.ref.objectNumber, p.node]));
  const permitidos = new Set();
  const guardar = v => v instanceof PDFRef && permitidos.add(v.objectNumber);
  for (const p of paginas.values()) guardar(p.get(PDFName.of('Annots')));
  const formulario = antes.catalog.get(PDFName.of('AcroForm'));
  guardar(formulario);
  const form = formulario instanceof PDFRef ? antes.context.lookup(formulario) : formulario;
  if (form instanceof PDFDict) guardar(form.get(PDFName.of('Fields')));
  guardar(antes.context.trailerInfo.Info);
  for (const { num, texto } of objetosAcrescentados(enviado.subarray(original.length))) {
    const novo = ler(texto);
    // Anotação nova só pode ser o campo da assinatura (Widget).
    if (nome(novo, 'Type') === '/Annot' && nome(novo, 'Subtype') !== '/Widget') throw mudou();
    if (ANOTACOES.test(nome(novo, 'Subtype'))) throw mudou();
    const antigo = antes.context.lookup(PDFRef.of(num, 0));
    if (!antigo) continue; // objeto novo
    if (antigo instanceof PDFRawStream || antigo instanceof PDFStream) throw mudou(); // conteúdo trocado
    const pagina = paginas.get(num);
    if (pagina) {
      // A página pode ganhar o campo (/Annots); o resto tem de ser igual ao de antes.
      if (!(novo instanceof PDFDict)) throw mudou();
      const chaves = new Set([...pagina.keys(), ...novo.keys()].map(String));
      chaves.delete('/Annots');
      for (const k of chaves) {
        const a = pagina.get(PDFName.of(k.slice(1)));
        const b = novo.get(PDFName.of(k.slice(1)));
        if (String(a ?? '').replace(/\s+/g, ' ') !== String(b ?? '').replace(/\s+/g, ' ')) throw mudou();
      }
      continue;
    }
    // Fora das páginas, só o que uma assinatura precisa: catálogo (só o formulário), formulário,
    // lista de campos, lista de anotações de uma página, dados do documento e campos que já existiam.
    if (permitidos.has(num)) continue;
    if (!(antigo instanceof PDFDict)) throw mudou();
    if (nome(antigo, 'Type') === '/Catalog') {
      if (!(novo instanceof PDFDict)) throw mudou();
      const livres = new Set(['/AcroForm', '/Perms', '/DSS', '/Extensions', '/Metadata']);
      const chaves = new Set([...antigo.keys(), ...novo.keys()].map(String));
      for (const k of chaves) {
        if (livres.has(k)) continue;
        if (String(antigo.get(PDFName.of(k.slice(1))) ?? '') !== String(novo.get(PDFName.of(k.slice(1))) ?? '')) throw mudou();
      }
      continue;
    }
    // Um campo que já existia pode ser preenchido.
    const ehCampo = d => d instanceof PDFDict && (nome(d, 'Subtype') === '/Widget' || d.get(PDFName.of('FT')));
    if (ehCampo(antigo) && ehCampo(novo)) continue;
    throw mudou();
  }
}

// Lê os objetos escritos no acréscimo, inclusive os guardados compactados (/ObjStm).
function objetosAcrescentados(bytes) {
  const texto = bytes.toString('latin1');
  const lista = [];
  const re = /(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj/g;
  let m;
  while ((m = re.exec(texto)) && lista.length < 5000) {
    const num = Number(m[1]);
    const corpo = m[2];
    lista.push({ num, texto: corpo.split(/\bstream\r?\n/)[0] });
    if (/\/Type\s*\/ObjStm\b/.test(corpo)) {
      const inicio = m.index + m[0].indexOf('stream') + 'stream'.length;
      const dados = bytes.subarray(inicio + (texto[inicio] === '\r' ? 2 : 1), m.index + m[0].lastIndexOf('endstream'));
      let cru;
      try {
        cru = /FlateDecode/.test(corpo) ? inflateSync(dados, { maxOutputLength: 20e6 }) : dados;
      } catch {
        throw erro('Não conseguimos ler este PDF. Envie o arquivo exatamente como o gov.br devolveu.');
      }
      const n = Number(/\/N\s+(\d+)/.exec(corpo)?.[1] || 0);
      const primeiro = Number(/\/First\s+(\d+)/.exec(corpo)?.[1] || 0);
      const cab = cru.subarray(0, primeiro).toString('latin1').trim().split(/\s+/).map(Number);
      for (let i = 0; i < Math.min(n, 5000); i++) {
        const de = primeiro + cab[i * 2 + 1];
        const ate = i + 1 < n ? primeiro + cab[i * 2 + 3] : cru.length;
        lista.push({ num: cab[i * 2], texto: cru.subarray(de, ate).toString('latin1') });
      }
    }
  }
  return lista;
}

// O primeiro nome do certificado tem de ser o da pessoa cadastrada para assinar.
const normalizar = t =>
  String(t || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
export const mesmaPessoa = (doCertificado, cadastrado) => {
  const doc = normalizar(doCertificado);
  const cad = normalizar(cadastrado);
  if (!doc.length || !cad.length || doc[0] !== cad[0]) return false;
  // Com sobrenome cadastrado, o último sobrenome também precisa estar no certificado.
  const ultimo = cad.filter(p => p.length > 2).slice(1).pop();
  return !ultimo || doc.includes(ultimo);
};

// Valor especial dos campos de assinatura: só o servidor cria (o navegador não consegue).
export class SeloGovbr {
  constructor(quem, data) {
    this.linhas = [
      quem.tipo === 'gov.br' ? 'Assinado com gov.br' : 'Assinado com certificado ICP-Brasil',
      quem.nome,
      quem.cpf && `CPF ${quem.cpf}`,
      data,
    ].filter(Boolean);
  }
}

export const descreverGovbr = (quem, hash) =>
  [
    `${quem.tipo === 'gov.br' ? 'Assinatura gov.br' : 'Certificado ICP-Brasil'} de ${quem.nome}`,
    quem.cpf && `CPF ${quem.cpf}`,
    quem.emissor && `emitido por ${quem.emissor}`,
    `SHA-256 do PDF assinado no governo: ${hash}`,
  ]
    .filter(Boolean)
    .join(', ');
