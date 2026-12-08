// Porta única do teste com outras pessoas: entrega as telas prontas e repassa /api ao servidor.
// Só roda dentro do docker-compose.teste.yml; não faz parte do produto.
import { createReadStream, existsSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const TELAS = '/telas';
const SERVIDOR = { host: 'server', port: 8080 };
const INTERNO = 'http://localhost:8080/app'; // como os arquivos ficam gravados
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
  '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf',
};
const LIMITE = 60 * 1024 * 1024;

function negar(res, codigo, texto) {
  res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ code: 119, error: texto }));
}
// As contas inventadas (@teste.local), como a do dono, só entram neste computador (sem passar pela Cloudflare).
const contaLocal = (req, texto) =>
  req.headers['cf-connecting-ip'] && texto.toLowerCase().replace(/\s|\[nrtf]/g, '').includes('@teste.local');

async function api(req, res, url) {
  const caminho = url.pathname.slice(4);
  if (!/^\/(app\/|docxtopdf$|decryptpdf$)/.test(caminho)) return negar(res, 404, 'Não encontrado.');
  const publico = `${req.headers['cf-connecting-ip'] ? 'https' : 'http'}://${req.headers.host}/api/app`;
  const partes = [];
  let tamanho = 0;
  for await (const p of req) {
    tamanho += p.length;
    if (tamanho > LIMITE) return negar(res, 413, 'Arquivo muito grande.');
    partes.push(p);
  }
  let corpo = Buffer.concat(partes);
  const arquivo = /^\/(app\/files\/|docxtopdf|decryptpdf)/.test(caminho);
  if (corpo.length && !arquivo) {
    let texto;
    try {
      texto = JSON.stringify(JSON.parse(corpo.toString('utf8')));
    } catch {
      return negar(res, 400, 'Pedido inválido.');
    }
    if (contaLocal(req, texto)) return negar(res, 403, 'Esta conta só entra no computador do dono.');
    corpo = Buffer.from(texto.replaceAll(publico, INTERNO));
  }
  let busca = '';
  try {
    busca = decodeURIComponent(url.search.replaceAll('+', ' '));
  } catch {
    return negar(res, 400, 'Pedido inválido.');
  }
  if (contaLocal(req, busca)) return negar(res, 403, 'Esta conta só entra no computador do dono.');

  const headers = { ...req.headers, 'content-length': corpo.length, 'accept-encoding': 'identity' };
  for (const h of ['transfer-encoding', 'connection', 'x-real-ip', 'forwarded', 'x-parse-master-key', 'if-none-match']) delete headers[h];
  // O servidor lê o corpo do mesmo jeito que foi conferido aqui.
  delete headers['content-encoding'];
  if (!arquivo) headers['content-type'] = 'application/json; charset=utf-8';
  // O endereço de quem assina vale como prova: vem da Cloudflare, nunca do visitante.
  headers['x-forwarded-for'] = req.headers['cf-connecting-ip'] || req.socket.remoteAddress;
  const ida = http.request({ ...SERVIDOR, method: req.method, path: caminho + url.search, headers }, volta => {
    const json = /json/.test(volta.headers['content-type'] || '');
    if (!json) {
      res.writeHead(volta.statusCode, volta.headers);
      return volta.pipe(res);
    }
    const pedacos = [];
    volta.on('data', p => pedacos.push(p));
    volta.on('end', () => {
      const resposta = Buffer.concat(pedacos).toString('utf8');
      // Segunda trava: nenhuma sessão de conta local sai daqui, seja qual for o formato do pedido.
      if (resposta.includes('"sessionToken"') && contaLocal(req, resposta)) {
        return negar(res, 403, 'Esta conta só entra no computador do dono.');
      }
      const saida = Buffer.from(resposta.replaceAll(INTERNO, publico));
      const h = { ...volta.headers, 'content-length': saida.length };
      delete h['transfer-encoding'];
      delete h.etag;
      res.writeHead(volta.statusCode, h);
      res.end(saida);
    });
  });
  ida.on('error', () => (res.headersSent ? res.destroy() : negar(res, 502, 'O sistema está ligando. Tente em um minuto.')));
  ida.end(corpo);
}

function telas(req, res, url) {
  let nome;
  try {
    nome = path.normalize(path.join(TELAS, decodeURIComponent(url.pathname)));
  } catch {
    return negar(res, 400, 'Pedido inválido.');
  }
  if (nome !== TELAS && !nome.startsWith(`${TELAS}/`)) return negar(res, 404, 'Não encontrado.');
  if (existsSync(nome) && statSync(nome).isDirectory()) nome = path.join(nome, 'index.html');
  if (!existsSync(nome)) {
    if (path.extname(url.pathname)) return negar(res, 404, 'Não encontrado.');
    nome = `${TELAS}/index.html`;
  }
  res.writeHead(200, {
    'Content-Type': TIPOS[path.extname(nome)] || 'application/octet-stream',
    'Cache-Control': url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
  });
  createReadStream(nome).pipe(res);
}

http
  .createServer((req, res) => {
    const url = new URL(req.url.replace(/^\/+/, '/'), 'http://x');
    const feito = url.pathname.startsWith('/api/') ? api(req, res, url) : telas(req, res, url);
    Promise.resolve(feito).catch(() => res.destroy());
  })
  .listen(3000, () => console.log('teste no ar'));
