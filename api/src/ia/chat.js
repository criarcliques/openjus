// Um turno do OpenJus IA: a pessoa pergunta, a IA consulta o escritório com as ferramentas (quantas vezes precisar,
// até MAX_PASSOS) e responde. As consultas rodam com a identidade de quem perguntou. O banco só é ocupado em blocos
// curtos (preparar, cada consulta, gravar): enquanto a IA pensa, nenhuma conexão fica presa.
import { comConta, linha, linhas, query, transacao } from '../db.js';
import { lerIa, PROVEDORES } from '../ia.js';
import { lerAjustes } from '../ajustes.js';
import { hoje } from '../datas.js';
import { conversar, pendenciaDaIa } from './provedores.js';
import { ErroIa } from './stream.js';
import { criarMascara } from './mascara.js';
import { ferramentasDe, ferramenta, motivoSemAcesso } from './ferramentas.js';
import { ajustarArgumentos, validarArgumentos } from './esquema.js';
import { promptDoChat } from './prompt.js';

export const MAX_PASSOS = 6;
const MAX_CHAMADAS_POR_PASSO = 4;
const MAX_HISTORICO = 16; // mensagens anteriores que voltam para a IA
const MAX_MENSAGEM_ANTIGA = 6000; // caracteres de cada uma (o que passar é cortado: histórico não pode estourar o custo do turno)
const MAX_RESULTADO = 14000; // caracteres de um resultado de consulta
export const MAX_PERGUNTA = 8000;
const limiteDiario = () => Number(process.env.IA_LIMITE_DIA) || 200;

/** O que do argumento pode ficar no registro: números, sim/não e datas. Texto livre (nome, termo de busca) não fica. */
export const argumentosParaRegistro = (args) => Object.fromEntries(Object.entries(args || {}).map(([k, v]) =>
  [k, typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) ? v : '…']));

const emTexto = (dados) => { const s = JSON.stringify(dados); return s.length > MAX_RESULTADO ? `${s.slice(0, MAX_RESULTADO)}… [resultado cortado: peça um período ou termo mais específico]` : s; };
/**
 * O histórico como os provedores exigem: começa por uma fala do usuário e alterna os papéis (Claude e Gemini recusam
 * conversa que começa pelo assistente; turnos com erro ficam fora e deixariam duas falas seguidas do mesmo lado).
 */
export function prepararHistorico(linhasDoBanco) {
  const saida = [];
  for (const m of linhasDoBanco) {
    const papel = m.papel === 'usuario' ? 'user' : 'assistant';
    const conteudo = m.conteudo.length > MAX_MENSAGEM_ANTIGA ? `${m.conteudo.slice(0, MAX_MENSAGEM_ANTIGA)}… [mensagem antiga cortada]` : m.conteudo;
    const anterior = saida.at(-1);
    if (!anterior && papel === 'assistant') continue;
    if (anterior?.papel === papel) anterior.conteudo += `\n\n${conteudo}`; else saida.push({ papel, conteudo });
  }
  return saida;
}

const tituloDe = (texto) => { const t = texto.replace(/\s+/g, ' ').trim(); return t.length > 60 ? `${t.slice(0, 57)}…` : t; };

/**
 * Executa o turno. emitir(evento, dados) leva cada passo para a tela. Nunca lança: erro vira evento 'erro'.
 * → { conversaId, mensagemId, estado }
 */
export async function executarTurno({ u, ctxProcessos, conversaId, texto, emitir, sinal, fetchFn, agora = new Date() }) {
  const naConta = (fn) => comConta(u.conta_id, fn, ctxProcessos);
  let prep;
  try {
    // numa transação: se algo falhar no meio, não sobra pergunta gravada sem resposta nem uso contado à toa
    prep = await naConta(() => transacao(async () => {
      const cfg = await lerIa();
      const pendencia = pendenciaDaIa(cfg);
      if (pendencia) throw pendencia;
      const { fuso } = await lerAjustes();
      const dia = hoje(agora, fuso);
      const uso = await linha('SELECT chamadas FROM ia_uso WHERE dia = $1 AND usuario_id = $2', [dia, u.id]);
      if ((uso?.chamadas || 0) >= limiteDiario()) throw new ErroIa('limite_diario', 'Você chegou ao limite de perguntas de hoje. Volta amanhã, ou o responsável aumenta o limite no servidor.');
      let conversa = conversaId ? await linha('SELECT id, titulo, nomes_conhecidos FROM ia_conversas WHERE id = $1 AND NOT arquivada', [conversaId]) : null;
      if (conversaId && !conversa) throw new ErroIa('conversa_inexistente', 'Conversa não encontrada.');
      const nova = !conversa;
      if (nova) conversa = await linha('INSERT INTO ia_conversas (usuario_id, titulo) VALUES ($1, $2) RETURNING id, titulo, nomes_conhecidos', [u.id, tituloDe(texto)]);
      const historico = nova ? [] : (await linhas(`SELECT papel, conteudo FROM ia_mensagens WHERE conversa_id = $1 AND estado <> 'erro' AND conteudo <> '' ORDER BY id DESC LIMIT $2`, [conversa.id, MAX_HISTORICO])).reverse();
      const msg = await linha(`INSERT INTO ia_mensagens (conversa_id, papel, conteudo) VALUES ($1, 'usuario', $2) RETURNING id`, [conversa.id, texto]);
      await query(`INSERT INTO ia_uso (dia, usuario_id, chamadas) VALUES ($1, $2, 1) ON CONFLICT (conta_id, dia, usuario_id) DO UPDATE SET chamadas = ia_uso.chamadas + 1`, [dia, u.id]);
      const habilidades = await linhas(`SELECT id, nome, quando_usar FROM habilidades WHERE ativa AND quando_usar <> '' ORDER BY lower(nome) LIMIT 40`);
      const escritorio = (await linha('SELECT nome FROM contas WHERE id = $1', [u.conta_id]))?.nome || '';
      // nomes de clientes escritos por extenso na pergunta: com IA na nuvem, também viram marcador
      const citados = PROVEDORES[cfg.provedor].nuvem ? (await linhas(`SELECT nome FROM clientes WHERE char_length(nome) >= 5 AND position(lower(nome) IN lower($1)) > 0 LIMIT 20`, [texto])).map((c) => c.nome) : [];
      return { cfg, fuso, dia, conversa, nova, historico, mensagemUsuarioId: msg.id, habilidades, escritorio, citados };
    }));
  } catch (e) {
    const erro = e instanceof ErroIa ? e : new ErroIa('interno', 'Não consegui começar a conversa. Tente de novo.');
    if (!(e instanceof ErroIa)) console.error('[ia] falha ao preparar o turno:', e.message);
    emitir('erro', { codigo: erro.codigo, mensagem: erro.message });
    return { conversaId: conversaId || null, mensagemId: null, estado: 'erro' };
  }

  const { cfg, fuso, dia, conversa, nova, historico, habilidades, escritorio } = prep;
  const nuvem = !!PROVEDORES[cfg.provedor].nuvem;
  const mascara = criarMascara(nuvem);
  mascara.conhecer([...(conversa.nomes_conhecidos || []), ...prep.citados, u.nome]);
  const disponiveis = ferramentasDe(u).filter((f) => f.nome !== 'habilidade_carregar' || habilidades.length);
  const mensagens = [
    { papel: 'system', conteudo: promptDoChat({ u, escritorio: mascara.ocultar(escritorio), hoje: dia, ferramentas: disponiveis, habilidades, mascarado: nuvem }) },
    ...prepararHistorico(historico).map((m) => ({ papel: m.papel, conteudo: mascara.ocultar(m.conteudo) })),
    { papel: 'user', conteudo: mascara.ocultar(texto) },
  ];
  emitir('inicio', { conversa_id: conversa.id, mensagem_usuario_id: prep.mensagemUsuarioId, provedor: PROVEDORES[cfg.provedor].nome, modelo: cfg.modelo, local: !nuvem });
  if (nova) emitir('titulo', { conversa_id: conversa.id, titulo: conversa.titulo });

  let resposta = ''; // já com os dados reais, como a pessoa lê
  const partes = [];
  const registro = []; // chamadas de ferramenta, para gravar no fim
  const uso = { entrada: 0, saida: 0 };
  let estado = 'ok';
  let erro = null;
  let consultas = 0; // numera as chamadas do turno: o id do provedor pode se repetir de um passo para o outro

  try {
    for (let passo = 1; passo <= MAX_PASSOS; passo += 1) {
      const ultimo = passo === MAX_PASSOS;
      if (ultimo) mensagens.push({ papel: 'user', conteudo: 'Você já fez consultas suficientes. Responda agora com o que encontrou, sem novas consultas.' });
      const fluxo = mascara.fluxo();
      let bruto = '';
      const chamadas = [];
      const soltar = (delta) => { if (delta) { resposta += delta; emitir('texto', { delta }); } };
      for await (const ev of conversar({ cfg, mensagens, ferramentas: ultimo ? [] : disponiveis, sinal, fetchFn })) {
        if (ev.tipo === 'texto') { bruto += ev.delta; soltar(fluxo.empurrar(ev.delta)); }
        else if (ev.tipo === 'chamada') chamadas.push(ev);
        else if (ev.tipo === 'uso') { uso.entrada += ev.entrada || 0; uso.saida += ev.saida || 0; }
      }
      soltar(fluxo.fim());
      if (!chamadas.length || ultimo) break;
      if (bruto.trim()) soltar('\n\n');
      const aceitas = chamadas.slice(0, MAX_CHAMADAS_POR_PASSO);
      mensagens.push({ papel: 'assistant', conteudo: bruto, chamadas: aceitas });
      for (const ch of aceitas) {
        if (sinal?.aborted) throw new ErroIa('cancelado', 'Resposta interrompida.');
        consultas += 1;
        const r = await executarFerramenta({ ch, idNaTela: `c${consultas}`, u, naConta, mascara, nuvem, fuso, agora, emitir, conversaId: conversa.id });
        partes.push(...r.partes);
        registro.push(r.registro);
        mensagens.push({ papel: 'tool', idChamada: ch.id, nomeFerramenta: ch.nome, conteudo: r.paraIa });
      }
    }
    if (!resposta.trim()) { estado = 'erro'; erro = 'A IA não devolveu resposta. Tente de novo ou reformule a pergunta.'; emitir('erro', { codigo: 'sem_resposta', mensagem: erro }); }
  } catch (e) {
    const ia = e instanceof ErroIa ? e : new ErroIa('interno', 'Algo deu errado ao responder. Tente de novo.');
    if (!(e instanceof ErroIa)) console.error('[ia] falha no turno:', e.message); // só a mensagem do erro: nunca a pergunta, a resposta ou os argumentos
    if (ia.codigo === 'cancelado' || sinal?.aborted) estado = 'cancelada';
    else { estado = 'erro'; erro = ia.message; emitir('erro', { codigo: ia.codigo, mensagem: ia.message }); }
  }

  let mensagemId = null;
  try {
    mensagemId = await naConta(async () => {
      const m = await linha(`INSERT INTO ia_mensagens (conversa_id, papel, conteudo, partes, estado, erro, provedor, modelo, tokens_entrada, tokens_saida)
        VALUES ($1, 'assistente', $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
      [conversa.id, resposta.trim(), JSON.stringify(partes), estado, erro ? erro.slice(0, 500) : null, cfg.provedor, cfg.modelo, uso.entrada, uso.saida]);
      for (const r of registro) await query('INSERT INTO ia_chamadas_ferramenta (conversa_id, mensagem_id, ferramenta, argumentos, resumo, estado, duracao_ms) VALUES ($1, $2, $3, $4, $5, $6, $7)', [conversa.id, m.id, r.ferramenta, JSON.stringify(r.argumentos), r.resumo, r.estado, r.duracaoMs]);
      await query('UPDATE ia_conversas SET ultima_mensagem_em = now(), nomes_conhecidos = $2 WHERE id = $1', [conversa.id, JSON.stringify(mascara.nomes().slice(0, 300))]);
      await query('UPDATE ia_uso SET tokens_entrada = tokens_entrada + $3, tokens_saida = tokens_saida + $4 WHERE dia = $1 AND usuario_id = $2', [dia, u.id, uso.entrada, uso.saida]);
      return m.id;
    });
  } catch (e) { console.error('[ia] falha ao gravar a resposta:', e.message); }
  emitir('uso', { tokens_entrada: uso.entrada, tokens_saida: uso.saida });
  emitir('fim', { conversa_id: conversa.id, mensagem_id: mensagemId, estado });
  return { conversaId: conversa.id, mensagemId, estado };
}

async function executarFerramenta({ ch, idNaTela, u, naConta, mascara, nuvem, fuso, agora, emitir, conversaId }) {
  const inicio = Date.now();
  const f = ferramenta(ch.nome);
  // a IA devolve marcadores nos argumentos ("[NOME_1]"): a consulta roda com o dado real
  const revelados = Object.fromEntries(Object.entries(ch.argumentos || {}).map(([k, v]) => [k, typeof v === 'string' ? mascara.revelar(v) : v]));
  const args = f ? ajustarArgumentos(f.parametros, revelados) : revelados;
  const recusar = (estado, mensagem) => ({
    partes: [], paraIa: JSON.stringify({ erro: mensagem }),
    registro: { ferramenta: /^[a-z][a-z0-9_]{2,60}$/.test(ch.nome) ? ch.nome : 'desconhecida', argumentos: {}, resumo: mensagem.slice(0, 200), estado, duracaoMs: Date.now() - inicio },
  });
  if (!f) return recusar('erro', 'Ferramenta inexistente. Use só as ferramentas apresentadas.');
  const semAcesso = motivoSemAcesso(f, u);
  if (semAcesso) return recusar('negada', semAcesso); // a IA nem recebe essa ferramenta; se pedir mesmo assim, é negada
  const erros = validarArgumentos(f.parametros, args);
  if (erros.length) return recusar('erro', `Argumentos inválidos: ${erros.join('; ')}.`);

  emitir('ferramenta_inicio', { id: idNaTela, nome: f.nome, chip: f.chip(args) });
  let r;
  try { r = await naConta(() => f.executar(args, { u, fuso, agora, nuvem, conversaId })); } catch (e) {
    console.error(`[ia] a consulta ${f.nome} falhou:`, e.message);
    r = { erro: 'A consulta falhou. Diga à pessoa que não foi possível consultar agora.' };
  }
  const estado = r.erro ? 'erro' : 'ok';
  const resumo = r.erro || r.resumo || 'consulta feita';
  mascara.conhecer(r.nomes);
  emitir('ferramenta_fim', { id: idNaTela, nome: f.nome, estado, resumo, cartao: r.cartao?.itens?.length ? r.cartao : null }); // lista vazia não vira cartão
  if (r.habilidade) emitir('habilidade', r.habilidade);
  if (r.proposta) emitir('proposta', r.proposta);
  return {
    partes: [{ tipo: 'ferramenta', nome: f.nome, chip: f.chip(args), resumo, estado }, ...(r.habilidade ? [{ tipo: 'habilidade', ...r.habilidade }] : []),
      ...(r.proposta ? [{ tipo: 'proposta', id: r.proposta.id }] : [])], // o conteúdo e o estado da proposta vêm de ia_propostas ao reabrir a conversa
    paraIa: r.erro ? JSON.stringify({ erro: r.erro }) : emTexto(mascara.ocultarValor(r.dados)),
    registro: { ferramenta: f.nome, argumentos: argumentosParaRegistro(args), resumo: String(resumo).slice(0, 500), estado, duracaoMs: Date.now() - inicio },
  };
}
