// OpenJus · Notícias jurídicas: as rotas que o painel lê.
//
//   GET /api/noticias/destaques?fuso=America/Recife          até quatro grupos, em ordem editorial
//   GET /api/noticias?area=&fonte=&limite=&cursor=&fuso=     lista cronológica dos últimos sete dias
//
// Só leitura, só com login (token de API é recusado em server.js). A resposta é igual para todo mundo: não há nada
// pessoal aqui. "Link já aberto" fica no navegador de cada pessoa (localStorage), não no servidor.
//
// Estas rotas NUNCA consultam os veículos: leem o catálogo que a coleta gravou (src/noticias/coleta.js). O catálogo
// classificado fica em memória e é refeito quando o banco muda (matéria nova, corrigida, vencida ou retirada), então uma
// retirada some da resposta seguinte, mesmo feita por outro processo (npm run noticias -- --retirar).
import { linha, linhas } from '../db.js';
import { falha } from '../http.js';
import { lerAjustes } from '../ajustes.js';
import { fusoValido, FUSO_PADRAO } from '../fusos.js';
import { CANAIS, VEICULOS, canaisLigados, noticiasNoPainel } from './canais.js';
import { AREAS, AREA_GERAL, TIPOS, DICIONARIO_VERSAO, classificar } from './classificar.js';
import { situacaoDosCanais } from './coleta.js';
import { destaques, listar, lerCursor, principalDe, diaLocal, ErroCursor, JANELA_DA_LISTA_DIAS } from './selecao.js';

const LIMITE_PADRAO = 20;
const LIMITE_MAXIMO = 50;
const IDS_DE_AREA = new Set([...AREAS.map((a) => a.id), AREA_GERAL.id]);

// ---------- catálogo em memória ----------
let memoria = null; // { chave, artigos }

/** hosts em que o link de uma matéria do veículo pode estar (os mesmos da coleta) */
function hostsDoVeiculo(veiculo) {
  return new Set(CANAIS.filter((c) => c.veiculo === veiculo).flatMap((c) => c.dominiosLinks.map((h) => c.hostCanonico?.[h] || h)));
}
const hostDe = (url) => { try { const u = new URL(url); return u.protocol === 'https:' ? u.hostname : null; } catch { return null; } };

/**
 * Matérias publicadas dos canais ligados, já classificadas. Só sai link https de host que está no cadastro do veículo:
 * mesmo que algo estranho chegasse ao banco, não chegaria ao painel.
 */
async function catalogo(ligados) {
  const ids = ligados.map((c) => c.id);
  const v = await linha('SELECT count(*)::int AS n, coalesce(max(id), 0) AS maior, coalesce(extract(epoch FROM max(atualizado_em))::text, \'\') AS mexido FROM noticias_artigos');
  const chave = [DICIONARIO_VERSAO, ids.join(','), v.n, v.maior, v.mexido].join('|');
  if (memoria?.chave === chave) return memoria.artigos;
  const hosts = new Map();
  const artigos = [];
  for (const r of await linhas(`SELECT a.id, a.veiculo, a.url, a.titulo, a.categorias, a.publicado_em, a.coletado_em FROM noticias_artigos a
      WHERE a.situacao = 'publicado' AND a.publicado_em > now() - make_interval(days => $2)
        AND EXISTS (SELECT 1 FROM noticias_origens o WHERE o.artigo_id = a.id AND o.canal_id = ANY($1::text[]))
      ORDER BY a.publicado_em DESC, a.id DESC`, [ids, JANELA_DA_LISTA_DIAS + 1])) {
    if (!VEICULOS[r.veiculo]) continue;
    if (!hosts.has(r.veiculo)) hosts.set(r.veiculo, hostsDoVeiculo(r.veiculo));
    if (!hosts.get(r.veiculo).has(hostDe(r.url))) continue;
    const artigo = { id: r.id, veiculo: r.veiculo, url: r.url, titulo: r.titulo, categorias: r.categorias || [], publicadoEm: new Date(r.publicado_em), coletadoEm: new Date(r.coletado_em) };
    artigos.push(Object.assign(artigo, classificar(artigo)));
  }
  memoria = { chave, artigos };
  return artigos;
}

/** só para os testes: esquece o catálogo em memória */
export const esquecerCatalogo = () => { memoria = null; };

// ---------- resposta ----------
const materia = (a) => ({
  artigo_id: `a_${a.id}`,
  titulo: a.titulo,
  fonte: VEICULOS[a.veiculo].nome,
  veiculo: a.veiculo,
  url: a.url,
  publicado_em: a.publicadoEm.toISOString(),
});

function grupoParaResposta(grupo, principal, fuso) {
  return {
    grupo_id: `g_${grupo.id}`,
    ...materia(principal),
    dia_local: diaLocal(principal.publicadoEm, fuso),
    areas: principal.areas,
    tipo: principal.tipo,
    outras_fontes: grupo.membros.filter((a) => a !== principal).sort((x, y) => y.publicadoEm - x.publicadoEm || y.id - x.id).map(materia),
  };
}

/**
 * Como está a coleta. 'ok': todos os canais ligados foram conferidos há pouco. 'parcial': algum está atrasado.
 * 'atrasado': todos (ou a coleta está desligada).
 * verificado_em, com algum canal em dia, é a conferência mais ANTIGA entre eles: a hora a partir da qual pode ter saído
 * algo que ainda não está aqui. Com todos atrasados, é a última conferência que deu certo (a hora real do que está na
 * tela). Nunca conferido: nulo. Canal sem novidade não é canal atrasado.
 */
async function estadoDaColeta(ligados, agora) {
  const canais = (await situacaoDosCanais({ ligados, agora })).filter((c) => c.ligado);
  const emDia = canais.filter((c) => !c.atrasado);
  const atrasados = canais.filter((c) => c.atrasado);
  const horas = (lista) => lista.map((c) => (c.verificado_em ? new Date(c.verificado_em).getTime() : NaN)).filter(Number.isFinite);
  const base = emDia.length ? Math.min(...horas(emDia)) : Math.max(...horas(atrasados));
  return {
    verificado_em: Number.isFinite(base) ? new Date(base).toISOString() : null,
    estado: !emDia.length ? 'atrasado' : atrasados.length ? 'parcial' : 'ok',
    fontes_atrasadas: atrasados.map((c) => ({ id: c.id, nome: c.nome, veiculo: c.veiculo })),
  };
}

async function fusoDoPedido(params) {
  const pedido = params.get('fuso');
  if (pedido !== null) {
    if (!fusoValido(pedido)) falha(400, 'fuso precisa ser um nome válido, como America/Recife.');
    return pedido;
  }
  const doEscritorio = (await lerAjustes()).fuso;
  return fusoValido(doEscritorio) ? doEscritorio : FUSO_PADRAO;
}

/** Rotas das notícias. `agora` e `ligados` existem para os testes; em produção valem o relógio e a configuração. */
export async function rotasNoticias(req, caminho, corpo, u, params, { agora = new Date(), ligados = canaisLigados() } = {}) {
  if (caminho !== '/api/noticias' && caminho !== '/api/noticias/destaques') return null;
  if (req.method !== 'GET') return null;
  if (!noticiasNoPainel(u.conta_id)) falha(403, 'As notícias jurídicas não estão ligadas para este escritório.');
  const fuso = await fusoDoPedido(params);
  const artigos = await catalogo(ligados);
  const comum = { data_local: diaLocal(agora, fuso), fuso, ...(await estadoDaColeta(ligados, agora)) };

  if (caminho === '/api/noticias/destaques') {
    const itens = destaques(artigos, { agora, fuso }).map((d) => ({ ...grupoParaResposta(d.grupo, d.principal, fuso), periodo: d.periodo }));
    return [200, { ...comum, itens }];
  }

  const veiculosLigados = [...new Set(ligados.map((c) => c.veiculo))];
  const area = params.get('area') || null;
  if (area && !IDS_DE_AREA.has(area)) falha(400, 'Área desconhecida.');
  const fonte = params.get('fonte') || null;
  if (fonte && !veiculosLigados.includes(fonte)) falha(400, 'Fonte desconhecida.');
  let limite = LIMITE_PADRAO;
  if (params.get('limite') !== null) {
    limite = Number(params.get('limite'));
    if (!/^\d{1,3}$/.test(params.get('limite')) || limite < 1 || limite > LIMITE_MAXIMO) falha(400, `limite precisa ser um número de 1 a ${LIMITE_MAXIMO}.`);
  }
  let cursor = null;
  if (params.get('cursor')) {
    try { cursor = lerCursor(params.get('cursor'), { area, fonte }); } catch (e) {
      if (e instanceof ErroCursor) falha(400, 'Este ponto da lista não vale mais. Recarregue as notícias.');
      throw e;
    }
    if (cursor.t > agora.getTime() + 60000) falha(400, 'Este ponto da lista não vale mais. Recarregue as notícias.');
  }

  const pagina = listar(artigos, { agora, area, fonte, limite, cursor });
  return [200, {
    ...comum,
    itens: pagina.itens.map((x) => grupoParaResposta(x.grupo, principalDe(x.grupo, fonte), fuso)),
    proximo_cursor: pagina.proximoCursor,
    novas: pagina.novas,
    filtros: {
      areas: [...AREAS, AREA_GERAL].map((a) => ({ id: a.id, nome: a.nome })),
      fontes: veiculosLigados.map((id) => ({ id, nome: VEICULOS[id].nome })),
      tipos: Object.entries(TIPOS).filter(([id]) => id !== 'publicidade').map(([id, nome]) => ({ id, nome })),
    },
    // veículos do cadastro que esta instalação ainda não integra: só o atalho para a página inicial deles
    portais: Object.entries(VEICULOS).filter(([id]) => !veiculosLigados.includes(id)).map(([, x]) => ({ nome: x.nome, url: x.site })),
  }];
}
