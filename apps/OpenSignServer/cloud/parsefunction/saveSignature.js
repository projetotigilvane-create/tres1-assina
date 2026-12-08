import { conferirArquivos } from '../tres1/arquivo.js';

export default async function saveSignature(request) {
  const { signature, userId, initials, id, title, stamp } = request.params;

  if (!userId) {
    throw new Parse.Error(Parse.Error.INVALID_QUERY, 'Missing userId parameter.');
  }
  if (userId !== request.user?.id) {
    throw new Parse.Error(Parse.Error.INVALID_QUERY, 'Cannot save signature for the current user.');
  }
  const userPtr = { __type: 'Pointer', className: '_User', objectId: userId };
  try {
    const signatureCls = new Parse.Object('contracts_Signature');
    let minha;
    if (id) {
      minha = await new Parse.Query('contracts_Signature').get(id, { useMasterKey: true });
      if (minha.get('UserId')?.id !== userId) {
        throw new Parse.Error(Parse.Error.OPERATION_FORBIDDEN, 'Sem permissão nesta assinatura.');
      }
      signatureCls.id = id;
    }
    if (initials) {
      signatureCls.set('Initials', initials);
    }
    if (signature) {
      signatureCls.set('ImageURL', signature);
    }
    if (stamp) {
      signatureCls.set('Stamp', stamp);
    }
    if (title) {
      signatureCls.set('SignatureName', title);
    }
    if (userPtr) {
      signatureCls.set('UserId', userPtr);
    }
    await conferirArquivos({ object: signatureCls, original: minha, user: request.user });
    signatureCls.setACL(new Parse.ACL({ [userId]: { read: true, write: true } }));
    const signRes = await signatureCls.save(null, { useMasterKey: true });
    return signRes;
  } catch (err) {
    throw err;
  }
}
