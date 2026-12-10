// Painel do dono do sistema. Exige a conta do dono e um código confirmado nesta sessão.
import { resolveBrandContext } from '../../utils/brandContext.js';
import { COMPLETION_ACTIVITIES } from '../../utils/workflowUtils.js';
import { atividade } from './atividade.js';
import { dia, embaralhar, erro, limpo, ponteiro, tabela, telefoneLimpo } from './base.js';
import { conferirCodigo, enviarCodigo, enviarEmail } from './codigo.js';
import { planos } from './planos.js';

const master = { useMasterKey: true };
const DATA = /^\d{4}-\d{2}-\d{2}$/;
const sessao = request => embaralhar(request.user.getSessionToken());
const emCentavos = v => Math.round(Number(v) * 100);

async function soDono(request) {
  const dono = await tabela('config').findOne({ _id: 'dono' });
  if (!request.user || dono?.userId !== request.user.id) throw erro('Área só do dono do sistema.');
}
export async function admSituacao(request) {
  await soDono(request);
  const ok = await tabela('confirmacoes').findOne({
    _id: sessao(request),
    expira: { $gt: new Date() },
  });
  return { confirmado: Boolean(ok) };
}
export async function admCodigo(request) {
  await soDono(request);
  const email = request.user.get('email');
  await enviarCodigo(request, { canal: 'email', email, chave: `adm:${email}` });
  return true;
}
export async function admConfirmar(request) {
  await soDono(request);
  await conferirCodigo(`adm:${request.user.get('email')}`, request.params.codigo);
  await tabela('confirmacoes').updateOne(
    { _id: sessao(request) },
    { $set: { expira: new Date(Date.now() + 12 * 3600e3) } },
    { upsert: true }
  );
  return true;
}

const documentos = () => new Parse.Query('contracts_Document').notEqualTo('Type', 'Folder');
function situacao(d) {
  if (d.get('IsDeclined')) return 'Recusado';
  if (d.get('IsCompleted')) return 'Assinado';
  if (!d.get('SignedUrl')) return 'Rascunho';
  return d.get('ExpiryDate') < new Date() ? 'Vencido' : 'Aguardando';
}

async function resumo() {
  const dias = [...Array(30)].map((_, i) => dia(new Date(Date.now() - (29 - i) * 864e5)));
  const desde = { dia: { $gte: dias[0] } };
  const [visitas, cadastros, recebido, pedidos, enviados, assinados] = await Promise.all([
    tabela('acessos')
      .aggregate([
        { $match: desde },
        { $group: { _id: { dia: '$dia', quem: '$quem' } } },
        { $group: { _id: '$_id.dia', n: { $sum: 1 } } },
      ])
      .toArray(),
    tabela('contas')
      .aggregate([{ $match: desde }, { $group: { _id: '$dia', n: { $sum: 1 } } }])
      .toArray(),
    tabela('pagamentos')
      .aggregate([
        { $match: { dia: { $regex: `^${dia().slice(0, 7)}` } } },
        { $group: { _id: null, n: { $sum: '$centavos' } } },
      ])
      .toArray(),
    tabela('contas').countDocuments({ 'cancelamento.situacao': 'pedido' }),
    documentos().exists('SignedUrl').count(master),
    documentos().equalTo('IsCompleted', true).count(master),
  ]);
  const de = (lista, d) => lista.find(x => x._id === d)?.n || 0;
  const funil = await funilDeVendas(dias[0]);
  return {
    funil,
    dias: dias.map(d => ({ dia: d, visitas: de(visitas, d), cadastros: de(cadastros, d) })),
    recebidoMes: recebido[0]?.n || 0,
    pedidos,
    enviados,
    assinados,
  };
}

// Do primeiro acesso à contratação, nos últimos 30 dias e desde o começo.
// Visitante é anônimo (um por dia e por aparelho); quem tem conta aparece com nome nas outras abas.
async function funilDeVendas(desdeDia) {
  const visitantes = async (filtro) => {
    const [r] = await tabela('acessos')
      .aggregate([
        { $match: filtro },
        { $group: { _id: null, pessoas: { $sum: 1 }, vezes: { $sum: { $ifNull: ['$vezes', 1] } } } },
      ])
      .toArray();
    return { pessoas: r?.pessoas || 0, vezes: r?.vezes || 0 };
  };
  const contasDe = (filtro) => tabela('contas').countDocuments({ plano: { $ne: 'dono' }, ...filtro });
  const pagos = { plano: { $nin: ['gratis', 'dono', 'cancelado'] } };
  const etapas = async (desde) => {
    const periodo = desde ? { dia: { $gte: desde } } : {};
    const [site, sistema, cadastros, entraram, testaram, contrataram, cancelaram] = await Promise.all([
      visitantes({ pagina: 'site', ...periodo }),
      visitantes({ pagina: 'sistema', ...periodo }),
      contasDe(periodo),
      contasDe({ ...periodo, acessos: { $gt: 0 } }),
      contasDe({ ...periodo, enviados: { $gt: 0 } }),
      contasDe({ ...periodo, ...pagos }),
      contasDe({ ...periodo, plano: 'cancelado' }),
    ]);
    return { site, sistema, cadastros, entraram, testaram, contrataram, cancelaram };
  };
  const [mes, sempre] = await Promise.all([etapas(desdeDia), etapas(null)]);
  return { mes, sempre };
}

async function contas() {
  const lista = await tabela('contas')
    .find({ plano: { $ne: 'dono' } })
    .sort({ criadaEm: -1 })
    .limit(500)
    .toArray();
  const q = new Parse.Query('contracts_Users');
  q.containedIn(
    'UserId',
    lista.map(c => ponteiro('_User', c.userId))
  );
  q.limit(500);
  const perfis = new Map((await q.find(master)).map(p => [p.get('UserId').id, p]));
  const pagos = await tabela('pagamentos')
    .aggregate([{ $group: { _id: '$conta', n: { $sum: '$centavos' } } }])
    .toArray();
  return lista.map(({ _id, userId, ...c }) => {
    const p = perfis.get(userId);
    return {
      ...c,
      id: _id,
      recebido: pagos.find(x => x._id === _id)?.n || 0,
      nome: p?.get('Name') || '(conta removida)',
      empresa: p?.get('Company') || '',
      email: p?.get('Email') || '',
      telefone: p?.get('Phone') || '',
    };
  });
}

// O conteúdo dos documentos não aparece aqui: pertence ao cliente.
async function contratos() {
  const q = documentos().descending('createdAt').limit(200).include('ExtUserPtr', 'Signers');
  const assinou = (d, s) =>
    (d.get('AuditTrail') || []).some(
      a => COMPLETION_ACTIVITIES.includes(a?.Activity) && (a.UserPtr?.objectId || a.UserPtr?.id) === s.id
    );
  return (await q.find(master)).map(d => ({
    id: d.id,
    nome: d.get('Name'),
    escritorio: d.get('ExtUserPtr')?.get('Company') || '',
    criado: d.createdAt,
    // Rascunho vem do navegador: o que não for um contato fica de fora, para não travar a lista.
    assinam: (d.get('Signers') || [])
      .filter(s => s instanceof Parse.Object && s.className === 'contracts_Contactbook')
      .map(s => ({
        nome: limpo(s.get('Name')),
        email: limpo(s.get('Email'), 254),
        assinou: assinou(d, s),
      })),
    situacao: situacao(d),
  }));
}

const CONSULTAS = {
  resumo,
  atividade,
  planos,
  contas,
  contratos,
  recebidos: () => tabela('pagamentos').find().sort({ dia: -1, em: -1 }).limit(500).toArray(),
  recusados: () =>
    tabela('recusados')
      .find({}, { projection: { chaves: 0 } })
      .sort({ em: -1 })
      .limit(200)
      .toArray(),
};

async function encerrarSessoes(contaId) {
  const q = new Parse.Query('contracts_Users');
  q.equalTo('TenantId', ponteiro('partners_Tenant', contaId));
  q.limit(500);
  const usuarios = (await q.find(master)).map(p => ponteiro('_User', p.get('UserId').id));
  const s = new Parse.Query(Parse.Session);
  s.containedIn('user', usuarios);
  s.limit(500);
  await Parse.Object.destroyAll(await s.find(master), master);
}

const mudar = (conta, $set) => tabela('contas').updateOne({ _id: conta._id }, { $set });
const acesso = conta => new Parse.Query(Parse.User).get(conta.userId, master);

const ACOES = {
  async bloquear(conta) {
    await mudar(conta, { bloqueada: true });
    await encerrarSessoes(conta._id);
  },
  desbloquear: conta => mudar(conta, { bloqueada: false }),
  cortesia: conta => tabela('contas').updateOne({ _id: conta._id }, { $inc: { avulsos: 5 } }),
  async resetarSenha(conta) {
    await Parse.User.requestPasswordReset((await acesso(conta)).get('email'));
    await encerrarSessoes(conta._id);
  },
  async editar(conta, p) {
    const nome = limpo(p.nome);
    const empresa = limpo(p.empresa);
    const telefone = telefoneLimpo(p.telefone);
    const valor = emCentavos(p.valor || 0);
    if (!nome || !empresa || !telefone) throw erro('Confira nome, cliente e celular com DDD.');
    if (p.plano !== 'cancelado' && !(await planos()).some(x => x._id === p.plano)) throw erro('Plano inválido.');
    if (!(valor >= 0 && valor < 1e8)) throw erro('Valor inválido.');
    const franquia = Number(p.franquia || 0);
    if (!Number.isInteger(franquia) || franquia < 0 || franquia > 100000) {
      throw erro('Informe quantos documentos por mês.');
    }
    if (p.vencimento && !DATA.test(p.vencimento)) throw erro('Vencimento inválido.');
    const q = new Parse.Query('contracts_Users');
    q.equalTo('UserId', ponteiro('_User', conta.userId));
    const perfil = await q.first(master);
    const escritorio = await new Parse.Query('partners_Tenant').get(conta._id, master);
    const usuario = await acesso(conta);
    perfil.set({ Name: nome, Company: empresa, Phone: telefone });
    escritorio.set({ TenantName: empresa, ContactNumber: telefone });
    usuario.set({ name: nome, phone: telefone });
    for (const o of [perfil, escritorio, usuario]) await o.save(null, master);
    await mudar(conta, {
      plano: p.plano,
      valor,
      franquia,
      ciclo: p.ciclo === 'anual' ? 'anual' : 'mensal',
      vencimento: p.vencimento || null,
    });
  },
  async pagamento(conta, p) {
    const centavos = emCentavos(p.valor);
    if (!(centavos > 0 && centavos < 1e8)) throw erro('Informe o valor recebido.');
    if (!DATA.test(p.dia || '')) throw erro('Informe a data.');
    const avulsos = Number(p.avulsos || 0);
    if (!Number.isInteger(avulsos) || avulsos < 0 || avulsos > 10000) {
      throw erro('Quantidade de documentos avulsos inválida.');
    }
    const escritorio = await new Parse.Query('partners_Tenant').get(conta._id, master);
    await tabela('pagamentos').insertOne({
      conta: conta._id,
      escritorio: escritorio.get('TenantName'),
      centavos,
      dia: p.dia,
      forma: limpo(p.forma, 40),
      avulsos,
      em: new Date(),
    });
    if (avulsos) await tabela('contas').updateOne({ _id: conta._id }, { $inc: { avulsos } });
  },
  async concluirCancelamento(conta) {
    if (conta.cancelamento?.situacao !== 'pedido') throw erro('Não há pedido de cancelamento.');
    // Quem paga volta ao Grátis; quem já está no Grátis encerra a conta.
    const plano = conta.plano === 'gratis' ? 'cancelado' : 'gratis';
    await mudar(conta, {
      plano,
      valor: 0,
      franquia: null,
      vencimento: null,
      'cancelamento.situacao': 'concluido',
      'cancelamento.concluidoEm': new Date(),
    });
    await enviarEmail(
      (await acesso(conta)).get('email'),
      'Cancelamento concluído',
      `<p>Seu plano do ${resolveBrandContext({}).productName} foi cancelado e não haverá novas cobranças. Você ainda pode entrar e baixar seus documentos.</p>`
    );
  },
};

async function salvarPlano(id, p) {
  const preco = emCentavos(p.preco);
  const documentos = Number(p.documentos);
  const nome = limpo(p.nome, 40);
  if (!nome || !(preco >= 0 && preco < 1e8)) throw erro('Confira o nome e o preço.');
  if (!Number.isInteger(documentos) || documentos < 0 || documentos > 100000) {
    throw erro('Confira a quantidade de documentos.');
  }
  const r = await tabela('planos').updateOne({ _id: id }, { $set: { nome, preco, documentos } });
  if (!r.matchedCount) throw erro('Plano não encontrado.');
}

async function liberarRecusado(id) {
  const r = await tabela('recusados').findOne({ _id: id });
  if (!r) throw erro('Pedido não encontrado.');
  await tabela('testes').deleteMany({ _id: { $in: r.chaves } });
  await tabela('recusados').deleteOne({ _id: id });
}

export async function adm(request) {
  if (!(await admSituacao(request)).confirmado) {
    throw erro('Confirme o código para abrir a administração.');
  }
  const { acao, ...p } = request.params;
  if (Object.hasOwn(CONSULTAS, acao)) return CONSULTAS[acao](p);
  const id = String(p.id);
  if (acao === 'liberarRecusado') {
    await liberarRecusado(id);
  } else if (acao === 'salvarPlano') {
    await salvarPlano(id, p);
  } else {
    if (!Object.hasOwn(ACOES, acao)) throw erro('Ação desconhecida.');
    const conta = await tabela('contas').findOne({ _id: id, plano: { $ne: 'dono' } });
    if (!conta) throw erro('Conta não encontrada.');
    await ACOES[acao](conta, p);
  }
  await tabela('historico').insertOne({ acao, alvo: id, por: request.user.id, em: new Date() });
  return true;
}
