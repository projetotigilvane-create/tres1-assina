// Dados próprios da Tres1, fora do alcance dos navegadores (o ponto no nome impede o acesso pelo Parse).
import crypto from 'node:crypto';
import { MongoClient } from 'mongodb';

let cliente;
let indices;
export function tabela(nome) {
  cliente ??= new MongoClient(
    process.env.DATABASE_URI || process.env.MONGODB_URI || 'mongodb://localhost:27017/dev'
  );
  const bd = cliente.db();
  indices ??= Promise.all(
    ['limites', 'confirmacoes', 'entradas'].map(n =>
      bd.collection(`tres1.${n}`).createIndex({ expira: 1 }, { expireAfterSeconds: 0 })
    )
  ).catch(e => console.error('índices tres1:', e.message));
  return bd.collection(`tres1.${nome}`);
}

export const erro = (msg, codigo = Parse.Error.OPERATION_FORBIDDEN) => new Parse.Error(codigo, msg);
export const ponteiro = (className, objectId) => ({ __type: 'Pointer', className, objectId });
export const dia = (d = new Date()) =>
  d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
export const limpo = (v, max = 120) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
export const emailLimpo = v => {
  const e = typeof v === 'string' ? v.toLowerCase().replace(/\s/g, '') : '';
  return /^[^\s@:;,<>"]+@[^\s@:;,<>"]+\.[^\s@:;,<>"]+$/.test(e) && e.length <= 254 ? e : '';
};
// Celular brasileiro com DDD, no formato que a W-API pede (55 + DDD + número).
export const telefoneLimpo = v => {
  const n = String(v ?? '')
    .replace(/\D/g, '')
    .replace(/^55(?=\d{11}$)/, '');
  return /^[1-9]\d9\d{8}$/.test(n) ? `55${n}` : '';
};
// IP, máquina e telefone são guardados embaralhados: servem para comparar, não para ler.
export function embaralhar(v) {
  if (!process.env.MASTER_KEY) throw new Error('MASTER_KEY não configurada');
  return crypto.createHmac('sha256', process.env.MASTER_KEY).update(String(v)).digest('hex');
}
// Em IPv6 uma casa recebe um bloco /64 inteiro, então só a primeira metade identifica a conexão.
export function redeDoIp(ip) {
  const v = String(ip || '').replace(/^::ffff:/i, '');
  if (!v.includes(':')) return v;
  const [a, b] = v.split('::');
  const ini = a ? a.split(':') : [];
  const fim = b ? b.split(':') : [];
  const zeros = b === undefined ? [] : Array(Math.max(0, 8 - ini.length - fim.length)).fill('0');
  return [...ini, ...zeros, ...fim]
    .slice(0, 4)
    .map(x => parseInt(x || '0', 16).toString(16))
    .join(':');
}
export const ipDe = request => request.headers?.['x-real-ip'] || request.ip || '';

export async function limitar(chave, maximo, segundos, msg) {
  const janela = Math.floor(Date.now() / 1000 / segundos);
  const r = await tabela('limites').findOneAndUpdate(
    { _id: embaralhar(`${chave}|${segundos}|${janela}`) },
    { $inc: { vezes: 1 }, $setOnInsert: { expira: new Date((janela + 1) * segundos * 1000) } },
    { upsert: true, returnDocument: 'after' }
  );
  if (r.vezes > maximo) throw erro(msg || 'Muitas tentativas. Espere um pouco e tente de novo.');
}
