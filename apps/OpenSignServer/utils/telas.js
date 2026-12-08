import path from 'node:path';
import express from 'express';

// Na nuvem, um endereço só: /api é o servidor, o resto são as telas prontas.
export function comTelas(servidor, pasta) {
  const raiz = path.resolve(pasta);
  const telas = express();
  telas.disable('x-powered-by');
  telas.use((req, res, next) => {
    res.set({
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    });
    next();
  });
  telas.use('/assets', express.static(path.join(raiz, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
  telas.use(express.static(raiz, { maxAge: 0 }));
  telas.use((req, res) => {
    if (path.extname(req.path) || !['GET', 'HEAD'].includes(req.method)) return res.sendStatus(404);
    res.set('Cache-Control', 'no-cache').sendFile(path.join(raiz, 'index.html'));
  });
  return (req, res) => {
    if (req.url.startsWith('/api/')) {
      req.url = req.url.slice(4);
      return servidor(req, res);
    }
    return /^\/app(\/|$|\?)/.test(req.url) ? servidor(req, res) : telas(req, res);
  };
}
