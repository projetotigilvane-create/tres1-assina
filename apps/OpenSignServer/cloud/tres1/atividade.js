// Tudo o que acontece no sistema, do mais novo ao mais antigo, para o dono acompanhar.
// O conteúdo dos documentos não aparece aqui.
import { limpo, tabela } from './base.js';
import { EVENTOS } from './trilha.js';

const master = { useMasterKey: true };
const POR_VEZ = 200;
const DIAS = 90;
const ACOES = {
  bloquear: 'Bloqueou a conta',
  desbloquear: 'Desbloqueou a conta',
  cortesia: 'Deu 5 documentos extras',
  resetarSenha: 'Enviou link de nova senha',
  editar: 'Editou os dados ou o plano',
  pagamento: 'Anotou um pagamento',
  concluirCancelamento: 'Concluiu o cancelamento',
  salvarPlano: 'Mudou um plano',
  liberarRecusado: 'Liberou um cadastro recusado',
};

export const anotarEntrada = (conta, usuario) =>
  tabela('entradas').insertOne({
    conta,
    nome: limpo(usuario.get('name')),
    email: usuario.get('email') || '',
    em: new Date(),
    expira: new Date(Date.now() + DIAS * 864e5),
  });

async function porId(classe, ids, incluir = []) {
  const q = new Parse.Query(classe);
  q.containedIn('objectId', [...new Set(ids)]);
  q.include(...incluir);
  q.limit(1000);
  return new Map((await q.find(master)).map(o => [o.id, o]));
}

export async function atividade({ antes } = {}) {
  const limite = new Date(String(antes));
  const ate = Number.isNaN(limite.getTime()) ? new Date(Date.now() + 1000) : limite;
  const ultimos = (nome, campo = 'em') =>
    tabela(nome)
      .find({ [campo]: { $lt: ate } })
      .sort({ [campo]: -1 })
      .limit(POR_VEZ)
      .toArray();
  const [trilha, contas, pedidos, entradas, recusados, historico] = await Promise.all([
    ultimos('trilha'),
    ultimos('contas', 'criadaEm'),
    ultimos('contas', 'cancelamento.em'),
    ultimos('entradas'),
    ultimos('recusados'),
    ultimos('historico'),
  ]);
  const linhas = [
    ...trilha.map(l => ({
      id: `t${l._id}`,
      em: l.em,
      tipo: 'Documento',
      oque: EVENTOS[l.evento] || l.evento,
      nome: l.nome,
      email: l.email,
      doc: l.doc,
    })),
    ...contas.map(c => ({
      id: `c${c._id}`,
      em: c.criadaEm,
      tipo: 'Cadastro',
      oque: c.plano === 'dono' ? 'Conta do dono criada' : 'Criou uma conta grátis',
      conta: c._id,
    })),
    ...pedidos.map(c => ({
      id: `p${c._id}`,
      em: c.cancelamento.em,
      tipo: 'Cadastro',
      oque: 'Pediu o cancelamento',
      conta: c._id,
    })),
    ...entradas.map(e => ({
      id: `e${e._id}`,
      em: e.em,
      tipo: 'Entrada',
      oque: 'Entrou no sistema',
      nome: e.nome,
      email: e.email,
      conta: e.conta,
    })),
    ...recusados.map(r => ({
      id: `r${r._id}`,
      em: r.em,
      tipo: 'Cadastro',
      oque: 'Segunda conta grátis recusada',
      nome: r.nome,
      email: r._id,
    })),
    ...historico.map(h => ({
      id: `h${h._id}`,
      em: h.em,
      tipo: 'Administração',
      oque: ACOES[h.acao] || h.acao,
      nome: 'Dono do sistema',
      ...(h.acao === 'liberarRecusado' ? { email: h.alvo } : { conta: h.alvo }),
    })),
  ]
    .sort((a, b) => b.em - a.em)
    .slice(0, POR_VEZ);

  const [docs, escritorios] = await Promise.all([
    porId('contracts_Document', linhas.flatMap(l => l.doc || []), ['ExtUserPtr']),
    porId('partners_Tenant', linhas.flatMap(l => l.conta || [])),
  ]);
  return {
    mais: linhas.length === POR_VEZ,
    linhas: linhas.map(({ doc, conta, ...l }) => {
      const e = escritorios.get(conta);
      const d = docs.get(doc);
      const daConta = l.tipo === 'Cadastro' && e;
      return {
        ...l,
        nome: l.nome || (daConta ? e.get('TenantName') : ''),
        email: l.email || (daConta ? e.get('EmailAddress') : '') || '',
        documento: d?.get('Name') || '',
        cliente: e?.get('TenantName') || d?.get('ExtUserPtr')?.get('Company') || '',
      };
    }),
  };
}
