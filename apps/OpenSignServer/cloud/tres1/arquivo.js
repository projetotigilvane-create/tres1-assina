import axios from 'axios';
import { cloudServerUrl } from '../../Utils.js';
import getPresignedUrl, { presignedlocalUrl } from '../parsefunction/getSignedUrl.js';
// Quem pode abrir cada arquivo: quem enviou, ou quem tem acesso ao documento onde ele está.
import { erro, tabela } from './base.js';

const semToken = url => String(url ?? '').split('?')[0];

export async function anotarArquivo({ file, user }) {
  if (!user) return; // gravado pelo servidor: vale o documento em que ele está
  await tabela('arquivos').updateOne(
    { _id: semToken(file.url()) },
    { $setOnInsert: { userId: user.id, em: new Date() } },
    { upsert: true }
  );
}

// Só estes campos viram link assinado; texto livre (nome, observação) nunca libera arquivo.
const CAMPOS = [
  'URL', 'SignedUrl', 'CertificateUrl', // documento e modelo
  'ImageURL', 'Initials', 'Stamp', // assinatura guardada
  'ProfilePic', 'Logo', 'Favicon',
];
// Imagem embutida de verdade, do começo ao fim; qualquer outra coisa é tratada como endereço.
const EMBUTIDA = /^data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=\s]*$/;
function arquivosDe(registro) {
  const imagens = [registro?.get('Placeholders')]
    .flat()
    .filter(p => p?.Role === 'prefill')
    .flatMap(p => p.placeHolder || [])
    .flatMap(p => p.pos || [])
    .filter(w => ['image', 'draw'].includes(w?.type))
    .map(w => w.options?.response);
  const documentos = CAMPOS.slice(0, 3).map(c => registro?.get(c));
  const figuras = [...CAMPOS.slice(3).map(c => registro?.get(c)), ...imagens];
  return [...documentos, ...figuras.filter(v => !EMBUTIDA.test(String(v)))]
    .filter(Boolean)
    .map(semToken);
}

const enviou = async (user, base) =>
  Boolean(user && (await tabela('arquivos').findOne({ _id: base, userId: user.id })));

// Ao gravar um endereço de arquivo: tem de ser da própria pessoa, já estar no registro
// ou estar em um documento ou modelo que ela pode ler.
export async function conferirArquivos({ object, original, user, master }) {
  if (master) return;
  const antes = arquivosDe(original);
  for (const base of new Set(arquivosDe(object))) {
    if (antes.includes(base) || (await enviou(user, base))) continue;
    if (!user || !(await emRegistroLegivel(user, base))) throw erro('Sem permissão neste arquivo.');
  }
}

async function emRegistroLegivel(user, base) {
  for (const classe of ['contracts_Document', 'contracts_Template']) {
    const q = Parse.Query.or(
      ...['URL', 'SignedUrl'].map(c => new Parse.Query(classe).startsWith(c, base))
    );
    q.limit(1000);
    const achados = await q.find({ useMasterKey: true });
    const le = r => r.getACL()?.getReadAccess(user.id) || r.get('CreatedBy')?.id === user.id;
    if (achados.some(r => le(r) && arquivosDe(r).includes(base))) return true;
  }
  return false;
}

export async function exigirArquivo(request, url, registro) {
  const base = semToken(url);
  if (base && arquivosDe(registro).includes(base)) return;
  if (!(await enviou(request.user, base))) throw erro('Sem permissão neste arquivo.');
}

// Lê um PDF guardado pelo próprio sistema. Endereços de fora são recusados.

// O arquivo é nosso: lê por dentro, sem sair para a internet e voltar.
export const interno = url => url.replace(new URL(process.env.SERVER_URL).href, cloudServerUrl);

export async function lerArquivo(url) {
  const { href } = new URL(url); // resolve os ".." antes de conferir
  const local = String(url).includes('/files/');
  if (local && !href.startsWith(`${new URL(process.env.SERVER_URL).href}/files/`)) {
    throw new Error('arquivo fora do sistema');
  }
  // Fora do /files/, só o nome do arquivo é usado, sempre no nosso próprio armazenamento.
  const { data } = await axios.get(local ? interno(presignedlocalUrl(href)) : await getPresignedUrl(href), {
    responseType: 'arraybuffer',
    timeout: 60000,
    maxRedirects: 0,
  });
  return Buffer.from(data);
}
