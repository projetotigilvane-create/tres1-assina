// Devolve uma cópia para um banco VAZIO. Uso (ver docs/COPIA.md):
//   node restaurar.mjs ARQUIVO        com o endereço do banco na variável de ambiente BANCO_DESTINO
//   node restaurar.mjs ARQUIVO --confirmo-banco-da-nuvem        devolve para o banco da CONFIG
import { BSON, MongoClient } from 'mongodb';
import { Aviso, explicar, iguais, lerConfig, lerCopia, somar } from './comum.mjs';

const { EJSON } = BSON;
const CONFIRMA = '--confirmo-banco-da-nuvem';
const LOTE_BYTES = 8 * 1024 * 1024;

function abrirEndereco(uri) {
  const p = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^@/?]+)(?:\/([^?]*))?/.exec(uri);
  if (!p) throw new Aviso('O endereço do banco de destino não é válido.');
  return { servidores: p[1].toLowerCase().split(',').map(servidor), banco: p[2] };
}
// No Atlas, o mesmo banco atende por vários nomes (cluster0.abc..., ac-x-shard-00-00.abc...): compara o final.
function servidor(endereco) {
  const [nome, porta = '27017'] = endereco.split(':');
  return nome.endsWith('.mongodb.net') ? nome.replace(/^[^.]+\./, '') : `${nome}:${porta}`;
}

async function restaurar() {
  const args = process.argv.slice(2);
  const confirmou = args.includes(CONFIRMA);
  const arquivos = args.filter(a => a !== CONFIRMA);
  if (arquivos.length !== 1 || arquivos[0].startsWith('--')) throw new Aviso('Diga qual arquivo de cópia restaurar.');
  const [arquivo] = arquivos;
  const config = lerConfig();
  const uri = process.env.BANCO_DESTINO || (confirmou ? config.MONGODB_URI : '');
  if (!uri) throw new Aviso('Falta o endereço do banco de destino (BANCO_DESTINO).');
  const destino = abrirEndereco(uri);
  if (!destino.banco) throw new Aviso('O endereço precisa terminar com o nome do banco.');
  const daNuvem = abrirEndereco(config.MONGODB_URI).servidores;
  if (!confirmou && destino.servidores.some(s => daNuvem.includes(s))) {
    throw new Aviso(`O destino é o banco da nuvem. Nada foi feito. Para confirmar, acrescente ${CONFIRMA}`);
  }

  console.log('Conferindo o arquivo inteiro antes de mexer em qualquer coisa...');
  const esperado = await lerCopia(arquivo, config.MASTER_KEY);

  const cliente = new MongoClient(uri, { appName: 'tres1-restaurar', serverSelectionTimeoutMS: 30000 });
  let comecou = false;
  try {
    const banco = cliente.db();
    if ((await banco.listCollections({}, { nameOnly: true }).toArray()).length) {
      throw new Aviso('O banco de destino não está vazio. Nada foi feito.');
    }
    console.log('Arquivo em ordem. Restaurando...');
    const colecoes = [];
    let colecao;
    let lote = [];
    let bytes = 0;
    const gravar = async () => {
      if (lote.length) await colecao.insertMany(lote, { bypassDocumentValidation: true });
      lote = [];
      bytes = 0;
    };
    await lerCopia(arquivo, config.MASTER_KEY, async (tipo, texto) => {
      if (tipo === 'M') {
        await gravar();
        const m = JSON.parse(texto);
        if (m.tipo !== 'colecao') return;
        colecoes.push(m);
        colecao = banco.collection(m.nome);
        if (m.visao) return;
        comecou = true;
        await banco.command({ create: m.nome, ...EJSON.parse(m.opcoes, { relaxed: false }) });
        return;
      }
      lote.push(
        tipo === 'D'
          ? EJSON.parse(texto, { relaxed: false })
          : BSON.deserialize(Buffer.from(texto, 'base64'), { promoteValues: false, bsonRegExp: true })
      );
      bytes += texto.length;
      if (lote.length >= 1000 || bytes >= LOTE_BYTES) await gravar();
    });

    // Conta antes dos índices: um índice com prazo apaga sozinho o que já venceu.
    const contagens = {};
    for (const m of colecoes) contagens[m.nome] = m.visao ? 0 : await banco.collection(m.nome).countDocuments({});
    if (!iguais(esperado, contagens)) throw new Aviso('A contagem no banco restaurado não confere com a cópia.');
    let totalIndices = 0;
    for (const m of colecoes) {
      const indices = EJSON.parse(m.indices, { relaxed: false }).filter(i => i.name !== '_id_');
      for (const i of indices) delete i.ns;
      if (indices.length) await banco.command({ createIndexes: m.nome, indexes: indices });
      totalIndices += indices.length;
    }
    for (const m of colecoes.filter(c => c.visao)) {
      await banco.command({ create: m.nome, ...EJSON.parse(m.opcoes, { relaxed: false }) });
    }
    console.log(
      `DEU CERTO: ${somar(contagens)} registros em ${colecoes.length} listas, ${totalIndices} índices, contagens iguais às da cópia.`
    );
  } catch (e) {
    if (comecou) console.error('A restauração parou no meio. Esvazie o banco de destino antes de tentar de novo.');
    throw e;
  } finally {
    await cliente.close().catch(() => {});
  }
}

try {
  await restaurar();
} catch (e) {
  console.error(`NÃO DEU CERTO: ${explicar(e)}`);
  process.exitCode = 1;
}
