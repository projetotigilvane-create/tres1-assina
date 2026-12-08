import { usuarioDe } from '../tres1/trilha.js';
import { projectDocumentResponse } from './getDocumentResponse.js';

export default async function getDocument(request) {
  const docId = request.params.docId;
  const include = request?.params?.include || '';
  try {
    if (docId) {
      try {
        const query = new Parse.Query('contracts_Document');
        query.equalTo('objectId', docId);
        query.include('ExtUserPtr');
        query.include('ExtUserPtr.TenantId');
        query.include('CreatedBy');
        query.include('Signers');
        query.include('AuditTrail.UserPtr');
        query.include('Placeholders');
        query.include('DeclineBy');
        query.notEqualTo('IsArchive', true);
        const requestedIncludes = String(include)
          .split(',')
          .map(field => field.trim())
          .filter(field => field === 'Bcc' || field === 'Cc');
        for (const field of requestedIncludes) {
          query.include(field);
        }
        const res = await query.first({ useMasterKey: true });
        if (res) {
          // Só quem enviou ou quem foi chamado a assinar, sempre com sessão.
          const user = await usuarioDe(request);
          if (!user || !res.getACL()?.getReadAccess(user.id)) {
            return { error: "You don't have access of this document!" };
          }
          return projectDocumentResponse(JSON.parse(JSON.stringify(res)), include);
        } else {
          return { error: "document deleted or you don't have access." };
        }
      } catch (err) {
        console.log('err', err);
        return err;
      }
    } else {
      return { error: 'Please pass required parameters!' };
    }
  } catch (err) {
    console.log('err', err);
    if (err.code == 209) {
      return { error: 'Invalid session token' };
    } else {
      return { error: "You don't have access of this document!" };
    }
  }
}
