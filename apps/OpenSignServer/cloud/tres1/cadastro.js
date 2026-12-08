// Cadastro aberto com código e teste grátis: um por conexão (IP), máquina e telefone.
import { randomUUID } from 'node:crypto';
import { resolveBrandContext } from '../../utils/brandContext.js';
import {
  dia,
  emailLimpo,
  embaralhar,
  erro,
  ipDe,
  limitar,
  limpo,
  ponteiro,
  redeDoIp,
  tabela,
  telefoneLimpo,
} from './base.js';
import { conferirCodigo, enviarCodigo, enviarEmail, whatsappLigado } from './codigo.js';
import { contaDoUsuario, escritorioDoUsuario } from './contas.js';
import { planoDaConta, planos } from './planos.js';

const master = { useMasterKey: true };

function chavesDoTeste(request, telefone) {
  const chaves = [`ip:${embaralhar(redeDoIp(ipDe(request)))}`, `tel:${embaralhar(telefone)}`];
  const maquina = limpo(request.params.maquina, 64);
  if (!/^[\w-]{16,64}$/.test(maquina)) throw erro('Recarregue a página e tente de novo.');
  return [...chaves, `maq:${embaralhar(maquina)}`];
}

// O pedido recusado fica na Administração, onde o dono pode liberar.
async function recusar(dados, chaves) {
  await tabela('recusados').updateOne(
    { _id: dados.email },
    {
      $set: { nome: dados.nome, telefone: dados.telefone, chaves, em: new Date() },
      $inc: { vezes: 1 },
    },
    { upsert: true }
  );
  throw erro(
    'Já existe uma conta grátis nesta internet ou neste aparelho. Seu pedido ficou registrado para liberarmos.'
  );
}

async function dadosDoCadastro(request) {
  const p = request.params;
  const dados = {
    nome: limpo(p.nome),
    empresa: limpo(p.empresa) || limpo(p.nome),
    email: emailLimpo(p.email),
    telefone: telefoneLimpo(p.telefone),
    canal: p.canal === 'whatsapp' ? 'whatsapp' : 'email',
  };
  if (!dados.nome) throw erro('Preencha seu nome.');
  if (!dados.email) throw erro('Informe um e-mail válido.');
  if (!dados.telefone) throw erro('Informe um celular com DDD.');
  const perfil = new Parse.Query('contracts_Users');
  perfil.equalTo('Email', dados.email);
  if (await perfil.first(master)) throw erro('Este e-mail já tem conta. Use Entrar.');
  const acesso = new Parse.Query(Parse.User);
  acesso.equalTo('email', dados.email);
  dados.usuario = await acesso.first(master);
  // Quem já assinou algum documento tem histórico nesse e-mail: só o próprio e-mail confirma.
  if (dados.usuario && dados.canal === 'whatsapp') {
    throw erro('Para este e-mail, escolha receber o código por e-mail.');
  }
  dados.chave = `cadastro:${dados.canal === 'whatsapp' ? dados.telefone : dados.email}`;
  return dados;
}

export const configPublica = async () => ({ whatsapp: whatsappLigado(), planos: await planos() });

export async function cadastroCodigo(request) {
  const dados = await dadosDoCadastro(request);
  const chaves = chavesDoTeste(request, dados.telefone);
  if (await tabela('testes').findOne({ _id: { $in: chaves } })) await recusar(dados, chaves);
  await enviarCodigo(request, dados);
  return { enviado: true };
}

export async function cadastroCriar(request) {
  await limitar(`criar:${redeDoIp(ipDe(request))}`, 20, 3600);
  const senha = request.params.senha;
  if (typeof senha !== 'string' || senha.length < 8 || senha.length > 128) {
    throw erro('A senha precisa ter pelo menos 8 caracteres.');
  }
  const dados = await dadosDoCadastro(request);
  const chaves = chavesDoTeste(request, dados.telefone);
  await conferirCodigo(dados.chave, request.params.codigo);

  // Reserva tudo de uma vez; se algo já foi usado, desfaz só o que é deste pedido.
  const pedido = randomUUID();
  const desfazer = () => tabela('testes').deleteMany({ pedido });
  try {
    await tabela('testes').insertMany(chaves.map(_id => ({ _id, pedido, em: new Date() })));
  } catch (e) {
    await desfazer();
    if (e.code === 11000) await recusar(dados, chaves);
    throw e;
  }

  const criados = [];
  try {
    const usuario = dados.usuario || new Parse.User();
    const novo = !usuario.id;
    if (novo) usuario.set({ username: dados.email, email: dados.email });
    usuario.set({ name: dados.nome, phone: dados.telefone, password: senha });
    await usuario.save(null, master);
    if (novo) criados.push(usuario);
    const dono = ponteiro('_User', usuario.id);

    const escritorio = new Parse.Object('partners_Tenant');
    escritorio.set({
      UserId: dono,
      CreatedBy: dono,
      TenantName: dados.empresa,
      EmailAddress: dados.email,
      ContactNumber: dados.telefone,
      IsActive: true,
    });
    await escritorio.save(null, master);
    criados.push(escritorio);

    const perfil = new Parse.Object('contracts_Users');
    perfil.set({
      UserId: dono,
      UserRole: 'contracts_User',
      Name: dados.nome,
      Email: dados.email,
      Phone: dados.telefone,
      Company: dados.empresa,
      TenantId: ponteiro('partners_Tenant', escritorio.id),
      Timezone: 'America/Sao_Paulo',
    });
    const acl = new Parse.ACL();
    acl.setReadAccess(usuario.id, true);
    acl.setWriteAccess(usuario.id, true);
    perfil.setACL(acl);
    await perfil.save(null, master);
    criados.push(perfil);

    await tabela('contas').insertOne({
      _id: escritorio.id,
      userId: usuario.id,
      plano: 'gratis',
      bloqueada: false,
      confirmadoPor: dados.canal,
      criadaEm: new Date(),
      dia: dia(),
    });
  } catch (e) {
    for (const o of criados.reverse()) await o.destroy(master).catch(() => {});
    await desfazer();
    console.error('cadastro falhou:', e.message);
    throw erro('Não conseguimos criar a conta agora. Tente de novo em alguns minutos.');
  }
  await tabela('recusados').deleteOne({ _id: dados.email });
  return { criada: true };
}

// Conta visitas sem cookie: cada pessoa vale uma por dia, e o endereço dela não fica guardado.
export async function visita(request) {
  const hoje = dia();
  const pagina = request.params.pagina === 'site' ? 'site' : 'sistema';
  const navegador = request.headers?.['user-agent'] || '';
  const quem = embaralhar(`${hoje}|${redeDoIp(ipDe(request))}|${navegador}`);
  await tabela('acessos').updateOne(
    { _id: `${hoje}|${pagina}|${quem}` },
    { $inc: { vezes: 1 }, $setOnInsert: { dia: hoje, pagina, quem } },
    { upsert: true }
  );
  return true;
}

export async function minhaConta(request) {
  if (!request.user) throw erro('Entre na sua conta.');
  const c = await contaDoUsuario(request.user.id);
  if (!c) throw erro('Conta não encontrada.');
  const plano = await planoDaConta(c);
  return {
    plano: c.plano,
    nomePlano: plano.nome,
    franquia: plano.documentos,
    atrasado: plano.atrasado,
    total: Boolean(plano.total),
    usados: plano.total
      ? c.gratisUsados || 0
      : c.uso?.mes === dia().slice(0, 7)
        ? c.uso.n
        : 0,
    avulsos: c.avulsos || 0,
    ciclo: c.ciclo,
    valor: c.valor || 0,
    vencimento: c.vencimento,
    cancelamento: c.cancelamento,
    responsavel: c.userId === request.user.id,
  };
}

export async function pedirCancelamento(request) {
  if (!request.user) throw erro('Entre na sua conta.');
  const _id = (await escritorioDoUsuario(request.user.id)) || '-';
  const filtro = { _id, userId: request.user.id, plano: { $nin: ['dono', 'cancelado'] } };
  if (request.params.desistir) {
    await tabela('contas').updateOne(
      { ...filtro, 'cancelamento.situacao': 'pedido' },
      { $unset: { cancelamento: '' } }
    );
    return true;
  }
  const r = await tabela('contas').updateOne(
    { ...filtro, 'cancelamento.situacao': { $ne: 'pedido' } },
    {
      $set: {
        cancelamento: {
          situacao: 'pedido',
          em: new Date(),
          motivo: limpo(request.params.motivo, 500),
        },
      },
    }
  );
  if (!r.modifiedCount) throw erro('Não há plano para cancelar, ou o pedido já foi feito.');
  avisarCancelamento(request.user.get('email')).catch(e =>
    console.error('aviso de cancelamento:', e.message)
  );
  return true;
}

async function avisarCancelamento(email) {
  const marca = resolveBrandContext({}).productName;
  await enviarEmail(
    email,
    'Recebemos seu pedido de cancelamento',
    `<p>Recebemos o seu pedido de cancelamento do ${marca}. Você será avisado quando ele for concluído.</p>`
  );
  const dono = await tabela('config').findOne({ _id: 'dono' });
  const u = await new Parse.Query(Parse.User).get(dono.userId, master);
  await enviarEmail(
    u.get('email'),
    'Novo pedido de cancelamento',
    '<p>Um cliente pediu cancelamento. Abra a Administração para ver.</p>'
  );
}
