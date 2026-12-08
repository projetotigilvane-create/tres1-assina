// Planos ficam no banco e o dono edita no painel. Esta lista só serve para a primeira vez.
import { dia, tabela } from './base.js';

const INICIAIS = [
  { _id: 'gratis', ordem: 1, nome: 'Grátis', preco: 0, documentos: 1, total: true },
  { _id: 'essencial', ordem: 2, nome: 'Essencial', preco: 2990, documentos: 30 },
  { _id: 'profissional', ordem: 3, nome: 'Profissional', preco: 6990, documentos: 100 },
  { _id: 'empresa', ordem: 4, nome: 'Empresa', preco: 14990, documentos: 300 },
  { _id: 'publico', ordem: 5, nome: 'Órgão público', preco: 0, documentos: 0, sobConsulta: true },
];
const CARENCIA = 7;

let pronto;
export async function planos() {
  pronto ??= tabela('planos').bulkWrite([
    ...INICIAIS.map(({ _id, ...p }) => ({
      updateOne: { filter: { _id }, update: { $setOnInsert: p }, upsert: true },
    })),
    // Antes o Grátis valia por mês; agora é um documento só, para sempre.
    {
      updateOne: {
        filter: { _id: 'gratis', total: { $ne: true } },
        update: { $set: { documentos: 1, total: true } },
      },
    },
  ]);
  try {
    await pronto;
  } catch (e) {
    pronto = undefined;
    throw e;
  }
  return tabela('planos').find().sort({ ordem: 1 }).toArray();
}

// Plano pago vencido há mais de 7 dias volta a valer como Grátis, sem apagar nada.
export async function planoDaConta(conta, hoje = dia()) {
  const lista = await planos();
  const limite = dia(new Date(Date.parse(`${hoje}T12:00:00Z`) - CARENCIA * 864e5));
  const vencido = conta.plano !== 'gratis' && conta.vencimento && conta.vencimento < limite;
  const plano = lista.find(p => p._id === (vencido ? 'gratis' : conta.plano)) || lista[0];
  const documentos = vencido ? plano.documentos : conta.franquia || plano.documentos;
  return { ...plano, documentos, atrasado: Boolean(conta.vencimento && conta.vencimento < hoje) };
}
