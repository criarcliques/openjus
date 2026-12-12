// Áudio recebido no WhatsApp: o arquivo entra na conversa (webhook de cada provedor e simulador), é transcrito no clique
// (motor local trocado por um falso: o modelo de verdade não roda na suíte) e analisado pela IA do escritório.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const OGG = fs.readFileSync(path.join(AQUI, 'fixtures', 'tom-1s.ogg'));
let pglite, socket, servidor, base, fecharBanco, falso, baseFalso, pastaMidia;
// o que a "IA" (Ollama falso) responde e o que ela recebeu
let respostaIa = '';
let pedidosIa = [];
// arquivos que o "provedor" falso entrega
const pedidosProvedor = [];

async function req(metodo, caminho, { corpo, cookie } = {}) {
  const res = await fetch(`${base}${caminho}`, { method: metodo,
    headers: { ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
  const setCookie = res.headers.get('set-cookie');
  const tipo = res.headers.get('content-type') || '';
  const dados = tipo.includes('json') ? await res.json().catch(() => null) : Buffer.from(await res.arrayBuffer());
  return { status: res.status, dados, cookie: setCookie ? setCookie.split(';')[0] : cookie };
}
const esperar = async (fn, ms = 4000) => { const fim = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > fim) throw new Error('tempo esgotado'); await new Promise((ok) => setTimeout(ok, 40)); } };

before(async () => {
  falso = http.createServer((q, s) => {
    let corpo = '';
    q.on('data', (d) => { corpo += d; });
    q.on('end', () => {
      if (q.url === '/api/chat') { pedidosIa.push(JSON.parse(corpo)); s.writeHead(200, { 'Content-Type': 'application/json' }); return s.end(JSON.stringify({ message: { content: respostaIa } })); }
      pedidosProvedor.push({ url: q.url, auth: q.headers.authorization || q.headers['x-api-key'] || null });
      if (q.url === '/v23.0/MIDIA1') { s.writeHead(200, { 'Content-Type': 'application/json' }); return s.end(JSON.stringify({ url: `${baseFalso}/baixar/meta`, mime_type: 'audio/ogg', file_size: OGG.length })); }
      if (q.url === '/baixar/meta' || q.url === '/api/files/voz.oga') { s.writeHead(200, { 'Content-Type': 'audio/ogg' }); return s.end(OGG); }
      s.writeHead(404); return s.end();
    });
  });
  await new Promise((ok) => falso.listen(0, '127.0.0.1', ok));
  baseFalso = `http://127.0.0.1:${falso.address().port}`;
  pastaMidia = fs.mkdtempSync(path.join(os.tmpdir(), 'oj-audio-'));
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE rito_app NOLOGIN');
  socket = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await socket.start();
  const porta = socket.server?.address?.().port ?? Number(socket.getServerConn().split(':').pop());
  Object.assign(process.env, { CADASTRO_ABERTO: '1', DATABASE_URL: `postgres://postgres@127.0.0.1:${porta}/postgres?sslmode=disable`, DB_PAPEL: 'rito_app',
    PG_MAX_CONEXOES: '1', MONITOR: '0', WHATSAPP_PROVEDOR: 'simulador', IA_PROVEDOR: 'ollama', OLLAMA_URL: baseFalso, WA_MIDIA_PASTA: pastaMidia,
    WHISPER_PASTA: path.join(pastaMidia, 'sem-modelo'), WA_PROVEDORES_TESTE: '1', WA_META_URL: baseFalso, INDICES_SINCRONIZAR: '0' });
  const db = await import('../src/db.js');
  fecharBanco = db.fecharBanco;
  db.abrirBanco();
  await (await import('../src/migrar.js')).migrar(path.join(AQUI, '..', 'migracoes'));
  servidor = (await import('../server.js')).criarServidor();
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  (await import('../src/transcricao.js')).definirMotorLocal(null);
  if (servidor) await new Promise((ok) => servidor.close(ok));
  if (fecharBanco) await fecharBanco();
  if (socket) await socket.stop();
  if (pglite) await pglite.close();
  if (falso) await new Promise((ok) => falso.close(ok));
  fs.rmSync(pastaMidia, { recursive: true, force: true });
  for (const k of ['WA_PROVEDORES_TESTE', 'WA_META_URL', 'WA_MIDIA_PASTA', 'WHISPER_PASTA', 'OLLAMA_URL']) delete process.env[k];
});

test('webhook de cada provedor: a mensagem com arquivo leva a referência para baixar', async () => {
  const { lerWebhook, nomeDaMidiaRecebida } = await import('../src/wa-provedores.js');
  const meta = lerWebhook('meta', { entry: [{ changes: [{ value: { contacts: [{ wa_id: '5511999990001', profile: { name: 'Clara' } }],
    messages: [{ from: '5511999990001', id: 'wamid.1', type: 'audio', audio: { id: 'MIDIA1', mime_type: 'audio/ogg; codecs=opus', voice: true } }] } }] }] });
  assert.equal(meta.length, 1);
  assert.deepEqual(meta[0].midiaRef, { tipo: 'audio', id: 'MIDIA1', mime: 'audio/ogg; codecs=opus', nome: undefined, voz: true });
  assert.match(meta[0].texto, /^\(mensagem sem texto/);

  const evo = lerWebhook('evolution', { event: 'messages.upsert', data: { key: { remoteJid: '5511999990001@s.whatsapp.net', id: 'E1', fromMe: false }, pushName: 'Clara',
    message: { audioMessage: { mimetype: 'audio/ogg; codecs=opus', ptt: true, fileLength: '4096' }, base64: OGG.toString('base64') } } });
  assert.equal(evo[0].midiaRef.tipo, 'audio');
  assert.equal(evo[0].midiaRef.voz, true);
  assert.equal(evo[0].midiaRef.base64, OGG.toString('base64'));
  assert.equal(evo[0].midiaRef.mensagem.key.id, 'E1');

  const waha = lerWebhook('waha', { event: 'message', payload: { id: 'W1', from: '5511999990001@c.us', fromMe: false, hasMedia: true,
    media: { url: 'http://localhost:3000/api/files/voz.oga', mimetype: 'audio/ogg; codecs=opus', filename: null } } });
  assert.deepEqual([waha[0].midiaRef.tipo, waha[0].midiaRef.url, waha[0].midiaRef.voz], ['audio', 'http://localhost:3000/api/files/voz.oga', true]);
  // o WAHA avisou a mídia mas não baixou (media.url nulo): entra só o aviso
  assert.equal(lerWebhook('waha', { event: 'message', payload: { id: 'W2', from: '5511999990001@c.us', hasMedia: true, media: { url: null, mimetype: 'audio/ogg' } } })[0].midiaRef, undefined);

  const zapi = lerWebhook('zapi', { type: 'ReceivedCallback', phone: '5511999990001', messageId: 'Z1', senderName: 'Clara',
    audio: { ptt: true, seconds: 10, audioUrl: 'https://armazenamento.exemplo/a.ogg', mimeType: 'audio/ogg; codecs=opus' } });
  assert.deepEqual(zapi[0].midiaRef, { tipo: 'audio', url: 'https://armazenamento.exemplo/a.ogg', mime: 'audio/ogg; codecs=opus', voz: true });
  const doc = lerWebhook('zapi', { type: 'ReceivedCallback', phone: '5511999990001', messageId: 'Z2', document: { documentUrl: 'https://armazenamento.exemplo/d', mimeType: 'application/pdf', fileName: 'contrato.pdf' } });
  assert.equal(doc[0].midiaRef.tipo, 'documento');

  // texto simples continua sem referência
  assert.equal(lerWebhook('zapi', { type: 'ReceivedCallback', phone: '5511999990001', messageId: 'Z3', text: { message: 'oi' } })[0].midiaRef, undefined);
  assert.equal(nomeDaMidiaRecebida({ tipo: 'audio', mime: 'audio/ogg; codecs=opus' }), 'audio.ogg');
  assert.equal(nomeDaMidiaRecebida({ tipo: 'documento', mime: 'application/pdf', nome: 'contrato.pdf' }), 'contrato.pdf');
  assert.equal(nomeDaMidiaRecebida({ tipo: 'documento', mime: 'application/pdf', nome: 'contrato' }), 'contrato.pdf');
});

test('download no provedor: Meta em dois passos com o token; WAHA no endereço cadastrado; Evolution pelo base64 do webhook', async () => {
  const { baixarMidiaRecebida } = await import('../src/wa-provedores.js');
  pedidosProvedor.length = 0;
  const m = await baixarMidiaRecebida('meta', { token: 'TOKEN-META' }, { tipo: 'audio', id: 'MIDIA1', mime: 'audio/ogg; codecs=opus', voz: true });
  assert.ok(m.buf.equals(OGG));
  assert.deepEqual([m.nome, m.voz], ['audio.ogg', true]);
  assert.deepEqual(pedidosProvedor.map((p) => [p.url, p.auth]), [['/v23.0/MIDIA1', 'Bearer TOKEN-META'], ['/baixar/meta', 'Bearer TOKEN-META']]);

  pedidosProvedor.length = 0;
  // o WAHA informa "localhost:3000"; o arquivo é buscado no endereço que o escritório cadastrou, com a chave dele
  const w = await baixarMidiaRecebida('waha', { url: baseFalso, apiKey: 'CHAVE-WAHA' }, { tipo: 'audio', url: 'http://localhost:3000/api/files/voz.oga', mime: 'audio/ogg' });
  assert.ok(w.buf.equals(OGG));
  assert.deepEqual(pedidosProvedor, [{ url: '/api/files/voz.oga', auth: 'CHAVE-WAHA' }]);

  const e = await baixarMidiaRecebida('evolution', { url: baseFalso, instancia: 'x', apiKey: 'k' }, { tipo: 'audio', mime: 'audio/ogg', base64: OGG.toString('base64') });
  assert.ok(e.buf.equals(OGG));
  // arquivo anunciado acima do limite nem é pedido; UAZAPI ainda não baixa
  assert.equal(await baixarMidiaRecebida('meta', { token: 't' }, { tipo: 'audio', id: 'MIDIA1', tamanho: 17 * 1024 * 1024 }), null);
  assert.equal(await baixarMidiaRecebida('uazapi', {}, { tipo: 'audio' }), null);
});

test('áudio para a transcrição local: WAV e OGG/Opus viram amostras; cortes de até 28 s no silêncio', async () => {
  const { decodificar, cortarEmTrechos } = await import('../src/audio-pcm.js');
  // WAV PCM 16 bits, 8 kHz, 0,5 s de tom
  const n = 4000;
  const wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0, 'latin1'); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8, 'latin1'); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36, 'latin1'); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) wav.writeInt16LE(Math.round(Math.sin(i / 3) * 16000), 44 + i * 2);
  const w = await decodificar(wav);
  assert.deepEqual([w.taxa, w.amostras.length], [8000, n]);
  assert.ok(Math.abs(w.amostras[5] - Math.sin(5 / 3) * 16000 / 32768) < 1e-3);

  let temOpus = true;
  try { await import('ogg-opus-decoder'); } catch { temOpus = false; }
  if (temOpus) {
    const o = await decodificar(OGG);
    assert.equal(o.taxa, 48000);
    assert.ok(Math.abs(o.amostras.length / o.taxa - 1) < 0.1, 'cerca de 1 segundo');
    assert.ok(o.amostras.some((v) => Math.abs(v) > 0.05), 'tem som');
  }

  // 70 s de "fala" com um silêncio de 1 s aos 25 s: o primeiro corte cai dentro do silêncio
  const taxa = 1000;
  const a = new Float32Array(70 * taxa).map((_, i) => (i >= 25000 && i < 26000 ? 0 : Math.sin(i) * 0.5));
  const trechos = cortarEmTrechos(a, taxa);
  assert.equal(trechos.length, 3);
  assert.ok(trechos[0].length >= 25000 && trechos[0].length <= 26000, `corte em ${trechos[0].length}`);
  assert.ok(trechos.every((t) => t.length <= 28 * taxa));
  assert.equal(trechos.reduce((s, t) => s + t.length, 0), a.length, 'nada se perde');
  // trecho mudo é descartado (o modelo inventa texto no silêncio)
  assert.equal(cortarEmTrechos(new Float32Array(5 * taxa), taxa).length, 0);
});

test('chave do escritório: OpenAI recebe o arquivo em multipart; Gemini recebe o áudio em base64', async () => {
  const { _motoresDeNuvem } = await import('../src/transcricao.js');
  const md = { mime: 'audio/ogg; codecs=opus', nome: 'audio.ogg' };
  let visto;
  const o = await _motoresDeNuvem.openai({ chave: 'sk-teste' }, OGG, md, async (url, op) => { visto = { url, op }; return new Response(JSON.stringify({ text: ' Bom dia, doutora. ' })); });
  assert.deepEqual(o, { texto: 'Bom dia, doutora.', motor: 'openai:gpt-transcribe' });
  assert.equal(visto.url, 'https://api.openai.com/v1/audio/transcriptions');
  assert.equal(visto.op.headers.Authorization, 'Bearer sk-teste');
  assert.equal(visto.op.body.get('model'), 'gpt-transcribe');
  assert.equal(visto.op.body.get('file').size, OGG.length);
  const g = await _motoresDeNuvem.gemini({ chave: 'g-teste', modelo: 'gemini-2.5-flash' }, OGG, md, async (url, op) => { visto = { url, corpo: JSON.parse(op.body), h: op.headers };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Bom dia.' }] } }] })); });
  assert.deepEqual(g, { texto: 'Bom dia.', motor: 'gemini:gemini-2.5-flash' });
  assert.match(visto.url, /models\/gemini-2\.5-flash:generateContent$/);
  assert.deepEqual(visto.corpo.contents[0].parts[1].inline_data, { mime_type: 'audio/ogg', data: OGG.toString('base64') });
  await assert.rejects(_motoresDeNuvem.openai({ chave: 'x' }, OGG, md, async () => new Response('{}', { status: 401 })), /chave inválida/);
});

test('do áudio à sugestão: recebe, toca, transcreve no clique, analisa; isolamento e travas', async () => {
  const { definirMotorLocal } = await import('../src/transcricao.js');
  const A = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Áudio', nome: 'Marina Dona', email: 'marina@audio.test', senha: 'SenhaForte123' } });
  assert.equal(A.status, 201);
  const cookie = A.cookie;

  // o contato manda uma mensagem de voz (simulador); antes, um texto para dar contexto
  await req('POST', '/api/whatsapp/inbox/simular', { cookie, corpo: { numero: '11988887777', nome: 'Clara Mendes', texto: 'Boa tarde, doutora' } });
  const sim = await req('POST', '/api/whatsapp/inbox/simular', { cookie, corpo: { numero: '11988887777', nome: 'Clara Mendes', arquivo_base64: OGG.toString('base64'), arquivo_nome: 'voz.ogg', voz: true } });
  assert.equal(sim.status, 200, JSON.stringify(sim.dados));
  const convId = sim.dados.conversa.id;
  const det = await req('GET', `/api/whatsapp/inbox/${convId}`, { cookie });
  const msg = det.dados.mensagens.find((m) => m.midia);
  assert.ok(msg, 'a mensagem de áudio aparece com a mídia');
  assert.deepEqual([msg.direcao, msg.texto, msg.midia.tipo, msg.midia.voz, msg.midia.transcricao.estado], ['entrada', '[áudio]', 'audio', true, null]);
  const midiaId = msg.midia.id;
  // o arquivo toca no painel
  const arq = await req('GET', `/api/whatsapp/midias/${midiaId}`, { cookie });
  assert.equal(arq.status, 200);
  assert.ok(arq.dados.equals(OGG));

  // situação: motor local não instalado nesta máquina de teste; a IA (Ollama) não transcreve
  const sit = await req('GET', '/api/whatsapp/transcricao', { cookie });
  assert.deepEqual([sit.dados.modo, sit.dados.local.pronto, sit.dados.chave.disponivel], ['local', false, false]);
  assert.match(sit.dados.local.instrucao, /npm run whisper|npm install/);
  // sem motor: o clique explica o que falta instalar
  const sem = await req('POST', `/api/whatsapp/midias/${midiaId}/transcrever`, { cookie, corpo: {} });
  assert.equal(sem.status, 503);
  assert.match(sem.dados.erro, /ainda não está instalada/);
  // "usar minha chave" só com OpenAI ou Gemini
  assert.equal((await req('PUT', '/api/whatsapp/transcricao', { cookie, corpo: { modo: 'chave' } })).status, 409);
  // análise antes da transcrição: não
  assert.equal((await req('POST', `/api/whatsapp/midias/${midiaId}/analisar`, { cookie, corpo: {} })).status, 409);

  // com o motor (falso): 202 na hora, pronta logo depois
  const chamadas = [];
  let soltar;
  definirMotorLocal((arquivo) => new Promise((ok) => { chamadas.push(arquivo); soltar = () => ok({ texto: 'Recebi uma carta do banco de R$ 3.400,00. A audiência do dia 20 continua marcada?', segundos: 28, motor: 'local:small' }); }));
  const t1 = await req('POST', `/api/whatsapp/midias/${midiaId}/transcrever`, { cookie, corpo: {} });
  assert.deepEqual([t1.status, t1.dados.transcricao.estado, t1.dados.motor], [202, 'fila', 'local']);
  // segundo clique enquanto trabalha: não entra duas vezes
  assert.equal((await req('POST', `/api/whatsapp/midias/${midiaId}/transcrever`, { cookie, corpo: {} })).status, 202);
  await esperar(() => chamadas.length === 1);
  assert.ok(fs.readFileSync(chamadas[0]).equals(OGG), 'o motor recebe o caminho do arquivo guardado');
  soltar();
  const pronta = await esperar(async () => { const r = await req('GET', `/api/whatsapp/midias/${midiaId}/transcricao`, { cookie }); return r.dados.transcricao.estado === 'pronta' ? r.dados.transcricao : null; });
  assert.match(pronta.texto, /carta do banco de R\$ 3\.400,00/);
  assert.equal(pronta.motor, 'local:small');
  assert.equal(chamadas.length, 1);
  // já pronta: o clique devolve o que tem, sem transcrever de novo
  const t2 = await req('POST', `/api/whatsapp/midias/${midiaId}/transcrever`, { cookie, corpo: {} });
  assert.deepEqual([t2.status, t2.dados.transcricao.estado], [200, 'pronta']);
  // a conversa já traz a transcrição junto da mídia
  const det2 = await req('GET', `/api/whatsapp/inbox/${convId}`, { cookie });
  assert.equal(det2.dados.mensagens.find((m) => m.midia).midia.transcricao.estado, 'pronta');

  // análise: a IA vê a transcrição e a conversa; a sugestão sem dado inventado chega à tela
  respostaIa = 'Claro! {"resumo":"Recebeu carta do banco de R$ 3.400,00 e pergunta se a audiência do dia 20 está mantida.","pedido":"Saber se precisa pagar e confirmar a audiência.","urgencia":"alta","sugestao":"Oi! Recebemos seu áudio. Pode nos mandar uma foto da carta do banco? Vamos conferir a audiência do dia 20 e já retornamos."}';
  pedidosIa = [];
  const an = await req('POST', `/api/whatsapp/midias/${midiaId}/analisar`, { cookie, corpo: {} });
  assert.equal(an.status, 200, JSON.stringify(an.dados));
  assert.deepEqual([an.dados.analise.urgencia, an.dados.analise.aviso], ['alta', null]);
  assert.match(an.dados.analise.sugestao, /foto da carta do banco/);
  assert.match(pedidosIa[0].messages[1].content, /TRANSCRIÇÃO DO ÁUDIO:\nRecebi uma carta do banco/);
  assert.match(pedidosIa[0].messages[1].content, /Contato: Boa tarde, doutora/);
  // guardada: pedir de novo não gasta a IA
  await req('POST', `/api/whatsapp/midias/${midiaId}/analisar`, { cookie, corpo: {} });
  assert.equal(pedidosIa.length, 1);
  // refazer: a IA inventa um prazo e promete resultado → a sugestão é descartada, o resumo fica
  respostaIa = '{"resumo":"Recebeu carta do banco.","pedido":"Saber se paga.","urgencia":"normal","sugestao":"Fique tranquila, você tem 15 dias para pagar e vamos ganhar."}';
  const an2 = await req('POST', `/api/whatsapp/midias/${midiaId}/analisar`, { cookie, corpo: { refazer: true } });
  assert.equal(an2.dados.analise.sugestao, '');
  assert.match(an2.dados.analise.aviso, /descartada/);
  assert.equal(an2.dados.analise.resumo, 'Recebeu carta do banco.');
  // IA fora do formato
  respostaIa = 'não sei';
  assert.equal((await req('POST', `/api/whatsapp/midias/${midiaId}/analisar`, { cookie, corpo: { refazer: true } })).status, 502);

  // motor que falha: o erro fica registrado e dá para tentar de novo
  definirMotorLocal(async () => { throw new Error('Áudio de 40 minutos: a transcrição local vai até 15 minutos.'); });
  await req('POST', `/api/whatsapp/midias/${midiaId}/transcrever`, { cookie, corpo: { refazer: true } });
  const errou = await esperar(async () => { const r = await req('GET', `/api/whatsapp/midias/${midiaId}/transcricao`, { cookie }); return r.dados.transcricao.estado === 'erro' ? r.dados.transcricao : null; });
  assert.match(errou.erro, /40 minutos/);

  // foto recebida entra na conversa, mas não é transcrita
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
  await req('POST', '/api/whatsapp/inbox/simular', { cookie, corpo: { numero: '11988887777', nome: 'Clara Mendes', texto: 'a carta', arquivo_base64: png.toString('base64'), arquivo_nome: 'carta.png' } });
  const det3 = await req('GET', `/api/whatsapp/inbox/${convId}`, { cookie });
  const foto = det3.dados.mensagens.find((m) => m.midia?.tipo === 'imagem');
  assert.deepEqual([foto.texto, foto.midia.transcricao], ['a carta', null]);
  assert.equal((await req('POST', `/api/whatsapp/midias/${foto.midia.id}/transcrever`, { cookie, corpo: {} })).status, 400);
  // arquivo de tipo não aceito no simulador
  assert.equal((await req('POST', '/api/whatsapp/inbox/simular', { cookie, corpo: { numero: '11988887777', arquivo_base64: Buffer.from('MZ executavel').toString('base64'), arquivo_nome: 'x.exe' } })).status, 400);

  // outro escritório não vê nem transcreve o áudio deste
  const B = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório B', nome: 'Bruno Dono', email: 'bruno@audio.test', senha: 'SenhaForte123' } });
  for (const [metodo, rota] of [['GET', `/api/whatsapp/midias/${midiaId}`], ['GET', `/api/whatsapp/midias/${midiaId}/transcricao`], ['POST', `/api/whatsapp/midias/${midiaId}/transcrever`], ['POST', `/api/whatsapp/midias/${midiaId}/analisar`]]) {
    assert.equal((await req(metodo, rota, { cookie: B.cookie, corpo: metodo === 'POST' ? {} : undefined })).status, 404, rota);
  }
  // só o responsável muda o modo
  const adv = await req('POST', '/api/equipe', { cookie, corpo: { nome: 'Lucas Adv', email: 'lucas@audio.test', papel: 'advogado' } });
  const loginAdv = await req('POST', '/api/auth/entrar', { corpo: { email: 'lucas@audio.test', senha: adv.dados.senha_provisoria } });
  assert.equal((await req('PUT', '/api/whatsapp/transcricao', { cookie: loginAdv.cookie, corpo: { modo: 'local' } })).status, 403);
  assert.equal((await req('PUT', '/api/whatsapp/transcricao', { cookie, corpo: { modo: 'local' } })).status, 200);
});
