// Testes contra o servidor local (docker-compose.local.yml): node --test testes/
// Usa só contas inventadas e a caixa de e-mails de teste.
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { before, test } from 'node:test';

const API = 'http://127.0.0.1:8080/app';
const CAIXA = 'http://127.0.0.1:8025/api/v1';
const DONO = { email: 'dono@teste.local', password: 'Teste-local-123' };
const ipNovo = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;

async function chamar(caminho, corpo = {}, { sessao, ip = ipNovo(), metodo = 'POST' } = {}) {
  const r = await fetch(`${API}/${caminho}`, {
    method: metodo,
    headers: {
      'Content-Type': 'application/json',
      'X-Parse-Application-Id': 'opensign',
      'X-Forwarded-For': ip,
      ...(sessao && { 'X-Parse-Session-Token': sessao, sessiontoken: sessao }),
    },
    body: metodo === 'GET' ? undefined : JSON.stringify(corpo),
  });
  const j = await r.json();
  const falha = j.error || j.result?.error;
  if (falha) throw new Error(falha.message || falha);
  return j.result ?? j;
}
const f = (nome, corpo, op) => chamar(`functions/${nome}`, corpo, op);
const entrar = async (email, password) =>
  (await f('loginuser', { email, password })).sessionToken;

async function codigoDoEmail(email) {
  for (let i = 0; i < 20; i++) {
    const r = await (await fetch(`${CAIXA}/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
    const m = r.messages?.map(x => /^(\d{4}) é o seu código/.exec(x.Subject)?.[1]).find(Boolean);
    if (m) return m;
    await new Promise(s => setTimeout(s, 200));
  }
  throw new Error('o código não chegou');
}

async function chegou(email, assunto) {
  for (let i = 0; i < 25; i++) {
    const r = await (await fetch(`${CAIXA}/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
    if (r.messages?.some(m => m.Subject === assunto)) return true;
    await new Promise(s => setTimeout(s, 200));
  }
  return false;
}

const pessoa = () => ({
  nome: 'Pessoa Teste',
  empresa: 'Escritório Teste',
  email: `p${randomUUID().slice(0, 8)}@teste.local`,
  telefone: `869${randomInt(1e7, 1e8)}`,
  senha: 'Senha-teste-1',
  maquina: randomUUID(),
});
async function cadastrar(p = pessoa(), ip = ipNovo()) {
  await f('cadastrocodigo', p, { ip });
  await f('cadastrocriar', { ...p, codigo: await codigoDoEmail(p.email) }, { ip });
  return { ...p, ip, sessao: await entrar(p.email, p.senha) };
}
async function subir(sessao) {
  const r = await fetch(`${API}/files/teste.pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf', 'X-Parse-Application-Id': 'opensign', 'X-Parse-Session-Token': sessao },
    body: Buffer.from(PDF, 'base64'),
  });
  return (await r.json()).url;
}
async function novoDocumento(conta, extra = {}) {
  const eu = await chamar('users/me', {}, { sessao: conta.sessao, metodo: 'GET' });
  const perfil = await f('getUserDetails', {}, { sessao: conta.sessao });
  const ponteiro = (className, objectId) => ({ __type: 'Pointer', className, objectId });
  return chamar(
    'classes/contracts_Document',
    {
      Name: 'Contrato de teste',
      SignedUrl: await subir(conta.sessao),
      CreatedBy: ponteiro('_User', eu.objectId),
      ExtUserPtr: ponteiro('contracts_Users', perfil.objectId),
      ...extra,
    },
    { sessao: conta.sessao }
  );
}

let dono;
before(async () => {
  try {
    dono = await entrar(DONO.email, DONO.password);
  } catch {
    await f('addadmin', {
      userDetails: { ...DONO, name: 'Dono Teste', phone: '86999990000', company: 'Tres1 (teste)' },
    });
    dono = await entrar(DONO.email, DONO.password);
  }
  if (!(await f('admsituacao', {}, { sessao: dono })).confirmado) {
    await assert.rejects(f('adm', { acao: 'contas' }, { sessao: dono }), /código/);
    await f('admcodigo', {}, { sessao: dono });
    await f('admconfirmar', { codigo: await codigoDoEmail(DONO.email) }, { sessao: dono });
  }
});
const adm = (acao, p = {}) => f('adm', { acao, ...p }, { sessao: dono });
const contaDe = async email => (await adm('contas')).find(c => c.email === email);

test('cadastro: cria com o código certo e recusa o errado', async () => {
  const p = pessoa();
  const ip = ipNovo();
  await f('cadastrocodigo', p, { ip });
  const certo = await codigoDoEmail(p.email);
  const errado = certo === '1111' ? '2222' : '1111';
  await assert.rejects(f('cadastrocriar', { ...p, codigo: errado }, { ip }), /incorreto/);
  await f('cadastrocriar', { ...p, codigo: certo }, { ip });
  assert.ok(await entrar(p.email, p.senha));
});

test('teste grátis: um por internet, por aparelho e por telefone', async () => {
  const a = await cadastrar();
  await assert.rejects(f('cadastrocodigo', pessoa(), { ip: a.ip }), /Já existe uma conta/);
  await assert.rejects(f('cadastrocodigo', { ...pessoa(), maquina: a.maquina }), /Já existe uma conta/);
  await assert.rejects(f('cadastrocodigo', { ...pessoa(), telefone: a.telefone }), /Já existe uma conta/);
});

test('teste grátis: dois cadastros ao mesmo tempo na mesma internet, só um passa', async () => {
  const ip = ipNovo();
  const [a, b] = [pessoa(), pessoa()];
  await Promise.all([f('cadastrocodigo', a, { ip }), f('cadastrocodigo', b, { ip })]);
  const r = await Promise.allSettled(
    [a, b].map(async p => f('cadastrocriar', { ...p, codigo: await codigoDoEmail(p.email) }, { ip }))
  );
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
});

test('grátis: rascunho não gasta, só o envio', async () => {
  const a = await cadastrar();
  const usados = async () => (await f('minhaconta', {}, { sessao: a.sessao })).usados;
  const rascunho = await novoDocumento(a, { SignedUrl: undefined });
  assert.equal(await usados(), 0);
  const rota = `classes/contracts_Document/${rascunho.objectId}`;
  const op = { sessao: a.sessao, metodo: 'PUT' };
  await chamar(rota, { SignedUrl: await subir(a.sessao) }, op);
  await chamar(rota, { Name: 'Outro nome' }, op);
  assert.equal(await usados(), 1);
});

test('grátis: para no limite do mês, mesmo com vários pedidos de uma vez', async () => {
  const a = await cadastrar();
  const { franquia } = await f('minhaconta', {}, { sessao: a.sessao });
  const r = await Promise.allSettled(Array.from({ length: franquia + 3 }, () => novoDocumento(a)));
  assert.equal(r.filter(x => x.status === 'fulfilled').length, franquia);
  await assert.rejects(novoDocumento(a), /acabaram/);
});

test('plano pago: franquia própria, depois pacote avulso, depois para', async () => {
  const a = await cadastrar();
  const { id } = await contaDe(a.email);
  await adm('editar', { ...a, id, plano: 'publico', valor: 39.9, franquia: 2, ciclo: 'anual' });
  await adm('pagamento', { id, valor: 19.9, dia: '2026-12-08', forma: 'Pix', avulsos: 1 });
  const r = await Promise.allSettled([1, 2, 3, 4, 5].map(() => novoDocumento(a)));
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 3);
  const c = await f('minhaconta', {}, { sessao: a.sessao });
  assert.deepEqual([c.usados, c.franquia, c.avulsos], [2, 2, 0]);
});

test('plano vencido há mais de 7 dias vale como Grátis', async () => {
  const a = await cadastrar();
  const { id } = await contaDe(a.email);
  const em = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
  const nome = async vencimento => {
    await adm('editar', { ...a, id, plano: 'essencial', valor: 29.9, vencimento });
    return (await f('minhaconta', {}, { sessao: a.sessao })).nomePlano;
  };
  assert.equal(await nome(em(-4)), 'Essencial');
  assert.equal(await nome(em(-10)), 'Grátis');
});

test('planos: o dono muda o preço e a página pública mostra', async () => {
  const antes = (await f('configpublica')).planos.find(p => p._id === 'empresa');
  const salvar = p => adm('salvarPlano', { id: 'empresa', nome: p.nome, documentos: p.documentos, preco: p.preco / 100 });
  await salvar({ ...antes, preco: 15990 });
  assert.equal((await f('configpublica')).planos.find(p => p._id === 'empresa').preco, 15990);
  await salvar(antes);
});

test('o dono libera um teste recusado', async () => {
  const a = await cadastrar();
  const b = pessoa();
  await assert.rejects(f('cadastrocodigo', b, { ip: a.ip }), /Já existe uma conta/);
  assert.ok((await adm('recusados')).some(r => r._id === b.email));
  await adm('liberarRecusado', { id: b.email });
  await cadastrar(b, a.ip);
});

test('administração: cliente não entra', async () => {
  const a = await cadastrar();
  await assert.rejects(f('adm', { acao: 'contas' }, { sessao: a.sessao }), /Área só do dono/);
  await assert.rejects(f('adm', { acao: 'contas' }), /Área só do dono/);
});

test('administração: bloquear derruba a sessão, desbloquear devolve', async () => {
  const a = await cadastrar();
  const { id } = await contaDe(a.email);
  await adm('bloquear', { id });
  await assert.rejects(f('minhaconta', {}, { sessao: a.sessao }));
  await assert.rejects(entrar(a.email, a.senha), /bloqueada/);
  await adm('desbloquear', { id });
  assert.ok(await entrar(a.email, a.senha));
});

test('administração: editar, receber e ativar o plano', async () => {
  const a = await cadastrar();
  await novoDocumento(a);
  const { id } = await contaDe(a.email);
  await adm('editar', { id, nome: 'Nome Novo', empresa: 'Escritório Novo', telefone: a.telefone, plano: 'essencial', valor: 49.9, vencimento: '2027-01-10' });
  await adm('pagamento', { id, valor: 49.9, dia: '2026-12-08', forma: 'Pix' });
  const c = await contaDe(a.email);
  assert.deepEqual([c.nome, c.empresa, c.plano, c.valor, c.recebido], ['Nome Novo', 'Escritório Novo', 'essencial', 4990, 4990]);
  await novoDocumento(a);
  assert.ok((await adm('recebidos')).some(p => p.conta === id && p.centavos === 4990));
  const docs = (await adm('contratos')).filter(d => d.escritorio === 'Escritório Novo');
  assert.ok(docs.length >= 2);
});

test('administração: resetar a senha encerra a sessão e manda o link', async () => {
  const a = await cadastrar();
  await adm('resetarSenha', { id: (await contaDe(a.email)).id });
  await assert.rejects(f('minhaconta', {}, { sessao: a.sessao }));
  assert.ok(await chegou(a.email, 'Crie uma nova senha'));
});

test('cancelamento: cliente pede, desiste, pede de novo e o dono conclui', async () => {
  const a = await cadastrar();
  const op = { sessao: a.sessao };
  await f('pedircancelamento', { motivo: 'teste' }, op);
  await assert.rejects(f('pedircancelamento', {}, op), /já foi feito/);
  await f('pedircancelamento', { desistir: true }, op);
  assert.equal((await f('minhaconta', {}, op)).cancelamento, undefined);
  await f('pedircancelamento', { motivo: 'teste' }, op);
  await adm('concluirCancelamento', { id: (await contaDe(a.email)).id });
  assert.equal((await f('minhaconta', {}, op)).plano, 'cancelado');
  await assert.rejects(novoDocumento(a), /cancelada/);
});

test('visitas: a mesma pessoa conta uma vez por dia', async () => {
  const hoje = async () => (await adm('resumo')).dias.at(-1).visitas;
  const antes = await hoje();
  const ip = ipNovo();
  await f('visita', { pagina: 'site' }, { ip });
  await f('visita', { pagina: 'sistema' }, { ip });
  assert.equal(await hoje(), antes + 1);
});

test('segurança: ninguém muda o próprio cargo nem cria conta por fora', async () => {
  const a = await cadastrar();
  const perfil = await f('getUserDetails', {}, { sessao: a.sessao });
  const rota = `classes/contracts_Users/${perfil.objectId}`;
  await assert.rejects(chamar(rota, { UserRole: 'contracts_Admin' }, { sessao: a.sessao, metodo: 'PUT' }));
  await assert.rejects(chamar(rota, { Name: 'invasor' }, { metodo: 'PUT' }));
  await chamar(rota, { JobTitle: 'Advogada' }, { sessao: a.sessao, metodo: 'PUT' });
  await assert.rejects(chamar('users', { username: 'x@teste.local', email: 'x@teste.local', password: 'x' }), /página de cadastro/);
  await assert.rejects(f('usersignup', { userDetails: pessoa() }), /página de cadastro/);
});

test('segurança: e-mail, documento e dados do escritório exigem acesso', async () => {
  const [a, b] = [await cadastrar(), await cadastrar()];
  await assert.rejects(f('sendmailv3', { recipient: 'z@teste.local', subject: 'x', html: 'x' }), /Entre na sua conta/);
  const doc = await novoDocumento(a);
  await new Promise(s => setTimeout(s, 500));
  const tentativas = [undefined, b.sessao];
  for (const sessao of tentativas) {
    await assert.rejects(f('getDocument', { docId: doc.objectId }, { sessao }), /access/);
    await assert.rejects(f('getsignedurl', { docId: doc.objectId, url: 'http://localhost:8080/app/files/opensign/x.pdf' }, { sessao }));
    await assert.rejects(f('signPdf', { docId: doc.objectId, pdfFile: 'x' }, { sessao }));
  }
  assert.equal((await f('getDocument', { docId: doc.objectId }, { sessao: a.sessao })).objectId, doc.objectId);
  const eu = await chamar('users/me', {}, { sessao: a.sessao, metodo: 'GET' });
  await assert.rejects(f('gettenant', { userId: eu.objectId }));
  assert.equal((await f('gettenant', { userId: eu.objectId }, { sessao: b.sessao })).objectId, undefined);
  assert.ok((await f('gettenant', { userId: eu.objectId }, { sessao: a.sessao })).objectId);
});

test('segurança: a senha do signatário não é o e-mail dele', async () => {
  const a = await cadastrar();
  const email = `cliente${randomUUID().slice(0, 8)}@teste.local`;
  await f('savecontact', { name: 'Cliente', email, phone: '' }, { sessao: a.sessao });
  await assert.rejects(entrar(email, email));
  await f('SendOTPMailV1', { email });
  const r = await f('AuthLoginAsMail', { email, otp: await codigoDoEmail(email) });
  assert.ok(r.sessionToken);
});

// PDF mínimo de uma página, para assinar de verdade.
const PDF = Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<<>>>>endobj
trailer<</Root 1 0 R/Size 4>>
%%EOF`).toString('base64');

async function enviado(nomes = ['Maria']) {
  const dono = await cadastrar();
  const ponteiro = id => ({ __type: 'Pointer', className: 'contracts_Contactbook', objectId: id });
  const pessoas = [];
  for (const nome of nomes) {
    const email = `cliente${randomUUID().slice(0, 8)}@teste.local`;
    const c = await f('savecontact', { name: nome, email, phone: '' }, { sessao: dono.sessao });
    pessoas.push({ nome, email, id: c.objectId });
  }
  const doc = await novoDocumento(dono, {
    Signers: pessoas.map(p => ponteiro(p.id)),
    Placeholders: pessoas.map(p => ({ Id: p.id, signerObjId: p.id, signerPtr: ponteiro(p.id), Role: 'Assina', placeHolder: [] })),
  });
  await new Promise(s => setTimeout(s, 500));
  return { dono, pessoas, docId: doc.objectId };
}
async function abrir(p, docId) {
  await f('SendOTPMailV1', { email: p.email, docId });
  const r = await f('AuthLoginAsMail', { email: p.email, otp: await codigoDoEmail(p.email), docId });
  return r.sessionToken;
}
const assinar = (p, docId, sessao) =>
  f('signPdf', { docId, userId: p.id, pdfFile: PDF, signature: '' }, { sessao });

test('convite: só para quem está no documento e só por quem enviou', async () => {
  const { dono, pessoas, docId } = await enviado();
  const outro = await cadastrar();
  const op = { sessao: dono.sessao };
  await assert.rejects(f('sendmailv3', { docId, recipient: 'z@teste.local' }, op), /não está neste documento/);
  await assert.rejects(f('sendmailv3', { docId, recipient: pessoas[0].email }, { sessao: outro.sessao }), /Sem permissão/);
  const r = await f('sendmailv3', { docId, recipient: pessoas[0].email, html: 'golpe', subject: 'golpe' }, op);
  assert.equal(r.status, 'success');
  assert.ok(await chegou(pessoas[0].email, 'Pessoa Teste enviou um documento para você assinar: Contrato de teste'));
});

test('assinatura: exige termos aceitos, não repete e registra tudo', async () => {
  const { dono, pessoas: [p], docId } = await enviado();
  await f('sendmailv3', { docId, recipient: p.email }, { sessao: dono.sessao });
  const sessao = await abrir(p, docId);
  await f('triggerevent', { event: 'viewed', body: { objectId: docId } }, { sessao });
  await assert.rejects(assinar(p, docId, sessao), /termos/i);
  await assert.rejects(f('aceitartermos', { docId, aceito: false }, { sessao }), /aceite os termos/);
  await f('aceitartermos', { docId, aceito: true }, { sessao });
  await assert.rejects(assinar(p, docId, dono.sessao), /própria pessoa/);
  assert.equal((await assinar(p, docId, sessao)).status, 'success');
  await assert.rejects(assinar(p, docId, sessao), /já foi assinado/);
  assert.ok(await chegou(p.email, 'Documento assinado por todos: Contrato de teste'));
  await assert.rejects(f('trilha', { docId }, { sessao }), /Só quem enviou/);
  const t = await f('trilha', { docId }, { sessao: dono.sessao });
  assert.equal(t.intacta, true);
  assert.ok(t.pessoas[0].enviado && t.pessoas[0].aberto && t.pessoas[0].assinado);
  const ordem = [
    'Convite enviado por e-mail',
    'Código recebido e confirmado',
    'Termos lidos e aceitos',
    'Documento lido e assinatura confirmada',
    'Documento concluído',
  ].map(e => t.linhas.findIndex(l => l.evento === e));
  assert.ok(ordem.every((n, i) => n >= 0 && (!i || n > ordem[i - 1])), JSON.stringify(t.linhas.map(l => l.evento)));
});

test('documento enviado: ninguém altera nem apaga pelo navegador', async () => {
  const { dono, pessoas: [p], docId } = await enviado();
  const sessao = await abrir(p, docId);
  const caminho = `classes/contracts_Document/${docId}`;
  const put = (corpo, s) => chamar(caminho, corpo, { sessao: s, metodo: 'PUT' });
  await assert.rejects(put({ URL: await subir(dono.sessao) }, dono.sessao), /já enviado/);
  await assert.rejects(put({ Signers: [] }, dono.sessao), /já enviado/);
  await assert.rejects(put({ IsCompleted: true }, dono.sessao), /já enviado/);
  await assert.rejects(put({ Name: 'outro' }, sessao));
  await assert.rejects(chamar(caminho, {}, { sessao: dono.sessao, metodo: 'DELETE' }));
  assert.equal((await f('getDocument', { docId }, { sessao: dono.sessao })).objectId, docId);
});

test('documento sem outros signatários: só o dono abre', async () => {
  const [a, b] = [await cadastrar(), await cadastrar()];
  const { objectId } = await novoDocumento(a);
  const ver = sessao => chamar(`classes/contracts_Document/${objectId}`, {}, { sessao, metodo: 'GET' });
  assert.equal((await ver(a.sessao)).objectId, objectId);
  await assert.rejects(ver(b.sessao));
  await assert.rejects(ver());
  await assert.rejects(chamar('classes/partners_TenantCredits', {}, { metodo: 'GET' }), /Sem permissão/);
  await assert.rejects(chamar('classes/partners_TenantCredits', { usedStorage: 0 }), /Sem permissão/);
});

test('trocar e-mail: o novo assina, o antigo perde o acesso e fica registrado', async () => {
  const { dono, pessoas: [ana, bia], docId } = await enviado(['Ana', 'Bia']);
  const op = { sessao: dono.sessao };
  const antiga = await abrir(ana, docId);
  const email = `novo${randomUUID().slice(0, 8)}@teste.local`;
  const trocar = (extra, o = op) => f('trocaremail', { docId, contato: ana.id, email, ...extra }, o);
  await assert.rejects(trocar({}, { sessao: (await cadastrar()).sessao }), /Sem permissão/);
  await assert.rejects(trocar({}, { sessao: antiga }), /Sem permissão/);
  await assert.rejects(trocar({ email: 'errado' }), /Confira/);
  await assert.rejects(trocar({ email: bia.email }), /já está no documento/);
  const novo = await trocar();
  assert.equal(novo.Name, 'Ana');
  await assert.rejects(f('getDocument', { docId }, { sessao: antiga }), /access/);
  await assert.rejects(f('aceitartermos', { docId, aceito: true }, { sessao: antiga }), /Sem permissão/);
  await assert.rejects(f('sendmailv3', { docId, recipient: ana.email }, op), /não está neste documento/);
  assert.equal((await f('sendmailv3', { docId, recipient: email }, op)).status, 'success');
  const p = { id: novo.objectId, email };
  const sessao = await abrir(p, docId);
  await f('aceitartermos', { docId, aceito: true }, { sessao });
  assert.equal((await assinar(p, docId, sessao)).status, 'success');
  await assert.rejects(trocar({ contato: p.id, email: `x${email}` }), /já assinou/);
  const outra = await abrir(bia, docId);
  await f('aceitartermos', { docId, aceito: true }, { sessao: outra });
  assert.equal((await assinar(bia, docId, outra)).status, 'success');
  const t = await f('trilha', { docId }, op);
  assert.equal(t.intacta, true);
  assert.ok(t.linhas.some(l => l.evento.startsWith('E-mail de quem assina') && l.detalhe.includes(ana.email) && l.detalhe.includes(email)));
  assert.ok(t.linhas.some(l => l.evento === 'Documento concluído'));
});

test('segurança: quem envia não assina no lugar do outro trocando o contato', async () => {
  const { dono, pessoas: [p], docId } = await enviado();
  const eu = await chamar('users/me', {}, { sessao: dono.sessao, metodo: 'GET' });
  const op = { sessao: dono.sessao, metodo: 'PUT' };
  const UserId = { __type: 'Pointer', className: '_User', objectId: eu.objectId };
  const rota = `classes/contracts_Contactbook/${p.id}`;
  await assert.rejects(chamar(rota, { UserId }, op), /não pode ser alterado/);
  await assert.rejects(chamar(rota, { Email: eu.email }, op), /não pode ser alterado/);
  await assert.rejects(
    chamar('classes/contracts_Contactbook', { Name: 'x', Email: p.email, UserId }, { sessao: dono.sessao }),
    /não pode ser alterado/
  );
  await assert.rejects(f('signPdf', { docId, userId: p.id, pdfFile: PDF }, { sessao: dono.sessao }), /própria pessoa/);
  await chamar(rota, { IsDeleted: true }, op);
});

test('segurança: contato não abre dados de outro escritório', async () => {
  const [a, b] = [await cadastrar(), await cadastrar()];
  const alheio = (await f('getUserDetails', {}, { sessao: b.sessao })).TenantId.objectId;
  const meu = (await f('getUserDetails', {}, { sessao: a.sessao })).TenantId.objectId;
  const c = await f('savecontact', { name: 'x', email: `c${randomUUID().slice(0, 8)}@teste.local`, tenantId: alheio }, { sessao: a.sessao });
  assert.equal((await f('gettenant', { contactId: c.objectId }, { sessao: a.sessao })).objectId, meu);
});

test('segurança: só abre arquivo próprio ou do documento em que está', async () => {
  const [a, b] = [await cadastrar(), await cadastrar()];
  const r = await fetch(`${API}/files/teste.pdf`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf', 'X-Parse-Application-Id': 'opensign', 'X-Parse-Session-Token': a.sessao },
    body: Buffer.from(PDF, 'base64'),
  });
  const { url } = await r.json();
  assert.ok(url);
  await assert.rejects(f('fileupload', { url }), /Sem permissão/);
  await assert.rejects(f('fileupload', { url }, { sessao: b.sessao }), /Sem permissão/);
  await assert.rejects(f('getsignedurl', { url }, { sessao: b.sessao }), /Sem permissão/);
  const deB = await novoDocumento(b);
  const meuB = { sessao: b.sessao };
  for (const campos of [{ URL: url }, { SignedUrl: `${url}?token=x` }, { URL: `data:image/png;base64,${url}` }]) {
    await assert.rejects(novoDocumento(b, campos), /Sem permissão neste arquivo/);
  }
  const imagem = [{ Role: 'prefill', placeHolder: [{ pos: [{ type: 'image', options: { response: url } }] }] }];
  await assert.rejects(novoDocumento(b, { Placeholders: imagem }), /Sem permissão neste arquivo/);
  await assert.rejects(chamar('classes/contracts_Template', { Name: 'x', URL: url }, meuB), /Sem permissão neste arquivo/);
  await assert.rejects(chamar('classes/contracts_Signature', { ImageURL: url }, meuB), /Sem permissão|ermission/);
  await assert.rejects(f('createdocumentfromapp', { document: { Name: 'x', URL: url } }, meuB), /Sem permissão neste arquivo/);
  const euB = await chamar('users/me', {}, { ...meuB, metodo: 'GET' });
  await assert.rejects(f('savesignature', { userId: euB.objectId, signature: url }, meuB), /Sem permissão neste arquivo/);
  await assert.rejects(f('savesignature', { userId: euB.objectId, signature: `data:image/png;base64,${url}` }, meuB), /Sem permissão neste arquivo/);
  assert.ok(await f('savesignature', { userId: euB.objectId, signature: 'data:image/png;base64,iVBORw0KGgo=' }, meuB));
  await assert.rejects(chamar(`users/${euB.objectId}`, { ProfilePic: url }, { ...meuB, metodo: 'PUT' }), /Sem permissão neste arquivo/);
  const escrito = await novoDocumento(b, { Note: url });
  await assert.rejects(f('getsignedurl', { url, docId: escrito.objectId }, meuB), /Sem permissão/);
  await assert.rejects(f('getsignedurl', { url, docId: deB.objectId }, { sessao: b.sessao }), /Sem permissão/);
  const aberto = (await f('fileupload', { url }, { sessao: a.sessao })).url;
  assert.equal((await fetch(aberto)).status, 200);
  const deA = await novoDocumento(a, { URL: url, SignedUrl: url });
  assert.ok(await f('getsignedurl', { url: aberto, docId: deA.objectId }, { sessao: a.sessao }));
});

test('enviado só por WhatsApp ou link: o documento final também chega por e-mail', async () => {
  const { dono, pessoas: [p], docId } = await enviado();
  await chamar(`classes/contracts_Document/${docId}`, { IsSendMail: false }, { sessao: dono.sessao, metodo: 'PUT' });
  const sessao = await abrir(p, docId);
  await f('aceitartermos', { docId, aceito: true }, { sessao });
  await assinar(p, docId, sessao);
  assert.ok(await chegou(p.email, 'Documento assinado por todos: Contrato de teste'));
});

test('segurança: ninguém assina o próprio documento com a ficha de outra pessoa', async () => {
  const [a, b] = [await cadastrar(), await cadastrar()];
  const fichaB = (await f('getUserDetails', {}, { sessao: b.sessao })).objectId;
  const fichaA = (await f('getUserDetails', {}, { sessao: a.sessao })).objectId;
  const doc = await novoDocumento(a, { ExtUserPtr: { __type: 'Pointer', className: 'contracts_Users', objectId: fichaB } });
  const lido = await chamar(`classes/contracts_Document/${doc.objectId}`, {}, { sessao: a.sessao, metodo: 'GET' });
  assert.equal(lido.ExtUserPtr.objectId, fichaA);
  const c = await cadastrar();
  const rascunho = await novoDocumento(c, { SignedUrl: undefined });
  const rota = `classes/contracts_Document/${rascunho.objectId}`;
  const ler = () => chamar(rota, {}, { sessao: c.sessao, metodo: 'GET' });
  const antes = (await ler()).ExtUserPtr.objectId;
  await chamar(rota, { ExtUserPtr: { __type: 'Pointer', className: 'contracts_Users', objectId: fichaB } }, { sessao: c.sessao, metodo: 'PUT' });
  assert.notEqual(antes, fichaB);
  assert.equal((await ler()).ExtUserPtr.objectId, antes);
});
