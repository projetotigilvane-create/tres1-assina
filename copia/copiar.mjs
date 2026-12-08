// Copia o banco da nuvem para este computador, cifrado. Só lê o banco, nunca escreve nele.
import { createCipheriv } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as esperar } from 'node:timers/promises';
import { createGzip } from 'node:zlib';
import { BSON, MongoClient } from 'mongodb';
import { Aviso, ehRede, explicar, iguais, lerConfig, lerCopia, novoCabecalho, somar } from './comum.mjs';

const { EJSON } = BSON;
const PASTA = process.env.COPIA_PASTA || 'C:\\Tres1-Copias'; // COPIA_PASTA existe só para os ensaios.
const GUARDAR = 30;
const NOSSO = /^tres1-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.copia$/;
const PARCIAL = /^tres1-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.copia\.\d+\.parcial$/;
const agendada = process.argv.includes('--agendada');

const dois = n => String(n).padStart(2, '0');
function nomeNovo() {
  const d = new Date();
  const dia = [d.getFullYear(), dois(d.getMonth() + 1), dois(d.getDate())].join('-');
  return `tres1-${dia}_${[d.getHours(), d.getMinutes(), d.getSeconds()].map(dois).join('-')}.copia`;
}

// Só o conteúdo do registro: mantém inteiro, decimal e data com o tipo exato do banco.
function linhaDoRegistro(bruto) {
  const doc = BSON.deserialize(bruto, { promoteValues: false, bsonRegExp: true });
  const texto = EJSON.stringify(doc, { relaxed: false });
  try {
    if (Buffer.from(BSON.serialize(EJSON.parse(texto, { relaxed: false }))).equals(bruto)) return `D${texto}\n`;
  } catch {}
  return `B${Buffer.from(bruto).toString('base64')}\n`;
}

// Registros primeiro, depois a lista de PDFs e por último os pedaços dos PDFs:
// um PDF enviado durante a cópia nunca fica na lista sem os pedaços.
const ordem = nome => (nome.endsWith('.chunks') ? 2 : nome.endsWith('.files') ? 1 : 0);

async function* conteudo(banco, contagens) {
  const info = m => `M${JSON.stringify(m)}\n`;
  yield info({ tipo: 'inicio', versao: 1, criadaEm: new Date().toISOString() });
  const colecoes = (await banco.listCollections({}, { nameOnly: false }).toArray())
    .filter(c => !c.name.startsWith('system.'))
    .sort((a, b) => ordem(a.name) - ordem(b.name) || (a.name < b.name ? -1 : 1));
  if (!colecoes.length) throw new Aviso('O banco da nuvem está vazio. Não guardei nada e não apaguei nada.');
  for (const c of colecoes) {
    const visao = c.type === 'view';
    const colecao = banco.collection(c.name);
    const indices = visao ? [] : await colecao.listIndexes().toArray();
    contagens[c.name] = 0;
    yield info({
      tipo: 'colecao',
      nome: c.name,
      visao,
      opcoes: EJSON.stringify(c.options ?? {}, { relaxed: false }),
      indices: EJSON.stringify(indices, { relaxed: false })
    });
    if (visao) continue;
    for await (const bruto of colecao.find({}, { raw: true }).sort({ _id: 1 })) {
      contagens[c.name]++;
      yield linhaDoRegistro(bruto);
    }
  }
  yield info({ tipo: 'fim', contagens });
}

async function copiar(config) {
  const nome = nomeNovo();
  const final = join(PASTA, nome);
  const parcial = `${final}.${process.pid}.parcial`;
  const contagens = {};
  const cliente = new MongoClient(config.MONGODB_URI, {
    appName: 'tres1-copia',
    serverSelectionTimeoutMS: 30000,
    socketTimeoutMS: 120000
  });
  try {
    const { cabecalho, chave, iv } = novoCabecalho(config.MASTER_KEY);
    const cifra = createCipheriv('aes-256-gcm', chave, iv, { authTagLength: 16 });
    cifra.setAAD(cabecalho);
    await pipeline(
      Readable.from(conteudo(cliente.db(), contagens)),
      createGzip(),
      cifra,
      async function* (fonte) {
        yield cabecalho;
        yield* fonte;
        yield cifra.getAuthTag();
      },
      createWriteStream(parcial, { flags: 'wx', flush: true })
    );
    console.log('Conferindo a cópia...');
    if (!iguais(contagens, await lerCopia(parcial, config.MASTER_KEY))) {
      throw new Aviso('A conferência não bateu com o banco.');
    }
    await rename(parcial, final);
  } catch (e) {
    await rm(parcial, { force: true }).catch(() => {});
    throw e;
  } finally {
    await cliente.close().catch(() => {});
  }
  return { nome, contagens, tamanho: (await stat(final)).size };
}

const copias = async () => (await readdir(PASTA)).filter(n => NOSSO.test(n)).sort();

async function apagarVelhas(nova) {
  for (const n of (await copias()).slice(0, -GUARDAR)) if (n !== nova) await rm(join(PASTA, n));
  // Restos de uma cópia interrompida (computador desligado no meio).
  for (const n of (await readdir(PASTA)).filter(n => PARCIAL.test(n))) {
    if (Date.now() - (await stat(join(PASTA, n))).mtimeMs > 86400000) await rm(join(PASTA, n));
  }
}

async function anotar(linhas) {
  // Com BOM, para o Bloco de Notas mostrar os acentos.
  await writeFile(join(PASTA, 'ultima-copia.txt'), `\uFEFF${linhas.join('\r\n')}\r\n`).catch(() => {
    console.error('Não consegui gravar o arquivo ultima-copia.txt.');
  });
}

const agora = () => new Date().toLocaleString('pt-BR');
try {
  console.log('Copiando o banco da nuvem para este computador. Não feche esta janela.');
  await mkdir(PASTA, { recursive: true });
  const config = lerConfig();
  let r;
  // Na tarefa diária, a internet pode ainda não ter voltado logo que o computador liga.
  for (let vez = 1; !r; vez++) {
    try {
      r = await copiar(config);
    } catch (e) {
      if (!agendada || vez === 4 || !ehRede(e)) throw e;
      await esperar(5 * 60 * 1000);
    }
  }
  const linhas = [
    'DEU CERTO: a cópia de segurança foi feita e conferida.',
    `Quando: ${agora()}`,
    `Registros: ${somar(r.contagens)}, em ${Object.keys(r.contagens).length} listas`,
    `PDFs guardados: ${r.contagens['fs.files'] ?? 0}`,
    `Tamanho: ${Math.ceil(r.tamanho / 1024).toLocaleString('pt-BR')} KB`,
    `Arquivo: ${join(PASTA, r.nome)}`
  ];
  try {
    await apagarVelhas(r.nome);
  } catch {
    linhas.push('Aviso: não consegui apagar uma cópia antiga.');
  }
  await anotar(linhas);
  console.log(`\n${linhas.join('\n')}`);
} catch (e) {
  const ultima = (await copias().catch(() => [])).at(-1);
  const linhas = [
    'NÃO DEU CERTO: a cópia de segurança não foi feita.',
    `Quando: ${agora()}`,
    `Motivo: ${explicar(e)}`,
    ultima ? `Última cópia boa: ${join(PASTA, ultima)}` : 'Ainda não existe nenhuma cópia boa.'
  ];
  await anotar(linhas);
  console.error(`\n${linhas.join('\n')}`);
  process.exitCode = 1;
}
