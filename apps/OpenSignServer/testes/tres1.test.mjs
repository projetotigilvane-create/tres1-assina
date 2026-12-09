// Testes contra o servidor local (docker-compose.local.yml): node --test testes/
// Usa só contas inventadas e a caixa de e-mails de teste.
import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import { before, test } from 'node:test';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';

const API = 'http://127.0.0.1:8080/app';
const CAIXA = process.env.CAIXA || 'http://127.0.0.1:8025/api/v1';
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
    const m = r.messages?.map(x => /^(\d{6}) é o seu código/.exec(x.Subject)?.[1]).find(Boolean);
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
async function cadastrarGratis(p = pessoa(), ip = ipNovo()) {
  await f('cadastrocodigo', p, { ip });
  await f('cadastrocriar', { ...p, codigo: await codigoDoEmail(p.email) }, { ip });
  return { ...p, ip, sessao: await entrar(p.email, p.senha) };
}
// O Grátis envia um documento só: os outros testes ganham mais cinco.
async function cadastrar(p, ip) {
  const c = await cadastrarGratis(p, ip);
  await adm('cortesia', { id: (await contaDe(c.email)).id });
  return c;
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
  const errado = certo === '111111' ? '222222' : '111111';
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
  const a = await cadastrarGratis();
  const usados = async () => (await f('minhaconta', {}, { sessao: a.sessao })).usados;
  const rascunho = await novoDocumento(a, { SignedUrl: undefined });
  assert.equal(await usados(), 0);
  const rota = `classes/contracts_Document/${rascunho.objectId}`;
  const op = { sessao: a.sessao, metodo: 'PUT' };
  await chamar(rota, { SignedUrl: await subir(a.sessao) }, op);
  await chamar(rota, { Name: 'Outro nome' }, op);
  assert.equal(await usados(), 1);
});

test('grátis: um documento só, mesmo com vários pedidos de uma vez, e não renova', async () => {
  const a = await cadastrarGratis();
  const conta = await f('minhaconta', {}, { sessao: a.sessao });
  assert.deepEqual([conta.franquia, conta.total], [1, true]);
  const r = await Promise.allSettled(Array.from({ length: 4 }, () => novoDocumento(a)));
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
  await assert.rejects(novoDocumento(a), /grátis já foi usado/);
  // Pagar e voltar ao Grátis não dá outro documento grátis.
  const { id } = await contaDe(a.email);
  await adm('editar', { ...a, id, plano: 'essencial', valor: 29.9 });
  await novoDocumento(a);
  await adm('editar', { ...a, id, plano: 'gratis', valor: 0 });
  await assert.rejects(novoDocumento(a), /grátis já foi usado/);
});

test('plano pago: franquia própria, depois pacote avulso, depois para', async () => {
  const a = await cadastrarGratis();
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
    await assert.rejects(f('signPdf', { docId: doc.objectId, campos: [] }, { sessao }));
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

const campoAssinatura = i => ({ key: 1, type: 'signature', xPosition: 50 + i * 200, yPosition: 600, Width: 150, Height: 60, options: { name: 'assinatura', status: 'required' } });
async function enviado(nomes = ['Maria'], mais = []) {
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
    Placeholders: pessoas.map((p, i) => ({ Id: p.id, signerObjId: p.id, signerPtr: ponteiro(p.id), Role: 'Assina', placeHolder: [{ pageNumber: 1, pos: [campoAssinatura(i), ...mais] }] })),
  });
  await new Promise(s => setTimeout(s, 500));
  return { dono, pessoas, docId: doc.objectId };
}
async function abrir(p, docId) {
  await f('SendOTPMailV1', { email: p.email, docId });
  const r = await f('AuthLoginAsMail', { email: p.email, otp: await codigoDoEmail(p.email), docId });
  return r.sessionToken;
}
const RISCO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const assinar = (p, docId, sessao, campos = [{ pagina: 1, campo: 1, valor: RISCO }], extra = {}) =>
  f('signPdf', { docId, userId: p.id, campos, ...extra }, { sessao });
const aceitar = async (p, docId) => {
  const sessao = await abrir(p, docId);
  await f('aceitartermos', { docId, aceito: true }, { sessao });
  return sessao;
};
// Quantas figuras há na primeira página do arquivo guardado.
async function arquivoDe(docId, sessao) {
  const { SignedUrl } = await f('getDocument', { docId }, { sessao });
  const pdf = await PDFDocument.load(await (await fetch(SignedUrl)).arrayBuffer());
  const x = pdf.getPage(0).node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  return { pdf, figuras: x?.keys().filter(k => k.toString().startsWith('/Image')).length || 0 };
}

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
  await assert.rejects(f('signPdf', { docId, userId: p.id, campos: [] }, { sessao: dono.sessao }), /própria pessoa/);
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

test('servidor grava a assinatura: o PDF do navegador não vale', async () => {
  const { dono, pessoas: [p], docId } = await enviado();
  const sessao = await aceitar(p, docId);
  const falso = Buffer.from(await (await PDFDocument.create()).save()).toString('base64');
  await assert.rejects(f('signPdf', { docId, userId: p.id, pdfFile: falso }, { sessao }), /Recarregue a página/);
  await assert.rejects(assinar(p, docId, sessao, []), /obrigatório/);
  for (const valor of ['https://exemplo.com/x.png', 'data:image/png;base64,AAAA', 'data:image/svg+xml;base64,PHN2Zy8+', 7]) {
    await assert.rejects(assinar(p, docId, sessao, [{ pagina: 1, campo: 1, valor }]), /não reconhecemos/);
  }
  assert.equal((await arquivoDe(docId, dono.sessao)).figuras, 0);
  assert.equal((await assinar(p, docId, sessao, undefined, { pdfFile: falso })).status, 'success');
  const { pdf, figuras } = await arquivoDe(docId, dono.sessao);
  assert.equal(figuras, 1);
  assert.deepEqual(pdf.getPage(0).getSize(), { width: 595, height: 842 });
  const t = await f('trilha', { docId }, { sessao: dono.sessao });
  assert.equal(t.linhas.filter(l => l.evento === 'Documento lido e assinatura confirmada').length, 1);
});

test('três pessoas assinam no mesmo instante e nenhuma assinatura se perde', async () => {
  const { dono, pessoas, docId } = await enviado(['Ana', 'Bia', 'Caio']);
  const sessoes = [];
  for (const p of pessoas) sessoes.push(await aceitar(p, docId));
  const r = await Promise.all(pessoas.map((p, i) => assinar(p, docId, sessoes[i])));
  assert.ok(r.every(x => x.status === 'success'));
  assert.equal((await arquivoDe(docId, dono.sessao)).figuras, 3);
  const doc = await f('getDocument', { docId }, { sessao: dono.sessao });
  assert.equal(doc.IsCompleted, true);
  assert.equal(doc.AuditTrail.filter(x => x.Activity === 'Signed').length, 3);
});

test('a mesma pessoa clica duas vezes: só uma assinatura vale', async () => {
  const { pessoas: [p], docId } = await enviado();
  const sessao = await aceitar(p, docId);
  const r = await Promise.allSettled([1, 2].map(() => assinar(p, docId, sessao)));
  assert.equal(r.filter(x => x.status === 'fulfilled').length, 1);
});

test('segurança: quem enviou não conclui o documento no lugar de quem assina', async () => {
  const { dono, docId } = await enviado();
  await f('codigotermos', { docId }, { sessao: dono.sessao });
  await f('aceitartermos', { docId, aceito: true, codigo: await codigoDoEmail(dono.email) }, { sessao: dono.sessao }).catch(() => {});
  await assert.rejects(f('signPdf', { docId, campos: [] }, { sessao: dono.sessao }), /própria pessoa/);
});

test('todos os tipos de campo são gravados, e os valores são conferidos', async () => {
  const lugar = (key, type, y, options) => ({ key, type, xPosition: 40, yPosition: y, Width: 150, Height: 20, options });
  const mais = [
    lugar(2, 'name', 20, { status: 'required' }),
    lugar(3, 'text', 60, { isReadOnly: true, defaultValue: 'Valor combinado: R$ 100' }),
    lugar(4, 'checkbox', 100, { values: ['Sim', 'Não'], validation: { minRequiredCount: 1, maxRequiredCount: 1 } }),
    lugar(5, 'radio button', 150, { values: ['A', 'B'], status: 'required' }),
    lugar(6, 'dropdown', 200, { values: ['PI', 'CE'], status: 'required' }),
    lugar(7, 'cells', 240, { cellCount: 5, status: 'optional' }),
    lugar(8, 'date', 280, { response: 'today', isReadOnly: true, validation: { format: 'dd/MM/yyyy' } }),
    lugar(9, 'text input', 320, { status: 'optional' }),
  ];
  const { dono, pessoas: [p], docId } = await enviado(['Maria'], mais);
  const sessao = await aceitar(p, docId);
  const certos = { 1: RISCO, 2: 'José Conceição', 3: 'Valor: R$ 1', 4: [0], 5: 'B', 6: 'PI', 7: '12345', 9: 'linha um\nlinha dois é bem maior e precisa quebrar no meio' };
  const campos = v => Object.entries({ ...certos, ...v }).map(([k, valor]) => ({ pagina: 1, campo: Number(k), valor }));
  for (const v of [{ 5: 'C' }, { 6: 'SP' }, { 4: [9] }, { 2: { a: 1 } }, { 9: 'x'.repeat(6000) }]) {
    await assert.rejects(assinar(p, docId, sessao, campos(v)), /não reconhecemos/);
  }
  await assert.rejects(assinar(p, docId, sessao, campos({ 4: [] })), /caixas de marcar/);
  await assert.rejects(assinar(p, docId, sessao, campos({ 2: ' ' })), /obrigatório/);
  assert.equal((await assinar(p, docId, sessao, campos())).status, 'success');
  const { pdf } = await arquivoDe(docId, dono.sessao);
  if (process.env.GUARDAR) (await import('node:fs')).writeFileSync(process.env.GUARDAR, await pdf.save());
});

const PUT = sessao => ({ sessao, metodo: 'PUT' });
const doc = id => `classes/contracts_Document/${id}`;

test('segurança: nenhuma função aceita operador do banco no lugar de um texto', async () => {
  const { sessao } = await cadastrar();
  const operador = { $regex: '.' };
  for (const [nome, corpo] of [
    ['getTemplate', { templateId: operador }],
    ['getDocument', { docId: operador }],
    ['recreatedoc', { docId: operador }],
    ['signPdf', { docId: operador }],
    ['loginuser', { email: operador, password: 'x' }],
    ['createdocumentfromapp', { document: { Folder: { objectId: operador } } }],
  ]) {
    await assert.rejects(f(nome, corpo, { sessao }), /Pedido inválido/, nome);
  }
  for (const nome of ['getcontact', 'getUserId', 'isextenduser', 'senddeleterequest']) {
    await assert.rejects(f(nome, {}), /Invalid function/, nome);
  }
});

test('segurança: modelo só abre e só muda para quem criou', async () => {
  const { dono: a, pessoas: [p], docId } = await enviado();
  const { dono: b } = await enviado();
  const eu = await chamar('users/me', {}, { sessao: a.sessao, metodo: 'GET' });
  const base = {
    Name: 'Modelo', URL: await subir(a.sessao),
    CreatedBy: { __type: 'Pointer', className: '_User', objectId: eu.objectId },
    Signers: [{ __type: 'Pointer', className: 'contracts_Contactbook', objectId: p.id }],
  };
  const modelo = await chamar('classes/contracts_Template', base, { sessao: a.sessao });
  const rota = `classes/contracts_Template/${modelo.objectId}`;
  const ver = sessao => f('getTemplate', { templateId: modelo.objectId }, { sessao });
  assert.equal((await ver(a.sessao)).Name, 'Modelo');
  await assert.rejects(ver(b.sessao), /deleted or you don't have access/);
  const convidado = await abrir(p, docId);
  for (const sessao of [b.sessao, convidado]) {
    await assert.rejects(chamar(rota, { Name: 'Trocado' }, PUT(sessao)));
  }
  await assert.rejects(chamar('classes/contracts_Template', base, {}));
  for (const n of [1e300, -1, 1.5]) {
    await assert.rejects(chamar(rota, { RemindOnceInEvery: n }, PUT(a.sessao)), /prazo/);
  }
  await chamar(rota, { Name: 'Meu nome novo' }, PUT(a.sessao));
  assert.equal((await ver(a.sessao)).Name, 'Meu nome novo');
});

test('segurança: pasta guarda só o nome', async () => {
  const a = await cadastrar();
  const eu = await chamar('users/me', {}, { sessao: a.sessao, metodo: 'GET' });
  const CreatedBy = { __type: 'Pointer', className: '_User', objectId: eu.objectId };
  const criar = extra => chamar('classes/contracts_Document', { Name: 'Pasta', Type: 'Folder', CreatedBy, ...extra }, { sessao: a.sessao });
  const pasta = await criar();
  const URL = await subir(a.sessao);
  for (const x of [{ URL }, { SignedUrl: URL }, { Signers: [] }, { Placeholders: [] }, { AuditTrail: [] }, { IsCompleted: true }]) {
    await assert.rejects(criar(x), /guarda só o nome/);
    await assert.rejects(chamar(doc(pasta.objectId), x, PUT(a.sessao)), /guarda só o nome/);
  }
  await chamar(doc(pasta.objectId), { Name: 'Clientes' }, PUT(a.sessao));
  await assert.rejects(f('getDocument', { docId: pasta.objectId }), /access/);
  await assert.rejects(f('signPdf', { docId: pasta.objectId, campos: [] }, { sessao: a.sessao }));
});

test('segurança: rascunho não se aceita nem se assina', async () => {
  const { dono, pessoas: [p], docId } = await enviado();
  const molde = await f('getDocument', { docId }, { sessao: dono.sessao });
  const rascunho = await novoDocumento(dono, {
    SignedUrl: undefined, URL: await subir(dono.sessao), Placeholders: molde.Placeholders,
    Signers: [{ __type: 'Pointer', className: 'contracts_Contactbook', objectId: p.id }],
  });
  const sessao = await abrir(p, docId);
  await assert.rejects(f('aceitartermos', { docId: rascunho.objectId, aceito: true }, { sessao }), /Sem permissão/);
  await assert.rejects(assinar(p, rascunho.objectId, sessao), /Sem permissão/);
});

test('segurança: só conclui com a assinatura de todas as pessoas do documento', async () => {
  const { dono, pessoas: [a, b], docId } = await enviado(['Ana', 'Beto']);
  const { Placeholders } = await f('getDocument', { docId }, { sessao: dono.sessao });
  const Signers = [a, b].map(p => ({ __type: 'Pointer', className: 'contracts_Contactbook', objectId: p.id }));
  const semCampo = Placeholders.map((l, i) => (i ? l : { ...l, placeHolder: [] }));
  for (const errado of [
    { Signers, Placeholders: [Placeholders[1]] },
    { Signers: [Signers[1]], Placeholders },
    { Signers, Placeholders: [Placeholders[1], Placeholders[1]] },
    { Signers, Placeholders: semCampo },
    { Signers },
  ]) {
    await assert.rejects(novoDocumento(dono, errado), /lugar de assinatura para cada pessoa/);
  }
  assert.equal((await assinar(b, docId, await aceitar(b, docId))).status, 'success');
  assert.ok(!(await f('getDocument', { docId }, { sessao: dono.sessao })).IsCompleted);
  assert.equal((await assinar(a, docId, await aceitar(a, docId))).status, 'success');
  assert.ok((await f('getDocument', { docId }, { sessao: dono.sessao })).IsCompleted);
});

test('segurança: assinatura guardada só passa pelo servidor', async () => {
  const a = await cadastrar();
  const eu = await chamar('users/me', {}, { sessao: a.sessao, metodo: 'GET' });
  const s = await f('savesignature', { userId: eu.objectId, signature: RISCO }, { sessao: a.sessao });
  assert.ok(s.objectId);
  for (const sessao of [undefined, a.sessao]) {
    for (const rota of ['classes/contracts_Signature', `classes/contracts_Signature/${s.objectId}`]) {
      await assert.rejects(chamar(rota, {}, { sessao, metodo: 'GET' }));
    }
    await assert.rejects(chamar(`classes/contracts_Signature/${s.objectId}`, { ImageURL: RISCO }, PUT(sessao)));
  }
  const minha = await f('getdefaultsignature', { userId: eu.objectId }, { sessao: a.sessao });
  assert.equal(minha.objectId, s.objectId);
});

test('segurança: só o dono refaz, a recusa não se desfaz e o prazo novo fica registrado', async () => {
  const { dono, pessoas: [p], docId } = await enviado();
  const sessao = await aceitar(p, docId);
  await assert.rejects(f('recreatedoc', { docId }, { sessao }), /not found/);
  const iso = new Date(Date.now() + 40 * 864e5).toISOString();
  await chamar(doc(docId), { ExpiryDate: { __type: 'Date', iso } }, PUT(dono.sessao));
  await assert.rejects(chamar(doc(docId), { ExpiryDate: { __op: 'Delete' } }, PUT(dono.sessao)), /prazo/);
  await new Promise(s => setTimeout(s, 500));
  const t = await f('trilha', { docId }, { sessao: dono.sessao });
  assert.equal(t.linhas.filter(l => l.evento.startsWith('Prazo')).length, 1);
  const eu = await chamar('users/me', {}, { sessao, metodo: 'GET' });
  await f('declinedoc', { docId, userId: eu.objectId, reason: 'não concordo' }, { sessao });
  for (const x of [{ IsDeclined: false }, { DeclineReason: 'outro' }, { SendinOrder: true }]) {
    await assert.rejects(chamar(doc(docId), x, PUT(dono.sessao)), /não pode ser alterado/);
  }
  assert.ok((await f('recreatedoc', { docId }, { sessao: dono.sessao })).objectId);
});

test('segurança: envio de arquivo para abrir senha exige conta, e apagar conta por link não existe', async () => {
  const raiz = API.replace(/\/app$/, '');
  const corpo = new FormData();
  corpo.append('file', new Blob([Buffer.from(PDF, 'base64')]), 'certificate.pdf');
  assert.equal((await fetch(`${raiz}/decryptpdf`, { method: 'POST', body: corpo })).status, 401);
  assert.equal((await fetch(`${raiz}/delete-account/abc`)).status, 404);
});

test('campo travado vazio continua vazio, e o texto de quem assina cabe no campo', async () => {
  const lugar = (key, type, options) => ({ key, type, xPosition: 40, yPosition: 40 * key, Width: 150, Height: 20, options });
  const { pessoas: [p], docId } = await enviado(['Maria'], [
    lugar(2, 'text input', { status: 'optional' }),
    lugar(3, 'text input', { isReadOnly: true, status: 'required' }),
  ]);
  const sessao = await aceitar(p, docId);
  const campos = t => [{ pagina: 1, campo: 1, valor: RISCO }, { pagina: 1, campo: 2, valor: t }, { pagina: 1, campo: 3, valor: 'x'.repeat(4000) }];
  for (const t of ['a\n'.repeat(30), 'x'.repeat(4000)]) {
    await assert.rejects(assinar(p, docId, sessao, campos(t)), /não cabe/);
  }
  assert.equal((await assinar(p, docId, sessao, campos('Rua das Flores, 123, Centro, perto da praça'))).status, 'success');
});

test('código: cinco erros fazem esperar, e insistir na espera não gasta o dia da pessoa', async () => {
  const { pessoas: [p], docId } = await enviado();
  await f('SendOTPMailV1', { email: p.email, docId });
  const certo = await codigoDoEmail(p.email);
  const otp = certo === '111111' ? '222222' : '111111';
  const tentar = v => f('AuthLoginAsMail', { email: p.email, otp: v, docId });
  for (let i = 0; i < 4; i++) assert.equal(await tentar(otp), 'Invalid Otp');
  await assert.rejects(tentar(otp), /maximum number/);
  for (let i = 0; i < 210; i++) await assert.rejects(tentar(certo), /maximum number/);
});

test('sem login ninguém lê usuários nem contatos; o dono ainda lê os próprios contatos', async () => {
  const { dono, pessoas: [p], docId } = await enviado();
  for (const c of ['_User', 'contracts_Contactbook']) {
    await assert.rejects(chamar(`classes/${c}?limit=5`, {}, { metodo: 'GET' }), /unauthorized|Permission denied|denied/i);
    await assert.rejects(chamar(`classes/${c}/qualquer`, {}, { metodo: 'GET' }), /unauthorized|Permission denied|denied/i);
  }
  const { results } = await chamar(`classes/contracts_Contactbook?limit=50`, {}, { metodo: 'GET', sessao: dono.sessao });
  assert.ok(results.length >= 1);
  const sessao = await abrir(p, docId);
  const dela = await chamar(`classes/contracts_Contactbook?where=${encodeURIComponent(JSON.stringify({ objectId: p.id }))}`, {}, { metodo: 'GET', sessao });
  assert.equal(dela.results.length, 1);
});

test('código: pedir de novo reenvia o mesmo código, e o primeiro continua valendo', async () => {
  const { pessoas: [p], docId } = await enviado();
  await f('SendOTPMailV1', { email: p.email, docId });
  const primeiro = await codigoDoEmail(p.email);
  await f('SendOTPMailV1', { email: p.email, docId });
  let codigos = [];
  for (let i = 0; i < 25 && codigos.length < 2; i++) {
    await new Promise(s => setTimeout(s, 200));
    const r = await (await fetch(`${CAIXA}/search?query=${encodeURIComponent(`to:"${p.email}"`)}`)).json();
    codigos = r.messages.map(x => /^(\d{6}) é o seu código/.exec(x.Subject)?.[1]).filter(Boolean);
  }
  assert.ok(codigos.length >= 2 && codigos.every(c => c === primeiro));
  const res = await f('AuthLoginAsMail', { email: p.email, otp: primeiro, docId });
  assert.ok(res.sessionToken);
});

test('conta bloqueada não entra pelo código do e-mail', async () => {
  const a = await cadastrar();
  const antigo = await codigoDoEmail(a.email);
  const { id } = await contaDe(a.email);
  await adm('bloquear', { id });
  await f('SendOTPMailV1', { email: a.email });
  let otp = antigo;
  for (let i = 0; i < 25 && otp === antigo; i++) {
    await new Promise(s => setTimeout(s, 200));
    otp = await codigoDoEmail(a.email);
  }
  await assert.rejects(f('AuthLoginAsMail', { email: a.email, otp }), /bloqueada/);
});

test('administração: o dono vê cadastros, entradas, envios e quem assinou', async () => {
  const { dono: cliente, pessoas: [p], docId } = await enviado();
  const sessao = await aceitar(p, docId);
  const quem = async () => (await adm('contratos')).find(d => d.id === docId).assinam;
  assert.deepEqual(await quem(), [{ nome: p.nome, email: p.email, assinou: false }]);
  assert.equal((await assinar(p, docId, sessao)).status, 'success');
  assert.equal((await quem())[0].assinou, true);
  const { linhas } = await adm('atividade');
  const tem = (oque, email) => linhas.some(l => l.oque === oque && l.email === email);
  assert.ok(tem('Criou uma conta grátis', cliente.email));
  assert.ok(tem('Entrou no sistema', cliente.email));
  const l = linhas.find(x => x.oque === 'Documento lido e assinatura confirmada' && x.email === p.email);
  assert.ok(l?.documento && l.cliente);
  assert.ok(linhas.every((x, i) => !i || x.em.iso <= linhas[i - 1].em.iso));
  const antigos = await adm('atividade', { antes: l.em.iso });
  assert.ok(antigos.linhas.every(x => x.em.iso < l.em.iso));
  await assert.rejects(f('adm', { acao: 'atividade' }, { sessao: cliente.sessao }), /Área só do dono/);
});

test('cada conta só vê o que é dela; nada de outra conta nem do dono', async () => {
  const { dono: a, pessoas: [p], docId } = await enviado();
  const b = await cadastrar();
  const meu = await novoDocumento(b);
  await f('savecontact', { name: 'Contato de B', email: `b${randomUUID().slice(0, 8)}@teste.local` }, { sessao: b.sessao });
  const euA = await chamar('users/me', {}, { sessao: a.sessao, metodo: 'GET' });
  const perfilA = await f('getUserDetails', {}, { sessao: a.sessao });
  const op = { sessao: b.sessao };
  const tentar = async (nome, promessa) => [nome, JSON.stringify(await promessa.catch(e => `recusado: ${e.message}`))];
  const classes = ['contracts_Document', 'contracts_Template', 'contracts_Contactbook', 'contracts_Users', 'contracts_Signature',
    'contracts_Organizations', 'contracts_Teams', 'partners_Tenant', 'partners_DataFiles', 'partners_TenantCredits'];
  const relatorios = ['ByHuevtCFY', '4Hhwbp482K', '1MwEuxLEkF', 'kQUoW4hUXz', 'UPr2Fm5WY3', 'zNqBHXHsYH', 'd9k3UfYHBc', '5Go51Q7T8r', 'kC5mfynCi4', 'contacts', '6TeaPr321t'];
  const tela = r => f('getReport', { reportId: r, limit: 1000, skip: 0 }, op);
  const vistos = await Promise.all([
    ...classes.map(c => tentar(c, chamar(`classes/${c}?limit=1000&include=ExtUserPtr,Signers,TenantId`, undefined, { ...op, metodo: 'GET' }))),
    tentar('users', chamar('users?limit=1000', undefined, { ...op, metodo: 'GET' })),
    tentar('sessions', chamar('sessions?limit=1000', undefined, { ...op, metodo: 'GET' })),
    ...relatorios.map(r => tentar(`relatório ${r}`, tela(r))),
    tentar('drive', f('getDrive', { limit: 1000, skip: 0 }, op)),
    tentar('filtro', f('filterdocs', { searchTerm: 'Contrato', limit: 1000, skip: 0 }, op)),
    tentar('pessoas', f('getsigners', { search: '' }, op)),
    tentar('registro', f('trilha', { docId }, op)),
    tentar('perfil', f('getUserDetails', { email: a.email, userId: euA.objectId }, op)),
    ...['resumo', 'atividade', 'contas', 'contratos', 'recebidos', 'recusados'].map(x => tentar(`adm ${x}`, f('adm', { acao: x }, op))),
  ]);
  const alheios = { 'e-mail da outra conta': a.email, 'quem assina na outra': p.email, 'documento da outra': docId, 'acesso da outra': euA.objectId, 'ficha da outra': perfilA.objectId, 'e-mail do dono': DONO.email };
  const vazou = vistos.flatMap(([onde, texto]) =>
    Object.entries(alheios).filter(([, v]) => texto.includes(v)).map(([oque]) => `${onde}: ${oque}`));
  assert.deepEqual(vazou, []);
  // A própria conta continua vendo o que é dela.
  assert.ok(vistos.some(([, texto]) => texto.includes(meu.objectId)));
});

test('administração: rascunho com dados estragados não trava a lista de contratos', async () => {
  const a = await cadastrar();
  const d = await novoDocumento(a, { SignedUrl: undefined, Signers: ['x', 1, null, { a: 1 }], AuditTrail: [null, 'x', { Activity: 'Signed' }] })
    .catch(() => null);
  const lista = await adm('contratos');
  assert.ok(lista.length);
  if (d) assert.deepEqual(lista.find(x => x.id === d.objectId).assinam, []);
  await adm('atividade');
});

// ---------- "Assinar com gov.br" ----------
// Assina o PDF como o assinador do governo faz: acrescenta a assinatura no fim, sem mexer no resto.
// A raiz de teste (testes/govbr) só é aceita no servidor local.
import forge from 'node-forge';
import fs from 'node:fs';
// A raiz de teste não vai para o git: é criada aqui na primeira vez (o servidor local a lê a cada conferência).
const RAIZ_PEM = new URL('./govbr/raiz-teste.pem', import.meta.url);
const RAIZ_KEY = new URL('./govbr/raiz-teste.key', import.meta.url);
if (!fs.existsSync(RAIZ_PEM) || !fs.existsSync(RAIZ_KEY)) {
  const par = forge.pki.rsa.generateKeyPair(2048);
  const c = forge.pki.createCertificate();
  c.publicKey = par.publicKey;
  c.serialNumber = '01';
  c.validity.notBefore = new Date(Date.now() - 86400e3);
  c.validity.notAfter = new Date(Date.now() + 3650 * 86400e3);
  const nome = [{ name: 'commonName', value: 'Raiz de TESTE do Tres1 (nao confiar)' }, { name: 'organizationName', value: 'Teste' }];
  c.setSubject(nome);
  c.setIssuer(nome);
  c.setExtensions([{ name: 'basicConstraints', cA: true, critical: true }, { name: 'keyUsage', keyCertSign: true, cRLSign: true, critical: true }]);
  c.sign(par.privateKey, forge.md.sha256.create());
  fs.mkdirSync(new URL('./govbr/', import.meta.url), { recursive: true });
  fs.writeFileSync(RAIZ_PEM, forge.pki.certificateToPem(c));
  fs.writeFileSync(RAIZ_KEY, forge.pki.privateKeyToPem(par.privateKey));
}
const RAIZ = {
  cert: forge.pki.certificateFromPem(fs.readFileSync(RAIZ_PEM, 'utf8')),
  chave: forge.pki.privateKeyFromPem(fs.readFileSync(RAIZ_KEY, 'utf8')),
};
function certificadoDe(nome, emissor = RAIZ) {
  const par = forge.pki.rsa.generateKeyPair(2048);
  const c = forge.pki.createCertificate();
  c.publicKey = par.publicKey;
  c.serialNumber = '0' + randomUUID().replaceAll('-', '').slice(0, 15);
  c.validity.notBefore = new Date(Date.now() - 60e3);
  c.validity.notAfter = new Date(Date.now() + 86400e3);
  c.setSubject([{ name: 'commonName', value: nome }, { name: 'countryName', value: 'BR' }]);
  c.setIssuer(emissor.cert.subject.attributes);
  c.sign(emissor.chave, forge.md.sha256.create());
  return { cert: c, chave: par.privateKey };
}
function assinarNoGov(pdf, { nome = 'MARIA TESTE:12345678909', emissor = RAIZ, quando = new Date() } = {}) {
  const quem = certificadoDe(nome, emissor);
  const vaga = 'R'.repeat(10);
  const tamanho = 8192;
  // Revisão acrescentada como um assinador de verdade: objeto, índice (xref), trailer e startxref.
  const texto = pdf.toString('latin1');
  const raiz = [...texto.matchAll(/\/Root\s+(\d+ \d+ R)/g)].pop()[1];
  const anterior = [...texto.matchAll(/startxref\s+(\d+)/g)].pop()?.[1];
  const objeto = `\n9000 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /ETSI.CAdES.detached /ByteRange [0 ${vaga} ${vaga} ${vaga}] /Contents <${'0'.repeat(tamanho * 2)}> >>\nendobj\n`;
  const indice = pdf.length + objeto.length;
  const corpo = Buffer.from(
    `${objeto}xref\n9000 1\n${String(pdf.length + 1).padStart(10, '0')} 00000 n\r\ntrailer\n<< /Size 9001 /Root ${raiz}${anterior ? ` /Prev ${anterior}` : ''} >>\nstartxref\n${indice}\n%%EOF\n`,
    'latin1'
  );
  let arq = Buffer.concat([pdf, corpo]);
  const b = arq.indexOf('/Contents <', pdf.length) + 10;
  const c = b + tamanho * 2 + 2;
  const faixa = `0 ${b} ${c} ${arq.length - c}`.padEnd(`0 ${vaga} ${vaga} ${vaga}`.length, ' ');
  arq.write(faixa, arq.indexOf(`0 ${vaga}`, pdf.length), 'latin1');
  const conteudo = Buffer.concat([arq.subarray(0, b), arq.subarray(c)]);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(conteudo.toString('binary'));
  p7.addCertificate(quem.cert);
  p7.addSigner({
    key: quem.chave, certificate: quem.cert, digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: quando },
    ],
  });
  p7.sign({ detached: true });
  const hex = Buffer.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), 'binary').toString('hex');
  arq.write(hex.padEnd(tamanho * 2, '0'), b + 1, 'latin1');
  return arq;
}
const baixarPdf = async (docId, sessao) =>
  Buffer.from(await (await fetch((await f('getDocument', { docId }, { sessao })).SignedUrl)).arrayBuffer());
const devolverGov = (p, docId, sessao, pdf) =>
  f('assinargovbr', { docId, userId: p.id, arquivo: pdf.toString('base64') }, { sessao });

test('gov.br: PDF assinado no governo e devolvido conclui a assinatura, com selo, prova e anexo', async () => {
  const { dono, pessoas: [p], docId } = await enviado();
  const sessao = await aceitar(p, docId);
  const baixado = await baixarPdf(docId, sessao);
  const r = await devolverGov(p, docId, sessao, assinarNoGov(baixado));
  assert.equal(r.status, 'success');
  const doc = await f('getDocument', { docId }, { sessao: dono.sessao });
  assert.equal(doc.IsCompleted, true);
  const final = await PDFDocument.load(await (await fetch(doc.SignedUrl)).arrayBuffer());
  const nomes = final.catalog.lookup(PDFName.of('Names'), PDFDict)?.lookup(PDFName.of('EmbeddedFiles'), PDFDict);
  assert.ok(nomes, 'o PDF do gov.br vai anexado ao documento final');
  const trilha = await f('trilha', { docId }, { sessao: dono.sessao });
  assert.ok(JSON.stringify(trilha).includes('Assinatura gov.br de MARIA TESTE'));
  assert.ok(JSON.stringify(trilha).includes('***.456.789-**'));
  assert.ok(!JSON.stringify(trilha).includes('12345678909'), 'o CPF inteiro nunca aparece');
  await assert.rejects(devolverGov(p, docId, sessao, assinarNoGov(baixado)), /já foi assinado/);
});

test('gov.br: recusa PDF trocado, mexido depois, sem assinatura ou de autoridade desconhecida', async () => {
  const { pessoas: [p], docId } = await enviado();
  const outro = await cadastrar();
  const sessao = await aceitar(p, docId);
  const baixado = await baixarPdf(docId, sessao);
  const trocado = Buffer.from(baixado);
  trocado[200] ^= 1;
  await assert.rejects(devolverGov(p, docId, sessao, assinarNoGov(trocado)), /não é o documento baixado/);
  const mexido = Buffer.concat([assinarNoGov(baixado), Buffer.from('\n1 0 obj\n<<>>\nendobj\n')]);
  await assert.rejects(devolverGov(p, docId, sessao, mexido), /alterado depois de assinado/);
  await assert.rejects(devolverGov(p, docId, sessao, Buffer.concat([baixado, Buffer.from('\n%%EOF\n')])), /Não encontramos assinatura/);
  const falsa = { cert: null, chave: null };
  const par = forge.pki.rsa.generateKeyPair(2048);
  falsa.chave = par.privateKey;
  falsa.cert = forge.pki.createCertificate();
  falsa.cert.publicKey = par.publicKey;
  falsa.cert.serialNumber = '01';
  falsa.cert.validity.notBefore = new Date(Date.now() - 60e3);
  falsa.cert.validity.notAfter = new Date(Date.now() + 86400e3);
  falsa.cert.setSubject([{ name: 'commonName', value: 'AC Falsa' }]);
  falsa.cert.setIssuer([{ name: 'commonName', value: 'AC Falsa' }]);
  falsa.cert.sign(falsa.chave, forge.md.sha256.create());
  await assert.rejects(devolverGov(p, docId, sessao, assinarNoGov(baixado, { emissor: falsa })), /não é do gov.br nem/);
  await assert.rejects(devolverGov(p, docId, outro.sessao, assinarNoGov(baixado)), /permissão|própria pessoa|access/i);
  await assert.rejects(f('assinargovbr', { docId, userId: p.id, arquivo: 'não é pdf' }, { sessao }), /Envie o PDF/);
  const { IsCompleted } = await f('getDocument', { docId }, { sessao });
  assert.ok(!IsCompleted);
});

// ---------- Nova senha ("esqueci a senha") ----------
import { MongoClient } from 'mongodb';
const pedirNovaSenha = (email, ip = ipNovo()) =>
  fetch(`${API}/requestPasswordReset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Parse-Application-Id': 'opensign', 'X-Forwarded-For': ip },
    body: JSON.stringify({ email }),
  });
async function linkDaSenha(email) {
  for (let i = 0; i < 25; i++) {
    const r = await (await fetch(`${CAIXA}/search?query=${encodeURIComponent(`to:"${email}" subject:"Crie uma nova senha"`)}`)).json();
    if (r.messages?.length) {
      const m = await (await fetch(`${CAIXA}/message/${r.messages[0].ID}`)).json();
      return new URL(/https?:\/\/\S+request_password_reset\S+/.exec(m.Text)[0].replace(/[>)\]]+$/, ''));
    }
    await new Promise(s => setTimeout(s, 200));
  }
  throw new Error('o e-mail de nova senha não chegou');
}
// Troca a senha pelo formulário do link; devolve para onde o servidor mandou a pessoa.
async function trocarPeloLink(link, nova) {
  const corpo = new URLSearchParams({ token: link.searchParams.get('token'), new_password: nova, username: link.searchParams.get('username') || '' });
  const r = await fetch(`${API}/apps/opensign/request_password_reset`, {
    method: 'POST', body: corpo, redirect: 'manual', headers: { 'X-Forwarded-For': ipNovo() },
  });
  return r.headers.get('location') || String(r.status);
}

test('nova senha: resposta igual com ou sem conta, link de uso único e que vence', async () => {
  const a = await cadastrar();
  const comConta = await pedirNovaSenha(a.email);
  const semConta = await pedirNovaSenha(`ninguem${randomUUID().slice(0, 8)}@teste.local`);
  assert.equal(comConta.status, semConta.status);
  assert.deepEqual(await comConta.json(), await semConta.json());
  const link = await linkDaSenha(a.email);
  assert.match(link.searchParams.get('token'), /^[A-Za-z0-9]{25}$/);
  assert.match(await trocarPeloLink(link, 'Nova-senha-123'), /password_reset_success/);
  assert.ok(await entrar(a.email, 'Nova-senha-123'));
  assert.doesNotMatch(await trocarPeloLink(link, 'Outra-senha-456'), /password_reset_success/, 'o link vale uma vez só');
  // Link vencido: envelhece o prazo direto no banco.
  await (await pedirNovaSenha(a.email)).json();
  await new Promise(s => setTimeout(s, 600));
  const novo = await linkDaSenha(a.email);
  assert.notEqual(novo.searchParams.get('token'), link.searchParams.get('token'));
  const banco = new MongoClient(process.env.DATABASE_URI || process.env.MONGODB_URI);
  try {
    const u = await banco.db().collection('_User').findOne({ _perishable_token: novo.searchParams.get('token') });
    assert.ok(u._perishable_token_expires_at <= new Date(Date.now() + 15 * 60e3 + 5e3), 'vale no máximo 15 minutos');
    await banco.db().collection('_User').updateOne({ _id: u._id }, { $set: { _perishable_token_expires_at: new Date(Date.now() - 1000) } });
  } finally {
    await banco.close();
  }
  assert.doesNotMatch(await trocarPeloLink(novo, 'Vencida-senha-789'), /password_reset_success/, 'link vencido é recusado');
});

test('nova senha: limite por e-mail e por IP, igual para quem tem conta ou não', async () => {
  const a = await cadastrar();
  const ninguem = `ninguem${randomUUID().slice(0, 8)}@teste.local`;
  for (const email of [a.email, ninguem]) {
    for (let i = 0; i < 3; i++) assert.equal((await pedirNovaSenha(email)).status, 200);
    const barrado = await pedirNovaSenha(email);
    assert.equal(barrado.status, 429);
    assert.match((await barrado.json()).error, /Muitos pedidos de nova senha/);
  }
  const ip = ipNovo();
  for (let i = 0; i < 10; i++) assert.equal((await pedirNovaSenha(`x${randomUUID().slice(0, 8)}@teste.local`, ip)).status, 200);
  assert.equal((await pedirNovaSenha(`y${randomUUID().slice(0, 8)}@teste.local`, ip)).status, 429);
  assert.equal((await pedirNovaSenha(`z${randomUUID().slice(0, 8)}@teste.local`)).status, 200, 'outro IP segue normal');
  // Em lote o pedido escaparia do limite: é recusado.
  const lote = await fetch(`${API}/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Parse-Application-Id': 'opensign' },
    body: JSON.stringify({ requests: [{ method: 'POST', path: '/app/requestPasswordReset', body: { email: a.email } }] }),
  });
  assert.equal(lote.status, 400);
  assert.match((await lote.json()).error, /Esqueci a senha/);
});

test('gov.br: o nome do certificado precisa ter o primeiro nome e o último sobrenome cadastrados', async () => {
  const { mesmaPessoa } = await import('../cloud/tres1/govbr.js');
  assert.ok(mesmaPessoa('MARIA DA SILVA SANTOS:12345678909', 'Maria Santos'));
  assert.ok(mesmaPessoa('MARIA DA SILVA SANTOS:12345678909', 'Maria'));
  assert.ok(mesmaPessoa('JOSÉ ÁVILA:12345678909', 'jose avila'));
  assert.ok(!mesmaPessoa('MARIA OUTRA PESSOA:12345678909', 'Maria Santos'));
  assert.ok(!mesmaPessoa('JOAO SANTOS:12345678909', 'Maria Santos'));
});

test('gov.br: recusa conta gov.br de outra pessoa, página mudada antes de assinar e data antiga', async () => {
  const { pessoas: [p], docId } = await enviado();
  const sessao = await aceitar(p, docId);
  const baixado = await baixarPdf(docId, sessao);
  await assert.rejects(devolverGov(p, docId, sessao, assinarNoGov(baixado, { nome: 'JOAO OUTRO:98765432100' })), /assinado no gov.br por JOAO OUTRO/);
  await assert.rejects(
    devolverGov(p, docId, sessao, assinarNoGov(baixado, { quando: new Date(Date.now() - 5 * 86400e3) })),
    /não é de agora/
  );
  // Revisão acrescentada antes do gov.br que troca o conteúdo da página 1.
  const doc = await PDFDocument.load(baixado);
  const pagina = doc.getPage(0);
  const n = doc.context.largestObjectNumber + 1;
  const antiga = String(pagina.node);
  const novaPagina = /\/Contents/.test(antiga)
    ? antiga.replace(/\/Contents\s+(\d+ 0 R|\[[^\]]*\])/, `/Contents ${n} 0 R`)
    : antiga.replace('/Type /Page', `/Type /Page /Contents ${n} 0 R`);
  assert.notEqual(novaPagina, antiga);
  const texto = 'BT /F1 40 Tf 100 400 Td (VALOR ALTERADO) Tj ET';
  const extra = `
${n} 0 obj
<< /Length ${texto.length} >>
stream
${texto}
endstream
endobj
${pagina.ref.objectNumber} 0 obj
${novaPagina}
endobj
%%EOF
`;
  const mexido = Buffer.concat([baixado, Buffer.from(extra, 'latin1')]);
  await assert.rejects(devolverGov(p, docId, sessao, assinarNoGov(mexido)), /não é o documento baixado|alterado além da assinatura/);
  // Catálogo apontando para páginas novas (todas objetos novos).
  const catalogo = doc.context.trailerInfo.Root;
  const novoCatalogo = String(doc.catalog).replace(/\/Pages\s+\d+ 0 R/, `/Pages ${n + 1} 0 R`);
  assert.notEqual(novoCatalogo, String(doc.catalog));
  const outra = `
${n} 0 obj
<< /Length ${texto.length} >>
stream
${texto}
endstream
endobj
${n + 1} 0 obj
<< /Type /Pages /Kids [${n + 2} 0 R] /Count 1 >>
endobj
${n + 2} 0 obj
<< /Type /Page /Parent ${n + 1} 0 R /MediaBox [0 0 595 842] /Contents ${n} 0 R >>
endobj
${catalogo.objectNumber} 0 obj
${novoCatalogo}
endobj
%%EOF
`;
  const trocado = Buffer.concat([baixado, Buffer.from(outra, 'latin1')]);
  await assert.rejects(devolverGov(p, docId, sessao, assinarNoGov(trocado)), /alterado além da assinatura/);
  // Mesma página escrita duas vezes: a primeira (que um leitor pode usar) gira a página.
  const repetida = `
${pagina.ref.objectNumber} 0 obj
${antiga.replace('/Type /Page', '/Type /Page /Rotate 90')}
endobj
${pagina.ref.objectNumber} 0 obj
${antiga}
endobj
%%EOF
`;
  await assert.rejects(
    devolverGov(p, docId, sessao, assinarNoGov(Buffer.concat([baixado, Buffer.from(repetida, 'latin1')]))),
    /alterado além da assinatura/
  );
  // Final do PDF apontando para um catálogo novo, com ou sem nome disfarçado (#6F = o).
  for (const chave of ['/Root', '/R#6Fot']) {
    const raizNova = `
${n + 3} 0 obj
${String(doc.catalog)}
endobj
xref
0 0
trailer
<< /Size ${n + 4} ${chave} ${n + 3} 0 R >>
%%EOF
`;
    const outraRaiz = Buffer.concat([baixado, Buffer.from(raizNova, 'latin1')]);
    await assert.rejects(devolverGov(p, docId, sessao, assinarNoGov(outraRaiz)), /alterado além da assinatura|Não conseguimos ler este PDF/);
  }
  assert.ok(!(await f('getDocument', { docId }, { sessao })).IsCompleted);
});

// Link do WhatsApp: código entregue por quem enviou, sessão só para este documento e selfie antes de assinar.
const SELFIE = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(3000, 7), Buffer.from([0xff, 0xd9])]).toString('base64')}`;
async function pelaWhatsapp() {
  const e = await enviado();
  const p = e.pessoas[0];
  const { codigo } = await f('codigowhatsapp', { docId: e.docId, contato: p.id }, { sessao: e.dono.sessao });
  const { sessionToken } = await f('entrarwhatsapp', { docId: e.docId, contato: p.id, codigo });
  return { ...e, p, codigo, sessao: sessionToken };
}
// Chamada crua, para tentar passar a sessão por outros caminhos.
const cru = async (caminho, corpo, tipo) =>
  (await fetch(`${API}/${caminho}`, { method: 'POST', headers: { 'Content-Type': tipo, 'X-Forwarded-For': ipNovo() }, body: corpo })).json();

test('WhatsApp: só quem enviou gera o código, e o código errado não entra', async () => {
  const { dono, pessoas: [p], docId } = await enviado();
  const outro = await cadastrar();
  await assert.rejects(f('codigowhatsapp', { docId, contato: p.id }, { sessao: outro.sessao }), /Sem permissão/);
  const { codigo } = await f('codigowhatsapp', { docId, contato: p.id }, { sessao: dono.sessao });
  assert.match(codigo, /^\d{6}$/);
  const errado = String((Number(codigo) + 1) % 1e6).padStart(6, '0');
  await assert.rejects(f('entrarwhatsapp', { docId, contato: p.id, codigo: errado }), /Código errado/);
  for (let i = 0; i < 4; i++) await f('entrarwhatsapp', { docId, contato: p.id, codigo: errado }).catch(() => {});
  await assert.rejects(f('entrarwhatsapp', { docId, contato: p.id, codigo }), /bloqueado/);
  const novo = (await f('codigowhatsapp', { docId, contato: p.id }, { sessao: dono.sessao })).codigo;
  await assert.rejects(f('entrarwhatsapp', { docId, contato: { $ne: 1 }, codigo: novo }), /6 números|Documento|venceu|Pedido inválido/);
  assert.ok((await f('entrarwhatsapp', { docId, contato: p.id, codigo: novo })).sessionToken);
});

test('WhatsApp: a sessão do código só abre e assina este documento', async () => {
  const { dono, p, docId, sessao } = await pelaWhatsapp();
  const outroDoc = await enviado();
  const op = { sessao };
  assert.equal((await chamar('users/me', {}, { ...op, metodo: 'GET' })).email, p.email);
  assert.equal((await f('getDocument', { docId }, op)).objectId, docId);
  const negado = /só para assinar o documento/;
  await assert.rejects(f('getDocument', { docId: outroDoc.docId }, op), negado);
  await assert.rejects(chamar('classes/contracts_Document', {}, { ...op, metodo: 'GET' }), negado);
  await assert.rejects(chamar('classes/contracts_Contactbook', {}, { ...op, metodo: 'GET' }), negado);
  await assert.rejects(chamar('batch', { requests: [] }, op), negado);
  await assert.rejects(chamar('sessions', {}, { ...op, metodo: 'GET' }), negado);
  await assert.rejects(f('getdefaultsignature', {}, op), negado);
  await assert.rejects(f('trocaremail', { docId }, op), negado);
  const me = await chamar('users/me', {}, { ...op, metodo: 'GET' });
  await assert.rejects(chamar(`users/${me.objectId}`, { email: 'x@teste.local' }, { ...op, metodo: 'PUT' }), negado);
  // A sessão escondida no corpo, em texto ou formulário, também é barrada.
  const comoSdk = JSON.stringify({ _method: 'GET', _ApplicationId: 'opensign', _SessionToken: sessao });
  for (const tipo of ['text/plain', 'multipart/form-data', 'application/octet-stream']) {
    const r = await cru('classes/contracts_Document', comoSdk, tipo);
    assert.match(r.error || '', negado, `${tipo}: ${JSON.stringify(r).slice(0, 200)}`);
  }
  const form = new URLSearchParams({ _method: 'GET', _ApplicationId: 'opensign', _SessionToken: sessao }).toString();
  const r = await cru('classes/contracts_Document', form, 'application/x-www-form-urlencoded');
  assert.match(r.error || '', negado, JSON.stringify(r).slice(0, 200));
  // A sessão normal de quem enviou continua livre.
  assert.ok(Array.isArray((await chamar('classes/contracts_Document', {}, { sessao: dono.sessao, metodo: 'GET' })).results));
});

test('WhatsApp: selfie autorizada antes de assinar, guardada fora do PDF e registrada', async () => {
  const { dono, p, docId, sessao } = await pelaWhatsapp();
  const op = { sessao };
  assert.deepEqual(await f('situacaoselfie', { docId }, op), { precisa: true, feita: false });
  assert.equal((await f('situacaotermos', { docId }, op)).precisaCodigo, false);
  await f('aceitartermos', { docId, aceito: true }, op);
  await assert.rejects(assinar(p, docId, sessao), /Tire a selfie/);
  await assert.rejects(f('selfie', { docId, imagem: SELFIE }, op), /autoriza/);
  await assert.rejects(f('selfie', { docId, imagem: 'data:image/png;base64,AAAA', autorizo: true }, op), /inválida/);
  await f('selfie', { docId, imagem: SELFIE, autorizo: true }, op);
  assert.deepEqual(await f('situacaoselfie', { docId }, op), { precisa: true, feita: true });
  assert.equal((await assinar(p, docId, sessao)).status, 'success');
  await assert.rejects(f('selfie', { docId, imagem: SELFIE, autorizo: true }, op), /já assinou/);
  await assert.rejects(f('verselfie', { docId, contato: p.id }, op), /só para assinar/);
  assert.equal((await f('verselfie', { docId, contato: p.id }, { sessao: dono.sessao })).imagem, SELFIE);
  const t = await f('trilha', { docId }, { sessao: dono.sessao });
  assert.equal(t.intacta, true);
  const linha = e => t.linhas.find(l => l.evento === e);
  assert.match(linha('Código recebido e confirmado').detalhe, /Por WhatsApp/);
  assert.match(linha('Selfie tirada pela câmera').detalhe, /SHA-256/);
  // Quem entrou pelo e-mail continua sem selfie.
  const e = await enviado();
  const s2 = await aceitar(e.pessoas[0], e.docId);
  assert.deepEqual(await f('situacaoselfie', { docId: e.docId }, { sessao: s2 }), { precisa: false, feita: false });
});

test('WhatsApp: filtro escondido no endereço não abre outros cadastros', async () => {
  const { p, sessao } = await pelaWhatsapp();
  const me = await chamar('users/me', {}, { sessao, metodo: 'GET' });
  const corpo = { _method: 'GET', where: { objectId: me.objectId } };
  const negado = /só para assinar o documento/;
  await assert.rejects(chamar(`classes/_User?where=${encodeURIComponent('{}')}`, corpo, { sessao }), negado);
  await assert.rejects(chamar(`classes/contracts_Contactbook?where=${encodeURIComponent('{}')}`, { _method: 'GET', where: { objectId: p.id } }, { sessao }), negado);
  assert.equal((await chamar('classes/_User', corpo, { sessao })).results.length, 1);
});

test('WhatsApp: sessão misturada, endereço extra, outro documento e rotas próprias são barrados', async () => {
  const { dono, p, docId, sessao } = await pelaWhatsapp();
  const outro = await enviado();
  const negado = /só para assinar o documento/;
  // Documento certo no corpo e outro no endereço (o Parse usaria o do endereço).
  await assert.rejects(chamar(`functions/getDocument?docId=${outro.docId}`, { docId }, { sessao }), negado);
  // Abrir o outro documento pelo aviso de "visto".
  await assert.rejects(f('triggerevent', { event: 'viewed', body: { objectId: outro.docId } }, { sessao }), negado);
  await f('triggerevent', { event: 'viewed', body: { objectId: docId } }, { sessao });
  // Sessão normal num cabeçalho e a restrita no outro.
  const misturada = async (a, b) =>
    (await fetch(`${API}/functions/getDrive`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Parse-Application-Id': 'opensign', 'X-Parse-Session-Token': a, sessiontoken: b },
      body: '{}',
    })).json();
  assert.match((await misturada(dono.sessao, sessao)).error || '', negado);
  assert.match((await misturada(sessao, dono.sessao)).error || '', negado);
  // Busca do próprio cadastro trazendo dados junto.
  await assert.rejects(chamar('classes/contracts_Contactbook', { _method: 'GET', where: { objectId: p.id }, include: 'CreatedBy' }, { sessao }), negado);
  // Rotas fora do Parse.
  const rota = await fetch(`${API.replace('/app', '')}/docxtopdf`, { method: 'POST', headers: { sessiontoken: sessao } });
  assert.equal(rota.status, 403);
});

test('WhatsApp: pedir o escritório de quem enviou devolve vazio, sem erro', async () => {
  const { dono, sessao } = await pelaWhatsapp();
  const me = await chamar('users/me', {}, { sessao, metodo: 'GET' });
  assert.deepEqual(await f('gettenant', { userId: 'outraPessoa1' }, { sessao }), {});
  assert.ok(await f('gettenant', { userId: me.objectId }, { sessao }));
  assert.ok(dono.sessao);
});

// Assinatura a rogo: cliente que não sabe assinar confirma pelo celular; depois assinam a rogo e duas testemunhas.
const JPEG_FALSO = SELFIE;
const WEBM_FALSO = `data:video/webm;base64,${Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(5000, 3)]).toString('base64')}`;
async function comRogo() {
  const e = await enviado(['Rogado', 'Testemunha Um', 'Testemunha Dois']);
  const [r, t1, t2] = e.pessoas;
  const op = { sessao: e.dono.sessao };
  await f('rogoconfigurar', { docId: e.docId, nome: 'José da Silva', telefone: '(86) 99999-0001', rogado: r.id, testemunhas: [t1.id, t2.id] }, op);
  return { ...e, op };
}

test('a rogo: só quem enviou configura, com três pessoas diferentes do documento', async () => {
  const { dono, pessoas: [r, t1], docId } = await enviado(['Rogado', 'Testemunha Um', 'Testemunha Dois']);
  const outro = await cadastrar();
  const base = { docId, nome: 'José da Silva', telefone: '86999990001', rogado: r.id };
  await assert.rejects(f('rogoconfigurar', { ...base, testemunhas: [t1.id, t1.id] }, { sessao: dono.sessao }), /três pessoas diferentes/);
  await assert.rejects(f('rogoconfigurar', { ...base, testemunhas: [t1.id, 'naoexiste1'] }, { sessao: dono.sessao }), /três pessoas diferentes/);
  await assert.rejects(f('rogoconfigurar', { ...base, telefone: '12' }, { sessao: dono.sessao }), /celular/);
  await assert.rejects(f('rogoconfigurar', { ...base, testemunhas: [t1.id, r.id] }, { sessao: outro.sessao }), /Sem permissão/);
});

test('a rogo: cliente confirma pelo código; ninguém assina antes; folha mostra os papéis', async () => {
  const { dono, pessoas: [r, t1, t2], docId, op } = await comRogo();
  const sr = await aceitar(r, docId);
  await assert.rejects(assinar(r, docId, sr), /ainda não confirmou/);
  const { codigo } = await f('rogocodigo', { docId }, op);
  await assert.rejects(f('rogoentrar', { docId, codigo: codigo === '000000' ? '111111' : '000000' }), /Código errado/);
  const { chave } = await f('rogoentrar', { docId, codigo });
  const c = { docId, chave };
  await assert.rejects(f('rogosituacao', { docId, chave: 'x'.repeat(48) }), /venceu/);
  assert.equal((await f('rogosituacao', c)).nome, 'José da Silva');
  assert.ok((await f('rogopdf', c)).pdf.length > 100);
  await assert.rejects(f('rogoaceitar', { ...c, concordo: true }), /Ouça o documento/);
  await f('rogoouviu', c);
  await assert.rejects(f('rogoaceitar', { ...c, concordo: true }), /Falta: Selfie/);
  await assert.rejects(f('rogoprova', { ...c, tipo: 'selfie', dados: WEBM_FALSO }), /Foto inválida/);
  await assert.rejects(f('rogoprova', { ...c, tipo: 'toString', dados: JPEG_FALSO }), /desconhecida/);
  await f('rogoprova', { ...c, tipo: 'selfie', dados: JPEG_FALSO });
  await f('rogoprova', { ...c, tipo: 'docfrente', dados: JPEG_FALSO });
  await assert.rejects(f('rogoaceitar', { ...c, concordo: true }), /Falta: Vídeo/);
  await f('rogoprova', { ...c, tipo: 'video', dados: WEBM_FALSO });
  await assert.rejects(f('rogoaceitar', c), /Concordo/);
  await f('rogoaceitar', { ...c, concordo: true });
  await assert.rejects(f('rogoprova', { ...c, tipo: 'selfie', dados: JPEG_FALSO }), /já confirmou/);
  await assert.rejects(f('rogoconfigurar', { docId, nome: 'Outro Nome', telefone: '86999990001', rogado: t1.id, testemunhas: [r.id, t2.id] }, op), /já confirmou/);
  const d = await f('rogodono', { docId }, op);
  assert.equal(d.aceite !== null && d.provas.video && !d.provas.docverso, true);
  assert.equal((await f('rogodono', { docId, tipo: 'video' }, op)).dados, WEBM_FALSO);
  await assert.rejects(f('rogodono', { docId }, { sessao: sr }), /Sem permissão/);
  assert.equal((await assinar(r, docId, sr)).status, 'success');
  for (const p of [t1, t2]) assert.equal((await assinar(p, docId, await aceitar(p, docId))).status, 'success');
  const t = await f('trilha', { docId }, op);
  assert.equal(t.intacta, true);
  for (const e of ['Cliente que não sabe assinar indicado (assinatura a rogo)', 'Documento lido em voz alta para o cliente', 'Cliente declarou concordar (assinatura a rogo)', 'Documento concluído']) {
    assert.ok(t.linhas.some(l => l.evento === e), e);
  }
});

test('código do WhatsApp e do cliente a rogo: vinte tentativas ao mesmo tempo não passam de cinco', async () => {
  const { docId, op } = await comRogo();
  const { codigo } = await f('rogocodigo', { docId }, op);
  const errado = codigo === '000000' ? '111111' : '000000';
  const r = await Promise.allSettled(Array.from({ length: 20 }, () => f('rogoentrar', { docId, codigo: errado })));
  assert.equal(r.filter(x => /Código errado/.test(x.reason?.message)).length, 5);
  await assert.rejects(f('rogoentrar', { docId, codigo }), /bloqueado/);
  const w = await enviado();
  const { codigo: c2 } = await f('codigowhatsapp', { docId: w.docId, contato: w.pessoas[0].id }, { sessao: w.dono.sessao });
  const e2 = c2 === '000000' ? '111111' : '000000';
  const r2 = await Promise.allSettled(Array.from({ length: 20 }, () => f('entrarwhatsapp', { docId: w.docId, contato: w.pessoas[0].id, codigo: e2 })));
  assert.equal(r2.filter(x => /Código errado/.test(x.reason?.message)).length, 5);
  await assert.rejects(f('entrarwhatsapp', { docId: w.docId, contato: w.pessoas[0].id, codigo: c2 }), /bloqueado/);
});
