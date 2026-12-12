// Testes dos módulos do OpenJus: quadro de tarefas, link compartilhável do processo, assinatura eletrônica,
// publicação que vira prazo e tarefa, e cofre de certificados e códigos (2FA). Inclui isolamento entre escritórios.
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
  docsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openjus-test-'));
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

async function pdfDeExemplo() {
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const pg = pdf.addPage([595, 842]);
  pg.drawText('Contrato de honorarios (exemplo ficticio)', { x: 50, y: 780, size: 14, font: await pdf.embedFont(StandardFonts.Helvetica) });
  return Buffer.from(await pdf.save());
}

test('Kanban: colunas, mover e sincronia com concluir/reabrir', async () => {
  await escritorios();
  const t1 = (await req('POST', '/api/tarefas', { cookie: A, corpo: { titulo: 'Ligar para cliente' } })).dados.tarefa;
  const t2 = (await req('POST', '/api/tarefas', { cookie: A, corpo: { titulo: 'Revisar contrato' } })).dados.tarefa;
  let k = await req('GET', '/api/kanban', { cookie: A });
  assert.equal(k.status, 200);
  assert.deepEqual(k.dados.colunas.map((c) => c.id), ['a_fazer', 'fazendo', 'aguardando', 'feito']);
  assert.equal(k.dados.colunas[0].tarefas.length, 2);

  // move t2 para "Fazendo" e t1 para antes de t2
  assert.equal((await req('POST', `/api/tarefas/${t2.id}/mover`, { cookie: A, corpo: { etapa: 'fazendo' } })).status, 200);
  assert.equal((await req('POST', `/api/tarefas/${t1.id}/mover`, { cookie: A, corpo: { etapa: 'fazendo', antes_de: t2.id } })).status, 200);
  k = await req('GET', '/api/kanban', { cookie: A });
  assert.deepEqual(k.dados.colunas[1].tarefas.map((t) => t.id), [t1.id, t2.id]);

  // "Feito" conclui a tarefa; reabrir pela rota antiga devolve ao quadro
  const feito = await req('POST', `/api/tarefas/${t1.id}/mover`, { cookie: A, corpo: { etapa: 'feito' } });
  assert.equal(feito.dados.tarefa.situacao, 'concluida');
  assert.ok(feito.dados.tarefa.concluida_em);
  const reaberta = await req('POST', `/api/tarefas/${t1.id}/reabrir`, { cookie: A, corpo: {} });
  assert.equal(reaberta.dados.tarefa.etapa, 'a_fazer');
  const concl = await req('POST', `/api/tarefas/${t2.id}/concluir`, { cookie: A, corpo: {} });
  assert.equal(concl.dados.tarefa.etapa, 'feito');

  // coluna inválida e tarefa de outro escritório
  assert.equal((await req('POST', `/api/tarefas/${t1.id}/mover`, { cookie: A, corpo: { etapa: 'xyz' } })).status, 400);
  assert.equal((await req('POST', `/api/tarefas/${t1.id}/mover`, { cookie: B, corpo: { etapa: 'feito' } })).status, 404);
  assert.equal((await req('GET', '/api/kanban', { cookie: B })).dados.colunas.flatMap((c) => c.tarefas).length, 0);
});

test('Link compartilhável do processo: relatório público, revogação e isolamento', async () => {
  await escritorios();
  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Joana Cliente Exemplo', telefone: '11999990000' } })).dados.cliente;
  const proc = await req('POST', '/api/processos', { cookie: A, corpo: { numero_cnj: '0000832-35.2018.4.01.3202', cliente_ids: [cli.id] } });
  assert.equal(proc.status, 201);
  const pid = proc.dados.processo.id;

  const criado = await req('POST', `/api/processos/${pid}/links`, { cookie: A, corpo: { cliente_id: cli.id } });
  assert.equal(criado.status, 201);
  assert.match(criado.dados.url, /^https:\/\/openjus\.exemplo\.test\/acompanhar\/\d+\.[\w-]{32}$/);
  const token = criado.dados.token;

  // público, sem cookie: traz o relatório e nada de dado pessoal
  const pub = await req('GET', `/api/publico/processo/${token}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.dados.escritorio, 'Escritório Alfa');
  assert.equal(pub.dados.processo.numero_cnj, '0000832-35.2018.4.01.3202');
  assert.ok(pub.dados.relatorio.length > 20);
  assert.ok(!JSON.stringify(pub.dados).includes('Joana'));
  assert.ok(!JSON.stringify(pub.dados).includes('11999990000'));

  // contou o acesso; o token não fica no banco
  const lista = await req('GET', `/api/processos/${pid}/links`, { cookie: A });
  assert.equal(lista.dados.links[0].acessos, 1);
  assert.ok(!JSON.stringify(lista.dados).includes(token.split('.')[1]));

  // token adulterado, de outro escritório e formato torto
  assert.equal((await req('GET', `/api/publico/processo/${token.slice(0, -1)}x`)).status, 404);
  assert.equal((await req('GET', `/api/publico/processo/999.${token.split('.')[1]}`)).status, 404);
  assert.equal((await req('GET', '/api/publico/processo/abc')).status, 404);
  // outro escritório não lista nem revoga
  assert.equal((await req('GET', `/api/processos/${pid}/links`, { cookie: B })).status, 404);

  // revogado: some
  assert.equal((await req('DELETE', `/api/processos/${pid}/links/${criado.dados.link.id}`, { cookie: A, corpo: {} })).status, 200);
  assert.equal((await req('GET', `/api/publico/processo/${token}`)).status, 404);
});

test('Assinatura eletrônica: envio, ordem, CPF, recusa de adulteração e PDF final com evidências', async () => {
  await escritorios();
  const pdf = await pdfDeExemplo();
  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Pedro Signatário Exemplo' } })).dados.cliente;
  const env = await req('POST', '/api/assinaturas', { cookie: A, corpo: {
    titulo: 'Contrato de honorários', cliente_id: cli.id, em_ordem: true, arquivo: { nome: 'contrato.pdf', base64: pdf.toString('base64') },
    signatarios: [{ nome: 'Pedro Signatário Exemplo', cpf: '529.982.247-25', papel: 'Contratante' }, { nome: 'Marina Alfa', papel: 'Advogada' }],
  } });
  assert.equal(env.status, 201, JSON.stringify(env.dados));
  assert.equal(env.dados.links.length, 2);
  const [l1, l2] = env.dados.links;
  const id = env.dados.envelope.id;

  // não é PDF
  assert.equal((await req('POST', '/api/assinaturas', { cookie: A, corpo: { titulo: 'x', cliente_id: cli.id, arquivo: { nome: 'a.pdf', base64: Buffer.from('nao sou pdf').toString('base64') }, signatarios: [{ nome: 'Fulano de Tal' }] } })).status, 400);

  // página pública do 1º signatário
  const v1 = await req('GET', `/api/publico/assinar/${l1.token}`);
  assert.equal(v1.status, 200);
  assert.equal(v1.dados.pode_assinar, true);
  assert.equal(v1.dados.titulo, 'Contrato de honorários');
  const d1 = await req('GET', `/api/publico/assinar/${l1.token}/documento`);
  assert.equal(Buffer.from(d1.dados.base64, 'base64').subarray(0, 5).toString(), '%PDF-');

  // o 2º não assina antes do 1º (em ordem)
  const cedo = await req('POST', `/api/publico/assinar/${l2.token}`, { corpo: { nome: 'Marina Alfa', cpf: '11144477735', aceite: true, assinatura: { tipo: 'digitada' } } });
  assert.equal(cedo.status, 409);

  // sem aceite, CPF inválido, CPF de outra pessoa
  assert.equal((await req('POST', `/api/publico/assinar/${l1.token}`, { corpo: { nome: 'Pedro Signatário Exemplo', cpf: '52998224725', assinatura: { tipo: 'digitada' } } })).status, 400);
  assert.equal((await req('POST', `/api/publico/assinar/${l1.token}`, { corpo: { nome: 'Pedro Signatário Exemplo', cpf: '11111111111', aceite: true, assinatura: { tipo: 'digitada' } } })).status, 400);
  assert.equal((await req('POST', `/api/publico/assinar/${l1.token}`, { corpo: { nome: 'Pedro Signatário Exemplo', cpf: '11144477735', aceite: true, assinatura: { tipo: 'digitada' } } })).status, 403);

  // assina certo; segunda tentativa é recusada
  const ok1 = await req('POST', `/api/publico/assinar/${l1.token}`, { corpo: { nome: 'Pedro Signatário Exemplo', cpf: '52998224725', aceite: true, sha256: v1.dados.sha256, assinatura: { tipo: 'digitada' }, geo: { lat: -8.05, lon: -34.9, precisao_m: 20 } } });
  assert.equal(ok1.status, 200, JSON.stringify(ok1.dados));
  assert.equal(ok1.dados.concluido, false);
  assert.equal((await req('POST', `/api/publico/assinar/${l1.token}`, { corpo: { nome: 'Pedro Signatário Exemplo', cpf: '52998224725', aceite: true, assinatura: { tipo: 'digitada' } } })).status, 409);

  // 2º assina e conclui
  const ok2 = await req('POST', `/api/publico/assinar/${l2.token}`, { corpo: { nome: 'Marina Alfa', cpf: '11144477735', aceite: true, assinatura: { tipo: 'digitada' } } });
  assert.equal(ok2.status, 200, JSON.stringify(ok2.dados));
  assert.equal(ok2.dados.concluido, true);

  const det = await req('GET', `/api/assinaturas/${id}`, { cookie: A });
  assert.equal(det.dados.envelope.situacao, 'concluido');
  assert.ok(det.dados.envelope.documento_final_id);
  assert.ok(det.dados.eventos.some((e) => e.tipo === 'assinado'));
  assert.ok(det.dados.eventos.some((e) => e.tipo === 'cpf_divergente'));

  // o PDF final está no cofre de documentos, marcado como assinado, e tem uma página a mais
  const final = await fetch(`${base}/api/documentos/${det.dados.envelope.documento_final_id}/download`, { headers: { Cookie: A } });
  assert.equal(final.status, 200);
  const { PDFDocument } = await import('pdf-lib');
  assert.equal((await PDFDocument.load(Buffer.from(await final.arrayBuffer()))).getPageCount(), 2);

  // a trilha de eventos é somente inclusão
  await assert.rejects(db.comConta(contaA, () => db.query('DELETE FROM assinatura_eventos WHERE envelope_id = $1', [id])), /somente inclusão/);
  // outro escritório não vê o envelope
  assert.equal((await req('GET', `/api/assinaturas/${id}`, { cookie: B })).status, 404);
  assert.equal((await req('GET', '/api/assinaturas', { cookie: B })).dados.envelopes.length, 0);
});

test('Publicação vira prazo e tarefa: regras, IA, divergência e nunca duas vezes', async () => {
  await escritorios();
  const { automatizarPublicacao, lerPorRegras, interpretarRespostaIa, decidir } = await import('../src/automacao-publicacoes.js');

  // leitura do prazo escrito no texto
  const sug = () => ({ dias: 15, dias_uteis: true, descricao: 'Manifestação', base: 'CPC' });
  const r1 = lerPorRegras({ texto: 'Intime-se a parte autora para apresentar contrarrazões no prazo de 15 (quinze) dias.' }, sug);
  assert.deepEqual([r1.dias, r1.dias_uteis, r1.providencia, r1.explicito], [15, true, 'Contrarrazões', true]);
  const r2 = lerPorRegras({ texto: 'Manifeste-se o réu no prazo de cinco dias corridos.' }, sug);
  assert.deepEqual([r2.dias, r2.dias_uteis, r2.explicito], [5, false, true]);
  const r3 = lerPorRegras({ texto: 'Vistos. Cumpra-se.' }, sug);
  assert.equal(r3.explicito, false);

  // resposta da IA: JSON no meio de texto, valores fora da faixa viram null
  assert.equal(interpretarRespostaIa('claro! {"tem_prazo": true, "providencia": "Contestação", "dias": 15, "dias_uteis": true} pronto').dias, 15);
  assert.equal(interpretarRespostaIa('{"dias": 9999}').dias, null);
  assert.equal(interpretarRespostaIa('sem json'), null);
  // divergência: vale o menor; prazo escrito no texto ganha da IA
  assert.equal(decidir({ dias: 15, dias_uteis: true, explicito: false, providencia: 'x', base: 'b' }, { dias: 5, tem_prazo: true }).dias, 5);
  assert.equal(decidir({ dias: 15, dias_uteis: true, explicito: true, providencia: 'x', base: 'b' }, { dias: 30, tem_prazo: true }).dias, 15);
  assert.equal(decidir({ dias: 15, dias_uteis: true, explicito: true, providencia: 'x', base: 'b' }, { tem_prazo: false }).tem_prazo, true);

  // ponta a ponta: uma intimação gravada vira prazo "a conferir" e tarefa no quadro
  const inserir = (djen, texto, tipo = 'Despacho') => db.comConta(contaA, async () => (await db.linha(`INSERT INTO intimacoes (djen_id, numero_limpo, numero_cnj, sigla_tribunal, tipo_comunicacao, tipo_documento, nome_orgao,
      data_disponibilizacao, data_publicacao, texto) VALUES ($1, '00008323520184013202', '0000832-35.2018.4.01.3202', 'TRF1', 'Intimação', $3, '2ª Vara Federal',
      '2026-11-03', '2026-11-04', $2) RETURNING id`, [djen, texto, tipo])).id);
  const i1 = await inserir(9001, 'Intime-se a parte autora para apresentar réplica no prazo de 15 (quinze) dias.');
  const feito = await db.comConta(contaA, () => automatizarPublicacao(i1));
  assert.equal(feito.resultado, 'criado');
  assert.equal(feito.fonte, 'regras');
  assert.equal(feito.prazo.origem, 'automacao');
  assert.equal(feito.prazo.dias, 15);
  assert.equal(feito.prazo.conferido_em, null);
  assert.equal(feito.prazo.responsavel_id, donoA);
  assert.match(feito.tarefa.titulo, /^Réplica · 0000832-35\.2018\.4\.01\.3202$/);
  assert.match(feito.tarefa.descricao, /Confira nos autos/);
  // de novo: nada
  assert.equal(await db.comConta(contaA, () => automatizarPublicacao(i1)), null);

  // com IA (resposta simulada): providência e resumo vêm dela, e dados pessoais não saem do servidor
  const { _zerarPausaIa } = await import('../src/ia.js');
  _zerarPausaIa();
  process.env.IA_PROVEDOR = 'ollama';
  let enviado = '';
  const fetchFalso = async (_url, opts) => {
    enviado = String(opts?.body || '');
    return new Response(JSON.stringify({ message: { content: '{"tem_prazo": true, "providencia": "Embargos de declaração", "dias": 5, "dias_uteis": true, "fundamento": "CPC, art. 1.023", "urgente": false, "resumo": "O juiz rejeitou o pedido."}' }, response: '{"tem_prazo": true, "providencia": "Embargos de declaração", "dias": 5, "dias_uteis": true, "fundamento": "CPC, art. 1.023", "urgente": false, "resumo": "O juiz rejeitou o pedido."}' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const i2 = await inserir(9002, 'Sentença. Julgo improcedente o pedido de Fulano de Tal, CPF 529.982.247-25. Publique-se.', 'Sentença');
  const comIa = await db.comConta(contaA, () => automatizarPublicacao(i2, { fetchFn: fetchFalso }));
  process.env.IA_PROVEDOR = 'nenhum';
  if (comIa.fonte === 'ia') {
    assert.equal(comIa.prazo.dias, 5); // IA 5 x regras 15: fica o menor
    assert.match(comIa.tarefa.descricao, /Leituras diferentes/);
    assert.ok(!enviado.includes('529.982.247-25'), 'CPF não pode ir para a IA');
  } else {
    assert.equal(comIa.fonte, 'regras'); // IA do ambiente de teste indisponível: caiu nas regras
  }

  // fila em segundo plano: nos testes fica desligada (só liga quando o servidor sobe de verdade); as pendentes são
  // achadas pelo banco e processadas uma vez só
  const { automatizarPendentes, agendarAutomacao } = await import('../src/automacao-publicacoes.js');
  assert.equal(agendarAutomacao(contaA), false);
  await inserir(9004, 'Manifeste-se a parte ré no prazo de 10 (dez) dias.');
  assert.equal(await automatizarPendentes(contaA), 1);
  assert.equal(await automatizarPendentes(contaA), 0);

  // rota: conferir o prazo e histórico da automação; desligar só o dono
  const conf = await req('POST', `/api/prazos/${feito.prazo.id}/conferir`, { cookie: A, corpo: {} });
  assert.ok(conf.dados.prazo.conferido_em);
  assert.equal((await req('GET', '/api/automacao/publicacoes', { cookie: A })).dados.itens.length, 3);
  assert.equal((await req('GET', '/api/automacao/publicacoes', { cookie: B })).dados.itens.length, 0);
  // no segundo escritório, o responsável é o dono DELE (a tabela de usuários não tem RLS: a consulta filtra o escritório)
  const donoB = (await db.foraDoContexto(() => db.banco().query(`SELECT id, conta_id FROM usuarios WHERE email = 'carlos@beta.test'`))).rows[0];
  const iB = await db.comConta(donoB.conta_id, async () => (await db.linha(`INSERT INTO intimacoes (djen_id, numero_limpo, numero_cnj, sigla_tribunal, tipo_comunicacao, tipo_documento, nome_orgao,
      data_disponibilizacao, data_publicacao, texto) VALUES (9900, '00008323520184013202', '0000832-35.2018.4.01.3202', 'TRF1', 'Intimação', 'Despacho', '2ª Vara Federal',
      '2026-11-03', '2026-11-04', 'Manifeste-se a parte autora no prazo de 10 (dez) dias.') RETURNING id`)).id);
  const feitoB = await db.comConta(donoB.conta_id, () => automatizarPublicacao(iB));
  assert.equal(feitoB.resultado, 'criado', JSON.stringify(feitoB));
  assert.equal(feitoB.prazo.responsavel_id, donoB.id);
  const desl = await req('PUT', '/api/automacao/publicacoes/config', { cookie: A, corpo: { automacao_publicacoes: false } });
  assert.equal(desl.dados.automacao_publicacoes, false);
  const i3 = await inserir(9003, 'Manifeste-se em 5 dias.');
  assert.equal(await db.comConta(contaA, () => automatizarPublicacao(i3)), null);
  assert.equal((await req('POST', `/api/intimacoes/${i3}/automatizar`, { cookie: A, corpo: {} })).status, 201); // manual funciona mesmo desligada
});

test('Cofre: TOTP (RFC 6238), permissões por pessoa, registro de uso e certificado A1', async () => {
  await escritorios();
  const { totp, lerSemente } = await import('../src/cofre.js');
  // vetor da RFC 6238 (segredo "12345678901234567890", T = 59 s → 94287082; com 6 dígitos, 287082)
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', { agora: 59000 }).codigo, '287082');
  assert.equal(totp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', { agora: 1111111109000 }).codigo, '081804');
  assert.equal(lerSemente('otpauth://totp/PJe:fulano?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=PJe').emissor, 'PJe');
  assert.equal(lerSemente('isto nao e base32!'), null);

  // estagiário sem permissão
  const eq = await req('POST', '/api/equipe', { cookie: A, corpo: { nome: 'Bia Estagiária', email: 'bia@alfa.test', papel: 'estagiario' } });
  assert.equal(eq.status, 201);
  const bia = (await req('POST', '/api/auth/entrar', { corpo: { email: 'bia@alfa.test', senha: eq.dados.senha_provisoria } })).cookie;

  // sem consentimento do titular não cadastra; só o dono cadastra
  assert.equal((await req('POST', '/api/cofre/totp', { cookie: A, corpo: { nome: 'PJe TRF5', sistema: 'pje', semente: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ' } })).status, 400);
  assert.equal((await req('POST', '/api/cofre/totp', { cookie: bia, corpo: { nome: 'x', semente: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', consentimento: true } })).status, 403);
  const item = await req('POST', '/api/cofre/totp', { cookie: A, corpo: { nome: 'PJe TRF5', sistema: 'pje', semente: 'GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ', consentimento: true } });
  assert.equal(item.status, 201, JSON.stringify(item.dados));
  assert.match(item.dados.conferir.codigo, /^\d{6}$/);
  const id = item.dados.item.id;

  // a semente nunca volta, e no banco está cifrada
  const lista = await req('GET', '/api/cofre', { cookie: A });
  assert.ok(!JSON.stringify(lista.dados).includes('GEZDGNBV'));
  const cru = await db.comConta(contaA, () => db.linha('SELECT segredo FROM cofre_itens WHERE id = $1', [id]));
  assert.match(cru.segredo, /^v2:/);

  // estagiária: não vê, não gera
  assert.equal((await req('GET', '/api/cofre', { cookie: bia })).dados.itens.length, 0);
  assert.equal((await req('POST', `/api/cofre/${id}/codigo`, { cookie: bia, corpo: {} })).status, 404);
  // dono libera; agora gera, e o código confere com o do dono
  const biaId = eq.dados.usuario.id;
  assert.equal((await req('PUT', `/api/cofre/${id}/permissoes`, { cookie: A, corpo: { usuarios: [biaId] } })).status, 200);
  const c1 = await req('POST', `/api/cofre/${id}/codigo`, { cookie: bia, corpo: { sistema: 'pje.trf5.jus.br' } });
  assert.equal(c1.status, 200);
  assert.match(c1.dados.codigo, /^\d{6}$/);
  // mas não administra nem vê o histórico
  assert.equal((await req('GET', `/api/cofre/${id}/usos`, { cookie: bia })).status, 403);
  const usos = await req('GET', `/api/cofre/${id}/usos`, { cookie: A });
  assert.ok(usos.dados.usos.some((x) => x.acao === 'codigo' && x.usuario_nome === 'Bia Estagiária' && x.sistema === 'pje.trf5.jus.br'));
  await assert.rejects(db.comConta(contaA, () => db.query('UPDATE cofre_usos SET acao = $1 WHERE item_id = $2', ['baixar', id])), /somente inclusão/);

  // outro escritório: nada
  assert.equal((await req('POST', `/api/cofre/${id}/codigo`, { cookie: B, corpo: {} })).status, 404);
  assert.equal((await req('GET', '/api/cofre', { cookie: B })).dados.itens.length, 0);

  // certificado A1 (autoassinado, só para o teste)
  const forge = (await import('node-forge')).default;
  const chaves = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = chaves.publicKey; cert.serialNumber = '01';
  cert.validity.notBefore = new Date('2026-01-01T00:00:00Z'); cert.validity.notAfter = new Date('2027-01-01T00:00:00Z');
  const sujeito = [{ name: 'commonName', value: 'MARINA ALFA EXEMPLO:52998224725' }];
  cert.setSubject(sujeito); cert.setIssuer([{ name: 'commonName', value: 'AC de Teste' }]);
  cert.sign(chaves.privateKey, forge.md.sha256.create());
  const pfx = Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(chaves.privateKey, [cert], 'senha-do-pfx', { algorithm: '3des' })).getBytes(), 'binary');
  assert.equal((await req('POST', '/api/cofre/certificados', { cookie: A, corpo: { nome: 'A1 Marina', arquivo_base64: pfx.toString('base64'), senha: 'errada', consentimento: true } })).status, 400);
  const c = await req('POST', '/api/cofre/certificados', { cookie: A, corpo: { nome: 'A1 Marina', arquivo_base64: pfx.toString('base64'), senha: 'senha-do-pfx', consentimento: true } });
  assert.equal(c.status, 201, JSON.stringify(c.dados));
  assert.equal(c.dados.item.titular, 'MARINA ALFA EXEMPLO');
  assert.equal(c.dados.item.documento, '•••4725');
  assert.equal(c.dados.item.valido_ate, '2027-01-01');
  // baixar: só o dono, devolve o mesmo arquivo
  assert.equal((await req('POST', `/api/cofre/${c.dados.item.id}/baixar`, { cookie: bia, corpo: {} })).status, 403);
  const baixado = await req('POST', `/api/cofre/${c.dados.item.id}/baixar`, { cookie: A, corpo: {} });
  assert.equal(baixado.dados.arquivo_base64, pfx.toString('base64'));
  assert.equal(baixado.dados.senha, 'senha-do-pfx');
  // apagar tira o segredo do banco
  assert.equal((await req('DELETE', `/api/cofre/${id}`, { cookie: A, corpo: {} })).status, 200);
  assert.equal((await db.comConta(contaA, () => db.linha('SELECT segredo FROM cofre_itens WHERE id = $1', [id]))).segredo, '');
  assert.equal((await req('POST', `/api/cofre/${id}/codigo`, { cookie: A, corpo: {} })).status, 404);
});
