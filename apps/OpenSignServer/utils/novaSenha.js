// "Esqueci a senha": limita os pedidos antes de chegarem ao Parse Server.
// Conta por e-mail e por IP, igual para quem tem conta ou não (assim o limite não revela nada).
// Usa o mesmo limitador do resto do sistema, guardado no banco: vale mesmo se o servidor reiniciar.
import express from 'express';
import { emailLimpo, limitar } from '../cloud/tres1/base.js';

const POR_EMAIL = { vezes: 3, segundos: 15 * 60 };
const POR_IP = { vezes: 10, segundos: 60 * 60 };
const AVISO = 'Muitos pedidos de nova senha. Espere alguns minutos e tente de novo.';

// O app manda o corpo como texto (application/json ou text/plain); lemos igual ao Parse Server.
const lerCorpo = express.json({ type: () => true, limit: '10kb' });

async function conferir(req, res, next) {
  try {
    const email = typeof req.body?.email === 'string' ? emailLimpo(req.body.email) || req.body.email.trim().toLowerCase() : '';
    const ip = req.headers['x-real-ip'] || req.ip || '';
    await limitar(`nova-senha-ip:${ip}`, POR_IP.vezes, POR_IP.segundos, AVISO);
    if (email) await limitar(`nova-senha-email:${email}`, POR_EMAIL.vezes, POR_EMAIL.segundos, AVISO);
    next();
  } catch (e) {
    if (e?.message !== AVISO) return next(e);
    // 155 é o código do Parse para "limite de pedidos"; o app mostra a mensagem.
    res.status(429).json({ code: 155, error: AVISO });
  }
}

export const limitarNovaSenha = [lerCorpo, conferir];

// O Parse também aceita pedidos em lote (/batch). Lá o pedido de nova senha escaparia do limite:
// por isso, num lote, ele é recusado (o app nunca pede nova senha em lote).
const lerLote = express.json({ type: () => true, limit: '25mb' });
function semSenhaNoLote(req, res, next) {
  const pedidos = Array.isArray(req.body?.requests) ? req.body.requests : [];
  if (pedidos.some(p => /requestpasswordreset|verificationemailrequest/i.test(String(p?.path || '')))) {
    return res.status(400).json({ code: 107, error: 'Peça a nova senha pela tela "Esqueci a senha".' });
  }
  next();
}
export const barrarSenhaEmLote = [(req, res, next) => lerLote(req, res, () => next()), semSenhaNoLote];
