import path from 'node:path';
import express from 'express';

// O navegador só roda código deste endereço e só conversa com ele.
const REGRAS = [
  "default-src 'self'",
  // Umami (contagem de visitas, sem cookie): só carrega se o código estiver em public/medir.js.
  "script-src 'self' 'wasm-unsafe-eval' https://cloud.umami.is",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  // Prévia do vídeo do cliente a rogo e "Ver vídeo" no histórico.
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob: https://cloud.umami.is https://api-gateway.umami.dev",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');
const SERVIDOR = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const SEMPRE = {
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

// Na nuvem, um endereço só: /api é o servidor, o resto são as telas prontas.
export function comTelas(servidor, pasta) {
  const raiz = path.resolve(pasta);
  const telas = express();
  telas.disable('x-powered-by');
  telas.use((req, res, next) => {
    res.set({
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy': REGRAS,
      'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
    });
    next();
  });
  telas.use('/assets', express.static(path.join(raiz, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  telas.use(express.static(raiz, { maxAge: 0 }));
  telas.use((req, res) => {
    if (path.extname(req.path) || !['GET', 'HEAD'].includes(req.method)) return res.sendStatus(404);
    res.set('Cache-Control', 'no-cache').sendFile(path.join(raiz, 'index.html'));
  });
  // O servidor só devolve dados e arquivos: nada que venha dele roda código, seja qual for o endereço.
  const doServidor = (req, res) => {
    res.setHeader('Content-Security-Policy', SERVIDOR);
    return servidor(req, res);
  };
  return (req, res) => {
    for (const [nome, valor] of Object.entries(SEMPRE)) res.setHeader(nome, valor);
    if (req.url.startsWith('/api/')) {
      req.url = req.url.slice(4);
      return doServidor(req, res);
    }
    return /^\/app(\/|$|\?)/i.test(req.url) ? doServidor(req, res) : telas(req, res);
  };
}
