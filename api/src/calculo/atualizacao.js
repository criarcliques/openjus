// Motor de cálculo do OpenJus: atualização monetária e juros de mora.
//
// Função pura: recebe a entrada e os índices, devolve o resultado com a memória de cálculo. Não lê banco nem rede,
// por isso roda igual no servidor, nos testes e (mais adiante) no navegador.
//
// Convenções, as mesmas em todos os regimes (estão descritas em docs/calculos.md):
//   1. Correção monetária por competência cheia, como nas tabelas práticas dos tribunais: de uma data no mês A até uma
//      data no mês B entram os índices de A até o mês anterior a B. Mesmo mês = sem correção.
//   2. Juros simples, pro rata por dias corridos: a taxa de cada mês vale na proporção dos dias do mês cobertos (o dia
//      inicial conta, o final não). É a regra da Resolução CMN 5.171/2024 para a taxa legal, usada também nas demais
//      taxas mensais.
//   3. Juros incidem sobre o principal corrigido. Os juros já acumulados acompanham a correção seguinte, o que dá o
//      mesmo resultado de aplicar a soma das taxas sobre o principal corrigido no fim.
//   4. Onde a Selic faz as vezes de correção e juros, não há outra correção no mesmo período.
//   5. Pagamento parcial quita primeiro os juros e depois o principal (CC, art. 354), das parcelas mais antigas para
//      as mais novas (CC, art. 355).
//   6. Arredondamento ao centavo só na saída.
import {
  ErroCalculo, UM, MICRO, dividir, vezes, percentual, textoDeFracao, textoDePercentual, microDeCentavos, centavosDeMicro,
  dataValida, mesDe, primeiroDia, proximoMes, mesesEntre, diasPorMes,
} from './numeros.js';
import { montarRegime, SERIES, REGIMES } from './regimes.js';

export const VERSAO_MOTOR = '1.0.0';
const MAX_PARCELAS = 600;
const MAX_PAGAMENTOS = 200;
const MAX_CENTAVOS = 10_000_000_000_000; // R$ 100 bilhões por parcela

const brData = (iso) => iso.split('-').reverse().join('/');
const brMes = (mes) => `${mes.slice(5, 7)}/${mes.slice(0, 4)}`;

function centavosValidos(v, campo) {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n) || n <= 0 || n > MAX_CENTAVOS) throw new ErroCalculo(`${campo}: informe um valor maior que zero.`);
  return n;
}

/** Confere e arruma a entrada. Devolve um objeto novo, com tudo no formato que o motor usa. */
export function normalizarEntrada(e) {
  if (!e || typeof e !== 'object') throw new ErroCalculo('Entrada do cálculo inválida.');
  if (!REGIMES[e.regime]) throw new ErroCalculo('Escolha o regime do cálculo.');
  if (!dataValida(e.data_final)) throw new ErroCalculo('Informe a data final do cálculo.');
  let parcelas = Array.isArray(e.parcelas) && e.parcelas.length ? e.parcelas
    : [{ data: e.data_inicial, valor_centavos: e.valor_centavos, descricao: e.descricao || null }];
  if (parcelas.length > MAX_PARCELAS) throw new ErroCalculo(`No máximo ${MAX_PARCELAS} parcelas por cálculo.`);
  parcelas = parcelas.map((p, i) => {
    const rot = parcelas.length > 1 ? `Parcela ${i + 1}` : 'Valor';
    if (!dataValida(p?.data)) throw new ErroCalculo(`${rot}: informe a data a partir da qual o valor é corrigido.`);
    if (!(p.data < e.data_final)) throw new ErroCalculo(`${rot}: a data (${brData(p.data)}) precisa ser anterior à data final do cálculo.`);
    return { data: p.data, valor_centavos: centavosValidos(p.valor_centavos, rot), descricao: p.descricao ? String(p.descricao).slice(0, 120) : null };
  }).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));

  if (e.data_juros !== undefined && e.data_juros !== null && e.data_juros !== '' && !dataValida(e.data_juros)) throw new ErroCalculo('Data de início dos juros inválida.');
  const pagamentos = (Array.isArray(e.pagamentos) ? e.pagamentos : []).map((p, i) => {
    if (!dataValida(p?.data)) throw new ErroCalculo(`Pagamento ${i + 1}: informe a data.`);
    if (p.data > e.data_final) throw new ErroCalculo(`Pagamento ${i + 1}: a data é posterior à data final do cálculo.`);
    return { data: p.data, valor_centavos: centavosValidos(p.valor_centavos, `Pagamento ${i + 1}`) };
  }).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));
  if (pagamentos.length > MAX_PAGAMENTOS) throw new ErroCalculo(`No máximo ${MAX_PAGAMENTOS} pagamentos por cálculo.`);
  if (e.regime === 'tributario' && pagamentos.length) throw new ErroCalculo('O regime de indébito tributário não aceita pagamentos parciais.');

  let honorariosPct = null;
  if (e.honorarios_pct !== undefined && e.honorarios_pct !== null && e.honorarios_pct !== '') {
    const t = String(e.honorarios_pct).replace(',', '.');
    if (!/^\d{1,3}(\.\d{1,4})?$/.test(t) || Number(t) > 100) throw new ErroCalculo('Percentual de honorários inválido.');
    honorariosPct = Number(t) === 0 ? null : t;
  }
  const convencao = e.selic_convencao || 'pro_rata';
  if (!['pro_rata', 'receita'].includes(convencao)) throw new ErroCalculo('Convenção da Selic inválida.');

  const limpa = {
    regime: e.regime, data_final: e.data_final, parcelas, pagamentos,
    data_juros: e.data_juros || null,
    honorarios_pct: honorariosPct, multa_523: e.multa_523 === true, honorarios_523: e.honorarios_523 === true,
    selic_convencao: convencao, detalhar: e.detalhar !== false,
  };
  // opções de cada regime (só as que o regime usa ficam na entrada guardada)
  if (e.regime === 'civel') Object.assign(limpa, { criterio: e.criterio || 'selic', indice: e.indice || 'ipca', juros_am: String(e.juros_am ?? '1').replace(',', '.') });
  if (e.regime === 'fazenda') Object.assign(limpa, { natureza: e.natureza || 'previdenciaria', selic_base: e.selic_base || 'principal', pos_ec136: e.pos_ec136 || 'selic' });
  if (e.regime === 'trabalhista') Object.assign(limpa, { data_ajuizamento: e.data_ajuizamento });
  return limpa;
}

/** Leitor dos índices: devolve a taxa do mês como fração, avisa o que ainda não foi divulgado e recusa buraco no meio. */
function leitor(indices, avisos) {
  const cache = new Map();
  const limites = new Map();
  const avisados = new Set();
  const usados = {};
  const limitesDe = (serie) => {
    if (limites.has(serie)) return limites.get(serie);
    const meses = Object.keys(indices?.[serie] || {});
    if (!meses.length) throw new ErroCalculo(`A base ainda não tem o índice ${SERIES[serie]?.nome || serie}. Sincronize os índices em Cálculos › Índices.`);
    meses.sort();
    const l = { primeiro: meses[0], ultimo: meses[meses.length - 1] };
    limites.set(serie, l);
    return l;
  };
  return {
    usados,
    /** fração da taxa do mês, ou null se o mês ainda não foi divulgado */
    taxa(serie, mes) {
      const chave = `${serie}|${mes}`;
      if (cache.has(chave)) return cache.get(chave);
      const l = limitesDe(serie);
      const texto = indices[serie][mes];
      let v = null;
      if (texto === undefined || texto === null) {
        if (mes > l.ultimo) {
          if (!avisados.has(serie)) {
            avisados.add(serie);
            avisos.push(`${SERIES[serie]?.nome || serie}: o último mês disponível é ${brMes(l.ultimo)}. Os meses seguintes ficaram sem esse índice no cálculo.`);
          }
        } else {
          throw new ErroCalculo(`Falta o índice ${SERIES[serie]?.nome || serie} de ${brMes(mes)} na base${mes < l.primeiro ? ` (a série começa em ${brMes(l.primeiro)})` : ''}. Sincronize os índices em Cálculos › Índices.`);
        }
      } else {
        v = percentual(texto);
        const u = usados[serie] || (usados[serie] = { de: mes, ate: mes });
        if (mes < u.de) u.de = mes;
        if (mes > u.ate) u.ate = mes;
      }
      cache.set(chave, v);
      return v;
    },
  };
}

/**
 * Atualiza os valores. `indices` é { serie: { 'AAAA-MM': '0.97' } } (percentual do mês, em texto).
 * Devolve totais, memória por parcela, eventos de pagamento, avisos e fundamentos.
 */
export function atualizar(entradaBruta, indices) {
  const e = normalizarEntrada(entradaBruta);
  const regime = montarRegime(e);
  const convencao = regime.selicConvencao || e.selic_convencao;
  const avisos = [...regime.avisos];
  const ler = leitor(indices, avisos);
  const final = e.data_final;
  const mesFinal = mesDe(final);
  const fasesUsadas = new Map();

  for (const p of e.parcelas) {
    if (p.data < regime.minimo) throw new ErroCalculo(regime.motivoMinimo || `Esta versão calcula a partir de ${brData(regime.minimo)} (Plano Real). A data ${brData(p.data)} é anterior.`);
  }

  const parcelas = e.parcelas.map((p) => ({
    descricao: p.descricao, data: p.data, valor: microDeCentavos(p.valor_centavos),
    principal: microDeCentavos(p.valor_centavos), juros: 0n, jurosAnt: 0n, faseConsol: null, selicDesde: null,
    // os juros de mora correm da citação/evento, mas nunca antes de a parcela existir
    jurosDesde: e.data_juros && e.data_juros > p.data ? e.data_juros : p.data,
    cursor: p.data, linhas: [],
  }));

  const faseEm = (dia) => {
    let f = regime.fases[0];
    for (const x of regime.fases) if (x.desde <= dia) f = x;
    return f;
  };

  // ---------- taxas de um trecho ----------
  function fatorCorrecao(serie, x, y, detalhe) {
    let f = UM;
    for (const m of mesesEntre(mesDe(x), mesDe(y))) {
      const v = ler.taxa(serie, m);
      if (v === null) continue;
      f = vezes(f, UM + v);
      detalhe?.push({ mes: m, tipo: 'correcao', serie, pct: indices[serie][m] });
    }
    return f;
  }
  function taxaProRata(taxaDoMes, x, y, { composta = false, detalhe, serie } = {}) {
    let soma = 0n;
    let produto = UM;
    for (const { mes, dias, noMes } of diasPorMes(x, y)) {
      const cheia = taxaDoMes(mes);
      if (cheia === null) continue;
      const parte = dias === noMes ? cheia : dividir(cheia * BigInt(dias), BigInt(noMes));
      soma += parte;
      produto = vezes(produto, UM + parte);
      if (detalhe && serie) detalhe.push({ mes, tipo: 'juros', serie, pct: indices[serie][mes], dias, dias_no_mes: noMes });
    }
    return composta ? produto - UM : soma;
  }
  function taxaSelic(p, regra, x, y, detalhe) {
    if (p.selicDesde === null) p.selicDesde = x;
    if (convencao !== 'receita') return taxaProRata((m) => ler.taxa('selic', m), x, y, { detalhe, serie: 'selic' });
    // convenção da Receita: mês cheio a partir do mês seguinte, e 1% no mês final
    let soma = 0n;
    const pulaInicial = regra.excluiMesInicial ? mesDe(p.data) : null;
    for (const m of mesesEntre(mesDe(x), proximoMes(mesDe(y)))) {
      const dia1 = primeiroDia(m);
      if (dia1 < x || !(dia1 < y) || !(m < mesFinal) || m === pulaInicial) continue;
      const v = ler.taxa('selic', m);
      if (v === null) continue;
      soma += v;
      detalhe?.push({ mes: m, tipo: 'juros', serie: 'selic', pct: indices.selic[m] });
    }
    if (y === final && primeiroDia(mesFinal) >= p.selicDesde && mesFinal !== pulaInicial) {
      soma += percentual('1');
      detalhe?.push({ mes: mesFinal, tipo: 'juros', serie: 'selic', pct: '1', nota: '1% no mês final' });
    }
    return soma;
  }
  function taxaJuros(p, regra, x, y, detalhe) {
    const j = regra.juros;
    if (!j) return 0n;
    if (j.tipo === 'fixa') {
      const am = j.aa ? dividir(percentual(j.aa), 12n) : percentual(j.am);
      return taxaProRata(() => am, x, y);
    }
    if (j.tipo === 'serie') return taxaProRata((m) => ler.taxa(j.serie, m), x, y, { composta: j.composta === true, detalhe, serie: j.serie });
    return taxaSelic(p, regra, x, y, detalhe);
  }
  const rotuloJuros = (j) => (!j ? null : j.tipo === 'fixa' ? (j.aa ? `${j.aa}% a.a.` : `${String(j.am).replace('.', ',')}% a.m.`) : j.tipo === 'serie' ? SERIES[j.serie].nome : 'Selic');

  // ---------- um trecho de uma parcela, dentro de uma só fase ----------
  function aplicar(p, x, y, fase, regra) {
    fasesUsadas.set(fase.id, fase);
    const detalhe = e.detalhar && e.parcelas.length <= 12 ? [] : null;
    if (regra.consolidado && p.faseConsol !== fase.id) { // a Selic passa a correr sobre principal + juros já vencidos
      p.jurosAnt += p.juros;
      p.juros = 0n;
      p.faseConsol = fase.id;
    }
    const jurosAntes = p.juros + p.jurosAnt;
    let fator = regra.correcao ? fatorCorrecao(regra.correcao, x, y, detalhe) : UM;
    let taxa = taxaJuros(p, regra, x, y, detalhe);
    let teto = false;
    let correcaoUsada = regra.correcao;
    let jurosUsado = rotuloJuros(regra.juros);
    if (regra.teto_selic) {
      // IPCA + 2% a.a. não pode passar da Selic do mesmo trecho: compara o acréscimo dos dois e fica com o menor
      const selic = taxaProRata((m) => ler.taxa('selic', m), x, y);
      const principalA = vezes(p.principal, fator);
      const acrescimoA = (principalA - p.principal) + (vezes(jurosAntes, fator) - jurosAntes) + vezes(principalA, taxa);
      const acrescimoB = vezes(p.principal, selic);
      if (acrescimoA > acrescimoB) {
        teto = true; fator = UM; taxa = selic; correcaoUsada = null; jurosUsado = 'Selic (teto)';
        if (detalhe) { detalhe.length = 0; taxaProRata((m) => ler.taxa('selic', m), x, y, { detalhe, serie: 'selic' }); }
      }
    }
    if (fator !== UM) {
      p.principal = vezes(p.principal, fator);
      p.juros = vezes(p.juros, fator);
      p.jurosAnt = vezes(p.jurosAnt, fator);
    }
    const base = p.principal + (regra.consolidado ? p.jurosAnt : 0n);
    const jurosDoTrecho = vezes(base, taxa);
    p.juros += jurosDoTrecho;
    const linha = {
      de: x, ate: y, fase: fase.id, rotulo: teto ? 'Selic (teto do IPCA + 2% a.a.)' : fase.rotulo,
      correcao: correcaoUsada ? { serie: correcaoUsada, nome: SERIES[correcaoUsada].nome, fator: textoDeFracao(fator, 8) } : null,
      juros: jurosUsado ? { nome: jurosUsado, taxa_pct: textoDePercentual(taxa, 6), base: regra.consolidado ? 'principal + juros anteriores' : 'principal corrigido' } : null,
      principal_centavos: centavosDeMicro(p.principal),
      juros_trecho_centavos: centavosDeMicro(jurosDoTrecho),
      juros_acumulado_centavos: centavosDeMicro(p.juros + p.jurosAnt),
    };
    if (teto) linha.teto_selic = true;
    if (detalhe?.length) linha.detalhe = detalhe;
    p.linhas.push(linha);
  }

  function avancar(p, ate) {
    const de = p.cursor;
    if (!(de < ate)) return;
    const cortes = new Set(regime.fases.map((f) => f.desde));
    cortes.add(p.jurosDesde);
    const pontos = [de, ...[...cortes].filter((c) => c > de && c < ate).sort(), ate];
    for (let i = 0; i < pontos.length - 1; i += 1) {
      const fase = faseEm(pontos[i]);
      aplicar(p, pontos[i], pontos[i + 1], fase, pontos[i] >= p.jurosDesde ? fase.comMora : fase.semMora);
    }
    p.cursor = ate;
  }

  // ---------- linha do tempo: pagamentos e data final ----------
  const eventos = [];
  let credito = 0n; // pago além do devido
  let pagoTotal = 0n;
  const datasPag = [...new Set(e.pagamentos.map((x) => x.data))];
  for (const marco of [...datasPag.filter((d) => d < final), final]) {
    for (const p of parcelas) if (p.data < marco) avancar(p, marco);
    for (const pg of e.pagamentos.filter((x) => x.data === marco)) {
      let resto = microDeCentavos(pg.valor_centavos);
      pagoTotal += resto;
      const vencidas = parcelas.filter((p) => p.data <= marco);
      const antes = vencidas.reduce((s, p) => s + p.principal + p.juros + p.jurosAnt, 0n);
      let abateJuros = 0n;
      let abatePrincipal = 0n;
      for (const campo of ['juros', 'jurosAnt']) { // art. 354: primeiro os juros
        for (const p of vencidas) {
          const x = resto < p[campo] ? resto : p[campo];
          p[campo] -= x; resto -= x; abateJuros += x;
        }
      }
      for (const p of vencidas) { // depois o principal, da parcela mais antiga para a mais nova (art. 355)
        const x = resto < p.principal ? resto : p.principal;
        p.principal -= x; resto -= x; abatePrincipal += x;
      }
      credito += resto;
      eventos.push({
        tipo: 'pagamento', data: marco, valor_centavos: pg.valor_centavos,
        devido_antes_centavos: centavosDeMicro(antes), abatido_juros_centavos: centavosDeMicro(abateJuros),
        abatido_principal_centavos: centavosDeMicro(abatePrincipal), saldo_depois_centavos: centavosDeMicro(antes - abateJuros - abatePrincipal),
        excedente_centavos: centavosDeMicro(resto),
      });
    }
  }
  if (credito > 0n) avisos.push(`Os pagamentos passaram do devido em ${(Number(dividir(credito, MICRO)) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}. O excedente foi abatido do total, sem correção.`);

  // ---------- totais ----------
  // Cada parcela é arredondada ao centavo e os totais somam os valores já arredondados: a memória impressa fecha.
  const c = (micro) => BigInt(centavosDeMicro(micro));
  const pc = (valor, pct) => dividir(valor * percentual(pct), UM); // percentual sobre centavos, arredondado ao centavo
  const saida = parcelas.map((p) => ({ p, principal: c(p.principal), juros: c(p.juros + p.jurosAnt) }));
  const original = parcelas.reduce((s, p) => s + c(p.valor), 0n);
  const principal = saida.reduce((s, x) => s + x.principal, 0n);
  const juros = saida.reduce((s, x) => s + x.juros, 0n);
  const excedente = c(credito);
  const subtotal = principal + juros - excedente;
  const positivo = subtotal > 0n ? subtotal : 0n;
  const honorarios = e.honorarios_pct ? pc(positivo, e.honorarios_pct) : 0n;
  const base523 = positivo + honorarios;
  const multa523 = e.multa_523 ? pc(base523, '10') : 0n;
  const honorarios523 = e.honorarios_523 ? pc(base523, '10') : 0n;
  const total = subtotal + honorarios + multa523 + honorarios523;

  const ultimos = {};
  for (const s of Object.keys(ler.usados)) ultimos[s] = { nome: SERIES[s]?.nome || s, de: ler.usados[s].de, ate: ler.usados[s].ate };

  return {
    versao_motor: VERSAO_MOTOR,
    regime: e.regime, regime_nome: REGIMES[e.regime], data_final: final,
    entrada: e,
    parcelas: saida.map(({ p, principal: pr, juros: ju }) => ({
      descricao: p.descricao, data: p.data, juros_desde: p.jurosDesde,
      valor_centavos: centavosDeMicro(p.valor),
      principal_centavos: Number(pr), juros_centavos: Number(ju), total_centavos: Number(pr + ju),
      linhas: p.linhas,
    })),
    eventos,
    totais: {
      original_centavos: Number(original), principal_centavos: Number(principal), juros_centavos: Number(juros),
      pago_centavos: centavosDeMicro(pagoTotal), excedente_centavos: Number(excedente),
      subtotal_centavos: Number(subtotal), honorarios_centavos: Number(honorarios),
      multa_523_centavos: Number(multa523), honorarios_523_centavos: Number(honorarios523), total_centavos: Number(total),
    },
    fundamentos: [...fasesUsadas.values()].map((f) => ({ fase: f.id, rotulo: f.rotulo, texto: f.fundamento })),
    indices_usados: ultimos,
    avisos,
  };
}
