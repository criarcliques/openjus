// Testes das sugestões de melhoria (Ajuda › Sugerir melhoria): envio, validação, quem vê o quê, retirada e
// isolamento entre escritórios.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
let pglite, socket, servidor, base, docsDir, db;

async function req(metodo, caminho, { corpo, cookie } = {}) {
  const res = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: { ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  const dados = (res.headers.get('content-type') || '').includes('application/json') ? await res.json().catch(() => null) : null;
  return { status: res.status, dados, cookie: setCookie ? setCookie.split(';')[0] : cookie };
}

before(async () => {
  docsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openjus-sugestoes-test-'));
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE rito_app NOLOGIN');
  socket = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await socket.start();
  const porta = socket.server?.address?.().port ?? Number(socket.getServerConn().split(':').pop());
  Object.assign(process.env, {
    CADASTRO_ABERTO: '1',
    DATABASE_URL: `postgres://postgres@127.0.0.1:${porta}/postgres?sslmode=disable`,
    DB_PAPEL: 'rito_app', PG_MAX_CONEXOES: '1', DOCS_PASTA: docsDir, MONITOR: '0', WHATSAPP_PROVEDOR: 'simulador', IA_PROVEDOR: 'nenhum',
    RITO_CHAVE_SEGREDOS: 'chave-de-teste-com-mais-de-dezesseis-caracteres', RITO_URL_PUBLICA: 'https://openjus.exemplo.test',
  });
  db = await import('../src/db.js');
  db.abrirBanco();
  const { migrar } = await import('../src/migrar.js');
  await migrar(path.join(AQUI, '..', 'migracoes'));
  const { criarServidor } = await import('../server.js');
  servidor = criarServidor();
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((ok) => servidor?.close(ok));
  await db?.fecharBanco?.();
  await socket?.stop();
  await pglite?.close();
  if (docsDir) await fs.rm(docsDir, { recursive: true, force: true });
});

let A, B;
const boa = { tipo: 'melhoria', area: 'prazos', titulo: 'Filtro por tribunal nos prazos', descricao: 'Hoje preciso abrir prazo por prazo para saber de qual tribunal é.', impacto: 'todo_dia' };

test('enviar, listar e validar', async () => {
  const a = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Alfa', nome: 'Marina Alfa', email: 'marina@alfa.test', senha: 'SenhaForte123', oab: '000001/SP' } });
  assert.equal(a.status, 201); A = a.cookie;
  const b = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Beta', nome: 'Carlos Beta', email: 'carlos@beta.test', senha: 'SenhaForte123' } });
  assert.equal(b.status, 201); B = b.cookie;

  assert.equal((await req('GET', '/api/sugestoes')).status, 401);
  const nova = await req('POST', '/api/sugestoes', { cookie: A, corpo: boa });
  assert.equal(nova.status, 201);
  assert.equal(nova.dados.sugestao.situacao, 'recebida');
  assert.equal(nova.dados.sugestao.minha, true);
  // padrões: tipo melhoria, impacto às vezes, área vazia
  const simples = await req('POST', '/api/sugestoes', { cookie: A, corpo: { titulo: 'Gostei do Quadro', descricao: 'Arrastar as tarefas ficou muito prático.' } });
  assert.deepEqual([simples.dados.sugestao.tipo, simples.dados.sugestao.impacto, simples.dados.sugestao.area], ['melhoria', 'as_vezes', null]);

  for (const ruim of [{ ...boa, titulo: '' }, { ...boa, titulo: 'abc' }, { ...boa, descricao: 'curta' }, { ...boa, tipo: 'reclamacao' }, { ...boa, impacto: 'sempre' }, { ...boa, area: 'Prazos!' }, { ...boa, descricao: 'x'.repeat(4001) }])
    assert.equal((await req('POST', '/api/sugestoes', { cookie: A, corpo: ruim })).status, 400, JSON.stringify(ruim).slice(0, 80));

  const lista = await req('GET', '/api/sugestoes', { cookie: A });
  assert.equal(lista.status, 200);
  assert.equal(lista.dados.sugestoes.length, 2);
  assert.equal(lista.dados.sugestoes[0].usuario_nome, 'Marina Alfa');
  assert.equal(lista.dados.ve_todas, true);
});

test('um escritório não vê nem retira a sugestão do outro', async () => {
  assert.equal((await req('GET', '/api/sugestoes', { cookie: B })).dados.sugestoes.length, 0);
  const id = (await req('GET', '/api/sugestoes', { cookie: A })).dados.sugestoes[0].id;
  assert.equal((await req('DELETE', `/api/sugestoes/${id}`, { cookie: B, corpo: {} })).status, 404);
  assert.equal((await req('GET', '/api/sugestoes', { cookie: A })).dados.sugestoes.length, 2);
});

test('retirar: só enquanto está como recebida', async () => {
  const [s1, s2] = (await req('GET', '/api/sugestoes', { cookie: A })).dados.sugestoes;
  assert.equal((await req('DELETE', `/api/sugestoes/${s1.id}`, { cookie: A, corpo: {} })).status, 200);
  // a equipe do produto muda a situação direto no banco
  await pglite.exec('RESET ROLE');
  try { await pglite.query("UPDATE sugestoes SET situacao = 'planejada', resposta = 'Entra na próxima versão.', respondido_em = now() WHERE id = $1", [s2.id]); } finally { await pglite.exec('SET ROLE rito_app'); }
  assert.equal((await req('DELETE', `/api/sugestoes/${s2.id}`, { cookie: A, corpo: {} })).status, 409);
  const resta = (await req('GET', '/api/sugestoes', { cookie: A })).dados.sugestoes;
  assert.equal(resta.length, 1);
  assert.deepEqual([resta[0].situacao, resta[0].resposta], ['planejada', 'Entra na próxima versão.']);
});

test('quem não é o responsável vê só as próprias, e o responsável vê as de todos', async () => {
  const novo = await req('POST', '/api/equipe', { cookie: A, corpo: { nome: 'Edu Estagiário', email: 'edu@alfa.test', papel: 'estagiario' } });
  assert.equal(novo.status, 201);
  const login = await req('POST', '/api/auth/entrar', { corpo: { email: 'edu@alfa.test', senha: novo.dados.senha_provisoria } });
  assert.equal(login.status, 200);
  const E = login.cookie;
  const doEdu = await req('POST', '/api/sugestoes', { cookie: E, corpo: { tipo: 'problema', titulo: 'Busca não acha por CPF', descricao: 'Digito o CPF do cliente na busca e não aparece nada.' } });
  assert.equal(doEdu.status, 201);
  const visaoEdu = (await req('GET', '/api/sugestoes', { cookie: E })).dados;
  assert.equal(visaoEdu.ve_todas, false);
  assert.deepEqual(visaoEdu.sugestoes.map((s) => s.titulo), ['Busca não acha por CPF']);
  const visaoDono = (await req('GET', '/api/sugestoes', { cookie: A })).dados.sugestoes;
  assert.equal(visaoDono.length, 2);
  assert.equal(visaoDono.find((s) => s.titulo === 'Busca não acha por CPF').minha, false);
  // o responsável vê, mas não retira a sugestão de outra pessoa
  assert.equal((await req('DELETE', `/api/sugestoes/${doEdu.dados.sugestao.id}`, { cookie: A, corpo: {} })).status, 403);
});

test('aviso por e-mail: assunto em uma linha e dados de quem enviou', async () => {
  const { montarAviso } = await import('../src/sugestoes.js');
  const aviso = montarAviso({ id: 7, tipo: 'problema', area: 'prazos', titulo: 'Erro ao\nsalvar', descricao: 'Clico em salvar e nada acontece.', impacto: 'todo_dia' },
    { nome: 'Marina Alfa', email: 'marina@alfa.test', conta_id: 1, conta_nome: 'Escritório Alfa' });
  assert.equal(aviso.assunto, '[OpenJus] Problema: Erro ao salvar');
  assert.match(aviso.texto, /Escritório Alfa \(conta 1\)/);
  assert.match(aviso.texto, /Marina Alfa <marina@alfa\.test>/);
  assert.match(aviso.texto, /todo dia/);
});
