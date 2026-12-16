// OpenJus · Notícias jurídicas: a coleta dos canais (RSS dos veículos) para o catálogo global.
//
// Uma coleta para a instalação inteira: o painel lê o banco e NUNCA consulta os veículos ao abrir. Cada canal é
// consultado no próprio intervalo (15 ou 20 minutos), então o volume não depende de quantas pessoas usam o sistema.
//
// Como uma rodada funciona, canal por canal:
//   1. Reserva: um UPDATE atômico marca o canal com o identificador da execução e um prazo. Duas execuções (duas
//      instâncias, ou a rotina e o comando) não coletam o mesmo canal ao mesmo tempo; execução que morreu libera sozinha.
//   2. Consulta: fora de qualquer transação (src/noticias/rede.js), com If-None-Match / If-Modified-Since.
//   3. Gravação: uma transação que começa conferindo a reserva. Reserva vencida ou tomada por outra execução = nada é
//      gravado. Os validadores HTTP só avançam aqui, depois que tudo foi gravado.
//   4. Falha: o canal é reagendado com espera crescente (até 6 horas) e as matérias que já estavam continuam. A falha de
//      um canal não afeta os outros. 401/403 suspende o canal até alguém revisar.
// Nada é apagado só porque saiu do RSS: a matéria fica até vencer a retenção (30 dias, ou menos se combinado com a fonte).
//
// As tabelas são globais (migração 079). Só este módulo escreve nelas.
import crypto from 'node:crypto';
import { banco, foraDoContexto, query } from '../db.js';
import { CANAIS, RETENCAO_DIAS, canaisLigados, retencaoDoVeiculo } from './canais.js';
import { buscarCanal, decodificar, ErroRede } from './rede.js';
import { lerFeed, ErroFeed } from './feed.js';
import { normalizarItem, normalizarUrl } from './normalizar.js';

const RESERVA_S = 120;                    // a consulta leva até 10 s; o resto é folga para a gravação
const ESPERA_MAX_MS = 6 * 3600 * 1000;
const RETIRADOS_DIAS = 180;               // por quanto tempo a marca de "retirado" barra a reimportação
const ATRASO_EM_INTERVALOS = 3;

const minutos = (n) => n * 60000;
const comVariacao = (ms) => Math.round(ms * (1 + Math.random() * 0.1)); // até 10% a mais: canais não voltam todos juntos

/** Espera depois da n-ésima falha seguida: o intervalo do canal dobrando a cada falha, até 6 horas. */
export function esperaDaFalha(canal, falhas) {
  return Math.min(ESPERA_MAX_MS, minutos(canal.intervaloMin) * 2 ** Math.min(Math.max(falhas, 1), 10));
}

/** Retry-After (segundos ou data HTTP) → ms a esperar, nunca menos que o intervalo do canal nem mais que 6 horas. */
export function esperaDoRetryAfter(canal, valor, agora = new Date()) {
  const s = String(valor ?? '').trim();
  let ms = null;
  if (/^\d{1,7}$/.test(s)) ms = Number(s) * 1000;
  else if (s) { const d = Date.parse(s); if (Number.isFinite(d)) ms = d - agora.getTime(); }
  return Math.min(ESPERA_MAX_MS, Math.max(minutos(canal.intervaloMin), ms ?? 0));
}

// ---------- banco ----------
/** Garante uma linha de situação para cada canal informado. */
export async function registrarCanais(canais) {
  if (!canais.length) return;
  await banco().query(`INSERT INTO noticias_canais (id, veiculo)
    SELECT * FROM unnest($1::text[], $2::text[])
    ON CONFLICT (id) DO UPDATE SET veiculo = EXCLUDED.veiculo WHERE noticias_canais.veiculo IS DISTINCT FROM EXCLUDED.veiculo`,
  [canais.map((c) => c.id), canais.map((c) => c.veiculo)]);
}

async function reservar(canal, execucao, forcar) {
  const { rows } = await banco().query(`UPDATE noticias_canais
    SET reserva_id = $2, reserva_ate = now() + make_interval(secs => $3), tentativa_em = now()
    WHERE id = $1 AND situacao = 'ativo' AND ($4::boolean OR proxima_em <= now()) AND (reserva_ate IS NULL OR reserva_ate <= now())
    RETURNING etag, modificado, falhas`, [canal.id, execucao, RESERVA_S, forcar]);
  return rows[0] || null;
}

// encerra a tentativa SEM gravar matérias (304, falha, suspensão). Só vale para quem ainda tem a reserva.
async function encerrar(canal, execucao, { ok, esperaMs, erro = null, suspender = false }) {
  const { rowCount } = await banco().query(`UPDATE noticias_canais SET
      reserva_id = NULL, reserva_ate = NULL,
      proxima_em = now() + make_interval(secs => $3),
      verificado_em = CASE WHEN $4::boolean THEN now() ELSE verificado_em END,
      falhas = CASE WHEN $4::boolean THEN 0 ELSE falhas + 1 END,
      erro = $5,
      situacao = CASE WHEN $6::boolean THEN 'suspenso' ELSE situacao END
    WHERE id = $1 AND reserva_id = $2`, [canal.id, execucao, Math.ceil(esperaMs / 1000), ok, erro, suspender]);
  return rowCount > 0;
}

const iguais = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * Grava as matérias de uma resposta 200 e a situação nova do canal, numa transação só. Devolve as contagens, ou null se
 * a reserva não era mais desta execução (nada gravado).
 */
async function gravar(canal, execucao, artigos, { etag, modificado, itensNoCanal }) {
  const c = await banco().connect();
  try {
    await c.query('BEGIN');
    const dono = await c.query('SELECT 1 FROM noticias_canais WHERE id = $1 AND reserva_id = $2 AND reserva_ate > now() FOR UPDATE', [canal.id, execucao]);
    if (!dono.rows.length) { await c.query('ROLLBACK'); return null; }

    const n = { novos: 0, atualizados: 0, iguais: 0, retirados: 0, conflitos: 0 };
    const jaTinha = (await c.query('SELECT EXISTS (SELECT 1 FROM noticias_origens WHERE canal_id = $1) AS sim', [canal.id])).rows[0].sim;
    const existentes = artigos.length ? (await c.query(`SELECT id, url, id_externo, titulo, categorias, situacao FROM noticias_artigos
      WHERE veiculo = $1 AND (url = ANY($2::text[]) OR id_externo = ANY($3::text[]))`,
    [canal.veiculo, artigos.map((a) => a.url), artigos.map((a) => a.idExterno).filter(Boolean)])).rows : [];
    const porUrl = new Map(existentes.map((e) => [e.url, e]));
    const porExterno = new Map(existentes.filter((e) => e.id_externo).map((e) => [e.id_externo, e]));
    const vistos = new Set();
    let maisRecente = null;

    for (const a of artigos) {
      const pelaUrl = porUrl.get(a.url) || null;
      const peloExterno = a.idExterno ? porExterno.get(a.idExterno) || null : null;
      // as duas chaves apontam para matérias diferentes: não mexe em nenhuma, fica para revisão
      if ((pelaUrl && peloExterno && pelaUrl.id !== peloExterno.id)
        || (pelaUrl && !peloExterno && a.idExterno && pelaUrl.id_externo && pelaUrl.id_externo !== a.idExterno)) { n.conflitos++; continue; }
      let atual = peloExterno || pelaUrl;
      if (!atual) {
        const novo = (await c.query(`INSERT INTO noticias_artigos (veiculo, url, id_externo, titulo, categorias, publicado_em)
          VALUES ($1, $2, $3, $4, $5::text[], $6) ON CONFLICT DO NOTHING RETURNING id`,
        [canal.veiculo, a.url, a.idExterno, a.titulo, a.categorias, a.publicadoEm.toISOString()])).rows[0];
        if (!novo) { n.conflitos++; continue; } // outra execução gravou a mesma matéria agora mesmo: entra na próxima
        atual = { id: novo.id, url: a.url, id_externo: a.idExterno, titulo: a.titulo, categorias: a.categorias, situacao: 'publicado' };
        n.novos++;
      } else if (atual.situacao === 'retirado') {
        n.retirados++; // retirada daqui: não volta, nem com outro título ou endereço
        continue;
      } else if (vistos.has(atual.id)) {
        continue; // o canal repetiu a mesma matéria na mesma resposta
      } else if (atual.titulo !== a.titulo || atual.url !== a.url || !iguais(atual.categorias, a.categorias) || (a.idExterno && !atual.id_externo)) {
        // correção da fonte: mesmo artigo, mesma data de publicação original
        porUrl.delete(atual.url);
        await c.query(`UPDATE noticias_artigos SET titulo = $2, url = $3, categorias = $4::text[], id_externo = COALESCE(id_externo, $5), atualizado_em = now()
          WHERE id = $1`, [atual.id, a.titulo, a.url, a.categorias, a.idExterno]);
        Object.assign(atual, { titulo: a.titulo, url: a.url, categorias: a.categorias, id_externo: atual.id_externo || a.idExterno });
        n.atualizados++;
      } else n.iguais++;
      porUrl.set(atual.url, atual);
      if (atual.id_externo) porExterno.set(atual.id_externo, atual);
      vistos.add(atual.id);
      if (!maisRecente || a.publicadoEm > maisRecente) maisRecente = a.publicadoEm;
    }

    if (vistos.size) {
      await c.query(`INSERT INTO noticias_origens (canal_id, artigo_id) SELECT $1, unnest($2::int[])
        ON CONFLICT (canal_id, artigo_id) DO UPDATE SET visto_em = now()`, [canal.id, [...vistos]]);
    }
    // Nada aproveitável: ou o canal trouxe itens e todos foram descartados (ex.: o veículo mudou o formato da data), ou
    // tinha matérias e passou a vir vazio. O que havia fica, e os validadores HTTP não avançam: a próxima consulta baixa
    // de novo, em vez de receber um 304 que esconderia o problema. Canal novo e ainda vazio não é anomalia.
    const nada = !vistos.size && !n.retirados;
    const sinal = !nada ? null : itensNoCanal > 0 ? 'sem_itens_validos' : jaTinha ? 'sem_itens' : null;
    const vazio = sinal !== null;
    await c.query(`UPDATE noticias_canais SET
        reserva_id = NULL, reserva_ate = NULL, proxima_em = now() + make_interval(mins => $3),
        verificado_em = now(), falhas = 0, erro = NULL, anomalia = $4,
        etag = CASE WHEN $5::boolean THEN etag ELSE $6 END, modificado = CASE WHEN $5::boolean THEN modificado ELSE $7 END,
        publicado_em = GREATEST(publicado_em, $8::timestamptz)
      WHERE id = $1 AND reserva_id = $2`, [canal.id, execucao, canal.intervaloMin, sinal, vazio, etag, modificado, maisRecente ? maisRecente.toISOString() : null]);
    await c.query('COMMIT');
    return { ...n, anomalia: sinal };
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// ---------- coleta ----------
const contar = (mapa, chave) => { mapa[chave] = (mapa[chave] || 0) + 1; };

/**
 * Coleta um canal. O resumo traz só contagens e motivos: nenhum título, nenhum endereço.
 * resultado: 'pulado' (fora de hora, suspenso ou reservado por outra execução) | 'sem_mudanca' (304) | 'coletado' |
 *            'falha' | 'suspenso' | 'reserva_perdida'
 */
export async function coletarCanal(canal, { buscar = buscarCanal, agora = new Date(), forcar = false, execucao = crypto.randomUUID() } = {}) {
  const resumo = { canal: canal.id, resultado: 'pulado' };
  const reserva = await reservar(canal, execucao, forcar);
  if (!reserva) return resumo;
  const falhou = async (motivo, extra = {}) => {
    await encerrar(canal, execucao, { ok: false, esperaMs: comVariacao(extra.esperaMs ?? esperaDaFalha(canal, reserva.falhas + 1)), erro: motivo, suspender: !!extra.suspender });
    return { ...resumo, resultado: extra.suspender ? 'suspenso' : 'falha', erro: motivo };
  };
  try {
    let r;
    try {
      r = await buscar(canal, { etag: reserva.etag, modificado: reserva.modificado });
    } catch (e) {
      return await falhou(e instanceof ErroRede ? e.motivo : 'rede');
    }
    resumo.status = r.status;
    if (r.status === 304) {
      await encerrar(canal, execucao, { ok: true, esperaMs: minutos(canal.intervaloMin) });
      return { ...resumo, resultado: 'sem_mudanca' };
    }
    if (r.status === 429) return await falhou('limite_do_veiculo', { esperaMs: esperaDoRetryAfter(canal, r.tentarEm, agora) });
    if (r.status === 401 || r.status === 403) return await falhou(`recusado_${r.status}`, { suspender: true });
    if (r.status !== 200 || !r.corpo) return await falhou(`http_${r.status}`);

    let feed;
    try {
      feed = lerFeed(decodificar(r.corpo, r.tipo));
    } catch (e) {
      // página de erro em HTML com status 200, XML quebrado: é falha, e o que já estava guardado continua
      return await falhou(e instanceof ErroFeed ? e.motivo : 'xml_invalido');
    }
    const artigos = [];
    const descartados = {};
    for (const item of feed.itens) {
      const x = normalizarItem(item, canal, agora);
      if (x.ok) artigos.push(x.artigo); else contar(descartados, x.motivo);
    }
    const gravado = await gravar(canal, execucao, artigos, { etag: r.etag, modificado: r.modificado, itensNoCanal: feed.itens.length });
    if (!gravado) return { ...resumo, resultado: 'reserva_perdida' };
    return { ...resumo, resultado: 'coletado', itens: feed.itens.length, ...gravado, descartados };
  } catch (e) {
    // erro que não é do veículo (banco, defeito nosso): registra e deixa o canal para a próxima rodada
    console.error(`Notícias (${canal.id}):`, e?.message || e);
    await falhou('erro_interno').catch(() => {});
    return { ...resumo, resultado: 'falha', erro: 'erro_interno' };
  }
}

/** Apaga o que venceu a retenção. Devolve quantas matérias saíram. */
export async function limparVencidas() {
  let n = (await banco().query(`DELETE FROM noticias_artigos WHERE situacao = 'publicado' AND publicado_em < now() - make_interval(days => $1)`, [RETENCAO_DIAS])).rowCount || 0;
  for (const veiculo of new Set(CANAIS.map((c) => c.veiculo))) {
    const dias = retencaoDoVeiculo(veiculo);
    if (dias >= RETENCAO_DIAS) continue; // prazo menor combinado com a fonte
    n += (await banco().query(`DELETE FROM noticias_artigos WHERE situacao = 'publicado' AND veiculo = $1 AND publicado_em < now() - make_interval(days => $2)`, [veiculo, dias])).rowCount || 0;
  }
  await banco().query(`DELETE FROM noticias_artigos WHERE situacao = 'retirado' AND atualizado_em < now() - make_interval(days => $1)`, [RETIRADOS_DIAS]);
  return n;
}

/**
 * Uma rodada: cada canal ligado que está na hora, um depois do outro. `so` restringe a um canal; `forcar` ignora o
 * intervalo (homologação), mas não a reserva nem a suspensão.
 */
export function coletar({ canais = canaisLigados(), buscar, agora, forcar = false, so = null, limpar = true } = {}) {
  return foraDoContexto(async () => {
    const execucao = crypto.randomUUID();
    const alvo = so ? canais.filter((c) => c.id === so) : canais;
    await registrarCanais(alvo);
    const resultados = [];
    for (const canal of alvo) resultados.push(await coletarCanal(canal, { buscar, agora, forcar, execucao }));
    const removidas = limpar ? await limparVencidas() : 0;
    return { execucao, canais: resultados, removidas };
  });
}

// ---------- retirada ----------
/**
 * Tira uma matéria do ar e impede que volte nas próximas coletas. Aceita o id do artigo ou o endereço da matéria (mesmo
 * que ela nunca tenha sido coletada). Devolve true se algo foi marcado.
 */
export async function retirarArtigo(alvo, { canais = CANAIS } = {}) {
  const texto = String(alvo ?? '').trim();
  if (/^\d{1,9}$/.test(texto)) {
    const { rows } = await banco().query(`UPDATE noticias_artigos SET situacao = 'retirado', titulo = '', categorias = '{}', atualizado_em = now()
      WHERE id = $1 RETURNING id`, [Number(texto)]);
    if (rows[0]) await banco().query('DELETE FROM noticias_origens WHERE artigo_id = $1', [rows[0].id]);
    return rows.length > 0;
  }
  for (const canal of canais) {
    const url = normalizarUrl(texto, canal);
    if (!url) continue;
    const { rows } = await banco().query(`INSERT INTO noticias_artigos (veiculo, url, titulo, publicado_em, situacao) VALUES ($1, $2, '', now(), 'retirado')
      ON CONFLICT (veiculo, url) DO UPDATE SET situacao = 'retirado', titulo = '', categorias = '{}', atualizado_em = now() RETURNING id`, [canal.veiculo, url]);
    await banco().query('DELETE FROM noticias_origens WHERE artigo_id = $1', [rows[0].id]);
    return true;
  }
  return false;
}

/** Canal suspenso (401/403) volta a ser coletado. Só depois de revisar com o veículo o motivo da recusa. */
export async function reativarCanal(id) {
  const { rowCount } = await banco().query(`UPDATE noticias_canais SET situacao = 'ativo', falhas = 0, erro = NULL, proxima_em = now()
    WHERE id = $1 AND situacao = 'suspenso'`, [String(id)]);
  return rowCount > 0;
}

// ---------- situação ----------
/**
 * Situação de cada canal do cadastro. `atrasado`: canal ligado sem consulta bem-sucedida há três intervalos (ou
 * suspenso). Canal sem novidade NÃO é canal atrasado: o que conta é a consulta ter dado certo.
 */
export async function situacaoDosCanais({ ligados = canaisLigados(), agora = new Date() } = {}) {
  // query (e não banco().query): dentro de uma rota, usa a conexão do pedido em vez de pegar outra do pool
  const { rows } = await query(`SELECT c.*, (SELECT count(*)::int FROM noticias_origens o JOIN noticias_artigos a ON a.id = o.artigo_id
      WHERE o.canal_id = c.id AND a.situacao = 'publicado') AS artigos FROM noticias_canais c`);
  const doBanco = new Map(rows.map((r) => [r.id, r]));
  const idsLigados = new Set(ligados.map((c) => c.id));
  return CANAIS.map((canal) => {
    const b = doBanco.get(canal.id) || {};
    const ligado = idsLigados.has(canal.id);
    const semConsulta = !b.verificado_em || agora.getTime() - new Date(b.verificado_em).getTime() > ATRASO_EM_INTERVALOS * minutos(canal.intervaloMin);
    return {
      id: canal.id, nome: canal.nome, veiculo: canal.veiculo, ligado,
      situacao: b.situacao || 'ativo',
      verificado_em: b.verificado_em || null, tentativa_em: b.tentativa_em || null, proxima_em: b.proxima_em || null,
      publicado_em: b.publicado_em || null, falhas: b.falhas || 0, erro: b.erro || null, anomalia: b.anomalia || null,
      artigos: b.artigos || 0,
      atrasado: ligado && (b.situacao === 'suspenso' || semConsulta),
    };
  });
}

// ---------- rotina ----------
let timer = null;
let emAndamento = false;
let ultimaLimpeza = 0;
async function rodada() {
  if (emAndamento) return;
  emAndamento = true;
  try {
    const ligados = canaisLigados();
    await registrarCanais(ligados);
    const { rows } = await banco().query(`SELECT id FROM noticias_canais WHERE id = ANY($1::text[]) AND situacao = 'ativo' AND proxima_em <= now()`, [ligados.map((c) => c.id)]);
    const naHora = new Set(rows.map((r) => r.id));
    const limpar = Date.now() - ultimaLimpeza > 6 * 3600 * 1000;
    if (!naHora.size && !limpar) return;
    const res = await coletar({ canais: ligados.filter((c) => naHora.has(c.id)), limpar });
    if (limpar) ultimaLimpeza = Date.now();
    const falhas = res.canais.filter((c) => c.resultado === 'falha' || c.resultado === 'suspenso');
    if (falhas.length) console.warn('Notícias: falhou em', falhas.map((c) => `${c.canal} (${c.erro})`).join(', '));
    const novos = res.canais.reduce((s, c) => s + (c.novos || 0), 0);
    if (novos) console.log(`Notícias: ${novos} matérias novas.`);
  } finally {
    emAndamento = false;
  }
}

/**
 * Liga a coleta neste servidor: uma conferência por minuto, que só consulta o canal que está na hora.
 * Só liga com NOTICIAS_COLETAR=1 (por enquanto o painel ainda não mostra as notícias; depois o padrão pode inverter).
 */
export function iniciarNoticias() {
  if (process.env.NOTICIAS_COLETAR !== '1' || timer) return;
  const rodar = () => foraDoContexto(rodada).catch((e) => console.error('Notícias:', e.message));
  setTimeout(rodar, 8000).unref();
  timer = setInterval(rodar, 60000);
  timer.unref();
}
