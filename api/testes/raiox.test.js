// Testes do Raio-X da carteira: motor de cálculo, varredura do DJEN por OAB, junção de sócios, travas e trilha.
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
  docsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openjus-raiox-test-'));
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE rito_app NOLOGIN');
  socket = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await socket.start();
  const porta = socket.server?.address?.().port ?? Number(socket.getServerConn().split(':').pop());
  Object.assign(process.env, {
    CADASTRO_ABERTO: '1',
    DATABASE_URL: `postgres://postgres@127.0.0.1:${porta}/postgres?sslmode=disable`,
    DB_PAPEL: 'rito_app', PG_MAX_CONEXOES: '1', DOCS_PASTA: docsDir, MONITOR: '0', RAIOX_VARREDURA: '0', WHATSAPP_PROVEDOR: 'simulador', IA_PROVEDOR: 'nenhum',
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

let A, B, contaA, donoA;
async function escritorios() {
  if (A) return;
  const a = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Alfa', nome: 'Marina Alfa', email: 'marina@alfa.test', senha: 'SenhaForte123', oab: '000001/SP' } });
  assert.equal(a.status, 201);
  A = a.cookie; contaA = a.dados.conta.id; donoA = a.dados.usuario.id;
  const b = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Beta', nome: 'Carlos Beta', email: 'carlos@beta.test', senha: 'SenhaForte123' } });
  assert.equal(b.status, 201);
  B = b.cookie;
}


test('Motor: leitura de matéria, réu e fase; nota, ritmo e potencial', async () => {
  const M = await import('../src/raiox-motor.js');
  assert.equal(M.lerMateria({ classe: 'Ação Trabalhista - Rito Ordinário', tribunal: 'TRT2' }), 'trab');
  assert.equal(M.lerMateria({ classe: 'Procedimento Comum Cível', partes: [{ nome: 'INSS', polo: 'P' }] }), 'prev');
  assert.equal(M.lerMateria({ classe: 'Procedimento Comum Cível' }), 'civ');
  assert.equal(M.lerReu('Banco Exemplo S.A.'), 'corp');
  assert.equal(M.lerReu('Município de Olinda'), 'pub');
  assert.equal(M.lerReu('Padaria Estrela Ltda'), 'pme');
  assert.equal(M.lerReu('Fábrica X em Recuperação Judicial'), 'rj');
  assert.equal(M.lerReu('José da Silva'), 'pf');
  assert.equal(M.lerReu(null), 'nd');
  assert.equal(M.lerFase({ classe: 'Cumprimento de Sentença' }), 'cumpr');
  assert.equal(M.lerFase({ classe: 'Procedimento Comum Cível', sinais: { cumprimento: true } }), 'cumpr');
  assert.equal(M.lerFase({ classe: 'Apelação Cível' }), 'rec');
  assert.equal(M.lerFase({ classe: 'Procedimento Comum Cível', sinais: { requisitorio: true } }), 'req');
  assert.equal(M.lerFase({ classe: 'Procedimento Comum Cível' }), 'conh');

  const base = { materia: 'civ', reu: 'corp', polo: 'ativo', valor_causa: 100000 };
  const conh = M.pontuarProcesso({ ...base, fase: 'conh' });
  const cumpr = M.pontuarProcesso({ ...base, fase: 'cumpr' });
  assert.ok(cumpr.score > conh.score);
  assert.ok(cumpr.lastro > conh.lastro * 3); // cumprimento de sentença libera bem mais que conhecimento
  assert.equal(cumpr.origem_valor, 'valor_causa');
  // honorários: 100.000 × 0,45 × (20% + 10%) = 13.500; lastro = 13.500 × 45% × nota
  assert.equal(Math.round(cumpr.hNom), 13500);
  assert.equal(Math.round(cumpr.lastro), Math.round(13500 * 0.45 * cumpr.score / 1000));
  // contrato cadastrado manda no percentual; sem valor, entra pela mediana com desconto
  assert.equal(Math.round(M.pontuarProcesso({ ...base, fase: 'cumpr', percentual_contrato: 30 }).hNom), 18000);
  const semValor = M.pontuarProcesso({ ...base, fase: 'cumpr', valor_causa: 0 });
  assert.equal(semValor.origem_valor, 'estimado');
  assert.equal(Math.round(semValor.hNom), Math.round(60000 * 0.45 * 0.30 * 0.5));
  assert.ok(M.pontuarProcesso({ ...base, fase: 'cumpr', parado: true }).score < cumpr.score);
  assert.ok(M.pontuarProcesso({ ...base, fase: 'cumpr', reu: 'rj' }).score < cumpr.score * 0.5);

  // ritmo: 24 meses, do mais antigo ao atual
  const agora = new Date('2027-01-15T12:00:00Z');
  const serie = M.ajuizamentosPorMes(['2027-01-03', '2027-01-20', '2026-12-10', '2025-02-01', '2025-01-31', null], agora);
  assert.equal(serie.length, 24);
  assert.equal(serie[23], 2); assert.equal(serie[22], 1); assert.equal(serie[0], 1);
  const forte = M.ritmo(Array.from({ length: 24 }, () => 8));
  const fraco = M.ritmo(Array.from({ length: 24 }, (_, i) => (i % 6 === 0 ? 1 : 0)));
  assert.ok(forte.score > fraco.score + 300);
  assert.equal(Math.round(forte.media_mensal), 8);

  const procs = Array.from({ length: 10 }, (_, i) => ({ ...base, fase: i < 4 ? 'cumpr' : 'conh', reu_nome: `Réu ${i % 5}` }));
  const cart = M.pontuarCarteira(procs, procs.map(() => '2026-11-10'), { agora });
  assert.equal(cart.n, 10);
  assert.ok(cart.score > 300 && cart.score <= 1000);
  assert.ok(cart.potencial > 0 && cart.potencial % 500 === 0);
  assert.ok(cart.potencial <= cart.lastro_bruto);
  // carteira vazia não inventa limite
  assert.equal(M.pontuarCarteira([], []).potencial, 0);
  // trava de concentração: um processo gigante não leva o potencial sozinho
  const conc = M.pontuarCarteira([...procs, { ...base, fase: 'cumpr', valor_causa: 50000000, reu_nome: 'Gigante' }], []);
  assert.ok(conc.lastro < conc.lastro_bruto * 0.6);
  // o ritmo de novas ações pesa no score
  const comRitmo = M.pontuarCarteira(procs, Array.from({ length: 24 }, (_, i) => `202${i < 12 ? 5 : 6}-${String((i % 12) + 1).padStart(2, '0')}-10`).flatMap((d) => Array(6).fill(d)), { agora: new Date('2026-12-20T12:00:00Z') });
  const semRitmo = M.pontuarCarteira(procs, [], { agora });
  assert.ok(comRitmo.score > semRitmo.score);
});

test('Leitura: resultado de sentença, taxa de êxito medida e valores de documento', async () => {
  const L = await import('../src/raiox-leitura.js');
  const sent = (texto, tipo = 'Sentença') => L.resultadoDe({ tipo_documento: tipo, texto });
  assert.equal(sent('Ante o exposto, JULGO PROCEDENTE o pedido para condenar o réu.'), 'procedente');
  assert.equal(sent('Isto posto, julgo parcialmente procedentes os pedidos.'), 'parcial');
  assert.equal(sent('Julgo procedente em parte o pedido.'), 'parcial');
  assert.equal(sent('Diante disso, julgo IMPROCEDENTE o pedido inicial.'), 'improcedente');
  assert.equal(sent('Homologo por sentença o acordo celebrado entre as partes.'), 'acordo');
  assert.equal(sent('Julgo extinto o processo, sem resolução do mérito, na forma do art. 485.'), 'extinto');
  // relatório fala em pedido procedente, mas o dispositivo (no fim) manda
  assert.equal(sent('O autor pede que se julgue procedente a ação. Decido. Ante o exposto, julgo improcedente o pedido.'), 'improcedente');
  assert.equal(sent('Intime-se a parte para réplica.', 'Despacho'), null);
  assert.equal(sent('Nego provimento ao recurso.', 'Acórdão'), null);

  const e = L.medirExito([{ resultado: 'procedente' }, { resultado: 'parcial' }, { resultado: 'acordo' }, { resultado: 'improcedente' }, { resultado: 'extinto' }, { resultado: null },
    { resultado: 'improcedente', polo: 'passivo' }]);
  assert.equal(e.decididas, 5); // a extinção sem mérito não entra
  assert.equal(e.favoraveis, 4); // três do autor e a improcedência com o escritório na defesa
  assert.equal(e.taxa_medida, 0.8);
  assert.equal(e.taxa_usada, Math.round(((4 + 6) / 15) * 1000) / 1000); // puxada para 60% enquanto há poucas sentenças
  const semNada = L.medirExito([]);
  assert.equal(semNada.taxa_medida, null);
  assert.equal(semNada.taxa_usada, 0.6);
  const muitas = L.medirExito(Array.from({ length: 200 }, (_, i) => ({ resultado: i < 180 ? 'procedente' : 'improcedente' })));
  assert.ok(Math.abs(muitas.taxa_usada - 0.9) < 0.02); // com volume, vale a medida

  const doc = L.lerValoresDoTexto(`CUMPRIMENTO DE SENTENÇA. Processo 0000404-34.2022.8.17.0001. Dá-se à causa o valor de R$ 40.000,00.
    Intime-se o executado para pagar o valor total do débito, que perfaz R$ 85.000,00 (oitenta e cinco mil reais), no prazo do art. 523 do CPC.
    Fixo os honorários advocatícios de sucumbência em 10% sobre o valor da condenação. Custas de R$ 312,45.`);
  assert.equal(doc.tipo, 'cumprimento');
  assert.equal(doc.sugestao.condenacao_centavos, 8500000);
  assert.equal(doc.sugestao.valor_causa_centavos, 4000000);
  assert.equal(doc.sugestao.sucumbencia_pct, 10);
  assert.ok(doc.candidatos.every((c) => c.trecho.length > 20));
  const s2 = L.lerValoresDoTexto('SENTENÇA. Ante o exposto, julgo procedente o pedido e condeno a ré ao pagamento de indenização por danos morais no valor de R$ 12.000,00.');
  assert.equal(s2.tipo, 'sentenca');
  assert.equal(s2.sugestao.condenacao_centavos, 1200000);
  assert.deepEqual(L.lerValoresDoTexto('Texto sem valor algum.').candidatos, []);
});

// DJEN de mentira: devolve comunicações conforme a OAB pedida
function djenFalso(porOab) {
  return async (url) => {
    const u = new URL(String(url));
    const itens = porOab[`${u.searchParams.get('numeroOab')}/${u.searchParams.get('ufOab')}`] || [];
    const ini = u.searchParams.get('dataDisponibilizacaoInicio'), fim = u.searchParams.get('dataDisponibilizacaoFim');
    const dentro = itens.filter((i) => (!ini || i.data_disponibilizacao >= ini) && (!fim || i.data_disponibilizacao <= fim));
    const pagina = Number(u.searchParams.get('pagina') || 1);
    return new Response(JSON.stringify({ status: 'success', count: dentro.length, items: pagina === 1 ? dentro : [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}
let seq = 9000;
const com = (numero, data, extra = {}) => ({ id: ++seq, numero_processo: numero.replace(/\D/g, ''), numeroprocessocommascara: numero, siglaTribunal: 'TJPE', tipoComunicacao: 'Intimação', tipoDocumento: 'Despacho',
  nomeOrgao: '3ª Vara Cível', nomeClasse: 'Procedimento Comum Cível', data_disponibilizacao: data, texto: 'Intime-se.', ativo: true,
  destinatarios: [{ nome: 'Cliente Um', polo: 'A' }, { nome: 'Banco Exemplo S.A.', polo: 'P' }],
  destinatarioadvogados: [{ advogado: { nome: 'MARINA ALFA', numero_oab: '1', uf_oab: 'SP' } }], ...extra });

test('Raio-X: varredura por OAB, junção de sócios, travas e trilha', async () => {
  await escritorios();
  const { varrerOab, sinaisDe } = await import('../src/raiox.js');
  assert.deepEqual(sinaisDe({ nome_classe: 'Procedimento Comum', tipo_documento: 'Despacho', texto: 'Intime-se o executado para pagar, na forma do art. 523 do CPC.' }).cumprimento, true);
  assert.equal(sinaisDe({ nome_classe: 'x', tipo_documento: 'Despacho', texto: 'Expeça-se carta precatória.' }).requisitorio, false);
  assert.equal(sinaisDe({ nome_classe: 'x', tipo_documento: 'Decisão', texto: 'Expeça-se requisição de pequeno valor em favor do autor.' }).requisitorio, true);

  const agora = new Date();
  const d = (n) => new Date(agora.getTime() - n * 86400000).toISOString().slice(0, 10);
  const ano = agora.getUTCFullYear();
  const djen = djenFalso({
    '1/SP': [
      com(`0000101-11.${ano}.8.17.0001`, d(5), { tipoComunicacao: 'Lista de distribuição' }),
      com(`0000101-11.${ano}.8.17.0001`, d(2)),
      com('0000202-22.2021.8.17.0001', d(40), { nomeClasse: 'Cumprimento de sentença', texto: 'Intime-se o executado (art. 523).' }),
      com('0000303-33.2020.8.17.0001', d(200), { tipoDocumento: 'Acórdão', nomeClasse: 'Apelação Cível' }),
      com('0000202-22.2021.8.17.0001', d(300), { tipoDocumento: 'Sentença', texto: 'Ante o exposto, julgo procedente o pedido e condeno o réu.' }),
      com(`0000101-11.${ano}.8.17.0001`, d(1), { tipoDocumento: 'Sentença', texto: 'Isto posto, julgo improcedente o pedido.' }),
      com('0000832-35.2018.4.01.3202', d(10), { siglaTribunal: 'TRF1', destinatarios: [{ nome: 'Cliente Dois', polo: 'A' }, { nome: 'INSS', polo: 'P' }] }),
    ],
    '777/PE': [
      com('0000404-34.2022.8.17.0001', d(15), { nomeClasse: 'Cumprimento de sentença', destinatarioadvogados: [{ advogado: { nome: 'SOCIO BETA', numero_oab: '777', uf_oab: 'PE' } }] }),
      com('0000202-22.2021.8.17.0001', d(41)), // o mesmo processo aparece para os dois sócios: conta uma vez
    ],
  });

  // tela inicial: sugere a OAB do cadastro (000001/SP)
  let t = await req('GET', '/api/raio-x', { cookie: A });
  assert.equal(t.status, 200, JSON.stringify(t.dados));
  assert.equal(t.dados.oabs.length, 0);
  assert.deepEqual(t.dados.sugestoes.map((s) => `${s.numero}/${s.uf}`), ['1/SP']);

  // o escritório B não recebe como sugestão a OAB de alguém do escritório A
  assert.deepEqual((await req('GET', '/api/raio-x', { cookie: B })).dados.sugestoes, []);
  // inclui a própria OAB e a de um sócio (o responsável pode)
  const o1 = await req('POST', '/api/raio-x/oabs', { cookie: A, corpo: { oab: '000001/SP' } });
  assert.equal(o1.status, 201, JSON.stringify(o1.dados));
  assert.equal(o1.dados.oab.usuario_id, donoA);
  const o2 = await req('POST', '/api/raio-x/oabs', { cookie: A, corpo: { numero: '777', uf: 'PE' } });
  assert.equal(o2.status, 201);
  assert.equal(o2.dados.oab.usuario_id, null);
  assert.equal((await req('POST', '/api/raio-x/oabs', { cookie: A, corpo: { oab: '1/SP' } })).status, 409);
  assert.equal((await req('POST', '/api/raio-x/oabs', { cookie: A, corpo: { oab: 'abc' } })).status, 400);
  // a mesma OAB não entra no Raio-X de outro escritório
  const roubo = await req('POST', '/api/raio-x/oabs', { cookie: B, corpo: { numero: '777', uf: 'PE' } });
  assert.equal(roubo.status, 409);
  assert.match(roubo.dados.erro, /outro escritório/);

  // varredura (com o DJEN de mentira)
  const v1 = await varrerOab(contaA, o1.dados.oab.id, { fetchFn: djen });
  assert.equal(v1.ok, true, JSON.stringify(v1));
  assert.equal(v1.processos, 4);
  assert.equal(v1.titular, 'MARINA ALFA');
  const v2 = await varrerOab(contaA, o2.dados.oab.id, { fetchFn: djen });
  assert.equal(v2.processos, 2);

  // um processo cadastrado no escritório, com valor e contrato: entra com dado real e não duplica com o DJEN
  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Cliente Dois' } })).dados.cliente;
  const proc = await req('POST', '/api/processos', { cookie: A, corpo: { numero_cnj: '0000832-35.2018.4.01.3202', cliente_ids: [cli.id] } });
  assert.equal(proc.status, 201, JSON.stringify(proc.dados));
  await db.comConta(contaA, () => db.query(`UPDATE processos SET valor_causa = 200000, classe = 'Cumprimento de Sentença contra a Fazenda Pública', data_ajuizamento = $2 WHERE id = $1`, [proc.dados.processo.id, d(400)]));

  const r = await req('GET', '/api/raio-x/resultado', { cookie: A });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.equal(r.dados.n, 5); // 4 + 2 − 1 repetido entre sócios; o cadastrado já estava entre os 4
  assert.equal(r.dados.cadastrados, 1);
  assert.equal(r.dados.so_djen, 4);
  assert.equal(r.dados.oabs.length, 2);
  const por = Object.fromEntries(r.dados.processos.map((p) => [p.numero_cnj, p]));
  const cadastrado = por['0000832-35.2018.4.01.3202'];
  assert.equal(cadastrado.origem, 'cadastrado');
  assert.equal(cadastrado.fase, 'cumpr');
  assert.equal(cadastrado.materia, 'prev');
  assert.equal(cadastrado.reu, 'pub');
  assert.equal(cadastrado.origem_valor, 'valor_causa');
  assert.equal(por['0000202-22.2021.8.17.0001'].fase, 'cumpr');
  assert.deepEqual(por['0000202-22.2021.8.17.0001'].oabs.sort(), ['1/SP', '777/PE']);
  assert.equal(por['0000303-33.2020.8.17.0001'].fase, 'rec');
  assert.equal(por['0000303-33.2020.8.17.0001'].parado, true);
  assert.equal(por[`0000101-11.${ano}.8.17.0001`].fase, 'conh');
  assert.equal(por[`0000101-11.${ano}.8.17.0001`].reu, 'corp');
  assert.equal(por['0000404-34.2022.8.17.0001'].origem_valor, 'estimado');
  assert.ok(r.dados.score > 0 && r.dados.potencial_centavos > 0);
  assert.equal(r.dados.sem_valor, 4);
  assert.equal(r.dados.ritmo.serie.length, 24);
  assert.equal(r.dados.ritmo.serie.reduce((s, x) => s + x, 0), 2); // a distribuição deste ano e o ajuizamento do cadastrado
  assert.ok(r.dados.avisos.some((a) => /Simulação sem compromisso/.test(a)));
  assert.ok(!JSON.stringify(r.dados).toLowerCase().includes('pré-aprovado'));
  // taxa de êxito medida: uma procedente e uma improcedente lidas no DJEN
  assert.equal(r.dados.exito.decididas, 2);
  assert.equal(r.dados.exito.favoraveis, 1);
  assert.equal(r.dados.exito.taxa_medida, 0.5);
  assert.equal(r.dados.exito.taxa_usada, Math.round(((1 + 6) / 12) * 1000) / 1000);
  assert.equal(r.dados.fatores.exito, Math.round(1000 * r.dados.exito.taxa_usada));
  assert.equal(por['0000202-22.2021.8.17.0001'].resultado, 'procedente');
  assert.equal(por[`0000101-11.${ano}.8.17.0001`].resultado, 'improcedente');
  assert.ok(por[`0000101-11.${ano}.8.17.0001`].p_exito <= 0.15); // sentença contrária derruba a chance daquele processo
  assert.ok(r.dados.avisos.some((a) => /medida em 2 sentenças/.test(a)));

  // documento: PDF do cumprimento de sentença troca a estimativa pelo valor real
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const pg = pdf.addPage([595, 842]);
  const fonte = await pdf.embedFont(StandardFonts.Helvetica);
  ['CUMPRIMENTO DE SENTENCA - Processo 0000404-34.2022.8.17.0001', 'Intime-se o executado para pagar o valor total do debito, que perfaz R$ 85.000,00,', 'no prazo do art. 523 do CPC, sob pena de multa.',
    'Fixo os honorarios advocaticios de sucumbencia em 10% sobre o valor da condenacao.', 'Texto de preenchimento para o documento ter corpo suficiente para a leitura automatica do sistema.',
    'Mais uma linha de preenchimento, sem valores, apenas para compor o texto do documento de teste.'].forEach((l, i) => pg.drawText(l, { x: 40, y: 780 - i * 22, size: 11, font: fonte }));
  const b64 = Buffer.from(await pdf.save()).toString('base64');
  const antes = por['0000404-34.2022.8.17.0001'];
  const an = await req('POST', '/api/raio-x/documentos/analisar', { cookie: A, corpo: { numero_cnj: '0000404-34.2022.8.17.0001', arquivo: { nome: 'cumprimento.pdf', base64: b64 } } });
  assert.equal(an.status, 200, JSON.stringify(an.dados));
  assert.equal(an.dados.tipo, 'cumprimento');
  assert.equal(an.dados.sugestao.condenacao_centavos, 8500000);
  assert.equal(an.dados.sugestao.sucumbencia_pct, 10);
  assert.equal(an.dados.cita_o_processo, true);
  // analisar não grava nada
  assert.equal((await db.comConta(contaA, () => db.linhas('SELECT 1 FROM raiox_valores'))).length, 0);
  assert.equal((await req('POST', '/api/raio-x/documentos/analisar', { cookie: A, corpo: { numero_cnj: '0000404-34.2022.8.17.0001', arquivo: { nome: 'x.pdf', base64: Buffer.from('não é pdf').toString('base64') } } })).status, 400);
  const pv = await req('PUT', '/api/raio-x/valores', { cookie: A, corpo: { numero_cnj: '0000404-34.2022.8.17.0001', condenacao_centavos: 8500000, sucumbencia_pct: 10, arquivo_nome: 'cumprimento.pdf', trechos: [an.dados.candidatos[0].trecho] } });
  assert.equal(pv.status, 200, JSON.stringify(pv.dados));
  assert.equal(pv.dados.valores.fonte, 'documento');
  assert.equal((await req('PUT', '/api/raio-x/valores', { cookie: A, corpo: { numero_cnj: '0000404-34.2022.8.17.0001' } })).status, 400);
  const r2 = await req('GET', '/api/raio-x/resultado', { cookie: A });
  const depois = r2.dados.processos.find((p) => p.numero_cnj === '0000404-34.2022.8.17.0001');
  assert.equal(depois.origem_valor, 'documento');
  assert.equal(depois.honorarios_centavos, 2550000); // 85.000 × (20% contratuais + 10% de sucumbência)
  assert.ok(depois.lastro_centavos > antes.lastro_centavos * 3);
  assert.equal(r2.dados.sem_valor, r.dados.sem_valor - 1);
  // o outro escritório não enxerga o valor confirmado
  assert.equal((await db.comConta((await db.foraDoContexto(() => db.banco().query(`SELECT conta_id FROM usuarios WHERE email = 'carlos@beta.test'`))).rows[0].conta_id, () => db.linhas('SELECT 1 FROM raiox_valores'))).length, 0);


  // só a OAB do sócio
  const so2 = await req('GET', `/api/raio-x/resultado?oabs=${o2.dados.oab.id}`, { cookie: A });
  assert.equal(so2.dados.oabs.length, 1);
  assert.equal(so2.dados.so_djen, 2);

  // trilha: cada Raio-X fica registrado e não se apaga
  const trilha = await db.comConta(contaA, () => db.linhas('SELECT oabs, processos FROM raiox_consultas ORDER BY id'));
  assert.equal(trilha.length, 3);
  assert.deepEqual(trilha[0].oabs, ['1/SP', '777/PE']);
  await assert.rejects(db.comConta(contaA, () => db.query('DELETE FROM raiox_consultas')), /somente inclusão/);

  // outro escritório não vê nada disso
  const rb = await req('GET', '/api/raio-x/resultado', { cookie: B });
  assert.equal(rb.dados.n, 0);
  assert.equal(rb.dados.potencial_centavos, 0);

  // remover libera a OAB para o dono de verdade, mas continua contando no teto de quem removeu
  assert.equal((await req('DELETE', `/api/raio-x/oabs/${o2.dados.oab.id}`, { cookie: A, corpo: {} })).status, 200);
  assert.equal((await req('GET', '/api/raio-x', { cookie: A })).dados.usadas, 2);
  assert.equal((await req('POST', '/api/raio-x/oabs', { cookie: B, corpo: { numero: '777', uf: 'PE' } })).status, 201);
  // teto de OABs por escritório
  for (const n of ['801', '802', '803']) assert.equal((await req('POST', '/api/raio-x/oabs', { cookie: A, corpo: { numero: n, uf: 'PE' } })).status, 201);
  const cheio = await req('POST', '/api/raio-x/oabs', { cookie: A, corpo: { numero: '804', uf: 'PE' } });
  assert.equal(cheio.status, 409);
  assert.match(cheio.dados.erro, /já usou/);
});
