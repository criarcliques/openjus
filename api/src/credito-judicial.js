// OpenJus: detector de precatório e RPV. Marca os processos do escritório em que há requisitório expedido, ou que
// estão em cumprimento de sentença/execução contra ente público. É só um selo e um filtro para o advogado: nada sai
// do escritório, e não há oferta ligada a isto.
//
// A leitura é por texto (nome e complementos das movimentações, classe do processo, nomes do polo passivo). O DataJud
// não traz um campo "tem precatório", e os códigos de movimento variam entre tribunais: por isso o selo guarda a frase
// que o motivou (credito_base) e o advogado confere.
import { linha, linhas, query } from './db.js';
import { falha } from './http.js';
import { exigirJuridico } from './auth.js';

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const RE_PRECATORIO = /precatorio/; // masculino: "carta precatória" é outra coisa e não entra
const RE_RPV = /requisicao de pequeno valor|\brpv\b|pequeno valor/;
const RE_REQUISITORIO = /requisitori|oficio requisit|requisicao de pagamento/;
const RE_EXPEDIDO = /expedi|expeca|transmiti|inscri|autuad|cadastrad|emiti|encaminhad|remeti|deposit|pagamento/;
// o que desfaz: cancelamento ou devolução do requisitório
const RE_DESFEITO = /cancelad|cancelamento|devolvid|devolucao|estorn|tornad[oa] sem efeito/;
const RE_EXECUCAO = /cumprimento de sentenca|cumprimento provisorio|execucao contra a fazenda|execucao de titulo|execucao de sentenca|liquidacao de sentenca|precatorio|requisicao de pequeno valor/;
const RE_ENTE = /\buniao\b|uniao federal|fazenda (publica|nacional|estadual|municipal|do estado|do municipio)|\bestado d[eoa]\b|\bmunicipio d[eoa]\b|prefeitura|distrito federal|\binss\b|instituto nacional d[oe] seguro|autarquia|fundacao publica|\bincra\b|\bibama\b|\bfunasa\b|\bdnit\b|\bdetran\b|\bder\b|governo d[oe]|camara municipal|assembleia legislativa|universidade (federal|estadual)|instituto federal|procuradoria|advocacia.geral/;

/** Lê as movimentações (mais novas primeiro) e diz se há requisitório. Pura: usada nos testes. */
export function lerRequisitorio(movs) {
  for (const m of movs) {
    const t = semAcento(`${m.nome} ${JSON.stringify(m.complementos || [])}`);
    const ehPrec = RE_PRECATORIO.test(t);
    const ehRpv = RE_RPV.test(t);
    if (!ehPrec && !ehRpv && !RE_REQUISITORIO.test(t)) continue;
    // a movimentação mais recente sobre o requisitório decide: se foi cancelado ou devolvido, não há selo
    if (RE_DESFEITO.test(t)) return null;
    if (!RE_EXPEDIDO.test(t)) continue;
    // "requisitório" sem dizer qual: fica como precatório só se o texto falar em precatório
    const tipo = ehRpv && !ehPrec ? 'rpv' : ehPrec ? 'precatorio' : 'rpv';
    return { tipo, em: String(m.data_hora instanceof Date ? m.data_hora.toISOString() : m.data_hora).slice(0, 10), frase: String(m.nome).slice(0, 160) };
  }
  return null;
}

export const ehEntePublico = (nome) => RE_ENTE.test(semAcento(nome));
export const ehFaseDeExecucao = (texto) => RE_EXECUCAO.test(semAcento(texto));

/** Avalia um processo e grava o selo (dentro do escritório). Devolve o que ficou. */
export async function avaliarProcesso(processoId) {
  const p = await linha('SELECT id, classe, assuntos, requisitorio FROM processos WHERE id = $1', [processoId]);
  if (!p) return null;
  const movs = await linhas('SELECT nome, complementos, data_hora FROM movimentacoes WHERE processo_id = $1 ORDER BY data_hora DESC LIMIT 400', [processoId]);
  const partes = await linhas(`SELECT nome, tipo_pessoa FROM processo_partes WHERE processo_id = $1 AND polo IN ('PA', 'PASSIVO')`, [processoId]).catch(() => []);
  const req = lerRequisitorio(movs);
  const movExec = movs.find((m) => ehFaseDeExecucao(m.nome));
  const fase = ehFaseDeExecucao(p.classe) || !!movExec || !!req;
  const parteEnte = partes.find((x) => ehEntePublico(x.nome) || ['autoridade', 'orgaorepresentacao'].includes(x.tipo_pessoa));
  const ente = !!parteEnte || /fazenda publica/.test(semAcento(p.classe)) || !!req;
  const base = [
    req ? `Movimentação de ${req.em.split('-').reverse().join('/')}: "${req.frase}"` : null,
    !req && fase ? `Fase de execução: ${ehFaseDeExecucao(p.classe) ? `classe "${p.classe}"` : `movimentação "${String(movExec.nome).slice(0, 120)}"`}` : null,
    !req && parteEnte ? `Polo passivo: ${String(parteEnte.nome).slice(0, 120)}` : null,
  ].filter(Boolean).join(' · ') || null;
  return linha(`UPDATE processos SET requisitorio = $2, requisitorio_em = $3, fase_execucao = $4, ente_publico = $5, credito_base = $6, credito_avaliado_em = now()
    WHERE id = $1 RETURNING id, requisitorio, requisitorio_em, fase_execucao, ente_publico, credito_base`,
  [processoId, req?.tipo ?? null, req?.em ?? null, fase, ente, base]);
}

/** Avalia os que ainda não foram avaliados (ou todos, com forcar). Chamado ao abrir a tela e depois de cada sincronização. */
export async function avaliarPendentes({ limite = 300, forcar = false } = {}) {
  const ids = await linhas(`SELECT id FROM processos WHERE ${forcar ? 'TRUE' : 'credito_avaliado_em IS NULL'} ORDER BY id LIMIT $1`, [limite]);
  for (const { id } of ids) await avaliarProcesso(id);
  return ids.length;
}

export async function rotasCreditoJudicial(req, caminho, corpo, u, params) {
  if (!caminho.startsWith('/api/credito-judicial')) return null;
  exigirJuridico(u);
  const m = req.method;
  if (caminho === '/api/credito-judicial' && m === 'GET') {
    await avaliarPendentes();
    const filtro = params.get('tipo');
    const onde = filtro === 'precatorio' ? `p.requisitorio = 'precatorio'` : filtro === 'rpv' ? `p.requisitorio = 'rpv'`
      : filtro === 'execucao' ? 'p.requisitorio IS NULL AND p.fase_execucao AND p.ente_publico' : '(p.requisitorio IS NOT NULL OR (p.fase_execucao AND p.ente_publico))';
    const processos = await linhas(`SELECT p.id, p.numero_cnj, p.tribunal, p.classe, p.valor_causa, p.requisitorio, p.requisitorio_em, p.fase_execucao, p.ente_publico,
        p.credito_base, p.responsavel_id, r.nome AS responsavel_nome,
        (SELECT string_agg(c.nome, ', ' ORDER BY c.nome) FROM processo_clientes pc JOIN clientes c ON c.id = pc.cliente_id WHERE pc.processo_id = p.id) AS clientes
      FROM processos p LEFT JOIN usuarios r ON r.id = p.responsavel_id
      WHERE p.arquivado_em IS NULL AND ${onde} ORDER BY p.requisitorio_em DESC NULLS LAST, p.id DESC LIMIT 500`);
    const t = await linha(`SELECT count(*) FILTER (WHERE requisitorio = 'precatorio')::int AS precatorios, count(*) FILTER (WHERE requisitorio = 'rpv')::int AS rpvs,
        count(*) FILTER (WHERE requisitorio IS NULL AND fase_execucao AND ente_publico)::int AS em_execucao, count(*)::int AS processos
      FROM processos WHERE arquivado_em IS NULL`);
    return [200, { processos, totais: t,
      aviso: 'Selo calculado a partir das movimentações, da classe e das partes. Confira nos autos: é uma leitura automática.' }];
  }
  if (caminho === '/api/credito-judicial/reavaliar' && m === 'POST') {
    if (u.papel !== 'dono') falha(403, 'Só o responsável pelo escritório reavalia a carteira inteira.');
    return [200, { avaliados: await avaliarPendentes({ limite: 2000, forcar: true }) }];
  }
  return null;
}
