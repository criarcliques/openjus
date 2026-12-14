// OpenJus: cálculos jurídicos. Atualização monetária e juros (cível, Fazenda Pública, trabalhista e indébito
// tributário) e as calculadoras do catálogo: aposentadoria (tempo e regras), rescisão trabalhista, pensão
// alimentícia em atraso e revisional bancária.
//
// O cálculo em si é do motor (src/calculo), que é puro. Aqui ficam as rotas: simular, guardar, listar, conferir.
// O resultado guardado não muda quando os índices são atualizados: para recalcular, a pessoa salva de novo.
// Todo cálculo nasce "a conferir" e só um(a) advogado(a) marca como conferido.
import { linha, linhas, query } from './db.js';
import { falha, inteiro, texto } from './http.js';
import { exigirJuridico, exigirAdvogado } from './auth.js';
import { atualizar, normalizarEntrada, VERSAO_MOTOR } from './calculo/atualizacao.js';
import { montarRegime, seriesDoRegime, REGIMES } from './calculo/regimes.js';
import { ErroCalculo } from './calculo/numeros.js';
import { TIPOS, catalogo } from './calculo/tipos.js';
import { lerCnis, periodosDoCnis } from './calculo/cnis.js';
import { lerPdfEmWorker, ErroLeitura } from './pdf-worker.js';
import { carregarIndices, estadoIndices, sincronizarEmSegundoPlano } from './indices.js';

const AVISO = 'Cálculo de apoio: confira os critérios com o título e com o juízo do processo antes de usar em petição.';

/** Roda o motor com os índices da base. Erro de entrada ou de índice vira 400 com a mensagem do motor. */
export async function calcularAtualizacao(entrada) {
  try {
    const limpa = normalizarEntrada(entrada);
    const indices = await carregarIndices(seriesDoRegime(montarRegime(limpa)));
    return { ...atualizar(limpa, indices), aviso: AVISO };
  } catch (e) {
    if (e instanceof ErroCalculo) falha(400, e.message);
    throw e;
  }
}

/** Calcula qualquer tipo: a atualização tem motor próprio; os demais estão no catálogo (src/calculo/tipos.js). */
export async function calcular(tipo, entrada) {
  if (tipo === 'atualizacao') return calcularAtualizacao(entrada);
  const t = TIPOS[tipo];
  if (!t) falha(400, 'Tipo de cálculo inválido.');
  try {
    const indices = t.series.length ? await carregarIndices(t.series) : {};
    return { ...t.calcular(entrada, indices), aviso: AVISO };
  } catch (e) {
    if (e instanceof ErroCalculo) falha(400, e.message);
    throw e;
  }
}
const subtipoDe = (r) => String(r.regime || r.subtipo || '').slice(0, 40);
const totalDe = (r) => r.totais?.total_centavos ?? r.total_centavos ?? 0;

const COLUNAS = `c.id, c.tipo, c.titulo, c.regime, c.cliente_id, c.processo_id, c.total_centavos, c.data_final, c.estado, c.conferido_em,
  c.criado_em, c.atualizado_em, cl.nome AS cliente_nome, p.numero_cnj, uc.nome AS criado_por_nome, uf.nome AS conferido_por_nome`;
const JUNCOES = `FROM calculos c LEFT JOIN clientes cl ON cl.id = c.cliente_id LEFT JOIN processos p ON p.id = c.processo_id
  LEFT JOIN usuarios uc ON uc.id = c.criado_por LEFT JOIN usuarios uf ON uf.id = c.conferido_por`;

async function vinculos(corpo) {
  const clienteId = inteiro(corpo.cliente_id, { campo: 'o cliente' });
  const processoId = inteiro(corpo.processo_id, { campo: 'o processo' });
  if (clienteId && !(await linha('SELECT id FROM clientes WHERE id = $1', [clienteId]))) falha(404, 'Cliente não encontrado.');
  // a RLS já esconde o processo que a pessoa não pode ver
  if (processoId && !(await linha('SELECT id FROM processos WHERE id = $1', [processoId]))) falha(404, 'Processo não encontrado.');
  return { clienteId, processoId };
}

export async function rotasCalculos(req, caminho, corpo, u, params) {
  if (!caminho.startsWith('/api/calculos')) return null;
  exigirJuridico(u);
  const m = req.method;
  let r;

  // ---------- índices ----------
  if (caminho === '/api/calculos/indices' && m === 'GET') return [200, await estadoIndices()];
  if (caminho === '/api/calculos/indices/sincronizar' && m === 'POST') {
    if (u.papel !== 'dono') falha(403, 'Só o responsável pelo escritório pede a sincronização dos índices.');
    return [202, { iniciada: sincronizarEmSegundoPlano() }];
  }

  // ---------- leitura do extrato do CNIS (nada é guardado: devolve os vínculos para a pessoa conferir) ----------
  if (caminho === '/api/calculos/cnis/ler' && m === 'POST') return [200, await lerExtratoCnis(corpo)];

  // ---------- catálogo das calculadoras e simulação sem guardar ----------
  if (caminho === '/api/calculos/tipos' && m === 'GET') return [200, { tipos: catalogo() }];
  if ((r = caminho.match(/^\/api\/calculos\/([a-z]{3,20})\/simular$/)) && m === 'POST') {
    return [200, { resultado: await calcular(r[1], corpo.entrada ?? corpo) }];
  }

  // ---------- cálculos guardados ----------
  if (caminho === '/api/calculos' && m === 'GET') {
    const filtros = [];
    const args = [];
    const cli = inteiro(params.get('cliente_id') || null, { campo: 'o cliente' });
    const proc = inteiro(params.get('processo_id') || null, { campo: 'o processo' });
    if (cli) { args.push(cli); filtros.push(`c.cliente_id = $${args.length}`); }
    if (proc) { args.push(proc); filtros.push(`c.processo_id = $${args.length}`); }
    const tipo = params.get('tipo');
    if (tipo) { args.push(String(tipo).slice(0, 20)); filtros.push(`c.tipo = $${args.length}`); }
    const itens = await linhas(`SELECT ${COLUNAS} ${JUNCOES} ${filtros.length ? `WHERE ${filtros.join(' AND ')}` : ''} ORDER BY c.atualizado_em DESC LIMIT 500`, args);
    return [200, { calculos: itens, regimes: REGIMES, versao_motor: VERSAO_MOTOR }];
  }
  if (caminho === '/api/calculos' && m === 'POST') {
    const titulo = texto(corpo.titulo, { campo: 'o título', max: 160, obrigatorio: true });
    const { clienteId, processoId } = await vinculos(corpo);
    const tipo = corpo.tipo === undefined ? 'atualizacao' : String(corpo.tipo);
    const resultado = await calcular(tipo, corpo.entrada);
    const c = await linha(`INSERT INTO calculos (tipo, titulo, regime, cliente_id, processo_id, entrada, resultado, total_centavos, data_final, criado_por)
      VALUES ($10, $1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [titulo, subtipoDe(resultado), clienteId, processoId, JSON.stringify(resultado.entrada), JSON.stringify(resultado), totalDe(resultado), resultado.data_final, u.id, tipo]);
    return [201, { calculo: await ler(c.id) }];
  }
  if ((r = caminho.match(/^\/api\/calculos\/(\d+)$/))) {
    const id = Number(r[1]);
    const atual = await ler(id);
    if (!atual) falha(404, 'Cálculo não encontrado.');
    if (m === 'GET') return [200, { calculo: atual }];
    if (m === 'PUT') {
      const titulo = texto(corpo.titulo, { campo: 'o título', max: 160, obrigatorio: true });
      const { clienteId, processoId } = await vinculos(corpo);
      // mudou a conta: volta a "a conferir" (quem conferiu, conferiu a versão anterior)
      const resultado = await calcular(atual.tipo, corpo.entrada);
      await query(`UPDATE calculos SET titulo = $2, regime = $3, cliente_id = $4, processo_id = $5, entrada = $6, resultado = $7, total_centavos = $8, data_final = $9,
        estado = 'a_conferir', conferido_por = NULL, conferido_em = NULL, atualizado_em = now() WHERE id = $1`,
      [id, titulo, subtipoDe(resultado), clienteId, processoId, JSON.stringify(resultado.entrada), JSON.stringify(resultado), totalDe(resultado), resultado.data_final]);
      return [200, { calculo: await ler(id) }];
    }
    if (m === 'DELETE') {
      if (atual.estado === 'conferido' && u.papel !== 'dono' && atual.criado_por !== u.id) falha(403, 'Cálculo conferido só é apagado por quem criou ou pelo responsável pelo escritório.');
      await query('DELETE FROM calculos WHERE id = $1', [id]);
      return [200, { ok: true }];
    }
  }
  if ((r = caminho.match(/^\/api\/calculos\/(\d+)\/conferir$/)) && m === 'POST') {
    exigirAdvogado(u);
    const id = Number(r[1]);
    const desfazer = corpo.conferido === false;
    const ok = await linha(desfazer
      ? `UPDATE calculos SET estado = 'a_conferir', conferido_por = NULL, conferido_em = NULL WHERE id = $1 RETURNING id`
      : `UPDATE calculos SET estado = 'conferido', conferido_por = $2, conferido_em = now() WHERE id = $1 RETURNING id`, desfazer ? [id] : [id, u.id]);
    if (!ok) falha(404, 'Cálculo não encontrado.');
    return [200, { calculo: await ler(id) }];
  }
  return null;
}

async function ler(id) {
  const c = await linha(`SELECT ${COLUNAS}, c.entrada, c.resultado, c.criado_por ${JUNCOES} WHERE c.id = $1`, [id]);
  if (!c) return null;
  return { ...c, aviso: AVISO };
}

const MAX_PDF = 5 * 1024 * 1024;
/**
 * Recebe o PDF do extrato (base64) ou o texto já lido por OCR no navegador. PDF sem camada de texto devolve
 * { sem_texto: true }: o painel então faz o OCR e manda o texto.
 */
async function lerExtratoCnis(corpo) {
  let texto = typeof corpo.texto === 'string' ? corpo.texto : null;
  let origem = 'ocr';
  if (!texto) {
    if (typeof corpo.pdf_base64 !== 'string' || !corpo.pdf_base64) falha(400, 'Envie o PDF do extrato do CNIS.');
    const buf = Buffer.from(corpo.pdf_base64, 'base64');
    if (buf.length > MAX_PDF) falha(413, 'O arquivo passa de 5 MB.');
    if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') falha(400, 'O arquivo não é um PDF.');
    let paginas;
    try { paginas = await lerPdfEmWorker(buf, { maxPaginas: 80 }); } catch (e) { if (e instanceof ErroLeitura) falha(400, e.message); throw e; }
    texto = paginas.join('\n');
    origem = 'pdf';
    if (texto.replace(/\s/g, '').length < 200) return { sem_texto: true }; // escaneado: precisa de OCR
  }
  if (texto.length > 2_000_000) falha(413, 'Texto grande demais para um extrato do CNIS.');
  try {
    const cnis = lerCnis(texto);
    const { periodos, alertas, resumo, salarios } = periodosDoCnis(cnis);
    return {
      origem, segurado: cnis.segurado, periodos, alertas, resumo, salarios,
      vinculos: cnis.vinculos.map((v) => ({ ...v, remuneracoes: undefined, competencias: v.remuneracoes.length })), beneficios: cnis.beneficios,
      aviso: origem === 'ocr'
        ? 'Leitura por OCR de imagem: datas e números podem ter sido lidos errado. Confira cada vínculo com o extrato.'
        : 'Confira os vínculos com o extrato antes de usar o resultado.',
    };
  } catch (e) {
    if (e instanceof ErroCalculo) falha(400, e.message);
    throw e;
  }
}
