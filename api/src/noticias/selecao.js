// OpenJus · Notícias jurídicas: como as manchetes viram os destaques do dia e a lista completa.
//
// Funções puras: recebem as matérias já classificadas (src/noticias/classificar.js) e a hora, e devolvem o que mostrar.
// Duas perguntas, duas regras:
//   destaques → "o que vale a pena ler hoje?": pontuação por grupo, até quatro.
//   lista     → "o que saiu por último?": ordem cronológica, com filtros e cursor.
import { VEICULOS } from './canais.js';
import { FORA_DOS_DESTAQUES, jaccard } from './classificar.js';
import { FUSO_PADRAO, fusoValido } from '../fusos.js';

// Pesos dos destaques: hipóteses de produto. Mexa aqui e nos testes que reproduzem o exemplo da especificação.
export const PESOS = {
  recencia: 40,          // 40 × max(0, 1 − idade em horas / 72)
  janelaHoras: 72,
  qualificado: 30,       // decisão, precedente, norma publicada ou votação concluída, ditos com todas as letras
  outroVeiculo: 10,      // por veículo a mais cobrindo o mesmo fato...
  tetoOutrosVeiculos: 20, // ...até este teto
  orgaoDoAto: 10,        // o órgão responsável pelo ato está entre as fontes
};
export const DESTAQUES = 4;
export const POR_VEICULO = 2;          // no máximo dois destaques do mesmo veículo, se houver alternativa
export const JANELA_DA_LISTA_DIAS = 7;
const AGRUPAR_ATE_MS = 48 * 3600 * 1000;
const SEMELHANCA_MINIMA = 0.65;
const HORA = 3600 * 1000;

// ---------- dia local ----------
const formatadores = new Map();
/** 'AAAA-MM-DD' do instante no fuso (o "hoje" de quem lê, não o do servidor) */
export function diaLocal(instante, fuso = FUSO_PADRAO) {
  const f = fusoValido(fuso) ? fuso : FUSO_PADRAO;
  if (!formatadores.has(f)) formatadores.set(f, new Intl.DateTimeFormat('en-CA', { timeZone: f, year: 'numeric', month: '2-digit', day: '2-digit' }));
  return formatadores.get(f).format(instante);
}

// ---------- grupos ----------
const mesmoFato = (a, b) => a.veiculo !== b.veiculo
  && Math.abs(a.publicadoEm - b.publicadoEm) <= AGRUPAR_ATE_MS
  && a.fase !== null && a.fase === b.fase   // "vai julgar", "suspendeu" e "fixou tese" são fatos diferentes
  && a.marcas === b.marcas                  // mesmo resultado, mesma negação, mesmos números
  && jaccard(a.termos, b.termos) >= SEMELHANCA_MINIMA;

/**
 * Junta coberturas do MESMO fato em veículos diferentes. Só com evidência forte: mesmo identificador público (órgão +
 * Tema, recurso, projeto...), até 48 horas, mesma fase, mesmo resultado e títulos parecidos. Sem isso, cada matéria é
 * um grupo sozinha. Na dúvida, separado: um grupo errado esconde uma notícia; dois itens parecidos, não.
 * O id do grupo é o da matéria mais antiga dele (não muda quando chega outra cobertura).
 */
export function agrupar(artigos) {
  const grupos = [];
  const porEvento = new Map();
  for (const a of [...artigos].sort((x, y) => x.publicadoEm - y.publicadoEm || x.id - y.id)) {
    let grupo = null;
    if (a.evento) {
      let candidatos = porEvento.get(a.evento);
      if (!candidatos) porEvento.set(a.evento, candidatos = []);
      grupo = candidatos.find((g) => g.membros.every((m) => mesmoFato(m, a))) || null;
      if (!grupo) { grupo = { id: a.id, membros: [] }; candidatos.push(grupo); }
    } else {
      grupo = { id: a.id, membros: [] };
    }
    if (!grupo.membros.length) grupos.push(grupo);
    grupo.membros.push(a);
  }
  return grupos;
}

const ehDoOrgao = (a) => !!a.orgao && VEICULOS[a.veiculo]?.orgao === a.orgao;
const maisRecente = (lista) => lista.reduce((m, a) => (a.publicadoEm > m.publicadoEm || (a.publicadoEm.getTime() === m.publicadoEm.getTime() && a.id > m.id) ? a : m));

/**
 * A matéria que representa o grupo: a do veículo pedido no filtro, se houver; senão a do órgão responsável pelo ato;
 * senão a mais recente.
 */
export function principalDe(grupo, veiculo = null) {
  const doVeiculo = veiculo ? grupo.membros.filter((a) => a.veiculo === veiculo) : [];
  if (doVeiculo.length) return maisRecente(doVeiculo);
  const doOrgao = grupo.membros.filter(ehDoOrgao);
  return maisRecente(doOrgao.length ? doOrgao : grupo.membros);
}

// ---------- destaques ----------
/** Pontos de um grupo na hora dada, com as parcelas (para conferir e para os testes). */
export function pontuar(grupo, agora) {
  const principal = principalDe(grupo);
  const idadeHoras = Math.max(0, (agora - principal.publicadoEm) / HORA);
  const veiculos = new Set(grupo.membros.map((a) => a.veiculo));
  const ato = principal.tipo === 'julgamento' || principal.tipo === 'legislativo';
  const parcelas = {
    recencia: PESOS.recencia * Math.max(0, 1 - idadeHoras / PESOS.janelaHoras),
    qualificado: principal.qualificado ? PESOS.qualificado : 0,
    cobertura: Math.min(PESOS.tetoOutrosVeiculos, PESOS.outroVeiculo * (veiculos.size - 1)),
    orgao: ato && grupo.membros.some(ehDoOrgao) ? PESOS.orgaoDoAto : 0,
  };
  return { pontos: parcelas.recencia + parcelas.qualificado + parcelas.cobertura + parcelas.orgao, parcelas, principal };
}

/**
 * Até quatro grupos, em ordem editorial. Primeiro os de hoje (no fuso de quem lê); as vagas que sobrarem vão para os
 * dias anteriores, até 72 horas, marcados como tal. Opinião, publicidade, agenda e divulgação institucional não entram.
 * No máximo dois por veículo; o limite só cede para preencher vaga dentro do mesmo período.
 */
export function destaques(artigos, { agora = new Date(), fuso = FUSO_PADRAO } = {}) {
  const hoje = diaLocal(agora, fuso);
  const limite = agora.getTime() - PESOS.janelaHoras * HORA;
  const elegiveis = artigos.filter((a) => !FORA_DOS_DESTAQUES.has(a.tipo) && a.publicadoEm.getTime() >= limite);
  const candidatos = agrupar(elegiveis).map((g) => {
    const p = pontuar(g, agora);
    return { grupo: g, ...p, periodo: diaLocal(p.principal.publicadoEm, fuso) === hoje ? 'hoje' : 'anteriores' };
  }).sort((x, y) => y.pontos - x.pontos || y.principal.publicadoEm - x.principal.publicadoEm || y.principal.id - x.principal.id);

  const escolhidos = [];
  const porVeiculo = new Map();
  for (const periodo of ['hoje', 'anteriores']) {
    const doPeriodo = candidatos.filter((c) => c.periodo === periodo);
    const pegar = (comLimite) => {
      for (const c of doPeriodo) {
        if (escolhidos.length >= DESTAQUES) return;
        if (escolhidos.includes(c)) continue;
        const v = c.principal.veiculo;
        if (comLimite && (porVeiculo.get(v) || 0) >= POR_VEICULO) continue;
        escolhidos.push(c);
        porVeiculo.set(v, (porVeiculo.get(v) || 0) + 1);
      }
    };
    pegar(true);
    pegar(false);
  }
  // dentro de cada período, a ordem é a da pontuação (quem entrou na segunda passada não fica preso no fim)
  const ordem = new Map(candidatos.map((c, i) => [c, i]));
  return escolhidos.sort((x, y) => (x.periodo === y.periodo ? ordem.get(x) - ordem.get(y) : x.periodo === 'hoje' ? -1 : 1));
}

// ---------- lista completa ----------
export class ErroCursor extends Error {}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
/** cursor opaco → { t, a, f, d, g }, ou erro se não for um cursor nosso ou se os filtros mudaram */
export function lerCursor(texto, { area = null, fonte = null } = {}) {
  let c;
  try { c = JSON.parse(Buffer.from(String(texto), 'base64url').toString('utf8')); } catch { throw new ErroCursor('cursor inválido'); }
  const inteiro = (n) => Number.isSafeInteger(n) && n >= 0;
  if (!c || c.v !== 1 || !inteiro(c.t) || !inteiro(c.d) || !inteiro(c.g) || String(texto).length > 300) throw new ErroCursor('cursor inválido');
  if ((c.a ?? null) !== area || (c.f ?? null) !== fonte) throw new ErroCursor('cursor de outra consulta');
  return c;
}

/**
 * Página da lista: grupos em ordem cronológica decrescente (a publicação mais recente do grupo; o id desempata).
 * `cursor` fixa o instante da primeira página: o que foi coletado depois não entra nas páginas seguintes (a leitura não
 * se mexe) e é contado em `novas`. Publicidade não aparece.
 */
export function listar(artigos, { agora = new Date(), area = null, fonte = null, limite = 20, cursor = null } = {}) {
  const t = cursor ? cursor.t : agora.getTime();
  const desde = t - JANELA_DA_LISTA_DIAS * 24 * HORA;
  const visiveis = artigos.filter((a) => a.tipo !== 'publicidade' && a.publicadoEm.getTime() >= desde);
  const serve = (g) => (!area || g.membros.some((a) => a.areas.includes(area))) && (!fonte || g.membros.some((a) => a.veiculo === fonte));
  const ordenar = (grupos) => grupos.filter(serve).map((g) => {
    // a posição na lista é a da matéria que aparece: a hora mostrada, o dia do separador e a ordem contam a mesma coisa
    const principal = principalDe(g, fonte);
    return { grupo: g, principal, em: principal.publicadoEm.getTime() };
  }).sort((x, y) => y.em - x.em || y.grupo.id - x.grupo.id);

  const daConsulta = ordenar(agrupar(cursor ? visiveis.filter((a) => a.coletadoEm.getTime() <= t) : visiveis));
  const resto = cursor ? daConsulta.filter((x) => x.em < cursor.d || (x.em === cursor.d && x.grupo.id < cursor.g)) : daConsulta;
  const pagina = resto.slice(0, limite);
  const ultimo = pagina[pagina.length - 1];
  return {
    itens: pagina,
    proximoCursor: resto.length > limite ? b64({ v: 1, t, a: area, f: fonte, d: ultimo.em, g: ultimo.grupo.id }) : null,
    novas: cursor ? visiveis.filter((a) => a.coletadoEm.getTime() > t && (!area || a.areas.includes(area)) && (!fonte || a.veiculo === fonte)).length : 0,
  };
}
