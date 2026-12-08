// Convite para assinar: montado aqui, só para quem está no documento, e sempre registrado.
import { escapeHtml } from '../../utils/brandContext.js';
import { emailLimpo, erro } from './base.js';
import { registrar, usuarioDe } from './trilha.js';

const LINHA = "style='padding:4px 16px 4px 0;vertical-align:top'";

export async function prepararConvite(request) {
  const { docId } = request.params;
  const para = emailLimpo(request.params.recipient);
  if (typeof docId !== 'string' || !para) throw erro('Informe o documento e a pessoa.');
  const q = new Parse.Query('contracts_Document');
  q.include('Signers', 'ExtUserPtr');
  q.equalTo('objectId', docId);
  q.notEqualTo('IsArchive', true);
  q.notEqualTo('IsDeclined', true);
  q.notEqualTo('IsCompleted', true);
  q.notEqualTo('Type', 'Folder');
  const doc = await q.first({ useMasterKey: true });
  const pessoas = doc?.get('Signers') || [];
  const contato = pessoas.find(s => emailLimpo(s.get('Email')) === para);
  if (!contato || !doc.get('SignedUrl')) throw erro('Esta pessoa não está neste documento.');
  if (!request.master) {
    const user = await usuarioDe(request);
    // Na assinatura em ordem, quem acabou de assinar chama o próximo.
    const vez = doc.get('SendinOrder') && pessoas.some(s => s.get('UserId')?.id === user?.id);
    if (doc.get('CreatedBy')?.id !== user?.id && !vez) throw erro('Sem permissão neste documento.');
  }
  const dono = doc.get('ExtUserPtr');
  const remetente = doc.get('SenderName') || dono.get('Name');
  const responder = doc.get('SenderMail') || dono.get('Email');
  const link = `${new URL(process.env.PUBLIC_URL).origin}/login/${Buffer.from(`${docId}/${contato.get('Email')}/${contato.id}`).toString('base64')}`;
  const prazo = doc
    .get('ExpiryDate')
    ?.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const linhas = [
    ['Documento', doc.get('Name')],
    ['Enviado por', [remetente, dono.get('Company'), responder].filter(Boolean).join(', ')],
    ['Assinar até', prazo],
    ['Recado', doc.get('Note')],
  ].filter(([, v]) => v);
  return {
    docId,
    contato,
    extUserId: dono.id,
    recipient: contato.get('Email'),
    replyto: responder,
    from: remetente,
    subject: `${remetente} enviou um documento para você assinar: ${doc.get('Name')}`,
    text: `${remetente} enviou o documento "${doc.get('Name')}" para você assinar. Abra: ${link}`,
    conteudo:
      `<p>Olá, ${escapeHtml(contato.get('Name') || '')}.</p><p>Você recebeu um documento para ler e assinar.</p>` +
      `<table style='font:inherit;color:inherit'>${linhas.map(([k, v]) => `<tr><td ${LINHA}>${k}</td><td ${LINHA}><b>${escapeHtml(v)}</b></td></tr>`).join('')}</table>` +
      `<p style='margin:28px 0'><a href='${escapeHtml(link)}' style='background:#f56806;color:#1d120a;font-weight:bold;padding:14px 28px;border-radius:28px;text-decoration:none'>Ler e assinar</a></p>` +
      `<p>Este link é só seu. Ao abrir, enviamos um código para confirmar que é você.</p>`,
  };
}

export const registrarConvite = (request, c, resposta) =>
  registrar(c.docId, resposta.ok ? 'convite' : 'conviteFalhou', {
    request: request.master ? undefined : request,
    nome: c.contato.get('Name'),
    email: c.recipient,
    detalhe: resposta.ok ? `Aceito pelo servidor de e-mail. Identificação: ${resposta.id}` : '',
  });
