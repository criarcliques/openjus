// Testes do PDF gerado no servidor (src/doc/pdf.js) e das rotas /api/pecas/:id/pdf. O texto do PDF é conferido lendo
// o arquivo de volta com o leitor de PDF do próprio sistema (o mesmo dos autos). Dados fictícios.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { gerarPdf } from '../src/doc/pdf.js';
import { validarDoc, mesclarConfig } from '../src/pecas-doc.js';
import { paginasDoPdf } from '../src/autos.js';

const FRASE = 'O autor requereu administrativamente o benefício em 10 de março de 2026, tendo o pedido sido indeferido por falta de tempo de contribuição, conclusão que não se sustenta diante das provas. ';
const p = (x, extra = {}) => ({ t: 'p', c: [{ x }], ...extra });
const doc = (blocos) => validarDoc({ versao: 1, blocos });
const AGORA = new Date('2026-12-14T12:00:00Z');
const juntar = (paginas) => paginas.map((pg) => (typeof pg === 'string' ? pg : pg.texto || '')).join('\n').replace(/\s+/g, ' ');
async function textoDe(bytes) { return juntar(await paginasDoPdf(Buffer.from(bytes))); }
async function paginasDe(bytes) { const { PDFDocument } = await import('pdf-lib'); return (await PDFDocument.load(bytes)).getPageCount(); }

test('T-PDF: uma página, com acentos, aspas tipográficas e símbolos certos', async () => {
  const d = doc([
    { t: 'titulo', nivel: 1, c: [{ x: 'Dos fatos' }] },
    p('Ação com “aspas”, ‘simples’, travessão — e meia-risca –, reticências…, 1º, 2ª, § 3º, ação, coração, à, õ, ü, Ç.'),
    { t: 'citacao', c: [{ x: 'Citação recuada com mais de três linhas no original.' }] },
    { t: 'lista', ordenada: true, itens: [[{ x: 'primeiro pedido;' }], [{ x: 'segundo pedido.' }]] },
    p('Recife, 14 de dezembro de 2026.', { alinhar: 'direita' }),
  ]);
  const r = await gerarPdf(d, { config: mesclarConfig({ cabecalho: 'Exemplo Advocacia', rodape: 'Av. Exemplo, 1' }), titulo: 'Teste', autor: 'Exemplo Advocacia', agora: AGORA });
  assert.equal(r.paginas, 1);
  assert.equal(await paginasDe(r.bytes), 1);
  assert.deepEqual(r.avisos, []);
  const t = await textoDe(r.bytes);
  for (const trecho of ['I – DOS FATOS', '“aspas”', '‘simples’', 'travessão —', 'reticências…', '1º, 2ª, § 3º', 'coração', 'Citação recuada', 'a) primeiro pedido;', 'b) segundo pedido.',
    'Recife, 14 de dezembro de 2026.', 'Exemplo Advocacia', 'Av. Exemplo, 1']) assert.ok(t.includes(trecho), `falta "${trecho}" em: ${t.slice(0, 400)}`);
  // o texto sai na ordem do documento
  assert.ok(t.indexOf('DOS FATOS') < t.indexOf('Citação recuada') && t.indexOf('Citação recuada') < t.indexOf('segundo pedido'));
});

test('T-PDF: várias páginas, quebra forçada, palavra enorme e caractere fora da fonte', async () => {
  // quebra de página explícita: duas páginas
  assert.equal((await gerarPdf(doc([p('Primeira.'), { t: 'quebra' }, p('Segunda.')]), { config: mesclarConfig({}), agora: AGORA })).paginas, 2);
  // documento longo: muitas páginas, rápido, e todo parágrafo presente
  const longo = doc(Array.from({ length: 110 }, (_, i) => p(`Parágrafo ${i + 1}. ${FRASE.repeat(4)}`)));
  const t0 = Date.now();
  const r = await gerarPdf(longo, { config: mesclarConfig({}), agora: AGORA });
  assert.ok(r.paginas >= 30, `páginas: ${r.paginas}`);
  assert.ok(Date.now() - t0 < 5000, 'documento de 30 páginas em menos de 5 s');
  const t = await textoDe(r.bytes);
  for (const n of [1, 55, 110]) assert.ok(t.includes(`Parágrafo ${n}.`), `falta o parágrafo ${n}`);
  // palavra de 300 caracteres quebra em linhas (não some nem estoura a página) e o resto do texto continua
  const enorme = await gerarPdf(doc([p(`Antes ${'X'.repeat(300)} depois.`)]), { config: mesclarConfig({}), agora: AGORA });
  assert.equal(enorme.paginas, 1);
  const te = (await textoDe(enorme.bytes)).replace(/\s/g, '');
  assert.ok(te.includes('X'.repeat(300)) && te.includes('depois.'));
  // caractere que a fonte não tem vira "?" e a resposta avisa (não derruba o PDF)
  const fora = await gerarPdf(doc([p('Normal 日本 fim.')]), { config: mesclarConfig({}), agora: AGORA });
  assert.equal(fora.avisos.length, 1);
  assert.match(fora.avisos[0], /2 caracteres/);
  assert.ok((await textoDe(fora.bytes)).includes('Normal ?? fim.'));
  // documento vazio e documento só com lista de 200 itens não quebram
  assert.equal((await gerarPdf(doc([{ t: 'p', c: [] }]), { config: mesclarConfig({}), agora: AGORA })).paginas, 1);
  const lista = await gerarPdf(doc([{ t: 'lista', ordenada: false, itens: Array.from({ length: 200 }, (_, i) => [{ x: `item ${i + 1}` }]) }]), { config: mesclarConfig({}), agora: AGORA });
  assert.ok(lista.paginas >= 5);
  assert.ok((await textoDe(lista.bytes)).includes('item 200'));
});

test('T-PDF: título não fica sozinho no fim da página e o mesmo documento gera o mesmo arquivo', async () => {
  // enche a página até sobrar pouco e põe um título: ele tem de ir para a página seguinte, junto do texto dele
  for (const linhas of [38, 39, 40, 41, 42, 43, 44]) {
    const d = doc([...Array.from({ length: linhas }, (_, i) => p(`linha ${i + 1}`, { semRecuo: true })), { t: 'titulo', nivel: 1, c: [{ x: 'Titulo de teste' }] }, p(`Corpo do título. ${FRASE.repeat(3)}`)]);
    const r = await gerarPdf(d, { config: mesclarConfig({ numeracao_titulos: 'nenhuma', numerar_paginas: false }), agora: AGORA });
    const paginas = (await paginasDoPdf(Buffer.from(r.bytes))).map((pg) => (typeof pg === 'string' ? pg : pg.texto || ''));
    const comTitulo = paginas.findIndex((x) => x.includes('TITULO DE TESTE'));
    assert.ok(paginas[comTitulo].includes('Corpo do título'), `com ${linhas} linhas o título ficou sozinho no fim da página`);
  }
  const d = doc([p(FRASE.repeat(10)), { t: 'titulo', nivel: 2, c: [{ x: 'Seção' }] }, p(FRASE)]);
  const a = await gerarPdf(d, { config: mesclarConfig({ cabecalho: 'X' }), titulo: 'Igual', agora: AGORA });
  const b = await gerarPdf(d, { config: mesclarConfig({ cabecalho: 'X' }), titulo: 'Igual', agora: AGORA });
  assert.equal(Buffer.compare(Buffer.from(a.bytes), Buffer.from(b.bytes)), 0, 'mesmo documento e mesma data: arquivo idêntico');
});

// ---------------------------------------------------------------- rotas ----------------------------------------------------------------
const AQUI = path.dirname(fileURLToPath(import.meta.url));
let pglite, socket, servidor, base, docsDir, db;
async function req(metodo, caminho, { corpo, cookie } = {}) {
  const res = await fetch(`${base}${caminho}`, { method: metodo, headers: { ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
  const tipo = res.headers.get('content-type') || '';
  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, tipo, nome: res.headers.get('content-disposition') || '', dados: tipo.includes('application/json') ? await res.json().catch(() => null) : null,
    bytes: tipo.includes('application/pdf') ? new Uint8Array(await res.arrayBuffer()) : null, cookie: setCookie ? setCookie.split(';')[0] : cookie };
}
before(async () => {
  docsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openjus-pdf-doc-test-'));
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE rito_app NOLOGIN');
  socket = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await socket.start();
  const porta = socket.server?.address?.().port ?? Number(socket.getServerConn().split(':').pop());
  Object.assign(process.env, { CADASTRO_ABERTO: '1', DATABASE_URL: `postgres://postgres@127.0.0.1:${porta}/postgres?sslmode=disable`, DB_PAPEL: 'rito_app', PG_MAX_CONEXOES: '1',
    DOCS_PASTA: docsDir, MONITOR: '0', WHATSAPP_PROVEDOR: 'simulador', IA_PROVEDOR: 'nenhum', RITO_CHAVE_SEGREDOS: 'chave-de-teste-com-mais-de-dezesseis-caracteres', RITO_URL_PUBLICA: 'https://openjus.exemplo.test' });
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

test('Rotas: PDF da peça, campo pendente segura (409) até forçar, guardar nos documentos e isolamento', async () => {
  const A = (await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Alfa', nome: 'Marina Alfa', email: 'marina@alfa.test', senha: 'SenhaForte123', oab: '000001/SP' } })).cookie;
  const B = (await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Beta', nome: 'Carlos Beta', email: 'carlos@beta.test', senha: 'SenhaForte123', oab: '000002/RJ' } })).cookie;
  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Maria Exemplo', cpf_cnpj: '529.982.247-25' } })).dados.cliente.id;
  const modelo = await req('POST', '/api/pecas/modelos', { cookie: A, corpo: { nome: 'Teste PDF', tipo: 'peticao', conteudo: { versao: 1, blocos: [
    { t: 'p', c: [{ x: 'Cliente: {{ cliente_nome }}. Vara: {{ processo_orgao }}.' }] }] } } });
  const pc = await req('POST', '/api/pecas', { cookie: A, corpo: { modelo: modelo.dados.modelo.id, cliente_id: cli, titulo: 'Petição de teste – ação' } });
  assert.equal(pc.status, 201, JSON.stringify(pc.dados));
  const id = pc.dados.peca.id;

  assert.equal((await req('GET', `/api/pecas/${id}/pdf`)).status, 401);
  // a vara não tem valor (peça sem processo): o PDF não sai com {{ processo_orgao }} impresso sem a pessoa decidir
  const falta = await req('GET', `/api/pecas/${id}/pdf`, { cookie: A });
  assert.equal(falta.status, 409);
  assert.deepEqual(falta.dados.pendentes, ['processo_orgao']);
  const forcado = await req('GET', `/api/pecas/${id}/pdf?forcar=1`, { cookie: A });
  assert.equal(forcado.status, 200);
  assert.match(forcado.tipo, /application\/pdf/);
  assert.match(forcado.nome, /Peticao-de-teste-acao\.pdf/);
  assert.equal(Buffer.from(forcado.bytes.slice(0, 5)).toString(), '%PDF-');
  const t = await textoDe(forcado.bytes);
  assert.ok(t.includes('Cliente: MARIA EXEMPLO.'));
  assert.ok(t.includes('{{ processo_orgao }}'), 'forçado: o campo sai literal, nunca um rótulo no lugar do dado');

  // preenchido o campo, sai sem forçar
  const aberta = (await req('GET', `/api/pecas/${id}`, { cookie: A })).dados.peca;
  const salvo = await req('PUT', `/api/pecas/${id}`, { cookie: A, corpo: { versao: aberta.versao, conteudo: { versao: 1, blocos: [{ t: 'p', c: [{ x: 'Cliente: MARIA EXEMPLO. Vara: 1ª Vara.' }] }] } } });
  assert.equal(salvo.status, 200);
  assert.equal((await req('GET', `/api/pecas/${id}/pdf`, { cookie: A })).status, 200);

  // guardar nos documentos do cliente
  const g = await req('POST', `/api/pecas/${id}/pdf-para-documentos`, { cookie: A, corpo: {} });
  assert.equal(g.status, 201, JSON.stringify(g.dados));
  assert.equal(g.dados.paginas, 1);
  await pglite.exec('RESET ROLE');
  try {
    const arq = (await pglite.query('SELECT cliente_id, mime, nome_arquivo FROM documentos_arquivos WHERE id = $1', [g.dados.documento_id])).rows[0];
    assert.deepEqual(arq, { cliente_id: cli, mime: 'application/pdf', nome_arquivo: 'Peticao-de-teste-acao.pdf' });
    const aud = (await pglite.query(`SELECT acao, depois FROM auditoria WHERE acao LIKE 'documento.pdf%' ORDER BY id`)).rows;
    assert.deepEqual(aud.map((x) => x.acao), ['documento.pdf_com_pendencias', 'documento.pdf_guardar']);
    assert.ok(!JSON.stringify(aud).includes('MARIA'));
  } finally { await pglite.exec('SET ROLE rito_app'); }

  // outro escritório não gera o PDF desta peça
  assert.equal((await req('GET', `/api/pecas/${id}/pdf?forcar=1`, { cookie: B })).status, 404);
  assert.equal((await req('POST', `/api/pecas/${id}/pdf-para-documentos`, { cookie: B, corpo: {} })).status, 404);
});
