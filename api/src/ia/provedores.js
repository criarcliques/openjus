// Conversa com ferramentas, em fluxo, para cada provedor de IA do escritório. HTTP direto, sem SDK (como src/ia.js).
// Cada adaptador traduz as mensagens e as ferramentas para o formato do provedor e devolve os MESMOS eventos:
//   { tipo: 'texto', delta }                       pedaço da resposta
//   { tipo: 'chamada', id, nome, argumentos }      pedido de ferramenta, já completo
//   { tipo: 'uso', entrada, saida, estimado? }     tokens
//   { tipo: 'fim', motivo: 'parada' | 'ferramentas' | 'limite_tokens' }
// Mensagem: { papel: 'system' | 'user' | 'assistant' | 'tool', conteudo, chamadas?, idChamada?, nomeFerramenta? }.
// Provedor sem ferramenta nativa (login com a conta, modelo local que não aceita) usa o protocolo em texto (ver porTexto).
import { PROVEDORES, VERSAO_ANTHROPIC, gerarTexto } from '../ia.js';
import { lerSse, lerNdjson, ErroIa } from './stream.js';
import { esquemaParaProvedor } from './esquema.js';

const MAX_SAIDA = 4000;
const lerJson = (texto) => { try { const v = JSON.parse(texto || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const estimar = (texto) => Math.ceil(String(texto || '').length / 3.5);

async function exigirOk(r, nome) {
  if (r.ok) return;
  await r.text().catch(() => ''); // o corpo do erro pode trazer trecho do pedido: não vai para a mensagem nem para o log
  if (r.status === 401 || r.status === 403) throw new ErroIa('chave_invalida', `${nome}: chave inválida ou sem acesso ao modelo.`);
  if (r.status === 429) throw new ErroIa('limite_provedor', `${nome}: limite de uso atingido. Tente de novo em instantes.`);
  if (r.status === 404) throw new ErroIa('modelo_inexistente', `${nome}: modelo não encontrado.`);
  throw new ErroIa(r.status === 400 ? 'pedido_recusado' : 'indisponivel', `${nome}: erro ${r.status}.`);
}
async function chamar(fetchFn, url, opcoes, nome) {
  try { return await fetchFn(url, opcoes); } catch (e) {
    if (opcoes.signal?.aborted || e.name === 'AbortError') throw new ErroIa('cancelado', 'Resposta interrompida.');
    throw new ErroIa('indisponivel', `${nome}: sem conexão com o serviço.`);
  }
}

// ---------------------------------------------------------------- OpenAI ----------------------------------------------------------------
async function* openai({ cfg, mensagens, ferramentas, sinal, fetchFn }) {
  const msgs = mensagens.map((m) => {
    if (m.papel === 'assistant') return { role: 'assistant', content: m.conteudo || null, ...(m.chamadas?.length ? { tool_calls: m.chamadas.map((c) => ({ id: c.id, type: 'function', function: { name: c.nome, arguments: JSON.stringify(c.argumentos || {}) } })) } : {}) };
    if (m.papel === 'tool') return { role: 'tool', tool_call_id: m.idChamada, content: m.conteudo };
    return { role: m.papel, content: m.conteudo };
  });
  const r = await chamar(fetchFn, 'https://api.openai.com/v1/chat/completions', {
    method: 'POST', signal: sinal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.chave}` },
    body: JSON.stringify({ model: cfg.modelo, stream: true, stream_options: { include_usage: true }, max_completion_tokens: MAX_SAIDA, messages: msgs,
      ...(ferramentas.length ? { tools: ferramentas.map((f) => ({ type: 'function', function: { name: f.nome, description: f.descricao, parameters: esquemaParaProvedor(f.parametros) } })) } : {}) }),
  }, 'ChatGPT API');
  await exigirOk(r, 'ChatGPT API');
  const parciais = []; // por índice: { id, nome, args }
  let motivo = 'parada';
  for await (const { dados } of lerSse(r, sinal)) {
    const j = lerJson(dados);
    if (j.usage) yield { tipo: 'uso', entrada: j.usage.prompt_tokens || 0, saida: j.usage.completion_tokens || 0 };
    const escolha = j.choices?.[0];
    if (!escolha) continue;
    if (escolha.delta?.content) yield { tipo: 'texto', delta: escolha.delta.content };
    for (const t of escolha.delta?.tool_calls || []) {
      const p = (parciais[t.index ?? 0] ??= { id: '', nome: '', args: '' });
      if (t.id) p.id = t.id;
      if (t.function?.name) p.nome += t.function.name;
      if (t.function?.arguments) p.args += t.function.arguments;
    }
    if (escolha.finish_reason === 'tool_calls') motivo = 'ferramentas';
    else if (escolha.finish_reason === 'length') motivo = 'limite_tokens';
  }
  const chamadas = parciais.filter((p) => p?.nome);
  for (const [i, p] of chamadas.entries()) yield { tipo: 'chamada', id: p.id || `c${i + 1}`, nome: p.nome, argumentos: lerJson(p.args) };
  yield { tipo: 'fim', motivo: chamadas.length ? 'ferramentas' : motivo };
}

// ---------------------------------------------------------------- Claude ----------------------------------------------------------------
async function* claude({ cfg, mensagens, ferramentas, sinal, fetchFn }) {
  const sistema = mensagens.filter((m) => m.papel === 'system').map((m) => m.conteudo).join('\n\n');
  const msgs = [];
  for (const m of mensagens) {
    if (m.papel === 'system') continue;
    if (m.papel === 'tool') {
      // os resultados de um mesmo passo vão juntos, numa mensagem de usuário
      const bloco = { type: 'tool_result', tool_use_id: m.idChamada, content: m.conteudo };
      const ultima = msgs.at(-1);
      if (ultima?.role === 'user' && Array.isArray(ultima.content) && ultima.content[0]?.type === 'tool_result') ultima.content.push(bloco);
      else msgs.push({ role: 'user', content: [bloco] });
    } else if (m.papel === 'assistant' && m.chamadas?.length) {
      msgs.push({ role: 'assistant', content: [...(m.conteudo ? [{ type: 'text', text: m.conteudo }] : []), ...m.chamadas.map((c) => ({ type: 'tool_use', id: c.id, name: c.nome, input: c.argumentos || {} }))] });
    } else msgs.push({ role: m.papel === 'assistant' ? 'assistant' : 'user', content: m.conteudo });
  }
  const r = await chamar(fetchFn, 'https://api.anthropic.com/v1/messages', {
    method: 'POST', signal: sinal, headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.chave, 'anthropic-version': VERSAO_ANTHROPIC },
    body: JSON.stringify({ model: cfg.modelo, max_tokens: MAX_SAIDA, stream: true, system: sistema, messages: msgs,
      ...(ferramentas.length ? { tools: ferramentas.map((f) => ({ name: f.nome, description: f.descricao, input_schema: esquemaParaProvedor(f.parametros) })) } : {}) }),
  }, 'Claude API');
  await exigirOk(r, 'Claude API');
  const blocos = {}; // por índice: { id, nome, args }
  let motivo = 'parada';
  let entrada = 0;
  let saida = 0;
  for await (const { dados } of lerSse(r, sinal)) {
    const j = lerJson(dados);
    if (j.type === 'message_start') entrada = j.message?.usage?.input_tokens || 0;
    else if (j.type === 'content_block_start' && j.content_block?.type === 'tool_use') blocos[j.index] = { id: j.content_block.id, nome: j.content_block.name, args: '' };
    else if (j.type === 'content_block_delta') {
      if (j.delta?.type === 'text_delta' && j.delta.text) yield { tipo: 'texto', delta: j.delta.text };
      else if (j.delta?.type === 'input_json_delta' && blocos[j.index]) blocos[j.index].args += j.delta.partial_json || '';
    } else if (j.type === 'message_delta') {
      saida = j.usage?.output_tokens || saida;
      const sr = j.delta?.stop_reason;
      if (sr === 'tool_use') motivo = 'ferramentas'; else if (sr === 'max_tokens') motivo = 'limite_tokens';
      else if (sr === 'refusal') throw new ErroIa('conteudo_recusado', 'Claude API: recusou o pedido.');
    } else if (j.type === 'error') throw new ErroIa('indisponivel', 'Claude API: erro durante a resposta.');
  }
  const chamadas = Object.values(blocos);
  for (const c of chamadas) yield { tipo: 'chamada', id: c.id, nome: c.nome, argumentos: lerJson(c.args) };
  yield { tipo: 'uso', entrada, saida };
  yield { tipo: 'fim', motivo: chamadas.length ? 'ferramentas' : motivo };
}

// ---------------------------------------------------------------- Gemini ----------------------------------------------------------------
async function* gemini({ cfg, mensagens, ferramentas, sinal, fetchFn }) {
  const sistema = mensagens.filter((m) => m.papel === 'system').map((m) => m.conteudo).join('\n\n');
  const conteudos = [];
  for (const m of mensagens) {
    if (m.papel === 'system') continue;
    if (m.papel === 'tool') {
      const parte = { functionResponse: { name: m.nomeFerramenta, response: { resultado: lerJsonOuTexto(m.conteudo) } } };
      const ultima = conteudos.at(-1);
      if (ultima?.role === 'user' && ultima.parts[0]?.functionResponse) ultima.parts.push(parte); else conteudos.push({ role: 'user', parts: [parte] });
    } else if (m.papel === 'assistant') {
      conteudos.push({ role: 'model', parts: [...(m.conteudo ? [{ text: m.conteudo }] : []), ...(m.chamadas || []).map((c) => ({ functionCall: { name: c.nome, args: c.argumentos || {} } }))] });
    } else conteudos.push({ role: 'user', parts: [{ text: m.conteudo }] });
  }
  const r = await chamar(fetchFn, `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.modelo)}:streamGenerateContent?alt=sse`, {
    method: 'POST', signal: sinal, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.chave },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: sistema }] }, contents: conteudos, generationConfig: { temperature: 0.2, maxOutputTokens: MAX_SAIDA },
      ...(ferramentas.length ? { tools: [{ functionDeclarations: ferramentas.map((f) => ({ name: f.nome, description: f.descricao, parameters: esquemaParaProvedor(f.parametros, { semAdicionais: true }) })) }] } : {}) }),
  }, 'Gemini API');
  await exigirOk(r, 'Gemini API');
  let n = 0;
  let motivo = 'parada';
  let uso = null;
  const chamadas = [];
  for await (const { dados } of lerSse(r, sinal)) {
    const j = lerJson(dados);
    if (j.usageMetadata) uso = { entrada: j.usageMetadata.promptTokenCount || 0, saida: j.usageMetadata.candidatesTokenCount || 0 };
    const c = j.candidates?.[0];
    for (const parte of c?.content?.parts || []) {
      if (parte.text) yield { tipo: 'texto', delta: parte.text };
      else if (parte.functionCall?.name) { n += 1; chamadas.push({ tipo: 'chamada', id: `g${n}`, nome: parte.functionCall.name, argumentos: parte.functionCall.args || {} }); }
    }
    if (c?.finishReason === 'MAX_TOKENS') motivo = 'limite_tokens';
    else if (c?.finishReason === 'SAFETY' || c?.finishReason === 'RECITATION') throw new ErroIa('conteudo_recusado', 'Gemini API: recusou o pedido.');
  }
  yield* chamadas;
  if (uso) yield { tipo: 'uso', ...uso };
  yield { tipo: 'fim', motivo: chamadas.length ? 'ferramentas' : motivo };
}
const lerJsonOuTexto = (s) => { try { return JSON.parse(s); } catch { return s; } };

// ---------------------------------------------------------------- Ollama ----------------------------------------------------------------
/**
 * Alguns modelos locais "pensam em voz alta" entre <think> e </think> mesmo com think desligado. Esse trecho não vai
 * para a pessoa. O texto chega aos pedaços, então a marca pode vir partida ("<thi" + "nk>"): o fim duvidoso fica retido.
 */
export function filtroDePensamento() {
  const ABRE = '<think>';
  const FECHA = '</think>';
  let dentro = false;
  let retido = '';
  const comecoDe = (texto, marca) => { for (let n = Math.min(marca.length - 1, texto.length); n > 0; n -= 1) if (marca.startsWith(texto.slice(-n))) return n; return 0; };
  return {
    empurrar(delta) {
      let texto = retido + delta;
      let saida = '';
      retido = '';
      for (;;) {
        const marca = dentro ? FECHA : ABRE;
        const i = texto.indexOf(marca);
        if (i < 0) {
          const n = comecoDe(texto, marca);
          if (!dentro) saida += texto.slice(0, texto.length - n);
          retido = n ? texto.slice(-n) : '';
          return saida;
        }
        if (!dentro) saida += texto.slice(0, i);
        texto = texto.slice(i + marca.length);
        dentro = !dentro;
      }
    },
    fim() { const r = dentro ? '' : retido; retido = ''; return r; },
  };
}

const semFerramentas = new Set(); // modelos locais que recusaram ferramentas: da próxima vez já vão pelo protocolo em texto
export function _zerarModelosSemFerramentas() { semFerramentas.clear(); }

async function* ollama(entrada) {
  const { cfg, mensagens, ferramentas, sinal, fetchFn } = entrada;
  const chave = `${cfg.url}|${cfg.modelo}`;
  if (ferramentas.length && semFerramentas.has(chave)) { yield* porTexto(entrada); return; }
  const msgs = mensagens.map((m) => {
    if (m.papel === 'assistant') return { role: 'assistant', content: m.conteudo || '', ...(m.chamadas?.length ? { tool_calls: m.chamadas.map((c) => ({ function: { name: c.nome, arguments: c.argumentos || {} } })) } : {}) };
    if (m.papel === 'tool') return { role: 'tool', content: m.conteudo, tool_name: m.nomeFerramenta };
    return { role: m.papel, content: m.conteudo };
  });
  const r = await chamar(fetchFn, `${cfg.url}/api/chat`, {
    method: 'POST', signal: sinal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: cfg.modelo, stream: true, think: false, options: { temperature: 0.2, num_predict: MAX_SAIDA }, messages: msgs,
      ...(ferramentas.length ? { tools: ferramentas.map((f) => ({ type: 'function', function: { name: f.nome, description: f.descricao, parameters: esquemaParaProvedor(f.parametros) } })) } : {}) }),
  }, 'Ollama');
  if (!r.ok) {
    const corpo = await r.text().catch(() => '');
    // modelo local que não aceita ferramentas: tenta de novo pelo protocolo em texto e lembra disso
    if (ferramentas.length && r.status === 400 && /does not support tools/i.test(corpo)) { semFerramentas.add(chave); yield* porTexto(entrada); return; }
    if (r.status === 404) throw new ErroIa('modelo_inexistente', `Ollama: o modelo ${cfg.modelo} não está instalado no servidor.`);
    throw new ErroIa('indisponivel', `Ollama: erro ${r.status}.`);
  }
  let n = 0;
  const chamadas = [];
  let texto = '';
  let uso = null;
  const pensamento = filtroDePensamento();
  const soltar = function* soltar(delta) { if (delta) { texto += delta; yield { tipo: 'texto', delta }; } };
  for await (const j of lerNdjson(r, sinal)) {
    if (j.error) throw new ErroIa('indisponivel', 'Ollama: erro durante a resposta.');
    if (j.message?.content) yield* soltar(pensamento.empurrar(j.message.content));
    for (const t of j.message?.tool_calls || []) {
      if (!t.function?.name) continue;
      n += 1;
      chamadas.push({ tipo: 'chamada', id: `o${n}`, nome: t.function.name, argumentos: typeof t.function.arguments === 'string' ? lerJson(t.function.arguments) : t.function.arguments || {} });
    }
    if (j.done) uso = j.prompt_eval_count !== undefined ? { entrada: j.prompt_eval_count || 0, saida: j.eval_count || 0 } : null;
  }
  yield* soltar(pensamento.fim());
  yield* chamadas;
  yield uso ? { tipo: 'uso', ...uso } : { tipo: 'uso', entrada: estimar(JSON.stringify(msgs)), saida: estimar(texto), estimado: true };
  yield { tipo: 'fim', motivo: chamadas.length ? 'ferramentas' : 'parada' };
}

// ---------------------------------------------------------------- protocolo em texto ----------------------------------------------------------------
export const REGRA_FERRAMENTA_EM_TEXTO = [
  'Para usar uma ferramenta, responda SOMENTE com um bloco de código markdown cuja etiqueta é ferramenta, contendo um JSON {"nome": "...", "argumentos": {...}} e nada mais.',
  'Use uma ferramenta por vez. Depois de receber o resultado, continue. Para responder à pessoa, escreva normalmente, sem esse bloco.',
].join(' ');

/** Lê a resposta do protocolo em texto. → { chamada: { nome, argumentos } } | { texto } | { invalida: true } */
export function lerRespostaEmTexto(texto, nomes) {
  const t = String(texto || '').trim();
  const m = /```ferramenta\s*([\s\S]*?)```/.exec(t);
  if (!m) return { texto: t };
  let j;
  try { j = JSON.parse(m[1].trim()); } catch { return { invalida: true }; }
  if (!j || typeof j.nome !== 'string' || !nomes.includes(j.nome)) return { invalida: true };
  return { chamada: { nome: j.nome, argumentos: j.argumentos && typeof j.argumentos === 'object' && !Array.isArray(j.argumentos) ? j.argumentos : {} } };
}

/** Provedor sem ferramenta nativa e sem fluxo: uma chamada de texto por passo (src/ia.js), com as ferramentas descritas no pedido. */
async function* porTexto({ cfg, mensagens, ferramentas, sinal, fetchFn }) {
  const sistema = [
    mensagens.filter((m) => m.papel === 'system').map((m) => m.conteudo).join('\n\n'),
    ...(ferramentas.length ? ['FERRAMENTAS DISPONÍVEIS', ...ferramentas.map((f) => `- ${f.nome}: ${f.descricao} Parâmetros: ${JSON.stringify(esquemaParaProvedor(f.parametros).properties || {})}`), REGRA_FERRAMENTA_EM_TEXTO] : []),
  ].join('\n');
  const conversa = mensagens.filter((m) => m.papel !== 'system').map((m) => {
    if (m.papel === 'tool') return `RESULTADO DA FERRAMENTA ${m.nomeFerramenta}:\n${m.conteudo}`;
    if (m.papel === 'assistant') return `ASSISTENTE: ${m.conteudo || ''}${(m.chamadas || []).map((c) => `\n(usou a ferramenta ${c.nome})`).join('')}`;
    return `USUÁRIO: ${m.conteudo}`;
  }).join('\n\n');
  const nomes = ferramentas.map((f) => f.nome);
  let usuario = `${conversa}\n\nASSISTENTE:`;
  for (let tentativa = 0; tentativa < 2; tentativa += 1) {
    if (sinal?.aborted) throw new ErroIa('cancelado', 'Resposta interrompida.');
    let bruto;
    try { bruto = await gerarTexto({ sistema, usuario }, { cfg: { ...cfg, maxTokens: MAX_SAIDA }, fetchFn, ignorarPausa: true, lancarErro: true }); } catch (e) { throw new ErroIa('indisponivel', e.message); }
    const lido = ferramentas.length ? lerRespostaEmTexto(bruto, nomes) : { texto: String(bruto || '').trim() };
    if (lido.invalida && tentativa === 0) { usuario += `\n${bruto}\n\nRESULTADO: o bloco ferramenta veio inválido. Use um nome da lista e JSON válido, ou responda em texto.\n\nASSISTENTE:`; continue; }
    yield { tipo: 'uso', entrada: estimar(sistema + usuario), saida: estimar(bruto), estimado: true };
    if (lido.chamada) { yield { tipo: 'chamada', id: `t${Date.now().toString(36)}`, ...lido.chamada }; yield { tipo: 'fim', motivo: 'ferramentas' }; return; }
    const texto = lido.invalida ? String(bruto || '').replace(/```ferramenta[\s\S]*?```/g, '').trim() : lido.texto;
    if (texto) yield { tipo: 'texto', delta: texto };
    yield { tipo: 'fim', motivo: 'parada' };
    return;
  }
}

const ADAPTADORES = { openai, claude, gemini, ollama, chatgpt_conta: porTexto, claude_conta: porTexto };

/** A IA do escritório pode conversar? → null se sim, ou ErroIa('sem_provedor') com a explicação. */
export function pendenciaDaIa(cfg) {
  const p = PROVEDORES[cfg?.provedor];
  if (!p || cfg.provedor === 'nenhum') return new ErroIa('sem_provedor', 'Nenhuma IA ligada no escritório. O responsável liga em Configurações › WhatsApp › IA (o Ollama roda no servidor, sem custo).');
  if (p.chave && !cfg.chave) return new ErroIa('sem_provedor', `${p.nome}: falta a chave de API.`);
  if (p.conta && !(cfg.provedor === 'claude_conta' ? cfg.conta_claude : cfg.conta)) return new ErroIa('sem_provedor', `${p.nome}: entre com a conta primeiro.`);
  if (p.nuvem && !cfg.aceite_nuvem) return new ErroIa('sem_provedor', `${p.nome}: o responsável ainda não autorizou enviar dados para a nuvem.`);
  return null;
}

/** Um turno da conversa com a IA. Gerador de eventos (ver o topo do arquivo). */
export async function* conversar({ cfg, mensagens, ferramentas = [], sinal, fetchFn = fetch }) {
  const pendencia = pendenciaDaIa(cfg);
  if (pendencia) throw pendencia;
  const tempoMax = Number(process.env.IA_TEMPO_MAX_MS) || 300000;
  const limite = AbortSignal.timeout(tempoMax);
  const junto = sinal ? AbortSignal.any([sinal, limite]) : limite;
  try {
    yield* ADAPTADORES[cfg.provedor]({ cfg, mensagens, ferramentas, sinal: junto, fetchFn });
  } catch (e) {
    if (e instanceof ErroIa) throw e;
    if (sinal?.aborted) throw new ErroIa('cancelado', 'Resposta interrompida.');
    if (limite.aborted) throw new ErroIa('sem_resposta', 'A IA demorou demais para responder.');
    throw new ErroIa('indisponivel', `${PROVEDORES[cfg.provedor].nome}: a resposta foi interrompida.`);
  }
}
