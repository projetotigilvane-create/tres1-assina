import { registrarAbertura } from '../tres1/trilha.js';

// Marca que a pessoa abriu o documento. Quem é a pessoa vem da sessão, não do que o navegador diz.
export default async function triggerEvent(request) {
  const { event, body } = request.params;
  if (event !== 'viewed') return { message: 'event called!' };
  try {
    const { doc, contato } = await registrarAbertura(request, body?.objectId);
    const trilha = doc.get('AuditTrail') || [];
    if (contato && !trilha.some(x => x.UserPtr?.id === contato.id)) {
      const mudar = new Parse.Object('contracts_Document');
      mudar.id = doc.id;
      mudar.add('AuditTrail', {
        UserPtr: { __type: 'Pointer', className: 'contracts_Contactbook', objectId: contato.id },
        SignedUrl: doc.get('SignedUrl') || '',
        Activity: 'Viewed',
        ipAddress: request.headers['x-real-ip'] || '',
        ViewedOn: new Date().toISOString(),
      });
      await mudar.save(null, { useMasterKey: true });
    }
    return { message: 'event called!' };
  } catch (err) {
    console.log('triggerEvent error:', err.message);
    return { message: 'Something went wrong!' };
  }
}
