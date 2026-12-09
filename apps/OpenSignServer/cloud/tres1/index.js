import './guarda.js';
import { erro } from './base.js';
import * as cadastro from './cadastro.js';
import * as painel from './administracao.js';
import * as termos from './termos.js';
import { pessoaNoDocumento, registrarWhatsapp, verTrilha } from './trilha.js';
import { anotarArquivo, conferirArquivos } from './arquivo.js';
import { comTrava } from './trava.js';
import { trocarEmail } from './trocaremail.js';
import * as whatsapp from './whatsapp.js';
import * as rogo from './rogo.js';
import { antesDeEntrar, depoisDeEntrar, protegerPerfil, protegerUsuario } from './contas.js';

Parse.Cloud.beforeSave('contracts_Users', protegerPerfil);
Parse.Cloud.beforeSave(Parse.User, protegerUsuario);
Parse.Cloud.beforeLogin(antesDeEntrar);
Parse.Cloud.afterLogin(depoisDeEntrar);

Parse.Cloud.define('configpublica', cadastro.configPublica);
Parse.Cloud.define('cadastrocodigo', cadastro.cadastroCodigo);
Parse.Cloud.define('cadastrocriar', cadastro.cadastroCriar);
Parse.Cloud.define('visita', cadastro.visita);
Parse.Cloud.define('minhaconta', cadastro.minhaConta);
Parse.Cloud.define('pedircancelamento', cadastro.pedirCancelamento);
Parse.Cloud.define('admsituacao', painel.admSituacao);
Parse.Cloud.define('admcodigo', painel.admCodigo);
Parse.Cloud.define('admconfirmar', painel.admConfirmar);
Parse.Cloud.define('adm', painel.adm);
Parse.Cloud.define('situacaotermos', termos.situacaoTermos);
Parse.Cloud.define('codigotermos', termos.codigoTermos);
Parse.Cloud.define('aceitartermos', termos.aceitarTermos);
Parse.Cloud.define('trilha', verTrilha);
Parse.Cloud.define('enviowhatsapp', registrarWhatsapp);
Parse.Cloud.define('codigowhatsapp', whatsapp.codigoWhatsapp);
Parse.Cloud.define('entrarwhatsapp', whatsapp.entrarWhatsapp);
Parse.Cloud.define('situacaoselfie', whatsapp.situacaoSelfie);
Parse.Cloud.define('selfie', whatsapp.guardarSelfie);
Parse.Cloud.define('verselfie', whatsapp.verSelfie);
Parse.Cloud.define('rogoconfigurar', rogo.rogoConfigurar);
Parse.Cloud.define('rogocodigo', rogo.rogoCodigo);
Parse.Cloud.define('rogoentrar', rogo.rogoEntrar);
Parse.Cloud.define('rogosituacao', rogo.rogoSituacao);
Parse.Cloud.define('rogopdf', rogo.rogoPdf);
Parse.Cloud.define('rogoouviu', rogo.rogoOuviu);
Parse.Cloud.define('rogoprova', rogo.rogoProva);
Parse.Cloud.define('rogoaceitar', rogo.rogoAceitar);
Parse.Cloud.define('rogodono', rogo.rogoDono);
Parse.Cloud.define('trocaremail', async r => {
  await pessoaNoDocumento(r, r.params.docId);
  return comTrava(r.params.docId, () => trocarEmail(r));
});

// Documento enviado é prova: não se apaga pelo navegador.
Parse.Cloud.beforeDelete('contracts_Document', r => {
  if (!r.master && r.object.get('SignedUrl')) throw erro('Documento enviado não pode ser apagado.');
});

Parse.Cloud.afterSave(Parse.File, anotarArquivo);
Parse.Cloud.beforeSave('partners_Tenant', conferirArquivos);

// O contato diz quem assina: pelo navegador só se apaga, nunca se troca a pessoa.
Parse.Cloud.beforeSave('contracts_Contactbook', r => {
  if (r.master) return;
  if (!r.original || r.object.dirtyKeys().some(c => c !== 'IsDeleted')) {
    throw erro('Este contato não pode ser alterado aqui.');
  }
});

// Assinaturas guardadas, espaço usado e lista de arquivos: só o servidor lê e grava.
for (const gancho of ['beforeSave', 'beforeFind']) {
  for (const classe of ['contracts_Signature', 'partners_TenantCredits', 'partners_DataFiles']) {
    Parse.Cloud[gancho](classe, r => {
      if (!r.master) throw erro('Sem permissão.');
    });
  }
}
