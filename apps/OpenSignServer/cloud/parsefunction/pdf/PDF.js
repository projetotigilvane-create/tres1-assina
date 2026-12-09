import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import axios from 'axios';
import { PDFDocument } from 'pdf-lib';
import {
  cloudServerUrl,
  replaceMailVaribles,
  saveFileUsage,
  getSecureUrl,
  serverAppId,
} from '../../../Utils.js';
import {
  escapeHtml,
  renderDocumentEmail,
  resolveBrandContext,
  resolveDeploymentBrand,
} from '../../../utils/brandContext.js';
import { lerArquivo } from '../../tres1/arquivo.js';
import { erro } from '../../tres1/base.js';
import { carimbar, conferirCampos } from '../../tres1/carimbo.js';
import { conferirGovbr, conferirPaginas, descreverGovbr, mesmaPessoa, SeloGovbr } from '../../tres1/govbr.js';
import GenerateCertificate, { juntarFolha } from '../../tres1/folha.js';
import { comTrava, umPorVez } from '../../tres1/trava.js';
import { exigirTermos } from '../../tres1/termos.js';
import { exigirAceiteRogo } from '../../tres1/rogo.js';
import { mesmoEmail, pessoaNoDocumento, registrar, sha256, trilhaDe } from '../../tres1/trilha.js';
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib';
import { Placeholder } from './Placeholder.js';
import { SignPdf } from '@signpdf/signpdf';
import { P12Signer } from '@signpdf/signer-p12';
import { buildDownloadFilename, parseUploadFile } from '../../../utils/fileUtils.js';
import sendMailWithAttachment from '../sendMailWithAttachment.js';
import sendSystemMail from '../sendSystemMail.js';
import {
  COMPLETION_ACTIVITIES,
  findPlaceholderIndex,
  findPendingPriorSigner,
  isCompletionRelevant,
  todosAssinaram,
} from '../../../utils/workflowUtils.js';

// Audit-trail activities that count toward document completion. The free
// build only counts 'Signed'; EE additionally counts 'Approved'.

// A placeholder participates in completion unless it is a prefill entry.
// EE additionally excludes viewers (who never act on the document).

// Strict-order gating: returns the signerObjId of the prior placeholder
// still pending, or null when the strict-order requirement is satisfied.

const serverUrl = cloudServerUrl; // process.env.SERVER_URL;
const APPID = serverAppId;
const masterKEY = process.env.MASTER_KEY;
const deploymentBrand = resolveDeploymentBrand();
const eSignName = deploymentBrand.digitalSignature.name;
const eSigncontact = deploymentBrand.digitalSignature.contact;
const docUrl = `${serverUrl}/classes/contracts_Document`;
const headers = {
  'Content-Type': 'application/json',
  'X-Parse-Application-Id': APPID,
  'X-Parse-Master-Key': masterKEY,
};

function generateDocumentHash(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function unlinkFile(path) {
  if (fs.existsSync(path)) {
    try {
      fs.unlinkSync(path);
    } catch (err) {
      console.log('Err in unlink file: ', path);
    }
  }
}

// `updateDoc` is used to create url in from pdfFile
async function uploadFile(pdfName, filepath) {
  try {
    const filedata = fs.readFileSync(filepath);
    let fileUrl;

    const fileRes = await parseUploadFile(pdfName, filedata, 'application/pdf');
    fileUrl = getSecureUrl(fileRes?.url)?.url;

    return { imageUrl: fileUrl };
  } catch (err) {
    console.log('Err ', err);
    // below line of code is used to remove exported signed pdf file from exports folder
    unlinkFile(filepath);
  }
}

// `updateDoc` is used to update signedUrl, AuditTrail, Iscompleted in document
async function updateDoc(
  docId,
  url,
  userId,
  ipAddress,
  data,
  className,
  sign,
  documentHash,
  activity
) {
  try {
    const UserPtr = { __type: 'Pointer', className: className, objectId: userId };
    const auditActivity = 'Signed';
    const obj = {
      UserPtr: UserPtr,
      SignedUrl: url,
      Activity: auditActivity,
      ipAddress: ipAddress,
      SignedOn: new Date(),
      Signature: sign,
    };
    let updateAuditTrail;
    if (data.AuditTrail && data.AuditTrail.length > 0) {
      const AuditTrail = JSON.parse(JSON.stringify(data.AuditTrail));
      const existingIndex = AuditTrail.findIndex(
        entry => entry.UserPtr.objectId === userId && entry.Activity !== 'Created'
      );
      existingIndex !== -1
        ? (AuditTrail[existingIndex] = { ...AuditTrail[existingIndex], ...obj })
        : AuditTrail.push(obj);

      updateAuditTrail = AuditTrail;
    } else {
      updateAuditTrail = [obj];
    }

    const isCompleted = todosAssinaram({ ...data, AuditTrail: updateAuditTrail });
    const body = { SignedUrl: url, AuditTrail: updateAuditTrail, IsCompleted: isCompleted };
    if (documentHash && isCompleted) {
      body.DocumentHash = documentHash;
    }
    const signedRes = await axios.put(`${docUrl}/${docId}`, body, { headers });
    return {
      isCompleted: isCompleted,
      message: 'success',
      AuditTrail: updateAuditTrail,
      DocumentHash: documentHash && isCompleted ? documentHash : undefined,
    };
  } catch (err) {
    console.log('update doc err ', err);
    return 'err';
  }
}

// `sendNotifyMail` is used to send notification mail of signer signed the document
async function sendNotifyMail(doc, signUser, mailProvider, publicUrl) {
  try {
    const brand = resolveBrandContext({});
    const auditTrailCount =
      doc?.AuditTrail?.filter(x => COMPLETION_ACTIVITIES.includes(x.Activity))?.length || 0;
    const completionRelevant =
      doc?.Placeholders?.length > 0 ? doc.Placeholders.filter(isCompletionRelevant) : [];
    const signersCount = completionRelevant?.length;
    const remainingSign = signersCount - auditTrailCount;
    if (remainingSign > 1 && doc?.NotifyOnSignatures) {
      const sender = doc.ExtUserPtr;
      const pdfName = doc.Name;
      const creatorName = doc.ExtUserPtr.Name;
      const creatorEmail = doc.ExtUserPtr.Email;
      const signerName = signUser.Name;
      const signerEmail = signUser.Email;
      const viewDocUrl = `${publicUrl}/recipientSignPdf/${doc.objectId}`;
      const subject = `${signerName} assinou: ${pdfName}`;
      const body = renderDocumentEmail({
        context: brand,
        heading: 'Nova assinatura no seu documento',
        contentHtml:
          `<div style='padding:20px;font-family:system-ui;font-size:14px'><p>Olá, ${escapeHtml(creatorName)}.</p><p>${escapeHtml(signerName)} (${escapeHtml(signerEmail)}) assinou <b>${escapeHtml(pdfName)}</b>.</p>` +
          `<p><a href='${escapeHtml(viewDocUrl)}' target=_blank>Ver o documento</a></p></div>`,
        senderEmail: creatorEmail,
      });

      const params = {
        extUserId: sender.objectId,
        from: brand.senderName,
        recipient: creatorEmail,
        subject: subject,
        pdfName: pdfName,
        html: body,
        mailProvider: mailProvider,
      };
      await sendSystemMail({ params });
    }
  } catch (err) {
    console.log('err in sendnotifymail', err);
  }
}

// `sendCompletedMail` is used to send copy of completed document mail
async function sendCompletedMail(obj) {
  const url = obj.doc?.SignedUrl;
  const doc = obj.doc;
  const sender = obj.doc.ExtUserPtr;
  const pdfName = doc.Name;
  const brand = resolveBrandContext({});
  let signersMail;
  if (doc?.Signers?.length > 0) {
    const isOwnerExistsinSigners = doc?.Signers?.find(x => x.Email === sender.Email);
    signersMail = isOwnerExistsinSigners
      ? doc?.Signers?.map(x => x?.Email)?.join(',')
      : [...doc?.Signers?.map(x => x?.Email), sender.Email]?.join(',');
  } else {
    signersMail = sender.Email;
  }
  const recipient = signersMail;
  let subject = `Documento assinado por todos: ${pdfName}`;
  let body = renderDocumentEmail({
    context: brand,
    heading: 'Documento assinado por todos',
    contentHtml: `<p style='padding:20px;font-family:system-ui;font-size:14px'>Todos assinaram <b>${escapeHtml(pdfName)}</b>. O documento está anexado, com a folha de provas no fim. A mesma folha vai em separado, com o código do arquivo final.</p>`,
    senderEmail: sender.Email,
  });

  if (obj?.isCustomMail) {
    const tenant = sender?.TenantId;
    if (tenant) {
      subject = tenant?.CompletionSubject ? tenant?.CompletionSubject : subject;
      body = tenant?.CompletionBody ? tenant?.CompletionBody : body;
    } else {
      const userId = sender?.CreatedBy?.objectId || sender?.UserId?.objectId;
      if (userId) {
        try {
          const tenantQuery = new Parse.Query('partners_Tenant');
          tenantQuery.equalTo('UserId', {
            __type: 'Pointer',
            className: '_User',
            objectId: userId,
          });
          const tenantRes = await tenantQuery.first({ useMasterKey: true });
          if (tenantRes) {
            const _tenantRes = JSON.parse(JSON.stringify(tenantRes));
            subject = _tenantRes?.CompletionSubject ? tenant?.CompletionSubject : subject;
            body = _tenantRes?.CompletionBody ? tenant?.CompletionBody : body;
          }
        } catch (err) {
          console.log('error in fetch tenant in signpdf', err.message);
        }
      }
    }
    const localExpireDate = doc.ExpiryDate?.iso
      ? new Date(doc.ExpiryDate.iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
      : '';

    const variables = {
      document_title: pdfName,
      note: doc?.Note,
      sender_name: doc?.SenderName || sender.Name,
      sender_mail: doc?.SenderMail || sender.Email,
      sender_phone: sender?.Phone || '',
      receiver_name: sender.Name,
      receiver_email: sender.Email,
      receiver_phone: sender?.Phone || '',
      expiry_date: localExpireDate,
      company_name: sender.Company,
    };
    const replaceVar = replaceMailVaribles(subject, body, variables);
    subject = replaceVar.subject;
    body = replaceVar.body;
  }
  const Bcc = doc?.Bcc?.length > 0 ? doc.Bcc.map(x => x.Email) : [];
  const Cc = doc?.Cc?.length > 0 ? doc.Cc.map(x => x.Email) : [];
  const updatedBcc = doc?.SenderMail ? [...Bcc, doc?.SenderMail] : Bcc;
  const formatId = doc?.ExtUserPtr?.DownloadFilenameFormat;
  const filename = pdfName?.length > 100 ? pdfName?.slice(0, 100) : pdfName;
  const docName = buildDownloadFilename(formatId, {
    docName: filename,
    email: doc?.ExtUserPtr?.Email,
    isSigned: true,
  });
  const params = {
    extUserId: sender.objectId,
    url: url,
    from: doc?.SenderName || brand.senderName,
    replyto: doc?.SenderMail || doc?.ExtUserPtr?.Email || '',
    recipient: recipient,
    subject: subject,
    pdfName: pdfName,
    html: body,
    mailProvider: obj.mailProvider,
    bcc: updatedBcc?.length > 0 ? updatedBcc : '',
    cc: Cc?.length > 0 ? Cc : '',
    certificatePath: `./exports/signed_certificate_${doc.objectId}.pdf`,
    filename: docName,
  };
  try {
    const res = await sendMailWithAttachment(params);
    // console.log("res ", res)
    await registrar(doc.objectId, res?.status === 'success' ? 'copia' : 'copiaFalhou', {
      email: recipient.replaceAll(',', ', '),
    });
    if (res?.status !== 'success') {
      unlinkFile(`./exports/signed_certificate_${doc.objectId}.pdf`);
    }
  } catch (err) {
    unlinkFile(`./exports/signed_certificate_${doc.objectId}.pdf`);
  }
}

// `sendMailsaveCertifcate` is used send completion mail and update complete status of document
async function sendMailsaveCertifcate(doc, pfx, isCustomMail, mailProvider, filename) {
  const certificate = await GenerateCertificate(doc);
  const certificatePdf = await PDFDocument.load(certificate);
  const p12 = new P12Signer(pfx.buffer, { passphrase: pfx.passphrase || null });
  //  `pdflibAddPlaceholder` is used to add code of only digitial sign in certificate
  pdflibAddPlaceholder({
    pdfDoc: certificatePdf,
    reason: `Folha de provas lacrada por ${eSignName}.`,
    location: 'n/a',
    name: eSignName,
    contactInfo: eSigncontact,
    signatureLength: 16000,
  });
  const pdfWithPlaceholderBytes = await certificatePdf.save();
  const CertificateBuffer = Buffer.from(pdfWithPlaceholderBytes);
  //`new signPDF` create new instance of CertificateBuffer and p12Buffer
  const certificateOBJ = new SignPdf();
  // `signedCertificate` is used to sign certificate digitally
  const signedCertificate = await certificateOBJ.sign(CertificateBuffer, p12);
  const certificatePath = `./exports/signed_certificate_${doc.objectId}.pdf`;

  //below is used to save signed certificate in exports folder
  fs.writeFileSync(certificatePath, signedCertificate);
  const file = await uploadFile('certificate.pdf', certificatePath);
  const body = { CertificateUrl: file.imageUrl };
  await axios.put(`${docUrl}/${doc.objectId}`, body, { headers });
  // O documento final vai a todos, também quando o convite foi por WhatsApp ou link.
  sendCompletedMail({ isCustomMail, doc, mailProvider, filename }).catch(e =>
    console.error('cópia final:', doc.objectId, e.message)
  );
  saveFileUsage(CertificateBuffer.length, file.imageUrl, doc?.CreatedBy?.objectId);
  return file.imageUrl;
}

/**
 * Process a PDF for signing:
 * - updates audit trail, generates certificate.
 * - Optionally inserts a signature placeholder (Placeholder()).
 * - Otherwise (no merge + no placeholder), it flattens forms for finalization.
 *
 * @param {Object} _resDoc - Document details (expects AuditTrail, etc.)
 * @param {Buffer|Uint8Array} pdfBytes - Original PDF bytes
 * @param {string} [options.reason] - Reason text used in placeholder
 * @param {string} [options.UserPtr] -  user pointer (for audit trail)
 * @param {string} [options.ipAddress] - IP (for audit trail)
 * @param {string} [options.Signature] - Signature (for audit trail)
 * @returns {Promise<Buffer>} merged PDF Buffer
 */
async function processPdf(_resDoc, PdfBuffer, reason) {
  // No CC merge; operate directly on the original PDF
  const pdfDoc = await PDFDocument.load(PdfBuffer);
  const form = pdfDoc.getForm();
  // Updates the field appearances to ensure visual changes are reflected.
  form.updateFieldAppearances();
  // Flattens the form, converting all form fields into non-editable, static content
  form.flatten();
  await juntarFolha(pdfDoc, _resDoc);
  Placeholder({
    pdfDoc: pdfDoc,
    reason: `Assinado por ${reason}. Lacrado por ${eSignName}.`,
    location: 'n/a',
    name: eSignName,
    contactInfo: eSigncontact,
    signatureLength: 16000,
  });
  const pdfWithPlaceholderBytes = await pdfDoc.save();
  return Buffer.from(pdfWithPlaceholderBytes);
}
/**
 *
 * @param docId Id of Document in which user is signing
 * @param campos o que a pessoa preencheu: [{ pagina, campo, valor }]. O PDF vem sempre do servidor.
 * @returns if success {status, data} else {status, message}
 */
async function assinar(req, renovar) {
  const docId = req.params.docId;
  let quem;
  const randomNumber = randomUUID();
  try {
    const userIP = req.headers['x-real-ip']; // client IPaddress
    const reqUserId = req.params.userId;
    const mailProvider = req.params.mailProvider || '';
    const auditActivity = 'Signed';
    let publicUrl = req.headers.public_url;
    // below bode is used to get info of docId
    const docQuery = new Parse.Query('contracts_Document');
    docQuery.include('ExtUserPtr,Signers,ExtUserPtr.TenantId,Bcc,Cc,CreatedBy');
    docQuery.equalTo('objectId', docId);
    docQuery.notEqualTo('IsDeclined', true);
    docQuery.notEqualTo('IsArchive', true);
    docQuery.notEqualTo('Type', 'Folder');
    const resDoc = await docQuery.first({ useMasterKey: true });
    if (!resDoc) {
      throw new Parse.Error(Parse.Error.OBJECT_NOT_FOUND, 'Document not found.');
    }
    const IsEnableOTP = resDoc?.get('IsEnableOTP') || false;
    // if `IsEnableOTP` is false then we don't have to check authentication
    if (IsEnableOTP) {
      if (!req?.user) {
        throw new Parse.Error(Parse.Error.INVALID_SESSION_TOKEN, 'User is not authenticated.');
      }
    }
    const _resDoc = resDoc?.toJSON();
    const escritorio = _resDoc.ExtUserPtr?.TenantId;
    const isCustomMail = Boolean(escritorio?.CompletionBody && escritorio?.CompletionSubject);
    let signUser;
    let className;
    // `reqUserId` is send throught pdfrequest signing flow
    if (reqUserId) {
      // to get contracts_Contactbook details for currentuser from reqUserId
      const _contractUser = _resDoc.Signers?.find(x => x.objectId === reqUserId);
      if (_contractUser) {
        signUser = _contractUser;
        className = 'contracts_Contactbook';
      }
    } else {
      className = 'contracts_Users';
      signUser = _resDoc.ExtUserPtr;
    }
    const autor = signUser?.UserId?.objectId;
    // Sem `userId` é o "Assine você mesmo": só vale quando ninguém mais assina o documento.
    const alheio =
      !reqUserId && (_resDoc.CreatedBy?.objectId !== autor || _resDoc.Signers?.length > 0);
    if (!autor || alheio || autor !== req.user?.id || !mesmoEmail(req.user, signUser.Email)) {
      throw new Parse.Error(
        Parse.Error.OPERATION_FORBIDDEN,
        'Este documento só pode ser assinado pela própria pessoa.'
      );
    }
    // Strict-order gating: when both `SendinOrder` and `SendInOrderStrict`
    // are enabled the document creator wants the signing flow locked to a
    // strict sequence — a signer/approver may only act once every previous
    // signer/approver placeholder has a Signed/Approved audit entry. We
    // skip this check entirely for the document owner (className=Users)
    // because owners never sign through this path.
    if (reqUserId && _resDoc?.SendinOrder === true && _resDoc?.SendInOrderStrict === true) {
      const placeholders = Array.isArray(_resDoc?.Placeholders)
        ? _resDoc.Placeholders.filter(p => p?.Role !== 'prefill')
        : [];
      const myIdx = findPlaceholderIndex(placeholders, reqUserId);
      if (myIdx > 0) {
        const pendingId = findPendingPriorSigner(placeholders, myIdx, _resDoc?.AuditTrail);
        if (pendingId) {
          throw new Parse.Error(
            Parse.Error.OPERATION_FORBIDDEN,
            'Strict signing order is enabled — please wait for the previous signers to complete their action before signing.'
          );
        }
      }
    }
    const jaAssinou = _resDoc.AuditTrail?.some(
      x => x.UserPtr?.objectId === signUser.objectId && x.Activity === 'Signed'
    );
    if (_resDoc.IsCompleted || jaAssinou) {
      throw new Parse.Error(Parse.Error.OPERATION_FORBIDDEN, 'Este documento já foi assinado.');
    }
    if (_resDoc.ExpiryDate && new Date(_resDoc.ExpiryDate.iso) < new Date()) {
      throw new Parse.Error(Parse.Error.OPERATION_FORBIDDEN, 'O prazo para assinar terminou.');
    }
    await exigirTermos(docId, req.user.id);
    await exigirAceiteRogo(docId);
    const username = signUser.Name;
    const userEmail = signUser.Email;
    const minha = reqUserId
      ? _resDoc.Placeholders?.[findPlaceholderIndex(_resDoc.Placeholders, reqUserId)]
      : { placeHolder: _resDoc.Placeholders };
    if (!minha || minha.Role === 'prefill') throw erro('Este documento não tem lugar para você assinar.');
    // Com outras pessoas, só vale o arquivo congelado no envio; o rascunho ainda pode mudar.
    if (reqUserId && !_resDoc.SignedUrl) throw erro('Este documento ainda não foi enviado.');
    const guardado = _resDoc.SignedUrl || _resDoc.URL;
    // Pelo gov.br: o PDF devolvido tem de ser o guardado aqui, com a assinatura do governo no fim.
    let govbr;
    if (req.govbr) {
      if (!guardado) throw erro('Este documento ainda não foi enviado.');
      const baixado = await lerArquivo(guardado);
      const pessoa = conferirGovbr(baixado, req.govbr.arquivo);
      await conferirPaginas(baixado, req.govbr.arquivo);
      if (!mesmaPessoa(pessoa.nome, signUser.Name)) {
        throw erro(
          `Este PDF foi assinado no gov.br por ${pessoa.nome}, mas este lugar é de ${signUser.Name}. Cada pessoa assina com a própria conta gov.br.`
        );
      }
      const data = pessoa.quando
        .toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
        .replace(',', '');
      govbr = { pessoa, selo: new SeloGovbr(pessoa, data), hash: sha256(req.govbr.arquivo) };
    }
    let prontos, sign;
    try {
      ({ prontos, assinatura: sign } = await conferirCampos(
        minha.placeHolder,
        govbr ? camposGovbr(minha.placeHolder, signUser, govbr.selo) : req.params.campos
      ));
    } catch (e) {
      if (!govbr) throw e;
      throw erro('Este documento pede outros campos além da assinatura. Para ele, use "Desenhar com o dedo".');
    }
    if (guardado) {
      const primeira = !_resDoc.AuditTrail?.some(x => x.Activity === 'Signed');
      let PdfBuffer, original;
      try {
        const comCodigo = primeira && !_resDoc.ExtUserPtr?.HeaderDocId;
        original = await lerArquivo(guardado);
        const anexo = govbr && {
          nome: `assinado-no-${govbr.pessoa.tipo === 'gov.br' ? 'govbr' : 'icp-brasil'}-${signUser.objectId}.pdf`,
          bytes: req.govbr.arquivo,
          descricao: descreverGovbr(govbr.pessoa, govbr.hash),
        };
        PdfBuffer = await carimbar(original, prontos, comCodigo && docId, anexo);
      } catch (e) {
        console.error('carimbo falhou:', docId, e.message);
        throw erro('Não conseguimos gravar a assinatura neste PDF. Avise quem enviou o documento.');
      }
      quem = { request: req, userId: req.user.id, nome: username, email: userEmail };
      if (govbr) quem.detalhe = descreverGovbr(govbr.pessoa, govbr.hash);
      if (!reqUserId) {
        const detalhe = `SHA-256 do original: ${sha256(original)}`;
        const ultimo = (await trilhaDe(docId)).findLast(l => l.evento === 'enviado');
        if (ultimo?.detalhe !== detalhe) await registrar(docId, 'enviado', { ...quem, detalhe });
      }
      await registrar(docId, 'assinou', quem);
      //  `P12Buffer` used to create buffer from p12 certificate
      let pfxFile = process.env.PFX_BASE64;
      let passphrase = process.env.PASS_PHRASE;
      if (_resDoc?.ExtUserPtr?.TenantId?.PfxFile?.base64) {
        pfxFile = _resDoc?.ExtUserPtr?.TenantId?.PfxFile?.base64;
        passphrase = _resDoc?.ExtUserPtr?.TenantId?.PfxFile?.password;
      }
      const P12Buffer = Buffer.from(pfxFile, 'base64');
      const pfx = { buffer: P12Buffer, passphrase: passphrase };
      const UserPtr = { __type: 'Pointer', className: className, objectId: signUser.objectId };
      const obj = { UserPtr: UserPtr, SignedUrl: '', Activity: auditActivity, ipAddress: userIP };
      let updateAuditTrail;
      if (_resDoc.AuditTrail && _resDoc.AuditTrail.length > 0) {
        updateAuditTrail = [..._resDoc.AuditTrail, obj];
      } else {
        updateAuditTrail = [obj];
      }

      const isCompleted = todosAssinaram({ ..._resDoc, AuditTrail: updateAuditTrail });
      // below regex is used to replace all word with "_" except A to Z, a to z, numbers
      const docName = _resDoc?.Name?.replace(/[^a-zA-Z0-9._-]/g, '_')?.toLowerCase();
      const filename = docName?.length > 100 ? docName?.slice(0, 100) : docName;
      const name = `${filename}_${randomNumber}.pdf`;
      let filePath = `./exports/${name}`;
      let signedFilePath = `./exports/signed_${name}`;
      let pdfSize = PdfBuffer.length;
      let documentHash;
      if (isCompleted) {
        const signersName = _resDoc.Signers?.map(x => x.Name + ' <' + x.Email + '>');
        const reason =
          signersName && signersName.length > 0
            ? signersName?.join(', ')
            : username + ' <' + userEmail + '>';
        const p12Cert = new P12Signer(P12Buffer, { passphrase: passphrase || null });
        signedFilePath = `./exports/signed_${name}`;
        const comEsta = {
          ..._resDoc,
          AuditTrail: [...(_resDoc.AuditTrail || []), { ...obj, Signature: sign }],
        };
        PdfBuffer = await processPdf(comEsta, PdfBuffer, reason, UserPtr, userIP, sign);
        //`new signPDF` create new instance of pdfBuffer and p12Buffer
        const OBJ = new SignPdf();
        // `signedDocs` is used to signpdf digitally
        const signedDocs = await OBJ.sign(PdfBuffer, p12Cert);

        //`saveUrl` is used to save signed pdf in exports folder
        fs.writeFileSync(signedFilePath, signedDocs);
        pdfSize = signedDocs.length;
        documentHash = generateDocumentHash(signedDocs);
        console.log(`✅ PDF digitally signed created: ${signedFilePath} \n`);
      } else {
        //`saveUrl` is used to save signed pdf in exports folder
        fs.writeFileSync(signedFilePath, PdfBuffer);
        pdfSize = PdfBuffer.length;
        console.log(`New Signed PDF created called: ${signedFilePath}`);
      }

      await renovar();
      // `uploadFile` is used to upload pdf to aws s3 and get it's url
      const data = await uploadFile(`signed_${name}`, signedFilePath);

      if (data && data.imageUrl) {
        // `axios` is used to update signed pdf url in contracts_Document classes for given DocId
        const updatedDoc = await updateDoc(
          req.params.docId, //docId
          data.imageUrl, // SignedUrl
          signUser.objectId, // userID
          userIP, // client ipAddress,
          _resDoc, // auditTrail, signers, etc data
          className, // className based on flow
          sign, // sign base64
          isCompleted ? documentHash : undefined,
          auditActivity
        );
        sendNotifyMail(_resDoc, signUser, mailProvider, publicUrl);
        saveFileUsage(pdfSize, data.imageUrl, _resDoc?.CreatedBy?.objectId);
        if (updatedDoc && updatedDoc.isCompleted) {
          const hashForDoc = documentHash || updatedDoc?.DocumentHash;
          const doc = { ..._resDoc, AuditTrail: updatedDoc.AuditTrail, SignedUrl: data.imageUrl };
          if (hashForDoc) {
            doc.DocumentHash = hashForDoc;
          }
          await registrar(docId, 'concluido', {
            detalhe: hashForDoc && `SHA-256 do arquivo assinado: ${hashForDoc}`,
          });
          sendMailsaveCertifcate(doc, pfx, isCustomMail, mailProvider, `signed_${name}`).catch(e =>
            console.error('folha de provas:', docId, e.message)
          );
        }
        // below code is used to remove exported signed pdf file from exports folder
        unlinkFile(signedFilePath);
        // console.log(`New Signed PDF created called: ${filePath}`);
        if (updatedDoc.message === 'success') {
          return { status: 'success', data: data.imageUrl };
        } else {
          const error = new Error('Please provide required parameters!');
          error.code = 400; // Set the error code (e.g., 400 for bad request)
          throw error;
        }
      }
      throw erro('Não conseguimos guardar o documento assinado. Tente de novo em instantes.');
    } else {
      const error = new Error('Pdf file not present!');
      error.code = 400; // Set the error code (e.g., 400 for bad request)
      throw error;
    }
  } catch (err) {
    console.log('Err in signpdf', err);
    if (quem) await registrar(docId, 'falhou', quem).catch(() => {});
    throw err;
  }
}

// Campos preenchidos sozinhos quando a assinatura veio do gov.br.
function camposGovbr(paginas, pessoa, selo) {
  const automatico = { name: pessoa.Name, email: pessoa.Email, date: 'today' };
  return (paginas || []).flatMap(p =>
    (p.pos || []).map(campo => {
      const tipo = campo.type || 'signature';
      const obrigatorio = (campo.options?.status || 'required') === 'required';
      let valor = null;
      if (['signature', 'initials', 'stamp'].includes(tipo) || (['image', 'draw'].includes(tipo) && obrigatorio)) {
        valor = selo;
      } else if (automatico[tipo] !== undefined) valor = automatico[tipo];
      return { pagina: p.pageNumber, campo: campo.key, valor };
    })
  );
}

// "Assinar com gov.br": a pessoa devolve o PDF assinado no site do governo.
export async function signPdfGovbr(req) {
  const { docId, arquivo } = req.params;
  const base64 = typeof arquivo === 'string' ? arquivo.replace(/^data:application\/pdf;base64,/, '') : '';
  if (!base64 || base64.length > 14e6 || !/^[A-Za-z0-9+/=]+$/.test(base64)) {
    throw erro('Envie o PDF assinado no gov.br (até 10 MB).');
  }
  await pessoaNoDocumento(req, docId);
  const pedido = { ...req, params: { ...req.params, arquivo: undefined, campos: [] } };
  pedido.govbr = { arquivo: Buffer.from(base64, 'base64') };
  return comTrava(docId, renovar =>
    umPorVez(async () => {
      await renovar();
      return assinar(pedido, renovar);
    })
  );
}

// Quem não é do documento nem entra na fila.
export default async function signPdf(req) {
  const { docId } = req.params;
  await pessoaNoDocumento(req, docId);
  return comTrava(docId, renovar =>
    umPorVez(async () => {
      await renovar();
      return assinar(req, renovar);
    })
  );
}
