// Ciência antes de assinar: código confirmado e termos aceitos, conferidos no servidor.
import { erro, tabela } from './base.js';
import { conferirCodigo, enviarCodigo } from './codigo.js';
import { pessoaNoDocumento, registrar, sha256, so } from './trilha.js';

// Mudou o texto, muda a versão: o aceite fica ligado ao texto exato que a pessoa leu.
const VERSAO = 2;
const TEXTO = [
  'Aceito receber, ler e assinar este documento por meio eletrônico e reconheço essa forma de assinatura como válida, como permite a Medida Provisória 2.200-2/2001, art. 10, § 2º.',
  'Sou a pessoa indicada para assinar, uso um e-mail ou celular que é meu e assino por vontade própria.',
  'Autorizo o registro do meu nome, e-mail, assinatura, data, hora, endereço de internet (IP) e navegador. Esses dados servem para provar a assinatura e aparecem na folha de provas, que todas as partes recebem. O responsável pelo sistema também vê meu nome, meu e-mail e as etapas da assinatura, para dar suporte e evitar fraudes.',
  'Posso ler o documento inteiro antes de assinar, recusar a assinatura ou falar com quem enviou.',
  'Alguns documentos precisam, por lei, de certificado digital ou de cartório. Se tiver dúvida, pergunto a quem enviou antes de assinar.',
];
const RESUMO = sha256(`${VERSAO}\n${TEXTO.join('\n')}`);

const achar = (doc, evento, userId, extra) =>
  tabela('trilha').findOne({ doc, evento, userId, ...extra }, { sort: { n: -1 } });
const codigoValido = (doc, userId) =>
  achar(doc, 'codigoCerto', userId, { em: { $gt: new Date(Date.now() - 864e5) } });
const aceite = (doc, userId) => achar(doc, 'termos', userId, { detalhe: { $regex: RESUMO } });
const chave = p => `doc:${p.doc.id}:${p.user.id}`;

export async function situacaoTermos(request) {
  const p = await pessoaNoDocumento(request, request.params.docId);
  return {
    texto: TEXTO,
    aceito: Boolean(await aceite(p.doc.id, p.user.id)),
    precisaCodigo: !(await codigoValido(p.doc.id, p.user.id)),
    ...so(p),
  };
}

export async function codigoTermos(request) {
  const p = await pessoaNoDocumento(request, request.params.docId);
  await enviarCodigo(request, { email: p.email, chave: chave(p) });
  await registrar(p.doc.id, 'codigo', { request, userId: p.user.id, ...so(p), detalhe: 'Por e-mail' });
}

export async function aceitarTermos(request) {
  const p = await pessoaNoDocumento(request, request.params.docId);
  if (request.params.aceito !== true) throw erro('Leia e aceite os termos para continuar.');
  const quem = { request, userId: p.user.id, ...so(p) };
  if (!(await codigoValido(p.doc.id, p.user.id))) {
    await conferirCodigo(chave(p), request.params.codigo);
    await registrar(p.doc.id, 'codigoCerto', { ...quem, detalhe: 'Por e-mail' });
  }
  if (!(await aceite(p.doc.id, p.user.id))) {
    await registrar(p.doc.id, 'termos', { ...quem, detalhe: `Versão ${VERSAO} dos termos, SHA-256 ${RESUMO}` });
  }
}

export async function exigirTermos(docId, userId) {
  if (!(await aceite(docId, userId))) throw erro('Leia e aceite os termos antes de assinar.');
}
