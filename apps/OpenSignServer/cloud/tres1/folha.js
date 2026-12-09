// Folha de provas: vai no fim do PDF assinado e também como arquivo separado.
import fs from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb } from 'pdf-lib';
import { rogoDaFolha } from './rogo.js';
import { duracao, EVENTOS, temposDe, trilhaDe, trilhaIntacta } from './trilha.js';

const ler = c => fs.readFileSync(new URL(`../../${c}`, import.meta.url));
const AZUL = rgb(0.08, 0.2, 0.42);
const CINZA = rgb(0.3, 0.36, 0.46);
const TINTA = rgb(0.1, 0.12, 0.16);
const [L, A, M] = [595, 842, 45];

export const dataHora = d => {
  const v = d?.iso || d;
  if (!v) return '';
  const [dia, hora] = new Date(v)
    .toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', hour12: false })
    .split(', ');
  return `${dia} às ${hora}`;
};
const aparelho = ua => {
  if (!ua) return '';
  const nome = [['Edg/', 'Edge'], ['OPR/', 'Opera'], ['Firefox/', 'Firefox'], ['CriOS/', 'Chrome'], ['Chrome/', 'Chrome'], ['Safari/', 'Safari']].find(([k]) => ua.includes(k))?.[1];
  const onde = [['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Android', 'Android'], ['Windows', 'Windows'], ['Mac OS', 'Mac'], ['Linux', 'Linux']].find(([k]) => ua.includes(k))?.[1];
  return [nome, onde].filter(Boolean).join(' em ') || ua.slice(0, 60);
};

// `docDetails` é o documento com Signers, ExtUserPtr e AuditTrail.
export default async function gerarFolha(docDetails) {
  const trilha = await trilhaDe(docDetails.objectId);
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const fonte = await pdf.embedFont(ler('font/Tinos-Regular.ttf'), { subset: true });
  const logo = await pdf.embedPng(ler('images/logo.png'));
  let pag, y;
  const nova = () => {
    pag = pdf.addPage([L, A]);
    y = A - M;
  };
  const cabe = h => y - h < M + 20 && nova();
  // Quebra também palavras maiores que a linha, como os códigos SHA-256.
  const quebrar = (texto, largura, tam) => {
    const linhas = [''];
    for (const palavra of String(texto ?? '').split(/\s+/)) {
      const junto = `${linhas.at(-1)} ${palavra}`.trim();
      if (fonte.widthOfTextAtSize(junto, tam) <= largura) {
        linhas[linhas.length - 1] = junto;
        continue;
      }
      if (linhas.at(-1)) linhas.push('');
      for (const letra of palavra) {
        if (fonte.widthOfTextAtSize(linhas.at(-1) + letra, tam) > largura) linhas.push('');
        linhas[linhas.length - 1] += letra;
      }
    }
    return linhas;
  };
  const texto = (t, { x = M, largura = L - M - x, tam = 10.5, cor = TINTA, alto = y } = {}) => {
    const linhas = quebrar(t, largura, tam);
    linhas.forEach((l, i) => pag.drawText(l, { x, y: alto - tam - i * tam * 1.3, size: tam, font: fonte, color: cor }));
    return linhas.length * tam * 1.3;
  };
  const titulo = t => {
    cabe(60);
    y -= 14;
    y -= texto(t, { tam: 14, cor: AZUL }) + 4;
  };
  const campo = (nome, valor) => {
    if (!valor) return;
    const h = quebrar(valor, L - M - 175, 10.5).length * 13.65;
    cabe(h + 3);
    texto(nome, { cor: CINZA, largura: 125 });
    texto(valor, { x: 175 });
    y -= h + 3;
  };
  const risco = () => {
    pag.drawLine({ start: { x: M, y }, end: { x: L - M, y }, thickness: 0.6, color: rgb(0.78, 0.83, 0.9) });
    y -= 6;
  };

  nova();
  const altura = 46;
  pag.drawImage(logo, { x: M, y: y - altura, height: altura, width: (logo.width / logo.height) * altura });
  y -= altura + 14;
  y -= texto('Folha de provas da assinatura eletrônica', { tam: 20, cor: AZUL }) + 4;
  y -= texto('Datas e horas no horário de Brasília.', { cor: CINZA }) + 2;

  const dono = docDetails.ExtUserPtr || {};
  const original = trilha.findLast(l => l.evento === 'enviado' && l.detalhe)?.detalhe.split(' ').at(-1);
  const fim = trilha.findLast(l => l.evento === 'assinou')?.em || docDetails.completedAt;
  titulo('Documento');
  campo('Nome', docDetails.Name);
  campo('Código', docDetails.objectId);
  campo('Enviado por', [docDetails.SenderName || dono.Name, dono.Company, docDetails.SenderMail || dono.Email].filter(Boolean).join(', '));
  campo('Enviado em', dataHora(docDetails.DocSentAt || docDetails.createdAt));
  campo('Concluído em', dataHora(fim));
  campo('SHA-256 do original', original);
  campo('SHA-256 do assinado', docDetails.DocumentHash);

  const feitos = (docDetails.AuditTrail || []).filter(x => x.Activity === 'Signed');
  const pessoas = docDetails.Signers?.length ? docDetails.Signers : [dono];
  const rogo = await rogoDaFolha(docDetails.objectId);
  titulo('Quem assinou');
  for (const p of pessoas) {
    const meus = trilha.filter(l => l.userId && l.userId === p.UserId?.objectId);
    const ultimo = e => meus.findLast(l => l.evento === e);
    const assinou = ultimo('assinou');
    const imagem = feitos.find(x => x.UserPtr?.objectId === p.objectId)?.Signature;
    cabe(190);
    risco();
    y -= texto(p.Name, { tam: 12.5 }) + 4;
    campo('E-mail', p.Email);
    if (rogo) {
      campo(
        'Papel',
        p.objectId === rogo.rogado
          ? `Assinou a rogo de ${rogo.nome}, que declarou não saber assinar`
          : rogo.testemunhas.includes(p.objectId) && 'Testemunha'
      );
    }
    campo('Assinou em', dataHora(assinou?.em));
    campo('Assinou com', assinou?.detalhe);
    const t = temposDe(trilha, { userId: p.UserId?.objectId, email: p.Email });
    if (t.enviado && t.aberto) {
      campo('Tempo', `Abriu ${duracao(t.enviado, t.aberto)} depois do envio${t.assinado ? ` e assinou ${duracao(t.enviado, t.assinado)} depois do envio` : ''}`);
    }
    campo('Código confirmado', ultimo('codigoCerto') && `${dataHora(ultimo('codigoCerto').em)}, ${ultimo('codigoCerto').detalhe.toLowerCase()}`);
    campo('Termos aceitos', dataHora(ultimo('termos')?.em));
    campo('Endereço IP', assinou?.ip);
    campo('Aparelho', aparelho(assinou?.navegador));
    campo(
      'Documento e rosto',
      ultimo('selfie')
        ? `Selfie tirada pela câmera em ${dataHora(ultimo('selfie').em)}. Guardada no servidor, fora deste PDF; o rosto não é conferido automaticamente`
        : 'Não solicitados neste documento'
    );
    if (imagem) {
      const img = await pdf.embedPng(imagem);
      const w = Math.min(130, (img.width / img.height) * 50);
      cabe(56);
      texto('Assinatura', { cor: CINZA });
      pag.drawImage(img, { x: 175, y: y - 50, width: w, height: 50 });
      y -= 56;
    }
    y -= 6;
  }

  if (rogo) {
    const dele = trilha.filter(l => !l.userId && l.nome === rogo.nome);
    const ultimo = e => dele.findLast(l => l.evento === e);
    titulo('Cliente que não sabe assinar');
    cabe(120);
    risco();
    y -= texto(rogo.nome, { tam: 12.5 }) + 4;
    campo('Código confirmado', ultimo('codigoCerto') && `${dataHora(ultimo('codigoCerto').em)}, ${ultimo('codigoCerto').detalhe.toLowerCase()}`);
    campo('Ouviu o documento', ultimo('rogoOuviu') && `${dataHora(ultimo('rogoOuviu').em)}, leitura em voz alta no celular`);
    for (const l of dele.filter(x => x.evento === 'rogoProva')) campo('Prova guardada', `${dataHora(l.em)}: ${l.detalhe}`);
    campo('Concordou em', dataHora(ultimo('rogoAceite')?.em));
    campo('Endereço IP', ultimo('rogoAceite')?.ip);
    campo('Aparelho', aparelho(ultimo('rogoAceite')?.navegador));
    campo('Observação', 'Selfie, documento e vídeo ficam guardados no servidor, fora deste PDF. O rosto não é conferido automaticamente.');
    y -= 6;
  }

  titulo('Tudo o que aconteceu');
  for (const l of trilha) {
    const quem = [l.nome, l.email && `<${l.email}>`].filter(Boolean).join(' ');
    const resto = [quem, l.ip && `IP ${l.ip}`, l.detalhe].filter(Boolean).join('. ');
    const h = 12.4 + (resto ? quebrar(resto, L - M - 175, 8.5).length * 11.05 : 0);
    cabe(h + 8);
    risco();
    texto(dataHora(l.em), { tam: 9.5, cor: CINZA, largura: 125 });
    texto(EVENTOS[l.evento], { x: 175, tam: 9.5 });
    if (resto) texto(resto, { x: 175, tam: 8.5, cor: CINZA, alto: y - 12.4 });
    y -= h + 4;
  }
  cabe(60);
  y -= 8;
  texto(
    (trilhaIntacta(trilha)
      ? `Registro conferido, sem alterações. Último código do registro: ${trilha.at(-1)?.hash || ''}. `
      : 'ATENÇÃO: o registro acima não passou na conferência. ') +
      'SHA-256 é a impressão digital do arquivo: qualquer mudança no arquivo gera outro código.',
    { tam: 8.5, cor: CINZA }
  );
  const paginas = pdf.getPages();
  paginas.forEach((p, i) =>
    p.drawText(`Folha de provas, documento ${docDetails.objectId}, página ${i + 1} de ${paginas.length}`, { x: M, y: 26, size: 8, font: fonte, color: CINZA })
  );
  return pdf.save();
}

// Junta a folha ao documento e põe a linha com data e hora no pé de cada página.
export async function juntarFolha(pdfDoc, docDetails) {
  pdfDoc.registerFontkit(fontkit);
  const fonte = await pdfDoc.embedFont(ler('font/Tinos-Regular.ttf'), { subset: true });
  const linha = `Assinado eletronicamente em ${dataHora(new Date())} (horário de Brasília). Documento ${docDetails.objectId}. Provas no fim do arquivo.`;
  for (const p of pdfDoc.getPages()) {
    const { x, y } = p.getCropBox();
    p.drawText(linha, { x: x + 20, y: y + 10, size: 7, font: fonte, color: CINZA });
  }
  const folha = await PDFDocument.load(await gerarFolha(docDetails));
  for (const p of await pdfDoc.copyPages(folha, folha.getPageIndices())) pdfDoc.addPage(p);
}
