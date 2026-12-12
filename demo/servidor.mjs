// OpenJus: modo demonstração num processo só, para ver o sistema funcionando sem instalar PostgreSQL nem Caddy.
//   npm run demo:build   (instala as dependências e gera o painel)
//   npm run demo         (sobe tudo em http://localhost:8080)
//
// O que sobe: o banco local em arquivo (PGlite, o mesmo do desenvolvimento), a API, os dados fictícios do seed e um
// servidor que entrega o painel e repassa /api para a API. É para DEMONSTRAÇÃO: o banco aceita uma conexão por vez e,
// em hospedagem gratuita, os dados somem a cada reinício. Para uso de verdade, siga o INSTALAR.md.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = path.join(RAIZ, 'api');
const DIST = path.join(RAIZ, 'painel', 'dist');
const PORTA = Number(process.env.PORT) || 8080;
const PORTA_API = 3901;
const PORTA_BANCO = 5433;

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('O painel ainda não foi gerado. Rode antes: npm run demo:build');
  process.exit(1);
}

// chave que cifra os segredos do Cofre: a do ambiente ou uma gerada e guardada ao lado do banco
const arquivoChave = path.join(API, '.banco-local-chave');
let chave = process.env.RITO_CHAVE_SEGREDOS;
if (!chave) {
  try { chave = fs.readFileSync(arquivoChave, 'utf8').trim(); } catch { chave = ''; }
  if (!chave) { chave = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(arquivoChave, chave, { mode: 0o600 }); }
}
const publica = (process.env.RITO_URL_PUBLICA || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORTA}`).replace(/\/+$/, '');
const ambiente = {
  ...process.env,
  NODE_ENV: 'development', // o seed e o banco local só existem fora de produção
  RAIOX_VARREDURA: process.env.RAIOX_VARREDURA ?? '0', // demonstração: as OABs fictícias nunca são buscadas no DJEN
  DATABASE_URL: `postgres://postgres@127.0.0.1:${PORTA_BANCO}/postgres?sslmode=disable`,
  DB_PAPEL: 'rito_app',
  PG_MAX_CONEXOES: '1',
  PORT: String(PORTA_API),
  HOST: '127.0.0.1',
  HUD: '0',
  RITO_CHAVE_SEGREDOS: chave,
  RITO_URL_PUBLICA: publica,
  CADASTRO_ABERTO: process.env.CADASTRO_ABERTO ?? '1',
  IA_PROVEDOR: process.env.IA_PROVEDOR || 'nenhum',
  WHATSAPP_PROVEDOR: process.env.WHATSAPP_PROVEDOR || 'simulador',
  COOKIE_SECURE: publica.startsWith('https://') ? '1' : '0',
};

const filhos = [];
function rodar(nome, args, { esperar = false } = {}) {
  const p = spawn(process.execPath, args, { cwd: API, env: ambiente, stdio: ['ignore', 'inherit', 'inherit'] });
  if (!esperar) filhos.push(p);
  return new Promise((ok, erro) => {
    p.on('error', erro);
    if (esperar) p.on('exit', (c) => (c === 0 ? ok() : erro(new Error(`${nome} terminou com código ${c}`))));
    else { p.on('exit', (c) => { console.error(`${nome} parou (código ${c}). Encerrando a demonstração.`); encerrar(1); }); ok(p); }
  });
}
function portaAberta(porta, tentativas = 120) {
  return new Promise((ok, erro) => {
    const tentar = (n) => {
      const s = net.connect(porta, '127.0.0.1');
      s.once('connect', () => { s.destroy(); ok(); });
      s.once('error', () => { s.destroy(); if (n <= 0) erro(new Error(`A porta ${porta} não respondeu.`)); else setTimeout(tentar, 500, n - 1); });
    };
    tentar(tentativas);
  });
}
let saindo = false;
function encerrar(codigo = 0) {
  if (saindo) return;
  saindo = true;
  for (const f of filhos.reverse()) { try { f.kill('SIGTERM'); } catch { /* já saiu */ } }
  setTimeout(() => process.exit(codigo), 800);
}
process.on('SIGINT', () => encerrar(0));
process.on('SIGTERM', () => encerrar(0));

// ---------- painel + repasse de /api ----------
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
let apiPronta = false;

function repassar(req, res) {
  if (!apiPronta) { res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Retry-After': '5' }); return res.end(JSON.stringify({ erro: 'O OpenJus está iniciando. Tente de novo em alguns segundos.' })); }
  const cab = { ...req.headers };
  // o IP de quem acessa segue para a API (limites de tentativa por IP), junto com o que o provedor já informou
  cab['x-forwarded-for'] = [req.headers['x-forwarded-for'], req.socket.remoteAddress].filter(Boolean).join(', ');
  const p = http.request({ host: '127.0.0.1', port: PORTA_API, method: req.method, path: req.url, headers: cab }, (r) => { res.writeHead(r.statusCode || 502, r.headers); r.pipe(res); });
  p.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ erro: 'A API não respondeu.' })); });
  req.pipe(p);
}

function entregar(req, res) {
  let caminho;
  try { caminho = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400); return res.end(); }
  let arquivo = path.join(DIST, path.normalize(caminho));
  if (!arquivo.startsWith(DIST + path.sep) && arquivo !== DIST) { res.writeHead(403); return res.end(); }
  // arquivo que não existe: se é de uma pasta de arquivos, 404; senão é rota do painel (/, /assinar/<link>,
  // /acompanhar/<link>, que levam ponto no endereço) e quem responde é o index.html
  if (!fs.existsSync(arquivo) || fs.statSync(arquivo).isDirectory()) {
    if (/^\/(assets|fontes|marca)\//.test(caminho)) { res.writeHead(404); return res.end(); }
    arquivo = path.join(DIST, 'index.html');
  }
  const ext = path.extname(arquivo);
  res.writeHead(200, {
    'Content-Type': TIPOS[ext] || 'application/octet-stream',
    'Cache-Control': arquivo.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
  });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(arquivo).on('error', () => res.destroy()).pipe(res);
}

// o servidor web sobe primeiro: a hospedagem precisa ver a porta aberta enquanto o banco e a API ainda iniciam
http.createServer((req, res) => (req.url.startsWith('/api/') ? repassar(req, res) : entregar(req, res)))
  .listen(PORTA, '0.0.0.0', () => console.log(`OpenJus (demonstração) abrindo em ${publica} ...`));

try {
  await rodar('Banco local', ['scripts/banco-local.js']);
  await portaAberta(PORTA_BANCO);
  // dados fictícios (o seed não repete se já existirem); roda antes da API porque o banco local aceita uma conexão por vez
  if (process.env.DEMO_SEM_DADOS !== '1') await rodar('Dados de exemplo', ['scripts/seed.js'], { esperar: true });
  await rodar('API', ['server.js']);
  await portaAberta(PORTA_API);
  apiPronta = true;
  console.log(`\nOpenJus pronto: ${publica}`);
  if (process.env.DEMO_SEM_DADOS !== '1') console.log('Entrar com: marina@exemplo.test  /  RitoDemo2026   (dados fictícios)');
} catch (e) {
  console.error('Não foi possível iniciar a demonstração:', e.message);
  encerrar(1);
}
