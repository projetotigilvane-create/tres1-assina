import { MAX_DESCRIPTION_LENGTH, MAX_NAME_LENGTH, MAX_NOTE_LENGTH } from '../../Utils.js';
import { conferirArquivos } from '../tres1/arquivo.js';
import { autorizarDocumento, autorizarPasta, conferirPrazos, identificarDono } from '../tres1/contas.js';
import { setDocumentCount } from '../../utils/CountUtils.js';

async function DocumentBeforesave(request) {
  await conferirArquivos(request);
  await identificarDono(request);
  if (!request.original) {
    const validations = [
      { field: 'Name', max: MAX_NAME_LENGTH },
      { field: 'Note', max: MAX_NOTE_LENGTH },
      { field: 'Description', max: MAX_DESCRIPTION_LENGTH },
    ];

    for (const { field, max } of validations) {
      const value = request?.object?.get(field);
      if (value && value.length > max) {
        throw new Parse.Error(
          Parse.Error.VALIDATION_ERROR,
          `The "${field}" field must be at most ${max} characters long.`
        );
      }
    }
  }
  conferirPrazos(request.object);
  // Código de confirmação obrigatório: sem ele, quem tivesse o link leria e assinaria.
  if (request.object.get('Type') === 'Folder') autorizarPasta(request);
  else {
    request.object.set('IsEnableOTP', true);
    await autorizarDocumento(request);
  }
  try {
    // below code is used to update document when user sent document or self signed
    const document = request.object;
    const oldDocument = request.original;

    // Check if SignedUrl field has been added (transition from undefined to defined)
    if (oldDocument && !oldDocument?.get('SignedUrl') && document?.get('SignedUrl')) {
      if (oldDocument?.get('ExtUserPtr')?.id) {
        setDocumentCount(oldDocument?.get('ExtUserPtr')?.id);
      }
      if (document?.get('Signers') && document.get('Signers').length > 0) {
        document.set('DocSentAt', new Date());
      }
    }
  } catch (err) {
    console.log('err in document beforesave', err.message);
  }
}
export default DocumentBeforesave;
