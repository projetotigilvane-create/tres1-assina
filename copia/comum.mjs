// Partes usadas por copiar.mjs e restaurar.mjs.
// Arquivo: MARCA(8) + sal(16) + iv(12) + conferência da chave(16) + [linhas -> gzip -> AES-256-GCM] + selo(16).
// Linhas: M = informação, D = registro em EJSON canônico, B = registro em BSON/base64 (quando o EJSON não é fiel).
import { createDecipheriv, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';

export const MARCA = Buffer.from('TRES1CP1');
export const TAM_CABECALHO = 52;
export const TAM_SELO = 16;

// Erro cujo texto é nosso e pode ser mostrado.
export class Aviso extends Error {}

export function lerConfig() {
  // COPIA_CONFIG existe só para os ensaios.
  const arquivo = process.env.COPIA_CONFIG || fileURLToPath(new URL('../.env.nuvem', import.meta.url));
  let texto;
  try {
    texto = readFileSync(arquivo, 'utf8');
  } catch {
    throw new Aviso('Não achei o arquivo .env.nuvem. Abra primeiro o PREPARAR-NUVEM.cmd.');
  }
  let config;
  try {
    config = JSON.parse(Buffer.from(/^CONFIG=(.+)$/m.exec(texto)[1].trim(), 'base64').toString('utf8'));
  } catch {
    throw new Aviso('A linha CONFIG do arquivo .env.nuvem não está legível.');
  }
  if (!config.MASTER_KEY || !config.MONGODB_URI) throw new Aviso('A CONFIG está incompleta no arquivo .env.nuvem.');
  return config;
}

function derivar(masterKey, sal) {
  const b = scryptSync(masterKey, sal, 48, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return { chave: b.subarray(0, 32), conferencia: b.subarray(32) };
}

export function novoCabecalho(masterKey) {
  const sal = randomBytes(16);
  const iv = randomBytes(12);
  const { chave, conferencia } = derivar(masterKey, sal);
  return { cabecalho: Buffer.concat([MARCA, sal, iv, conferencia]), chave, iv };
}

// Separa por \n em bytes (o readline do Node também quebraria em U+2028, que pode existir dentro dos dados).
async function* linhas(fonte) {
  let partes = [];
  for await (const pedaco of fonte) {
    let inicio = 0;
    for (let fim; (fim = pedaco.indexOf(10, inicio)) !== -1; inicio = fim + 1) {
      partes.push(pedaco.subarray(inicio, fim));
      yield Buffer.concat(partes).toString('utf8');
      partes = [];
    }
    if (inicio < pedaco.length) partes.push(pedaco.subarray(inicio));
  }
  if (partes.length) throw new Aviso('O arquivo termina no meio de um registro.');
}

// Lê o arquivo do começo ao fim, chama aoLer(tipo, texto) em cada linha e confere as contagens.
// O selo só é conferido no final: quem for gravar em algum lugar precisa ler uma vez inteira antes.
export async function lerCopia(arquivo, masterKey, aoLer = () => {}) {
  const f = await open(arquivo).catch(() => {
    throw new Aviso('Não consegui abrir o arquivo da cópia.');
  });
  let cabecalho, selo, tamanho;
  try {
    tamanho = (await f.stat()).size;
    if (tamanho <= TAM_CABECALHO + TAM_SELO) throw new Aviso('O arquivo está cortado.');
    cabecalho = (await f.read(Buffer.alloc(TAM_CABECALHO), 0, TAM_CABECALHO, 0)).buffer;
    selo = (await f.read(Buffer.alloc(TAM_SELO), 0, TAM_SELO, tamanho - TAM_SELO)).buffer;
  } finally {
    await f.close();
  }
  if (!cabecalho.subarray(0, 8).equals(MARCA)) throw new Aviso('Este arquivo não é uma cópia do Tres1 Assina.');
  const { chave, conferencia } = derivar(masterKey, cabecalho.subarray(8, 24));
  if (!timingSafeEqual(conferencia, cabecalho.subarray(36, 52))) {
    throw new Aviso('A chave não confere: esta cópia foi feita com outra CONFIG, ou o começo do arquivo está estragado.');
  }
  const decifra = createDecipheriv('aes-256-gcm', chave, cabecalho.subarray(24, 36), { authTagLength: TAM_SELO });
  decifra.setAAD(cabecalho);
  decifra.setAuthTag(selo);

  const contagens = {};
  let atual = null;
  let fim = null;
  let erroAoLer;
  try {
    await pipeline(
      createReadStream(arquivo, { start: TAM_CABECALHO, end: tamanho - TAM_SELO - 1 }),
      decifra,
      createGunzip(),
      async fonte => {
        for await (const linha of linhas(fonte)) {
          const tipo = linha[0];
          const texto = linha.slice(1);
          if (tipo === 'M') {
            const m = JSON.parse(texto);
            if (m.tipo === 'colecao') contagens[(atual = m.nome)] = 0;
            if (m.tipo === 'fim') fim = m.contagens;
          } else contagens[atual]++;
          try {
            await aoLer(tipo, texto);
          } catch (e) {
            erroAoLer = e;
            throw e;
          }
        }
      }
    );
  } catch (e) {
    if (erroAoLer) throw erroAoLer;
    if (e instanceof Aviso || ['EIO', 'ENOENT', 'EACCES', 'EBUSY'].includes(e?.code)) throw e;
    throw new Aviso('O arquivo está corrompido ou cortado. Use outra cópia.');
  }
  if (!fim || !iguais(fim, contagens)) throw new Aviso('A contagem dentro do arquivo não confere. Use outra cópia.');
  return contagens;
}

export function iguais(a, b) {
  const nomes = Object.keys(a);
  return nomes.length === Object.keys(b).length && nomes.every(n => a[n] === b[n]);
}

export const somar = contagens => Object.values(contagens).reduce((s, n) => s + n, 0);

export const ehRede = e =>
  /^Mongo(ServerSelection|Network|NetworkTimeout|TopologyClosed)/.test(e?.name) ||
  ['ENOTFOUND', 'ETIMEOUT', 'ETIMEDOUT', 'ESERVFAIL', 'ECONNREFUSED', 'ECONNRESET', 'EAI_AGAIN', 'ENODATA'].includes(
    e?.code
  );

// Nunca mostra o texto original do erro: o do MongoDB pode trazer endereço, senha ou dados de pessoas.
export function explicar(e) {
  if (e instanceof Aviso) return e.message;
  if (e?.code === 18 || e?.code === 8000) return 'O banco recusou o usuário ou a senha. Abra o PREPARAR-NUVEM.cmd.';
  if (ehRede(e)) return 'Não consegui falar com o banco na internet. Confira a internet e tente de novo.';
  if (e?.code === 'ENOSPC') return 'O disco está cheio.';
  if (['EACCES', 'EPERM', 'EBUSY'].includes(e?.code)) return 'O Windows não deixou ler ou gravar na pasta das cópias.';
  const limpo = v => String(v ?? '').replace(/[^\w]/g, '').slice(0, 40);
  return `Erro inesperado (${limpo(e?.name)} ${limpo(e?.code)}). Mostre esta mensagem ao Claude.`;
}

// Garante que nem uma falha inesperada imprima o texto original.
for (const sinal of ['uncaughtException', 'unhandledRejection']) {
  process.on(sinal, e => {
    console.error(explicar(e));
    process.exit(1);
  });
}
