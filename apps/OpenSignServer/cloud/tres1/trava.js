// Uma pessoa por vez em cada documento: sem isto, duas assinaturas no mesmo instante se apagariam.
import { randomUUID } from 'node:crypto';
import { erro, tabela } from './base.js';

const DURA = 3 * 60 * 1000;
const ESPERA = 90 * 1000;

// `fazer` recebe `renovar`: chamar logo antes de gravar, para ter certeza de que a vez ainda é sua.
export async function comTrava(docId, fazer) {
  if (typeof docId !== 'string' || !/^\w{1,40}$/.test(docId)) throw erro('Documento não encontrado.');
  const t = tabela('travas');
  const vez = randomUUID();
  const limite = Date.now() + ESPERA;
  for (;;) {
    try {
      await t.updateOne(
        { _id: docId, expira: { $lt: new Date() } },
        { $set: { vez, expira: new Date(Date.now() + DURA) } },
        { upsert: true }
      );
      break;
    } catch (e) {
      if (e.code !== 11000) throw e; // ocupado por outra pessoa
      if (Date.now() > limite) throw erro('Outra pessoa está assinando agora. Tente de novo em instantes.');
      await new Promise(s => setTimeout(s, 300));
    }
  }
  const renovar = async () => {
    const r = await t.updateOne(
      { _id: docId, vez, expira: { $gt: new Date() } },
      { $set: { expira: new Date(Date.now() + DURA) } }
    );
    if (!r.matchedCount) throw erro('A assinatura demorou demais. Tente de novo.');
  };
  try {
    return await fazer(renovar);
  } finally {
    await t.deleteOne({ _id: docId, vez }).catch(e => console.error('trava:', e.message));
  }
}

// O servidor grátis tem pouca memória: monta um PDF de cada vez.
let fila = Promise.resolve();
export function umPorVez(fazer) {
  const minha = fila.then(fazer);
  fila = minha.catch(() => {});
  return minha;
}
