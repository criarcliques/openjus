// Medição de uso do piloto (docs/medicao.md): em quantos dias cada advogado usou o painel e o que fez no bloco de
// notícias. Existe para decidir, com números, se o bloco vale a pena. Vem DESLIGADA.
//
//   USO_MEDIR=1   liga a medição (o painel só envia, e a rota só grava, com isto)
//   USO_CHAVE     segredo de 32+ caracteres que gera o pseudônimo de cada pessoa. Sem ele, nada é medido.
//
// O que é guardado: uma linha por pessoa e por dia (migração 080), com contadores. Nunca título, link, nome de tela,
// id de usuário ou de escritório. Quem lê o banco sem a chave não chega a ninguém; quem tem a chave (o servidor) refaz o
// pseudônimo de cada usuário para montar o relatório, que só sai agregado por grupo.
import crypto from 'node:crypto';
import { banco, query } from './db.js';
import { falha } from './http.js';
import { PAPEIS } from './auth.js';
import { lerAjustes } from './ajustes.js';
import { noticiasNoPainel } from './noticias/canais.js';
import { diaLocal } from './noticias/selecao.js';

export const RETENCAO_DIAS = 180;
const TETO = 999;          // cada contador para aqui (migração 080)
const POR_PEDIDO = 40;     // eventos num envio só
const CARGA_MAX_MS = 120000;
const TRABALHO_MAX_MS = 1800000;

// evento → coluna. 'dia' só marca o dia ativo (a linha passa a existir).
const EVENTOS = {
  dia: null,
  prazos: 'prazos',
  nt_exposto: 'nt_exposto',
  nt_clique: 'nt_cliques',
  nt_lista: 'nt_lista',
  nt_filtro: 'nt_filtros',
  nt_cobertura: 'nt_coberturas',
};
const DAS_NOTICIAS = (e) => e.startsWith('nt_');

const chaveDe = (env = process.env) => { const c = String(env.USO_CHAVE ?? '').trim(); return c.length >= 32 ? c : ''; };

/** A instalação está medindo? Precisa das duas coisas: a chave ligada e o segredo do pseudônimo. */
export const medicaoLigada = (env = process.env) => String(env.USO_MEDIR ?? '').trim() === '1' && chaveDe(env) !== '';

/** Esta pessoa é medida? Só advogado (a métrica é por advogado), com login no painel; token de API não é uso humano. */
export const usoMedido = (u, env = process.env) => medicaoLigada(env) && !u?.via_token && PAPEIS[u?.papel]?.advogado === true;

/** Pseudônimo estável da pessoa: muda a chave, mudam todos (e o histórico deixa de casar com alguém). */
export function pseudonimo(usuarioId, env = process.env) {
  const chave = chaveDe(env);
  if (!chave) throw new Error('USO_CHAVE não definida (32 caracteres ou mais).');
  return crypto.createHmac('sha256', chave).update(`uso:${usuarioId}`).digest('hex').slice(0, 32);
}

function lerDuracao(valor, maximo) {
  if (valor === undefined || valor === null) return null;
  if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < 0) falha(400, 'Duração inválida.');
  return valor > maximo ? null : Math.round(valor); // além do teto é aba esquecida, não medida
}

let limpoEm = 0;
/** apaga o que passou da retenção; no máximo uma vez por dia em cada processo */
export async function limparUsoVencido({ forcar = false, agora = Date.now() } = {}) {
  if (!forcar && agora - limpoEm < 24 * 3600e3) return 0;
  limpoEm = agora;
  const r = await query('DELETE FROM uso_dias WHERE dia < current_date - $1::int', [RETENCAO_DIAS]);
  return r.rowCount || 0;
}

/**
 * POST /api/uso { eventos: ['dia', 'nt_clique', ...], carga_ms?, trabalho_ms? }  →  { ok: true }
 * O painel só chama depois de uma interação humana (clique ou tecla); o dia é o do fuso do escritório, decidido aqui.
 */
export async function rotasUso(req, caminho, corpo, u, _params, { agora = new Date() } = {}) {
  if (caminho !== '/api/uso') return null;
  if (req.method !== 'POST') return null;
  if (!usoMedido(u)) falha(403, 'A medição de uso não está ligada.');
  const eventos = corpo?.eventos;
  if (!Array.isArray(eventos) || eventos.length === 0 || eventos.length > POR_PEDIDO) falha(400, 'Informe de 1 a 40 eventos.');
  if (eventos.some((e) => typeof e !== 'string' || !Object.hasOwn(EVENTOS, e))) falha(400, 'Evento desconhecido.');
  // só os campos previstos: título, link ou qualquer outro detalhe que alguém tente mandar junto é recusado
  if (Object.keys(corpo).some((k) => !['eventos', 'carga_ms', 'trabalho_ms'].includes(k))) falha(400, 'Campo não previsto.');
  const carga = lerDuracao(corpo.carga_ms, CARGA_MAX_MS);
  const trabalho = lerDuracao(corpo.trabalho_ms, TRABALHO_MAX_MS);

  const comBloco = noticiasNoPainel(u.conta_id);
  const n = { prazos: 0, nt_exposto: 0, nt_cliques: 0, nt_lista: 0, nt_filtros: 0, nt_coberturas: 0 };
  for (const e of eventos) {
    const coluna = EVENTOS[e];
    if (!coluna || (DAS_NOTICIAS(e) && !comBloco)) continue; // escritório sem o bloco não tem como ter usado o bloco
    n[coluna] = Math.min(n[coluna] + 1, TETO);
  }
  const { fuso } = await lerAjustes();
  await query(`INSERT INTO uso_dias (pessoa, dia, carga_ms, trabalho_ms, prazos, nt_exposto, nt_cliques, nt_lista, nt_filtros, nt_coberturas)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    ON CONFLICT (pessoa, dia) DO UPDATE SET
      carga_ms = COALESCE(uso_dias.carga_ms, EXCLUDED.carga_ms),
      trabalho_ms = COALESCE(uso_dias.trabalho_ms, EXCLUDED.trabalho_ms),
      prazos = uso_dias.prazos OR EXCLUDED.prazos,
      nt_exposto = uso_dias.nt_exposto OR EXCLUDED.nt_exposto,
      nt_cliques = LEAST(uso_dias.nt_cliques + EXCLUDED.nt_cliques, ${TETO}),
      nt_lista = LEAST(uso_dias.nt_lista + EXCLUDED.nt_lista, ${TETO}),
      nt_filtros = LEAST(uso_dias.nt_filtros + EXCLUDED.nt_filtros, ${TETO}),
      nt_coberturas = LEAST(uso_dias.nt_coberturas + EXCLUDED.nt_coberturas, ${TETO})`,
  [pseudonimo(u.id), diaLocal(agora, fuso), carga, trabalho, n.prazos > 0, n.nt_exposto > 0, n.nt_cliques, n.nt_lista, n.nt_filtros, n.nt_coberturas]);
  await limparUsoVencido().catch((e) => console.error('Medição de uso (limpeza):', e.message));
  return [200, { ok: true }];
}

// ---------- relatório ----------
const DIA_MS = 86400000;
const dataUTC = (texto) => new Date(`${texto}T00:00:00Z`);
const textoDe = (d) => d.toISOString().slice(0, 10);
const mediana = (lista) => {
  if (!lista.length) return null;
  const o = [...lista].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : Math.round((o[m - 1] + o[m]) / 2);
};
const media = (soma, n) => (n ? Math.round((soma / n) * 100) / 100 : null);
const pct = (parte, todo) => (todo ? Math.round((parte / todo) * 1000) / 10 : null);

function resumir(pessoas, dias) {
  // pessoas: [{ novo }]; dias: Map(pessoa → linhas da semana)
  const fatia = (lista) => {
    const somaDias = lista.reduce((s, p) => s + (dias.get(p.pessoa)?.length || 0), 0);
    return { pessoas: lista.length, dias_ativos_media: media(somaDias, lista.length) };
  };
  const linhas = pessoas.flatMap((p) => dias.get(p.pessoa) || []);
  const expostas = pessoas.filter((p) => (dias.get(p.pessoa) || []).some((l) => l.nt_exposto));
  const diasComClique = (p) => (dias.get(p.pessoa) || []).filter((l) => l.nt_cliques > 0).length;
  const soma = (campo) => linhas.reduce((s, l) => s + l[campo], 0);
  return {
    ...fatia(pessoas),
    antigos: fatia(pessoas.filter((p) => !p.novo)),
    novos: fatia(pessoas.filter((p) => p.novo)),
    voltaram_pct: pct(pessoas.filter((p) => (dias.get(p.pessoa) || []).length > 0).length, pessoas.length),
    bloco: {
      expostas: expostas.length,
      abriram_fonte_pct: pct(expostas.filter((p) => diasComClique(p) >= 1).length, expostas.length),
      repetiram_pct: pct(expostas.filter((p) => diasComClique(p) >= 2).length, expostas.length),
      cliques: soma('nt_cliques'), listas: soma('nt_lista'), filtros: soma('nt_filtros'), coberturas: soma('nt_coberturas'),
    },
    operacao: {
      carga_ms_mediana: mediana(linhas.map((l) => l.carga_ms).filter((v) => v !== null)),
      trabalho_ms_mediana: mediana(linhas.map((l) => l.trabalho_ms).filter((v) => v !== null)),
      dias_com_prazos_pct: pct(linhas.filter((l) => l.prazos).length, linhas.length),
    },
  };
}

/**
 * Relatório do piloto, sempre agregado por grupo (nunca por pessoa nem por escritório).
 * Semanas de sete dias contadas a partir de pilotoDesde: as negativas são a linha de base, antes do bloco.
 * Grupo "piloto": escritórios em NOTICIAS_PAINEL agora. "controle": os demais. Elegível: advogado ativo de escritório
 * ativo, cadastrado antes do fim da semana; quem não voltou entra com zero dias.
 */
export async function relatorioDeUso({ pilotoDesde, semanasAntes = 2, semanas = 4, hoje = new Date(), env = process.env } = {}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(pilotoDesde)) || Number.isNaN(dataUTC(pilotoDesde).getTime())) throw new Error('Informe o início do piloto como AAAA-MM-DD.');
  if (!chaveDe(env)) throw new Error('USO_CHAVE não definida: sem ela não dá para ligar as linhas às pessoas.');
  const inicio = dataUTC(pilotoDesde);
  const de = new Date(inicio.getTime() - semanasAntes * 7 * DIA_MS);
  const ate = new Date(inicio.getTime() + semanas * 7 * DIA_MS);
  const papeis = Object.keys(PAPEIS).filter((p) => PAPEIS[p].advogado);
  const { rows: usuarios } = await banco().query(`SELECT u.id, u.conta_id, u.criado_em::date::text AS criado
    FROM usuarios u JOIN contas c ON c.id = u.conta_id WHERE u.ativo AND c.ativo AND u.papel = ANY($1)`, [papeis]);
  const { rows } = await banco().query(`SELECT pessoa, dia::text AS dia, carga_ms, trabalho_ms, prazos, nt_exposto, nt_cliques, nt_lista, nt_filtros, nt_coberturas
    FROM uso_dias WHERE dia >= $1 AND dia < $2`, [textoDe(de), textoDe(ate)]);
  const pessoas = usuarios.map((u) => ({ pessoa: pseudonimo(u.id, env), piloto: noticiasNoPainel(u.conta_id, env), criado: u.criado, novo: u.criado >= pilotoDesde, conta: u.conta_id }));
  const conhecidas = new Set(pessoas.map((p) => p.pessoa));

  const porSemana = [];
  for (let s = -semanasAntes; s < semanas; s++) {
    const a = textoDe(new Date(inicio.getTime() + s * 7 * DIA_MS));
    const b = textoDe(new Date(inicio.getTime() + (s + 1) * 7 * DIA_MS));
    const dias = new Map();
    for (const l of rows) if (l.dia >= a && l.dia < b && conhecidas.has(l.pessoa)) dias.set(l.pessoa, [...(dias.get(l.pessoa) || []), l]);
    const elegiveis = pessoas.filter((p) => p.criado < b);
    porSemana.push({
      semana: s, de: a, ate: textoDe(new Date(dataUTC(b).getTime() - DIA_MS)), fase: s < 0 ? 'antes' : 'piloto',
      completa: dataUTC(b).getTime() <= hoje.getTime(),
      piloto: resumir(elegiveis.filter((p) => p.piloto), dias),
      controle: resumir(elegiveis.filter((p) => !p.piloto), dias),
    });
  }
  // variação dos dias ativos por semana: piloto menos controle (só semanas completas)
  const mediaDaFase = (grupo, fase) => {
    const v = porSemana.filter((s) => s.fase === fase && s.completa).map((s) => s[grupo].dias_ativos_media).filter((x) => x !== null);
    return v.length ? Math.round((v.reduce((x, y) => x + y, 0) / v.length) * 100) / 100 : null;
  };
  const variacao = (grupo) => { const a = mediaDaFase(grupo, 'antes'); const d = mediaDaFase(grupo, 'piloto'); return a === null || d === null ? null : Math.round((d - a) * 100) / 100; };
  const vp = variacao('piloto'); const vc = variacao('controle');
  const contas = (piloto) => new Set(pessoas.filter((p) => p.piloto === piloto).map((p) => p.conta)).size;
  const avisos = [];
  if (!medicaoLigada(env)) avisos.push('USO_MEDIR não está ligada: nada novo está sendo registrado.');
  if (contas(false) === 0) avisos.push('Não há grupo de controle (NOTICIAS_PAINEL cobre todos os escritórios): só dá para comparar antes e depois.');
  if (contas(true) === 0) avisos.push('Nenhum escritório está no piloto (NOTICIAS_PAINEL vazia).');
  if (contas(true) < 10 || contas(false) < 10) avisos.push('Poucos escritórios em algum grupo: trate o resultado como exploratório e converse com quem usou e com quem ignorou o bloco.');
  if (porSemana.some((s) => !s.completa)) avisos.push('Há semanas ainda em andamento: ficam fora da variação.');
  return {
    piloto_desde: pilotoDesde,
    grupos: { piloto: { escritorios: contas(true), pessoas: pessoas.filter((p) => p.piloto).length }, controle: { escritorios: contas(false), pessoas: pessoas.filter((p) => !p.piloto).length } },
    semanas: porSemana,
    variacao_dias_ativos: { piloto: vp, controle: vc, diferenca: vp === null || vc === null ? null : Math.round((vp - vc) * 100) / 100 },
    avisos,
  };
}

/** apaga tudo o que foi medido (fim do piloto, ou a pedido) */
export async function apagarUso() {
  const r = await banco().query('DELETE FROM uso_dias');
  return r.rowCount || 0;
}
