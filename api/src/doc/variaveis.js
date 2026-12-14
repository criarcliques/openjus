// Variáveis dos documentos: catálogo, resolução e qualificação. Puro e síncrono: recebe o contexto já carregado
// (src/doc/contexto.js lê o banco uma vez) e devolve texto. A variável sem valor NUNCA vira vazio nem "___": fica
// {{ assim }} no documento, o editor destaca e a lista de pendentes diz o motivo.
import { camposPendentes, preencherCampos, formatarDocumento } from '../pecas-doc.js';
import { normalizarChave, grupoDe, GRUPOS_RESERVADOS, LEGADAS, CHAVE } from './chaves.js';
import { dataBR, dataPorExtenso, mesPorExtenso, idade, telefoneBR, cepBR, enderecoEmLinha, listaComE, moeda, moedaExtenso } from './formatos.js';
import { FLEXOES, flexao, estadoCivil, nacionalidade } from './genero.js';

const so = (s) => String(s || '').replace(/[^0-9A-Za-z]/g, '');
const maiusc = (s) => (s ? String(s).trim().toUpperCase() : null);
const limpo = (s) => (s === null || s === undefined ? null : String(s).trim() || null);
const ehPj = (c) => c.tipo_pessoa === 'PJ';
const sexoDe = (c) => (ehPj(c) ? null : c.dados?.sexo || null);
const d = (c) => c.dados || {};

const QUALIDADE = { mae: 'sua mãe', pai: 'seu pai', tutor: 'seu(sua) tutor(a)', curador: 'seu(sua) curador(a)', outro: 'seu(sua) representante legal' };
const QUALIDADE_ROTULO = { mae: 'mãe', pai: 'pai', tutor: 'tutor(a)', curador: 'curador(a)', outro: 'representante legal' };
const TIPO_CONTA = { corrente: 'conta corrente', poupanca: 'conta poupança', pagamento: 'conta de pagamento' };

const enderecoDoCliente = (c) => enderecoEmLinha(d(c)) || limpo(c.endereco);
const rgCompleto = (c) => (d(c).rg ? [`RG nº ${d(c).rg}`, d(c).rg_orgao].filter(Boolean).join(' ') : null);
function representanteQualificacao(c) {
  const r = d(c).representante;
  if (!r?.nome) return null;
  return [maiusc(r.nome), so(r.cpf).length === 11 ? `inscrito(a) no CPF sob o nº ${formatarDocumento(r.cpf)}` : null].filter(Boolean).join(', ');
}

/** Qualificação do cliente, omitindo o que não estiver no cadastro (sem vírgula dobrada). `curta`: só o essencial. */
export function qualificacao(c, { curta = false } = {}) {
  const nome = maiusc(c.nome);
  const doc = c.cpf_cnpj ? formatarDocumento(c.cpf_cnpj) : null;
  const end = enderecoDoCliente(c);
  const rep = representanteQualificacao(c);
  if (ehPj(c)) {
    return [nome, 'pessoa jurídica de direito privado', doc ? `inscrita no CNPJ sob o nº ${doc}` : null, !curta && end ? `com sede em ${end}` : null,
      !curta && rep ? `neste ato representada por ${rep}` : null].filter(Boolean).join(', ');
  }
  const s = sexoDe(c);
  const rg = rgCompleto(c);
  const cpf = doc ? `${flexao('inscrito', s)} no CPF sob o nº ${doc}` : null;
  const documentos = rg && !curta ? `${flexao('portador', s)} do ${rg}${cpf ? ` e ${cpf}` : ''}` : cpf;
  const partes = [nome, nacionalidade(d(c).nacionalidade, s), estadoCivil(d(c).estado_civil, s), limpo(d(c).profissao)?.toLowerCase()];
  if (curta) return [...partes, cpf].filter(Boolean).join(', ');
  return [...partes,
    d(c).data_nascimento ? `${flexao('nascido', s)} em ${dataBR(d(c).data_nascimento)}` : null,
    documentos,
    d(c).nome_mae ? `${flexao('filho', s)} de ${maiusc(d(c).nome_mae)}` : null,
    end ? `residente e ${flexao('domiciliado', s)} em ${end}` : null,
    c.email ? `endereço eletrônico ${c.email}` : null,
    rep ? `neste ato ${flexao('representado', s)} por ${QUALIDADE[d(c).representante.qualidade] || QUALIDADE.outro}, ${rep}` : null,
  ].filter(Boolean).join(', ');
}

function qualificacaoAdvogado(a, ctx) {
  const end = limpo(a.endereco_profissional) || enderecoEmLinha(ctx.perfil);
  return [maiusc(a.nome), nacionalidade(a.nacionalidade, a.sexo), estadoCivil(a.estado_civil, a.sexo), `advogad${flexao('o_a', a.sexo)}`,
    a.oab ? `${flexao('inscrito', a.sexo)} na OAB sob o nº ${a.oab}` : null,
    so(a.cpf).length === 11 ? `${flexao('inscrito', a.sexo)} no CPF sob o nº ${formatarDocumento(a.cpf)}` : null,
    end ? `com escritório em ${end}` : null].filter(Boolean).join(', ');
}
// sem outorgados cadastrados, quem assina o documento é o outorgado
const outorgadosDe = (ctx) => (ctx.outorgados?.length ? ctx.outorgados : ctx.advogado ? [ctx.advogado] : []);

// ---------------------------------------------------------------- catálogo ----------------------------------------------------------------
// [chave, rótulo, de onde vem (requer), como calcula, exemplo]. A ordem é a que a tela mostra.
const V = [];
const def = (chave, rotulo, requer, valor, extra = {}) => V.push({ chave, grupo: grupoDe(chave), rotulo, requer, valor, ...extra });
const cli = (chave, rotulo, valor, extra) => def(chave, rotulo, 'cliente', (ctx) => valor(ctx.cliente, ctx), extra);

cli('cliente_nome', 'Nome (em maiúsculas)', (c) => maiusc(c.nome), { exemplo: 'MARIA EXEMPLO DA SILVA' });
cli('cliente_nome_simples', 'Nome como no cadastro', (c) => limpo(c.nome), { exemplo: 'Maria Exemplo da Silva' });
cli('cliente_primeiro_nome', 'Primeiro nome', (c) => limpo(c.nome)?.split(/\s+/)[0], { exemplo: 'Maria' });
cli('cliente_qualificacao', 'Qualificação completa', (c) => qualificacao(c), { exemplo: 'MARIA EXEMPLO DA SILVA, brasileira, solteira, costureira, …' });
cli('cliente_qualificacao_curta', 'Qualificação curta', (c) => qualificacao(c, { curta: true }));
cli('cliente_cpf', 'CPF', (c) => (!ehPj(c) && so(c.cpf_cnpj).length === 11 ? formatarDocumento(c.cpf_cnpj) : null), { exemplo: '000.000.000-00' });
cli('cliente_cnpj', 'CNPJ', (c) => (so(c.cpf_cnpj).length === 14 ? formatarDocumento(c.cpf_cnpj) : null), { exemplo: '00.000.000/0001-00' });
cli('cliente_cpf_cnpj', 'CPF ou CNPJ', (c) => (c.cpf_cnpj ? formatarDocumento(c.cpf_cnpj) : null));
cli('cliente_doc_rotulo', '"CPF" ou "CNPJ"', (c) => (c.cpf_cnpj ? (so(c.cpf_cnpj).length === 14 ? 'CNPJ' : 'CPF') : null));
cli('cliente_rg', 'RG', (c) => limpo(d(c).rg));
cli('cliente_rg_orgao', 'Órgão emissor do RG', (c) => limpo(d(c).rg_orgao), { exemplo: 'SSP/PE' });
cli('cliente_rg_emissao', 'Data de emissão do RG', (c) => dataBR(d(c).rg_emissao));
cli('cliente_rg_completo', 'RG com órgão', (c) => rgCompleto(c), { exemplo: 'RG nº 0000000 SSP/PE' });
cli('cliente_nit', 'NIT / PIS / PASEP', (c) => limpo(d(c).nit));
cli('cliente_nit_frase', 'Frase do NIT', (c) => (d(c).nit ? `${flexao('inscrito', sexoDe(c))} no NIT sob o nº ${d(c).nit}` : null));
cli('cliente_data_nascimento', 'Data de nascimento', (c) => dataBR(d(c).data_nascimento), { exemplo: '15/03/1960' });
cli('cliente_data_nascimento_extenso', 'Nascimento por extenso', (c) => dataPorExtenso(d(c).data_nascimento));
cli('cliente_idade', 'Idade hoje', (c, ctx) => { const i = idade(d(c).data_nascimento, ctx.hoje); return i === null ? null : String(i); });
cli('cliente_nome_mae', 'Nome da mãe', (c) => maiusc(d(c).nome_mae));
cli('cliente_nome_pai', 'Nome do pai', (c) => maiusc(d(c).nome_pai));
cli('cliente_nacionalidade', 'Nacionalidade', (c) => nacionalidade(d(c).nacionalidade, sexoDe(c)), { exemplo: 'brasileira' });
cli('cliente_estado_civil', 'Estado civil', (c) => estadoCivil(d(c).estado_civil, sexoDe(c)), { exemplo: 'solteira' });
cli('cliente_profissao', 'Profissão', (c) => limpo(d(c).profissao)?.toLowerCase());
cli('cliente_email', 'E-mail', (c) => limpo(c.email));
cli('cliente_telefone', 'Telefone', (c) => (c.telefone ? telefoneBR(c.telefone) : null), { exemplo: '(81) 90000-0000' });
cli('cliente_endereco', 'Endereço completo', (c) => enderecoDoCliente(c));
cli('cliente_cep', 'CEP', (c) => cepBR(d(c).cep));
for (const [campo, rotulo] of [['logradouro', 'Logradouro'], ['numero', 'Número'], ['complemento', 'Complemento'], ['bairro', 'Bairro'], ['cidade', 'Cidade'], ['uf', 'UF']]) {
  cli(`cliente_${campo}`, rotulo, (c) => limpo(d(c)[campo]));
}
cli('cliente_cidade_uf', 'Cidade/UF', (c) => [d(c).cidade, d(c).uf].filter(Boolean).join('/'));
// dados para repasse: moram em clientes (migração 065)
cli('cliente_banco', 'Banco', (c) => limpo(c.banco));
cli('cliente_agencia', 'Agência', (c) => limpo(c.agencia));
cli('cliente_conta_bancaria', 'Conta', (c) => limpo(c.conta_bancaria));
cli('cliente_tipo_conta', 'Tipo de conta', (c) => TIPO_CONTA[c.conta_tipo] || null);
cli('cliente_chave_pix', 'Chave PIX', (c) => limpo(c.pix_chave));
cli('cliente_titular_conta', 'Titular da conta', (c) => limpo(c.titular_nome) || limpo(c.nome));
cli('cliente_dados_bancarios', 'Dados bancários em uma frase', (c) => (c.banco && c.conta_bancaria
  ? [c.banco, c.agencia ? `agência ${c.agencia}` : null, `${TIPO_CONTA[c.conta_tipo] || 'conta'} nº ${c.conta_bancaria}`].filter(Boolean).join(', ') : null));
cli('cliente_representante_nome', 'Representante legal', (c) => maiusc(d(c).representante?.nome));
cli('cliente_representante_cpf', 'CPF do representante', (c) => (so(d(c).representante?.cpf).length === 11 ? formatarDocumento(d(c).representante.cpf) : null));
cli('cliente_representante_qualidade', 'Qualidade do representante', (c) => (d(c).representante?.nome ? QUALIDADE_ROTULO[d(c).representante.qualidade] || QUALIDADE_ROTULO.outro : null));
cli('cliente_representante_qualificacao', 'Qualificação do representante', (c) => representanteQualificacao(c));
// concordância: sempre têm valor quando há cliente (sem sexo no cadastro sai a forma "(a)")
for (const nome of Object.keys(FLEXOES).filter((n) => !['filho', 'representado'].includes(n))) {
  cli(`cliente_${nome}`, `Concordância: ${FLEXOES[nome]('M')} / ${FLEXOES[nome]('F')}`, (c) => flexao(nome, sexoDe(c)), { concordancia: true });
}

const adv = (chave, rotulo, valor) => def(chave, rotulo, 'advogado', (ctx) => valor(ctx.advogado, ctx));
adv('advogado_nome', 'Nome', (a) => limpo(a.nome)); // como no cadastro, igual ao campo antigo advogado.nome
adv('advogado_oab', 'OAB', (a) => limpo(a.oab));
adv('advogado_oab_uf', 'UF da OAB', (a) => /\/\s*([A-Za-z]{2})\s*$/.exec(a.oab || '')?.[1].toUpperCase() || null);
adv('advogado_cpf', 'CPF', (a) => (so(a.cpf).length === 11 ? formatarDocumento(a.cpf) : null));
adv('advogado_email', 'E-mail', (a) => limpo(a.email));
adv('advogado_telefone', 'Telefone', (a) => (a.telefone ? telefoneBR(a.telefone) : null));
adv('advogado_nacionalidade', 'Nacionalidade', (a) => nacionalidade(a.nacionalidade, a.sexo));
adv('advogado_estado_civil', 'Estado civil', (a) => estadoCivil(a.estado_civil, a.sexo));
adv('advogado_endereco', 'Endereço profissional', (a, ctx) => limpo(a.endereco_profissional) || enderecoEmLinha(ctx.perfil));
adv('advogado_qualificacao', 'Qualificação', (a, ctx) => qualificacaoAdvogado(a, ctx));
adv('advogado_assinatura', 'Assinatura (nome e OAB)', (a) => [maiusc(a.nome), a.oab ? `OAB nº ${a.oab}` : null].filter(Boolean).join(' – '));
def('outorgados_nomes', 'Nomes dos outorgados', 'advogado', (ctx) => listaComE(outorgadosDe(ctx).map((a) => maiusc(a.nome))));
def('outorgados_qualificacao', 'Qualificação dos outorgados', 'advogado', (ctx) => listaComE(outorgadosDe(ctx).map((a) => qualificacaoAdvogado(a, ctx)), '; '));

const esc = (chave, rotulo, valor) => def(chave, rotulo, null, valor);
esc('escritorio_nome', 'Nome do escritório', (ctx) => limpo(ctx.perfil?.nome_exibicao) || limpo(ctx.conta?.nome));
esc('escritorio_documento', 'CNPJ do escritório', (ctx) => (ctx.perfil?.documento ? formatarDocumento(ctx.perfil.documento) : null));
esc('escritorio_oab', 'OAB da sociedade', (ctx) => limpo(ctx.perfil?.oab_sociedade));
esc('escritorio_endereco', 'Endereço do escritório', (ctx) => enderecoEmLinha(ctx.perfil));
esc('escritorio_cidade', 'Cidade do escritório', (ctx) => limpo(ctx.perfil?.cidade) || limpo(ctx.cidadeLegada));
esc('escritorio_uf', 'UF do escritório', (ctx) => limpo(ctx.perfil?.uf));
esc('escritorio_email', 'E-mail do escritório', (ctx) => limpo(ctx.perfil?.email));
esc('escritorio_telefone', 'Telefone do escritório', (ctx) => (ctx.perfil?.telefone ? telefoneBR(ctx.perfil.telefone) : null));
esc('escritorio_site', 'Site do escritório', (ctx) => limpo(ctx.perfil?.site));

const proc = (chave, rotulo, valor) => def(chave, rotulo, 'processo', (ctx) => valor(ctx.processo));
proc('processo_numero', 'Número do processo', (p) => limpo(p.numero_cnj));
proc('processo_orgao', 'Vara ou juízo', (p) => maiusc(p.orgao_julgador));
proc('processo_classe', 'Classe', (p) => limpo(p.classe));
proc('processo_tribunal', 'Tribunal', (p) => maiusc(p.tribunal));
proc('processo_valor_causa', 'Valor da causa', (p) => (p.valor_causa_centavos > 0 ? moeda(p.valor_causa_centavos) : null));
proc('processo_valor_causa_extenso', 'Valor da causa por extenso', (p) => (p.valor_causa_centavos > 0 ? moedaExtenso(p.valor_causa_centavos) : null));

const dia = (chave, rotulo, valor) => def(chave, rotulo, null, valor);
dia('data_hoje', 'Data de hoje', (ctx) => dataBR(ctx.hoje));
dia('data_hoje_extenso', 'Data de hoje por extenso', (ctx) => dataPorExtenso(ctx.hoje));
dia('data_local_extenso', 'Cidade e data', (ctx) => { const c = limpo(ctx.perfil?.cidade) || limpo(ctx.cidadeLegada); return c ? `${c}, ${dataPorExtenso(ctx.hoje)}` : null; });
dia('data_ano', 'Ano', (ctx) => ctx.hoje.slice(0, 4));
dia('data_mes_extenso', 'Mês por extenso', (ctx) => mesPorExtenso(ctx.hoje));
dia('data_dia', 'Dia', (ctx) => String(Number(ctx.hoje.slice(8, 10))));

const POR_CHAVE = new Map(V.map((v) => [v.chave, v]));
const ROTULO_GRUPO = { cliente: 'Cliente', advogado: 'Advogado', outorgados: 'Advogado', escritorio: 'Escritório', processo: 'Processo', data: 'Data' };
/** catálogo para a tela e para a IA: nunca traz valor, só o que existe */
export const CATALOGO = V.map(({ valor, ...resto }) => ({ ...resto, grupo_rotulo: ROTULO_GRUPO[resto.grupo] }));
/** forma antiga (com ponto) de cada chave do catálogo, para os modelos já gravados */
export const aliasesDe = (chave) => [chave.replace('_', '.'), ...LEGADAS.filter((l) => normalizarChave(l) === chave)].filter((a) => a !== chave);

const FALTA = { cliente: 'sem_cliente', processo: 'sem_processo', advogado: 'sem_advogado' };
const vazio = (v) => v === null || v === undefined || String(v).trim() === '';

/** Valor de uma variável. → { valor, origem } ou { valor: null, motivo }.
 *  Motivos: sem_cliente, sem_processo, sem_advogado, campo_vazio, desconhecida, erro. */
export function resolver(chaveEscrita, ctx) {
  const chave = normalizarChave(chaveEscrita);
  // o que a pessoa digitou neste documento vence o cadastro
  const manual = ctx.manuais?.[chave];
  if (!vazio(manual)) return { valor: String(manual), origem: 'manual' };
  const definicao = POR_CHAVE.get(chave);
  if (!definicao) {
    const custom = (ctx.custom || []).find((c) => c.chave === chave);
    if (custom) return vazio(custom.valor) ? { valor: null, motivo: 'campo_vazio' } : { valor: String(custom.valor), origem: 'escritorio' };
    // campo livre declarado pelo modelo: é conhecido, só não foi preenchido
    return { valor: null, motivo: (ctx.camposLivres || []).includes(chave) ? 'campo_vazio' : 'desconhecida' };
  }
  if (definicao.requer && !ctx[definicao.requer]) return { valor: null, motivo: FALTA[definicao.requer] };
  let valor;
  try { valor = definicao.valor(ctx); } catch { return { valor: null, motivo: 'erro' }; } // dado estranho no cadastro não derruba o documento
  return vazio(valor) ? { valor: null, motivo: 'campo_vazio' } : { valor: String(valor), origem: definicao.requer || definicao.grupo };
}

export const rotuloDe = (chaveEscrita) => POR_CHAVE.get(normalizarChave(chaveEscrita))?.rotulo || normalizarChave(chaveEscrita);

/** Troca no documento as variáveis que têm valor; as outras ficam {{ assim }}. Aplicar duas vezes dá o mesmo resultado.
 *  `atualizar`: também refaz os trechos já preenchidos (marcados com f) com o valor atual do cadastro. */
export function resolverDoc(doc, ctx, { atualizar = false } = {}) {
  let base = doc;
  if (atualizar) {
    const refazer = (c) => c.map((t) => { if (!t.f) return t; const r = resolver(t.f, ctx); return r.valor ? { ...t, x: r.valor } : t; });
    base = { ...doc, blocos: doc.blocos.map((b) => (b.c ? { ...b, c: refazer(b.c) } : b.itens ? { ...b, itens: b.itens.map(refazer) } : b)) };
  }
  const valores = {};
  for (const escrita of camposPendentes(base)) { const r = resolver(escrita, ctx); if (r.valor) valores[escrita] = r.valor; }
  const novo = preencherCampos(base, valores);
  return {
    doc: novo,
    resolvidas: Object.keys(valores),
    pendentes: camposPendentes(novo).map((escrita) => ({ chave: normalizarChave(escrita), rotulo: rotuloDe(escrita), motivo: resolver(escrita, ctx).motivo })),
  };
}

/** Todos os valores disponíveis, na chave nova e na antiga (com ponto): é o que preencherCampos espera. */
export function valoresPorChave(ctx) {
  const saida = {};
  const chaves = [...POR_CHAVE.keys(), ...(ctx.custom || []).map((c) => c.chave), ...Object.keys(ctx.manuais || {})];
  for (const chave of new Set(chaves)) {
    const { valor } = resolver(chave, ctx);
    if (!valor) continue;
    saida[chave] = valor;
    for (const alias of aliasesDe(chave)) saida[alias] = valor;
  }
  return saida;
}

/** chave que um modelo pode declarar como campo livre: formato certo e grupo que o sistema não usa */
export const chaveLivreValida = (chave) => CHAVE.test(chave) && chave.includes('_') && !GRUPOS_RESERVADOS.includes(grupoDe(chave));
