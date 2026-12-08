// Carregado antes do servidor na nuvem (node --import ./nuvem.mjs index.js).
// CONFIG guarda todas as senhas em uma linha só, criada pelo PREPARAR-NUVEM.cmd.
if (process.env.CONFIG) {
  const dados = JSON.parse(Buffer.from(process.env.CONFIG.trim(), 'base64').toString('utf8'));
  for (const [nome, valor] of Object.entries(dados)) process.env[nome] ??= String(valor);
  delete process.env.CONFIG;
}
for (const nome of ['MONGODB_URI', 'MASTER_KEY', 'DONO_EMAIL', 'PFX_BASE64']) {
  if (!process.env[nome]) throw new Error(`Falta ${nome}. Abra o PREPARAR-NUVEM.cmd e cole a CONFIG de novo.`);
}
const endereco = process.env.ENDERECO || process.env.RENDER_EXTERNAL_URL;
if (!endereco) throw new Error('Falta o endereço público (ENDERECO).');
const origem = new URL(endereco).origin;
Object.assign(process.env, {
  PORT: '8080', // o servidor chama a si mesmo nesta porta
  PUBLIC_URL: origem,
  SERVER_URL: `${origem}/api/app`,
  PARSE_MOUNT: '/app',
  USE_LOCAL: 'true', // links assinados pelo próprio servidor
  ARQUIVOS_NO_BANCO: 'true', // o disco da nuvem grátis é apagado
  TELAS: '../OpenSign/build',
});
// No Render todo acesso passa pela Cloudflare, que escreve este cabeçalho por cima do que o visitante mandar.
if (process.env.RENDER) process.env.IP_CABECALHO = 'cf-connecting-ip';
// O plano grátis dorme após 15 minutos sem visitas: o sistema visita a si mesmo antes disso.
if (process.env.RENDER || process.env.ACORDADO_MS) {
  const visitar = () => fetch(`${origem}/api/app/health`, { signal: AbortSignal.timeout(30000) }).catch(() => {});
  setInterval(visitar, Number(process.env.ACORDADO_MS) || 10 * 60 * 1000).unref();
}
