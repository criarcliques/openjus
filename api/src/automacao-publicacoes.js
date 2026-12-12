// OpenJus: publicação vira prazo e tarefa sozinha.
//
// Quando chega uma intimação nova do DJEN, o sistema lê o texto, descobre a providência e o prazo, calcula o
// vencimento pelo calendário do tribunal e cria: (1) o prazo, marcado "a conferir", e (2) a tarefa no quadro, já com
// responsável. Duas leituras, nesta ordem:
//   - regras: o prazo escrito no próprio texto ("no prazo de 15 (quinze) dias") e, sem ele, a tabela do Rito por tipo
//     de ato (src/movimentos.js);
//   - IA do escritório (Ollama por padrão): lê o texto com os dados pessoais trocados por marcadores (src/sigilo.js) e
//     devolve providência, prazo e resumo.
// Se as duas divergem, vale o prazo MENOR, e a divergência fica escrita na tarefa. Nada aqui dispensa a conferência
// do advogado: o prazo nasce com conferido_em vazio e a intimação continua como não lida.
import { linha, linhas, transacao, ctx, comConta, foraDoContexto } from './db.js';
import { falha, booleano } from './http.js';
import { exigirAdvogado, exigirJuridico } from './auth.js';
import { gerarTexto, lerIa } from './ia.js';
import { ocultar, novoMapa, revelar } from './sigilo.js';
import { calcularVencimento, somarDias, hoje } from './datas.js';
import { calendarioDoTribunal, anosDoPrazo } from './calendarios.js';
import { lerAjustes } from './ajustes.js';
import { lerConfig, gravarConfig } from './openjus-comum.js';

const POR_LOTE = 20; // intimações lidas por rodada (a 1ª consulta de uma OAB pode trazer muitas)
const MAX_TEXTO_IA = 6000;

// ---------- leitura por regras ----------
const NUMEROS = { cinco: 5, oito: 8, dez: 10, quinze: 15, vinte: 20, trinta: 30, quarenta: 40, sessenta: 60 };
const RE_PRAZO = /prazo\s+(?:comum\s+|sucessivo\s+|legal\s+|improrrog[aá]vel\s+)?de\s+(?:at[eé]\s+)?(\d{1,3}|cinco|oito|dez|quinze|vinte|trinta|quarenta|sessenta)\s*(?:\([^)]{1,30}\))?\s*dias(\s+[uú]teis|\s+corridos)?/i;
const RE_HORAS = /prazo\s+de\s+(\d{1,3})\s*(?:\([^)]{1,30}\))?\s*horas/i;

const PROVIDENCIAS = [
  [/contrarraz[oõ]es/i, 'Contrarrazões'],
  [/contesta(r|ção)|apresent(e|ar)\s+defesa/i, 'Contestação'],
  [/r[eé]plica|impugna(r|ção)\s+[àa]\s+contesta/i, 'Réplica'],
  [/embargos\s+de\s+declara/i, 'Embargos de declaração'],
  [/impugna(r|ção)\s+(ao|o)\s+cumprimento|impugna(r|ção)\s+(aos|os)\s+c[aá]lculos/i, 'Impugnação'],
  [/especifi(car|quem)\s+(as\s+)?provas/i, 'Especificar provas'],
  [/alega[cç][oõ]es\s+finais|memoriais/i, 'Alegações finais'],
  [/recolh(er|a|imento)\s+(as\s+)?custas|preparo/i, 'Recolher custas'],
  [/pag(ar|amento)\s+(volunt[aá]rio|do\s+d[eé]bito)|cumpr(a|ir)\s+a\s+obriga/i, 'Cumprimento da obrigação'],
  [/emend(ar|e)\s+a\s+inicial/i, 'Emendar a inicial'],
  [/manifest(ar|e|em|ação)/i, 'Manifestação'],
];
const RE_AUDIENCIA = /audi[eê]ncia\s+(?:de\s+\w+\s+)?(?:designada|redesignada|marcada|agendada)|designo\s+audi[eê]ncia|fica\s+designada\s+audi[eê]ncia/i;

/** Lê a publicação só com regras. Devolve { dias, dias_uteis, providencia, base, explicito, audiencia }. */
export function lerPorRegras(i, sugerirPrazoIntimacao) {
  const texto = String(i.texto || '').replace(/\s+/g, ' ');
  const sug = sugerirPrazoIntimacao(i);
  const provid = PROVIDENCIAS.find(([re]) => re.test(texto))?.[1] || null;
  const audiencia = RE_AUDIENCIA.test(texto);
  const m = RE_PRAZO.exec(texto);
  if (m) {
    const dias = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMEROS[m[1].toLowerCase()];
    if (dias >= 1 && dias <= 120) {
      const corridos = /corridos/i.test(m[2] || '');
      return { dias, dias_uteis: !corridos, providencia: provid || sug.descricao, base: `Prazo escrito na publicação: "${m[0].trim()}"`, explicito: true, audiencia };
    }
  }
  const h = RE_HORAS.exec(texto);
  if (h && Number(h[1]) >= 24 && Number(h[1]) <= 240) {
    return { dias: Math.ceil(Number(h[1]) / 24), dias_uteis: false, providencia: provid || sug.descricao, base: `Prazo em horas escrito na publicação: "${h[0].trim()}"`, explicito: true, audiencia };
  }
  return { dias: sug.dias, dias_uteis: sug.dias_uteis, providencia: provid || sug.descricao, base: sug.base, explicito: false, audiencia };
}

// ---------- leitura pela IA ----------
const SISTEMA = [
  'Você é assistente de um escritório de advocacia brasileiro. Leia a publicação judicial abaixo e responda SOMENTE com um objeto JSON, sem texto antes ou depois.',
  'Campos: "tem_prazo" (true se a publicação exige alguma providência do advogado com prazo; false se for só ciência, mero expediente ou ato do cartório),',
  '"providencia" (o que o advogado precisa fazer, em até 6 palavras, ex.: "Contestação", "Contrarrazões ao recurso"),',
  '"dias" (número inteiro de dias do prazo; use o que está escrito no texto; se não estiver escrito, o prazo legal do ato; null se não souber),',
  '"dias_uteis" (true ou false), "fundamento" (artigo de lei ou trecho do texto que justifica o prazo, curto),',
  '"urgente" (true se houver liminar, tutela de urgência, prisão, bloqueio ou prazo em horas), "resumo" (uma frase simples dizendo o que a publicação determinou).',
  'Não invente fatos nem artigos. Se o texto não permitir concluir, use null no campo. Mantenha os marcadores como [NOME_1] como estão.',
].join(' ');

export function interpretarRespostaIa(bruto) {
  if (!bruto) return null;
  const ini = bruto.indexOf('{');
  const fim = bruto.lastIndexOf('}');
  if (ini < 0 || fim <= ini) return null;
  let o;
  try { o = JSON.parse(bruto.slice(ini, fim + 1)); } catch { return null; }
  if (!o || typeof o !== 'object') return null;
  const dias = Number.isInteger(o.dias) && o.dias >= 1 && o.dias <= 120 ? o.dias : null;
  const curto = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().replace(/\s+/g, ' ').slice(0, max) : null);
  return {
    tem_prazo: o.tem_prazo === false ? false : (o.tem_prazo === true ? true : null),
    providencia: curto(o.providencia, 80),
    dias,
    dias_uteis: typeof o.dias_uteis === 'boolean' ? o.dias_uteis : null,
    fundamento: curto(o.fundamento, 240),
    urgente: o.urgente === true,
    resumo: curto(o.resumo, 400),
  };
}

async function lerPelaIa(i, { fetchFn, cfg } = {}) {
  // cfg já lida (lerIa) quando roda em segundo plano: a chamada à IA acontece SEM segurar conexão do banco
  const conf = cfg || await lerIa();
  if (!conf || conf.provedor === 'nenhum') return null;
  const mapa = novoMapa();
  const texto = ocultar(String(i.texto || '').slice(0, MAX_TEXTO_IA), mapa);
  const usuario = `Tribunal: ${i.sigla_tribunal || '-'}\nÓrgão: ${i.nome_orgao || '-'}\nClasse: ${i.nome_classe || '-'}\nTipo: ${i.tipo_documento || i.tipo_comunicacao || '-'}\n\nPublicação:\n${texto}`;
  const bruto = await gerarTexto({ sistema: SISTEMA, usuario }, { fetchFn, cfg: conf });
  const r = interpretarRespostaIa(bruto);
  if (!r) return null;
  // os marcadores voltam a ser os dados reais só dentro do escritório (na tarefa)
  for (const k of ['providencia', 'fundamento', 'resumo']) if (r[k]) r[k] = revelar(r[k], mapa);
  return r;
}

/** Junta as duas leituras. Divergência: vale o prazo menor. */
export function decidir(regras, ia) {
  if (!ia) return { ...regras, fonte: 'regras', tem_prazo: true, divergencia: null, resumo: null, urgente: false };
  // a IA diz que não há prazo, mas o texto traz um prazo escrito: o texto ganha
  if (ia.tem_prazo === false && !regras.explicito) {
    return { ...regras, fonte: 'ia', tem_prazo: false, divergencia: null, resumo: ia.resumo, urgente: ia.urgente, providencia: ia.providencia || 'Dar ciência da publicação' };
  }
  let { dias, dias_uteis: uteis, base } = regras;
  let divergencia = null;
  if (ia.dias && ia.dias !== regras.dias) {
    divergencia = `Leituras diferentes: regras ${regras.dias} dias, IA ${ia.dias} dias. Ficou o menor. Confira nos autos.`;
    if (!regras.explicito && ia.dias < regras.dias) { dias = ia.dias; uteis = ia.dias_uteis ?? regras.dias_uteis; base = ia.fundamento || base; }
  }
  return { dias, dias_uteis: uteis, base, providencia: ia.providencia || regras.providencia, explicito: regras.explicito, audiencia: regras.audiencia,
    fonte: 'ia', tem_prazo: true, divergencia, resumo: ia.resumo, urgente: ia.urgente };
}

const AVISO = 'Prazo calculado automaticamente a partir da publicação. Confira nos autos antes de confiar.';

async function responsavelDa(i) {
  if (i.processo_id) {
    const p = await linha('SELECT responsavel_id FROM processos WHERE id = $1', [i.processo_id]);
    if (p?.responsavel_id) return p.responsavel_id;
  }
  if (i.oab_id) {
    const o = await linha('SELECT usuario_id FROM oabs_monitoradas WHERE id = $1', [i.oab_id]).catch(() => null);
    if (o?.usuario_id) return o.usuario_id;
  }
  return (await linha(`SELECT id FROM usuarios WHERE conta_id = conta_atual() AND papel = 'dono' AND ativo ORDER BY id LIMIT 1`))?.id ?? null;
}

/** Passo 1 (no escritório): confere se é o caso e lê por regras. Devolve null quando não há o que fazer. */
async function preparar(intimacaoId, { forcar = false, usarIa } = {}) {
  const cfg = await lerConfig();
  if (!cfg.automacao_publicacoes && !forcar) return null;
  const i = await linha('SELECT * FROM intimacoes WHERE id = $1', [intimacaoId]);
  if (!i || i.cancelada || i.principal_id) return null;
  if (await linha('SELECT 1 FROM automacao_publicacoes WHERE intimacao_id = $1', [intimacaoId])) return null;
  if (await linha('SELECT 1 FROM prazos WHERE intimacao_id = $1', [intimacaoId])) return null;
  const { sugerirPrazoIntimacao } = await import('./rotas-intimacoes.js');
  const comIa = usarIa ?? cfg.automacao_com_ia;
  return { i, regras: lerPorRegras(i, sugerirPrazoIntimacao), cfgIa: comIa ? await lerIa() : null };
}

/** Passo 2 (pode rodar fora do banco): a leitura da IA. Nunca lança. */
const lerComIa = (prep, { fetchFn } = {}) => (prep.cfgIa
  ? lerPelaIa(prep.i, { fetchFn, cfg: prep.cfgIa }).catch((e) => { console.warn(`Automação: IA falhou (${e.message}).`); return null; })
  : Promise.resolve(null));

/** Passo 3 (no escritório): calcula o vencimento e grava prazo, tarefa e o registro da automação. */
async function gravarAutomacao({ i, regras }, ia) {
  // outra rodada pode ter passado na frente enquanto a IA lia
  if (await linha('SELECT 1 FROM automacao_publicacoes WHERE intimacao_id = $1', [i.id])) return null;
  if (await linha('SELECT 1 FROM prazos WHERE intimacao_id = $1', [i.id])) return null;
  const { republicacaoDa } = await import('./rotas-intimacoes.js');
  const d = decidir(regras, ia);
  const rep = await republicacaoDa(i);
  const inicio = String(rep.primeira_publicacao).slice(0, 10);
  const tribunal = (i.processo_id ? (await linha('SELECT tribunal FROM processos WHERE id = $1', [i.processo_id]))?.tribunal : null)
    || String(i.sigla_tribunal || '').toLowerCase() || null;
  const responsavel = await responsavelDa(i);
  const numero = i.numero_cnj || i.numero_limpo;

  return transacao(async () => {
    let prazo = null;
    let vencimento = null;
    if (d.tem_prazo) {
      const calendario = tribunal ? await calendarioDoTribunal(tribunal, anosDoPrazo(inicio, d.dias)) : null;
      vencimento = calcularVencimento(inicio, d.dias, { diasUteis: d.dias_uteis, feriados: (await lerAjustes()).feriados, calendario });
      prazo = await linha(`INSERT INTO prazos (processo_id, intimacao_id, descricao, inicio, dias, dias_uteis, vencimento, responsavel_id, origem)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'automacao') RETURNING *`,
      [i.processo_id, i.id, String(d.providencia).slice(0, 300), inicio, d.dias, d.dias_uteis, vencimento, responsavel]);
    }
    // a tarefa vence dois dias antes do prazo (nunca antes de hoje); sem prazo, em dois dias
    const h = hoje();
    let venceTarefa = vencimento ? somarDias(vencimento, -2) : somarDias(h, 2);
    if (venceTarefa < h) venceTarefa = h;
    const partes = [
      d.resumo ? `O que saiu: ${d.resumo}` : null,
      d.tem_prazo ? `Prazo: ${d.dias} dias ${d.dias_uteis ? 'úteis' : 'corridos'} a contar de ${inicio}. Vence em ${vencimento}.` : 'Sem prazo identificado: leia a publicação e confirme.',
      d.base ? `Base: ${d.base}` : null,
      rep.republicada ? rep.aviso_republicacao : null,
      d.audiencia ? 'A publicação fala em audiência: confira a data e lance na agenda.' : null,
      d.divergencia,
      d.tem_prazo ? AVISO : null,
      `Lido por: ${d.fonte === 'ia' ? 'IA do escritório + regras' : 'regras'}.`,
    ].filter(Boolean);
    const titulo = `${d.urgente ? 'URGENTE: ' : ''}${d.providencia} · ${numero}`.slice(0, 200);
    const ordem = (await linha(`SELECT coalesce(min(ordem), 1) - 1 AS o FROM tarefas WHERE etapa = 'a_fazer'`)).o;
    const tarefa = await linha(`INSERT INTO tarefas (titulo, descricao, vencimento, responsavel_id, processo_id, intimacao_id, origem, etapa, ordem)
      VALUES ($1, $2, $3, $4, $5, $6, 'automacao', 'a_fazer', $7) RETURNING *`,
    [titulo, partes.join('\n'), venceTarefa, responsavel, i.processo_id, i.id, ordem]);
    const analise = { regras, ia, decisao: { dias: d.dias, dias_uteis: d.dias_uteis, providencia: d.providencia, base: d.base, divergencia: d.divergencia, urgente: d.urgente } };
    const reg = await linha(`INSERT INTO automacao_publicacoes (intimacao_id, prazo_id, tarefa_id, fonte, resultado, analise)
      VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`, [i.id, prazo?.id ?? null, tarefa.id, d.fonte, d.tem_prazo ? 'criado' : 'sem_prazo', JSON.stringify(analise)]);
    return { ...reg, prazo, tarefa };
  });
}

/** Processa uma intimação (dentro do escritório). Devolve o registro da automação ou null se não era o caso. */
export async function automatizarPublicacao(intimacaoId, { fetchFn, forcar = false, usarIa } = {}) {
  const prep = await preparar(intimacaoId, { forcar, usarIa });
  if (!prep) return null;
  return gravarAutomacao(prep, await lerComIa(prep, { fetchFn }));
}

// ---------- fila em segundo plano ----------
// O DJEN só avisa "este escritório tem publicação nova" (agendarAutomacao) e segue: a leitura pela IA pode levar
// segundos por publicação, e não pode segurar a rotina de intimações nem uma conexão do banco. Um trabalhador por
// processo atende um escritório de cada vez. Nada se perde num reinício: as pendentes são achadas pelo banco
// (intimação recente, não lida, sem prazo e sem registro da automação).
let ligada = false;
const fila = new Set();
let trabalhando = false;

/** Liga a automação automática. Chamado quando o servidor sobe de verdade (server.js), não nos testes. */
export function iniciarAutomacao() { ligada = process.env.AUTOMACAO_PUBLICACOES !== '0'; return ligada; }

async function pendentesDoEscritorio(contaId, limite) {
  return comConta(contaId, async () => {
    if (!(await lerConfig()).automacao_publicacoes) return [];
    return (await linhas(`SELECT i.id FROM intimacoes i
      WHERE i.lida_em IS NULL AND NOT i.cancelada AND i.principal_id IS NULL AND i.criado_em > now() - interval '5 days'
        AND NOT EXISTS (SELECT 1 FROM automacao_publicacoes a WHERE a.intimacao_id = i.id)
        AND NOT EXISTS (SELECT 1 FROM prazos z WHERE z.intimacao_id = i.id)
      ORDER BY i.id LIMIT $1`, [limite])).map((r) => r.id);
  });
}

/** Processa as pendentes de um escritório (fora de qualquer requisição). Devolve quantas viraram prazo ou tarefa. */
export async function automatizarPendentes(contaId, { fetchFn, limite = POR_LOTE } = {}) {
  let feitas = 0;
  for (const id of await pendentesDoEscritorio(contaId, limite)) {
    try {
      const prep = await comConta(contaId, () => preparar(id));
      if (!prep) continue;
      const ia = await lerComIa(prep, { fetchFn }); // sem conexão do banco presa
      if (await comConta(contaId, () => gravarAutomacao(prep, ia))) feitas += 1;
    } catch (e) { console.error(`Automação da intimação ${id}:`, e.message); }
  }
  return feitas;
}

async function trabalhar() {
  while (fila.size) {
    const contaId = fila.values().next().value;
    fila.delete(contaId);
    try { await foraDoContexto(() => automatizarPendentes(contaId)); } catch (e) { console.error('Automação de publicações:', e.message); }
  }
}

/** Chamado pelo DJEN logo depois de gravar intimações novas. Não espera nada e nunca derruba a rotina. */
export function agendarAutomacao(contaId = ctx()?.contaId) {
  if (!ligada || !contaId) return false;
  fila.add(contaId);
  if (!trabalhando) {
    trabalhando = true;
    setImmediate(() => trabalhar().finally(() => { trabalhando = false; }));
  }
  return true;
}

export async function rotasAutomacao(req, caminho, corpo, u, params) {
  const m = req.method;
  let r;
  if (caminho === '/api/automacao/publicacoes/config') {
    if (m === 'GET') { const c = await lerConfig(); return [200, { automacao_publicacoes: c.automacao_publicacoes, automacao_com_ia: c.automacao_com_ia }]; }
    if (m === 'PUT') {
      if (u.papel !== 'dono') falha(403, 'Só o responsável pelo escritório muda a automação.');
      const mud = {};
      if (corpo.automacao_publicacoes !== undefined) mud.automacao_publicacoes = booleano(corpo.automacao_publicacoes, true);
      if (corpo.automacao_com_ia !== undefined) mud.automacao_com_ia = booleano(corpo.automacao_com_ia, true);
      const c = await gravarConfig(mud);
      return [200, { automacao_publicacoes: c.automacao_publicacoes, automacao_com_ia: c.automacao_com_ia }];
    }
  }
  if (caminho === '/api/automacao/publicacoes' && m === 'GET') {
    exigirJuridico(u);
    const limite = Math.min(Number(params.get('limite')) || 50, 200);
    return [200, { itens: await linhas(`SELECT a.id, a.intimacao_id, a.prazo_id, a.tarefa_id, a.fonte, a.resultado, a.criado_em, a.analise->'decisao' AS decisao,
        i.numero_cnj, i.sigla_tribunal, i.tipo_documento, z.vencimento, z.conferido_em, t.titulo AS tarefa_titulo
      FROM automacao_publicacoes a JOIN intimacoes i ON i.id = a.intimacao_id
      LEFT JOIN prazos z ON z.id = a.prazo_id LEFT JOIN tarefas t ON t.id = a.tarefa_id
      ORDER BY a.id DESC LIMIT $1`, [limite]) }];
  }
  // rodar agora para uma intimação (ex.: a automação estava desligada quando ela chegou)
  if ((r = caminho.match(/^\/api\/intimacoes\/(\d+)\/automatizar$/)) && m === 'POST') {
    exigirAdvogado(u);
    const feito = await automatizarPublicacao(Number(r[1]), { forcar: true });
    if (!feito) falha(409, 'Esta publicação já tem prazo ou já foi lida pela automação.');
    return [201, { automacao: feito }];
  }
  // o advogado conferiu o prazo criado pela automação
  if ((r = caminho.match(/^\/api\/prazos\/(\d+)\/conferir$/)) && m === 'POST') {
    exigirAdvogado(u);
    const z = await linha('UPDATE prazos SET conferido_em = COALESCE(conferido_em, now()), conferido_por = COALESCE(conferido_por, $2) WHERE id = $1 RETURNING *', [Number(r[1]), u.id]);
    if (!z) falha(404, 'Prazo não encontrado.');
    return [200, { prazo: z }];
  }
  return null;
}
