// Registro de tudo o que acontece com um documento. Só se acrescenta, nunca se altera.
// Cada linha leva o resumo (hash) da anterior: mexer em uma quebra todas as seguintes.
import { createHash } from 'node:crypto';
import { emailLimpo, erro, ipDe, limpo, tabela } from './base.js';

export const EVENTOS = {
  enviado: 'Documento preparado para assinatura',
  convite: 'Convite enviado por e-mail',
  whatsapp: 'Mensagem com o link aberta no WhatsApp de quem enviou',
  conviteFalhou: 'Convite por e-mail não enviado',
  emailTrocado: 'E-mail de quem assina alterado por quem enviou',
  codigo: 'Código de confirmação enviado',
  codigoCerto: 'Código recebido e confirmado',
  aberto: 'Documento aberto',
  termos: 'Termos lidos e aceitos',
  selfie: 'Selfie tirada pela câmera',
  rogo: 'Cliente que não sabe assinar indicado (assinatura a rogo)',
  rogoOuviu: 'Documento lido em voz alta para o cliente',
  rogoProva: 'Prova do cliente guardada',
  rogoAceite: 'Cliente declarou concordar (assinatura a rogo)',
  assinou: 'Documento lido e assinatura confirmada',
  falhou: 'Assinatura não concluída por falha',
  recusou: 'Assinatura recusada',
  prazo: 'Prazo para assinar alterado por quem enviou',
  concluido: 'Documento concluído',
  copia: 'Documento final enviado por e-mail',
  copiaFalhou: 'Documento final não enviado por e-mail',
};

export const sha256 = v => createHash('sha256').update(v).digest('hex');
const resumo = l =>
  sha256(
    JSON.stringify([l.doc, l.n, l.evento, l.em.toISOString(), l.userId, l.nome, l.email, l.ip, l.navegador, l.detalhe, l.anterior])
  );

let indice;
export async function registrar(doc, evento, { request, userId, nome, email, detalhe } = {}) {
  const t = tabela('trilha');
  indice ??= t.createIndex({ doc: 1, n: 1 }, { unique: true });
  await indice;
  for (let vez = 0; ; vez++) {
    const ultima = await t.findOne({ doc }, { sort: { n: -1 } });
    const linha = {
      doc,
      n: (ultima?.n || 0) + 1,
      evento,
      em: new Date(),
      userId: userId || '',
      nome: limpo(nome, 200),
      email: limpo(email, 500),
      ip: request ? ipDe(request) : '',
      navegador: request ? limpo(request.headers?.['user-agent'], 300) : '',
      detalhe: limpo(detalhe, 500),
      anterior: ultima?.hash || '',
    };
    linha.hash = resumo(linha);
    try {
      await t.insertOne(linha);
      return linha;
    } catch (e) {
      // Dois registros no mesmo instante: tenta de novo com o próximo número.
      if (e.code !== 11000 || vez > 20) throw e;
    }
  }
}

// Tempo entre dois momentos, até os segundos.
export function duracao(de, ate) {
  let s = Math.max(0, Math.round((new Date(ate) - new Date(de)) / 1000));
  const partes = [['dia', 86400], ['h', 3600], ['min', 60], ['s', 1]].map(([nome, vale]) => {
    const n = Math.floor(s / vale);
    s -= n * vale;
    return n ? `${n} ${nome === 'dia' && n > 1 ? 'dias' : nome}` : '';
  });
  return partes.filter(Boolean).join(' ') || '0 s';
}

// O cronômetro de cada pessoa começa no envio a ela.
export function temposDe(linhas, { userId, email }) {
  const meus = linhas.filter(l => userId && l.userId === userId);
  const envio =
    linhas.find(l => ['convite', 'whatsapp'].includes(l.evento) && l.email === email) ||
    linhas.find(l => l.evento === 'enviado');
  return {
    enviado: envio?.em,
    aberto: meus.find(l => l.evento === 'aberto')?.em,
    assinado: meus.findLast(l => l.evento === 'assinou')?.em,
  };
}

export const trilhaDe = doc => tabela('trilha').find({ doc }).sort({ n: 1 }).toArray();

export function trilhaIntacta(linhas) {
  return linhas.every(
    (l, i) => l.n === i + 1 && l.anterior === (linhas[i - 1]?.hash || '') && l.hash === resumo(l)
  );
}

// Algumas telas originais mandam a sessão em outro cabeçalho.
export async function usuarioDe(request) {
  if (request.user) return request.user;
  const sessao = request.headers?.sessiontoken;
  if (!sessao) return;
  const q = new Parse.Query('_Session');
  q.equalTo('sessionToken', sessao);
  q.greaterThan('expiresAt', new Date());
  q.include('user');
  return (await q.first({ useMasterKey: true }))?.get('user');
}

// Só vale quem entrou com o mesmo e-mail para o qual o documento foi enviado.
export const mesmoEmail = (user, email) =>
  Boolean(emailLimpo(email)) && emailLimpo(user?.get('email')) === emailLimpo(email);

// Devolve o documento e quem a pessoa é nele: quem enviou ou um dos que assinam.
export async function pessoaNoDocumento(request, docId) {
  const user = await usuarioDe(request);
  if (!user) throw erro('Entre com o código enviado a você.', Parse.Error.INVALID_SESSION_TOKEN);
  if (typeof docId !== 'string') throw erro('Documento não encontrado.');
  const q = new Parse.Query('contracts_Document');
  q.include('Signers', 'ExtUserPtr');
  q.equalTo('objectId', docId);
  q.notEqualTo('IsArchive', true);
  q.notEqualTo('Type', 'Folder');
  const doc = await q.first({ useMasterKey: true });
  // Antes do envio o arquivo ainda pode mudar: ninguém aceita nem assina um rascunho.
  const contato = doc?.get('SignedUrl') && doc.get('Signers')?.find(
    s => s.get('UserId')?.id === user.id && mesmoEmail(user, s.get('Email'))
  );
  const criador = doc?.get('CreatedBy')?.id === user.id;
  if (!contato && !criador) throw erro('Sem permissão neste documento.');
  const perfil = contato || doc.get('ExtUserPtr');
  return { doc, user, contato, criador, nome: perfil.get('Name'), email: perfil.get('Email') };
}

export async function verTrilha(request) {
  const { doc, criador } = await pessoaNoDocumento(request, request.params.docId);
  if (!criador) throw erro('Só quem enviou vê o registro completo.');
  const linhas = await trilhaDe(doc.id);
  return {
    nome: doc.get('Name'),
    intacta: trilhaIntacta(linhas),
    pessoas: (doc.get('Signers') || []).map(s => ({
      nome: s.get('Name'),
      email: s.get('Email'),
      contato: s.id,
      selfie: linhas.some(l => l.evento === 'selfie' && l.userId && l.userId === s.get('UserId')?.id),
      ...temposDe(linhas, { userId: s.get('UserId')?.id, email: s.get('Email') }),
    })),
    linhas: linhas.map(({ em, evento, nome, email, ip, detalhe }) => ({
      em,
      evento: EVENTOS[evento],
      nome,
      email,
      ip,
      detalhe,
    })),
  };
}

export async function registrarAbertura(request, docId) {
  const p = await pessoaNoDocumento(request, docId);
  const recente = await tabela('trilha').findOne({
    doc: docId,
    evento: 'aberto',
    userId: p.user.id,
    em: { $gt: new Date(Date.now() - 6e5) },
  });
  if (!recente) await registrar(docId, 'aberto', { request, userId: p.user.id, ...so(p) });
  return p;
}
export async function registrarWhatsapp(request) {
  const { doc, user, criador } = await pessoaNoDocumento(request, request.params.docId);
  const s = doc.get('Signers')?.find(x => x.id === request.params.contato);
  if (!criador || !s) throw erro('Sem permissão neste documento.');
  // Fica em nome de quem recebe; o envio de verdade acontece no WhatsApp, fora do sistema.
  await registrar(doc.id, 'whatsapp', { request, nome: s.get('Name'), email: s.get('Email'), detalhe: `Aberta por ${user.get('email')}` });
}

export const so = ({ nome, email }) => ({ nome, email });
