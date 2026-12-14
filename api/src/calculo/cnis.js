// Motor de cálculo do OpenJus: leitor do extrato do CNIS (Meu INSS, "Extrato Previdenciário").
//
// Entra o TEXTO do extrato, linha a linha: vem da camada de texto do PDF (api/src/pdf-worker.js) ou, quando o arquivo
// é uma imagem ou um PDF escaneado, do OCR feito no navegador. O leitor é tolerante de propósito: não depende de
// colunas nem de posição, só de padrões que se repetem em todo extrato (sequência + NIT abrindo cada relação,
// datas dd/mm/aaaa, competências mm/aaaa seguidas de valor, indicadores em maiúsculas).
//
// O que sai NUNCA vai direto para o cálculo: a tela mostra os vínculos lidos e os alertas, e a pessoa confere.
// Função pura; nada é guardado.
import { ErroCalculo, dataValida, diasNoMes, proximoMes } from './numeros.js';

const RE_DATA = /(?<![\d/])(\d{2})\/(\d{2})\/(\d{4})(?![\d/])/g;
const RE_NIT = /\d{3}\.\d{5}\.\d{2}-\d/;
const RE_CNPJ = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/;
// "Seq." e NIT abrem cada relação previdenciária (o OCR às vezes troca o ponto do NIT por vírgula ou espaço)
const RE_ABRE = /^(\d{1,3})\s+(\d{3}[.,\s]\d{5}[.,\s]\d{2}\s?-\s?\d)\s+(.*)$/;
// competência + (data de pagamento) + um ou dois valores + indicadores
const RE_REMUN = /(?<![\d/])(\d{2})\/(\d{4})(?![\d/])\s+(?:\d{2}\/\d{2}\/\d{4}\s+)?(\d{1,3}(?:\.\d{3})*,\d{2})(?:\s+(\d{1,3}(?:\.\d{3})*,\d{2}))?((?:\s+[A-Z]{2,}[A-Z0-9]*(?:-[A-Z0-9]+)*)*)/g;
const RE_INDICADOR = /\b(?:[A-Z]{3,6}(?:-[A-Z0-9]{2,}){1,3}|IEAN|PEXT|IMEI|PADM|PRPPS|PSC|PRES)\b/g;

// conferidos no texto SEM acento: o OCR troca e inventa acentos ("Indivídual", "Publico")
const TIPOS = [
  [/empregad[oa] domestic/i, 'domestico', 'Empregado doméstico'],
  [/empregad[oa]|agente publico/i, 'empregado', 'Empregado'],
  [/contribuinte\s+indiv/i, 'contribuinte_individual', 'Contribuinte individual'],
  [/facultativ/i, 'facultativo', 'Facultativo'],
  [/avulso/i, 'avulso', 'Trabalhador avulso'],
  [/segurado especial/i, 'segurado_especial', 'Segurado especial'],
];

/** o que cada indicador pede de quem confere (só os que mudam a contagem) */
export const INDICADORES = {
  'PEXT': 'vínculo com pendência de extemporaneidade: o INSS pode pedir prova (CTPS, termo de rescisão)',
  'PREM-EXT': 'remuneração informada fora do prazo: pode ser desconsiderada sem comprovação',
  'PREC-MENOR-MIN': 'recolhimento abaixo do salário mínimo: não conta sem complementar, agrupar ou usar excedente',
  'PREC-FACULTCONC': 'recolhimento como facultativo junto com atividade obrigatória: não conta',
  'IREC-LC123': 'contribuição reduzida (11% ou 5%): não conta para as regras por tempo de contribuição sem complementação',
  'IREC-MEI': 'contribuição de MEI (5%): não conta para as regras por tempo de contribuição sem complementação',
  'IMEI': 'contribuição de MEI (5%): não conta para as regras por tempo de contribuição sem complementação',
  'IEAN': 'exposição a agente nocivo declarada pela empresa: avalie marcar o período como tempo especial',
  'PREM-FVIN': 'remuneração fora do período do vínculo: confira as datas de início e fim',
  'PVIN-IRREG': 'vínculo com pendência de irregularidade',
  'PADM-EMPR': 'data de admissão anterior ao início da atividade do empregador',
  'IREC-INDPEND': 'recolhimentos com indicadores pendentes',
};

const isoDeBr = (d, m, a) => `${a}-${m}-${d}`;
const centavos = (txt) => Number(txt.replace(/\./g, '').replace(',', ''));
const limpar = (s) => s.replace(/\s+/g, ' ').trim();
const semAcento = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

function datasDe(texto) {
  const out = [];
  for (const m of texto.matchAll(RE_DATA)) { const iso = isoDeBr(m[1], m[2], m[3]); if (dataValida(iso)) out.push(iso); }
  return out;
}
function indicadoresDe(texto) {
  return [...new Set((texto.match(RE_INDICADOR) || []).filter((t) => !/^\d/.test(t) && t !== 'CNPJ' && t !== 'CPF'))];
}

/** Lê o texto do extrato. Devolve segurado, vínculos (com remunerações), benefícios e avisos de leitura. */
export function lerCnis(textoBruto) {
  if (typeof textoBruto !== 'string' || textoBruto.trim().length < 40) throw new ErroCalculo('O arquivo não tem texto legível. Envie o PDF do Meu INSS ou uma imagem nítida do extrato.');
  const linhas = textoBruto.split(/\r?\n/).map(limpar).filter(Boolean);
  const tudo = linhas.join('\n');
  if (!/CNIS|Cadastro Nacional de Informa[cç][oõ]es Sociais|Extrato Previdenci[aá]rio|Rela[cç][oõ]es Previdenci[aá]rias/i.test(tudo)) {
    throw new ErroCalculo('Este arquivo não parece um extrato do CNIS. Baixe no Meu INSS em "Extrato de Contribuição (CNIS)" a versão com vínculos e remunerações.');
  }
  const avisos = [];
  const pegar = (re) => { const m = re.exec(tudo); return m ? limpar(m[1]) : null; };
  const nasc = /nascimento:?\s*(\d{2})\/(\d{2})\/(\d{4})/i.exec(tudo);
  const segurado = {
    nome: pegar(/Nome:?[ \t]+(.+?)(?=[ \t]+(?:Data de nascimento|Nome da m[aã]e|CPF|NIT)\b|\n|$)/i),
    cpf: pegar(/CPF:?\s*(\d{3}\.\d{3}\.\d{3}-\d{2})/i),
    nit: pegar(/NIT:?\s*(\d{3}\.\d{5}\.\d{2}-\d)/i),
    data_nascimento: nasc && dataValida(isoDeBr(nasc[1], nasc[2], nasc[3])) ? isoDeBr(nasc[1], nasc[2], nasc[3]) : null,
    nome_mae: pegar(/Nome da m[aã]e:?[ \t]+(.+?)(?=\n|$)/i),
  };

  const vinculos = [];
  const beneficios = [];
  let atual = null;      // relação aberta
  let cabecalho = '';    // linhas da relação antes das remunerações
  let emRemun = false;
  const fechar = () => {
    if (!atual) return;
    const datas = datasDe(cabecalho);
    const sem = semAcento(cabecalho);
    if (/beneficio/i.test(sem) && !TIPOS.some(([re]) => re.test(sem))) {
      const nb = /(?<!\d)(\d{9,10})(?!\d)/.exec(cabecalho.replace(RE_NIT, ''));
      const esp = /(?<![\d/])(\d{2,3})\s*-\s*([A-Za-zÀ-ú][A-Za-zÀ-ú .()/-]{3,80})/.exec(cabecalho);
      beneficios.push({ seq: atual.seq, nb: nb ? nb[1] : null, especie: esp ? esp[1] : null, descricao: esp ? limpar(esp[2]).replace(/\s+(ATIVO|CESSADO|SUSPENSO|INDEFERIDO).*$/i, '') : null,
        inicio: datas[0] || null, fim: datas[1] || null, situacao: (/\b(ATIVO|CESSADO|SUSPENSO|INDEFERIDO)\b/i.exec(cabecalho) || [])[1]?.toUpperCase() || null });
    } else {
      const tipo = TIPOS.find(([re]) => re.test(sem));
      const cnpj = RE_CNPJ.exec(cabecalho);
      // origem do vínculo: o texto entre o código do empregador e o tipo de filiado (ou a primeira data)
      let origem = cabecalho.replace(RE_ABRE, '$3');
      if (cnpj) origem = origem.slice(origem.indexOf(cnpj[0]) + cnpj[0].length);
      const corte = [tipo ? semAcento(origem).search(tipo[0]) : -1, origem.search(/\d{2}\/\d{2}\/\d{4}/)].filter((i) => i >= 0);
      if (corte.length) origem = origem.slice(0, Math.min(...corte));
      origem = limpar(origem.replace(/^[\s\d./-]+/, '')).slice(0, 80) || null;
      const ult = /(?<![\d/])(\d{2})\/(\d{4})(?![\d/])/.exec(cabecalho.replace(RE_DATA, ' '));
      atual.remuneracoes.sort((a, b) => (a.competencia < b.competencia ? -1 : 1));
      vinculos.push({
        seq: atual.seq, tipo: tipo ? tipo[1] : 'outro', tipo_texto: tipo ? tipo[2] : 'Não identificado', origem, cnpj: cnpj ? cnpj[0] : null,
        inicio: datas[0] || null, fim: datas[1] || null, ultima_remuneracao: ult ? `${ult[2]}-${ult[1]}` : null,
        indicadores: indicadoresDe(cabecalho.replace(RE_ABRE, '$3')), remuneracoes: atual.remuneracoes,
      });
    }
    atual = null; cabecalho = ''; emRemun = false;
  };

  for (const linha of linhas) {
    if (/^Legenda/i.test(linha)) { fechar(); break; } // depois vêm as explicações dos indicadores
    if (/^(P[aá]gina \d+|O INSS poder[aá]|Extrato Previdenci[aá]rio|CNIS -|Identifica[cç][aã]o do Filiado)/i.test(linha)) continue;
    const abre = RE_ABRE.exec(linha);
    if (abre) { fechar(); atual = { seq: Number(abre[1]), remuneracoes: [] }; cabecalho = linha; continue; }
    if (!atual) continue;
    if (/^Seq\.?\s+NIT/i.test(linha)) continue;
    if (/^(Remunera[cç][oõ]es|Compet[eê]ncia)\b/i.test(linha)) { emRemun = true; continue; }
    const achadas = [...linha.matchAll(RE_REMUN)];
    if (achadas.length) {
      emRemun = true;
      for (const m of achadas) {
        const mes = Number(m[1]);
        if (mes < 1 || mes > 12) continue;
        atual.remuneracoes.push({ competencia: `${m[2]}-${m[1]}`, valor_centavos: centavos(m[4] || m[3]), indicadores: indicadoresDe(m[5] || '') });
      }
      continue;
    }
    if (!emRemun) cabecalho += ` ${linha}`; // nome do empregador quebrado em duas linhas, datas na linha de baixo
  }
  fechar();

  if (!vinculos.length && !beneficios.length) throw new ErroCalculo('Não encontrei nenhum vínculo no extrato. Confira se é a versão completa ("Relações Previdenciárias e Remunerações") e se o arquivo está legível.');
  const semInicio = vinculos.filter((v) => !v.inicio && !v.remuneracoes.length);
  if (semInicio.length) avisos.push(`${semInicio.length} relação(ões) sem data nem remuneração legível (seq. ${semInicio.map((v) => v.seq).join(', ')}): confira no extrato.`);
  return { segurado, vinculos, beneficios, avisos };
}

const ultimoDia = (mes) => `${mes}-${String(diasNoMes(mes)).padStart(2, '0')}`;
const brMes = (mes) => `${mes.slice(5)}/${mes.slice(0, 4)}`;
const brData = (iso) => iso.split('-').reverse().join('/');

/**
 * Transforma o CNIS lido em períodos para a contagem de tempo, com um alerta para cada coisa que pede conferência.
 * Empregado, doméstico e avulso contam pelas datas do vínculo; contribuinte individual e facultativo contam pelos
 * meses efetivamente recolhidos.
 */
export function periodosDoCnis(cnis) {
  const periodos = [];
  const alertas = [];
  for (const v of cnis.vinculos) {
    const nome = v.origem || v.tipo_texto;
    const rot = `Seq. ${v.seq} (${nome})`;
    const porRecolhimento = ['contribuinte_individual', 'facultativo'].includes(v.tipo);
    if (porRecolhimento && v.remuneracoes.length) {
      // meses recolhidos em sequência viram um período; abaixo do mínimo e facultativo concomitante ficam de fora
      const fora = v.remuneracoes.filter((r) => r.indicadores.some((i) => i === 'PREC-MENOR-MIN' || i === 'PREC-FACULTCONC'));
      const validos = [...new Set(v.remuneracoes.filter((r) => !fora.includes(r)).map((r) => r.competencia))].sort();
      if (fora.length) alertas.push({ seq: v.seq, nivel: 'atencao', texto: `${rot}: ${fora.length} competência(s) com recolhimento abaixo do mínimo ou concomitante ficaram de fora da contagem (${fora.slice(0, 6).map((r) => brMes(r.competencia)).join(', ')}${fora.length > 6 ? '…' : ''}).` });
      let ini = null;
      let ant = null;
      const empurrar = () => { if (ini) periodos.push({ inicio: `${ini}-01`, fim: ultimoDia(ant), tipo: 'comum', descricao: `${nome} (recolhimentos)`.slice(0, 80), seq: v.seq }); };
      for (const m of validos) {
        if (ant && proximoMes(ant) !== m) { empurrar(); ini = null; }
        if (!ini) ini = m;
        ant = m;
      }
      empurrar();
    } else {
      let { inicio, fim } = v;
      if (!inicio && v.remuneracoes.length) { inicio = `${v.remuneracoes[0].competencia}-01`; alertas.push({ seq: v.seq, nivel: 'atencao', texto: `${rot}: sem data de início legível. Usei a primeira remuneração (${brMes(v.remuneracoes[0].competencia)}).` }); }
      if (!inicio) { alertas.push({ seq: v.seq, nivel: 'bloqueia', texto: `${rot}: não consegui ler as datas. Este vínculo não entrou: inclua à mão.` }); continue; }
      if (!fim) {
        const ult = v.remuneracoes.length ? v.remuneracoes[v.remuneracoes.length - 1].competencia : v.ultima_remuneracao;
        if (ult && ultimoDia(ult) >= inicio) { fim = ultimoDia(ult); alertas.push({ seq: v.seq, nivel: 'atencao', texto: `${rot}: vínculo sem data de fim. Usei a última remuneração (${brMes(ult)}): confirme na carteira ou no termo de rescisão.` }); }
        else alertas.push({ seq: v.seq, nivel: 'atencao', texto: `${rot}: vínculo sem data de fim e sem remuneração. Foi contado até a data de referência: confirme se o contrato continua.` });
      }
      if (fim && fim < inicio) { alertas.push({ seq: v.seq, nivel: 'bloqueia', texto: `${rot}: a data de fim (${brData(fim)}) vem antes do início (${brData(inicio)}). Este vínculo não entrou: confira no extrato.` }); continue; }
      periodos.push({ inicio, fim: fim || null, tipo: 'comum', descricao: (nome || '').slice(0, 80), seq: v.seq });
    }
    const inds = new Set([...v.indicadores, ...v.remuneracoes.flatMap((r) => r.indicadores)]);
    for (const i of inds) {
      if (i === 'PREC-MENOR-MIN' || i === 'PREC-FACULTCONC') { if (porRecolhimento) continue; }
      if (INDICADORES[i]) alertas.push({ seq: v.seq, nivel: i === 'IEAN' ? 'info' : 'atencao', texto: `${rot}: ${i}, ${INDICADORES[i]}.` });
    }
  }
  for (const b of cnis.beneficios) {
    if (!b.inicio) continue;
    alertas.push({ seq: b.seq, nivel: 'info', texto: `Benefício ${b.especie || ''}${b.descricao ? ` (${b.descricao.toLowerCase()})` : ''} de ${brData(b.inicio)}${b.fim ? ` a ${brData(b.fim)}` : ', sem data de fim'}: benefício por incapacidade conta como tempo e carência quando fica entre períodos de contribuição (STF, Tema 1.125). Não entrou na contagem: inclua como vínculo se for o caso.` });
  }
  periodos.sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
  const competencias = cnis.vinculos.reduce((s, v) => s + v.remuneracoes.length, 0);
  // salários de contribuição por competência, para a média: soma os vínculos do mesmo mês (o motor aplica o teto).
  // Recolhimento abaixo do mínimo e facultativo concomitante ficam de fora, como na contagem de tempo.
  const porMes = new Map();
  for (const v of cnis.vinculos) for (const r of v.remuneracoes) {
    if (r.indicadores.some((i) => i === 'PREC-MENOR-MIN' || i === 'PREC-FACULTCONC') || !(r.valor_centavos > 0)) continue;
    porMes.set(r.competencia, (porMes.get(r.competencia) || 0) + r.valor_centavos);
  }
  const salarios = [...porMes.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([competencia, valor_centavos]) => ({ competencia, valor_centavos }));
  return {
    salarios,
    periodos, alertas: [...cnis.avisos.map((texto) => ({ seq: null, nivel: 'atencao', texto })), ...alertas],
    resumo: { vinculos: cnis.vinculos.length, beneficios: cnis.beneficios.length, periodos: periodos.length, competencias },
  };
}
