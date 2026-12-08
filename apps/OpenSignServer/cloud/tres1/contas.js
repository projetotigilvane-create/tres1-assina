// Conta = um escritório (partners_Tenant). Guarda plano, bloqueio, teste e cancelamento.
import { dia, erro, limitar, ponteiro, tabela } from './base.js';
import { conferirArquivos } from './arquivo.js';
import { planoDaConta } from './planos.js';

const BLOQUEADA = 'Esta conta está bloqueada. Fale com o suporte.';

export async function escritorioDoUsuario(userId) {
  if (!userId) return;
  const q = new Parse.Query('contracts_Users');
  q.equalTo('UserId', ponteiro('_User', userId));
  q.notEqualTo('IsDisabled', true);
  return (await q.first({ useMasterKey: true }))?.get('TenantId')?.id;
}
export async function contaDoUsuario(userId) {
  const id = await escritorioDoUsuario(userId);
  return id ? tabela('contas').findOne({ _id: id }) : null;
}

// O primeiro administrador criado é o dono do sistema.
export async function registrarDono(userId, escritorioId) {
  await tabela('contas').updateOne(
    { _id: escritorioId },
    { $set: { userId, plano: 'dono', bloqueada: false }, $setOnInsert: { criadaEm: new Date() } },
    { upsert: true }
  );
  await tabela('config').updateOne({ _id: 'dono' }, { $setOnInsert: { userId } }, { upsert: true });
}

// Gasta um documento da conta, sem deixar dois pedidos simultâneos passarem do limite.
async function gastarDocumento(conta) {
  const t = tabela('contas');
  const _id = conta._id;
  const mes = dia().slice(0, 7);
  await t.updateOne({ _id, 'uso.mes': { $ne: mes } }, { $set: { uso: { mes, n: 0 } } });
  const daFranquia = await t.updateOne(
    { _id, 'uso.mes': mes, 'uso.n': { $lt: (await planoDaConta(conta)).documentos } },
    { $inc: { 'uso.n': 1 } }
  );
  if (daFranquia.modifiedCount) return;
  const avulso = await t.updateOne({ _id, avulsos: { $gt: 0 } }, { $inc: { avulsos: -1 } });
  if (!avulso.modifiedCount) {
    throw erro('Os documentos deste mês acabaram. Peça um pacote avulso ou um plano maior.');
  }
}

// Rascunho é livre. O que conta é o envio: um documento com cinco assinaturas vale um.
// A ficha de quem envia vem sempre do servidor: é ela que diz quem assina o próprio documento.
export async function identificarDono({ object, original, user, master }) {
  if (master) return;
  if (original && object.dirty('Type')) throw erro('Este dado não pode ser alterado aqui.');
  if (original && !object.dirty('ExtUserPtr')) return;
  const q = new Parse.Query('contracts_Users');
  q.equalTo('UserId', ponteiro('_User', user?.id || '-'));
  const ficha = await q.first({ useMasterKey: true });
  if (!ficha) throw erro('Crie uma conta para enviar documentos.');
  if (object.get('ExtUserPtr')?.id !== ficha.id) {
    object.set('ExtUserPtr', ponteiro('contracts_Users', ficha.id));
  }
}

export async function autorizarDocumento(request) {
  const { object, original, master, user } = request;
  if (!master) {
    if (!original && object.get('CreatedBy')?.id !== user?.id) {
      throw erro('Crie uma conta para enviar documentos.');
    }
    if (original && original.get('CreatedBy')?.id !== user?.id) {
      throw erro('Só quem enviou altera este documento.');
    }
    const fixos = ['AuditTrail', 'IsCompleted', 'DocumentHash', 'CertificateUrl'];
    if (original) fixos.push('CreatedBy');
    if (original?.get('SignedUrl')) {
      fixos.push('URL', 'SignedUrl', 'Placeholders', 'Signers', 'DocSentAt', 'ExtUserPtr', 'SenderName', 'SenderMail');
      if (original.get('AuditTrail')?.length) fixos.push('Name', 'Note');
    }
    if (fixos.some(c => (original ? object.dirty(c) : object.get(c) !== undefined))) {
      throw erro('Documento já enviado não pode ser alterado.');
    }
  }
  // Nasce já fechado para o dono; quem assina entra depois, só para ler.
  const criador = object.get('CreatedBy')?.id;
  if (!original && criador) object.setACL(new Parse.ACL({ [criador]: { read: true, write: true } }));
  const enviando = !original?.get('SignedUrl') && object.get('SignedUrl');
  if (original && !enviando) return;
  const conta = await contaDoUsuario((original || object).get('CreatedBy')?.id);
  if (!conta) throw erro('Crie uma conta para enviar documentos.');
  if (conta.bloqueada) throw erro(BLOQUEADA);
  if (conta.plano === 'cancelado') throw erro('Esta conta foi cancelada.');
  if (!enviando) return;
  if (conta.plano !== 'dono') await gastarDocumento(conta);
  await tabela('contas').updateOne({ _id: conta._id }, { $inc: { enviados: 1 } });
}

// Envio de e-mail só para quem entrou, com limite por dia.
export async function autorizarEmail(request) {
  if (request.master) return;
  if (!request.user) throw erro('Entre na sua conta.', Parse.Error.INVALID_SESSION_TOKEN);
  const conta = await contaDoUsuario(request.user.id);
  if (conta?.bloqueada) throw erro(BLOQUEADA);
  const pago = conta && !['gratis', 'cancelado'].includes(conta.plano);
  await limitar(`email:${conta?._id || request.user.id}`, pago ? 400 : 20, 86400, 'Limite de e-mails do dia atingido.');
}

// Nenhum navegador cria perfil nem muda o próprio cargo ou escritório.
export async function protegerPerfil(request) {
  if (request.master) return;
  if (!request.original) throw erro('Cadastro só pela página de cadastro.');
  const fixos = ['UserRole', 'TenantId', 'OrganizationId', 'TeamIds', 'UserId', 'Email', 'CreatedBy'];
  if (fixos.some(c => request.object.dirty(c))) throw erro('Este dado não pode ser alterado aqui.');
  if (request.user && request.original.get('UserId')?.id === request.user.id) {
    if (request.object.dirty('IsDisabled')) throw erro('Este dado não pode ser alterado aqui.');
    return;
  }
  const q = new Parse.Query('contracts_Users');
  q.equalTo('UserId', ponteiro('_User', request.user?.id || '-'));
  q.containedIn('UserRole', ['contracts_Admin', 'contracts_OrgAdmin']);
  q.notEqualTo('IsDisabled', true);
  const escritorio = (await q.first({ useMasterKey: true }))?.get('TenantId')?.id;
  if (!escritorio || escritorio !== request.original.get('TenantId')?.id) {
    throw erro('Sem permissão.');
  }
}

// Sem isto, alguém poderia criar antes uma conta com o e-mail de um cliente e assinar por ele.
export async function protegerUsuario(request) {
  if (request.master) return;
  await conferirArquivos(request);
  if (!request.original) {
    if (await tabela('config').findOne({ _id: 'dono' })) {
      throw erro('Cadastro só pela página de cadastro.');
    }
    // Na internet o dono nasce só no addadmin, depois do código enviado ao e-mail dele.
    if (process.env.DONO_EMAIL) throw erro('Cadastro só pela página de cadastro.');
    return;
  }
  if (request.object.dirty('email') || request.object.dirty('username')) {
    throw erro('O e-mail de acesso não pode ser alterado aqui.');
  }
}

export async function antesDeEntrar(request) {
  if ((await contaDoUsuario(request.object.id))?.bloqueada) throw erro(BLOQUEADA);
}
export async function depoisDeEntrar(request) {
  const id = await escritorioDoUsuario(request.object.id);
  if (!id) return;
  await tabela('contas').updateOne(
    { _id: id },
    { $set: { ultimoAcesso: new Date() }, $inc: { acessos: 1 } }
  );
}
