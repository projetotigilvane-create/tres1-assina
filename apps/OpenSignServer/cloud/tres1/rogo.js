// Assinatura a rogo: o cliente que não sabe assinar confirma pelo celular (ouve o documento,
// tira selfie, fotografa o documento de identidade e grava um vídeo dizendo que concorda).
// Depois assinam a pessoa que assina a rogo e duas testemunhas, cada uma pelo seu link.
// As provas do cliente ficam só neste servidor: fora do PDF e nunca enviadas a outro serviço.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Binary } from 'mongodb';
import { erro, ipDe, limitar, limpo, redeDoIp, telefoneLimpo, tabela } from './base.js';
import { lerArquivo } from './arquivo.js';
import { pessoaNoDocumento, registrar } from './trilha.js';

const resumo = v => createHash('sha256').update(String(v)).digest();
const hex = v => resumo(v).toString('hex');
const texto = v => (typeof v === 'string' && /^[A-Za-z0-9]{1,40}$/.test(v) ? v : '');
const CODIGO = 72 * 3600e3;
const ACESSO = 24 * 3600e3;

export const PROVAS = {
  selfie: { rotulo: 'Selfie', tipos: ['image/jpeg'], max: 1.5e6, obrigatoria: true },
  docfrente: { rotulo: 'Documento de identidade (frente)', tipos: ['image/jpeg'], max: 1.5e6, obrigatoria: true },
  docverso: { rotulo: 'Documento de identidade (verso)', tipos: ['image/jpeg'], max: 1.5e6, obrigatoria: false },
  video: { rotulo: 'Vídeo dizendo que concorda', tipos: ['video/webm', 'video/mp4'], max: 12e6, obrigatoria: true },
};

const configDe = docId => tabela('rogo').findOne({ _id: docId });
const assinaturas = doc => (doc.get('AuditTrail') || []).filter(x => x.Activity === 'Signed').length;

// Quem enviou indica o cliente, quem assina a rogo e as duas testemunhas.
export async function rogoConfigurar(request) {
  const { docId, rogado, testemunhas } = request.params;
  const { doc, criador } = await pessoaNoDocumento(request, docId);
  if (!criador) throw erro('Só quem enviou o documento faz isso.');
  if (assinaturas(doc) || doc.get('IsCompleted')) throw erro('Alguém já assinou: não dá para mudar quem assina a rogo.');
  const atual = await configDe(doc.id);
  if (atual?.aceite) throw erro('O cliente já confirmou: não dá para mudar.');
  const nome = limpo(request.params.nome, 120);
  if (nome.length < 3) throw erro('Escreva o nome completo do cliente.');
  const telefone = telefoneLimpo(request.params.telefone);
  if (!telefone) throw erro('Informe o celular do cliente com DDD.');
  const ids = [rogado, ...(Array.isArray(testemunhas) ? testemunhas : [])].map(texto);
  const pessoas = ids.map(id => doc.get('Signers')?.find(s => s.id === id));
  if (ids.length !== 3 || new Set(ids).size !== 3 || pessoas.some(p => !p)) {
    throw erro('Escolha três pessoas diferentes do documento: quem assina a rogo e as duas testemunhas.');
  }
  await tabela('rogo').updateOne(
    { _id: doc.id },
    { $set: { nome, telefone, rogado: ids[0], testemunhas: ids.slice(1), criado: new Date() }, $setOnInsert: { aceite: null } },
    { upsert: true }
  );
  const [r, t1, t2] = pessoas.map(p => p.get('Name'));
  await registrar(doc.id, 'rogo', {
    request,
    nome,
    detalhe: `Assina a rogo: ${r}. Testemunhas: ${t1} e ${t2}. Indicado por quem enviou.`,
  });
}

// Código para o cliente, entregue por quem enviou na segunda mensagem do WhatsApp.
export async function rogoCodigo(request) {
  const { doc, user, criador } = await pessoaNoDocumento(request, request.params.docId);
  if (!criador) throw erro('Só quem enviou o documento faz isso.');
  const c = await configDe(doc.id);
  if (!c) throw erro('Indique antes quem assina a rogo e as testemunhas.');
  await limitar(`rogo-codigo:${doc.id}`, 10, 3600, 'Muitos códigos pedidos. Espere um pouco.');
  const codigo = String(randomInt(0, 1e6)).padStart(6, '0');
  await tabela('rogo').updateOne(
    { _id: doc.id },
    { $set: { codigo: { hash: hex(codigo), erros: 0, expira: new Date(Date.now() + CODIGO) } } }
  );
  await registrar(doc.id, 'codigo', {
    request,
    nome: c.nome,
    detalhe: `Por WhatsApp, para o cliente que não sabe assinar, entregue por quem enviou (${user.get('email')})`,
  });
  return { codigo, telefone: c.telefone };
}

// Pública: o cliente entra com o código e recebe uma chave que vale 24 horas, só para este documento.
export async function rogoEntrar(request) {
  const docId = texto(request.params.docId);
  const codigo = String(request.params.codigo ?? '').replace(/\D/g, '');
  await limitar(`rogo-entrar-ip:${redeDoIp(ipDe(request))}`, 30, 3600);
  if (!docId || codigo.length !== 6) throw erro('Digite os 6 números do código.');
  // A tentativa é contada antes de conferir, numa operação só: pedidos ao mesmo tempo não passam de 5.
  const c = await tabela('rogo').findOneAndUpdate(
    { _id: docId, 'codigo.erros': { $lt: 5 }, 'codigo.expira': { $gt: new Date() } },
    { $inc: { 'codigo.erros': 1 } },
    { returnDocument: 'after' }
  );
  if (!c) {
    const v = await configDe(docId);
    throw erro(
      v?.codigo && v.codigo.expira > new Date()
        ? 'Código bloqueado depois de muitas tentativas. Peça um novo a quem enviou.'
        : 'Este código venceu ou não existe. Peça um novo a quem enviou o documento.'
    );
  }
  if (!timingSafeEqual(resumo(codigo), Buffer.from(c.codigo.hash, 'hex'))) {
    throw erro('Código errado. Confira a outra mensagem do WhatsApp.');
  }
  // Acertou: desfaz só esta tentativa (os erros de antes continuam contando).
  await tabela('rogo').updateOne({ _id: docId, 'codigo.hash': c.codigo.hash, 'codigo.erros': { $gt: 0 } }, { $inc: { 'codigo.erros': -1 } });
  const chave = randomBytes(24).toString('hex');
  const acessos = [...(c.acessos || []).filter(a => a.expira > new Date()).slice(-4), { hash: hex(chave), expira: new Date(Date.now() + ACESSO) }];
  await tabela('rogo').updateOne({ _id: docId }, { $set: { acessos } });
  await registrar(docId, 'codigoCerto', { request, nome: c.nome, detalhe: 'Por WhatsApp, cliente que não sabe assinar' });
  return { chave };
}

async function acessoDo(request) {
  const docId = texto(request.params.docId);
  const chave = typeof request.params.chave === 'string' ? request.params.chave : '';
  await limitar(`rogo-acesso-ip:${redeDoIp(ipDe(request))}`, 600, 3600);
  const c = docId && chave && (await configDe(docId));
  if (!c || !(c.acessos || []).some(a => a.hash === hex(chave) && a.expira > new Date())) {
    throw erro('Este acesso venceu. Abra de novo o link do WhatsApp.', Parse.Error.INVALID_SESSION_TOKEN);
  }
  const doc = await new Parse.Query('contracts_Document').get(docId, { useMasterKey: true });
  return { c, doc };
}

const provasDe = async docId =>
  Object.fromEntries(
    (await tabela('rogoProvas').find({ doc: docId }, { projection: { dados: 0 } }).toArray()).map(p => [p.tipo, p])
  );

export async function rogoSituacao(request) {
  const { c, doc } = await acessoDo(request);
  const provas = await provasDe(doc.id);
  return {
    nome: c.nome,
    documento: doc.get('Name'),
    ouviu: Boolean(c.ouviu),
    aceite: c.aceite,
    provas: Object.fromEntries(Object.keys(PROVAS).map(t => [t, Boolean(provas[t])])),
  };
}

export async function rogoPdf(request) {
  const { doc } = await acessoDo(request);
  return { pdf: (await lerArquivo(doc.get('SignedUrl'))).toString('base64') };
}

export async function rogoOuviu(request) {
  const { c, doc } = await acessoDo(request);
  if (c.aceite) return;
  await tabela('rogo').updateOne({ _id: doc.id }, { $set: { ouviu: new Date() } });
  await registrar(doc.id, 'rogoOuviu', { request, nome: c.nome, detalhe:
      request.params.como === 'pessoa'
        ? 'O celular não tinha leitura em voz alta: o cliente informou que alguém leu o documento para ele'
        : 'Leitura do documento inteiro em voz alta, no celular do cliente',
  });
}

const assinatura = {
  'image/jpeg': d => d[0] === 0xff && d[1] === 0xd8 && d.at(-2) === 0xff && d.at(-1) === 0xd9,
  'video/webm': d => d.readUInt32BE(0) === 0x1a45dfa3,
  'video/mp4': d => d.subarray(4, 8).toString('latin1') === 'ftyp',
};
export async function rogoProva(request) {
  const { c, doc } = await acessoDo(request);
  if (c.aceite) throw erro('Você já confirmou este documento.');
  const tipo = request.params.tipo;
  const regra = Object.hasOwn(PROVAS, tipo) && PROVAS[tipo];
  if (!regra) throw erro('Prova desconhecida.');
  await limitar(`rogo-prova:${doc.id}`, 40, 3600, 'Muitos envios. Espere um pouco.');
  const m = /^data:([a-z]+\/[a-z0-9]+)(?:;[^,]*)?;base64,([A-Za-z0-9+/=]+)$/.exec(
    typeof request.params.dados === 'string' ? request.params.dados : ''
  );
  const mime = m?.[1];
  const dados = m && Buffer.from(m[2], 'base64');
  if (!dados || !regra.tipos.includes(mime) || dados.length < 2000 || dados.length > regra.max || !assinatura[mime](dados)) {
    throw erro(tipo === 'video' ? 'Vídeo inválido. Grave de novo.' : 'Foto inválida. Tire de novo.');
  }
  const hash = createHash('sha256').update(dados).digest('hex');
  await tabela('rogoProvas').replaceOne(
    { _id: `${doc.id}:${tipo}` },
    { doc: doc.id, tipo, mime, dados: new Binary(dados), hash, em: new Date() },
    { upsert: true }
  );
  await registrar(doc.id, 'rogoProva', { request, nome: c.nome, detalhe: `${regra.rotulo}, guardada no servidor, SHA-256 ${hash}` });
}

export async function rogoAceitar(request) {
  const { c, doc } = await acessoDo(request);
  if (c.aceite) return;
  if (request.params.concordo !== true) throw erro('Toque em "Concordo" para confirmar.');
  if (!c.ouviu) throw erro('Ouça o documento antes de confirmar.');
  const provas = await provasDe(doc.id);
  const falta = Object.entries(PROVAS).find(([t, r]) => r.obrigatoria && !provas[t]);
  if (falta) throw erro(`Falta: ${falta[1].rotulo}.`);
  await tabela('rogo').updateOne({ _id: doc.id }, { $set: { aceite: new Date() } });
  await registrar(doc.id, 'rogoAceite', {
    request,
    nome: c.nome,
    detalhe: 'Declarou não saber assinar e concordar com o documento, em vídeo, depois de ouvir a leitura',
  });
}

// Quem enviou acompanha e vê as provas.
export async function rogoDono(request) {
  const { doc, criador } = await pessoaNoDocumento(request, request.params.docId);
  if (!criador) throw erro('Sem permissão neste documento.');
  const c = await configDe(doc.id);
  if (!c) return { ativo: false };
  const tipo = request.params.tipo;
  if (tipo) {
    const p = Object.hasOwn(PROVAS, tipo) && (await tabela('rogoProvas').findOne({ _id: `${doc.id}:${tipo}` }));
    return p ? { dados: `data:${p.mime};base64,${Buffer.from(p.dados.buffer).toString('base64')}` } : { dados: '' };
  }
  const nome = id => doc.get('Signers')?.find(s => s.id === id)?.get('Name') || '';
  const provas = await provasDe(doc.id);
  return {
    ativo: true,
    nome: c.nome,
    telefone: c.telefone,
    rogado: c.rogado,
    testemunhas: c.testemunhas,
    nomes: { rogado: nome(c.rogado), testemunhas: c.testemunhas.map(nome) },
    ouviu: c.ouviu || null,
    aceite: c.aceite,
    provas: Object.fromEntries(Object.keys(PROVAS).map(t => [t, Boolean(provas[t])])),
  };
}

// Ninguém assina antes de o cliente confirmar.
export async function exigirAceiteRogo(docId) {
  const c = await configDe(docId);
  if (c && !c.aceite) throw erro('Aguarde: o cliente que não sabe assinar ainda não confirmou o documento pelo celular.');
}

// Para a folha de provas.
export const rogoDaFolha = configDe;
