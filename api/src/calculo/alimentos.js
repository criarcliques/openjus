// Motor de cálculo do OpenJus: execução de alimentos. Monta as parcelas mensais em atraso (valor fixo ou percentual
// do salário mínimo de cada mês), atualiza com o motor de atualização e separa os dois ritos do art. 528 do CPC:
//   prisão (§ 7º): as 3 últimas parcelas vencidas antes do ajuizamento e as que vencerem no curso do processo;
//   penhora (§ 8º): as anteriores.
// Pagamentos parciais quitam primeiro os juros e as parcelas mais antigas (CC, arts. 354 e 355).
import { ErroCalculo, diasNoMes, proximoMes, dataValida } from './numeros.js';
import { atualizar } from './atualizacao.js';
import { salarioMinimoEm, SALARIO_MINIMO_DESDE, SALARIO_MINIMO_ULTIMO_ANO } from './tabelas.js';
import { VERSAO_QUADRO, brData, brMes, proporcao, c, exigirData, exigirCentavos, exigirInteiro, exigirOpcao, exigirPercentual, somarMeses } from './quadro.js';

const RE_MES = /^\d{4}-(0[1-9]|1[0-2])$/;

function normalizar(e) {
  if (!e || typeof e !== 'object') throw new ErroCalculo('Entrada do cálculo inválida.');
  const base = exigirOpcao(e.base, ['fixo', 'salario_minimo'], 'Base da pensão', 'fixo');
  if (!RE_MES.test(String(e.mes_inicial || '')) || !RE_MES.test(String(e.mes_final || ''))) throw new ErroCalculo('Informe o primeiro e o último mês em atraso.');
  if (e.mes_inicial > e.mes_final) throw new ErroCalculo('O primeiro mês em atraso precisa vir antes do último.');
  const criterio = exigirOpcao(e.criterio, ['legal', 'indice_juros'], 'Critério de atualização', 'legal');
  const pagamentos = (Array.isArray(e.pagamentos) ? e.pagamentos : []).filter((p) => p && (p.data || p.valor_centavos))
    .map((p, i) => ({ data: exigirData(p.data, `a data do pagamento ${i + 1}`), valor_centavos: exigirCentavos(p.valor_centavos, `o valor do pagamento ${i + 1}`) }));
  return {
    base,
    valor_centavos: base === 'fixo' ? exigirCentavos(e.valor_centavos, 'o valor mensal da pensão') : null,
    percentual_sm: base === 'salario_minimo' ? exigirPercentual(e.percentual_sm, 'o percentual do salário mínimo', { max: 1000 }) : null,
    dia_vencimento: exigirInteiro(e.dia_vencimento ?? 10, 'Dia do vencimento', 1, 31),
    mes_inicial: e.mes_inicial, mes_final: e.mes_final,
    data_ajuizamento: e.data_ajuizamento ? exigirData(e.data_ajuizamento, 'a data do ajuizamento') : null,
    data_final: exigirData(e.data_final, 'a data final do cálculo'),
    criterio, indice: criterio === 'indice_juros' ? exigirOpcao(e.indice, ['inpc', 'ipca', 'ipca_e', 'igpm'], 'Índice', 'inpc') : 'ipca',
    juros_am: criterio === 'indice_juros' ? exigirPercentual(e.juros_am ?? '1', 'os juros ao mês', { max: 20 }) : '1',
    prescricao: e.prescricao === true, multa_523: e.multa_523 === true, honorarios_523: e.honorarios_523 === true,
    pagamentos,
  };
}

export function calcularAlimentos(entradaBruta, indices) {
  const e = normalizar(entradaBruta);
  const avisos = [];
  const ref = e.data_ajuizamento || e.data_final; // sem ajuizamento, os ritos são separados pela data do cálculo
  if (!e.data_ajuizamento) avisos.push('Sem data de ajuizamento, as três últimas parcelas foram contadas até a data final do cálculo.');
  const corte = e.prescricao ? somarMeses(ref, -24) : null;

  const parcelas = [];
  let prescritas = 0;
  let futuras = 0;
  let smProjetado = false;
  for (let m = e.mes_inicial; m <= e.mes_final; m = proximoMes(m)) {
    const venc = `${m}-${String(Math.min(e.dia_vencimento, diasNoMes(m))).padStart(2, '0')}`;
    if (!(venc < e.data_final)) { futuras += 1; continue; }
    if (corte && venc < corte) { prescritas += 1; continue; }
    let valor = e.valor_centavos;
    if (e.base === 'salario_minimo') {
      if (venc < SALARIO_MINIMO_DESDE) throw new ErroCalculo(`A tabela do salário mínimo começa em ${brData(SALARIO_MINIMO_DESDE)}.`);
      if (Number(m.slice(0, 4)) > SALARIO_MINIMO_ULTIMO_ANO) smProjetado = true;
      valor = proporcao(salarioMinimoEm(venc), Math.round(Number(e.percentual_sm) * 10000), 1000000);
    }
    parcelas.push({ data: venc, valor_centavos: valor, descricao: brMes(m) });
    if (parcelas.length > 360) throw new ErroCalculo('No máximo 360 parcelas por cálculo.');
  }
  if (!parcelas.length) throw new ErroCalculo('Nenhuma parcela vencida no período informado, até a data final do cálculo.');
  if (prescritas) avisos.push(`${prescritas} parcela(s) vencida(s) há mais de dois anos do ajuizamento ficaram de fora (CC, art. 206, § 2º). A prescrição não corre contra absolutamente incapaz (CC, art. 198, I).`);
  if (futuras) avisos.push(`${futuras} parcela(s) do período ainda não tinham vencido na data final e não entraram.`);
  if (smProjetado) avisos.push(`Parcelas depois de ${SALARIO_MINIMO_ULTIMO_ANO} usaram o salário mínimo de ${SALARIO_MINIMO_ULTIMO_ANO}: atualize a tabela quando sair o novo valor.`);

  const pagamentos = e.pagamentos.filter((p) => dataValida(p.data));
  for (const p of pagamentos) if (p.data > e.data_final) throw new ErroCalculo('Há pagamento com data posterior à data final do cálculo.');
  const r = atualizar({
    regime: 'civel', criterio: e.criterio === 'legal' ? 'selic' : 'convencionado', indice: e.indice, juros_am: e.juros_am,
    parcelas, pagamentos, data_final: e.data_final, detalhar: false,
  }, indices);

  // ritos: das vencidas antes do ajuizamento, as 3 últimas vão para a prisão; as que venceram depois também
  const antes = r.parcelas.filter((p) => p.data < ref);
  const limite = antes.length > 3 ? antes[antes.length - 3].data : (antes[0]?.data || ref);
  let prisao = 0;
  let penhora = 0;
  const linhas = r.parcelas.map((p) => {
    const naPrisao = p.data >= limite;
    if (naPrisao) prisao += p.total_centavos; else penhora += p.total_centavos;
    return [p.descricao, brData(p.data), c(p.valor_centavos), c(p.principal_centavos), c(p.juros_centavos), c(p.total_centavos),
      p.total_centavos === 0 ? 'Quitada' : naPrisao ? (p.data >= ref ? 'Prisão (venceu no curso)' : 'Prisão') : 'Penhora'];
  });
  const excedente = r.totais.excedente_centavos;
  const multa = e.multa_523 ? proporcao(penhora, 10, 100) : 0;
  const hon = e.honorarios_523 ? proporcao(penhora, 10, 100) : 0;
  const total = prisao + penhora + multa + hon - excedente;

  const tabelas = [{ titulo: 'Parcelas', colunas: ['Mês', 'Vencimento', 'Valor', 'Corrigido', 'Juros', 'Total', 'Rito'], linhas }];
  if (r.eventos.length) {
    tabelas.push({ titulo: 'Pagamentos (juros primeiro, parcelas mais antigas primeiro)', colunas: ['Data', 'Pago', 'Devido antes', 'Saldo depois'],
      linhas: r.eventos.map((x) => [brData(x.data), c(x.valor_centavos), c(x.devido_antes_centavos), c(x.saldo_depois_centavos)]) });
  }
  return {
    versao_motor: VERSAO_QUADRO, tipo: 'alimentos', subtipo: e.base, entrada: e, data_final: e.data_final, total_centavos: total,
    destaque: { rotulo: `Total devido em ${brData(e.data_final)}`, centavos: total },
    resumo: [
      { rotulo: 'Rito da prisão (art. 528, § 7º)', centavos: prisao },
      { rotulo: 'Rito da penhora (art. 528, § 8º)', centavos: penhora },
      ...(multa ? [{ rotulo: 'Multa de 10% (art. 523, § 1º), sobre a penhora', centavos: multa }] : []),
      ...(hon ? [{ rotulo: 'Honorários de 10% (art. 523, § 1º), sobre a penhora', centavos: hon }] : []),
      ...(r.totais.pago_centavos ? [{ rotulo: 'Pagamentos feitos', centavos: -r.totais.pago_centavos }] : []),
      ...(excedente ? [{ rotulo: 'Pago além do devido', centavos: -excedente }] : []),
      { rotulo: 'Parcelas no cálculo', texto: String(r.parcelas.length) },
    ],
    tabelas,
    avisos: [...avisos, ...r.avisos],
    fundamentos: [
      { rotulo: 'Ritos', texto: 'CPC, art. 528, § 7º (Súmula 309 do STJ): a prisão civil alcança as três prestações anteriores ao ajuizamento e as que vencerem no curso do processo. As demais seguem pela penhora (§ 8º).' },
      ...r.fundamentos.map((f) => ({ rotulo: f.rotulo, texto: f.texto })),
    ],
  };
}
