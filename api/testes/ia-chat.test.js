// OpenJus IA: adaptadores dos provedores (com respostas de mentira, sem rede), máscara de dados pessoais, o turno
// completo pela rota em fluxo com um Ollama falso, privacidade das conversas entre pessoas e escritórios, permissões.
// Dados fictícios.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
let pglite, socket, servidor, base, db, ollama, urlOllama;
let roteiro = []; // respostas do Ollama falso, uma por chamada
const pedidos = []; // o que o servidor mandou para a IA

async function req(metodo, caminho, { corpo, cookie } = {}) {
  const res = await fetch(`${base}${caminho}`, { method: metodo, headers: { ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
  const setCookie = res.headers.get('set-cookie');
  const dados = (res.headers.get('content-type') || '').includes('application/json') ? await res.json().catch(() => null) : null;
  return { status: res.status, dados, cookie: setCookie ? setCookie.split(';')[0] : cookie };
}
/** Manda uma pergunta e devolve os eventos do fluxo. */
async function perguntar(cookie, corpo) {
  const res = await fetch(`${base}/api/ia/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(corpo) });
  if (!(res.headers.get('content-type') || '').includes('text/event-stream')) return { status: res.status, erro: (await res.json()).erro, eventos: [] };
  const bruto = await res.text();
  const eventos = bruto.split('\n\n').filter((b) => b.startsWith('event:')).map((b) => ({ evento: b.match(/^event: (.+)$/m)[1], dados: JSON.parse(b.match(/^data: (.+)$/m)[1]) }));
  return { status: res.status, eventos, texto: eventos.filter((e) => e.evento === 'texto').map((e) => e.dados.delta).join(''), de: (n) => eventos.filter((e) => e.evento === n).map((e) => e.dados) };
}
const corpoDe = (...pedacos) => new Response(new ReadableStream({ start(c) { for (const p of pedacos) c.enqueue(new TextEncoder().encode(p)); c.close(); } }), { status: 200 });
const sse = (...objs) => objs.map((o) => `data: ${JSON.stringify(o)}\n\n`);
async function juntar(gerador) { const evs = []; for await (const e of gerador) evs.push(e); return evs; }
const FERR = [{ nome: 'agenda_listar', descricao: 'Agenda.', parametros: { type: 'object', additionalProperties: false, properties: { de: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', formato: 'AAAA-MM-DD' } } } }];

before(async () => {
  ollama = http.createServer((q, r) => {
    let b = '';
    q.on('data', (d) => { b += d; });
    q.on('end', () => {
      pedidos.push(JSON.parse(b));
      const passo = roteiro.shift() || [{ message: { content: 'Sem roteiro.' }, done: true }];
      if (passo.status) { r.writeHead(passo.status); return r.end(passo.corpo || ''); }
      r.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      for (const linha of passo) r.write(`${JSON.stringify(linha)}\n`);
      r.end();
    });
  });
  await new Promise((ok) => ollama.listen(0, '127.0.0.1', ok));
  urlOllama = `http://127.0.0.1:${ollama.address().port}`;
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE rito_app NOLOGIN');
  socket = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await socket.start();
  const porta = socket.server?.address?.().port ?? Number(socket.getServerConn().split(':').pop());
  Object.assign(process.env, {
    CADASTRO_ABERTO: '1', DATABASE_URL: `postgres://postgres@127.0.0.1:${porta}/postgres?sslmode=disable`,
    DB_PAPEL: 'rito_app', PG_MAX_CONEXOES: '1', MONITOR: '0', WHATSAPP_PROVEDOR: 'simulador', IA_PROVEDOR: 'ollama', OLLAMA_URL: urlOllama,
    RITO_CHAVE_SEGREDOS: 'chave-de-teste-com-mais-de-dezesseis-caracteres', RITO_URL_PUBLICA: 'https://openjus.exemplo.test',
  });
  db = await import('../src/db.js');
  db.abrirBanco();
  const { migrar } = await import('../src/migrar.js');
  await migrar(path.join(AQUI, '..', 'migracoes'));
  await migrar(path.join(AQUI, '..', 'migracoes')); // a 074 e a 077 precisam ser idempotentes
  const { criarServidor } = await import('../server.js');
  servidor = criarServidor();
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(async () => {
  await new Promise((ok) => servidor.close(ok));
  await new Promise((ok) => ollama.close(ok));
  await db.fecharBanco();
  await socket.stop();
  await pglite.close();
});

// ---------------------------------------------------------------- unidades ----------------------------------------------------------------
test('validador de argumentos: tipos, obrigatórios, formato e parâmetro desconhecido', async () => {
  const { validarArgumentos, esquemaParaProvedor } = await import('../src/ia/esquema.js');
  const e = { type: 'object', additionalProperties: false, required: ['id'], properties: { id: { type: 'integer', minimum: 1 }, de: FERR[0].parametros.properties.de, modo: { type: 'string', enum: ['a', 'b'] } } };
  assert.deepEqual(validarArgumentos(e, { id: 3, de: '2026-12-14', modo: 'a' }), []);
  assert.equal(validarArgumentos(e, {}).length, 1);
  assert.match(validarArgumentos(e, { id: 1, de: '14/12/2026' })[0], /AAAA-MM-DD/);
  assert.match(validarArgumentos(e, { id: '1' })[0], /número/);
  assert.match(validarArgumentos(e, { id: 1, x: 1 })[0], /desconhecido/);
  assert.match(validarArgumentos(e, { id: 1, modo: 'c' })[0], /use a, b/);
  assert.equal(validarArgumentos(e, 'texto').length, 1);
  const g = esquemaParaProvedor(e, { semAdicionais: true });
  assert.equal(g.additionalProperties, undefined);
  assert.equal(g.properties.de.pattern, undefined);
  assert.equal(g.properties.de.formato, undefined);
});

test('máscara: oculta, revela e não deixa marcador partido escapar no fluxo', async () => {
  const { criarMascara } = await import('../src/ia/mascara.js');
  const m = criarMascara(true);
  m.conhecer(['Marina Fictícia Teste']);
  const oculto = m.ocultar('Cliente Marina Fictícia Teste, CPF 529.982.247-25.');
  assert.ok(!oculto.includes('Marina') && !oculto.includes('529'), oculto);
  assert.match(oculto, /\[NOME_1\].*\[CPF_1\]/);
  assert.deepEqual(m.ocultarValor({ a: ['Marina Fictícia Teste'], n: 3 }), { a: ['[NOME_1]'], n: 3 });
  const f = m.fluxo();
  const saida = [f.empurrar('A cliente [NO'), f.empurrar('ME_1] tem prazo'), f.empurrar(' amanhã [CPF'), f.empurrar('_1]'), f.fim()];
  assert.equal(saida.join(''), 'A cliente Marina Fictícia Teste tem prazo amanhã 529.982.247-25');
  assert.ok(!saida[0].includes('[NO'), 'o começo do marcador ficou retido');
  const livre = criarMascara(false);
  assert.equal(livre.ocultar('Marina 529.982.247-25'), 'Marina 529.982.247-25');
});

test('argumentos no registro: texto livre não fica', async () => {
  const { argumentosParaRegistro } = await import('../src/ia/chat.js');
  assert.deepEqual(argumentosParaRegistro({ termo: 'Marina Fictícia', id: 7, de: '2026-12-01', so_meus: true }), { termo: '…', id: 7, de: '2026-12-01', so_meus: true });
});

test('OpenAI: texto em pedaços e chamada de ferramenta montada dos fragmentos', async () => {
  const { conversar } = await import('../src/ia/provedores.js');
  let enviado;
  const fetchFn = async (url, o) => { enviado = { url, corpo: JSON.parse(o.body), cab: o.headers }; return corpoDe(...sse(
    { choices: [{ delta: { content: 'Vou ' } }] }, { choices: [{ delta: { content: 'ver.' } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'agenda_listar', arguments: '{"de":"20' } }] } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '26-12-14"}' } }] } }] },
    { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }, { choices: [], usage: { prompt_tokens: 50, completion_tokens: 9 } }), 'data: [DONE]\n\n'); };
  const evs = await juntar(conversar({ cfg: { provedor: 'openai', modelo: 'm', chave: 'k', aceite_nuvem: true }, mensagens: [{ papel: 'system', conteudo: 's' }, { papel: 'user', conteudo: 'oi' }], ferramentas: FERR, fetchFn }));
  assert.equal(evs.filter((e) => e.tipo === 'texto').map((e) => e.delta).join(''), 'Vou ver.');
  assert.deepEqual(evs.find((e) => e.tipo === 'chamada'), { tipo: 'chamada', id: 'call_1', nome: 'agenda_listar', argumentos: { de: '2026-12-14' } });
  assert.deepEqual(evs.find((e) => e.tipo === 'uso'), { tipo: 'uso', entrada: 50, saida: 9 });
  assert.equal(evs.at(-1).motivo, 'ferramentas');
  assert.equal(enviado.corpo.tools[0].function.name, 'agenda_listar');
  assert.equal(enviado.corpo.tools[0].function.parameters.properties.de.formato, undefined);
  assert.equal(enviado.cab.Authorization, 'Bearer k');
});

test('Claude: blocos de texto e tool_use; o resultado volta como tool_result', async () => {
  const { conversar } = await import('../src/ia/provedores.js');
  let enviado;
  const fetchFn = async (_u, o) => { enviado = JSON.parse(o.body); return corpoDe(...sse(
    { type: 'message_start', message: { usage: { input_tokens: 40 } } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Consultando.' } },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'tu_1', name: 'agenda_listar' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"de":' } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '"2026-12-14"}' } },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 12 } })); };
  const mensagens = [{ papel: 'system', conteudo: 'regras' }, { papel: 'user', conteudo: 'oi' }, { papel: 'assistant', conteudo: '', chamadas: [{ id: 'tu_0', nome: 'agenda_listar', argumentos: {} }] }, { papel: 'tool', idChamada: 'tu_0', nomeFerramenta: 'agenda_listar', conteudo: '{"itens":[]}' }];
  const evs = await juntar(conversar({ cfg: { provedor: 'claude', modelo: 'm', chave: 'k', aceite_nuvem: true }, mensagens, ferramentas: FERR, fetchFn }));
  assert.deepEqual(evs.find((e) => e.tipo === 'chamada'), { tipo: 'chamada', id: 'tu_1', nome: 'agenda_listar', argumentos: { de: '2026-12-14' } });
  assert.deepEqual(evs.find((e) => e.tipo === 'uso'), { tipo: 'uso', entrada: 40, saida: 12 });
  assert.equal(enviado.system, 'regras');
  assert.equal(enviado.messages[1].content[0].type, 'tool_use');
  assert.deepEqual(enviado.messages[2], { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu_0', content: '{"itens":[]}' }] });
  assert.equal(enviado.tools[0].input_schema.type, 'object');
});

test('Gemini: functionCall e functionResponse; esquema sem o que ele não aceita', async () => {
  const { conversar } = await import('../src/ia/provedores.js');
  let enviado;
  const fetchFn = async (url, o) => { enviado = { url, corpo: JSON.parse(o.body) }; return corpoDe(...sse(
    { candidates: [{ content: { parts: [{ text: 'Certo. ' }] } }] },
    { candidates: [{ content: { parts: [{ functionCall: { name: 'agenda_listar', args: { de: '2026-12-14' } } }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 30, candidatesTokenCount: 5 } })); };
  const mensagens = [{ papel: 'system', conteudo: 's' }, { papel: 'user', conteudo: 'oi' }, { papel: 'assistant', conteudo: '', chamadas: [{ id: 'g1', nome: 'agenda_listar', argumentos: {} }] }, { papel: 'tool', idChamada: 'g1', nomeFerramenta: 'agenda_listar', conteudo: '{"itens":[]}' }];
  const evs = await juntar(conversar({ cfg: { provedor: 'gemini', modelo: 'm', chave: 'k', aceite_nuvem: true }, mensagens, ferramentas: FERR, fetchFn }));
  assert.equal(evs.find((e) => e.tipo === 'chamada').nome, 'agenda_listar');
  assert.equal(evs.at(-1).motivo, 'ferramentas');
  assert.ok(!enviado.url.includes('key='), 'a chave vai no cabeçalho, não na URL');
  assert.deepEqual(enviado.corpo.contents[2].parts[0].functionResponse, { name: 'agenda_listar', response: { resultado: { itens: [] } } });
  assert.equal(enviado.corpo.tools[0].functionDeclarations[0].parameters.additionalProperties, undefined);
});

test('erros do provedor viram mensagem clara, sem vazar o corpo; nuvem sem aceite não conversa', async () => {
  const { conversar } = await import('../src/ia/provedores.js');
  const cfg = { provedor: 'openai', modelo: 'm', chave: 'k', aceite_nuvem: true };
  const m = [{ papel: 'user', conteudo: 'oi' }];
  await assert.rejects(juntar(conversar({ cfg, mensagens: m, fetchFn: async () => new Response('{"error":"segredo do pedido"}', { status: 401 }) })), (e) => e.codigo === 'chave_invalida' && !e.message.includes('segredo'));
  await assert.rejects(juntar(conversar({ cfg, mensagens: m, fetchFn: async () => new Response('', { status: 429 }) })), (e) => e.codigo === 'limite_provedor');
  await assert.rejects(juntar(conversar({ cfg, mensagens: m, fetchFn: async () => { throw new Error('ECONNREFUSED'); } })), (e) => e.codigo === 'indisponivel');
  await assert.rejects(juntar(conversar({ cfg: { ...cfg, aceite_nuvem: false }, mensagens: m, fetchFn: async () => assert.fail('não pode chamar') })), (e) => e.codigo === 'sem_provedor');
  await assert.rejects(juntar(conversar({ cfg: { provedor: 'nenhum' }, mensagens: m })), (e) => e.codigo === 'sem_provedor');
});

test('protocolo em texto: bloco ferramenta vira chamada; bloco inválido é recusado', async () => {
  const { lerRespostaEmTexto } = await import('../src/ia/provedores.js');
  assert.deepEqual(lerRespostaEmTexto('```ferramenta\n{"nome":"agenda_listar","argumentos":{"de":"2026-12-14"}}\n```', ['agenda_listar']), { chamada: { nome: 'agenda_listar', argumentos: { de: '2026-12-14' } } });
  assert.deepEqual(lerRespostaEmTexto('Olá, tudo certo.', ['agenda_listar']), { texto: 'Olá, tudo certo.' });
  assert.deepEqual(lerRespostaEmTexto('```ferramenta\n{"nome":"apagar_tudo"}\n```', ['agenda_listar']), { invalida: true });
  assert.deepEqual(lerRespostaEmTexto('```ferramenta\n{quebrado\n```', ['agenda_listar']), { invalida: true });
});

// ---------------------------------------------------------------- rota em fluxo ----------------------------------------------------------------
let dono, outro, secretaria, clienteId;
test('preparo: escritório, equipe e dados', async () => {
  const c = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Fictício A', nome: 'Dona Fictícia', email: 'dona-ia@exemplo.test', senha: 'SenhaForte2026!' } });
  assert.equal(c.status, 201, JSON.stringify(c.dados));
  dono = c.cookie;
  for (const [papel, email] of [['advogado', 'adv-ia@exemplo.test'], ['secretaria', 'sec-ia@exemplo.test']]) {
    const e = await req('POST', '/api/equipe', { cookie: dono, corpo: { nome: `Pessoa ${papel}`, email, papel } });
    assert.equal(e.status, 201, JSON.stringify(e.dados));
    const l = await req('POST', '/api/auth/entrar', { corpo: { email, senha: e.dados.senha_provisoria } });
    assert.equal(l.status, 200, JSON.stringify(l.dados));
    if (papel === 'advogado') outro = l.cookie; else secretaria = l.cookie;
  }
  const cl = await req('POST', '/api/clientes', { cookie: dono, corpo: { nome: 'Joaquim Fictício Teste', cpf_cnpj: '529.982.247-25', telefone: '(81) 99999-0000' } });
  assert.equal(cl.status, 201, JSON.stringify(cl.dados));
  clienteId = cl.dados.cliente?.id ?? cl.dados.id;
  const hoje = new Date().toISOString().slice(0, 10);
  const t = await req('POST', '/api/tarefas', { cookie: dono, corpo: { titulo: 'Ligar para o cartório', vencimento: hoje, cliente_id: clienteId } });
  assert.equal(t.status, 201, JSON.stringify(t.dados));
});

test('estado: IA local pronta, sugestões recortadas pelo papel', async () => {
  const d = await req('GET', '/api/ia/estado', { cookie: dono });
  assert.equal(d.status, 200);
  assert.equal(d.dados.pronta, true);
  assert.equal(d.dados.local, true);
  assert.ok(d.dados.sugestoes.some((s) => s.titulo === 'Prazos que vencem'));
  const s = await req('GET', '/api/ia/estado', { cookie: secretaria });
  assert.ok(!s.dados.sugestoes.some((x) => /Prazos|Publicações|processo/.test(x.titulo)), 'secretaria não recebe sugestão jurídica');
  assert.ok(s.dados.consultas < d.dados.consultas);
  assert.equal((await req('GET', '/api/ia/estado')).status, 401);
});

let conversaId;
test('turno completo: a IA consulta a agenda, recebe o resultado e responde em fluxo', async () => {
  pedidos.length = 0;
  roteiro = [
    [{ message: { content: '', tool_calls: [{ function: { name: 'agenda_listar', arguments: {} } }] } }, { done: true, prompt_eval_count: 100, eval_count: 10 }],
    [{ message: { content: 'Você tem 1 tarefa: ' } }, { message: { content: 'Ligar para o cartório.' } }, { done: true, prompt_eval_count: 150, eval_count: 20 }],
  ];
  const r = await perguntar(dono, { texto: 'Como está minha semana?' });
  assert.equal(r.status, 200);
  assert.deepEqual(r.eventos.map((e) => e.evento), ['inicio', 'titulo', 'ferramenta_inicio', 'ferramenta_fim', 'texto', 'texto', 'uso', 'fim']);
  assert.equal(r.texto, 'Você tem 1 tarefa: Ligar para o cartório.');
  assert.equal(r.de('inicio')[0].local, true);
  assert.match(r.de('ferramenta_inicio')[0].chip, /agenda/i);
  const fim = r.de('ferramenta_fim')[0];
  assert.equal(fim.estado, 'ok');
  assert.match(fim.resumo, /1 tarefa/);
  assert.equal(fim.cartao.itens[0].principal, 'Ligar para o cartório');
  assert.deepEqual(r.de('uso')[0], { tokens_entrada: 250, tokens_saida: 30 });
  assert.equal(r.de('fim')[0].estado, 'ok');
  conversaId = r.de('inicio')[0].conversa_id;
  // o que foi para a IA: regras, ferramentas e, no 2º passo, o resultado da consulta
  assert.match(pedidos[0].messages[0].content, /OpenJus IA/);
  assert.ok(pedidos[0].tools.some((t) => t.function.name === 'prazos_listar'));
  const resultado = pedidos[1].messages.find((m) => m.role === 'tool');
  assert.match(resultado.content, /Ligar para o cartório/);
  assert.match(resultado.content, /Joaquim Fictício Teste/, 'IA local: sem máscara');
});

test('conversa gravada: mensagens, chips sem cartão, registro da consulta sem texto livre', async () => {
  const l = await req('GET', '/api/ia/conversas', { cookie: dono });
  assert.equal(l.dados.conversas.length, 1);
  assert.equal(l.dados.conversas[0].titulo, 'Como está minha semana?');
  const c = await req('GET', `/api/ia/conversas/${conversaId}`, { cookie: dono });
  assert.deepEqual(c.dados.mensagens.map((m) => m.papel), ['usuario', 'assistente']);
  assert.equal(c.dados.mensagens[1].conteudo, 'Você tem 1 tarefa: Ligar para o cartório.');
  assert.equal(c.dados.mensagens[1].partes[0].nome, 'agenda_listar');
  assert.equal(c.dados.mensagens[1].partes[0].cartao, undefined);
  await pglite.exec('RESET ROLE');
  const reg = (await pglite.query('SELECT ferramenta, argumentos, resumo, estado FROM ia_chamadas_ferramenta')).rows;
  const usoDia = (await pglite.query('SELECT chamadas, tokens_entrada FROM ia_uso')).rows;
  await pglite.exec('SET ROLE rito_app');
  assert.equal(reg.length, 1);
  assert.equal(reg[0].ferramenta, 'agenda_listar');
  assert.ok(!JSON.stringify(reg).includes('Joaquim'), 'o registro não guarda dado pessoal');
  assert.deepEqual(usoDia.map((x) => [x.chamadas, Number(x.tokens_entrada)]), [[1, 250]]);
});

test('segundo turno leva o histórico; argumento inválido e ferramenta inexistente voltam como erro para a IA', async () => {
  pedidos.length = 0;
  roteiro = [
    [{ message: { content: '', tool_calls: [{ function: { name: 'agenda_listar', arguments: { de: '14/12/2026' } } }, { function: { name: 'apagar_clientes', arguments: {} } }] } }, { done: true }],
    [{ message: { content: 'Não consegui consultar.' } }, { done: true }],
  ];
  const r = await perguntar(dono, { texto: 'E amanhã?', conversa_id: conversaId });
  assert.equal(r.de('fim')[0].estado, 'ok');
  assert.equal(r.de('ferramenta_inicio').length, 0, 'consulta recusada nem aparece como feita');
  assert.deepEqual(pedidos[0].messages.slice(1, 4).map((m) => m.role), ['user', 'assistant', 'user']);
  const erros = pedidos[1].messages.filter((m) => m.role === 'tool').map((m) => m.content);
  assert.match(erros[0], /Argumentos inválidos/);
  assert.match(erros[1], /Ferramenta inexistente/);
});

test('conversa é de quem conversou: outra pessoa do escritório e outro escritório não veem', async () => {
  assert.deepEqual((await req('GET', '/api/ia/conversas', { cookie: outro })).dados.conversas, []);
  assert.equal((await req('GET', `/api/ia/conversas/${conversaId}`, { cookie: outro })).status, 404);
  roteiro = [[{ message: { content: 'x' } }, { done: true }]];
  const r = await perguntar(outro, { texto: 'continuar a conversa alheia', conversa_id: conversaId });
  assert.equal(r.de('erro')[0].codigo, 'conversa_inexistente');
  const b = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Fictício B', nome: 'Outra Dona', email: 'dona-ia-b@exemplo.test', senha: 'SenhaForte2026!' } });
  assert.equal((await req('GET', `/api/ia/conversas/${conversaId}`, { cookie: b.cookie })).status, 404);
  assert.equal((await req('DELETE', `/api/ia/conversas/${conversaId}`, { cookie: b.cookie, corpo: {} })).status, 404);
});

test('secretaria: a IA não recebe consulta jurídica e, se pedir, é negada', async () => {
  pedidos.length = 0;
  roteiro = [
    [{ message: { content: '', tool_calls: [{ function: { name: 'prazos_listar', arguments: {} } }] } }, { done: true }],
    [{ message: { content: 'Não tenho acesso aos prazos.' } }, { done: true }],
  ];
  const r = await perguntar(secretaria, { texto: 'Quais prazos vencem?' });
  const nomes = pedidos[0].tools.map((t) => t.function.name);
  assert.ok(nomes.includes('agenda_listar') && !nomes.includes('prazos_listar') && !nomes.includes('processo_detalhar') && !nomes.includes('honorarios_resumo'), nomes.join());
  assert.equal(r.de('ferramenta_inicio').length, 0);
  assert.match(pedidos[1].messages.find((m) => m.role === 'tool').content, /advogados e estagiários/);
  await pglite.exec('RESET ROLE');
  const neg = (await pglite.query(`SELECT estado FROM ia_chamadas_ferramenta WHERE ferramenta = 'prazos_listar'`)).rows;
  await pglite.exec('SET ROLE rito_app');
  assert.deepEqual(neg, [{ estado: 'negada' }]);
});

test('IA fora do ar e IA muda viram evento de erro; a pergunta fica gravada', async () => {
  roteiro = [{ status: 500, corpo: 'falhou' }];
  const r = await perguntar(dono, { texto: 'Tudo bem?' });
  assert.equal(r.de('erro')[0].codigo, 'indisponivel');
  assert.equal(r.de('fim')[0].estado, 'erro');
  roteiro = [[{ done: true }]];
  const v = await perguntar(dono, { texto: 'Alô?' });
  assert.equal(v.de('erro')[0].codigo, 'sem_resposta');
});

test('modelo local que não aceita ferramentas: cai para o protocolo em texto', async () => {
  const { _zerarModelosSemFerramentas } = await import('../src/ia/provedores.js');
  _zerarModelosSemFerramentas();
  // 1ª chamada: recusa ferramentas. Depois o servidor usa a geração de texto simples (src/ia.js), que no Ollama é /api/chat sem stream
  roteiro = [{ status: 400, corpo: '{"error":"registry.ollama.ai/library/x does not support tools"}' }];
  const antes = ollama.listeners('request')[0];
  ollama.removeAllListeners('request');
  const respostasTexto = ['```ferramenta\n{"nome":"clientes_buscar","argumentos":{"termo":"Joaquim"}}\n```', 'Encontrei o cliente Joaquim Fictício Teste.'];
  ollama.on('request', (q, res) => {
    let b = '';
    q.on('data', (d) => { b += d; });
    q.on('end', () => {
      const j = JSON.parse(b);
      if (j.stream) return antes(Object.assign(q, { on: (ev, fn) => { if (ev === 'data') fn(b); if (ev === 'end') fn(); return q; } }), res);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const t = respostasTexto.shift();
      res.end(JSON.stringify({ message: { content: t }, response: t, done: true }));
    });
  });
  const r = await perguntar(dono, { texto: 'Procure o cliente Joaquim' });
  ollama.removeAllListeners('request');
  ollama.on('request', antes);
  _zerarModelosSemFerramentas();
  assert.equal(r.de('ferramenta_fim')[0]?.nome, 'clientes_buscar', JSON.stringify(r.eventos));
  assert.equal(r.texto, 'Encontrei o cliente Joaquim Fictício Teste.');
});

test('IA na nuvem: dados pessoais saem como marcador e voltam reais na resposta', async () => {
  const { executarTurno } = await import('../src/ia/chat.js');
  const ia = await req('PATCH', '/api/whatsapp/ia', { cookie: dono, corpo: { provedor: 'openai', chave: 'sk-teste-ficticia-000000000000', aceite_nuvem: true } });
  assert.equal(ia.status, 200, JSON.stringify(ia.dados));
  const enviados = [];
  const respostas = [
    sse({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'cliente_detalhar', arguments: JSON.stringify({ id: clienteId }) } }] } }] }, { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }),
    sse({ choices: [{ delta: { content: 'O cliente [NO' } }] }, { choices: [{ delta: { content: 'ME_1] tem CPF [CPF_1].' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }),
  ];
  const { _definirFetchDaIa } = await import('../src/ia/rotas-stream.js');
  _definirFetchDaIa(async (_u, o) => { enviados.push(o.body); return corpoDe(...respostas.shift()); });
  const r = await perguntar(dono, { texto: 'Me fale do cliente Joaquim Fictício Teste' });
  _definirFetchDaIa(undefined);
  await req('PATCH', '/api/whatsapp/ia', { cookie: dono, corpo: { provedor: 'ollama' } });
  assert.equal(r.de('inicio')[0].local, false);
  const tudo = enviados.join('\n');
  assert.ok(!tudo.includes('Joaquim'), 'o nome do cliente não saiu');
  assert.ok(!tudo.includes('529.982.247-25') && !tudo.includes('99999-0000'), 'CPF e telefone não saíram');
  assert.ok(!tudo.includes('Dona Fictícia'), 'o nome de quem pergunta não saiu');
  assert.ok(!tudo.includes('52998224725') && !/81\D*99999\D*0000/.test(tudo), 'nem sem pontuação');
  assert.match(tudo, /\[NOME_\d\]/);
  assert.match(tudo, /PRIVACIDADE/);
  assert.match(r.texto, /^O cliente Joaquim Fictício Teste tem CPF 529\.?982\.?247-?25\.$/);
  assert.equal(typeof executarTurno, 'function');
});

test('limites: pergunta vazia, grande demais e conversa inválida', async () => {
  assert.equal((await perguntar(dono, { texto: '   ' })).status, 400);
  assert.equal((await perguntar(dono, { texto: 'a'.repeat(8001) })).status, 400);
  assert.equal((await perguntar(dono, { texto: 'oi', conversa_id: 'x' })).status, 400);
  assert.equal((await fetch(`${base}/api/ia/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"texto":"oi"}' })).status, 401);
});

test('avaliar a resposta, renomear e apagar a conversa', async () => {
  const c = await req('GET', `/api/ia/conversas/${conversaId}`, { cookie: dono });
  const idMsg = c.dados.mensagens.find((m) => m.papel === 'assistente').id;
  assert.equal((await req('POST', `/api/ia/mensagens/${idMsg}/avaliacao`, { cookie: dono, corpo: { nota: -1, comentario: 'faltou a audiência' } })).status, 200);
  assert.equal((await req('POST', `/api/ia/mensagens/${idMsg}/avaliacao`, { cookie: outro, corpo: { nota: 1 } })).status, 404);
  assert.equal((await req('GET', `/api/ia/conversas/${conversaId}`, { cookie: dono })).dados.mensagens.find((m) => m.id === idMsg).nota, -1);
  assert.equal((await req('PUT', `/api/ia/conversas/${conversaId}`, { cookie: dono, corpo: { titulo: 'Semana' } })).status, 200);
  assert.equal((await req('DELETE', `/api/ia/conversas/${conversaId}`, { cookie: dono, corpo: {} })).status, 200);
  await pglite.exec('RESET ROLE');
  const resto = (await pglite.query('SELECT count(*)::int AS n FROM ia_mensagens WHERE conversa_id = $1', [conversaId])).rows[0].n;
  await pglite.exec('SET ROLE rito_app');
  assert.equal(resto, 0);
});

test('habilidade com "quando usar" entra no chat e a IA carrega as instruções', async () => {
  const h = await req('POST', '/api/habilidades', { cookie: dono, corpo: { nome: 'Mensagem de cobrança', quando: 'sempre', quando_usar: 'Quando pedirem mensagem de cobrança de honorários.', instrucoes: `Trate por senhor(a). ${'Regra. '.repeat(900)}` } });
  assert.equal(h.status, 201, JSON.stringify(h.dados));
  assert.ok(h.dados.habilidade.instrucoes.length > 4000);
  pedidos.length = 0;
  roteiro = [
    [{ message: { content: '', tool_calls: [{ function: { name: 'habilidade_carregar', arguments: { id: h.dados.habilidade.id } } }] } }, { done: true }],
    [{ message: { content: 'Prezado senhor, ...' } }, { done: true }],
  ];
  const r = await perguntar(dono, { texto: 'Escreva uma cobrança de honorários' });
  assert.match(pedidos[0].messages[0].content, /HABILIDADES DO ESCRITÓRIO[\s\S]*Mensagem de cobrança\. Quando usar: Quando pedirem/);
  assert.ok(!pedidos[0].messages[0].content.includes('Trate por senhor'), 'as instruções só chegam quando a IA carrega');
  assert.deepEqual(r.de('habilidade')[0], { id: h.dados.habilidade.id, titulo: 'Mensagem de cobrança' });
  assert.match(pedidos[1].messages.find((m) => m.role === 'tool').content, /Trate por senhor/);
});

// ---------------------------------------------------------------- propostas ----------------------------------------------------------------
const chamar = (nome, args) => [{ message: { content: '', tool_calls: [{ function: { name: nome, arguments: args } }] } }, { done: true }];
const dizer = (t) => [{ message: { content: t } }, { done: true }];
const amanha = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10);

test('instante local: data e hora do escritório viram o instante certo', async () => {
  const { instanteLocal } = await import('../src/ia/ferramentas.js');
  assert.equal(instanteLocal('2026-12-20', '14:30', 'America/Sao_Paulo'), '2026-12-20T17:30:00.000Z');
  assert.equal(instanteLocal('2026-12-20', '14:30', 'America/Manaus'), '2026-12-20T18:30:00.000Z');
  assert.equal(instanteLocal('2026-07-01', '09:00', 'America/New_York'), '2026-07-01T13:00:00.000Z');
});

let propostaTarefa, conversaProp;
test('a IA propõe uma tarefa: aparece a proposta e NADA é criado até confirmar', async () => {
  const antes = (await req('GET', '/api/tarefas', { cookie: dono })).dados.tarefas.length;
  pedidos.length = 0;
  roteiro = [chamar('tarefa_propor', { titulo: 'Protocolar a réplica', vencimento: amanha(), cliente_id: clienteId }), dizer('Montei a proposta. Confirme na tela.')];
  const r = await perguntar(dono, { texto: 'Crie uma tarefa para protocolar a réplica amanhã' });
  conversaProp = r.de('inicio')[0].conversa_id;
  const p = r.de('proposta')[0];
  assert.equal(p.tipo, 'tarefa');
  assert.equal(p.estado, 'pendente');
  assert.equal(p.titulo, 'Protocolar a réplica');
  assert.ok(p.linhas.some((l) => l.rotulo === 'Cliente' && l.valor === 'Joaquim Fictício Teste'));
  propostaTarefa = p.id;
  assert.match(pedidos[0].messages[0].content, /NUNCA diga que foi criado/);
  assert.match(pedidos[1].messages.find((m) => m.role === 'tool').content, /NADA foi criado ainda/);
  assert.equal((await req('GET', '/api/tarefas', { cookie: dono })).dados.tarefas.length, antes, 'propor não cria');
  const c = await req('GET', `/api/ia/conversas/${conversaProp}`, { cookie: dono });
  assert.deepEqual(c.dados.mensagens[1].partes.find((x) => x.tipo === 'proposta'), { tipo: 'proposta', id: p.id });
  assert.equal(c.dados.propostas[0].estado, 'pendente');
});

test('confirmar cria pela rota de sempre; proposta de outra pessoa não existe; dois cliques não criam duas', async () => {
  assert.equal((await req('POST', `/api/ia/propostas/${propostaTarefa}/confirmar`, { cookie: outro, corpo: {} })).status, 404);
  assert.equal((await req('POST', `/api/ia/propostas/${propostaTarefa}/descartar`, { cookie: outro, corpo: {} })).status, 404);
  const [a, b] = await Promise.all([req('POST', `/api/ia/propostas/${propostaTarefa}/confirmar`, { cookie: dono, corpo: {} }), req('POST', `/api/ia/propostas/${propostaTarefa}/confirmar`, { cookie: dono, corpo: {} })]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  const ok = a.status === 200 ? a : b;
  assert.equal(ok.dados.proposta.estado, 'confirmada');
  const tarefas = (await req('GET', '/api/tarefas', { cookie: dono })).dados.tarefas.filter((t) => t.titulo === 'Protocolar a réplica');
  assert.equal(tarefas.length, 1);
  assert.equal(tarefas[0].id, ok.dados.proposta.criado_id);
  assert.equal(tarefas[0].cliente_id, clienteId);
  assert.equal(String(tarefas[0].vencimento).slice(0, 10), amanha());
  await pglite.exec('RESET ROLE');
  const aud = (await pglite.query(`SELECT entidade, entidade_id, depois FROM auditoria WHERE acao = 'ia_proposta_confirmada'`)).rows;
  await pglite.exec('SET ROLE rito_app');
  assert.equal(aud.length, 1);
  assert.equal(aud[0].entidade, 'tarefa');
  assert.ok(!JSON.stringify(aud[0].depois).includes('réplica'), 'a auditoria guarda os campos, não o conteúdo');
});

test('descartar não cria; proposta descartada não confirma', async () => {
  roteiro = [chamar('tarefa_propor', { titulo: 'Tarefa que não quero' }), dizer('Proposta na tela.')];
  const r = await perguntar(dono, { texto: 'crie uma tarefa qualquer', conversa_id: conversaProp });
  const id = r.de('proposta')[0].id;
  assert.equal((await req('POST', `/api/ia/propostas/${id}/descartar`, { cookie: dono, corpo: {} })).dados.proposta.estado, 'descartada');
  assert.equal((await req('POST', `/api/ia/propostas/${id}/confirmar`, { cookie: dono, corpo: {} })).status, 409);
  assert.ok(!(await req('GET', '/api/tarefas', { cookie: dono })).dados.tarefas.some((t) => t.titulo === 'Tarefa que não quero'));
});

test('compromisso: data passada é recusada na proposta; a válida vira compromisso na hora local', async () => {
  pedidos.length = 0;
  roteiro = [chamar('compromisso_propor', { cliente_id: clienteId, data: '2020-01-10', hora: '10:00' }), chamar('compromisso_propor', { cliente_id: clienteId, data: amanha(), hora: '15:30', tipo: 'audiencia', local: 'Fórum Fictício' }), dizer('Proposta na tela.')];
  const r = await perguntar(dono, { texto: 'marque audiência com o Joaquim amanhã 15h30', conversa_id: conversaProp });
  assert.match(pedidos[1].messages.filter((m) => m.role === 'tool').at(-1).content, /já passaram/);
  const p = r.de('proposta')[0];
  assert.equal(r.de('proposta').length, 1);
  assert.match(p.aviso, /lembrete automático/);
  assert.ok(p.linhas.some((l) => l.rotulo === 'Quando' && l.valor.endsWith('às 15:30')));
  const ok = await req('POST', `/api/ia/propostas/${p.id}/confirmar`, { cookie: dono, corpo: {} });
  assert.equal(ok.status, 200, JSON.stringify(ok.dados));
  const { instanteLocal } = await import('../src/ia/ferramentas.js');
  const fuso = (await req('GET', '/api/ajustes', { cookie: dono })).dados.fuso || 'America/Sao_Paulo';
  await pglite.exec('RESET ROLE');
  const comp = (await pglite.query('SELECT tipo, inicio, local, cliente_id FROM compromissos WHERE id = $1', [ok.dados.proposta.criado_id])).rows[0];
  await pglite.exec('SET ROLE rito_app');
  assert.equal(comp.tipo, 'audiencia');
  assert.equal(new Date(comp.inicio).toISOString(), instanteLocal(amanha(), '15:30', fuso));
});

test('prazo: o sistema calcula o vencimento ao confirmar; estagiário e secretaria não recebem a ferramenta', async () => {
  roteiro = [chamar('prazo_propor', { descricao: 'Contestação', inicio: '2027-03-01', dias: 15 }), dizer('Proposta na tela.')];
  const r = await perguntar(dono, { texto: 'registre prazo de contestação, 15 dias úteis a partir de 01/03/2027', conversa_id: conversaProp });
  const p = r.de('proposta')[0];
  assert.match(p.linhas[0].valor, /15 dias úteis a partir de 01\/03\/2027/);
  assert.match(p.aviso, /responsabilidade pelo prazo é do advogado/);
  const ok = await req('POST', `/api/ia/propostas/${p.id}/confirmar`, { cookie: dono, corpo: {} });
  assert.equal(ok.status, 200, JSON.stringify(ok.dados));
  const prazo = (await req('GET', '/api/prazos', { cookie: dono })).dados.prazos.find((z) => z.id === ok.dados.proposta.criado_id);
  assert.equal(prazo.descricao, 'Contestação');
  assert.ok(String(prazo.vencimento).slice(0, 10) >= '2027-03-19', `vencimento calculado pelo sistema: ${prazo.vencimento}`);

  const est = await req('POST', '/api/equipe', { cookie: dono, corpo: { nome: 'Pessoa estagiária', email: 'est-ia@exemplo.test', papel: 'estagiario' } });
  const E = (await req('POST', '/api/auth/entrar', { corpo: { email: 'est-ia@exemplo.test', senha: est.dados.senha_provisoria } })).cookie;
  for (const cookie of [E, secretaria]) {
    pedidos.length = 0;
    roteiro = [chamar('prazo_propor', { descricao: 'Recurso', vencimento: '2027-04-01' }), dizer('Não posso.')];
    const x = await perguntar(cookie, { texto: 'registre um prazo' });
    const nomes = pedidos[0].tools.map((t) => t.function.name);
    assert.ok(!nomes.includes('prazo_propor') && nomes.includes('tarefa_propor'), nomes.join());
    assert.equal(x.de('proposta').length, 0);
  }
});

test('se a criação falha na confirmação, a proposta continua pendente e nada fica pela metade', async () => {
  const cl = await req('POST', '/api/clientes', { cookie: dono, corpo: { nome: 'Cliente Passageiro Fictício' } });
  const idCl = cl.dados.cliente?.id ?? cl.dados.id;
  roteiro = [chamar('tarefa_propor', { titulo: 'Tarefa do passageiro', cliente_id: idCl }), dizer('Proposta na tela.')];
  const r = await perguntar(dono, { texto: 'crie tarefa para o cliente passageiro', conversa_id: conversaProp });
  const id = r.de('proposta')[0].id;
  await pglite.exec('RESET ROLE');
  await pglite.query('DELETE FROM clientes WHERE id = $1', [idCl]);
  await pglite.exec('SET ROLE rito_app');
  const falhou = await req('POST', `/api/ia/propostas/${id}/confirmar`, { cookie: dono, corpo: {} });
  assert.equal(falhou.status, 400);
  assert.match(falhou.dados.erro, /Cliente não encontrado/);
  const c = await req('GET', `/api/ia/conversas/${conversaProp}`, { cookie: dono });
  assert.equal(c.dados.propostas.find((x) => x.id === id).estado, 'pendente');
  assert.ok(!(await req('GET', '/api/tarefas', { cookie: dono })).dados.tarefas.some((t) => t.titulo === 'Tarefa do passageiro'));
});

test('proposta vence em 24 horas', async () => {
  roteiro = [chamar('tarefa_propor', { titulo: 'Tarefa velha' }), dizer('Proposta na tela.')];
  const id = (await perguntar(dono, { texto: 'crie a tarefa velha', conversa_id: conversaProp })).de('proposta')[0].id;
  await pglite.exec('RESET ROLE');
  await pglite.query(`UPDATE ia_propostas SET criado_em = now() - interval '25 hours' WHERE id = $1`, [id]);
  await pglite.exec('SET ROLE rito_app');
  const r = await req('POST', `/api/ia/propostas/${id}/confirmar`, { cookie: dono, corpo: {} });
  assert.equal(r.status, 409);
  assert.match(r.dados.erro, /venceu/);
});

// ---------------------------------------------------------------- revisão técnica ----------------------------------------------------------------
test('argumentos: número e sim/não em texto são ajustados; opcional vazio some; data que não existe e título em branco são recusados', async () => {
  const { ajustarArgumentos, validarArgumentos } = await import('../src/ia/esquema.js');
  const e = { type: 'object', additionalProperties: false, required: ['titulo'], properties: { titulo: { type: 'string', maxLength: 50 }, id: { type: 'integer', minimum: 1 }, meu: { type: 'boolean' }, de: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', formato: 'AAAA-MM-DD', dataReal: true } } };
  const entrada = { titulo: '  Ligar  ', id: '7', meu: 'TRUE', de: '' };
  assert.deepEqual(ajustarArgumentos(e, entrada), { titulo: 'Ligar', id: 7, meu: true });
  assert.equal(entrada.id, '7', 'não altera o objeto recebido');
  assert.deepEqual(validarArgumentos(e, ajustarArgumentos(e, entrada)), []);
  assert.match(validarArgumentos(e, ajustarArgumentos(e, { titulo: 'x', id: '7.5' }))[0], /número inteiro/);
  assert.match(validarArgumentos(e, ajustarArgumentos(e, { titulo: 'x', id: 'sete' }))[0], /número inteiro/);
  assert.match(validarArgumentos(e, { titulo: 'x', de: '2027-02-31' })[0], /não existe/);
  assert.match(validarArgumentos(e, { titulo: 'x', de: '31/02/2027' })[0], /AAAA-MM-DD/);
  assert.match(validarArgumentos(e, ajustarArgumentos(e, { titulo: '   ' }))[0], /titulo: obrigatório/);
  assert.equal(ajustarArgumentos(e, null), null);
});

test('histórico: começa pelo usuário, alterna os papéis e corta mensagem antiga enorme', async () => {
  const { prepararHistorico } = await import('../src/ia/chat.js');
  const h = prepararHistorico([{ papel: 'assistente', conteudo: 'sobra de um corte' }, { papel: 'usuario', conteudo: 'a' }, { papel: 'usuario', conteudo: 'b' }, { papel: 'assistente', conteudo: 'x'.repeat(9000) }, { papel: 'usuario', conteudo: 'c' }]);
  assert.deepEqual(h.map((m) => m.papel), ['user', 'assistant', 'user']);
  assert.equal(h[0].conteudo, 'a\n\nb');
  assert.ok(h[1].conteudo.length < 6100 && h[1].conteudo.endsWith('[mensagem antiga cortada]'));
  assert.deepEqual(prepararHistorico([]), []);
  assert.deepEqual(prepararHistorico([{ papel: 'assistente', conteudo: 'só isso' }]), []);
});

test('pensamento do modelo local (<think>) não chega à pessoa, nem com a marca partida entre pedaços', async () => {
  const { filtroDePensamento } = await import('../src/ia/provedores.js');
  const passar = (...pedacos) => { const f = filtroDePensamento(); return pedacos.map((p) => f.empurrar(p)).join('') + f.fim(); };
  assert.equal(passar('<think>vou consultar</think>Olá.'), 'Olá.');
  assert.equal(passar('<thi', 'nk>segredo</th', 'ink>Resposta', ' final'), 'Resposta final');
  assert.equal(passar('Antes <think>x</think>depois <think>y</think>fim'), 'Antes depois fim');
  assert.equal(passar('a < b e x <', ' y'), 'a < b e x < y', 'sinal de menor comum não some');
  assert.equal(passar('texto <think>nunca fecha'), 'texto ');
  assert.equal(passar(''), '');
});

test('máscara: marcador sem colchetes partido entre pedaços e muitos nomes conhecidos', async () => {
  const { criarMascara } = await import('../src/ia/mascara.js');
  const m = criarMascara(true);
  m.conhecer(Array.from({ length: 400 }, (_, i) => `Pessoa Fictícia Número ${i}`));
  assert.equal(m.nomes().length, 300, 'teto de nomes');
  m.conhecer(['Carla Fictícia Teste']);
  assert.equal(m.nomes().length, 300);
  const n = criarMascara(true);
  n.conhecer(['Carla Fictícia Teste', null, 7, 'ab']);
  assert.equal(n.ocultar('Falar com CARLA FICTÍCIA TESTE hoje'), 'Falar com [NOME_1] hoje');
  const f = n.fluxo();
  assert.equal([f.empurrar('A cliente NOME'), f.empurrar('_1 ligou. O NOME'), f.empurrar(' dela é esse.'), f.fim()].join(''), 'A cliente CARLA FICTÍCIA TESTE ligou. O NOME dela é esse.');
  assert.equal(n.ocultar(''), '');
  assert.equal(n.ocultar(null), '');
});

test('busca: curinga digitado vale como texto e termo de uma letra é recusado', async () => {
  pedidos.length = 0;
  roteiro = [chamar('clientes_buscar', { termo: '%' }), chamar('clientes_buscar', { termo: '%%' }), chamar('clientes_buscar', { termo: 'Joaquim' }), dizer('Pronto.')];
  await perguntar(dono, { texto: 'procure clientes' });
  const resultados = pedidos.at(-1).messages.filter((x) => x.role === 'tool').map((x) => JSON.parse(x.content));
  assert.match(resultados[0].erro, /curto demais/);
  assert.equal(resultados[1].total, 0, '"%%" não lista a carteira inteira');
  assert.equal(resultados[2].total, 1);
});

test('aniversariantes: filtra no banco pela janela; 29/02 comemora em 28/02 fora de ano bissexto', async () => {
  const { ferramenta } = await import('../src/ia/ferramentas.js');
  const cl = await req('POST', '/api/clientes', { cookie: dono, corpo: { nome: 'Bissexta Fictícia Teste' } });
  const id = cl.dados.cliente?.id ?? cl.dados.id;
  assert.equal((await req('PUT', `/api/clientes/${id}/dados`, { cookie: dono, corpo: { data_nascimento: '1988-02-29' } })).status, 200);
  assert.equal((await req('PUT', `/api/clientes/${clienteId}/dados`, { cookie: dono, corpo: { data_nascimento: '1970-03-02' } })).status, 200);
  const sessao = (await req('GET', '/api/eu', { cookie: dono })).dados;
  const contaId = sessao.conta?.id ?? sessao.usuario.conta_id;
  const rodar = (agora, dias) => db.comConta(contaId, () => ferramenta('clientes_aniversariantes').executar({ dias }, { fuso: 'America/Sao_Paulo', agora: new Date(agora) }));
  const em2027 = await rodar('2027-02-26T15:00:00Z', 5); // 2027 não tem 29/02
  assert.deepEqual(em2027.dados.itens.map((i) => [i.nome, i.aniversario, i.em_dias, i.faz]), [['Bissexta Fictícia Teste', '28/02', 2, 39], ['Joaquim Fictício Teste', '02/03', 4, 57]]);
  const em2028 = await rodar('2028-02-26T15:00:00Z', 3); // 2028 tem
  assert.deepEqual(em2028.dados.itens.map((i) => [i.aniversario, i.em_dias, i.faz]), [['29/02', 3, 40]]);
  assert.equal((await rodar('2027-06-01T15:00:00Z', 7)).dados.total, 0);
});

test('token de API não conversa com a IA nem confirma proposta; conversa com id fora da faixa é recusada sem erro interno', async () => {
  const t = await req('POST', '/api/tokens', { cookie: dono, corpo: { nome: 'Escrita de teste', escopo: 'escrita', dias: 7 } });
  assert.ok(t.dados?.token, JSON.stringify(t.dados));
  const cab = { 'Content-Type': 'application/json', Authorization: `Bearer ${t.dados.token}` };
  assert.equal((await fetch(`${base}/api/tarefas`, { headers: cab })).status, 200, 'o token vale para o resto');
  assert.equal((await fetch(`${base}/api/ia/chat`, { method: 'POST', headers: cab, body: '{"texto":"oi"}' })).status, 403);
  assert.equal((await fetch(`${base}/api/ia/propostas/1/confirmar`, { method: 'POST', headers: cab, body: '{}' })).status, 403);
  assert.equal((await fetch(`${base}/api/ia/conversas`, { headers: cab })).status, 200, 'ler as próprias conversas segue permitido');
  assert.equal((await perguntar(dono, { texto: 'oi', conversa_id: 99999999999 })).status, 400);
  assert.equal((await perguntar(dono, { texto: 'oi', conversa_id: 1.5 })).status, 400);
  assert.equal((await req('GET', '/api/ia/conversas/99999999999', { cookie: dono })).status, 404);
  assert.equal((await req('POST', '/api/ia/propostas/99999999999/confirmar', { cookie: dono, corpo: {} })).status, 404);
});

test('duas perguntas ao mesmo tempo: a segunda é recusada e a vaga volta ao terminar, mesmo com erro', async () => {
  const { _respostasEmAndamento } = await import('../src/ia/rotas-stream.js');
  let soltar;
  const espera = new Promise((ok) => { soltar = ok; });
  const antes = ollama.listeners('request')[0];
  ollama.removeAllListeners('request');
  ollama.on('request', (q, res) => { q.resume(); q.on('end', async () => { await espera; res.writeHead(200); res.end(`${JSON.stringify({ message: { content: 'Demorei.' } })}\n${JSON.stringify({ done: true })}\n`); }); });
  const primeira = perguntar(dono, { texto: 'pergunta lenta' });
  await new Promise((ok) => setTimeout(ok, 300));
  assert.equal(_respostasEmAndamento().pessoas, 1);
  const segunda = await perguntar(dono, { texto: 'pergunta apressada' });
  assert.equal(segunda.status, 409);
  soltar();
  assert.equal((await primeira).texto, 'Demorei.');
  ollama.removeAllListeners('request');
  ollama.on('request', antes);
  assert.deepEqual(_respostasEmAndamento(), { pessoas: 0, escritorios: 0 });
  roteiro = [{ status: 500, corpo: 'x' }];
  await perguntar(dono, { texto: 'vai falhar' });
  assert.deepEqual(_respostasEmAndamento(), { pessoas: 0, escritorios: 0 });
});

test('consultas do mesmo turno têm ids diferentes na tela, mesmo quando o provedor repete o id', async () => {
  roteiro = [chamar('agenda_listar', {}), chamar('clientes_buscar', { termo: 'Joaquim' }), dizer('Feito.')];
  const r = await perguntar(dono, { texto: 'agenda e depois o cliente' });
  assert.deepEqual(r.de('ferramenta_inicio').map((e) => e.id), ['c1', 'c2']);
  assert.deepEqual(r.de('ferramenta_fim').map((e) => [e.id, e.nome]), [['c1', 'agenda_listar'], ['c2', 'clientes_buscar']]);
});

test('o prompt apresenta o papel por extenso', async () => {
  const { promptDoChat } = await import('../src/ia/prompt.js');
  const p = promptDoChat({ u: { nome: 'Fulana', papel: 'estagiario' }, escritorio: 'X', hoje: '2026-12-14', ferramentas: [], habilidades: [], mascarado: false });
  assert.match(p, /Fulana \(Estagiário\(a\)\)/);
  assert.match(p, /segunda-feira, 14\/12\/2026/);
});

// ---------------------------------------------------------------- conexão do banco e LGPD ----------------------------------------------------------------
test('esperar a IA não segura a conexão do banco: com uma conexão só, o resto do escritório segue respondendo', async () => {
  // o teste roda com PG_MAX_CONEXOES=1: se a rota segurasse a conexão durante a IA, o GET abaixo ficaria preso
  let soltar;
  const espera = new Promise((ok) => { soltar = ok; });
  const antes = ollama.listeners('request')[0];
  ollama.removeAllListeners('request');
  ollama.on('request', (q, res) => { q.resume(); q.on('end', async () => { await espera; res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ message: { content: '[{"tipo":"procuracao","inicio":1,"fim":2}]' }, done: true })); }); });
  try {
    const paginas = ['PROCURAÇÃO AD JUDICIA outorgante fulano de tal', 'continuação da procuração com poderes especiais'];
    const lenta = req('POST', '/api/pdf/classificar', { cookie: dono, corpo: { paginas } });
    await new Promise((ok) => setTimeout(ok, 300));
    const enquanto = await Promise.race([req('GET', '/api/tarefas', { cookie: dono }), new Promise((ok) => setTimeout(() => ok({ status: 'preso' }), 4000))]);
    assert.equal(enquanto.status, 200, 'a conexão ficou livre durante a espera pela IA');
    soltar();
    const r = await lenta;
    assert.equal(r.status, 200, JSON.stringify(r.dados));
    assert.equal(r.dados.paginas, 2);
    assert.ok(Array.isArray(r.dados.documentos) && r.dados.documentos.length >= 1);
  } finally {
    soltar();
    ollama.removeAllListeners('request');
    ollama.on('request', antes);
  }
});

test('padrão do titular: casa nome, e-mail, CPF e telefone como aparecem em texto; nome curto sozinho não entra', async () => {
  const { padraoDoTitular } = await import('../src/ia/esquecer.js');
  const p = padraoDoTitular({ nome: 'Joaquim  Fictício Teste', cpf_cnpj: '52998224725', telefone: '5581999990000', email: 'jo.aquim+x@exemplo.test' });
  const re = new RegExp(p, 'giu');
  for (const t of ['o JOAQUIM FICTÍCIO TESTE ligou', 'CPF 529.982.247-25', 'cpf 52998224725', 'tel (81) 99999-0000', 'jo.aquim+x@exemplo.test']) assert.equal(t.replace(re, '#').includes('#'), true, t);
  assert.equal('Joaquim sozinho e o número 5299 não'.replace(re, '#').includes('#'), false);
  assert.equal(padraoDoTitular({ nome: 'Ana' }), null);
  assert.equal(padraoDoTitular({}), null);
});

test('LGPD: anonimizar o cliente limpa as conversas da IA de toda a equipe e descarta a proposta pendente', async () => {
  const cl = await req('POST', '/api/clientes', { cookie: dono, corpo: { nome: 'Esquecida Fictícia Teste', cpf_cnpj: '111.444.777-35', telefone: '(81) 98888-7777' } });
  const idCl = cl.dados.cliente?.id ?? cl.dados.id;
  // a conversa é do ADVOGADO (não de quem vai anonimizar), com o nome na pergunta, na resposta e numa proposta pendente
  roteiro = [chamar('tarefa_propor', { titulo: 'Ligar para a cliente', cliente_id: idCl }), dizer('A Esquecida Fictícia Teste (CPF 111.444.777-35, tel 81 98888-7777) tem uma tarefa proposta.')];
  const r = await perguntar(outro, { texto: 'Crie tarefa para ligar para Esquecida Fictícia Teste' });
  const conversa = r.de('inicio')[0].conversa_id;
  const proposta = r.de('proposta')[0].id;
  const outraConversa = (await perguntar(outro, { texto: 'pergunta sem relação com ninguém' })).de('inicio')[0]?.conversa_id;

  const an = await req('POST', `/api/clientes/${idCl}/anonimizar`, { cookie: dono, corpo: { confirmar: true } });
  assert.equal(an.status, 200, JSON.stringify(an.dados));
  assert.equal(an.dados.anonimizados.mensagens_ia, 2);
  assert.equal(an.dados.anonimizados.propostas_ia, 1);

  const c = await req('GET', `/api/ia/conversas/${conversa}`, { cookie: outro });
  const tudo = JSON.stringify(c.dados);
  assert.ok(!/Esquecida|111\.444|11144477735|98888/.test(tudo), tudo.slice(0, 600));
  assert.match(c.dados.mensagens[1].conteudo, /^A \[anonimizado LGPD\] \(CPF \[anonimizado LGPD\], tel \[anonimizado LGPD\]\) tem uma tarefa proposta\.$/);
  assert.equal(c.dados.conversa.titulo.includes('[anonimizado LGPD]'), true);
  assert.equal(c.dados.propostas[0].estado, 'descartada');
  assert.equal((await req('POST', `/api/ia/propostas/${proposta}/confirmar`, { cookie: outro, corpo: {} })).status, 409);
  await pglite.exec('RESET ROLE');
  const nomes = (await pglite.query('SELECT nomes_conhecidos FROM ia_conversas WHERE id = $1', [conversa])).rows[0].nomes_conhecidos;
  await pglite.exec('SET ROLE rito_app');
  assert.ok(!JSON.stringify(nomes).includes('Esquecida'));
  // o resto continua intacto e a privacidade entre pessoas voltou ao normal depois da limpeza
  if (outraConversa) assert.equal((await req('GET', `/api/ia/conversas/${outraConversa}`, { cookie: outro })).dados.mensagens[0].conteudo, 'pergunta sem relação com ninguém');
  assert.equal((await req('GET', `/api/ia/conversas/${conversa}`, { cookie: dono })).status, 404, 'o responsável segue sem ver a conversa alheia');
});
