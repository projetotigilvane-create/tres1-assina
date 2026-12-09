// Assinatura pelo celular com o link do WhatsApp.
// Quem envia manda duas mensagens: uma com o link e outra com o código de 6 números.
// O código abre uma sessão restrita (utils/sessaoRestrita.js): só este documento, só para assinar.
// Antes de assinar, a pessoa tira uma selfie pela câmera. A foto fica só neste servidor, fora do PDF,
// e nunca vai para serviço de fora. O sistema não confere sozinho se o rosto é da pessoa certa.
import axios from 'axios';
import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { Binary } from 'mongodb';
import { cloudServerUrl, serverAppId } from '../../Utils.js';
import { restricaoDe, restringirSessao, selfieFeita } from '../../utils/sessaoRestrita.js';
import { erro, ipDe, limitar, redeDoIp, tabela } from './base.js';
import { antesDeEntrar } from './contas.js';
import { pessoaNoDocumento, registrar, so } from './trilha.js';

const resumo = v => createHash('sha256').update(String(v)).digest();
const VALIDADE = 72 * 3600e3;
const ERROS = 5;
const chaveDe = (docId, contato) => `${docId}:${contato}`;
const texto = v => (typeof v === 'string' && /^[A-Za-z0-9]{1,40}$/.test(v) ? v : '');

// Quem enviou pede o código para mandar na segunda mensagem. Um código novo substitui o anterior.
export async function codigoWhatsapp(request) {
  const { docId, contato } = request.params;
  const { doc, user, criador } = await pessoaNoDocumento(request, docId);
  const s = doc.get('Signers')?.find(x => x.id === contato);
  if (!criador || !s || !doc.get('SignedUrl')) throw erro('Sem permissão neste documento.');
  await limitar(`whats-codigo:${docId}:${contato}`, 10, 3600, 'Muitos códigos pedidos. Espere um pouco.');
  const codigo = String(randomInt(0, 1e6)).padStart(6, '0');
  await tabela('codigosWhatsapp').replaceOne(
    { _id: chaveDe(docId, contato) },
    { hash: resumo(codigo).toString('hex'), erros: 0, criado: new Date(), expira: new Date(Date.now() + VALIDADE) },
    { upsert: true }
  );
  await registrar(doc.id, 'codigo', {
    request,
    userId: s.get('UserId')?.id,
    nome: s.get('Name'),
    email: s.get('Email'),
    detalhe: `Por WhatsApp, entregue por quem enviou (${user.get('email')})`,
  });
  return { codigo };
}

// Pública: o link e o código chegam pelo WhatsApp e a pessoa ainda não entrou.
export async function entrarWhatsapp(request) {
  const docId = texto(request.params.docId);
  const contato = texto(request.params.contato);
  const codigo = String(request.params.codigo ?? '').replace(/\D/g, '');
  await limitar(`whats-entrar-ip:${redeDoIp(ipDe(request))}`, 30, 3600);
  if (!docId || !contato || codigo.length !== 6) throw erro('Digite os 6 números do código.');
  const _id = chaveDe(docId, contato);
  // A tentativa é contada antes de conferir, numa operação só: pedidos ao mesmo tempo não passam do limite.
  const guardado = await tabela('codigosWhatsapp').findOneAndUpdate(
    { _id, erros: { $lt: ERROS }, expira: { $gt: new Date() } },
    { $inc: { erros: 1 } },
    { returnDocument: 'after' }
  );
  if (!guardado) {
    const v = await tabela('codigosWhatsapp').findOne({ _id });
    throw erro(
      v && v.expira > new Date()
        ? 'Código bloqueado depois de muitas tentativas. Peça um novo a quem enviou o documento.'
        : 'Este código venceu ou não existe. Peça um novo a quem enviou o documento.'
    );
  }
  if (!timingSafeEqual(resumo(codigo), Buffer.from(guardado.hash, 'hex'))) {
    throw erro('Código errado. Confira a outra mensagem do WhatsApp.');
  }
  // Acertou: desfaz só esta tentativa (os erros de antes continuam contando).
  await tabela('codigosWhatsapp').updateOne({ _id, hash: guardado.hash, erros: { $gt: 0 } }, { $inc: { erros: -1 } });

  const q = new Parse.Query('contracts_Document');
  q.include('Signers');
  q.equalTo('objectId', docId);
  q.notEqualTo('IsArchive', true);
  const doc = await q.first({ useMasterKey: true });
  const s = doc?.get('SignedUrl') && doc.get('Signers')?.find(x => x.id === contato);
  const userId = s?.get('UserId')?.id;
  if (!userId) throw erro('Documento não encontrado.');
  const user = await new Parse.Query(Parse.User).get(userId, { useMasterKey: true });
  await antesDeEntrar({ object: user });

  const { data: result } = await axios({
    method: 'POST',
    url: `${cloudServerUrl}/loginAs`,
    headers: {
      'Content-Type': 'application/json;charset=utf-8',
      'X-Parse-Application-Id': serverAppId,
      'X-Parse-Master-Key': process.env.MASTER_KEY,
    },
    params: { userId },
  }).catch(() => ({}));
  if (!result?.sessionToken) throw erro('Não conseguimos abrir o documento agora. Tente de novo.', 500);
  // Antes de devolver a sessão: ela só passa a existir para o navegador já restrita.
  await restringirSessao(result.sessionToken, { docId, contato, userId });
  await registrar(docId, 'codigoCerto', {
    request,
    userId,
    nome: s.get('Name'),
    email: s.get('Email'),
    detalhe: 'Por WhatsApp',
  });
  return result;
}

async function restricaoDaSessao(request) {
  const token = request.user?.getSessionToken?.() || request.headers?.['x-parse-session-token'];
  return restricaoDe(token);
}

export async function situacaoSelfie(request) {
  const p = await pessoaNoDocumento(request, request.params.docId);
  const r = await restricaoDaSessao(request);
  const precisa = Boolean(r && r.docId === p.doc.id && p.contato);
  return { precisa, feita: precisa ? Boolean(await selfieFeita(p.doc.id, p.contato.id)) : false };
}

const JPEG = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/;
export async function guardarSelfie(request) {
  const p = await pessoaNoDocumento(request, request.params.docId);
  if (!p.contato) throw erro('Só quem assina tira a selfie.');
  if (request.params.autorizo !== true) throw erro('Marque que autoriza guardar a foto.');
  const ja = (p.doc.get('AuditTrail') || []).some(
    x => x.Activity === 'Signed' && (x.UserPtr?.id || x.UserPtr?.objectId) === p.contato.id
  );
  if (ja) throw erro('Você já assinou este documento.');
  await limitar(`selfie:${p.doc.id}:${p.contato.id}`, 10, 3600, 'Muitas fotos enviadas. Espere um pouco.');
  const m = JPEG.exec(typeof request.params.imagem === 'string' ? request.params.imagem : '');
  const dados = m && Buffer.from(m[1], 'base64');
  if (!dados || dados.length < 2000 || dados.length > 1.5e6 || dados[0] !== 0xff || dados[1] !== 0xd8 || dados.at(-2) !== 0xff || dados.at(-1) !== 0xd9) {
    throw erro('Foto inválida. Tire a selfie de novo.');
  }
  const hash = createHash('sha256').update(dados).digest('hex');
  await tabela('selfies').replaceOne(
    { _id: chaveDe(p.doc.id, p.contato.id) },
    { imagem: new Binary(dados), hash, em: new Date(), userId: p.user.id },
    { upsert: true }
  );
  await registrar(p.doc.id, 'selfie', {
    request,
    userId: p.user.id,
    ...so(p),
    detalhe: `Foto tirada pela câmera e guardada no servidor, SHA-256 ${hash}`,
  });
}

// Só quem enviou o documento vê as selfies de quem assinou.
export async function verSelfie(request) {
  const { doc, criador } = await pessoaNoDocumento(request, request.params.docId);
  if (!criador) throw erro('Sem permissão neste documento.');
  const s = doc.get('Signers')?.find(x => x.id === request.params.contato);
  if (!s) throw erro('Sem permissão neste documento.');
  const f = await tabela('selfies').findOne({ _id: chaveDe(doc.id, s.id) });
  if (!f) return { imagem: '' };
  return { imagem: `data:image/jpeg;base64,${Buffer.from(f.imagem.buffer).toString('base64')}`, em: f.em };
}
