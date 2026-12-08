import { lerArquivo } from '../tres1/arquivo.js';
import { dataHora } from '../tres1/folha.js';
import { registrar, sha256 } from '../tres1/trilha.js';

async function registrarEnvio({ object, original, user, headers }) {
  const antes = original?.get('ExpiryDate')?.getTime();
  if (user && original?.get('SignedUrl') && antes !== object.get('ExpiryDate')?.getTime()) {
    await registrar(object.id, 'prazo', {
      request: headers && { headers },
      userId: user.id,
      email: user.get('email'),
      detalhe: `Novo prazo: ${dataHora(object.get('ExpiryDate'))}`,
    });
  }
  if (object.get('IsCompleted')) return; // "Assine você mesmo": já registrado antes de assinar
  if (original?.get('SignedUrl') || !object.get('SignedUrl') || object.get('Type') === 'Folder') return;
  let detalhe = '';
  try {
    detalhe = `SHA-256 do original: ${sha256(await lerArquivo(object.get('SignedUrl')))}`;
  } catch (e) {
    console.error('hash do original:', e.message);
  }
  const dono = await object.get('ExtUserPtr')?.fetch({ useMasterKey: true });
  await registrar(object.id, 'enviado', {
    request: headers && { headers },
    userId: user?.id || object.get('CreatedBy')?.id,
    nome: dono?.get('Name'),
    email: dono?.get('Email'),
    detalhe,
  });
}

async function DocumentAftersave(request) {
  try {
    await registrarEnvio(request);
  } catch (e) {
    console.error('registro do envio:', e.message);
  }
  try {
    if (!request.original) {
      console.log('new entry is insert in contracts_Document ', request?.object?.id);
      const obj = request.object;
      const objId = obj?.id;
      const createdAt = obj?.createdAt || obj?.get?.('createdAt');
      const folder = obj?.get?.('Type');
      const ip = request?.headers?.['x-real-ip'] || '';
      const originIp = obj?.get?.('OriginIp') || '';
      let persistedDocument = obj;
      if (createdAt) {
        persistedDocument = await updateDocumentMeta({ objId, createdAt, folder, ip, originIp });
      }

      const signers = obj?.get?.('Signers');
      const hasSigners = Array.isArray(signers) && signers.length > 0;
      // update acl of New Document If There are signers present in array
      if (hasSigners) {
        await updateAclDoc(objId);
      } else if (objId && request?.user) {
        await updateSelfDoc(objId);
      }
    } else {
      if (request?.user) {
        const signers = request.object.get('Signers');
        if (signers && signers.length > 0) {
          await updateAclDoc(request.object.id);
        } else {
          if (request?.object?.id) {
            await updateSelfDoc(request.object.id);
          }
        }
      }
    }
  } catch (err) {
    console.log('err in aftersave of contracts_Document');
    console.log(err);
  }

  async function updateDocumentMeta({ objId, createdAt, folder, ip, originIp }) {
    const documentQuery = new Parse.Query('contracts_Document');
    documentQuery.include('ExtUserPtr.TenantId');

    const doc = await documentQuery.get(objId, { useMasterKey: true });
    if (folder === undefined || folder === 'AIDoc') {
      // ExpiryDate
      const timeToCompleteDays =
        folder === undefined
          ? doc.get('TimeToCompleteDays') || 15 // keep your default=15 only for "undefined folder"
          : doc.get('TimeToCompleteDays'); // keep original behavior for AIDoc (no forced default)

      if (typeof timeToCompleteDays === 'number' && createdAt) {
        const expiryDate = new Date(createdAt);
        expiryDate.setDate(expiryDate.getDate() + timeToCompleteDays);
        doc.set('ExpiryDate', expiryDate);
      }

      // OriginIp
      if (!originIp) {
        doc.set('OriginIp', ip);
      }

      // Automatic reminders
      const autoReminder = doc.get('AutomaticReminders') || false;
      if (autoReminder && createdAt) {
        const remindOnceInEvery = doc.get('RemindOnceInEvery') || 5;
        const reminderDate = new Date(createdAt);
        reminderDate.setDate(reminderDate.getDate() + remindOnceInEvery);
        doc.set('NextReminderDate', reminderDate);
      }
    }

    await doc.save(null, { useMasterKey: true });
    return doc;
  }

  async function updateAclDoc(objId) {
    const Query = new Parse.Query('contracts_Document');
    Query.include('Signers');
    Query.include('ExtUserPtr.TenantId');
    Query.include('CreatedBy');
    const updateACL = await Query.get(objId, { useMasterKey: true });
    const res = JSON.parse(JSON.stringify(updateACL));
    const UsersPtr = res.Signers.map(item => item.UserId);

    if (res.Signers[0].ExtUserPtr) {
      const ExtUserSigners = res.Signers.map(item => {
        return {
          __type: 'Pointer',
          className: 'contracts_Users',
          objectId: item.ExtUserPtr.objectId,
        };
      });
      updateACL.set('Signers', ExtUserSigners);
    }

    const newACL = new Parse.ACL();
    newACL.setPublicReadAccess(false);
    newACL.setPublicWriteAccess(false);
    if (res?.CreatedBy) {
      newACL.setReadAccess(res?.CreatedBy?.objectId, true);
      newACL.setWriteAccess(res?.CreatedBy?.objectId, true);
    }
    UsersPtr.forEach(x => {
      newACL.setReadAccess(x.objectId, true);
      // Quem assina só lê: a assinatura é gravada pelo servidor.
      if (x.objectId !== res?.CreatedBy?.objectId) newACL.setWriteAccess(x.objectId, false);
    });

    updateACL.setACL(newACL);
    await updateACL.save(null, { useMasterKey: true });
  }

  async function updateSelfDoc(objId) {
    const Query = new Parse.Query('contracts_Document');
    Query.include('CreatedBy');
    Query.include('ExtUserPtr.TenantId');
    const updateACL = await Query.get(objId, { useMasterKey: true });
    const res = JSON.parse(JSON.stringify(updateACL));
    const newACL = new Parse.ACL();
    newACL.setPublicReadAccess(false);
    newACL.setPublicWriteAccess(false);
    if (res?.CreatedBy) {
      newACL.setReadAccess(res?.CreatedBy?.objectId, true);
      newACL.setWriteAccess(res?.CreatedBy?.objectId, true);
    }
    updateACL.setACL(newACL);
    await updateACL.save(null, { useMasterKey: true });
  }
}

export default DocumentAftersave;
