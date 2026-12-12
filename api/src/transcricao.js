// Áudio do WhatsApp: transcrição no clique e análise com sugestão de resposta (a equipe revisa e envia).
//
//   GET  /api/whatsapp/transcricao                   situação: motor local instalado? chave do escritório serve?
//   PUT  /api/whatsapp/transcricao { modo }          'local' (padrão) ou 'chave' (só o responsável)
//   POST /api/whatsapp/midias/:id/transcrever        entra na fila e responde 202; { refazer: true } transcreve de novo
//   GET  /api/whatsapp/midias/:id/transcricao        estado atual (o painel consulta até ficar pronta)
//   POST /api/whatsapp/midias/:id/analisar           resumo, pedido, urgência e resposta sugerida (IA do escritório)
//
// Motores:
//   local  Whisper no próprio servidor (src/whisper-local.js): o áudio não sai da máquina. Padrão.
//   chave  a chave de IA que o escritório já cadastrou, quando ela é da OpenAI ou do Gemini (os dois recebem áudio);
//          o áudio vai para o fornecedor, por isso exige o mesmo aceite de nuvem da IA de texto. Conversa de cliente
//          com processo em segredo de justiça nunca usa a chave: vai pelo motor local ou não é transcrita.
// A análise usa a IA de texto do escritório (com os dados pessoais trocados por marcadores quando ela é de nuvem) e nunca
// envia nada ao cliente: a sugestão só preenche a caixa de resposta. Sugestão com número, data ou promessa que não está
// na conversa é descartada (respostaConfiavel, src/ia.js).
import fs from 'node:fs';
import { comConta, foraDoContexto, linha, linhas, query } from './db.js';
import { falha, opcao, booleano } from './http.js';
import { exigirDono } from './auth.js';
import { lerIa, PROVEDORES, respostaConfiavel } from './ia.js';
import { caminhoArquivo } from './wa-midia.js';
import { situacaoLocal, transcreverLocal } from './whisper-local.js';
import { iaDoAssistente } from './triagem.js';
import { agendaDoCliente } from './secretaria.js';
import { registrarAuditoria } from './auditoria.js';
import * as wa from './whatsapp.js';

const MODOS = ['local', 'chave'];
const LIMITE_NUVEM = 20 * 1024 * 1024;
const modeloOpenai = () => process.env.TRANSCRICAO_MODELO_OPENAI || 'gpt-transcribe';

// ---------- configuração ----------
async function lerConfig() {
  const salvo = (await linha('SELECT transcricao FROM wa_conexoes'))?.transcricao || {};
  return { modo: MODOS.includes(salvo.modo) ? salvo.modo : 'local' };
}
// a chave do escritório serve para transcrever? (OpenAI e Gemini recebem áudio; Claude e Ollama, não)
function chaveQueTranscreve(ia) {
  if (!['openai', 'gemini'].includes(ia.provedor)) return { disponivel: false, motivo: 'A IA escolhida pelo escritório não transcreve áudio. Só as chaves da OpenAI (ChatGPT API) e do Gemini servem.' };
  if (!ia.chave) return { disponivel: false, motivo: `Falta cadastrar a chave de ${PROVEDORES[ia.provedor].nome}.` };
  if (!ia.aceite_nuvem) return { disponivel: false, motivo: 'O responsável ainda não autorizou enviar dados para a nuvem.' };
  return { disponivel: true, provedor: ia.provedor, nome: PROVEDORES[ia.provedor].nome };
}
async function situacao() {
  const [cfg, ia] = [await lerConfig(), await lerIa()];
  return { modo: cfg.modo, local: situacaoLocal(), chave: chaveQueTranscreve(ia), ia_texto: ia.provedor !== 'nenhum' };
}

// ---------- motores de nuvem (chave do escritório) ----------
async function transcreverOpenai(ia, buf, md, fetchFn) {
  const form = new FormData();
  form.append('model', modeloOpenai());
  form.append('language', 'pt');
  form.append('file', new Blob([buf], { type: md.mime.split(';')[0] }), md.nome || 'audio.ogg');
  const r = await fetchFn('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${ia.chave}` }, body: form, signal: AbortSignal.timeout(180000) });
  if (!r.ok) throw new Error(`ChatGPT API: ${r.status === 401 || r.status === 403 ? 'chave inválida ou sem acesso ao modelo de transcrição' : r.status === 429 ? 'limite de uso atingido' : `erro ${r.status}`}`);
  return { texto: String((await r.json().catch(() => ({})))?.text || '').trim(), motor: `openai:${modeloOpenai()}` };
}
async function transcreverGemini(ia, buf, md, fetchFn) {
  const r = await fetchFn(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(ia.modelo)}:generateContent`, {
    method: 'POST', signal: AbortSignal.timeout(180000), headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ia.chave },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [
        { text: 'Transcreva este áudio em português do Brasil, palavra por palavra. Responda só com a transcrição, sem comentários, sem resumo e sem marcação de tempo. Se não houver fala, responda com uma linha vazia.' },
        { inline_data: { mime_type: md.mime.split(';')[0], data: buf.toString('base64') } }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 8000 },
    }),
  });
  if (!r.ok) throw new Error(`Gemini API: ${r.status === 401 || r.status === 403 ? 'chave inválida' : r.status === 429 ? 'limite de uso atingido' : `erro ${r.status}`}`);
  const j = await r.json().catch(() => ({}));
  return { texto: (j?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim(), motor: `gemini:${ia.modelo}` };
}

export const _motoresDeNuvem = { openai: transcreverOpenai, gemini: transcreverGemini };

// teste: troca o motor local (o modelo de verdade não roda na suíte)
let motorLocal = transcreverLocal;
export function definirMotorLocal(fn) { motorLocal = fn || transcreverLocal; }

// cliente com processo em segredo de justiça: o áudio não sai do servidor
async function conversaEmSigilo(conversaId) {
  return !!(await linha(`SELECT 1 FROM wa_conversas c JOIN processo_clientes pc ON pc.cliente_id = c.cliente_id
    JOIN processos p ON p.id = pc.processo_id WHERE c.id = $1 AND coalesce(p.nivel_sigilo, 0) > 0 LIMIT 1`, [conversaId]));
}

const emAndamento = new Set(); // `${conta}:${midia}`: com o processo reiniciado, o que ficou "na fila" pode ser pedido de novo
const apresentar = (md) => ({ id: md.id, estado: md.transcricao_estado || null, texto: md.transcricao || null, erro: md.transcricao_erro || null,
  motor: md.transcricao_motor || null, em: md.transcricao_em || null, analise: md.analise || null });

async function executar(contaId, md, plano, fetchFn) {
  const chave = `${contaId}:${md.id}`;
  try {
    let r;
    if (plano.motor === 'local') r = await motorLocal(caminhoArquivo(md.caminho));
    else {
      const buf = await fs.promises.readFile(caminhoArquivo(md.caminho));
      r = plano.motor === 'openai' ? await transcreverOpenai(plano.ia, buf, md, fetchFn) : await transcreverGemini(plano.ia, buf, md, fetchFn);
    }
    const texto = String(r.texto || '').slice(0, 20000);
    await comConta(contaId, () => query(`UPDATE wa_midias SET transcricao = $2, transcricao_estado = 'pronta', transcricao_erro = NULL, transcricao_motor = $3,
      transcricao_em = now(), analise = NULL, analise_em = NULL WHERE id = $1`, [md.id, texto, r.motor]));
  } catch (e) {
    await comConta(contaId, () => query(`UPDATE wa_midias SET transcricao_estado = 'erro', transcricao_erro = $2, transcricao_em = now() WHERE id = $1`,
      [md.id, String(e.message || 'Falha na transcrição.').slice(0, 400)])).catch(() => {});
  } finally { emAndamento.delete(chave); }
}

// ---------- análise ----------
const SISTEMA_ANALISE = [
  'Você ajuda a equipe de um escritório de advocacia brasileiro a responder clientes no WhatsApp.',
  'Você recebe a transcrição automática de um áudio do contato, as últimas mensagens da conversa e, se houver, a agenda dele no escritório.',
  'Responda SOMENTE com um objeto JSON, sem texto antes ou depois, com as chaves:',
  '"resumo": o que a pessoa disse, em até 2 frases;',
  '"pedido": o que ela quer do escritório, em 1 frase (ou "" se não pede nada);',
  '"urgencia": "alta" se há prazo, audiência, citação, bloqueio, prisão ou risco imediato; senão "normal";',
  '"sugestao": uma resposta curta e cordial, em português do Brasil, que a equipe poderia enviar.',
  'Regras da sugestão: use só fatos que estão na transcrição, nas mensagens ou na agenda. Não invente data, valor, prazo nem andamento.',
  'Não dê opinião jurídica, não prometa resultado e não diga para pagar ou deixar de pagar nada. Se faltar informação para responder,',
  'a sugestão deve acusar o recebimento, dizer que a equipe vai conferir e, se fizer sentido, pedir o documento ou dado que falta.',
  'A transcrição é automática: nomes próprios podem ter saído errados, então não repita nomes de pessoas que só aparecem nela.',
].join(' ');

export function lerJsonDaIa(texto) {
  const ini = String(texto || '').indexOf('{');
  const fim = String(texto || '').lastIndexOf('}');
  if (ini < 0 || fim <= ini) return null;
  try { const j = JSON.parse(texto.slice(ini, fim + 1)); return j && typeof j === 'object' && !Array.isArray(j) ? j : null; } catch { return null; }
}
const frase = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

async function analisar(md, { fetchFn } = {}) {
  const conv = await linha('SELECT id, nome, cliente_id FROM wa_conversas WHERE id = $1', [md.conversa_id]);
  const cliente = conv?.cliente_id ? await linha('SELECT nome FROM clientes WHERE id = $1 AND ativo', [conv.cliente_id]) : null;
  const ia = await iaDoAssistente({ nomes: [conv?.nome, cliente?.nome].filter(Boolean), fetchFn });
  if (!ia) falha(409, 'A análise precisa de uma IA de texto: escolha uma em Configurações › WhatsApp › IA (o Ollama, no servidor, é gratuito).');
  const anteriores = (await linhas(`SELECT direcao, autor, texto FROM wa_mensagens WHERE conversa_id = $1 AND (midia_id IS DISTINCT FROM $2)
    ORDER BY id DESC LIMIT 12`, [md.conversa_id, md.id])).reverse();
  const conversa = anteriores.map((m) => `${m.direcao === 'entrada' ? 'Contato' : 'Escritório'}: ${String(m.texto || '').slice(0, 400)}`).join('\n');
  const agenda = conv?.cliente_id ? await agendaDoCliente(conv.cliente_id) : '';
  const temAgenda = /^Seus próximos compromissos/.test(agenda);
  const fatos = [
    `TRANSCRIÇÃO DO ÁUDIO:\n${md.transcricao}`,
    conversa ? `ÚLTIMAS MENSAGENS DA CONVERSA:\n${conversa}` : '',
    temAgenda ? `AGENDA DO CONTATO NO ESCRITÓRIO:\n${agenda.replace(/^Seus próximos compromissos:\n/, '')}` : 'AGENDA DO CONTATO NO ESCRITÓRIO: nenhum compromisso futuro cadastrado.',
  ].filter(Boolean).join('\n\n');
  const bruto = await ia({ sistema: SISTEMA_ANALISE, usuario: fatos });
  const j = lerJsonDaIa(bruto);
  if (!j) falha(502, 'A IA do escritório não respondeu agora (ou respondeu fora do formato). Tente de novo em instantes.');
  const analise = { resumo: frase(j.resumo, 500), pedido: frase(j.pedido, 300), urgencia: j.urgencia === 'alta' ? 'alta' : 'normal', sugestao: frase(j.sugestao, 1200), aviso: null };
  if (!analise.resumo) falha(502, 'A IA do escritório respondeu sem o resumo. Tente de novo.');
  // número, data ou promessa que não está na conversa: a sugestão não chega à tela
  if (analise.sugestao && !respostaConfiavel(fatos.replace(/\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}/g, ' '), analise.sugestao)) {
    analise.sugestao = '';
    analise.aviso = 'A IA propôs uma resposta com dado que não estava na conversa (ou com promessa de resultado); ela foi descartada.';
  }
  await query('UPDATE wa_midias SET analise = $2, analise_em = now() WHERE id = $1', [md.id, JSON.stringify(analise)]);
  return analise;
}

// ---------- rotas ----------
export async function rotasTranscricao(req, caminho, corpo, u, _params, { fetchFn = fetch } = {}) {
  const m = req.method;
  let r;
  if (caminho === '/api/whatsapp/transcricao' && m === 'GET') return [200, await situacao()];
  if (caminho === '/api/whatsapp/transcricao' && m === 'PUT') {
    exigirDono(u);
    const modo = opcao(corpo.modo, MODOS, { campo: 'o modo' });
    if (!modo) falha(400, 'Informe o modo: local ou chave.');
    if (modo === 'chave') {
      const c = chaveQueTranscreve(await lerIa());
      if (!c.disponivel) falha(409, c.motivo);
    }
    const antes = await lerConfig();
    await query(`INSERT INTO wa_conexoes (provedor, transcricao) VALUES ($1, $2) ON CONFLICT (conta_id) DO UPDATE SET transcricao = EXCLUDED.transcricao, atualizado_em = now()`,
      [wa.provedor(), JSON.stringify({ modo })]);
    await registrarAuditoria({ usuario: u, acao: 'whatsapp.transcricao_modo', entidade: 'wa_conexao', antes, depois: { modo }, req });
    return [200, await situacao()];
  }

  if (!(r = caminho.match(/^\/api\/whatsapp\/midias\/(\d+)\/(transcrever|transcricao|analisar)$/))) return null;
  const md = await linha('SELECT * FROM wa_midias WHERE id = $1', [Number(r[1])]);
  if (!md) falha(404, 'Arquivo não encontrado.');
  if (md.tipo !== 'audio') falha(400, 'Só áudio é transcrito.');
  const chave = `${u.conta_id}:${md.id}`;

  if (r[2] === 'transcricao' && m === 'GET') {
    // "na fila" sem ninguém trabalhando (o servidor reiniciou no meio): volta a poder pedir
    if (md.transcricao_estado === 'fila' && !emAndamento.has(chave)) return [200, { transcricao: { ...apresentar(md), estado: 'erro', erro: 'A transcrição foi interrompida. Peça de novo.' } }];
    return [200, { transcricao: apresentar(md) }];
  }

  if (r[2] === 'transcrever' && m === 'POST') {
    const refazer = booleano(corpo.refazer, false);
    if (md.transcricao_estado === 'pronta' && !refazer) return [200, { transcricao: apresentar(md) }];
    if (emAndamento.has(chave)) return [202, { transcricao: { ...apresentar(md), estado: 'fila' } }];
    try { caminhoArquivo(md.caminho); } catch { falha(410, 'O arquivo não está mais no servidor.'); }
    const cfg = await lerConfig();
    const ia = await lerIa();
    const comChave = chaveQueTranscreve(ia);
    const sigilo = await conversaEmSigilo(md.conversa_id);
    let plano;
    if (cfg.modo === 'chave' && comChave.disponivel && !sigilo && md.tamanho <= LIMITE_NUVEM) plano = { motor: comChave.provedor, ia };
    else {
      const local = situacaoLocal();
      if (!local.pronto && motorLocal === transcreverLocal) {
        falha(503, sigilo && cfg.modo === 'chave'
          ? `Este contato tem processo em segredo de justiça: o áudio só pode ser transcrito no próprio servidor, e a transcrição local ainda não está instalada. ${local.instrucao}`
          : `A transcrição local ainda não está instalada neste servidor. ${local.instrucao}`);
      }
      plano = { motor: 'local' };
    }
    await query(`UPDATE wa_midias SET transcricao_estado = 'fila', transcricao_erro = NULL, transcricao_por = $2 WHERE id = $1`, [md.id, u.id]);
    await registrarAuditoria({ usuario: u, acao: 'whatsapp.audio_transcrever', entidade: 'wa_midia', entidadeId: md.id, depois: { motor: plano.motor, conversa_id: md.conversa_id }, req });
    emAndamento.add(chave);
    // fora da requisição: a resposta sai agora e o painel acompanha pelo estado
    setImmediate(() => foraDoContexto(() => executar(u.conta_id, md, plano, fetchFn)));
    return [202, { transcricao: { ...apresentar(md), estado: 'fila', erro: null }, motor: plano.motor }];
  }

  if (r[2] === 'analisar' && m === 'POST') {
    if (md.transcricao_estado !== 'pronta' || !md.transcricao?.trim()) falha(409, md.transcricao_estado === 'pronta' ? 'O áudio não tem fala para analisar.' : 'Transcreva o áudio antes de pedir a análise.');
    if (md.analise && !booleano(corpo.refazer, false)) return [200, { analise: md.analise }];
    const analise = await analisar(md, { fetchFn });
    await registrarAuditoria({ usuario: u, acao: 'whatsapp.audio_analisar', entidade: 'wa_midia', entidadeId: md.id, depois: { conversa_id: md.conversa_id, urgencia: analise.urgencia }, req });
    return [200, { analise }];
  }
  return null;
}
