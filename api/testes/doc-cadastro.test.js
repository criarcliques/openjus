// Testes das rotas do cadastro que alimenta as variáveis dos documentos: dados pessoais do cliente, perfil do
// escritório e outorgados; o efeito na peça criada de modelo; isolamento entre escritórios; LGPD. Dados fictícios.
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
  docsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openjus-doc-test-'));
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
  await migrar(path.join(AQUI, '..', 'migracoes')); // de novo: a migração 073 precisa ser idempotente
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

// consulta direta no banco, fora da RLS (como a migração roda), para conferir o que ficou gravado
async function direto(sql, params) {
  await pglite.exec('RESET ROLE');
  try { return (await pglite.query(sql, params)).rows; } finally { await pglite.exec('SET ROLE rito_app'); }
}

const textoDe = (conteudo) => conteudo.blocos.map((b) => (b.c || []).map((t) => t.x).join('')).join('\n');
let A, B, cliente;

test('Dados pessoais do cliente: gravar parcial, validar, auditar sem valores e isolar por escritório', async () => {
  const a = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Alfa', nome: 'Marina Alfa', email: 'marina@alfa.test', senha: 'SenhaForte123', oab: '000001/SP' } });
  assert.equal(a.status, 201);
  A = a.cookie;
  const b = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Beta', nome: 'Carlos Beta', email: 'carlos@beta.test', senha: 'SenhaForte123', oab: '000002/RJ' } });
  B = b.cookie;
  const c = await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Maria Exemplo', cpf_cnpj: '529.982.247-25', endereco: 'Rua Antiga, 5' } });
  assert.equal(c.status, 201);
  cliente = c.dados.cliente.id;

  assert.equal((await req('GET', `/api/clientes/${cliente}/dados`)).status, 401);
  const vazio = await req('GET', `/api/clientes/${cliente}/dados`, { cookie: A });
  assert.equal(vazio.status, 200);
  assert.equal(vazio.dados.dados.sexo, null);
  assert.equal(vazio.dados.dados.cliente_id, cliente);

  const p1 = await req('PUT', `/api/clientes/${cliente}/dados`, { cookie: A, corpo: { sexo: 'F', nacionalidade: 'brasileiro', estado_civil: 'viuvo', profissao: 'Costureira',
    data_nascimento: '1960-03-15', rg: '1234567', rg_orgao: 'SSP/PE', cep: '50000000', logradouro: 'Rua Exemplo', numero: '100', cidade: 'Recife', uf: 'pe' } });
  assert.equal(p1.status, 200);
  assert.equal(p1.dados.dados.cep, '50000-000');
  assert.equal(p1.dados.dados.uf, 'PE');
  // envio parcial: muda só o que veio; null apaga
  const p2 = await req('PUT', `/api/clientes/${cliente}/dados`, { cookie: A, corpo: { profissao: null, nome_mae: 'Ana Exemplo', representante: { nome: 'Ana Exemplo', cpf: '529.982.247-25', qualidade: 'mae' } } });
  assert.equal(p2.dados.dados.profissao, null);
  assert.equal(p2.dados.dados.sexo, 'F');
  assert.deepEqual(p2.dados.dados.representante, { nome: 'Ana Exemplo', cpf: '52998224725', qualidade: 'mae' });

  for (const ruim of [{ sexo: 'X' }, { estado_civil: 'amigado' }, { uf: 'XX' }, { cep: '123' }, { data_nascimento: '2999-01-01' }, { data_nascimento: '15/03/1960' }, { nit: 'abc' },
    { representante: { nome: 'Ana', cpf: '111.111.111-11' } }, { rg: 'x'.repeat(31) }, {}]) {
    assert.equal((await req('PUT', `/api/clientes/${cliente}/dados`, { cookie: A, corpo: ruim })).status, 400, JSON.stringify(ruim));
  }
  // outro escritório não lê nem grava
  assert.equal((await req('GET', `/api/clientes/${cliente}/dados`, { cookie: B })).status, 404);
  assert.equal((await req('PUT', `/api/clientes/${cliente}/dados`, { cookie: B, corpo: { sexo: 'M' } })).status, 404);

  // auditoria: quem, quando e QUAIS campos; nunca o valor
  const rows = await direto(`SELECT depois FROM auditoria WHERE acao = 'cliente.dados_editar' ORDER BY id`);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1].depois.campos.sort(), ['nome_mae', 'profissao', 'representante']);
  assert.ok(!JSON.stringify(rows).includes('1234567') && !JSON.stringify(rows).includes('Ana Exemplo'));
});

test('Perfil do escritório e outorgados: só quem pode altera', async () => {
  const p = await req('PUT', '/api/doc/escritorio-perfil', { cookie: A, corpo: { nome_exibicao: 'Alfa & Associados', documento: '11.222.333/0001-81', logradouro: 'Av. Exemplo', numero: '1', cidade: 'Recife', uf: 'PE', email: 'contato@alfa.test' } });
  assert.equal(p.status, 200);
  assert.equal(p.dados.perfil.cidade, 'Recife');
  assert.equal((await req('PUT', '/api/doc/escritorio-perfil', { cookie: A, corpo: { documento: '123' } })).status, 400);
  assert.equal((await req('GET', '/api/doc/escritorio-perfil', { cookie: B })).dados.perfil.nome_exibicao, null); // cada escritório tem o seu

  const o = await req('POST', '/api/doc/outorgados', { cookie: A, corpo: { nome: 'Ana Outorgada', oab: '11.111/PE', sexo: 'F', nacionalidade: 'brasileira', estado_civil: 'casado' } });
  assert.equal(o.status, 201);
  assert.equal((await req('POST', '/api/doc/outorgados', { cookie: A, corpo: { nome: 'Sem OAB' } })).status, 400);
  const id = o.dados.outorgado.id;
  assert.equal((await req('PUT', `/api/doc/outorgados/${id}`, { cookie: A, corpo: { endereco_profissional: 'Rua do Fórum, 10, Recife/PE' } })).dados.outorgado.nome, 'Ana Outorgada');
  assert.equal((await req('PUT', `/api/doc/outorgados/${id}`, { cookie: B, corpo: { nome: 'Invasor' } })).status, 404);
  assert.equal((await req('GET', '/api/doc/outorgados', { cookie: B })).dados.outorgados.length, 0);
  assert.equal((await req('GET', '/api/doc/outorgados', { cookie: A })).dados.outorgados.length, 1);

  // estagiário(a) usa as variáveis, mas não cadastra outorgado nem mexe no perfil do escritório
  const est = await req('POST', '/api/equipe', { cookie: A, corpo: { nome: 'Beatriz Estagiária', email: 'bia@alfa.test', papel: 'estagiario' } });
  assert.equal(est.status, 201, JSON.stringify(est.dados));
  const E = (await req('POST', '/api/auth/entrar', { corpo: { email: 'bia@alfa.test', senha: est.dados.senha_provisoria } })).cookie;
  assert.equal((await req('GET', '/api/doc/variaveis', { cookie: E })).status, 200);
  assert.equal((await req('POST', '/api/doc/outorgados', { cookie: E, corpo: { nome: 'X', oab: '1/PE' } })).status, 403);
  assert.equal((await req('PUT', '/api/doc/escritorio-perfil', { cookie: E, corpo: { cidade: 'Olinda' } })).status, 403);

  const cat = await req('GET', '/api/doc/variaveis', { cookie: A });
  assert.equal(cat.status, 200);
  const nome = cat.dados.variaveis.find((v) => v.chave === 'cliente_nome');
  assert.deepEqual(nome.aliases, ['cliente.nome']);
  assert.equal(nome.grupo_rotulo, 'Cliente');
  assert.ok(!/529\.?982|1234567|Rua Exemplo/.test(JSON.stringify(cat.dados)), 'o catálogo não leva dado de cliente, só exemplos fictícios');
});

test('A peça criada de modelo já sai com a qualificação completa e a concordância certa', async () => {
  const modelo = await req('POST', '/api/pecas/modelos', { cookie: A, corpo: { nome: 'Teste de variáveis', tipo: 'peticao', conteudo: { versao: 1, blocos: [
    { t: 'p', c: [{ x: '{{ cliente_qualificacao }}, {{ cliente_autor }} da ação, {{ cliente_nascido }} em {{ cliente_data_nascimento }}.' }] },
    { t: 'p', c: [{ x: 'Antiga: {{cliente.nome}} / {{cliente.documento}} / {{escritorio.nome}} / {{escritorio.cidade}}.' }] },
    { t: 'p', c: [{ x: 'Outorgados: {{ outorgados_qualificacao }}. {{ data_local_extenso }}. Falta: {{ beneficio_der }}.' }] },
  ] } } });
  assert.equal(modelo.status, 201, JSON.stringify(modelo.dados));
  const pc = await req('POST', '/api/pecas', { cookie: A, corpo: { modelo: modelo.dados.modelo.id, cliente_id: cliente } });
  assert.equal(pc.status, 201, JSON.stringify(pc.dados));
  const t = textoDe(pc.dados.peca.conteudo);
  assert.match(t, /^MARIA EXEMPLO, brasileira, viúva, nascida em 15\/03\/1960, portadora do RG nº 1234567 SSP\/PE e inscrita no CPF sob o nº 529\.982\.247-25, filha de ANA EXEMPLO, residente e domiciliada em Rua Exemplo, nº 100, Recife\/PE, CEP 50000-000, neste ato representada por sua mãe, ANA EXEMPLO, inscrito\(a\) no CPF sob o nº 529\.982\.247-25, autora da ação, nascida em 15\/03\/1960\./);
  assert.match(t, /Antiga: MARIA EXEMPLO \/ 529\.982\.247-25 \/ Alfa & Associados \/ Recife\./);
  assert.match(t, /Outorgados: ANA OUTORGADA, brasileira, casada, advogada, inscrita na OAB sob o nº 11\.111\/PE, com escritório em Rua do Fórum, 10, Recife\/PE\. Recife, \d+º? de \S+ de \d{4}\./);
  assert.deepEqual(pc.dados.pendentes, ['beneficio_der']); // o que não tem valor fica no texto e é avisado
  assert.match(t, /Falta: \{\{ beneficio_der \}\}\./);
  assert.doesNotMatch(t, /nascid o\/a|o\/a autor|undefined|null/);
});

test('LGPD: a exportação traz os dados pessoais e a anonimização apaga', async () => {
  const exp = await req('GET', `/api/clientes/${cliente}/exportar`, { cookie: A });
  assert.equal(exp.status, 200);
  assert.equal(exp.dados.dados_pessoais.rg, '1234567');
  assert.equal(exp.dados.dados_pessoais.nome_mae, 'Ana Exemplo');
  assert.ok(!('conta_id' in exp.dados.dados_pessoais));
  const an = await req('POST', `/api/clientes/${cliente}/anonimizar`, { cookie: A, corpo: { confirmar: true } });
  assert.equal(an.status, 200, JSON.stringify(an.dados));
  const rows = await direto('SELECT count(*)::int AS n FROM clientes_dados WHERE cliente_id = $1', [cliente]);
  assert.equal(rows[0].n, 0);
  assert.equal((await req('GET', `/api/clientes/${cliente}/dados`, { cookie: A })).dados.dados.rg, null);
});
