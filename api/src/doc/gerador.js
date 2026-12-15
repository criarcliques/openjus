// Gerador de documentos (kit do cliente). A partir do cadastro, monta de uma vez a procuração, o contrato de
// honorários e as declarações, cria a peça de cada um (editável depois), gera os PDFs, guarda nos documentos do
// cliente e, se pedido, abre um envelope de assinatura por documento. Os textos estão em gerador-textos.js.
import { linha, linhas, query, transacao } from '../db.js';
import { falha } from '../http.js';
import { ehAdvogado } from '../auth.js';
import { cpfValido } from '../sigilo.js';
import { guardarArquivo } from '../arquivos.js';
import { validarDoc } from '../pecas-doc.js';
import { lerConfigPecas } from '../pecas.js';
import { carregarContexto } from './contexto.js';
import { resolver, resolverDoc } from './variaveis.js';
import { dataBR, dataPorExtenso, listaComE, moeda, moedaExtenso, numeroPorExtenso, percentualExtenso } from './formatos.js';
import { gerarPdf } from './pdf.js';
import { TEXTOS, PODERES_ESPECIAIS, PODERES_PREVIDENCIARIOS, paraBlocos } from './gerador-textos.js';

// ---------------------------------------------------------------- catálogo ----------------------------------------------------------------
// exige: o que precisa estar no cadastro para o documento sair completo. padrao: já vem marcado no kit.
export const ITENS = [
  { tipo: 'procuracao', titulo: 'Procuração', tipoPeca: 'procuracao', padrao: true, exige: ['documento', 'endereco', 'advogado'],
    descricao: 'Poderes para o foro em geral e os poderes especiais do art. 105 do CPC.' },
  { tipo: 'contrato_honorarios', titulo: 'Contrato de honorários', tipoPeca: 'contrato', padrao: true, exige: ['documento', 'endereco', 'advogado'],
    descricao: 'Objeto, honorários, destaque no processo, despesas e foro.' },
  { tipo: 'declaracao_hipossuficiencia', titulo: 'Declaração de hipossuficiência', tipoPeca: 'outro', padrao: true, soPessoaFisica: true, exige: ['cpf', 'endereco'],
    descricao: 'Para o pedido de gratuidade da justiça.' },
  { tipo: 'declaracao_outro_regime', titulo: 'Declaração de benefício em outro regime', tipoPeca: 'outro', padrao: false, soPessoaFisica: true, soPrevidenciario: true, exige: ['cpf'],
    descricao: 'Exigida pelo INSS nos requerimentos (art. 24 da EC 103/2019).' },
  { tipo: 'termo_renuncia', titulo: 'Termo de renúncia ao excedente (JEF)', tipoPeca: 'outro', padrao: false, soPessoaFisica: true, soPrevidenciario: true, exige: ['cpf', 'advogado'],
    descricao: 'Só quando a causa passa de 60 salários mínimos e a opção é o Juizado. A renúncia é irretratável no processo.' },
];
const POR_TIPO = new Map(ITENS.map((i) => [i.tipo, i]));

// o que pode faltar no cadastro, com o texto que a tela mostra
const FALTAS = {
  documento: 'CPF ou CNPJ do cliente',
  cpf: 'CPF do cliente',
  endereco: 'Endereço do cliente',
  advogado: 'Um advogado com OAB cadastrada (Configurações › Documentos, ou a OAB no seu perfil)',
};

// ---------------------------------------------------------------- opções ----------------------------------------------------------------
const AREAS = ['previdenciario', 'geral'];
const MODALIDADES = ['exito', 'fixo', 'entrada_exito'];
export const OPCOES_PADRAO = {
  area: 'previdenciario',
  objeto: '', // texto livre do objeto, quando a área é "geral"
  substabelecer: 'com_ou_sem_reserva',
  honorarios: { modalidade: 'exito', percentual: 30, parcelas_beneficio: 0, valor_centavos: 0, parcelas: 1, entrada_centavos: 0 },
  despesas: 'cliente',
  outro_regime: { recebe: false, beneficio: 'aposentadoria', ente: 'estadual', servidor: 'civil', inicio: null, orgao: '' },
};
const inteiroEntre = (v, min, max, padrao) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= min && n <= max ? n : padrao; };
const umDe = (v, lista, padrao) => (lista.includes(v) ? v : padrao);
const textoCurto = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]+/g, ' ').replace(/[{}]/g, '').trim().slice(0, max); // sem chaves: não vira variável

/** Opções do kit: o que veio no pedido por cima do padrão do escritório, tudo conferido. Chave desconhecida é descartada. */
export function lerOpcoes(entrada = {}, base = OPCOES_PADRAO) {
  const e = entrada && typeof entrada === 'object' ? entrada : {};
  const h = { ...base.honorarios, ...(e.honorarios && typeof e.honorarios === 'object' ? e.honorarios : {}) };
  const r = { ...base.outro_regime, ...(e.outro_regime && typeof e.outro_regime === 'object' ? e.outro_regime : {}) };
  const percentual = Math.round(Number(h.percentual) * 100) / 100;
  return {
    area: umDe(e.area ?? base.area, AREAS, 'previdenciario'),
    objeto: textoCurto(e.objeto ?? base.objeto, 400),
    substabelecer: umDe(e.substabelecer ?? base.substabelecer, ['com_ou_sem_reserva', 'com_reserva', 'vedado'], 'com_ou_sem_reserva'),
    honorarios: {
      modalidade: umDe(h.modalidade, MODALIDADES, 'exito'),
      percentual: percentual >= 1 && percentual <= 50 ? percentual : 30, // acima de 50% a cláusula quota litis não é admitida
      parcelas_beneficio: inteiroEntre(h.parcelas_beneficio, 0, 12, 0),
      valor_centavos: inteiroEntre(h.valor_centavos, 0, 99_999_999_999, 0),
      parcelas: inteiroEntre(h.parcelas, 1, 60, 1),
      entrada_centavos: inteiroEntre(h.entrada_centavos, 0, 99_999_999_999, 0),
    },
    despesas: umDe(e.despesas ?? base.despesas, ['cliente', 'escritorio'], 'cliente'),
    outro_regime: {
      recebe: r.recebe === true,
      beneficio: umDe(r.beneficio, ['aposentadoria', 'pensao'], 'aposentadoria'),
      ente: umDe(r.ente, ['estadual', 'municipal', 'federal'], 'estadual'),
      servidor: umDe(r.servidor, ['civil', 'militar'], 'civil'),
      inicio: /^\d{4}-\d{2}-\d{2}$/.test(String(r.inicio || '')) ? String(r.inicio) : null,
      orgao: textoCurto(r.orgao, 160),
    },
  };
}

export async function lerPadraoDoEscritorio() {
  return lerOpcoes((await linha('SELECT dados FROM doc_gerador_config'))?.dados || {});
}
/** Guarda como o escritório costuma contratar (não guarda nada do cliente: a parte do outro regime fica fora). */
export async function salvarPadraoDoEscritorio(u, opcoes) {
  const { outro_regime: _fora, objeto: _objeto, ...padrao } = opcoes;
  await query(`INSERT INTO doc_gerador_config (dados, atualizado_por) VALUES ($1, $2)
    ON CONFLICT (conta_id) DO UPDATE SET dados = EXCLUDED.dados, atualizado_por = EXCLUDED.atualizado_por, atualizado_em = now()`, [JSON.stringify(padrao), u.id]);
}

// ---------------------------------------------------------------- frases montadas ----------------------------------------------------------------
// "2 (duas) parcelas": o extenso concorda com o substantivo feminino
const parcelasPorExtenso = (n) => `${n} (${numeroPorExtenso(n).replace(/\bum$/, 'uma').replace(/\bdois$/, 'duas')})`;

/** A cláusula de honorários por extenso. Exportada para teste. */
export function honorariosPorExtenso(h, area) {
  const base = area === 'previdenciario'
    ? 'sobre o proveito econômico obtido, assim entendido o total das parcelas vencidas recebidas na via administrativa ou judicial'
    : 'sobre o proveito econômico obtido pela parte CONTRATANTE';
  const beneficios = area === 'previdenciario' && h.parcelas_beneficio > 0
    ? `, acrescidos do valor de ${parcelasPorExtenso(h.parcelas_beneficio)} ${h.parcelas_beneficio === 1 ? 'parcela mensal' : 'parcelas mensais'} do benefício que vier a ser implantado`
    : '';
  const exito = `${percentualExtenso(h.percentual)} ${base}${beneficios}, devidos somente em caso de êxito, total ou parcial`;
  const parcelado = (centavos, parcelas) => {
    if (parcelas <= 1) return `${moedaExtenso(centavos)}, em parcela única`;
    const cada = Math.floor(centavos / parcelas);
    const ultima = centavos - cada * (parcelas - 1);
    return `${moedaExtenso(centavos)}, em ${parcelasPorExtenso(parcelas)} parcelas mensais e sucessivas de ${moeda(cada)}${ultima !== cada ? `, sendo a última de ${moeda(ultima)}` : ''}`;
  };
  if (h.modalidade === 'fixo') return `${parcelado(h.valor_centavos, h.parcelas)}, devidos independentemente do resultado`;
  if (h.modalidade === 'entrada_exito') return `${moedaExtenso(h.entrada_centavos)} na assinatura deste contrato, devidos independentemente do resultado, e ${exito}`;
  return exito;
}

const porSexo = (sexo, masc, fem, neutro) => (sexo === 'M' ? masc : sexo === 'F' ? fem : neutro);
const ROTULO_BENEFICIO = { aposentadoria: 'aposentadoria', pensao: 'pensão' };
const ROTULO_ENTE = { estadual: 'estadual', municipal: 'municipal', federal: 'federal' };

/** As variáveis kit_* de um documento, a partir do contexto do cadastro e das opções. */
function variaveisDoKit(ctx, opcoes) {
  const c = ctx.cliente;
  const pj = c.tipo_pessoa === 'PJ' || String(c.cpf_cnpj || '').replace(/\D/g, '').length === 14;
  const sexo = pj ? 'F' : c.dados?.sexo || null; // pessoa jurídica: "a outorgante"
  const advogados = ctx.outorgados?.length ? ctx.outorgados : [ctx.advogado];
  const varios = advogados.length > 1;
  const sexosAdv = new Set(advogados.map((a) => a.sexo || null));
  const sexoAdv = !varios ? advogados[0].sexo || null : sexosAdv.size === 1 && sexosAdv.has('F') ? 'F' : sexosAdv.has(null) ? null : 'M';
  const previdenciario = opcoes.area === 'previdenciario';
  const processo = ctx.processo?.numero_cnj || null;
  const valor = (chave) => resolver(chave, ctx).valor;

  const escritorio = [valor('escritorio_nome') ? `${varios ? 'integrantes' : 'integrante'} do escritório ${valor('escritorio_nome')}` : null,
    valor('escritorio_email') ? `endereço eletrônico ${valor('escritorio_email')}` : null].filter(Boolean);
  const poderes = [...PODERES_ESPECIAIS, ...(previdenciario ? PODERES_PREVIDENCIARIOS : [])];
  const finalidade = opcoes.objeto
    || (previdenciario
      ? `representar ${porSexo(sexo, 'o', 'a', 'o(a)')} outorgante no requerimento, na revisão e na manutenção de benefícios previdenciários e assistenciais perante o Instituto Nacional do Seguro Social (INSS) e o Conselho de Recursos da Previdência Social, e nas ações judiciais correspondentes`
      : `representar ${porSexo(sexo, 'o', 'a', 'o(a)')} outorgante em juízo e fora dele, na defesa de seus direitos e interesses`);
  const objetoContrato = opcoes.objeto
    || (previdenciario
      ? 'o requerimento, a revisão ou o restabelecimento de benefício previdenciário ou assistencial, nas vias administrativa e judicial'
      : 'a defesa de seus direitos e interesses, em juízo e fora dele');
  const cidade = ctx.perfil?.cidade ? `${ctx.perfil.cidade}${ctx.perfil.uf ? `/${ctx.perfil.uf}` : ''}` : null;
  const r = opcoes.outro_regime;

  return {
    kit_o_a: porSexo(sexo, 'o', 'a', 'o(a)'),
    kit_outorgados_rotulo: varios ? porSexo(sexoAdv, 'OUTORGADOS', 'OUTORGADAS', 'OUTORGADOS(AS)') : porSexo(sexoAdv, 'OUTORGADO', 'OUTORGADA', 'OUTORGADO(A)'),
    kit_contratados_rotulo: varios ? porSexo(sexoAdv, 'CONTRATADOS', 'CONTRATADAS', 'CONTRATADOS(AS)') : porSexo(sexoAdv, 'CONTRATADO', 'CONTRATADA', 'CONTRATADO(A)'),
    kit_outorgados_como: varios
      ? porSexo(sexoAdv, 'os outorgados seus bastantes procuradores', 'as outorgadas suas bastantes procuradoras', 'os(as) outorgados(as) seus(suas) bastantes procuradores(as)')
      : porSexo(sexoAdv, 'o outorgado seu bastante procurador', 'a outorgada sua bastante procuradora', 'o(a) outorgado(a) seu(sua) bastante procurador(a)'),
    kit_escritorio_frase: escritorio.length ? `, ${escritorio.join(', ')}` : '',
    kit_poderes_especiais: `, e mais os poderes especiais para ${listaComE(poderes, '; ')}`,
    kit_finalidade: `${finalidade}${processo ? `, especialmente no processo nº ${processo}` : ''}`,
    kit_substabelecimento: { com_ou_sem_reserva: 'É permitido o substabelecimento, com ou sem reserva de poderes', com_reserva: 'É permitido o substabelecimento somente com reserva de poderes', vedado: 'É vedado o substabelecimento' }[opcoes.substabelecer],
    kit_local_data: valor('data_local_extenso') || dataPorExtenso(ctx.hoje),
    kit_contrato_objeto: `${objetoContrato}${processo ? `, no processo nº ${processo}` : ''}`,
    kit_honorarios_forma: honorariosPorExtenso(opcoes.honorarios, opcoes.area),
    kit_contrato_despesas: opcoes.despesas === 'escritorio' ? 'serão adiantadas pela parte CONTRATADA e reembolsadas ao final, por desconto do valor que a parte CONTRATANTE tiver a receber' : 'ficam a cargo da parte CONTRATANTE',
    kit_contrato_foro: cidade ? `da comarca de ${cidade}` : 'do domicílio da parte CONTRATANTE',
    kit_renuncia_processo: processo ? `em epígrafe (processo nº ${processo})` : 'a ser ajuizada',
    kit_renuncia_valor: ctx.processo?.valor_causa_centavos > 0 ? `, estando o valor da causa estimado em ${moedaExtenso(ctx.processo.valor_causa_centavos)}` : '',
    kit_do_da_advogado: porSexo(sexoAdv, 'do advogado', 'da advogada', 'do(a) advogado(a)'),
    // quem assina com o cliente é o primeiro advogado do documento (o mesmo que figura como outorgado)
    kit_advogado_assinatura: [String(advogados[0].nome || '').toUpperCase(), advogados[0].oab ? `OAB nº ${advogados[0].oab}` : null].filter(Boolean).join(' – '),
    kit_nit_frase: valor('cliente_nit_frase') ? `, ${valor('cliente_nit_frase')}` : '',
    kit_beneficio_recebido: ROTULO_BENEFICIO[r.beneficio],
    kit_beneficio_ente: ROTULO_ENTE[r.ente],
    kit_beneficio_servidor: r.servidor,
    kit_beneficio_inicio: r.inicio ? dataBR(r.inicio) : null, // sem data, fica pendente (a tela pede)
    kit_beneficio_orgao: r.orgao || null,
  };
}

// ---------------------------------------------------------------- contexto e pendências ----------------------------------------------------------------
/** Quem figura como advogado quando o escritório não cadastrou outorgados: quem está logado (se advogado com OAB) ou o
 *  primeiro advogado do escritório com OAB. Secretaria e estagiário nunca entram como outorgados. */
async function advogadoDoKit(u) {
  if (await linha('SELECT 1 FROM doc_outorgados WHERE ativo AND padrao LIMIT 1')) return { id: u.id, tem: true };
  const eu = ehAdvogado(u) ? await linha(`SELECT id FROM usuarios WHERE id = $1 AND ativo AND coalesce(oab, '') <> ''`, [u.id]) : null;
  const outro = eu || await linha(`SELECT id FROM usuarios WHERE ativo AND papel IN ('dono', 'advogado') AND coalesce(oab, '') <> '' ORDER BY (papel = 'dono') DESC, id LIMIT 1`);
  return { id: outro?.id || u.id, tem: !!outro };
}

async function contextoDoKit(u, { clienteId, processoId }) {
  if (!(await linha('SELECT 1 FROM clientes WHERE id = $1', [clienteId]))) falha(404, 'Cliente não encontrado.');
  if (processoId && !(await linha('SELECT 1 FROM processos WHERE id = $1', [processoId]))) falha(404, 'Processo não encontrado ou fora do seu acesso.');
  const advogado = await advogadoDoKit(u);
  const ctx = await carregarContexto(u, { clienteId, processoId, advogadoId: advogado.id });
  return { ctx, temAdvogado: advogado.tem };
}

/** O que falta no cadastro para cada exigência. → { documento: true, ... } só com o que falta */
function faltas(ctx, temAdvogado) {
  const tem = (chave) => !!resolver(chave, ctx).valor;
  const f = {};
  if (!tem('cliente_cpf_cnpj')) f.documento = true;
  if (!tem('cliente_cpf')) f.cpf = true;
  if (!tem('cliente_endereco')) f.endereco = true;
  if (!temAdvogado) f.advogado = true;
  return f;
}

const ehPessoaJuridica = (c) => c.tipo_pessoa === 'PJ' || String(c.cpf_cnpj || '').replace(/\D/g, '').length === 14;

/** O catálogo como a tela mostra para um cliente: o que se aplica, o que vem marcado e o que falta em cada item. */
export async function itensParaCliente(u, { clienteId, processoId = null }) {
  const { ctx, temAdvogado } = await contextoDoKit(u, { clienteId, processoId });
  const padrao = await lerPadraoDoEscritorio();
  const f = faltas(ctx, temAdvogado);
  const pj = ehPessoaJuridica(ctx.cliente);
  const c = ctx.cliente;
  const avisos = [];
  if (!pj && !c.dados?.sexo) avisos.push('Sem o sexo no cadastro, os textos saem com as formas "o(a)".');
  if (!ctx.perfil?.cidade && !ctx.cidadeLegada) avisos.push('Sem a cidade do escritório (Configurações › Documentos), os documentos saem só com a data e o foro fica no domicílio do cliente.');
  return {
    cliente: { id: c.id, nome: c.nome, pessoa_juridica: pj, cpf_cnpj: c.cpf_cnpj || '', endereco: resolver('cliente_endereco', ctx).valor || '', sexo: c.dados?.sexo || null, email: c.email || '', telefone: c.telefone || '' },
    advogados: (ctx.outorgados?.length ? ctx.outorgados : temAdvogado ? [ctx.advogado] : []).map((a) => a.nome),
    itens: ITENS.filter((i) => !(pj && i.soPessoaFisica)).map((i) => ({
      tipo: i.tipo, titulo: i.titulo, descricao: i.descricao, padrao: i.padrao, so_previdenciario: !!i.soPrevidenciario,
      faltando: i.exige.filter((x) => f[x]).map((x) => ({ campo: x, rotulo: FALTAS[x] })),
    })),
    padrao, avisos,
  };
}

/** O documento de um item, já com as variáveis resolvidas. → { doc, pendentes } */
function montar(item, ctx, opcoes) {
  const chave = item.tipo === 'declaracao_outro_regime' ? (opcoes.outro_regime.recebe ? 'declaracao_outro_regime_sim' : 'declaracao_outro_regime_nao') : item.tipo;
  const manuais = Object.fromEntries(Object.entries(variaveisDoKit(ctx, opcoes)).filter(([, v]) => v !== null));
  // variável do kit que ficou vazia de propósito (frase opcional) some do texto em vez de ficar pendente
  const marcacao = TEXTOS[chave].replace(/\{\{ (kit_[a-z_]+) \}\}/g, (tudo, nome) => (manuais[nome] === '' ? '' : tudo));
  const { doc, pendentes } = resolverDoc(validarDoc(paraBlocos(marcacao)), { ...ctx, manuais });
  return { doc, pendentes };
}

export async function previa(u, { clienteId, processoId = null, tipo, opcoes }) {
  const item = POR_TIPO.get(tipo);
  if (!item) falha(400, 'Documento desconhecido.');
  const { ctx } = await contextoDoKit(u, { clienteId, processoId });
  return montar(item, ctx, lerOpcoes(opcoes, await lerPadraoDoEscritorio()));
}

// ---------------------------------------------------------------- gerar ----------------------------------------------------------------
const nomeDoArquivo = (titulo, cliente) => `${titulo} - ${String(cliente).replace(/[/\\?%*:|"<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)}.pdf`;

/**
 * Gera o kit. Tudo ou nada: os documentos são montados e os PDFs gerados ANTES de qualquer gravação; se um falhar,
 * nada é criado. → { kit_id, itens: [{ tipo, titulo, peca_id, documento_id, nome_arquivo }], avisos }
 */
export async function gerarKit(u, { clienteId, processoId = null, tipos, opcoes: entrada, lembrar = false }) {
  if (!Array.isArray(tipos) || !tipos.length) falha(400, 'Escolha ao menos um documento.');
  const escolhidos = [...new Set(tipos)].map((t) => POR_TIPO.get(t) || falha(400, 'Documento desconhecido.'));
  const { ctx, temAdvogado } = await contextoDoKit(u, { clienteId, processoId });
  const opcoes = lerOpcoes(entrada, await lerPadraoDoEscritorio());
  const pj = ehPessoaJuridica(ctx.cliente);
  const f = faltas(ctx, temAdvogado);

  const problemas = [];
  for (const item of escolhidos) {
    if (pj && item.soPessoaFisica) problemas.push({ tipo: item.tipo, titulo: item.titulo, faltando: ['Este documento é só para pessoa física'] });
    else if (item.exige.some((x) => f[x])) problemas.push({ tipo: item.tipo, titulo: item.titulo, faltando: item.exige.filter((x) => f[x]).map((x) => FALTAS[x]) });
  }
  if (escolhidos.some((i) => i.tipo === 'contrato_honorarios')) {
    const h = opcoes.honorarios;
    if (h.modalidade === 'fixo' && h.valor_centavos <= 0) problemas.push({ tipo: 'contrato_honorarios', titulo: 'Contrato de honorários', faltando: ['Valor dos honorários'] });
    if (h.modalidade === 'entrada_exito' && h.entrada_centavos <= 0) problemas.push({ tipo: 'contrato_honorarios', titulo: 'Contrato de honorários', faltando: ['Valor da entrada'] });
  }
  if (problemas.length) falha(409, 'Falta informação para gerar os documentos.', { faltando: problemas });

  const config = await lerConfigPecas();
  const autor = resolver('escritorio_nome', ctx).valor || 'OpenJus';
  const prontos = [];
  for (const item of escolhidos) {
    const { doc, pendentes } = montar(item, ctx, opcoes);
    if (pendentes.length) falha(409, 'Falta informação para gerar os documentos.', { faltando: [{ tipo: item.tipo, titulo: item.titulo, faltando: pendentes.map((p) => (p.chave.startsWith('kit_beneficio') ? 'Dados do benefício recebido no outro regime' : p.rotulo)) }] });
    const titulo = `${item.titulo} - ${ctx.cliente.nome}`.slice(0, 200);
    const pdf = await gerarPdf(doc, { config, titulo, autor });
    prontos.push({ item, doc, titulo, bytes: Buffer.from(pdf.bytes) });
  }

  const kit = await transacao(async () => {
    const itens = [];
    for (const p of prontos) {
      const peca = await linha(`INSERT INTO pecas (titulo, tipo, processo_id, cliente_id, conteudo, criado_por, atualizado_por) VALUES ($1, $2, $3, $4, $5, $6, $6) RETURNING id`,
        [p.titulo, p.item.tipoPeca, processoId, clienteId, JSON.stringify(p.doc), u.id]);
      const arquivo = await guardarArquivo({ buf: p.bytes, titulo: p.titulo, nomeArquivo: nomeDoArquivo(p.item.titulo, ctx.cliente.nome), mime: 'application/pdf', clienteId, processoId, criadoPor: u.id,
        observacoes: 'Gerado pelo kit de documentos.' });
      itens.push({ tipo: p.item.tipo, titulo: p.item.titulo, peca_id: peca.id, documento_id: arquivo.id, nome_arquivo: arquivo.nome_arquivo });
    }
    const registro = await linha(`INSERT INTO doc_kits (cliente_id, processo_id, modo, itens, criado_por) VALUES ($1, $2, 'pdf', $3, $4) RETURNING id`,
      [clienteId, processoId, JSON.stringify(itens.map(({ tipo, peca_id, documento_id }) => ({ tipo, peca_id, documento_id }))), u.id]);
    if (lembrar) await salvarPadraoDoEscritorio(u, opcoes);
    return { kit_id: registro.id, itens };
  });

  const avisos = [];
  if (opcoes.honorarios.percentual > 30 && escolhidos.some((i) => i.tipo === 'contrato_honorarios') && opcoes.honorarios.modalidade !== 'fixo') avisos.push('Honorários de êxito acima de 30%: confira a tabela da sua seccional da OAB e a moderação exigida pelo Código de Ética.');
  if (escolhidos.some((i) => i.tipo === 'declaracao_outro_regime')) avisos.push('O INSS pode exigir a declaração no formulário próprio (Anexo I da Portaria 450/2020). Se pedir, use o oficial.');
  return { ...kit, cliente: { nome: ctx.cliente.nome, email: ctx.cliente.email || null, telefone: ctx.cliente.telefone || null, cpf: cpfValido(String(ctx.cliente.cpf_cnpj || '').replace(/\D/g, '')) ? ctx.cliente.cpf_cnpj : null }, avisos };
}

export const itemDoKit = (tipo) => POR_TIPO.get(tipo) || null;
export const documentosDoCliente = (clienteId) => linhas('SELECT id, modo, itens, criado_em FROM doc_kits WHERE cliente_id = $1 ORDER BY id DESC LIMIT 20', [clienteId]);
