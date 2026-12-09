// Sessão restrita: quem entra pelo código do WhatsApp só pode abrir e assinar AQUELE documento.
// O código é gerado na tela de quem envia (o envio pelo WhatsApp é manual), então quem envia o conhece:
// por isso a sessão não pode servir para ver outros documentos, trocar e-mail/senha ou usar a
// assinatura salva da pessoa. Tudo o que não está na lista abaixo é recusado.
// Fica antes do Parse Server, como o limite da nova senha (index.js).
import express from 'express';
import { createHash } from 'node:crypto';
import { tabela } from '../cloud/tres1/base.js';

const resumo = t => createHash('sha256').update(String(t)).digest('hex');
const VALIDADE = 24 * 3600e3;
const AVISO = 'Este acesso serve só para assinar o documento recebido pelo WhatsApp.';

// Consultas repetidas na mesma página: guarda a resposta por 30 segundos.
const memoria = new Map();
export async function restricaoDe(token) {
  if (!token) return null;
  const id = resumo(token);
  const guardado = memoria.get(id);
  if (guardado && guardado.ate > Date.now()) return guardado.valor;
  const valor = (await tabela('sessoesRestritas').findOne({ _id: id })) || null;
  if (memoria.size > 5000) memoria.clear();
  memoria.set(id, { valor, ate: Date.now() + 30e3 });
  return valor;
}

// O registro nunca é apagado: vencido, a sessão continua presa (e passa a ser recusada).
export async function restringirSessao(token, { docId, contato, userId }) {
  const id = resumo(token);
  await tabela('sessoesRestritas').insertOne({
    _id: id,
    docId,
    contato,
    userId,
    criada: new Date(),
    expira: new Date(Date.now() + VALIDADE),
  });
  memoria.delete(id);
}

export const selfieFeita = (docId, contato) =>
  tabela('selfies').findOne({ _id: `${docId}:${contato}` }, { projection: { _id: 1 } });

// A sessão pode vir em três lugares (e funções antigas leem o cabeçalho sessiontoken direto).
// Todas precisam ser a mesma; se qualquer uma for restrita, vale a restrição.
async function restricaoDoPedido(req, corpo = {}) {
  const tokens = [req.headers['x-parse-session-token'], req.headers.sessiontoken, corpo._SessionToken].filter(
    t => t !== undefined && t !== ''
  );
  if (!tokens.length) return null;
  if (tokens.some(t => typeof t !== 'string' || t !== tokens[0])) {
    for (const t of tokens) if (typeof t === 'string' && (await restricaoDe(t))) return 'mistura';
    return null;
  }
  return restricaoDe(tokens[0]);
}

// Rotas próprias fora do Parse (conversão de arquivo, exclusão de conta): sessão restrita não usa.
export async function barrarRestritaFora(req, res, next) {
  try {
    if (!(await restricaoDoPedido(req, req.body && typeof req.body === 'object' ? req.body : {}))) return next();
  } catch {
    return res.status(503).json({ error: 'Tente de novo em instantes.' });
  }
  res.status(403).json({ error: AVISO });
}

// Funções liberadas: as que levam o documento precisam ser deste documento.
const DO_DOCUMENTO = new Set([
  'getDocument',
  'getsignedurl',
  'situacaotermos',
  'codigotermos',
  'aceitartermos',
  'signPdf',
  'assinargovbr',
  'declinedoc',
  'situacaoselfie',
  'selfie',
]);
const DA_PESSOA = new Set(['getUserDetails', 'gettenant']);
const PEDE_SELFIE = new Set(['signPdf', 'assinargovbr']);

// O Parse junta corpo e endereço, e o endereço vence: com o filtro nos dois lugares, recusa.
const ondeDe = (req, corpo) => {
  const noEndereco = req.query?.where;
  if (noEndereco !== undefined && corpo.where !== undefined) return null;
  const w = noEndereco ?? corpo.where;
  if (typeof w === 'string') {
    try {
      return JSON.parse(w);
    } catch {
      return null;
    }
  }
  return w;
};
const so = (onde, id) =>
  onde && typeof onde === 'object' && Object.keys(onde).length === 1 && onde.objectId === id;

async function permitido(req, r) {
  const corpo = req.body && typeof req.body === 'object' ? req.body : {};
  const metodo = String(corpo._method || req.method).toUpperCase();
  const rota = req.path.replace(/\/+$/, '');
  if (rota === '/users/me' && metodo === 'GET') return true;
  if (rota === '/logout' && metodo === 'POST') return true;
  const f = /^\/functions\/([A-Za-z]+)$/.exec(rota)?.[1];
  // O Parse junta o endereço aos parâmetros e o endereço vence: função com endereço extra, recusa.
  const temEndereco = Object.keys(req.query || {}).length > 0;
  if (f && metodo === 'POST' && !temEndereco) {
    if (f === 'triggerevent') return corpo.body?.objectId === r.docId;
    // A tela pede os dados do escritório de quem enviou: para estranhos o Parse já devolve vazio.
    if (f === 'gettenant' && !corpo.contactId && corpo.userId && corpo.userId !== r.userId) return 'vazio';
    if (DA_PESSOA.has(f)) {
      return [corpo.contactId, corpo.userId].every(v => v === undefined || v === '' || v === r.contato || v === r.userId);
    }
    if (!DO_DOCUMENTO.has(f) || corpo.docId !== r.docId) return false;
    if (PEDE_SELFIE.has(f) && !(await selfieFeita(r.docId, r.contato))) return 'selfie';
    return true;
  }
  if (metodo !== 'GET') return false;
  // Na busca, só o filtro pelo próprio cadastro: nada de trazer outros dados junto.
  if (['include', 'keys', 'excludeKeys', 'redirectClassNameForKey', 'explain', 'hint'].some(k => k in corpo || k in (req.query || {}))) {
    return false;
  }
  if (rota === '/classes/_User') return so(ondeDe(req, corpo), r.userId);
  if (rota === '/classes/contracts_Contactbook') return so(ondeDe(req, corpo), r.contato);
  if (rota === `/classes/contracts_Contactbook/${r.contato}`) return true;
  return false;
}

// Lê o corpo do mesmo jeito que o Parse lê (formulário primeiro, depois JSON de qualquer tipo),
// para a sessão não escapar daqui escondida num formato diferente. Arquivos (/files) ficam de fora.
const lerFormulario = express.urlencoded({ extended: false });
const lerJson = express.json({ type: () => true, limit: '25mb' });

export const guardarSessaoRestrita = [
  (req, res, next) => {
    if (/^\/files(\/|$)/.test(req.path)) return next();
    lerFormulario(req, res, () => lerJson(req, res, () => next()));
  },
  async (req, res, next) => {
    const corpo = req.body && typeof req.body === 'object' ? req.body : {};
    let r;
    try {
      r = await restricaoDoPedido(req, corpo);
    } catch {
      return res.status(503).json({ code: 1, error: 'Tente de novo em instantes.' });
    }
    if (r === 'mistura') return res.status(403).json({ code: 119, error: AVISO });
    if (!r) return next();
    if (r.expira < new Date()) {
      return res.status(403).json({ code: 209, error: 'Este acesso venceu. Abra de novo o link do WhatsApp.' });
    }
    const ok = await permitido(req, r).catch(() => false);
    if (ok === true) return next();
    if (ok === 'vazio') return res.json({ result: {} });
    if (ok === 'selfie') return res.status(403).json({ code: 119, error: 'Tire a selfie antes de assinar.' });
    res.status(403).json({ code: 119, error: AVISO });
  },
];
