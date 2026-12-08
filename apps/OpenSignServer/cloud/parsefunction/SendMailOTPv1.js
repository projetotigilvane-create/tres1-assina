import { emailLimpo, telefoneLimpo } from '../tres1/base.js';
import { enviarCodigo } from '../tres1/codigo.js';
import { registrar } from '../tres1/trilha.js';

// O código vai para o e-mail ou o celular que o escritório cadastrou, nunca para um número digitado na hora.
async function signatario(docId, email) {
  if (typeof docId !== 'string' || !docId) return;
  const q = new Parse.Query('contracts_Document');
  q.include('Signers');
  const doc = await q.get(docId, { useMasterKey: true });
  return (doc.get('Signers') || []).find(s => emailLimpo(s.get('Email')) === email);
}

export default async function sendMailOTPv1(request) {
  const { docId, canal } = request.params;
  const email = emailLimpo(request.params.email);
  if (!email) {
    throw new Parse.Error(Parse.Error.INVALID_EMAIL_ADDRESS, 'Informe um e-mail válido.');
  }
  const quem = await signatario(docId, email);
  const telefone = canal === 'whatsapp' ? telefoneLimpo(quem?.get('Phone')) : '';
  await enviarCodigo(request, { canal, email, telefone, chave: email });
  if (quem) {
    await registrar(docId, 'codigo', {
      request,
      userId: quem.get('UserId')?.id,
      nome: quem.get('Name'),
      email,
      detalhe: canal === 'whatsapp' ? 'Por WhatsApp' : 'Por e-mail',
    });
  }
  return 'Otp send';
}
