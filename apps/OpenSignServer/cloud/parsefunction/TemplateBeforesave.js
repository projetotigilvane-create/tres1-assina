import { MAX_DESCRIPTION_LENGTH, MAX_NAME_LENGTH, MAX_NOTE_LENGTH } from '../../Utils.js';
import { conferirArquivos } from '../tres1/arquivo.js';
import { autorizarModelo, conferirPrazos } from '../tres1/contas.js';
import { setTemplateCount } from '../../utils/CountUtils.js';

async function TemplateBeforeSave(request) {
  await conferirArquivos(request);
  await autorizarModelo(request);
  conferirPrazos(request.object);
  if (!request.original) {
    const validations = [
      { field: 'Name', max: MAX_NAME_LENGTH },
      { field: 'Note', max: MAX_NOTE_LENGTH },
      { field: 'Description', max: MAX_DESCRIPTION_LENGTH },
    ];

    for (const { field, max } of validations) {
      const value = request.object?.get(field);
      if (value && value.length > max) {
        throw new Parse.Error(
          Parse.Error.VALIDATION_ERROR,
          `The "${field}" field must be at most ${max} characters long.`
        );
      }
    }
  }
  try {
    if (!request.original) {
      // below code is used to update template when user sent template or self signed
      const template = request.object;

      if (template?.get('ExtUserPtr')?.id) {
        setTemplateCount(template?.get('ExtUserPtr')?.id);
      }
    }
  } catch (err) {
    console.log('err in template beforesave', err.message);
  }
}
export default TemplateBeforeSave;
