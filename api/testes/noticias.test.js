// Notícias jurídicas, etapa 1 (migração 079): coleta do RSS dos veículos para o catálogo global.
//   - só entram os campos do índice (título, link, data, identificador, categorias); corpo e HTML ficam de fora
//   - repetir a coleta não duplica; duas execuções ao mesmo tempo não coletam o mesmo canal; reserva vencida não grava
//   - correção de título e troca de endereço mantêm o mesmo artigo; a mesma matéria em dois canais é um artigo só
//   - item sem data, sem título ou com link de fora é descartado, e o resumo traz só motivo e quantidade
//   - XML quebrado, HTML com status 200, 304, 429, 403 e canal fora do ar: o que já estava guardado continua
//   - matéria retirada não volta; o que venceu a retenção sai
// Nenhum teste consulta portal de verdade: os canais são fictícios e as respostas, sintéticas.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
let pglite, socket, banco, fecharBanco, col, norm, feedMod, rede, cat, local, portaLocal;

before(async () => {
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE rito_app NOLOGIN');
  socket = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await socket.start();
  const porta = socket.server?.address?.().port ?? Number(socket.getServerConn().split(':').pop());
  Object.assign(process.env, {
    DATABASE_URL: `postgres://postgres@127.0.0.1:${porta}/postgres?sslmode=disable`,
    DB_PAPEL: 'rito_app', // a coleta grava com o papel da aplicação, sem privilégio de dono
    PG_MAX_CONEXOES: '1',
    RITO_CHAVE_SEGREDOS: 'chave-de-teste-das-noticias-0123456789',
  });
  delete process.env.NOTICIAS_CANAIS;
  const db = await import('../src/db.js');
  banco = db.banco;
  fecharBanco = db.fecharBanco;
  db.abrirBanco();
  const { migrar } = await import('../src/migrar.js');
  await migrar(path.join(AQUI, '..', 'migracoes'));
  col = await import('../src/noticias/coleta.js');
  norm = await import('../src/noticias/normalizar.js');
  feedMod = await import('../src/noticias/feed.js');
  rede = await import('../src/noticias/rede.js');
  cat = await import('../src/noticias/canais.js');

  // servidor local para os testes da consulta (redirecionamento, tamanho, compactação, demora)
  local = http.createServer((req, res) => {
    const xml = rss([{ titulo: 'Matéria do servidor local', link: 'https://noticias.exemplo.test/1-local', data: rfc(5) }]);
    if (req.url === '/feed') {
      if (req.headers['if-none-match'] === '"v1"') { res.writeHead(304); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Content-Encoding': 'gzip', ETag: '"v1"' });
      return res.end(zlib.gzipSync(xml));
    }
    if (req.url === '/um-salto') { res.writeHead(302, { Location: '/feed' }); return res.end(); }
    if (req.url === '/para-fora') { res.writeHead(302, { Location: `http://localhost:${portaLocal}/feed` }); return res.end(); }
    if (req.url === '/voltas') { res.writeHead(302, { Location: '/voltas' }); return res.end(); }
    if (req.url === '/grande') { res.writeHead(200, { 'Content-Type': 'text/xml' }); return res.end('x'.repeat(5000)); }
    if (req.url === '/bomba') { res.writeHead(200, { 'Content-Type': 'text/xml', 'Content-Encoding': 'gzip' }); return res.end(zlib.gzipSync(Buffer.alloc(2 * 1024 * 1024))); }
    if (req.url === '/lento') return; // nunca responde
    res.writeHead(404); res.end();
  });
  await new Promise((ok) => local.listen(0, '127.0.0.1', ok));
  portaLocal = local.address().port;
});

after(async () => {
  local?.closeAllConnections();
  await new Promise((ok) => local?.close(ok));
  await fecharBanco?.();
  await socket?.stop();
  await pglite?.close();
});

beforeEach(async () => {
  await banco().query('DELETE FROM noticias_artigos');
  await banco().query('DELETE FROM noticias_canais');
});

// ---------- dados sintéticos ----------
const rfc = (minutosAtras) => new Date(Date.now() - minutosAtras * 60000).toUTCString(); // "Wed, 16 Dec 2026 20:12:00 GMT"
const rss = (itens) => `<?xml version="1.0" encoding="utf-8"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Canal de exemplo</title>${
  itens.map((i) => `<item>${i.titulo === undefined ? '' : `<title><![CDATA[${i.titulo}]]></title>`}<link>${i.link}</link>${i.guid ? `<guid>${i.guid}</guid>` : ''}${
    i.data ? `<pubDate>${i.data}</pubDate>` : ''}<description><![CDATA[Resumo que não deve ser guardado]]></description><content:encoded><![CDATA[<p>CORPO-DA-MATERIA <img src="https://rastreador.exemplo.test/p.gif"><script>alert(1)</script></p>]]></content:encoded>${
    (i.categorias || []).map((c) => `<category>${c}</category>`).join('')}</item>`).join('')}</channel></rss>`;
const resposta200 = (xml, extra = {}) => ({ status: 200, etag: null, modificado: null, tentarEm: null, tipo: 'application/rss+xml; charset=utf-8', corpo: Buffer.from(xml), ...extra });
const semCorpo = (status, extra = {}) => ({ status, etag: null, modificado: null, tentarEm: null, tipo: '', corpo: null, ...extra });

const canalDe = (id, veiculo, extra = {}) => ({
  id, veiculo, nome: id, url: `https://noticias.exemplo.test/${id}.xml`, dominios: ['noticias.exemplo.test'], dominiosLinks: ['noticias.exemplo.test'],
  intervaloMin: 15, data: { formato: 'rfc822' }, idExterno: (item) => (String(item.link || '').match(/\/(\d+)-/) || [])[1] || null, padrao: true, ...extra,
});
const TRIBUNAL = canalDe('teste-tribunal', 'tribunal-teste');
const AGENCIA_A = canalDe('teste-agencia-a', 'agencia-teste');
const AGENCIA_B = canalDe('teste-agencia-b', 'agencia-teste');
const SEM_ID = canalDe('teste-sem-id', 'portal-teste', { idExterno: () => null });

// "veículo" de mentira: responde o que o teste programou para cada canal e anota o que foi pedido
function veiculoFalso() {
  const respostas = new Map();
  const pedidos = [];
  const buscar = async (canal, opcoes) => {
    pedidos.push({ canal: canal.id, ...opcoes });
    const r = respostas.get(canal.id);
    const v = typeof r === 'function' ? await r(opcoes) : r;
    if (v instanceof Error) throw v;
    return v;
  };
  return { buscar, pedidos, responder: (canal, r) => respostas.set(canal.id, r) };
}
const um = async (sql, params) => (await banco().query(sql, params)).rows[0];
const artigos = async () => (await banco().query('SELECT * FROM noticias_artigos ORDER BY id')).rows;
const canalNoBanco = (canal) => um('SELECT *, extract(epoch FROM proxima_em - now()) AS espera_s FROM noticias_canais WHERE id = $1', [canal.id]);
const naHora = () => banco().query(`UPDATE noticias_canais SET proxima_em = now() - interval '1 second'`);
const coletarUm = async (canal, v, extra = {}) => (await col.coletar({ canais: [canal], buscar: v.buscar, ...extra })).canais[0];

// ---------- unidade ----------
test('data: lê o fuso que a fonte manda e aplica a regra do canal quando a fonte erra ou omite', () => {
  const iso = (texto, regra) => norm.lerData(texto, regra)?.toISOString() ?? null;
  assert.equal(iso('Wed, 16 Dec 2026 20:12:00 GMT'), '2026-12-16T20:12:00.000Z');
  assert.equal(iso('Wed, 16 Dec 2026 20:22:45 +0000'), '2026-12-16T20:22:45.000Z');
  assert.equal(iso('Wed, 16 Dec 2026 17:02:00 -0300'), '2026-12-16T20:02:00.000Z');
  assert.equal(iso('2026-12-16T12:12:00Z'), '2026-12-16T12:12:00.000Z'); // Atom
  assert.equal(iso('2026-12-16T09:12:00-03:00'), '2026-12-16T12:12:00.000Z');
  // canal que escreve "GMT" com o relógio de Brasília: 17h02 daqui são 20h02 UTC
  const relogioLocal = { formato: 'rfc822', gmtEh: 'America/Sao_Paulo' };
  assert.equal(iso('Wed, 16 Dec 2026 17:02:00 GMT', relogioLocal), '2026-12-16T20:02:00.000Z');
  assert.equal(iso('Wed, 16 Dec 2026 17:02:00 -0300', relogioLocal), '2026-12-16T20:02:00.000Z'); // se passar a mandar o fuso, vale o que mandar
  // data por extenso e sem fuso (STJ): só vale com a regra do canal
  const stj = { formato: 'stj', fuso: 'America/Sao_Paulo' };
  assert.equal(iso('Qua, dez 16 2026 15:49:00', stj), '2026-12-16T18:49:00.000Z');
  assert.equal(iso('Seg, nov 16 2026 19:22:00', stj), '2026-11-16T22:22:00.000Z');
  assert.equal(iso('Dom, fev 1 2026 00:05:00', { formato: 'stj', fuso: 'America/Manaus' }), '2026-02-01T04:05:00.000Z');
  // sem fuso e sem regra, data impossível, lixo: não vira data (e a hora da coleta não entra no lugar)
  for (const ruim of ['Wed, 16 Dec 2026 20:12:00', 'Wed, 31 Feb 2026 10:00:00 GMT', 'Wed, 16 Dec 2026 25:00:00 GMT', '16/12/2026 10:00', 'ontem', '', null, 'Wed, 16 Dec 2026 20:12:00 EST']) {
    assert.equal(iso(ruim), null, String(ruim));
  }
  assert.equal(iso('Qua, xyz 16 2026 15:49:00', stj), null);
});

test('link: tira rastreadores e fragmento, mantém o que identifica a matéria, recusa o que é de fora', () => {
  const canal = canalDe('x', 'x', { dominiosLinks: ['exemplo.test', 'www.exemplo.test'], hostCanonico: { 'www.exemplo.test': 'exemplo.test' } });
  const u = (s) => norm.normalizarUrl(s, canal);
  assert.equal(u('https://EXEMPLO.test/noticias/27?utm_source=rss&utm_medium=feed&fbclid=abc&gclid=def#comentarios'), 'https://exemplo.test/noticias/27');
  assert.equal(u('https://exemplo.test/?p=2005371&utm_campaign=x'), 'https://exemplo.test/?p=2005371');
  assert.equal(u('https://www.exemplo.test/a/'), 'https://exemplo.test/a/'); // com ou sem "www" é a mesma matéria
  for (const ruim of ['http://exemplo.test/a', 'https://outro.test/a', 'https://exemplo.test.outro.test/a', 'https://usuario:senha@exemplo.test/a',
    'https://exemplo.test:8443/a', 'javascript:alert(1)', '/noticias/27', '', null, `https://exemplo.test/${'a'.repeat(700)}`]) {
    assert.equal(u(ruim), null, String(ruim).slice(0, 40));
  }
});

test('feed: lê RSS (com CDATA, BOM e atom:link) e Atom; HTML de erro e XML sem canal não passam por feed', () => {
  const r = feedMod.lerFeed(`\ufeff<?xml version="1.0"?><!DOCTYPE rss [<!ENTITY x SYSTEM "file:///etc/passwd">]><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
    <atom:link href="https://exemplo.test/rss" rel="self"/>
    <item><atom:link href="https://exemplo.test/errado" rel="self"/><title>Turma &amp; Seção: &quot;tese&quot; &x;</title><link>https://exemplo.test/1</link><guid isPermaLink="false">id-1</guid>
      <pubDate>Wed, 16 Dec 2026 20:12:00 GMT</pubDate><category>Civil</category><category><![CDATA[Processo]]></category></item>
    <item><title><![CDATA[Segunda <b>matéria</b>]]></title><link>https://exemplo.test/2</link></item></channel></rss>`);
  assert.equal(r.formato, 'rss');
  assert.deepEqual(r.itens[0], { titulo: 'Turma & Seção: "tese" &x;', link: 'https://exemplo.test/1', guid: 'id-1', data: 'Wed, 16 Dec 2026 20:12:00 GMT', categorias: ['Civil', 'Processo'] });
  assert.equal(r.itens[1].data, null);
  assert.equal(norm.limparTexto(r.itens[1].titulo), 'Segunda matéria');
  // canal que codifica duas vezes: depois do XML ainda sobra &quot; no título
  assert.equal(norm.limparTexto('  STJ:\u200b  decisão &quot;inédita&quot;\n '), 'STJ: decisão "inédita"');
  assert.equal(norm.limparTexto('<p> </p>'), null);

  const a = feedMod.lerFeed(`<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Entrada</title><link rel="self" href="https://exemplo.test/api/9"/>
    <link rel="alternate" href="https://exemplo.test/9"/><id>tag:exemplo.test,2026:9</id><updated>2026-12-16T12:12:00Z</updated><category term="Tributário"/></entry></feed>`);
  assert.deepEqual(a, { formato: 'atom', itens: [{ titulo: 'Entrada', link: 'https://exemplo.test/9', guid: 'tag:exemplo.test,2026:9', data: '2026-12-16T12:12:00Z', categorias: ['Tributário'] }] });

  for (const [texto, motivo] of [['<!DOCTYPE html><html><body><h1>503 Service Unavailable</h1></body></html>', 'nao_e_feed'], ['<rss version="2.0"></rss>', 'nao_e_feed'],
    ['   ', 'vazio'], ['isto não é XML', 'nao_e_feed'], ['<rss><channel><item><title>x</title', 'xml_invalido']]) {
    assert.throws(() => feedMod.lerFeed(texto), (e) => e instanceof feedMod.ErroFeed && e.motivo === motivo, texto.slice(0, 30));
  }
});

test('cadastro: só canais oficiais ligados de início; Migalhas e ConJur dependem de NOTICIAS_CANAIS', () => {
  assert.deepEqual(cat.canaisLigados({}).map((c) => c.id), ['stj', 'camara-direito-justica', 'camara-trabalho-previdencia']);
  assert.deepEqual(cat.canaisLigados({ NOTICIAS_CANAIS: 'stj, MIGALHAS' }).map((c) => c.id), ['stj', 'migalhas']);
  for (const c of cat.CANAIS) {
    const u = new URL(c.url);
    assert.equal(u.protocol, 'https:', c.id);
    assert.ok(c.dominios.includes(u.hostname), `${c.id}: o host do endereço está na lista`);
    assert.ok(c.padrao || c.autorizacao, `${c.id}: canal desligado de início diz o que falta`);
    assert.ok(cat.VEICULOS[c.veiculo], `${c.id}: veículo cadastrado`);
  }
  // regras de cada canal de verdade, com item sintético no formato que o canal usa
  const item = (id, i) => norm.normalizarItem({ titulo: 'Título de exemplo', ...i }, cat.canalPorId(id), new Date('2026-12-16T21:00:00Z'));
  assert.equal(item('stj', { link: 'https://www.stj.jus.br/sites/portalp/Paginas/Comunicacao/Noticias/2026/16122026-Exemplo.aspx', data: 'Qua, dez 16 2026 15:49:00' }).artigo.publicadoEm.toISOString(), '2026-12-16T18:49:00.000Z');
  assert.equal(item('camara-direito-justica', { link: 'https://www.camara.leg.br/noticias/1330446-exemplo', data: 'Wed, 16 Dec 2026 20:12:00 GMT' }).artigo.idExterno, '1330446');
  const mig = item('migalhas', { link: 'https://www.migalhas.com.br/quentes/470719/exemplo', guid: 'migalhas-470719', data: 'Wed, 16 Dec 2026 17:02:00 GMT' }).artigo;
  assert.deepEqual([mig.idExterno, mig.publicadoEm.toISOString()], ['470719', '2026-12-16T20:02:00.000Z']);
  const cj = item('conjur', { link: 'https://www.conjur.com.br/2026-dez-16/exemplo/', guid: 'https://conjur.com.br/?p=2005371', data: 'Wed, 16 Dec 2026 20:22:45 +0000', categorias: ['Civil', 'civil', 'Processo'] }).artigo;
  assert.deepEqual([cj.idExterno, cj.url, cj.categorias], ['2005371', 'https://conjur.com.br/2026-dez-16/exemplo/', ['Civil', 'Processo']]);
});

test('espera: dobra a cada falha até 6 horas; Retry-After é respeitado, nunca abaixo do intervalo', () => {
  const H6 = 6 * 3600 * 1000;
  assert.deepEqual([1, 2, 3, 4, 5, 6, 40].map((n) => col.esperaDaFalha(TRIBUNAL, n) / 60000), [30, 60, 120, 240, 360, 360, 360]);
  const agora = new Date('2026-12-16T12:00:00Z');
  assert.equal(col.esperaDoRetryAfter(TRIBUNAL, '3600', agora), 3600000);
  assert.equal(col.esperaDoRetryAfter(TRIBUNAL, '5', agora), 15 * 60000);
  assert.equal(col.esperaDoRetryAfter(TRIBUNAL, 'Wed, 16 Dec 2026 13:00:00 GMT', agora), 3600000);
  assert.equal(col.esperaDoRetryAfter(TRIBUNAL, '999999', agora), H6);
  assert.equal(col.esperaDoRetryAfter(TRIBUNAL, null, agora), 15 * 60000);
});

// ---------- coleta ----------
test('coleta: grava só os campos do índice; repetir três vezes não duplica; o resumo não leva texto da matéria', async () => {
  const v = veiculoFalso();
  const xml = rss([
    { titulo: 'Turma discute quais documentos podem comprovar atividade rural', link: 'https://noticias.exemplo.test/27-turma-discute?utm_source=rss#topo', data: rfc(30), categorias: ['Previdenciário'] },
    { titulo: 'Seção fixa tese sobre prazo', link: 'https://noticias.exemplo.test/28-secao-fixa-tese', data: rfc(90) },
  ]);
  v.responder(TRIBUNAL, resposta200(xml, { etag: '"v1"', modificado: 'Wed, 16 Dec 2026 19:53:09 GMT' }));
  const r1 = await coletarUm(TRIBUNAL, v);
  assert.deepEqual([r1.resultado, r1.itens, r1.novos, r1.atualizados, r1.iguais], ['coletado', 2, 2, 0, 0]);
  const gravados = await artigos();
  assert.deepEqual(gravados.map((a) => [a.veiculo, a.url, a.id_externo, a.titulo, a.categorias, a.situacao]), [
    ['tribunal-teste', 'https://noticias.exemplo.test/27-turma-discute', '27', 'Turma discute quais documentos podem comprovar atividade rural', ['Previdenciário'], 'publicado'],
    ['tribunal-teste', 'https://noticias.exemplo.test/28-secao-fixa-tese', '28', 'Seção fixa tese sobre prazo', [], 'publicado'],
  ]);
  assert.ok(Math.abs(new Date(gravados[0].publicado_em) - (Date.now() - 30 * 60000)) < 2000, 'a data é a da fonte, não a da coleta');
  const tudo = JSON.stringify(await banco().query('SELECT * FROM noticias_artigos').then((x) => x.rows));
  for (const proibido of ['CORPO-DA-MATERIA', 'Resumo que não', 'rastreador', '<script', 'utm_']) assert.ok(!tudo.includes(proibido), proibido);
  assert.ok(!JSON.stringify(r1).includes('Turma') && !JSON.stringify(r1).includes('exemplo.test'), 'resumo sem título nem endereço');

  // mais duas rodadas com a mesma resposta: os validadores HTTP da primeira vão no pedido, e nada duplica
  for (const _ of [2, 3]) {
    await naHora();
    const r = await coletarUm(TRIBUNAL, v);
    assert.deepEqual([r.resultado, r.novos, r.atualizados, r.iguais], ['coletado', 0, 0, 2]);
  }
  assert.deepEqual(v.pedidos.map((p) => [p.etag, p.modificado]), [[null, null], ['"v1"', 'Wed, 16 Dec 2026 19:53:09 GMT'], ['"v1"', 'Wed, 16 Dec 2026 19:53:09 GMT']]);
  assert.equal((await artigos()).length, 2);
  assert.equal((await um('SELECT count(*)::int AS n FROM noticias_origens')).n, 2);
  // fora de hora, a rodada nem consulta o veículo
  assert.equal((await coletarUm(TRIBUNAL, v)).resultado, 'pulado');
  assert.equal(v.pedidos.length, 3);
});

test('coleta: duas execuções ao mesmo tempo não coletam o mesmo canal, e a que perdeu a reserva não grava', async () => {
  const v = veiculoFalso();
  const xml = rss([{ titulo: 'Decisão publicada', link: 'https://noticias.exemplo.test/31-decisao', data: rfc(10) }]);
  v.responder(TRIBUNAL, async () => { await new Promise((ok) => setTimeout(ok, 150)); return resposta200(xml); });
  await col.registrarCanais([TRIBUNAL]);
  const [a, b] = await Promise.all([col.coletarCanal(TRIBUNAL, { buscar: v.buscar }), col.coletarCanal(TRIBUNAL, { buscar: v.buscar })]);
  assert.deepEqual([a.resultado, b.resultado].sort(), ['coletado', 'pulado']);
  assert.equal(v.pedidos.length, 1, 'só uma consulta ao veículo');
  assert.equal((await artigos()).length, 1);

  // a reserva vence no meio da consulta e outra execução assume o canal: a primeira não grava nem mexe na situação
  await banco().query('DELETE FROM noticias_artigos');
  await naHora();
  v.responder(TRIBUNAL, async () => {
    await banco().query(`UPDATE noticias_canais SET reserva_id = 'outra-execucao', reserva_ate = now() + interval '2 minutes' WHERE id = $1`, [TRIBUNAL.id]);
    return resposta200(xml, { etag: '"novo"' });
  });
  assert.equal((await col.coletarCanal(TRIBUNAL, { buscar: v.buscar })).resultado, 'reserva_perdida');
  assert.equal((await artigos()).length, 0);
  const c = await canalNoBanco(TRIBUNAL);
  assert.deepEqual([c.reserva_id, c.etag], ['outra-execucao', null]);
  // reserva de execução que morreu: passado o prazo, o canal volta a ser coletado
  await banco().query(`UPDATE noticias_canais SET reserva_ate = now() - interval '1 second', proxima_em = now()`);
  v.responder(TRIBUNAL, resposta200(xml));
  assert.equal((await col.coletarCanal(TRIBUNAL, { buscar: v.buscar })).resultado, 'coletado');
});

test('correção: título novo e endereço novo com o mesmo identificador continuam sendo o mesmo artigo, com a data original', async () => {
  const v = veiculoFalso();
  v.responder(TRIBUNAL, resposta200(rss([{ titulo: 'Comissao aprova proposta', link: 'https://noticias.exemplo.test/40-comissao-aprova-proposta', data: rfc(120) }])));
  await coletarUm(TRIBUNAL, v);
  const [antes] = await artigos();
  // a fonte corrige o título (e, com ele, o endereço) e mexe na data
  await naHora();
  v.responder(TRIBUNAL, resposta200(rss([{ titulo: 'Comissão aprova proposta sobre comunicação eletrônica', link: 'https://noticias.exemplo.test/40-comissao-aprova-proposta-sobre-comunicacao', data: rfc(5) }])));
  const r = await coletarUm(TRIBUNAL, v);
  assert.deepEqual([r.novos, r.atualizados], [0, 1]);
  const depois = await artigos();
  assert.equal(depois.length, 1);
  assert.deepEqual([depois[0].id, depois[0].publicado_em], [antes.id, antes.publicado_em]);
  assert.deepEqual([depois[0].titulo, depois[0].url], ['Comissão aprova proposta sobre comunicação eletrônica', 'https://noticias.exemplo.test/40-comissao-aprova-proposta-sobre-comunicacao']);

  // canal sem identificador estável: a correção de título pelo mesmo endereço também não duplica
  v.responder(SEM_ID, resposta200(rss([{ titulo: 'Titulo com erro', link: 'https://noticias.exemplo.test/materia-a', data: rfc(60) }])));
  await coletarUm(SEM_ID, v);
  await naHora();
  v.responder(SEM_ID, resposta200(rss([{ titulo: 'Título corrigido', link: 'https://noticias.exemplo.test/materia-a', data: rfc(60) }])));
  assert.equal((await coletarUm(SEM_ID, v)).atualizados, 1);
  assert.deepEqual((await artigos()).filter((a) => a.veiculo === 'portal-teste').map((a) => a.titulo), ['Título corrigido']);
});

test('dois canais do mesmo veículo: a matéria que sai nos dois é um artigo só, com as duas origens', async () => {
  const v = veiculoFalso();
  const comum = { titulo: 'Câmara aprova projeto', link: 'https://noticias.exemplo.test/50-camara-aprova-projeto', data: rfc(45) };
  v.responder(AGENCIA_A, resposta200(rss([comum, { titulo: 'Só no canal A', link: 'https://noticias.exemplo.test/51-so-no-a', data: rfc(50) }])));
  v.responder(AGENCIA_B, resposta200(rss([comum])));
  const res = await col.coletar({ canais: [AGENCIA_A, AGENCIA_B], buscar: v.buscar });
  assert.deepEqual(res.canais.map((c) => [c.canal, c.novos, c.iguais]), [['teste-agencia-a', 2, 0], ['teste-agencia-b', 0, 1]]);
  assert.equal((await artigos()).length, 2);
  const origens = (await banco().query(`SELECT a.id_externo, array_agg(o.canal_id ORDER BY o.canal_id) AS canais FROM noticias_origens o JOIN noticias_artigos a ON a.id = o.artigo_id GROUP BY 1 ORDER BY 1`)).rows;
  assert.deepEqual(origens, [{ id_externo: '50', canais: ['teste-agencia-a', 'teste-agencia-b'] }, { id_externo: '51', canais: ['teste-agencia-a'] }]);
  // o mesmo endereço em OUTRO veículo é outra matéria (a unicidade é por veículo)
  v.responder(TRIBUNAL, resposta200(rss([comum])));
  assert.equal((await coletarUm(TRIBUNAL, v)).novos, 1);
});

test('item inválido é descartado um a um; o resumo traz só motivo e quantidade, e os válidos entram', async () => {
  const v = veiculoFalso();
  v.responder(TRIBUNAL, resposta200(rss([
    { titulo: 'Matéria boa', link: 'https://noticias.exemplo.test/60-boa', data: rfc(20) },
    { titulo: 'Sem data', link: 'https://noticias.exemplo.test/61-sem-data' },
    { titulo: 'Data sem fuso', link: 'https://noticias.exemplo.test/62-sem-fuso', data: 'Wed, 16 Dec 2026 20:12:00' },
    { titulo: '   ', link: 'https://noticias.exemplo.test/63-sem-titulo', data: rfc(20) },
    { link: 'https://noticias.exemplo.test/64-sem-titulo', data: rfc(20) },
    { titulo: 'Link de fora', link: 'https://anuncio.exemplo.test/65-fora', data: rfc(20) },
    { titulo: 'Link sem https', link: 'http://noticias.exemplo.test/66-http', data: rfc(20) },
    { titulo: 'Publicada amanhã', link: 'https://noticias.exemplo.test/67-futuro', data: rfc(-24 * 60) },
    { titulo: 'Adiantada, dentro da tolerância', link: 'https://noticias.exemplo.test/68-tolerada', data: rfc(-5) },
    { titulo: 'Velha demais', link: 'https://noticias.exemplo.test/69-velha', data: rfc(45 * 24 * 60) },
  ])));
  const r = await coletarUm(TRIBUNAL, v);
  assert.equal(r.resultado, 'coletado');
  assert.deepEqual(r.descartados, { sem_data: 2, sem_titulo: 2, link_invalido: 2, data_futura: 1, antigo: 1 });
  assert.deepEqual((await artigos()).map((a) => a.id_externo), ['60', '68']);
});

test('XML quebrado e HTML com status 200 contam como falha: o que estava guardado fica, e o canal é reagendado', async () => {
  const v = veiculoFalso();
  v.responder(TRIBUNAL, resposta200(rss([{ titulo: 'Matéria guardada', link: 'https://noticias.exemplo.test/70-guardada', data: rfc(20) }]), { etag: '"bom"' }));
  await coletarUm(TRIBUNAL, v);
  await naHora();
  v.responder(TRIBUNAL, resposta200('<!DOCTYPE html><html><body>Erro 502</body></html>', { etag: '"pagina-de-erro"', tipo: 'text/html' }));
  const r = await coletarUm(TRIBUNAL, v);
  assert.deepEqual([r.resultado, r.erro], ['falha', 'nao_e_feed']);
  let c = await canalNoBanco(TRIBUNAL);
  assert.deepEqual([c.falhas, c.erro, c.etag, c.reserva_id], [1, 'nao_e_feed', '"bom"', null], 'os validadores HTTP não avançam na falha');
  assert.ok(c.espera_s > 29 * 60 && c.espera_s < 34 * 60, `primeira falha: ~30 min (${c.espera_s})`);
  await naHora();
  v.responder(TRIBUNAL, resposta200('<rss><channel><item><title>cortado</title', { etag: '"cortado"' }));
  assert.equal((await coletarUm(TRIBUNAL, v)).erro, 'xml_invalido');
  c = await canalNoBanco(TRIBUNAL);
  assert.ok(c.falhas === 2 && c.espera_s > 59 * 60 && c.espera_s < 67 * 60, `segunda falha: ~60 min (${c.espera_s})`);
  assert.deepEqual((await artigos()).map((a) => a.titulo), ['Matéria guardada']);
  // voltou ao normal: zera as falhas
  await naHora();
  v.responder(TRIBUNAL, resposta200(rss([{ titulo: 'Matéria guardada', link: 'https://noticias.exemplo.test/70-guardada', data: rfc(20) }]), { etag: '"bom-2"' }));
  await coletarUm(TRIBUNAL, v);
  c = await canalNoBanco(TRIBUNAL);
  assert.deepEqual([c.falhas, c.erro, c.etag], [0, null, '"bom-2"']);
});

test('304 conta como consulta bem-sucedida e mantém tudo; 429 respeita o Retry-After', async () => {
  const v = veiculoFalso();
  v.responder(TRIBUNAL, resposta200(rss([{ titulo: 'Única matéria', link: 'https://noticias.exemplo.test/80-unica', data: rfc(20) }]), { etag: '"v1"' }));
  await coletarUm(TRIBUNAL, v);
  await banco().query(`UPDATE noticias_canais SET verificado_em = now() - interval '2 hours', proxima_em = now()`);
  v.responder(TRIBUNAL, semCorpo(304));
  const r = await coletarUm(TRIBUNAL, v);
  assert.deepEqual([r.resultado, r.status], ['sem_mudanca', 304]);
  let c = await canalNoBanco(TRIBUNAL);
  assert.ok(Date.now() - new Date(c.verificado_em) < 5000, 'a verificação é de agora');
  assert.ok(c.espera_s > 14 * 60 && c.espera_s <= 15 * 60);
  assert.deepEqual([c.etag, c.falhas, (await artigos()).length], ['"v1"', 0, 1]);

  await naHora();
  v.responder(TRIBUNAL, semCorpo(429, { tentarEm: '7200' }));
  const lim = await coletarUm(TRIBUNAL, v);
  assert.deepEqual([lim.resultado, lim.erro], ['falha', 'limite_do_veiculo']);
  c = await canalNoBanco(TRIBUNAL);
  assert.ok(c.espera_s > 119 * 60 && c.espera_s < 133 * 60, `espera o que o veículo pediu (${c.espera_s})`);
  assert.equal((await artigos()).length, 1);
});

test('canal fora do ar não afeta os outros; 403 suspende o canal até alguém reativar', async () => {
  const v = veiculoFalso();
  v.responder(TRIBUNAL, new rede.ErroRede('tempo', 'O canal não respondeu a tempo.'));
  v.responder(AGENCIA_A, resposta200(rss([{ titulo: 'Agência no ar', link: 'https://noticias.exemplo.test/90-no-ar', data: rfc(20) }])));
  v.responder(SEM_ID, semCorpo(500));
  const res = await col.coletar({ canais: [TRIBUNAL, AGENCIA_A, SEM_ID], buscar: v.buscar });
  assert.deepEqual(res.canais.map((c) => [c.canal, c.resultado, c.erro]), [['teste-tribunal', 'falha', 'tempo'], ['teste-agencia-a', 'coletado', undefined], ['teste-sem-id', 'falha', 'http_500']]);
  assert.equal((await artigos()).length, 1);

  await naHora();
  v.responder(TRIBUNAL, semCorpo(403));
  assert.deepEqual([(await coletarUm(TRIBUNAL, v)).resultado, (await canalNoBanco(TRIBUNAL)).situacao], ['suspenso', 'suspenso']);
  await naHora();
  const antes = v.pedidos.length;
  assert.equal((await coletarUm(TRIBUNAL, v, { forcar: true })).resultado, 'pulado', 'suspenso não é consultado nem à força');
  assert.equal(v.pedidos.length, antes);
  assert.equal(await col.reativarCanal(TRIBUNAL.id), true);
  assert.equal(await col.reativarCanal(TRIBUNAL.id), false);
  v.responder(TRIBUNAL, resposta200(rss([])));
  assert.equal((await coletarUm(TRIBUNAL, v)).resultado, 'coletado');
});

test('canal que tinha matérias e volta vazio (ou com tudo inválido): conserva o que havia e sinaliza a anomalia', async () => {
  const v = veiculoFalso();
  const item = { titulo: 'Matéria que saiu do RSS', link: 'https://noticias.exemplo.test/100-saiu', data: rfc(20) };
  // canal novo e ainda vazio não é anomalia
  v.responder(AGENCIA_B, resposta200(rss([]), { etag: '"vazio"' }));
  assert.equal((await coletarUm(AGENCIA_B, v)).anomalia, null);
  assert.equal((await canalNoBanco(AGENCIA_B)).etag, '"vazio"');

  v.responder(TRIBUNAL, resposta200(rss([item]), { etag: '"cheio"' }));
  await coletarUm(TRIBUNAL, v);
  await naHora();
  v.responder(TRIBUNAL, resposta200(rss([]), { etag: '"vazio"' }));
  assert.equal((await coletarUm(TRIBUNAL, v)).anomalia, 'sem_itens');
  let c = await canalNoBanco(TRIBUNAL);
  assert.deepEqual([c.anomalia, c.etag, c.falhas], ['sem_itens', '"cheio"', 0], 'o validador não avança: a próxima consulta baixa de novo');
  assert.deepEqual((await artigos()).filter((a) => a.veiculo === 'tribunal-teste').map((a) => a.titulo), ['Matéria que saiu do RSS'], 'não apaga só porque saiu do RSS');
  // o veículo mudou o formato da data: todos os itens caem, e isso também aparece
  await naHora();
  v.responder(TRIBUNAL, resposta200(rss([{ ...item, data: '16/12/2026 17:02' }])));
  const r = await coletarUm(TRIBUNAL, v);
  assert.deepEqual([r.anomalia, r.descartados], ['sem_itens_validos', { sem_data: 1 }]);
  // voltou: a anomalia some
  await naHora();
  v.responder(TRIBUNAL, resposta200(rss([item]), { etag: '"cheio-2"' }));
  await coletarUm(TRIBUNAL, v);
  c = await canalNoBanco(TRIBUNAL);
  assert.deepEqual([c.anomalia, c.etag], [null, '"cheio-2"']);
});

test('matéria retirada sai do ar e não volta na coleta seguinte, nem com outro título; dá para barrar pelo endereço', async () => {
  const v = veiculoFalso();
  const itens = [
    { titulo: 'Matéria a retirar', link: 'https://noticias.exemplo.test/110-a-retirar', data: rfc(20) },
    { titulo: 'Matéria que fica', link: 'https://noticias.exemplo.test/111-fica', data: rfc(25) },
  ];
  v.responder(TRIBUNAL, resposta200(rss(itens)));
  await coletarUm(TRIBUNAL, v);
  const alvo = (await artigos()).find((a) => a.id_externo === '110');
  assert.equal(await col.retirarArtigo(alvo.id), true);
  // barrada antes de ser coletada, pelo endereço (com rastreador e tudo)
  assert.equal(await col.retirarArtigo('https://noticias.exemplo.test/112-nunca-coletada?utm_source=x', { canais: [TRIBUNAL] }), true);
  assert.equal(await col.retirarArtigo('https://site-fora-do-cadastro.test/1', { canais: [TRIBUNAL] }), false);
  assert.equal(await col.retirarArtigo(999999), false);

  await naHora();
  v.responder(TRIBUNAL, resposta200(rss([{ ...itens[0], titulo: 'Matéria a retirar (atualizada)', link: 'https://noticias.exemplo.test/110-a-retirar-atualizada' }, itens[1],
    { titulo: 'Nunca coletada', link: 'https://noticias.exemplo.test/112-nunca-coletada', data: rfc(5) }])));
  const r = await coletarUm(TRIBUNAL, v);
  assert.deepEqual([r.novos, r.atualizados, r.iguais, r.retirados], [0, 0, 1, 2]);
  const depois = await artigos();
  assert.deepEqual(depois.filter((a) => a.situacao === 'publicado').map((a) => a.titulo), ['Matéria que fica']);
  assert.deepEqual(depois.filter((a) => a.situacao === 'retirado').map((a) => a.titulo), ['', ''], 'a marca de retirada não guarda o título');
  assert.equal((await um('SELECT count(*)::int AS n FROM noticias_origens')).n, 1);
});

test('chaves que apontam para matérias diferentes: nenhuma é alterada, e o conflito aparece no resumo', async () => {
  const v = veiculoFalso();
  v.responder(TRIBUNAL, resposta200(rss([
    { titulo: 'Matéria A', link: 'https://noticias.exemplo.test/120-materia-a', data: rfc(20) },
    { titulo: 'Matéria B', link: 'https://noticias.exemplo.test/121-materia-b', data: rfc(25) },
  ])));
  await coletarUm(TRIBUNAL, v);
  // um item diz ser a matéria 120 (pelo identificador), mas com o endereço que é da 121
  const troca = canalDe(TRIBUNAL.id, TRIBUNAL.veiculo, { idExterno: () => '120' });
  await naHora();
  v.responder(troca, resposta200(rss([{ titulo: 'Item confuso', link: 'https://noticias.exemplo.test/121-materia-b', data: rfc(5) }])));
  const r = await coletarUm(troca, v);
  assert.deepEqual([r.conflitos, r.novos, r.atualizados], [1, 0, 0]);
  assert.deepEqual((await artigos()).map((a) => [a.id_externo, a.titulo, a.url]), [
    ['120', 'Matéria A', 'https://noticias.exemplo.test/120-materia-a'], ['121', 'Matéria B', 'https://noticias.exemplo.test/121-materia-b']]);
});

test('retenção: sai o que passou de 30 dias; situação: canal sem novidade não é canal atrasado', async () => {
  const v = veiculoFalso();
  v.responder(TRIBUNAL, resposta200(rss([{ titulo: 'Recente', link: 'https://noticias.exemplo.test/130-recente', data: rfc(20) }])));
  await coletarUm(TRIBUNAL, v, { limpar: false });
  await banco().query(`INSERT INTO noticias_artigos (veiculo, url, titulo, publicado_em) VALUES ('tribunal-teste', 'https://noticias.exemplo.test/131-vencida', 'Vencida', now() - interval '31 days'),
    ('tribunal-teste', 'https://noticias.exemplo.test/132-quase', 'Quase vencendo', now() - interval '29 days')`);
  await banco().query(`INSERT INTO noticias_artigos (veiculo, url, titulo, publicado_em, situacao, atualizado_em) VALUES
    ('tribunal-teste', 'https://noticias.exemplo.test/133-retirada', '', now() - interval '60 days', 'retirado', now() - interval '60 days')`);
  assert.equal(await col.limparVencidas(), 1);
  assert.deepEqual((await artigos()).map((a) => a.titulo).sort(), ['', 'Quase vencendo', 'Recente'], 'a marca de retirada dura mais que a matéria');

  // sem publicação nova há dias, mas consultado agora há pouco: em dia. Sem consulta bem-sucedida há 3 intervalos: atrasado.
  await banco().query(`UPDATE noticias_canais SET publicado_em = now() - interval '5 days'`);
  const ligados = [TRIBUNAL];
  const sit = async () => (await col.situacaoDosCanais({ ligados: cat.CANAIS.filter((c) => c.id === 'stj') })).find((c) => c.id === 'stj');
  assert.deepEqual([(await sit()).atrasado, (await sit()).verificado_em], [true, null], 'canal ligado que nunca foi consultado');
  await col.registrarCanais([cat.canalPorId('stj')]);
  await banco().query(`UPDATE noticias_canais SET verificado_em = now() - interval '40 minutes' WHERE id = 'stj'`);
  assert.equal((await sit()).atrasado, false);
  await banco().query(`UPDATE noticias_canais SET verificado_em = now() - interval '50 minutes' WHERE id = 'stj'`);
  assert.equal((await sit()).atrasado, true);
  assert.equal((await col.situacaoDosCanais({ ligados })).find((c) => c.id === 'migalhas').ligado, false);
});

// ---------- consulta (servidor local) ----------
test('consulta: descompacta, segue no máximo dois saltos dentro dos domínios do canal e corta o que passa do tamanho ou do prazo', async () => {
  const canal = (caminho, extra = {}) => canalDe('teste-local', 'local-teste', { url: `http://127.0.0.1:${portaLocal}${caminho}`, dominios: ['127.0.0.1'], ...extra });
  const motivo = async (c, opcoes = {}) => rede.buscarCanal(c, { inseguro: true, ...opcoes }).then(() => 'passou', (e) => (e instanceof rede.ErroRede ? e.motivo : `outro: ${e.message}`));

  const r = await rede.buscarCanal(canal('/feed'), { inseguro: true });
  assert.deepEqual([r.status, r.etag, r.tipo], [200, '"v1"', 'application/rss+xml; charset=utf-8']);
  assert.equal(feedMod.lerFeed(rede.decodificar(r.corpo, r.tipo)).itens[0].titulo, 'Matéria do servidor local');
  assert.deepEqual([(await rede.buscarCanal(canal('/feed'), { inseguro: true, etag: '"v1"' })).status, (await rede.buscarCanal(canal('/um-salto'), { inseguro: true })).status], [304, 200]);

  assert.equal(await motivo(canal('/para-fora')), 'dominio_fora_da_lista', 'redirecionamento para host fora da lista do canal');
  assert.equal(await motivo(canal('/voltas')), 'redirecionamentos');
  assert.equal(await motivo(canal('/grande'), { limite: 1000 }), 'grande_demais');
  assert.equal(await motivo(canal('/bomba'), { limite: 100 * 1024 }), 'grande_demais', 'o teto vale para o corpo já descomprimido');
  assert.equal(await motivo(canal('/lento'), { tempoMs: 300 }), 'tempo');
  assert.equal((await rede.buscarCanal(canal('/nao-existe'), { inseguro: true })).status, 404);

  // fora do modo de teste: só https, só host da lista, nunca endereço interno
  const serio = (url, dominios) => rede.buscarCanal({ ...canal('/feed'), url, dominios }, { tempoMs: 3000 }).then(() => 'passou', (e) => e.motivo);
  assert.equal(await serio(`http://127.0.0.1:${portaLocal}/feed`, ['127.0.0.1']), 'endereco_invalido');
  assert.equal(await serio(`https://127.0.0.1:${portaLocal}/feed`, ['127.0.0.1']), 'endereco_invalido', 'porta fora do padrão');
  assert.equal(await serio('https://outro.exemplo.test/feed', ['noticias.exemplo.test']), 'dominio_fora_da_lista');
  assert.equal(await serio('https://localhost/feed', ['localhost']), 'endereco_interno');

  // codificação declarada pelo canal
  const latin1 = Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><rss><channel><item><title>Seção e Câmara</title></item></channel></rss>', 'latin1');
  assert.equal(feedMod.lerFeed(rede.decodificar(latin1, 'text/xml')).itens[0].titulo, 'Seção e Câmara');
  assert.equal(feedMod.lerFeed(rede.decodificar(latin1, 'text/xml; charset=iso-8859-1')).itens[0].titulo, 'Seção e Câmara');
});
