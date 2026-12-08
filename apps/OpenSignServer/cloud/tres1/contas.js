// Conta = um escritório (partners_Tenant). Guarda plano, bloqueio, teste e cancelamento.
import { anotarEntrada } from './atividade.js';
import { dia, erro, limitar, ponteiro, tabela } from './base.js';
import { conferirArquivos } from './arquivo.js';
import { idDoLugar, isParticipantBasic } from '../../utils/workflowUtils.js';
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
  const { documentos, total } = await planoDaConta(conta);
  await t.updateOne({ _id, 'uso.mes': { $ne: mes } }, { $set: { uso: { mes, n: 0 } } });
  // O Grátis não renova no mês seguinte, nem para quem já pagou e voltou.
  const daFranquia = total
    ? await t.updateOne(
        { _id, gratisUsados: { $not: { $gte: documentos } } },
        { $inc: { gratisUsados: 1 } }
      )
    : await t.updateOne(
        { _id, 'uso.mes': mes, 'uso.n': { $lt: documentos } },
        { $inc: { 'uso.n': 1 } }
      );
  if (daFranquia.modifiedCount) return;
  const avulso = await t.updateOne({ _id, avulsos: { $gt: 0 } }, { $inc: { avulsos: -1 } });
  if (!avulso.modifiedCount) {
    throw erro(
      total
        ? 'Seu documento grátis já foi usado. Para enviar mais, peça um plano ou um pacote avulso.'
        : 'Os documentos deste mês acabaram. Peça um pacote avulso ou um plano maior.'
    );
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

// Pasta só organiza: se aceitasse arquivo ou pessoas, seria um documento sem nenhuma das travas.
const DE_PASTA = ['Name', 'Type', 'Folder', 'CreatedBy', 'ExtUserPtr', 'IsArchive', 'ACL'];
export function autorizarPasta({ object, original, master, user }) {
  if (master) return;
  if ((original || object).get('CreatedBy')?.id !== user?.id) throw erro('Sem permissão nesta pasta.');
  const proibido = object.dirtyKeys().some(c => !DE_PASTA.includes(c));
  if (proibido || (original && object.dirty('CreatedBy'))) throw erro('Uma pasta guarda só o nome.');
  object.setACL(new Parse.ACL({ [user.id]: { read: true, write: true } }));
}

// Modelo: só quem criou altera.
export async function autorizarModelo(request) {
  const { object, original, master, user } = request;
  if (master) return;
  await identificarDono(request);
  if ((original || object).get('CreatedBy')?.id !== user?.id || (original && object.dirty('CreatedBy'))) {
    throw erro('Só quem criou altera este modelo.');
  }
  object.setACL(new Parse.ACL({ [user.id]: { read: true, write: true } }));
}

// Números absurdos viram datas impossíveis.
export function conferirPrazos(object) {
  for (const c of ['TimeToCompleteDays', 'RemindOnceInEvery']) {
    const v = object.get(c);
    if (v && !(Number.isInteger(v) && v > 0 && v <= 3650)) throw erro('Confira o prazo e os lembretes.');
  }
  const vezes = (object.get('TimeToCompleteDays') || 15) / (object.get('RemindOnceInEvery') || 5);
  if (object.get('AutomaticReminders') && vezes > 15) throw erro('São permitidos até 15 lembretes.');
}

// Cada pessoa do documento precisa ter o seu lugar de assinar, e cada lugar a sua pessoa.
function conferirPessoas(object) {
  const pessoas = (object.get('Signers') || []).map(s => s.id || s.objectId);
  const lugares = (object.get('Placeholders') || []).filter(isParticipantBasic);
  if (!pessoas.length && !object.get('SentToOthers')) return; // "Assine você mesmo"
  const donos = lugares.map(idDoLugar).filter(Boolean);
  const assina = l => l.placeHolder?.some(p => p.pos?.some(c => !c.type || c.type === 'signature'));
  const certo =
    lugares.length > 0 &&
    new Set(pessoas).size === pessoas.length &&
    new Set(donos).size === donos.length &&
    pessoas.length === donos.length &&
    pessoas.every(id => donos.includes(id)) &&
    lugares.every(l => assina(l) && (idDoLugar(l) || l.email));
  if (!certo) throw erro('Marque um lugar de assinatura para cada pessoa.');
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
    const fixos = [
      'AuditTrail', 'IsCompleted', 'DocumentHash', 'CertificateUrl',
      'IsDeclined', 'DeclineBy', 'DeclineReason',
    ];
    if (original) fixos.push('CreatedBy');
    if (original?.get('SignedUrl')) {
      fixos.push('URL', 'SignedUrl', 'Placeholders', 'Signers', 'DocSentAt', 'ExtUserPtr', 'SenderName', 'SenderMail');
      fixos.push('SendinOrder', 'SendInOrderStrict', 'SentToOthers');
      if (object.dirty('ExpiryDate') && !(object.get('ExpiryDate') > new Date())) {
        throw erro('Escolha um prazo que ainda não passou.');
      }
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
  if (enviando) conferirPessoas(object);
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
  await anotarEntrada(id, request.object).catch(e => console.error('entrada:', e.message));
}
