// Testes das Ferramentas de PDF ("Dividir por tipo"): regras por palavras-chave, leitura da resposta da IA e rotas.
// Os textos imitam o começo de cada página de um pacote de documentos de cliente; os dados são inventados.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { tipoDaPagina, agrupar, separarPorRegras, nomear, interpretarSeparacao, separarDocumentos, TIPOS, MAX_PAGINAS } from '../src/pdf-tipos.js';

const PROCURACAO_1 = 'PROCURAÇÃO AD JUDICIA ET EXTRA\nOUTORGANTE: MARIA EXEMPLO DA SILVA, brasileira, aposentada, CPF 111.444.777-35, residente na Rua das Flores, 10.\nOUTORGADO: Dr. Fulano de Tal, OAB/PE 00.000';
const PROCURACAO_2 = 'podendo propor ações, transigir, desistir, receber e dar quitação, firmar compromissos.\nRecife, 10 de dezembro de 2026.\n______________________\nMaria Exemplo da Silva';
const RG_FRENTE = 'REPÚBLICA FEDERATIVA DO BRASIL\nESTADO DE PERNAMBUCO\nSECRETARIA DE DEFESA SOCIAL\nINSTITUTO DE IDENTIFICAÇÃO TAVARES BURIL\nCARTEIRA DE IDENTIDADE';
const RG_VERSO = 'VÁLIDA EM TODO O TERRITÓRIO NACIONAL\nREGISTRO GERAL 1.234.567 DATA DE EXPEDIÇÃO 01/02/2010\nNOME MARIA EXEMPLO DA SILVA\nFILIAÇÃO JOSE DA SILVA\nNATURALIDADE RECIFE PE';
const CONTA_LUZ = 'NEOENERGIA PERNAMBUCO\nNota Fiscal / Conta de Energia Elétrica\nUNIDADE CONSUMIDORA 0001234567\nConsumo kWh 152 Leitura atual 10/11/2026 Vencimento 20/12/2026';
const CONTRATO_HON = 'CONTRATO DE PRESTAÇÃO DE SERVIÇOS ADVOCATÍCIOS\nCONTRATANTE: MARIA EXEMPLO DA SILVA\nCONTRATADO: Escritório Exemplo Advocacia\nCLÁUSULA PRIMEIRA - DO OBJETO';
const PETICAO = 'EXCELENTÍSSIMO SENHOR DOUTOR JUIZ FEDERAL DA 1ª VARA DA SEÇÃO JUDICIÁRIA DE PERNAMBUCO\nMARIA EXEMPLO DA SILVA vem, respeitosamente, propor AÇÃO PREVIDENCIÁRIA\nDOS FATOS';

test('Regras: cada página do pacote comum cai no tipo certo', () => {
  assert.deepEqual(tipoDaPagina(PROCURACAO_1), { tipo: 'procuracao', inicia: true });
  assert.equal(tipoDaPagina(PROCURACAO_2).tipo, null); // segunda folha: só assinatura, sem vocabulário
  assert.equal(tipoDaPagina(RG_FRENTE).tipo, 'identidade');
  assert.equal(tipoDaPagina(RG_VERSO).tipo, 'identidade');
  assert.equal(tipoDaPagina(CONTA_LUZ).tipo, 'comprovante_residencia');
  assert.equal(tipoDaPagina(CONTRATO_HON).tipo, 'contrato_honorarios'); // o específico ganha do "contrato" genérico
  assert.equal(tipoDaPagina(PETICAO).tipo, 'peticao');
  assert.equal(tipoDaPagina('CNIS - Cadastro Nacional de Informações Sociais\nExtrato Previdenciário\nNIT: 1').tipo, 'cnis');
  assert.equal(tipoDaPagina('DECLARAÇÃO DE HIPOSSUFICIÊNCIA\nDeclaro, para fins de justiça gratuita, que não posso arcar com as custas').tipo, 'declaracao_hipossuficiencia');
  assert.equal(tipoDaPagina('OFÍCIO REQUISITÓRIO Nº 123/2026\nPrecatório de natureza alimentar. Ente devedor: União').tipo, 'precatorio');
  // OCR sem acento e em caixa baixa continua valendo; página vazia ou com ruído não ganha tipo
  assert.equal(tipoDaPagina('procuracao\noutorgante: joao exemplo').tipo, 'procuracao');
  assert.deepEqual(tipoDaPagina('   '), { tipo: null, inicia: false });
  assert.equal(tipoDaPagina('lorem ipsum dolor sit amet consectetur').tipo, null);
});

test('Regras: páginas viram documentos (continuação, frente e verso, dois títulos seguidos)', () => {
  const docs = separarPorRegras([PROCURACAO_1, PROCURACAO_2, RG_FRENTE, RG_VERSO, CONTA_LUZ, CONTRATO_HON, PROCURACAO_2]);
  assert.deepEqual(docs, [
    { tipo: 'procuracao', pagina_inicio: 1, pagina_fim: 2 },
    { tipo: 'identidade', pagina_inicio: 3, pagina_fim: 4 }, // frente e verso ficam juntos
    { tipo: 'comprovante_residencia', pagina_inicio: 5, pagina_fim: 5 },
    { tipo: 'contrato_honorarios', pagina_inicio: 6, pagina_fim: 7 },
  ]);
  // duas procurações seguidas (cada uma com o título no topo) são dois documentos
  assert.equal(separarPorRegras([PROCURACAO_1, PROCURACAO_1]).length, 2);
  // começo sem texto reconhecível vira "outro" até aparecer um documento
  assert.deepEqual(agrupar([{ tipo: null }, { tipo: null }, { tipo: 'cnis', inicia: true }]), [
    { tipo: 'outro', pagina_inicio: 1, pagina_fim: 2 }, { tipo: 'cnis', pagina_inicio: 3, pagina_fim: 3 }]);
});

test('Nomes dos arquivos: numerados na ordem, com sufixo quando o tipo repete', () => {
  const n = nomear([{ tipo: 'procuracao', pagina_inicio: 1, pagina_fim: 2 }, { tipo: 'identidade', pagina_inicio: 3, pagina_fim: 3 },
    { tipo: 'identidade', pagina_inicio: 4, pagina_fim: 4 }, { tipo: 'inventado', pagina_inicio: 5, pagina_fim: 5 }]);
  assert.deepEqual(n.map((d) => d.nome_arquivo), ['01_procuracao.pdf', '02_identidade.pdf', '03_identidade_2.pdf', '04_outro.pdf']);
  assert.equal(n[0].rotulo, 'Procuração');
  assert.equal(n[3].tipo, 'outro');
  // os ids viram nome de arquivo: só minúsculas e sublinhado
  for (const t of TIPOS) assert.match(t.id, /^[a-z_]+$/);
});

test('Resposta da IA: só vale se cobrir todas as páginas, em ordem, com tipos do catálogo', () => {
  const ok = '<think>hmm</think> Aqui está: {"documentos":[{"tipo":"procuracao","pagina_inicio":1,"pagina_fim":2},{"tipo":"tipo_que_nao_existe","pagina_inicio":3,"pagina_fim":3}]} pronto';
  assert.deepEqual(interpretarSeparacao(ok, 3), [
    { tipo: 'procuracao', pagina_inicio: 1, pagina_fim: 2 }, { tipo: 'outro', pagina_inicio: 3, pagina_fim: 3 }]);
  const doc = (ini, fim) => ({ tipo: 'contrato', pagina_inicio: ini, pagina_fim: fim });
  const j = (lista) => JSON.stringify({ documentos: lista });
  assert.equal(interpretarSeparacao(j([doc(1, 2)]), 3), null); // faltou a página 3
  assert.equal(interpretarSeparacao(j([doc(1, 2), doc(2, 3)]), 3), null); // repetiu a 2
  assert.equal(interpretarSeparacao(j([doc(1, 1), doc(3, 3)]), 3), null); // pulou a 2
  assert.equal(interpretarSeparacao(j([doc(2, 3), doc(1, 1)]), 3), null); // fora de ordem
  assert.equal(interpretarSeparacao(j([doc(1, 4)]), 3), null); // página que não existe
  assert.equal(interpretarSeparacao(j([doc(1, 1.5), doc(2, 3)]), 3), null);
  assert.equal(interpretarSeparacao('não sei', 3), null);
  assert.equal(interpretarSeparacao('{"documentos": "nenhum"}', 3), null);
  assert.equal(interpretarSeparacao(null, 3), null);
});

test('Com IA: dados pessoais saem como marcadores; resposta ruim cai nas regras', async () => {
  const textos = [PROCURACAO_1, PROCURACAO_2, CONTA_LUZ];
  let visto = null;
  const boa = async ({ sistema, usuario }) => { visto = { sistema, usuario }; return '{"documentos":[{"tipo":"procuracao","pagina_inicio":1,"pagina_fim":2},{"tipo":"comprovante_residencia","pagina_inicio":3,"pagina_fim":3}]}'; };
  const r = await separarDocumentos(textos, { cfg: { provedor: 'ollama' }, gerar: boa });
  assert.equal(r.origem, 'ia');
  assert.deepEqual(r.documentos.map((d) => [d.nome_arquivo, d.pagina_inicio, d.pagina_fim]), [['01_procuracao.pdf', 1, 2], ['02_comprovante_residencia.pdf', 3, 3]]);
  assert.ok(!visto.usuario.includes('111.444.777-35'), 'o CPF não pode ir para a IA');
  assert.match(visto.usuario, /\[CPF_1\]/);
  assert.match(visto.usuario, /\[1\] PROCURAÇÃO/);
  assert.match(visto.usuario, /Sugestão por palavras-chave/);

  const ruim = await separarDocumentos(textos, { cfg: { provedor: 'ollama' }, gerar: async () => '{"documentos":[{"tipo":"procuracao","pagina_inicio":1,"pagina_fim":9}]}' });
  assert.equal(ruim.origem, 'regras');
  assert.equal(ruim.documentos.length, 2);
  const fora = await separarDocumentos(textos, { cfg: { provedor: 'ollama' }, gerar: async () => null }); // IA fora do ar
  assert.equal(fora.origem, 'regras');

  // sem IA configurada, ou PDF grande demais para o pedido: a IA nem é chamada
  let chamadas = 0;
  const conta = async () => { chamadas += 1; return null; };
  await separarDocumentos(textos, { cfg: null, gerar: conta });
  await separarDocumentos(textos, { cfg: { provedor: 'nenhum' }, gerar: conta });
  await separarDocumentos(Array.from({ length: 81 }, () => PETICAO), { cfg: { provedor: 'ollama' }, gerar: conta });
  await separarDocumentos(['', '  '], { cfg: { provedor: 'ollama' }, gerar: conta }); // escaneado sem OCR: nada para a IA ler
  assert.equal(chamadas, 0);
  assert.equal((await separarDocumentos(['', PETICAO], { cfg: null })).sem_texto, 1);
});

// ---------------------------------------------------------------- rotas ----------------------------------------------------------------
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
  docsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openjus-pdf-test-'));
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

test('Rotas: catálogo, separação sem IA, validação e exigência de login', async () => {
  const a = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Alfa', nome: 'Marina Alfa', email: 'marina@alfa.test', senha: 'SenhaForte123', oab: '000001/SP' } });
  assert.equal(a.status, 201);
  const A = a.cookie;

  assert.equal((await req('GET', '/api/pdf/tipos')).status, 401);
  assert.equal((await req('POST', '/api/pdf/classificar', { corpo: { paginas: ['x'] } })).status, 401);

  const t = await req('GET', '/api/pdf/tipos', { cookie: A });
  assert.equal(t.status, 200);
  assert.ok(t.dados.tipos.some((x) => x.id === 'procuracao' && x.rotulo === 'Procuração'));
  assert.equal(t.dados.tipos.at(-1).id, 'outro');
  assert.equal(t.dados.ia.ligada, false); // IA_PROVEDOR=nenhum
  assert.equal(t.dados.max_paginas, MAX_PAGINAS);

  const r = await req('POST', '/api/pdf/classificar', { cookie: A, corpo: { paginas: [PROCURACAO_1, PROCURACAO_2, RG_FRENTE, RG_VERSO, CONTA_LUZ, null] } });
  assert.equal(r.status, 200);
  assert.equal(r.dados.origem, 'regras');
  assert.equal(r.dados.paginas, 6);
  assert.deepEqual(r.dados.documentos.map((d) => `${d.nome_arquivo}:${d.pagina_inicio}-${d.pagina_fim}`),
    ['01_procuracao.pdf:1-2', '02_identidade.pdf:3-4', '03_comprovante_residencia.pdf:5-6']);

  // corpo grande (500 páginas com o trecho cheio) passa; acima do limite de páginas, não
  const grande = await req('POST', '/api/pdf/classificar', { cookie: A, corpo: { paginas: Array.from({ length: MAX_PAGINAS }, () => PETICAO.padEnd(700, ' x')) } });
  assert.equal(grande.status, 200);
  assert.equal(grande.dados.documentos.length, MAX_PAGINAS); // cada página abre com o endereçamento: 500 petições
  assert.equal((await req('POST', '/api/pdf/classificar', { cookie: A, corpo: { paginas: Array.from({ length: MAX_PAGINAS + 1 }, () => 'a') } })).status, 400);
  assert.equal((await req('POST', '/api/pdf/classificar', { cookie: A, corpo: { paginas: [] } })).status, 400);
  assert.equal((await req('POST', '/api/pdf/classificar', { cookie: A, corpo: { paginas: [{ texto: 'x' }] } })).status, 400);
  assert.equal((await req('POST', '/api/pdf/classificar', { cookie: A, corpo: {} })).status, 400);
});
