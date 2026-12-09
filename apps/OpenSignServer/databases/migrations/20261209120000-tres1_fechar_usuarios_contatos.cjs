/**
 * Tres1: usuários e contatos (nome, e-mail, telefone de quem assina) só podem ser
 * lidos por quem entrou no sistema. A trava de cada registro (ACL) continua decidindo
 * quem vê o quê; apagar e criar campos fica só com o servidor.
 * A criação de usuário continua aberta porque o cadastro (usersignup, AddAdmin) usa signUp.
 *
 * @param {Parse} Parse
 */
const LOGADO = { requiresAuthentication: true };

async function trocar(Parse, classe, clp) {
  const schema = new Parse.Schema(classe);
  schema.setCLP(clp);
  try {
    await schema.update();
  } catch (e) {
    await schema.save();
  }
}

exports.up = async Parse => {
  await trocar(Parse, '_User', {
    get: LOGADO,
    find: LOGADO,
    count: LOGADO,
    create: { '*': true },
    update: LOGADO,
    delete: {},
    addField: {},
  });
  await trocar(Parse, 'contracts_Contactbook', {
    get: LOGADO,
    find: LOGADO,
    count: LOGADO,
    create: LOGADO,
    update: LOGADO,
    delete: {},
    addField: {},
  });
};

exports.down = async Parse => {
  const aberto = {
    get: { '*': true },
    find: { '*': true },
    count: { '*': true },
    create: { '*': true },
    update: { '*': true },
    delete: {},
    addField: {},
  };
  await trocar(Parse, '_User', aberto);
  await trocar(Parse, 'contracts_Contactbook', aberto);
};
