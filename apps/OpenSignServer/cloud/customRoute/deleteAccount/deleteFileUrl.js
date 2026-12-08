import { S3Client, DeleteObjectCommand } from '@aws-sdk/client-s3';
import fs from 'node:fs/promises';
import pLimit from 'p-limit';
import { serverAppId, useLocal } from '../../../Utils.js';
import { tabela } from '../../tres1/base.js';

// === Configuration ===
const CONCURRENCY_LIMIT = 5;

// === S3 Client Setup ===
function createS3Client({ region, accessKeyId, secretAccessKey, endpoint = null }) {
  const config = {
    region,
    credentials: {
      accessKeyId,
      secretAccessKey,
    },
  };

  // Only set custom endpoint if not using AWS
  if (endpoint && !endpoint.includes('amazonaws.com')) {
    config.endpoint = `https://${endpoint}`;
  }

  return new S3Client(config);
}

const s3 = createS3Client({
  region: process.env.DO_REGION,
  endpoint: process.env.DO_ENDPOINT,
  accessKeyId: process.env.DO_ACCESS_KEY_ID,
  secretAccessKey: process.env.DO_SECRET_ACCESS_KEY,
});

// === Helpers ===
// Só o nome simples que o próprio Parse cria, dentro do nosso endereço: nunca um caminho.
const PASTA =
  useLocal === 'true'
    ? `${new URL(process.env.SERVER_URL).href}/files/${serverAppId}/`
    : `${process.env.DO_BASEURL?.replace(/[/]+$/, '')}/`;
const NOME = /^[A-Za-z0-9_][A-Za-z0-9@. ~_-]*$/;
function nomeDoArquivo(fileUrl) {
  try {
    const { origin, pathname } = new URL(fileUrl);
    if (!(origin + pathname).startsWith(PASTA)) return '';
    const nome = decodeURIComponent((origin + pathname).slice(PASTA.length));
    return NOME.test(nome) ? nome : '';
  } catch {
    return '';
  }
}

// O endereço gravado no documento não prova que o arquivo é da pessoa que está sendo apagada.
async function arquivoDeOutro(base, userId) {
  const envio = await tabela('arquivos').findOne({ _id: base });
  if (envio && envio.userId !== userId) return true;
  const dono = { __type: 'Pointer', className: '_User', objectId: userId };
  for (const classe of ['contracts_Document', 'contracts_Template']) {
    const q = Parse.Query.or(
      ...['URL', 'SignedUrl', 'CertificateUrl'].map(c => new Parse.Query(classe).startsWith(c, base))
    );
    q.notEqualTo('CreatedBy', dono);
    if (await q.first({ useMasterKey: true })) return true;
  }
  return false;
}

// Vale para os três lugares onde o arquivo pode estar: banco, disco ou S3.
async function deleteFileByUrl(fileUrl, userId) {
  const nome = nomeDoArquivo(fileUrl);
  if (!nome) return;
  try {
    const base = PASTA + encodeURIComponent(nome);
    if (await arquivoDeOutro(base, userId)) return;
    if (useLocal !== 'true') {
      await s3.send(new DeleteObjectCommand({ Bucket: process.env.DO_SPACE, Key: nome }));
    } else if (process.env.ARQUIVOS_NO_BANCO === 'true') {
      await Parse.File.fromJSON({ __type: 'File', name: nome, url: base }).destroy({ useMasterKey: true });
    } else {
      await fs.unlink(`./files/files/${nome}`);
    }
    await tabela('arquivos').deleteOne({ _id: base });
  } catch (err) {
    if (err.code === 'ENOENT') {
      console.warn('⚠️ File not found');
    } else {
      console.error('❌ Delete failed:', err.message);
    }
  }
}

// === Main Batch Deletion Function ===
export async function deleteInBatches(className, userPointer) {
  let hasMore = true;
  const limit = 1000;
  const limiter = pLimit(CONCURRENCY_LIMIT);

  while (hasMore) {
    const query = new Parse.Query(className);
    query.equalTo('CreatedBy', userPointer);
    query.limit(limit);
    query.ascending('objectId');

    const results = await query.find({ useMasterKey: true });

    // Step 1: Concurrent file deletions with controlled concurrency
    const fileDeletePromises = [];

    for (const obj of results) {
      const urls = ['URL', 'SignedUrl', 'CertificateUrl']
        .map(field => obj.get(field))
        .filter(Boolean);

      for (const fileUrl of urls) {
        fileDeletePromises.push(limiter(() => deleteFileByUrl(fileUrl, userPointer.objectId)));
      }
    }

    await Promise.all(fileDeletePromises);

    // Step 2: Delete Parse objects
    if (results.length > 0) {
      await Parse.Object.destroyAll(results, { useMasterKey: true });
      console.log(`🧹 Deleted ${results.length} Parse objects from ${className}`);
    }

    hasMore = results.length === limit;
  }

  console.log(`✅ Finished deletion from ${className} for user: ${userPointer.objectId}`);
}

export async function deleteDataFiles(className, userPointer) {
  // Tudo o que a pessoa enviou, anotado pelo servidor no momento do envio.
  const enviados = await tabela('arquivos').find({ userId: userPointer.objectId }).toArray();
  for (const { _id } of enviados) await deleteFileByUrl(_id, userPointer.objectId);

  let hasMore = true;
  const limit = 1000;
  const limiter = pLimit(CONCURRENCY_LIMIT);

  while (hasMore) {
    const query = new Parse.Query(className);
    query.equalTo('UserId', userPointer);
    query.limit(limit);
    query.ascending('objectId');

    const results = await query.find({ useMasterKey: true });

    // Step 1: Concurrent file deletions with controlled concurrency
    const fileDeletePromises = [];

    for (const obj of results) {
      const urls = ['FileUrl'].map(field => obj.get(field)).filter(Boolean);
      for (const fileUrl of urls) {
        fileDeletePromises.push(limiter(() => deleteFileByUrl(fileUrl, userPointer.objectId)));
      }
    }

    await Promise.all(fileDeletePromises);

    // Step 2: Delete Parse objects
    if (results.length > 0) {
      await Parse.Object.destroyAll(results, { useMasterKey: true });
      console.log(`🧹 Deleted ${results.length} Parse objects from ${className}`);
    }

    hasMore = results.length === limit;
  }

  console.log(`✅ Finished deletion from ${className} for user: ${userPointer.objectId}`);
}

export async function deleteContactsInBatch(className, userPointer) {
  let hasMore = true;
  const limit = 1000;

  while (hasMore) {
    const query = new Parse.Query(className);
    query.equalTo('CreatedBy', userPointer);
    query.limit(limit);
    query.ascending('objectId');
    const results = await query.find({ useMasterKey: true });
    if (results?.length > 0) {
      await Parse.Object.destroyAll(results, { useMasterKey: true });
      console.log(`🧹 Deleted ${results.length} Parse objects from ${className}`);
    }

    hasMore = results.length === limit;
  }

  console.log(`✅ Finished deletion from ${className} for user: ${userPointer.objectId}`);
}
