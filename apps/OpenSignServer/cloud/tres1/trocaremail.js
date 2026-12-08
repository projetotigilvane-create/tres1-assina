// Corrige o e-mail de quem ainda não assinou. O antigo perde o acesso e a troca fica registrada.
import { emailLimpo, erro, ponteiro } from './base.js';
import { pessoaNoDocumento, registrar, so } from './trilha.js';

const CONTATO = 'contracts_Contactbook';

async function contatoCom(request, email, antigo) {
  const procurar = () => {
    const q = new Parse.Query(CONTATO);
    q.equalTo('CreatedBy', ponteiro('_User', request.user.id));
    q.equalTo('Email', email);
    q.notEqualTo('IsDeleted', true);
    return q.first({ useMasterKey: true });
  };
  const achado = await procurar();
  if (achado) return achado;
  await Parse.Cloud.run(
    'savecontact',
    {
      email,
      name: antigo.get('Name'),
      phone: antigo.get('Phone'),
      company: antigo.get('Company'),
      jobTitle: antigo.get('JobTitle'),
    },
    { sessionToken: request.user.getSessionToken() }
  );
  return procurar();
}

export async function trocarEmail(request) {
  const { docId, contato } = request.params;
  if (!request.user) throw erro('Entre na sua conta.', Parse.Error.INVALID_SESSION_TOKEN);
  const email = emailLimpo(request.params.email);
  if (!email) throw erro('Confira o e-mail.');

  const conferir = async () => {
    const { doc, criador, ...eu } = await pessoaNoDocumento(request, docId);
    const antigo = doc.get('Signers')?.find(s => s.id === contato);
    if (!criador || !antigo) throw erro('Sem permissão neste documento.');
    const parado = ['IsCompleted', 'IsDeclined'].some(c => doc.get(c)) || doc.get('ExpiryDate') < new Date();
    if (!doc.get('SignedUrl') || parado) throw erro('Este documento não está em andamento.');
    const assinou = doc.get('AuditTrail')?.some(
      a => a.Activity === 'Signed' && (a.UserPtr?.id || a.UserPtr?.objectId) === contato
    );
    if (assinou) throw erro('Esta pessoa já assinou.');
    if (doc.get('Signers').some(s => emailLimpo(s.get('Email')) === email)) {
      throw erro('Este e-mail já está no documento.');
    }
    return { doc, antigo, eu };
  };
  const novo = await contatoCom(request, email, (await conferir()).antigo);
  if (!novo?.get('UserId')) throw erro('Não foi possível usar este e-mail.');

  // Confere de novo: a pessoa pode ter assinado enquanto o contato era criado.
  const { doc, antigo, eu } = await conferir();
  const aponta = ponteiro(CONTATO, novo.id);
  const pessoas = doc.get('Signers').map(s => (s.id === contato ? novo : s));
  doc.set('Signers', pessoas.map(s => ponteiro(s.className, s.id)));
  doc.set(
    'Placeholders',
    doc.get('Placeholders').map(p =>
      p.signerObjId === contato
        ? { ...p, signerObjId: novo.id, signerPtr: aponta, ...(p.email && { email }) }
        : p
    )
  );
  const dono = doc.get('CreatedBy').id;
  const acl = new Parse.ACL({ [dono]: { read: true, write: true } });
  pessoas.forEach(s => acl.setReadAccess(s.get('UserId').id, true));
  doc.setACL(acl);
  await doc.save(null, { useMasterKey: true });
  await registrar(docId, 'emailTrocado', {
    request,
    userId: request.user.id,
    ...so(eu),
    detalhe: `De ${antigo.get('Name')} <${antigo.get('Email')}> para ${novo.get('Name')} <${email}>`,
  });
  return { objectId: novo.id, Name: novo.get('Name'), Email: email, Phone: novo.get('Phone') };
}
