// Código de confirmação por e-mail ou WhatsApp (W-API).
import axios from 'axios';
import { smtpenable } from '../../Utils.js';
import { escapeHtml, renderEmailHeading, resolveBrandContext } from '../../utils/brandContext.js';
import { checkEmailOtp, sendEmailOtp } from '../parsefunction/emailOtp.js';
import { erro, ipDe, limitar, redeDoIp } from './base.js';

// Travado de propósito: o celular é informado por quem envia ou se cadastra, e o código abre a conta
// inteira do e-mail. Só ligar quando o código por WhatsApp valer para um único documento.
const WHATSAPP_SEGURO = false;
export const whatsappLigado = () =>
  Boolean(WHATSAPP_SEGURO && process.env.WAPI_INSTANCE_ID && process.env.WAPI_TOKEN);

export async function enviarEmail(para, assunto, html) {
  const marca = resolveBrandContext({});
  const remetente = smtpenable ? process.env.SMTP_USER_EMAIL : process.env.MAILGUN_SENDER;
  await Parse.Cloud.sendEmail({
    sender: `${marca.senderName} <${remetente}>`,
    recipient: para,
    subject: assunto,
    text: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    html: `<html lang='pt-BR'><head><meta charset='utf-8'></head><body><div style='background:#eef6ff;padding:20px'><div style='background:#fff;max-width:560px;margin:auto'>${renderEmailHeading(marca, marca.productName)}<div style='padding:20px;font:16px/1.5 Arial,sans-serif;color:#14346b'>${html}</div></div></div></body></html>`,
  });
}

// Endereço e campos conferidos em https://docs.w-api.app/llms.txt (2026-12-08).
async function enviarWhatsapp(telefone, message) {
  await axios.post(
    'https://api.w-api.app/v1/message/send-text',
    { phone: telefone, message },
    {
      params: { instanceId: process.env.WAPI_INSTANCE_ID },
      headers: { Authorization: `Bearer ${process.env.WAPI_TOKEN}` },
      timeout: 15000,
    }
  );
}

// `chave` identifica o código; sem ela, vale o próprio e-mail.
export async function enviarCodigo(request, { canal, email, telefone, chave }) {
  const porWhatsapp = canal === 'whatsapp';
  if (porWhatsapp && !whatsappLigado()) {
    throw erro('O código por WhatsApp ainda não está disponível.');
  }
  const destino = porWhatsapp ? telefone : email;
  if (!destino) {
    throw erro(porWhatsapp ? 'Informe um celular com DDD.' : 'Informe um e-mail válido.');
  }
  await limitar(`codigo:${destino}`, 2, 60, 'Espere um minuto para pedir outro código.');
  await limitar(`codigo:${destino}`, 8, 3600);
  await limitar(`codigo-ip:${redeDoIp(ipDe(request))}`, 30, 3600);
  const marca = resolveBrandContext({}).productName;
  await sendEmailOtp(chave || email, { destino: `${canal || 'email'}:${destino}` }, async codigo => {
    try {
      if (porWhatsapp) {
        await enviarWhatsapp(
          telefone,
          `${marca}: seu código é ${codigo}. Vale por 10 minutos. Não passe para ninguém.`
        );
      } else {
        await enviarEmail(
          email,
          `${codigo} é o seu código do ${marca}`,
          `<p>Seu código de confirmação:</p><p style='font-size:40px;font-weight:bold;letter-spacing:6px;margin:12px 0'>${escapeHtml(codigo)}</p><p>Vale por 10 minutos. Não passe para ninguém.</p>`
        );
      }
    } catch (e) {
      // Não registrar o erro completo: ele carrega a chave da W-API.
      console.error('envio de código falhou:', e.response?.status || e.message);
      throw erro('Não conseguimos enviar o código agora. Tente de novo em alguns minutos.');
    }
  });
}

export async function conferirCodigo(chave, codigo) {
  let r;
  try {
    r = await checkEmailOtp(chave, codigo);
  } catch (e) {
    if (e.code === 1010) throw erro('O código venceu. Peça outro.');
    if (e.code === 429) throw erro('Muitas tentativas. Espere 10 minutos.');
    throw e;
  }
  if (r !== 'valid') throw erro('Código incorreto. Confira e tente de novo.');
}
