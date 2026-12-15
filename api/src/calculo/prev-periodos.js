// Motor de cálculo do OpenJus: períodos tipados da análise previdenciária (P1 da especificação do Previdenciário).
//
// Recebe os períodos de contribuição com categoria (empregado, contribuinte individual, rural, benefício por
// incapacidade...), tempo especial, deficiência e origem, e devolve a linha do tempo sem sobreposição, a contagem por
// categoria, a carência e um alerta para cada coisa que pede conferência. É puro: sem banco e sem rede.
//
// Regras aplicadas (as mesmas convenções de previdenciario.js: cada dia uma vez só, ano de 365 dias, mês de 30):
//   - benefício por incapacidade e aposentadoria por invalidez só contam (tempo e carência) quando intercalados com
//     períodos de contribuição (Lei 8.213/1991, art. 55, II; STF, Tema 1.125);
//   - tempo especial convertido em comum só até 13/11/2019 (EC 103/2019, art. 25, § 2º), pelos fatores do Decreto
//     3.048/1999, art. 70 (redação anterior), ou por fator personalizado com justificativa (art. 66);
//   - segurado especial: os meses anteriores a 11/1991 contam como tempo, não como carência (Lei 8.213/1991,
//     art. 55, § 2º);
//   - em dias com mais de um período, vale o de maior fator; no empate, o que vem primeiro na lista.
// Fica para a etapa das regras especiais (P3): a conversão entre períodos com e sem deficiência (Decreto 3.048/1999,
// art. 70-E). Aqui os dias com deficiência são só contados por grau.
import { ErroCalculo, mesDe, proximoMes } from './numeros.js';
import { exigirData, exigirOpcao, diaN, isoDeDia, brData } from './quadro.js';
import { INDICADORES } from './cnis.js';
import { fmtDias } from './previdenciario.js';

export const VERSAO_MOTOR_PERIODOS = '1.0.0';
const REFORMA = '2019-11-13';
const INICIO_CARENCIA_RURAL = '1991-11'; // a partir desta competência o segurado especial conta carência
const FATORES = { comum: { M: 100, F: 100 }, especial_25: { M: 140, F: 120 }, especial_20: { M: 175, F: 150 }, especial_15: { M: 233, F: 200 } };

export const CATEGORIAS = {
  empregado: 'Empregado',
  domestico: 'Empregado doméstico',
  avulso: 'Trabalhador avulso',
  contribuinte_individual: 'Contribuinte individual',
  facultativo: 'Facultativo',
  segurado_especial: 'Segurado especial (rural)',
  professor: 'Professor (magistério)',
  beneficio_incapacidade: 'Benefício por incapacidade',
  aposentadoria_invalidez: 'Aposentadoria por invalidez',
  salario_maternidade: 'Salário-maternidade',
  militar: 'Serviço militar',
  rpps_ctc: 'Regime próprio averbado (CTC)',
  internacional: 'Exterior com acordo internacional',
  outro: 'Outro',
};
export const ESPECIAIS = { comum: 'Comum', especial_25: 'Especial (25 anos)', especial_20: 'Especial (20 anos)', especial_15: 'Especial (15 anos)', personalizado: 'Fator personalizado' };
export const ORIGENS = { cnis: 'CNIS', ctps: 'Carteira de trabalho', ctc: 'Certidão de tempo de contribuição', decisao: 'Decisão judicial', manual: 'Digitação', carta: 'Carta de concessão' };
export const DEFICIENCIAS = { leve: 'Leve', moderada: 'Moderada', grave: 'Grave' };
const INCAPACIDADE = new Set(['beneficio_incapacidade', 'aposentadoria_invalidez']);
const OBRIGATORIAS = new Set(['empregado', 'domestico', 'avulso', 'contribuinte_individual', 'professor', 'segurado_especial']);
const ORDEM_DEF = ['leve', 'moderada', 'grave'];

// mesmo formato da calculadora de regras (ano de 365 dias, mês de 30, no máximo 11 meses)
export const textoDoTempo = (dias) => fmtDias(Math.max(0, Math.floor(dias)));

/** Valida e arruma a lista de períodos. Lança ErroCalculo com a mensagem para a pessoa. */
export function normalizarPeriodos(lista, { data_nascimento: nasc } = {}) {
  const brutos = Array.isArray(lista) ? lista : [];
  if (brutos.length > 300) throw new ErroCalculo('No máximo 300 períodos por análise.');
  return brutos.map((p, i) => {
    const n = `Período ${i + 1}`;
    if (!p || typeof p !== 'object') throw new ErroCalculo(`${n}: inválido.`);
    const inicio = exigirData(p.inicio, `o início do período ${i + 1}`);
    const fim = p.fim ? exigirData(p.fim, `o fim do período ${i + 1}`) : null;
    if (fim && fim < inicio) throw new ErroCalculo(`${n}: o fim vem antes do início.`);
    if (nasc && inicio < nasc) throw new ErroCalculo(`${n}: começa antes do nascimento.`);
    const categoria = exigirOpcao(p.categoria, Object.keys(CATEGORIAS), `Categoria do período ${i + 1}`, 'empregado');
    let especial = exigirOpcao(p.especial, Object.keys(ESPECIAIS), `Tempo especial do período ${i + 1}`, 'comum');
    const origem = exigirOpcao(p.origem, Object.keys(ORIGENS), `Origem do período ${i + 1}`, 'manual');
    const justificativa = p.justificativa ? String(p.justificativa).trim().slice(0, 500) : null;
    let fator = null;
    if (INCAPACIDADE.has(categoria)) especial = 'comum'; // em benefício não há exposição a agente nocivo
    if (especial === 'personalizado') {
      fator = String(p.fator_personalizado ?? '').trim().replace(',', '.');
      if (!/^[0-9]\.[0-9]{1,2}$/.test(fator) || Number(fator) <= 0) throw new ErroCalculo(`${n}: informe o fator personalizado com até duas casas (por exemplo, 1,67).`);
      if (!justificativa || justificativa.length < 5) throw new ErroCalculo(`${n}: o fator personalizado pede justificativa (norma ou decisão que o sustenta).`);
    }
    if (origem !== 'cnis' && origem !== 'carta' && (!justificativa || justificativa.length < 5)) throw new ErroCalculo(`${n}: período que não vem do CNIS pede justificativa (o documento que comprova).`);
    const deficiencia = p.deficiencia ? exigirOpcao(p.deficiencia, Object.keys(DEFICIENCIAS), `Deficiência do período ${i + 1}`, undefined) : null;
    const seq = p.cnis_seq === null || p.cnis_seq === undefined || p.cnis_seq === '' ? null : Number(p.cnis_seq);
    if (seq !== null && (!Number.isInteger(seq) || seq < 0 || seq > 9999)) throw new ErroCalculo(`${n}: sequência do CNIS inválida.`);
    const indicadores = [...new Set((Array.isArray(p.indicadores) ? p.indicadores : []).map((x) => String(x).toUpperCase().trim()).filter((x) => /^[A-Z0-9-]{2,24}$/.test(x)))].slice(0, 20);
    return {
      id: Number.isInteger(p.id) ? p.id : null, inicio, fim, categoria, especial, fator_personalizado: fator, deficiencia,
      conta_carencia: p.conta_carencia !== false, considerar: p.considerar !== false, origem, cnis_seq: seq,
      empregador: p.empregador ? String(p.empregador).trim().slice(0, 120) : null, cnpj: p.cnpj ? String(p.cnpj).trim().slice(0, 20) : null,
      indicadores, justificativa,
    };
  });
}

const fatorDe = (p, sexo) => (p.especial === 'personalizado' ? Math.round(Number(p.fator_personalizado) * 100) : FATORES[p.especial][sexo]);

/**
 * Conta o tempo dos períodos até a data de referência.
 * entrada: { sexo: 'M'|'F', data_nascimento, der, periodos: [...] } (períodos no formato de normalizarPeriodos)
 */
export function analisarPeriodos(entrada) {
  if (!entrada || typeof entrada !== 'object') throw new ErroCalculo('Entrada da análise inválida.');
  const sexo = exigirOpcao(entrada.sexo, ['M', 'F'], 'Sexo', undefined);
  const nasc = exigirData(entrada.data_nascimento, 'a data de nascimento');
  const der = exigirData(entrada.der, 'a data de referência');
  if (!(nasc < der)) throw new ErroCalculo('A data de referência precisa ser posterior ao nascimento.');
  const periodos = normalizarPeriodos(entrada.periodos, { data_nascimento: nasc });
  const derN = diaN(der);
  const corteN = diaN(REFORMA) + 1;
  const alertas = [];
  const rot = (i) => { const p = periodos[i]; return `Período ${i + 1} (${p.empregador || CATEGORIAS[p.categoria]}, ${brData(p.inicio)} a ${p.fim ? brData(p.fim) : 'hoje'})`; };
  const alerta = (i, nivel, texto) => alertas.push({ periodo: i, nivel, texto: i === null ? texto : `${rot(i)}: ${texto}` });

  // 1) quais períodos entram
  const st = periodos.map((p, i) => {
    const a = diaN(p.inicio);
    const b = Math.min(p.fim ? diaN(p.fim) : derN, derN) + 1; // exclusivo
    let motivo = null;
    if (!p.considerar) motivo = 'desconsiderado por quem montou a análise';
    else if (a > derN) motivo = 'começa depois da data de referência';
    return { i, p, a, b, motivo, fator: fatorDe(p, sexo), contados: 0, brutos: Math.max(0, b - a) };
  });
  const contributivos = st.filter((s) => !s.motivo && !INCAPACIDADE.has(s.p.categoria));
  for (const s of st) {
    if (s.motivo || !INCAPACIDADE.has(s.p.categoria)) continue;
    const antes = contributivos.some((c) => c.a < s.a);
    const depois = s.p.fim && contributivos.some((c) => c.b - 1 > diaN(s.p.fim));
    if (!antes || !depois) {
      s.motivo = 'benefício não intercalado com períodos de contribuição';
      alerta(s.i, 'atencao', `não entrou na contagem. Benefício por incapacidade só conta como tempo e carência quando fica entre períodos de contribuição (Lei 8.213/1991, art. 55, II; STF, Tema 1.125).${!s.p.fim ? ' O benefício está sem data de fim.' : ''}`);
    } else alerta(s.i, 'info', 'contado como tempo e carência por estar entre períodos de contribuição (STF, Tema 1.125).');
  }
  for (const s of st) if (s.motivo && s.p.considerar && s.a > derN) alerta(s.i, 'info', 'começa depois da data de referência e não entrou.');
  const ativos = st.filter((s) => !s.motivo);

  // 2) linha do tempo sem sobreposição
  const pontos = [...new Set([corteN, ...ativos.flatMap((s) => [s.a, s.b])])].sort((x, y) => x - y);
  const trechos = [];
  for (let k = 0; k < pontos.length - 1; k += 1) {
    const a = pontos[k];
    const b = pontos[k + 1];
    const aqui = ativos.filter((s) => s.a <= a && s.b >= b);
    if (!aqui.length) continue;
    const converte = a < corteN;
    let dono = aqui[0];
    for (const s of aqui) if ((converte ? s.fator : 100) > (converte ? dono.fator : 100)) dono = s;
    const fator = converte ? dono.fator : 100;
    const def = aqui.map((s) => s.p.deficiencia).filter(Boolean).sort((x, y) => ORDEM_DEF.indexOf(y) - ORDEM_DEF.indexOf(x))[0] || null;
    dono.contados += b - a;
    const ult = trechos[trechos.length - 1];
    if (ult && ult.b === a && ult.periodo === dono.i && ult.fator === fator && ult.deficiencia === def && ult.magisterio === aqui.some((s) => s.p.categoria === 'professor')) ult.b = b;
    else trechos.push({ a, b, periodo: dono.i, categoria: dono.p.categoria, especial: dono.p.especial, fator, deficiencia: def, magisterio: aqui.some((s) => s.p.categoria === 'professor') });
  }

  // 3) carência: cada mês com ao menos um dia de período que conta para carência
  const meses = new Set();
  for (const s of ativos) {
    if (!s.p.conta_carencia) continue;
    const fim = isoDeDia(s.b - 1);
    for (let m = mesDe(s.p.inicio); m <= mesDe(fim); m = proximoMes(m)) {
      if (s.p.categoria === 'segurado_especial' && m < INICIO_CARENCIA_RURAL) continue;
      meses.add(m);
    }
  }

  // 4) totais
  let simples = 0; let cent = 0; let centReforma = 0; let magisterio = 0;
  const porCategoria = {}; const porEspecial = {}; const porDeficiencia = {};
  for (const t of trechos) {
    const d = t.b - t.a;
    simples += d; cent += d * t.fator;
    if (t.a < corteN) centReforma += d * t.fator;
    if (t.magisterio) magisterio += d;
    const pc = (porCategoria[t.categoria] ||= { dias: 0, centesimos: 0 }); pc.dias += d; pc.centesimos += d * t.fator;
    if (t.especial !== 'comum') porEspecial[t.especial] = (porEspecial[t.especial] || 0) + d;
    if (t.deficiencia) porDeficiencia[t.deficiencia] = (porDeficiencia[t.deficiencia] || 0) + d;
  }
  const convertido = Math.floor(cent / 100);

  // 5) alertas por período
  for (const s of st) {
    const { p, i } = s;
    if (s.motivo) continue;
    if (!p.fim) alerta(i, 'atencao', 'sem data de fim: foi contado até a data de referência. Confirme se a atividade continua.');
    if (s.contados < s.brutos) alerta(i, 'info', s.contados === 0 ? 'todos os dias coincidem com outro período, que prevaleceu. Cada dia conta uma vez só.' : `${s.brutos - s.contados} dia(s) coincidem com outro período e não foram somados de novo.`);
    if (p.categoria === 'facultativo' && ativos.some((o) => o !== s && OBRIGATORIAS.has(o.p.categoria) && o.a < s.b && o.b > s.a)) alerta(i, 'atencao', 'há atividade de filiação obrigatória no mesmo intervalo. Recolhimento como facultativo junto com atividade obrigatória não conta.');
    if (p.categoria === 'segurado_especial') {
      if (mesDe(p.inicio) < INICIO_CARENCIA_RURAL) alerta(i, 'info', 'os meses até 10/1991 contam como tempo, mas não como carência (Lei 8.213/1991, art. 55, § 2º).');
      if (mesDe(isoDeDia(s.b - 1)) >= INICIO_CARENCIA_RURAL) alerta(i, 'atencao', 'atividade rural a partir de 11/1991 só entra na aposentadoria por tempo de contribuição com recolhimento ou indenização (Lei 8.213/1991, art. 39, II). Para a aposentadoria por idade rural ou híbrida, basta a prova da atividade.');
    }
    if (p.especial !== 'comum' && s.b > corteN) alerta(i, 'info', 'o tempo especial depois de 13/11/2019 não é convertido em comum (EC 103/2019, art. 25, § 2º). Ele vale para a aposentadoria especial.');
    if (p.deficiencia) alerta(i, 'info', 'período com deficiência: os dias foram contados por grau. A conversão da LC 142/2013 (Decreto 3.048/1999, art. 70-E) ainda não é aplicada.');
    if (p.categoria === 'internacional') alerta(i, 'atencao', 'confira se o país tem acordo de previdência com o Brasil e se o período foi certificado pelo organismo de ligação.');
    if (p.categoria === 'rpps_ctc') alerta(i, 'atencao', 'tempo de regime próprio só conta no INSS com a certidão de tempo de contribuição (CTC) averbada.');
    if (p.categoria === 'outro') alerta(i, 'atencao', 'categoria não identificada: escolha o tipo do período.');
    for (const ind of p.indicadores) if (INDICADORES[ind]) alerta(i, ind === 'IEAN' ? 'info' : 'atencao', `${ind}, ${INDICADORES[ind]}.`);
  }

  // 6) lacunas entre períodos (para conferir qualidade de segurado e vínculos faltando)
  const lacunas = [];
  let fimAnt = null;
  for (const t of trechos) {
    if (fimAnt !== null && t.a > fimAnt) lacunas.push({ inicio: isoDeDia(fimAnt), fim: isoDeDia(t.a - 1), dias: t.a - fimAnt });
    fimAnt = Math.max(fimAnt ?? t.b, t.b);
  }
  if (!ativos.length) alerta(null, 'bloqueia', 'Nenhum período entrou na contagem.');

  return {
    versao_motor: VERSAO_MOTOR_PERIODOS, sexo, data_nascimento: nasc, der,
    totais: {
      dias_simples: simples, dias_convertidos: convertido, acrescimo_conversao: convertido - simples,
      dias_ate_reforma: Math.floor(centReforma / 100), carencia_meses: meses.size, dias_magisterio: magisterio,
      texto: textoDoTempo(convertido), texto_simples: textoDoTempo(simples),
    },
    por_categoria: Object.entries(porCategoria).map(([categoria, v]) => ({ categoria, rotulo: CATEGORIAS[categoria], dias: v.dias, dias_convertidos: Math.floor(v.centesimos / 100), texto: textoDoTempo(Math.floor(v.centesimos / 100)) })).sort((x, y) => y.dias - x.dias),
    por_especial: Object.entries(porEspecial).map(([especial, dias]) => ({ especial, rotulo: ESPECIAIS[especial], dias, texto: textoDoTempo(dias) })),
    por_deficiencia: ORDEM_DEF.filter((g) => porDeficiencia[g]).map((grau) => ({ grau, rotulo: DEFICIENCIAS[grau], dias: porDeficiencia[grau], texto: textoDoTempo(porDeficiencia[grau]) })),
    periodos: st.map((s) => ({ indice: s.i, id: s.p.id, dias_brutos: s.brutos, dias_contados: s.contados, situacao: s.motivo ? 'nao_contado' : s.contados < s.brutos ? 'parcial' : 'contado', motivo: s.motivo })),
    linha_do_tempo: trechos.map((t) => ({ inicio: isoDeDia(t.a), fim: isoDeDia(t.b - 1), dias: t.b - t.a, periodo: t.periodo, categoria: t.categoria, especial: t.especial, fator: t.fator, deficiencia: t.deficiencia })),
    lacunas, alertas,
  };
}

/** Períodos que entraram na contagem, no formato de vínculos da calculadora de regras (previdenciario.js). */
export function vinculosParaRegras(entrada, resultado) {
  const periodos = normalizarPeriodos(entrada.periodos, { data_nascimento: entrada.data_nascimento });
  const fora = new Set(resultado.periodos.filter((x) => x.situacao === 'nao_contado').map((x) => x.indice));
  const vinculos = [];
  periodos.forEach((p, i) => {
    if (fora.has(i)) return;
    const base = { tipo: p.especial, fator_personalizado: p.fator_personalizado, descricao: (p.empregador || CATEGORIAS[p.categoria]).slice(0, 80) };
    const corte = `${INICIO_CARENCIA_RURAL}-01`;
    if (p.categoria === 'segurado_especial' && p.conta_carencia && p.inicio < corte) {
      // rural: até 31/10/1991 conta tempo sem carência; de 01/11/1991 em diante conta os dois
      if (!p.fim || p.fim >= corte) { vinculos.push({ ...base, inicio: p.inicio, fim: '1991-10-31', carencia: false }, { ...base, inicio: corte, fim: p.fim, carencia: true }); return; }
      vinculos.push({ ...base, inicio: p.inicio, fim: p.fim, carencia: false });
      return;
    }
    vinculos.push({ ...base, inicio: p.inicio, fim: p.fim, carencia: p.conta_carencia });
  });
  return vinculos;
}
