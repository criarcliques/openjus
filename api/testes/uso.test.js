// Medição de uso do piloto (src/uso.js, docs/medicao.md).
//   - vem desligada: sem USO_MEDIR=1 e USO_CHAVE o painel é avisado, a rota recusa e nada é gravado
//   - só advogado, só com login; token de API não é uso humano
//   - guarda contadores por pessoa e por dia, sob pseudônimo: nenhum id, nome, título ou link chega ao banco
//   - escritório fora do piloto conta o dia ativo, mas não tem como contar uso do bloco
//   - o relatório sai por grupo, conta zero para quem não voltou e separa novos de antigos
// Pessoas e escritórios são inventados.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CHAVE = 'segredo-do-pseudonimo-de-teste-0123456789abcdef';
let pglite, socket, servidor, base, fecharBanco, banco, uso;

before(async () => {
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE rito_app NOLOGIN');
  socket = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await socket.start();
  const porta = socket.server?.address?.().port ?? Number(socket.getServerConn().split(':').pop());
  Object.assign(process.env, {
    CADASTRO_ABERTO: '1',
    DATABASE_URL: `postgres://postgres@127.0.0.1:${porta}/postgres?sslmode=disable`,
    DB_PAPEL: 'rito_app',
    PG_MAX_CONEXOES: '1',
    MONITOR: '0',
    WHATSAPP_PROVEDOR: 'simulador',
    IA_PROVEDOR: 'nenhum',
    RITO_CHAVE_SEGREDOS: 'chave-de-teste-da-medicao-0123456789',
  });
  for (const v of ['USO_MEDIR', 'USO_CHAVE', 'NOTICIAS_PAINEL', 'NOTICIAS_COLETAR', 'DATAJUD_API_KEY']) delete process.env[v];
  const db = await import('../src/db.js');
  fecharBanco = db.fecharBanco;
  banco = db.banco;
  db.abrirBanco();
  const { migrar } = await import('../src/migrar.js');
  await migrar(path.join(AQUI, '..', 'migracoes'));
  uso = await import('../src/uso.js');
  const { criarServidor } = await import('../server.js');
  servidor = criarServidor();
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((ok) => servidor?.close(ok));
  await fecharBanco?.();
  await socket?.stop();
  await pglite?.close();
});

function sessao() {
  let cookie = null;
  return async (metodo, caminho, corpo) => {
    const res = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, corpo: await res.json().catch(() => null), xcache: res.headers.get('x-cache') };
  };
}
const comToken = (token) => async (metodo, caminho, corpo) => {
  const res = await fetch(`${base}${caminho}`, { method: metodo, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: corpo ? JSON.stringify(corpo) : undefined });
  return { status: res.status };
};
const ANA = sessao();     // dona do escritório Alfa (piloto)
const BRUNO = sessao();   // advogado do Alfa
const SEC = sessao();     // secretaria do Alfa: não é medida
const CAIO = sessao();    // advogado do Alfa com cargo personalizado
const BIA = sessao();     // dona do escritório Beta (controle)
const ids = {};
const linhasDeUso = async () => (await banco().query('SELECT * FROM uso_dias ORDER BY pessoa, dia')).rows;
const ligar = () => Object.assign(process.env, { USO_MEDIR: '1', USO_CHAVE: CHAVE });

test('vem desligada: sem a chave e sem o segredo, o painel é avisado, a rota recusa e nada é gravado', async () => {
  assert.equal((await ANA('POST', '/api/auth/cadastro', { escritorio: 'Alfa', nome: 'Ana Dona', email: 'ana@uso.test', senha: 'SenhaForte123' })).status, 201);
  assert.equal((await BIA('POST', '/api/auth/cadastro', { escritorio: 'Beta', nome: 'Bia Dona', email: 'bia@uso.test', senha: 'SenhaForte123' })).status, 201);
  for (const [chave, s, papel] of [['bruno', BRUNO, 'advogado'], ['sec', SEC, 'secretaria'], ['caio', CAIO, 'advogado']]) {
    const r = await ANA('POST', '/api/equipe', { nome: `Pessoa ${chave}`, email: `${chave}@uso.test`, papel });
    assert.equal(r.status, 201, JSON.stringify(r.corpo));
    ids[chave] = r.corpo.usuario.id;
    assert.equal((await s('POST', '/api/auth/entrar', { email: `${chave}@uso.test`, senha: r.corpo.senha_provisoria })).status, 200);
  }
  const eu = (await ANA('GET', '/api/eu')).corpo;
  ids.ana = eu.usuario.id; ids.contaAlfa = eu.conta.id;
  const euBia = (await BIA('GET', '/api/eu')).corpo;
  ids.bia = euBia.usuario.id; ids.contaBeta = euBia.conta.id;

  assert.equal(uso.medicaoLigada({}), false);
  assert.equal(uso.medicaoLigada({ USO_MEDIR: '1' }), false, 'sem o segredo do pseudônimo não mede');
  assert.equal(uso.medicaoLigada({ USO_MEDIR: '1', USO_CHAVE: 'curta' }), false, 'segredo curto não serve');
  assert.equal(uso.medicaoLigada({ USO_CHAVE: CHAVE }), false, 'o segredo sozinho não liga');
  assert.equal(uso.medicaoLigada({ USO_MEDIR: '1', USO_CHAVE: CHAVE }), true);

  assert.equal(eu.recursos.medicao, false);
  assert.equal((await ANA('POST', '/api/uso', { eventos: ['dia'] })).status, 403);
  process.env.USO_MEDIR = '1'; // ligada, mas sem segredo
  assert.equal((await ANA('GET', '/api/eu')).corpo.recursos.medicao, false);
  assert.equal((await ANA('POST', '/api/uso', { eventos: ['dia'] })).status, 403);
  assert.deepEqual(await linhasDeUso(), []);
});

test('ligada: um dia ativo por pessoa, no fuso do escritório, sob pseudônimo e sem nada que identifique', async () => {
  ligar();
  process.env.NOTICIAS_PAINEL = String(ids.contaAlfa);
  assert.equal((await ANA('GET', '/api/eu')).corpo.recursos.medicao, true);
  const { comConta, linha } = await import('../src/db.js');
  const auditados = () => comConta(ids.contaAlfa, async () => (await linha('SELECT count(*)::int AS n FROM auditoria')).n);
  const auditadosAntes = await auditados();

  assert.equal((await ANA('POST', '/api/uso', { eventos: ['dia'], carga_ms: 812.4 })).status, 200);
  assert.equal((await ANA('POST', '/api/uso', { eventos: ['dia'], carga_ms: 4000 })).status, 200, 'repetir não cria outro dia');
  assert.equal(await auditados(), auditadosAntes, 'o envio não vira registro na auditoria do escritório');
  const linhas = await linhasDeUso();
  assert.equal(linhas.length, 1);
  const l = linhas[0];
  assert.equal(l.pessoa, uso.pseudonimo(ids.ana));
  assert.match(l.pessoa, /^[0-9a-f]{32}$/);
  assert.notEqual(l.pessoa, uso.pseudonimo(ids.ana, { USO_CHAVE: `${CHAVE}-outra-instalacao` }), 'outro segredo, outro pseudônimo');
  assert.equal(l.carga_ms, 812, 'vale a primeira medida do dia');
  assert.deepEqual([l.prazos, l.nt_exposto, l.nt_cliques, l.nt_lista, l.nt_filtros, l.nt_coberturas, l.trabalho_ms], [false, false, 0, 0, 0, 0, null]);
  // a tabela não tem onde guardar quem é: só o pseudônimo, o dia e os contadores
  assert.deepEqual(Object.keys(l).sort(), ['carga_ms', 'dia', 'nt_cliques', 'nt_coberturas', 'nt_exposto', 'nt_filtros', 'nt_lista', 'pessoa', 'prazos', 'trabalho_ms']);
  assert.ok(!JSON.stringify(l).includes('uso.test') && !JSON.stringify(l).includes('Ana'));

  // o dia é o do escritório: 01h30 UTC de 17/12 ainda é 16/12 em Brasília e já é 17/12 em Lisboa
  const noInstante = (contaId, usuario, agora) => comConta(contaId, () => uso.rotasUso({ method: 'POST' }, '/api/uso', { eventos: ['dia'] }, usuario, null, { agora }));
  await banco().query('DELETE FROM uso_dias');
  const madrugada = new Date('2026-12-17T01:30:00Z');
  await noInstante(ids.contaAlfa, { id: ids.ana, conta_id: ids.contaAlfa, papel: 'dono' }, madrugada);
  assert.equal((await ANA('PUT', '/api/ajustes', { fuso: 'Europe/Lisbon' })).status, 200);
  await noInstante(ids.contaAlfa, { id: ids.bruno, conta_id: ids.contaAlfa, papel: 'advogado' }, madrugada);
  const dias = (await banco().query('SELECT pessoa, dia::text AS dia FROM uso_dias')).rows;
  assert.equal(dias.find((d) => d.pessoa === uso.pseudonimo(ids.ana)).dia, '2026-12-16');
  assert.equal(dias.find((d) => d.pessoa === uso.pseudonimo(ids.bruno)).dia, '2026-12-17');
  assert.equal((await ANA('PUT', '/api/ajustes', { fuso: 'America/Sao_Paulo' })).status, 200);
  await banco().query('DELETE FROM uso_dias');

});

test('bloco de notícias: contadores somam e param no teto; a primeira medida de tempo fica; campo a mais é recusado', async () => {
  assert.equal((await ANA('POST', '/api/uso', { eventos: ['dia', 'nt_exposto', 'nt_clique', 'nt_clique', 'nt_lista', 'nt_filtro', 'nt_cobertura', 'prazos'], trabalho_ms: 5300 })).status, 200);
  assert.equal((await ANA('POST', '/api/uso', { eventos: ['nt_exposto', 'nt_clique'], trabalho_ms: 900 })).status, 200);
  let [l] = await linhasDeUso();
  assert.deepEqual([l.nt_exposto, l.nt_cliques, l.nt_lista, l.nt_filtros, l.nt_coberturas, l.prazos, l.trabalho_ms], [true, 3, 1, 1, 1, true, 5300]);
  // teto
  for (let i = 0; i < 26; i++) assert.equal((await ANA('POST', '/api/uso', { eventos: Array(40).fill('nt_clique') })).status, 200);
  [l] = await linhasDeUso();
  assert.equal(l.nt_cliques, 999);
  // tempo além do teto é aba esquecida: o dia conta, o tempo não
  assert.equal((await BRUNO('POST', '/api/uso', { eventos: ['dia'], trabalho_ms: 3 * 3600e3, carga_ms: 500000 })).status, 200);
  const b = (await linhasDeUso()).find((x) => x.pessoa === uso.pseudonimo(ids.bruno));
  assert.deepEqual([b.trabalho_ms, b.carga_ms], [null, null]);

  for (const corpo of [{}, { eventos: [] }, { eventos: 'dia' }, { eventos: ['inventado'] }, { eventos: [7] }, { eventos: Array(41).fill('dia') },
    { eventos: ['dia'], carga_ms: -1 }, { eventos: ['dia'], carga_ms: '800' }, { eventos: ['dia'], trabalho_ms: [5] },
    { eventos: ['nt_clique'], titulo: 'STJ fixa tese' }, { eventos: ['nt_clique'], url: 'https://www.stj.jus.br/x' }, { eventos: ['dia'], tela: 'processos' }]) {
    assert.equal((await ANA('POST', '/api/uso', corpo)).status, 400, JSON.stringify(corpo).slice(0, 60));
  }
  assert.equal((await ANA('GET', '/api/uso')).status, 404, 'não há leitura pela API: o relatório é do servidor');
});

test('quem é medido: só advogado com login; cargo personalizado passa; token de API e secretaria não', async () => {
  assert.equal((await SEC('GET', '/api/eu')).corpo.recursos.medicao, false);
  assert.equal((await SEC('POST', '/api/uso', { eventos: ['dia'] })).status, 403);

  const modelos = (await ANA('GET', '/api/cargos')).corpo.modelos;
  const modelo = modelos.find((m) => m.papel_base === 'advogado') || modelos[0];
  const cargo = await ANA('POST', '/api/cargos', modelo);
  assert.equal(cargo.status, 201, JSON.stringify(cargo.corpo));
  assert.equal((await ANA('POST', '/api/cargos/atribuir', { usuario_id: ids.caio, cargo_id: cargo.corpo.cargo.id })).status, 200);
  const euCaio = (await CAIO('GET', '/api/eu')).corpo;
  assert.ok(euCaio.cargo, 'Caio tem cargo personalizado');
  assert.equal(euCaio.recursos.medicao, true, 'o cargo restringe telas, não tira a pessoa da medição');
  assert.equal((await CAIO('POST', '/api/uso', { eventos: ['dia'] })).status, 200, 'a rota tem regra própria: cargo nenhum a bloqueia');

  const escrita = (await ANA('POST', '/api/tokens', { nome: 'Escrita', escopo: 'escrita', dias: 7 })).corpo.token;
  assert.equal((await comToken(escrita)('GET', '/api/eu')).status, 200);
  const antes = (await linhasDeUso()).length;
  assert.equal((await comToken(escrita)('POST', '/api/uso', { eventos: ['dia'] })).status, 403);
  assert.equal((await sessao()('POST', '/api/uso', { eventos: ['dia'] })).status, 401);
  assert.equal((await linhasDeUso()).length, antes);
});

test('controle: escritório fora do piloto conta o dia ativo, mas não o uso do bloco; e o envio não derruba o cache', async () => {
  assert.equal((await BIA('GET', '/api/eu')).corpo.recursos.noticias, false);
  assert.equal((await BIA('POST', '/api/uso', { eventos: ['dia', 'nt_exposto', 'nt_clique', 'nt_lista', 'prazos'] })).status, 200);
  const l = (await linhasDeUso()).find((x) => x.pessoa === uso.pseudonimo(ids.bia));
  assert.deepEqual([l.nt_exposto, l.nt_cliques, l.nt_lista, l.prazos], [false, 0, 0, true]);

  // /api/ajustes fica em cache; registrar uso não é uma escrita nos dados do escritório
  await BIA('GET', '/api/ajustes');
  assert.equal((await BIA('GET', '/api/ajustes')).xcache, 'HIT');
  assert.equal((await BIA('POST', '/api/uso', { eventos: ['dia'] })).status, 200);
  assert.equal((await BIA('GET', '/api/ajustes')).xcache, 'HIT', 'o cache continua valendo depois do envio');
  assert.equal((await BIA('PUT', '/api/ajustes', { fuso: 'America/Sao_Paulo' })).status, 200);
  assert.notEqual((await BIA('GET', '/api/ajustes')).xcache, 'HIT', 'uma escrita de verdade continua derrubando');
});

test('relatório: por grupo, com zero para quem não voltou, novos separados, e nada por pessoa', async () => {
  await banco().query('DELETE FROM uso_dias');
  // Alfa (piloto): Ana, Bruno e Caio. Beta (controle): Bia. Piloto começa em 04/01/2027.
  await banco().query(`UPDATE usuarios SET criado_em = '2026-11-01 10:00:00' WHERE id = ANY($1)`, [[ids.ana, ids.bruno, ids.bia]]);
  await banco().query(`UPDATE usuarios SET criado_em = '2027-01-06 10:00:00' WHERE id = $1`, [ids.caio]); // chegou no meio do piloto
  const dia = (pessoa, data, extra = {}) => banco().query(
    `INSERT INTO uso_dias (pessoa, dia, carga_ms, trabalho_ms, prazos, nt_exposto, nt_cliques, nt_lista) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [uso.pseudonimo(pessoa), data, extra.carga ?? null, extra.trabalho ?? null, extra.prazos ?? false, extra.exposto ?? false, extra.cliques ?? 0, extra.lista ?? 0]);
  // antes: Ana 2 dias na primeira semana e 2 na segunda; Bruno nada; Bia 3 e 3
  for (const d of ['2026-12-21', '2026-12-22', '2026-12-28', '2026-12-29']) await dia(ids.ana, d, { carga: 1000, trabalho: 4000 });
  for (const d of ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-28', '2026-12-29', '2026-12-30']) await dia(ids.bia, d, { carga: 1100, trabalho: 5000, prazos: true });
  // piloto, semana 0: Ana 4 dias (clicou em 2), Bruno 1 dia (viu e não clicou), Bia 3
  await dia(ids.ana, '2027-01-04', { exposto: true, cliques: 2, lista: 1, carga: 1200, trabalho: 6000, prazos: true });
  await dia(ids.ana, '2027-01-05', { exposto: true, cliques: 1, carga: 1300, trabalho: 3000 });
  await dia(ids.ana, '2027-01-06', { exposto: true });
  await dia(ids.ana, '2027-01-07');
  await dia(ids.bruno, '2027-01-08', { exposto: true, carga: 900 });
  for (const d of ['2027-01-04', '2027-01-05', '2027-01-06']) await dia(ids.bia, d, { carga: 1100, trabalho: 5000 });
  // linha de alguém que não existe mais (usuário apagado): não entra em grupo nenhum
  await banco().query(`INSERT INTO uso_dias (pessoa, dia, nt_cliques) VALUES ($1, '2027-01-05', 50)`, ['f'.repeat(32)]);

  const r = await uso.relatorioDeUso({ pilotoDesde: '2027-01-04', semanasAntes: 2, semanas: 2, hoje: new Date('2027-01-12T12:00:00Z') });
  assert.deepEqual(r.grupos, { piloto: { escritorios: 1, pessoas: 3 }, controle: { escritorios: 1, pessoas: 1 } });
  assert.deepEqual(r.semanas.map((s) => [s.semana, s.de, s.ate, s.fase, s.completa]), [
    [-2, '2026-12-21', '2026-12-27', 'antes', true], [-1, '2026-12-28', '2027-01-03', 'antes', true],
    [0, '2027-01-04', '2027-01-10', 'piloto', true], [1, '2027-01-11', '2027-01-17', 'piloto', false]]);
  const [a2, a1, p0, p1] = r.semanas;
  // antes: dois elegíveis no piloto (Caio ainda não existia); Bruno entra com zero
  assert.deepEqual([a2.piloto.pessoas, a2.piloto.dias_ativos_media, a1.piloto.dias_ativos_media], [2, 1, 1]);
  assert.equal(a2.piloto.voltaram_pct, 50);
  assert.deepEqual([a2.controle.pessoas, a2.controle.dias_ativos_media], [1, 3]);
  assert.equal(a2.controle.operacao.dias_com_prazos_pct, 100);
  // piloto, semana 0: Ana 4 + Bruno 1 + Caio 0 = 5 dias em 3 pessoas
  assert.deepEqual([p0.piloto.pessoas, p0.piloto.dias_ativos_media], [3, 1.67]);
  assert.deepEqual([p0.piloto.antigos.pessoas, p0.piloto.antigos.dias_ativos_media], [2, 2.5]);
  assert.deepEqual([p0.piloto.novos.pessoas, p0.piloto.novos.dias_ativos_media], [1, 0]);
  assert.deepEqual(p0.piloto.bloco, { expostas: 2, abriram_fonte_pct: 50, repetiram_pct: 50, cliques: 3, listas: 1, filtros: 0, coberturas: 0 });
  assert.deepEqual(p0.piloto.operacao, { carga_ms_mediana: 1200, trabalho_ms_mediana: 4500, dias_com_prazos_pct: 20 });
  assert.deepEqual([p0.controle.dias_ativos_media, p0.controle.bloco.expostas, p0.controle.bloco.abriram_fonte_pct], [3, 0, null]);
  assert.deepEqual([p1.piloto.dias_ativos_media, p1.controle.dias_ativos_media], [0, 0]);
  // variação: piloto 1 → 1,67 (+0,67); controle 3 → 3 (0). A semana em andamento fica de fora.
  assert.deepEqual(r.variacao_dias_ativos, { piloto: 0.67, controle: 0, diferenca: 0.67 });
  assert.ok(r.avisos.some((x) => /exploratório/.test(x)) && r.avisos.some((x) => /em andamento/.test(x)));
  // o relatório não carrega pseudônimo, id, nome nem e-mail
  const texto = JSON.stringify(r);
  for (const proibido of [uso.pseudonimo(ids.ana), 'uso.test', 'Ana', '"pessoa"', '"conta"', '"id"']) assert.ok(!texto.includes(proibido), proibido);

  // sem a chave certa as linhas não levam a ninguém: todo mundo aparece com zero
  const semChave = await uso.relatorioDeUso({ pilotoDesde: '2027-01-04', semanas: 1, hoje: new Date('2027-01-12T12:00:00Z'), env: { ...process.env, USO_CHAVE: 'x'.repeat(40) } });
  assert.deepEqual(semChave.semanas.map((s) => [s.piloto.dias_ativos_media, s.controle.dias_ativos_media]), [[0, 0], [0, 0], [0, 0]]);
  // sem grupo de controle, o relatório avisa
  const todos = await uso.relatorioDeUso({ pilotoDesde: '2027-01-04', semanas: 1, hoje: new Date('2027-01-12T12:00:00Z'), env: { ...process.env, NOTICIAS_PAINEL: 'todos' } });
  assert.ok(todos.avisos.some((x) => /grupo de controle/.test(x)));
  await assert.rejects(uso.relatorioDeUso({ pilotoDesde: '04/01/2027' }), /AAAA-MM-DD/);
  await assert.rejects(uso.relatorioDeUso({ pilotoDesde: '2027-01-04', env: {} }), /USO_CHAVE/);
});

test('retenção e fim do piloto: o que passa de 180 dias sai sozinho; apagar leva tudo', async () => {
  await banco().query('DELETE FROM uso_dias');
  await banco().query(`INSERT INTO uso_dias (pessoa, dia) VALUES ($1, current_date - 181), ($1, current_date - 179), ($1, current_date)`, [uso.pseudonimo(ids.ana)]);
  const { comConta } = await import('../src/db.js');
  assert.equal(await comConta(ids.contaAlfa, () => uso.limparUsoVencido({ forcar: true })), 1);
  assert.equal((await linhasDeUso()).length, 2);
  assert.equal(await uso.apagarUso(), 2);
  assert.deepEqual(await linhasDeUso(), []);
  // desligar para de registrar na hora, sem apagar o que existe
  assert.equal((await ANA('POST', '/api/uso', { eventos: ['dia'] })).status, 200);
  delete process.env.USO_MEDIR;
  assert.equal((await ANA('GET', '/api/eu')).corpo.recursos.medicao, false);
  assert.equal((await ANA('POST', '/api/uso', { eventos: ['dia'] })).status, 403);
  assert.equal((await linhasDeUso()).length, 1);
});
