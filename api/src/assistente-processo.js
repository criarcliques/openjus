// OpenJus: assistente na página do processo e Habilidades do escritório.
//
// O assistente já sabe de qual processo se fala: recebe os fatos do processo (classe, vara, clientes, andamentos,
// publicações, prazos, tarefas e notas) e um pedido (resumir, próximos passos, mensagem ao cliente, minuta ou pergunta
// livre). Usa a IA configurada no escritório (Ollama local por padrão). As Habilidades são instruções que o escritório
// escreve uma vez e que entram em todo pedido do tipo escolhido.
//
// Limites: processo em segredo de justiça não vai para a IA; com provedor na nuvem, CPF, telefone, e-mail e os nomes
// dos clientes saem trocados por marcadores (src/sigilo.js) e voltam no texto final; a resposta é sempre rascunho.
import { linha, linhas, query } from './db.js';
import { falha, texto, opcao, booleano, depoisDaConexao } from './http.js';
import { exigirJuridico, exigirAdvogado } from './auth.js';
import { lerIa, gerarTexto, PROVEDORES } from './ia.js';
import { ocultar, revelar, novoMapa, AVISO_MARCADORES } from './sigilo.js';

export const PEDIDOS = {
  resumir: { nome: 'Resumir a situação', instrucao: 'Resuma a situação atual do processo para o advogado em até 8 linhas: em que fase está, o que aconteceu por último e o que está pendente.' },
  proximos_passos: { nome: 'Próximos passos', instrucao: 'Liste, em tópicos curtos, as providências que o escritório deve tomar agora neste processo, da mais urgente para a menos urgente. Para cada uma, diga o motivo com base nos fatos. Se houver prazo em aberto, comece por ele.' },
  mensagem_cliente: { nome: 'Mensagem para o cliente', instrucao: 'Escreva uma mensagem curta de WhatsApp para o cliente explicando o andamento em linguagem simples, sem juridiquês. Não prometa resultado, não diga chance de êxito, não cite valores e não dê prazo para decisão do juiz. Termine dizendo que o escritório segue acompanhando.' },
  peca: { nome: 'Minuta de petição', instrucao: 'Redija a minuta de uma petição simples (manifestação) adequada ao último ato do processo, com endereçamento, qualificação resumida, exposição e pedidos. Use só os fatos fornecidos. Onde faltar informação, escreva entre colchetes o que o advogado precisa preencher, como [fundamento] ou [valor]. Não cite jurisprudência nem número de artigo que não esteja nos fatos.' },
  livre: { nome: 'Pergunta', instrucao: 'Responda à pergunta do advogado sobre este processo.' },
};
const QUANDO = ['sempre', 'resumir', 'proximos_passos', 'mensagem_cliente', 'peca'];

const SISTEMA = [
  'Você é o assistente de um escritório de advocacia brasileiro e escreve em português do Brasil.',
  'Use apenas os fatos do processo fornecidos abaixo. Não invente número de processo, data, valor, nome, jurisprudência ou artigo de lei.',
  'Se um dado necessário não estiver nos fatos, diga que não consta e peça para o advogado conferir nos autos.',
  'Sua resposta é um rascunho que o advogado vai conferir. Seja direto e não use frases de abertura.',
].join(' ');

const dm = (d) => { const s = new Date(d).toISOString().slice(0, 10); return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`; };
const curto = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Fatos do processo em texto, e os nomes dos clientes (para ocultar quando a IA é na nuvem). */
export async function fatosParaAssistente(processoId) {
  const p = await linha('SELECT id, numero_cnj, tribunal, classe, orgao_julgador, nivel_sigilo, arquivado_em FROM processos WHERE id = $1', [processoId]);
  if (!p) return null;
  const clientes = await linhas(`SELECT c.nome, pc.polo FROM processo_clientes pc JOIN clientes c ON c.id = pc.cliente_id WHERE pc.processo_id = $1 ORDER BY c.nome`, [processoId]);
  const movs = await linhas('SELECT data_hora, nome FROM movimentacoes WHERE processo_id = $1 ORDER BY data_hora DESC LIMIT 25', [processoId]);
  const ints = await linhas(`SELECT data_publicacao, tipo_documento, texto FROM intimacoes WHERE processo_id = $1 AND NOT cancelada ORDER BY data_disponibilizacao DESC LIMIT 4`, [processoId]).catch(() => []);
  const prazos = await linhas(`SELECT descricao, vencimento FROM prazos WHERE processo_id = $1 AND situacao = 'aberto' ORDER BY vencimento LIMIT 10`, [processoId]);
  const tarefas = await linhas(`SELECT titulo, vencimento FROM tarefas WHERE processo_id = $1 AND situacao = 'aberta' ORDER BY vencimento NULLS LAST LIMIT 10`, [processoId]);
  const notas = await linhas(`SELECT autor_nome, texto, criado_em FROM notas WHERE entidade = 'processo' AND entidade_id = $1 ORDER BY criado_em DESC LIMIT 5`, [processoId]);
  const l = [];
  l.push(`Processo ${p.numero_cnj}${p.tribunal ? ` (${String(p.tribunal).toUpperCase()})` : ''}.`);
  if (p.classe) l.push(`Classe: ${p.classe}.`);
  if (p.orgao_julgador) l.push(`Órgão julgador: ${p.orgao_julgador}.`);
  if (p.arquivado_em) l.push('O escritório arquivou este processo no sistema.');
  l.push(clientes.length ? `Clientes do escritório no processo: ${clientes.map((c) => `${c.nome}${c.polo ? ` (polo ${c.polo})` : ''}`).join('; ')}.` : 'Nenhum cliente vinculado ao processo no sistema.');
  l.push(movs.length ? `Andamentos, do mais recente para o mais antigo:\n${movs.map((m) => `- ${dm(m.data_hora)}: ${curto(m.nome, 160)}`).join('\n')}` : 'Sem andamentos registrados.');
  if (ints.length) l.push(`Publicações recentes:\n${ints.map((i) => `- ${dm(i.data_publicacao)} (${i.tipo_documento || 'comunicação'}): ${curto(i.texto, 700)}`).join('\n')}`);
  l.push(prazos.length ? `Prazos em aberto:\n${prazos.map((z) => `- ${dm(z.vencimento)}: ${curto(z.descricao, 160)}`).join('\n')}` : 'Nenhum prazo em aberto no sistema.');
  if (tarefas.length) l.push(`Tarefas abertas:\n${tarefas.map((t) => `- ${t.vencimento ? dm(t.vencimento) : 'sem data'}: ${curto(t.titulo, 160)}`).join('\n')}`);
  if (notas.length) l.push(`Notas da equipe:\n${notas.map((n) => `- ${dm(n.criado_em)}, ${n.autor_nome.split(' ')[0]}: ${curto(n.texto, 300)}`).join('\n')}`);
  return { processo: p, texto: l.join('\n'), nomes: clientes.map((c) => c.nome) };
}

/** Monta o que vai para a IA. Puro: recebe fatos, pedido, pergunta e as habilidades que valem. */
export function montarPedido({ fatos, pedido, pergunta, habilidades = [], hoje }) {
  const h = habilidades.filter((x) => x.quando === 'sempre' || x.quando === pedido);
  const sistema = [SISTEMA, h.length ? `Instruções do escritório, que você deve seguir:\n${h.map((x) => `- ${x.nome}: ${String(x.instrucoes).slice(0, 4000)}`).join('\n')}` : ''].filter(Boolean).join('\n\n');
  const usuario = [`Hoje é ${hoje}.`, `FATOS DO PROCESSO\n${fatos}`, `PEDIDO\n${PEDIDOS[pedido].instrucao}${pergunta ? `\n${pergunta}` : ''}`].join('\n\n');
  return { sistema, usuario, usadas: h.map((x) => x.nome) };
}

export async function rotasAssistenteProcesso(req, caminho, corpo, u, _params, { fetchFn } = {}) {
  const m = req.method;
  let r;

  // ======================= HABILIDADES =======================
  if (caminho === '/api/habilidades' && m === 'GET') {
    return [200, { habilidades: await linhas('SELECT id, nome, quando, quando_usar, instrucoes, ativa, atualizado_em FROM habilidades ORDER BY lower(nome)'),
      pedidos: Object.entries(PEDIDOS).filter(([id]) => id !== 'livre').map(([id, p]) => ({ id, nome: p.nome })) }];
  }
  const lerHabilidade = () => ({
    nome: texto(corpo.nome, { campo: 'o nome', max: 80, obrigatorio: true }),
    quando: opcao(corpo.quando, QUANDO, { campo: 'quando usar', padrao: 'sempre' }),
    // quando_usar: a situação, em texto livre, em que o OpenJus IA (o chat) deve carregar esta habilidade; vazio = só no assistente do processo
    quando_usar: texto(corpo.quando_usar, { campo: 'a situação de uso', max: 400 }) || '',
    instrucoes: texto(corpo.instrucoes, { campo: 'as instruções', max: 25000, obrigatorio: true }),
    ativa: booleano(corpo.ativa, true),
  });
  if (caminho === '/api/habilidades' && m === 'POST') {
    exigirAdvogado(u); // a instrução muda o que a IA escreve para todo o escritório
    if ((await linha('SELECT count(*)::int AS n FROM habilidades')).n >= 40) falha(400, 'O escritório já tem 40 habilidades. Junte ou apague alguma.');
    const h = lerHabilidade();
    return [201, { habilidade: await linha('INSERT INTO habilidades (nome, quando, instrucoes, ativa, criado_por, quando_usar) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, nome, quando, quando_usar, instrucoes, ativa', [h.nome, h.quando, h.instrucoes, h.ativa, u.id, h.quando_usar]) }];
  }
  if ((r = caminho.match(/^\/api\/habilidades\/(\d+)$/)) && (m === 'PUT' || m === 'DELETE')) {
    exigirAdvogado(u);
    const id = Number(r[1]);
    if (!(await linha('SELECT 1 FROM habilidades WHERE id = $1', [id]))) falha(404, 'Habilidade não encontrada.');
    if (m === 'DELETE') { await query('DELETE FROM habilidades WHERE id = $1', [id]); return [200, { ok: true }]; }
    const h = lerHabilidade();
    return [200, { habilidade: await linha('UPDATE habilidades SET nome = $2, quando = $3, instrucoes = $4, ativa = $5, quando_usar = $6, atualizado_em = now() WHERE id = $1 RETURNING id, nome, quando, quando_usar, instrucoes, ativa', [id, h.nome, h.quando, h.instrucoes, h.ativa, h.quando_usar]) }];
  }

  // ======================= ASSISTENTE DO PROCESSO =======================
  if ((r = caminho.match(/^\/api\/processos\/(\d+)\/assistente$/)) && m === 'POST') {
    exigirJuridico(u);
    const pedido = opcao(corpo.pedido, Object.keys(PEDIDOS), { campo: 'pedido', padrao: 'resumir' });
    const pergunta = texto(corpo.pergunta, { campo: 'a pergunta', max: 1000 });
    if (pedido === 'livre' && (!pergunta || pergunta.length < 5)) falha(400, 'Escreva a pergunta.');
    const f = await fatosParaAssistente(Number(r[1]));
    if (!f) falha(404, 'Processo não encontrado.');
    if (Number(f.processo.nivel_sigilo) > 0) falha(403, 'Processo em segredo de justiça: o conteúdo não é enviado à IA.');
    const cfg = await lerIa();
    if (cfg.provedor === 'nenhum') falha(409, 'Nenhuma IA configurada. O responsável liga em Configurações › IA (o Ollama roda no servidor, sem custo).');
    const nuvem = !!PROVEDORES[cfg.provedor]?.nuvem;
    const habilidades = await linhas('SELECT nome, quando, instrucoes FROM habilidades WHERE ativa ORDER BY id');
    const mapa = novoMapa();
    const esconder = (s) => (nuvem ? ocultar(s, mapa, { nomes: f.nomes }) : s);
    const p = montarPedido({ fatos: esconder(f.texto), pedido, pergunta: pergunta ? esconder(pergunta) : null, habilidades,
      hoje: new Date().toLocaleDateString('pt-BR', { timeZone: process.env.APP_TIMEZONE || 'America/Sao_Paulo' }) });
    // os fatos já foram lidos: a espera pela IA acontece sem segurar a conexão do banco
    return depoisDaConexao(async () => {
      let saida;
      try {
        saida = await gerarTexto({ sistema: nuvem ? `${p.sistema}\n${AVISO_MARCADORES}` : p.sistema, usuario: p.usuario }, { cfg: { ...cfg, maxTokens: pedido === 'peca' ? 1800 : 900 }, fetchFn: fetchFn || fetch, lancarErro: true, ignorarPausa: true });
      } catch (e) { falha(502, `A IA não respondeu: ${String(e.message || e).slice(0, 200)}`); }
      if (!saida) falha(502, 'A IA não devolveu texto. Tente de novo.');
      return [200, { pedido, texto: nuvem ? revelar(saida, mapa) : saida, provedor: PROVEDORES[cfg.provedor].nome, na_nuvem: nuvem, habilidades: p.usadas,
        aviso: 'Rascunho gerado por IA a partir do que está no sistema. Confira nos autos antes de usar.' }];
    });
  }
  return null;
}
