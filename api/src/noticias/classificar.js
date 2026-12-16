// OpenJus · Notícias jurídicas: o que dá para saber de uma manchete só pelo título, pelo veículo e pelas categorias.
//
// Nada aqui é gravado: a classificação é refeita a cada leitura do catálogo (src/noticias/rotas.js), então mexer no
// dicionário vale na hora, sem reprocessar o banco. Quem mexer aumenta DICIONARIO_VERSAO.
//
// Tudo é regra simples e conferível, de propósito. Na dúvida, o resultado é o mais modesto: área "geral", tipo
// "notícia", sem evento e sem fase. Uma proposta não vira lei, uma pauta não vira julgamento concluído, e o título
// nunca é reescrito.
import { VEICULOS } from './canais.js';

export const DICIONARIO_VERSAO = 1;

/** minúsculas, sem acento, só o que importa para comparar: "Súmula nº 7" → "sumula n 7" */
export function dobrar(texto) {
  return String(texto ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[º°ª]/g, ' ').replace(/[^a-z0-9$%./?-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

const re = (fonte) => new RegExp(`\\b(?:${fonte})`, 'g');
const tem = (regex, texto) => { regex.lastIndex = 0; return regex.test(texto); };
const onde = (regex, texto) => { regex.lastIndex = 0; const m = regex.exec(texto); return m ? m.index : -1; };

// ---------- áreas ----------
// Termos já dobrados. Um termo casa do começo da palavra (previdenci → previdenciário); \b no fim = palavra inteira.
export const AREAS = [
  { id: 'previdenciario', nome: 'Previdenciário', termos: 'previdenci|inss\\b|aposentad|pensao por morte|auxilio[- ]doenca|auxilio[- ]acidente|auxilio por incapacidade|beneficio por incapacidade|beneficio assistencial|bpc\\b|loas\\b|segurad[oa]s?\\b|tempo de contribuicao|salario[- ]maternidade|rgps\\b|periodo de graca|atividade rural|atividade especial|revisao da vida toda' },
  { id: 'trabalhista', nome: 'Trabalhista', termos: 'trabalhist|clt\\b|tst\\b|trt\\b|trt-?\\d|justica do trabalho|empregad[oa]s?\\b|empregador|vinculo de emprego|vinculo empregaticio|relacao de emprego|horas extras|fgts\\b|verbas rescisorias|justa causa|demiss|sindic|greve\\b|insalubridade|periculosidade|terceirizac|assedio moral|jornada de trabalho|trabalhador|acidente de trabalho|pejotizac' },
  { id: 'tributario', nome: 'Tributário', termos: 'tribut|impostos?\\b|icms\\b|iss\\b|ipi\\b|irpj\\b|irpf\\b|pis\\b|cofins\\b|csll\\b|itbi\\b|itcmd\\b|iptu\\b|ipva\\b|ibs\\b|cbs\\b|fisco\\b|fiscal\\b|receita federal|carf\\b|divida ativa|contribuinte|simples nacional|refis\\b|transacao tributaria' },
  { id: 'civel', nome: 'Cível', termos: 'responsabilidade civil|danos? mora(l|is)|indeniza|contrat|locac|locatari|condomin|usucapi|direito civil|codigo civil|fianca\\b|fiador|imove(l|is)\\b|alienacao fiduciaria|recuperacao judicial|falencia|seguro\\b|segurador|heranca digital|propriedade|posse\\b|cobranca' },
  { id: 'processo-civil', nome: 'Processo civil', termos: 'cpc\\b|processo civil|processual civil|honorarios|sucumbenc|agravo|apelacao|embargos|recurso especial|cumprimento de sentenca|penhora|impenhorab|execucao\\b|tutela|liminar|citacao|intimac|prazos? processua(l|is)|gratuidade de justica|justica gratuita|coisa julgada|acao rescisoria|custas\\b|precatorio|interesse de agir|legitimidade|repetitivo|litigancia' },
  { id: 'penal', nome: 'Penal', termos: 'pena(l|is)\\b|crim|habeas corpus|prisao|pres[oa]s?\\b|penas?\\b|trafico|homicid|feminicid|juri\\b|lavagem de dinheiro|denuncia\\b|reus?\\b|condena|absolv|estupro|furto|roubo|estelionato|medida protetiva|maria da penha|delacao|nao persecucao|inquerito|flagrante|dosimetria|regime (fechado|aberto|semiaberto)' },
  { id: 'consumidor', nome: 'Consumidor', termos: 'consumidor|cdc\\b|consumo\\b|planos? de saude|operadora|companhia aerea|negativac|inadimplentes|procon|superendividamento|propaganda enganosa|vicio do produto|recall\\b|fornecedor' },
  { id: 'familia-sucessoes', nome: 'Família e sucessões', termos: 'familia|divorc|alimentos\\b|pensao alimenticia|guarda\\b|uniao estavel|casamento|heranca|herdeir|inventario|testament|sucess(ao|oes)\\b|paternidade|adocao|partilha|regime de bens|alienacao parental|curatela|interdicao' },
  { id: 'administrativo', nome: 'Administrativo', termos: 'servidor(es|a|as)?\\b|concursos? publicos?|licitac|improbidade|administracao publica|agencias? reguladoras?|desapropriac|ato administrativo|processo administrativo|contratos? administrativos?|tcu\\b|tribuna(l|is) de contas|servico publico|concessionaria|poder publico' },
  { id: 'constitucional', nome: 'Constitucional', termos: 'constitucional|constituicao|adi\\b|adpf\\b|adc\\b|repercussao geral|stf\\b|supremo\\b|direitos fundamentais|emenda constitucional|pec\\b|liberdade de expressao|federalismo|separacao de poderes' },
].map((a) => ({ ...a, regex: re(a.termos) }));
export const AREA_GERAL = { id: 'geral', nome: 'Geral' };
export const NOME_DA_AREA = Object.fromEntries([...AREAS, AREA_GERAL].map((a) => [a.id, a.nome]));

// ---------- tipos ----------
export const TIPOS = {
  julgamento: 'Julgamento',
  legislativo: 'Atividade legislativa',
  noticia: 'Notícia',
  opiniao: 'Opinião',
  institucional: 'Institucional',
  agenda: 'Agenda',
  publicidade: 'Publicidade',
};
/** fora dos destaques (ficam na lista completa, menos publicidade, que não aparece em lugar nenhum) */
export const FORA_DOS_DESTAQUES = new Set(['opiniao', 'institucional', 'agenda', 'publicidade']);

const PUBLICIDADE = re('publieditorial|conteudo patrocinado|patrocinad[oa]\\b|informe publicitario|publicidade\\b|apresentado por|oferecimento');
const AGENDA = re('seminario|webinar|webinario|simposio|palestra|workshop|congresso (internacional|brasileiro|nacional de|de direito|juridico)|jornada de direito|curso\\b|inscric|aula magna|lancamento d[eo] livro|lanca livro|evento\\b|encontro\\b|sess(ao|oes) (ordinari|extraordinari|administrativ|d[ao] (primeira|segunda|terceira|quarta|quinta|sexta|corte|turma|secao))|(antecipa|transfere|cancela) (a )?sessao|audiencia publica|acompanhe\\b|transmissao|conferencia nacional|jornada pela|confira a pauta|pauta d[eao]s? (julgamentos?|sess(ao|oes)|semana)|sess(ao|oes) de julgamento da semana|agenda d[ao] semana|ao vivo');
const INSTITUCIONAL = re('podcast|medalha|homenage|toma posse|tomam posse|posse d[eo]|empossad|visita\\b|recebe (visita|comitiva|delegacao)|nota de pesar|luto\\b|ponto facultativo|expediente|feriado|recesso|horario de funcionamento|aniversario|radio\\b|tv\\b|boletim\\b|premi(o|acao|ad[oa])\\b|selo\\b|biblioteca|memoria\\b|museu|coral\\b|voluntari|estagi|processo seletivo|licitacao d[oe] tribunal|galeria|retrospectiva|entrevista\\b|acordo de cooperacao|termo de cooperacao|comitiva|campanha\\b|no seu dia|assume como|passa a compor|inicia trabalhos|honoris causa|trajetoria|ouvidor|reconhecimento d|missoes da justica|enam\\b|observatorio|documentario|playlist|youtube|stj noticias|entender direito|reportagem especial|anuario|titulo de cidada|cerimonia|boas-vindas|celebra\\b|comemora|lamenta\\b|falecimento|completa[m]? \\w+ anos|lanca (obra|livro|cartilha|guia)|sedia\\b');
const OPINIAO_CATEGORIA = re('opiniao|artigos?\\b|colunas?\\b|colunista|analise\\b|ponto de vista|editorial');
// "advogado avalia", "especialistas explicam": comentário sobre o fato, não o fato
const OPINIAO_TITULO = re('(advogad[oa]s?|especialistas?|professor(a|es)?|juristas?|tributaristas?|criminalistas?|civilistas?|constitucionalistas?|trabalhistas) (avalia|explica|comenta|analisa|aponta|alerta|critica|defende|ve[em]?\\b|opina|diz|dizem|divergem|destaca)\\w*|(avalia|explica|comenta|analisa|aponta|alerta|critica|defende|diz|dizem|afirma|afirmam|opina)[m]? (advogad[oa]s?|especialistas?|professor(a|es)?|juristas?|tributaristas?|criminalistas?)\\b|^(opiniao|artigo|analise|coluna)\\b|na visao d|a luz d[aeo]|reflexoes|desafios e perspectivas|breves? (notas|consideracoes)');

// quem julga e quem legisla, pelo que o título diz
const JULGADOR = re('turmas?\\b|secao\\b|corte especial|plenario\\b|pleno\\b|stf\\b|stj\\b|tst\\b|tse\\b|stm\\b|supremo\\b|tribuna(l|is)\\b|trf-?\\d?\\b|tj-?[a-z]{2}\\b|trt-?\\d*\\b|ministr[oa]s?\\b|relator(a|es)?\\b|desembargador|juiz(a|es)?\\b|justica\\b');
const INDICIO_JUDICIAL = re('repetitiv|teses?\\b|sumula|recurso|habeas corpus|acordao|julga|jurisprudencia|precedente|liminar|decis(ao|oes)\\b|repercussao geral|sentenca');
const LEGISLADOR = re('projetos? de lei|projeto\\b|proposta\\b|pec\\b|pl\\b|plp\\b|pdl\\b|comiss(ao|oes)\\b|camara\\b|senado\\b|congresso\\b|deputados (aprov|vot|rejeit|debat|analis)|senadores (aprov|vot|rejeit|debat|analis)|medidas? provisorias?|sancion|vet(a|ou|o|ado)\\b|ccj\\b|cpi\\b|marco legal');
// ato do tribunal que não é julgamento (calendário, funcionamento)
const NAO_E_JULGAMENTO = re('prazos processuais|sess(ao|oes) (ordinarias?|extraordinarias?)|indisponibilidade|plantao');

// ---------- órgãos ----------
const ORGAOS = [
  ['stf', re('stf\\b|supremo\\b')],
  ['stj', re('stj\\b|superior tribunal de justica')],
  ['tst', re('tst\\b|tribunal superior do trabalho')],
  ['tse', re('tse\\b|tribunal superior eleitoral')],
  ['cnj', re('cnj\\b|conselho nacional de justica')],
  ['camara', re('camara\\b|deputados\\b')],
  ['senado', re('senado\\b|senadores\\b')],
  ['congresso', re('congresso\\b')],
];
const ORGAO_DA_CLASSE = { resp: 'stj', aresp: 'stj', eresp: 'stj', adi: 'stf', adpf: 'stf', adc: 'stf', re: 'stf', are: 'stf' };

function orgaoDoTitulo(t) {
  let melhor = null;
  for (const [id, regex] of ORGAOS) {
    const i = onde(regex, t);
    if (i >= 0 && (!melhor || i < melhor.i)) melhor = { id, i };
  }
  return melhor ? melhor.id : null;
}

// ---------- evento (identificador público do assunto) ----------
const soDigitos = (s) => String(s).replace(/\D/g, '');
const TEMA = /\btema (?:repetitivo |de repercussao geral |n\.? ?)*(\d{1,2}\.\d{3}|\d{1,4})\b/;
const SUMULA = /\bsumula (vinculante )?(?:n\.? ?)?(\d{1,3})\b/;
const CLASSE = /\b(eresp|aresp|resp|rhc|hc|rms|ms|adi|adpf|adc|are|re|rcl|irdr|iac)\.? ?(?:n\.? ?)?(\d{1,3}(?:\.\d{3})+|\d{4,9})\b/;
const PROPOSICAO = /\b(pec|plp|pdl|pl|projeto de lei complementar|projeto de lei)\.? ?(?:n\.? ?)?(\d{1,2}\.\d{3}|\d{1,5})\/(\d{4}|\d{2})\b/;
const MEDIDA_PROVISORIA = /\b(?:mp|mpv|medida provisoria)\.? ?(?:n\.? ?)?(\d\.\d{3}|\d{3,4})\b/;

/** "stj:tema:1250", "stf:adi:7222", "congresso:pl:1234/2025"... ou null. Só com órgão e número explícitos. */
function eventoDe(t, orgao) {
  let m = PROPOSICAO.exec(t);
  if (m) {
    const sigla = m[1] === 'projeto de lei' ? 'pl' : m[1] === 'projeto de lei complementar' ? 'plp' : m[1];
    const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `congresso:${sigla}:${soDigitos(m[2])}/${ano}`;
  }
  m = MEDIDA_PROVISORIA.exec(t);
  if (m) return `congresso:mp:${soDigitos(m[1])}`;
  m = CLASSE.exec(t);
  if (m) {
    const tribunal = ORGAO_DA_CLASSE[m[1]] || orgao;
    return tribunal ? `${tribunal}:${m[1]}:${soDigitos(m[2])}` : null;
  }
  m = SUMULA.exec(t);
  if (m) {
    const tribunal = m[1] ? 'stf' : orgao;
    return tribunal ? `${tribunal}:sumula${m[1] ? '-vinculante' : ''}:${m[2]}` : null;
  }
  m = TEMA.exec(t);
  if (m) return orgao ? `${orgao}:tema:${soDigitos(m[1])}` : null;
  return null;
}

// ---------- fase e resultado ----------
const PREVISTO = re('vai (julgar|votar|analisar|decidir|discutir|definir|examinar)|vao (julgar|votar|analisar|decidir)|deve (julgar|votar|analisar|decidir)|pode (julgar|votar|decidir)|julgara\\b|votara\\b|decidira\\b|definira\\b|analisara\\b|sera (julgad|votad|analisad)|(volta|entra|esta|vai) (a|na) pauta|pauta d[eo] (stj|stf|tst|tse|plenario|julgamento)|pautad[oa]|marca(d[oa])? (para|julgamento)|agenda (julgamento|votacao)|preve julgamento|na proxima|afeta\\b|afetou\\b|afetad[oa]');
const ANDAMENTO = re('suspend\\w* (o )?julgamento|julgamento (e |foi )?suspenso|pedido de vista|pede vista|pediu vista|adi(a|ou|ad[oa])\\b|comeca a (julgar|votar|analisar)|inici(a|ou) (o )?julgamento|retom(a|ou)\\b|discute[m]?\\b|debate[m]?\\b|analisa[m]?\\b|em analise|tramita|audiencia publica|ouve\\b|propo(e|s|em)\\b|vot(a|ou) (por|para|contra|a favor|pela|pelo)|empat(a|e|ou)\\b');
// [forma canônica, regex]: o mesmo resultado dito com a mesma palavra. "nega" e "concede" nunca se confundem.
const RESULTADOS = [
  ['decidir', 'decid(e|iu|em|iram)\\b'], ['fixar', 'fix(a|ou|am|aram|ad[oa])\\b'], ['definir', 'defin(e|iu|em|iram|id[oa])\\b'],
  ['julgar', 'julg(a|ou|am|aram)\\b'], ['aprovar', 'aprov(a|ou|am|aram|ad[oa])\\b'], ['rejeitar', 'rejeit(a|ou|am|aram|ad[oa])\\b'],
  ['negar', 'neg(a|ou|am|aram|ad[oa])\\b'], ['conceder', 'conced(e|eu|em|eram|id[oa])\\b'], ['manter', 'mant(em|eve|iveram|id[oa])\\b'],
  ['afastar', 'afast(a|ou|am|aram|ad[oa])\\b'], ['reconhecer', 'reconhec(e|eu|em|eram|id[oa])\\b'], ['anular', 'anul(a|ou|am|aram|ad[oa])\\b'],
  ['condenar', 'conden(a|ou|am|aram|ad[oa])\\b'], ['absolver', 'absolv(e|eu|em|eram|id[oa])\\b'], ['validar', 'valid(ou|am|aram|ad[oa])\\b|valida (lei|norma|regra|decreto|resolucao|cobranca|clausula|acordo|uso|a |o )'],
  ['invalidar', 'invalid(a|ou|am|aram|ad[oa])\\b'], ['derrubar', 'derrub(a|ou|am|aram|ad[oa])\\b'], ['declarar', 'declar(a|ou|am|aram|ad[oa])\\b'],
  ['reformar', 'reform(ou|aram|ad[oa])\\b|reforma (a )?(decisao|sentenca|acordao)'], ['confirmar', 'confirm(a|ou|am|aram|ad[oa])\\b'],
  ['autorizar', 'autoriz(a|ou|am|aram|ad[oa])\\b'], ['proibir', 'proib(e|iu|em|iram|id[oa])\\b'], ['permitir', 'permit(e|iu|em|iram|id[oa])\\b'],
  ['sancionar', 'sancion(a|ou|am|aram|ad[oa])\\b'], ['promulgar', 'promulg(a|ou|am|aram|ad[oa])\\b'], ['vetar', 'vet(a|ou|am|aram|ad[oa])\\b'],
  ['editar', 'edit(a|ou|am|aram|ad[oa])\\b'], ['cancelar', 'cancel(a|ou|am|aram|ad[oa])\\b'], ['admitir', 'admit(e|iu|em|iram|id[oa])\\b'],
  ['determinar', 'determin(a|ou|am|aram|ad[oa])\\b'], ['restabelecer', 'restabelec(e|eu|em|eram|id[oa])\\b'], ['homologar', 'homolog(a|ou|am|aram|ad[oa])\\b'],
  ['modular', 'modul(a|ou|am|aram|ad[oa])\\b'], ['suspender', 'suspend(e|eu|em|eram)\\b|suspens[oa]\\b'], ['entender', 'entend(e|eu|em|eram)\\b'],
  ['reafirmar', 'reafirm(a|ou|am|aram)\\b'], ['garantir', 'garant(e|iu|em|iram|id[oa])\\b'], ['assegurar', 'assegur(a|ou|am|aram)\\b'],
  ['impedir', 'imped(e|iu|em|iram)\\b'], ['limitar', 'limit(a|ou|am|aram)\\b'], ['ampliar', 'ampli(a|ou|am|aram)\\b'], ['restringir', 'restring(e|iu|em|iram)\\b'],
  ['extinguir', 'extingu(e|iu|em|iram)\\b|extint[oa]\\b'], ['revogar', 'revog(a|ou|am|aram|ad[oa])\\b'], ['concluir', 'conclu(i|iu|em|iram|id[oa])\\b'], ['excluir', 'exclu(i|iu|em|iram|id[oa])\\b'],
  ['barrar', 'barr(a|ou|am|aram|ad[oa])\\b'], ['liberar', 'liber(a|ou|am|aram|ad[oa])\\b'], ['acolher', 'acolh(e|eu|em|eram|id[oa])\\b'],
  ['cassar', 'cass(a|ou|am|aram|ad[oa])\\b'], ['arquivar', 'arquiv(a|ou|am|aram|ad[oa])\\b'], ['trancar', 'tranc(a|ou|am|aram|ad[oa])\\b'],
  ['publicar', 'public(ou|aram|ad[oa])\\b'], ['vigorar', 'entr(a|ou|am) em vigor'],
].map(([forma, fonte]) => [forma, re(fonte)]);
const NEGACAO = /\b(nao|sem|nem|nunca|jamais)\b/;

const NORMA = re('lei\\b|leis\\b|decreto|resoluc(ao|oes)|portaria|instruc(ao|oes) normativa|medidas? provisorias?|emenda constitucional|provimento|sumula');
const NORMA_NOVA = re('nova lei\\b|novo decreto|nova resolucao|nova portaria|nova sumula|lei complementar \\d+ e');
const NORMA_PUBLICADA = new Set(['sancionar', 'promulgar', 'publicar', 'vigorar', 'editar']);
const VOTACAO_NO_PLENARIO = re('(camara|senado|plenario|congresso|deputados|senadores) (aprov|rejeit|derrub|conclu)');
const COMISSAO = re('comiss(ao|oes)\\b|ccj\\b|cpi\\b|relator|parecer\\b');

// ---------- comparação de títulos ----------
const VAZIAS = new Set('a o as os um uma uns umas de da do das dos em no na nos nas ao aos para por pelo pela pelos pelas com que e ou se sobre entre contra como mais ser sua seu suas seus apos ja the'.split(' '));
/** termos relevantes do título (sem palavras vazias; números e negações ficam) */
export function termosDe(titulo) {
  return new Set(dobrar(titulo).replace(/[$%./?-]+/g, (s) => (s === '.' ? '' : ' ')).split(' ').filter((p) => p && !VAZIAS.has(p)));
}
export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let comuns = 0;
  for (const x of a) if (b.has(x)) comuns++;
  return comuns / (a.size + b.size - comuns);
}

// ---------- classificação ----------
/**
 * @param {{veiculo: string, url: string, titulo: string, categorias?: string[]}} artigo
 * @returns {{tipo: string, areas: string[], orgao: string|null, evento: string|null, fase: 'previsto'|'andamento'|'concluido'|null,
 *   qualificado: boolean, marcas: string, termos: Set<string>}}
 *   orgao: o órgão do ato noticiado. qualificado: decisão, precedente, norma publicada ou votação concluída, ditos
 *   com todas as letras. marcas: resultado, negação e números do título (dois títulos só são o mesmo fato se batem).
 */
export function classificar(artigo) {
  const t = dobrar(artigo.titulo);
  const cats = dobrar((artigo.categorias || []).join(' . '));
  const caminho = (() => { try { return new URL(artigo.url).pathname.toLowerCase(); } catch { return ''; } })();
  const oficial = VEICULOS[artigo.veiculo]?.orgao || null;

  const areas = AREAS.filter((a) => tem(a.regex, t) || tem(a.regex, cats)).map((a) => a.id);

  const resultados = RESULTADOS.filter(([, regex]) => tem(regex, t)).map(([forma]) => forma);
  const fase = tem(PREVISTO, t) ? 'previsto' : tem(ANDAMENTO, t) ? 'andamento' : resultados.length ? 'concluido' : null;

  const iJulgador = onde(JULGADOR, t);
  const iLegislador = onde(LEGISLADOR, t);
  const iIndicio = onde(INDICIO_JUDICIAL, t);
  const orgao = orgaoDoTitulo(t) || oficial;
  const evento = eventoDe(t, orgaoDoTitulo(t) || (oficial && oficial !== 'camara' ? oficial : null));

  const eventoJudicial = !!evento && !evento.startsWith('congresso:');
  const tribunalOficial = !!oficial && oficial !== 'camara'; // no canal do próprio tribunal, quem julga nem sempre é citado
  let tipo = 'noticia';
  if (tem(PUBLICIDADE, t) || tem(PUBLICIDADE, cats)) tipo = 'publicidade';
  else if (tem(AGENDA, t)) tipo = 'agenda';
  else if (tribunalOficial && tem(INSTITUCIONAL, t)) tipo = 'institucional'; // o tribunal falando de si mesmo
  else if (tem(OPINIAO_TITULO, t) || tem(OPINIAO_CATEGORIA, cats) || /^\/(depeso|coluna|colunas|opiniao)\//.test(caminho) || (!oficial && t.endsWith('?'))) tipo = 'opiniao';
  else if (oficial === 'camara') tipo = 'legislativo';
  else if (eventoJudicial) tipo = 'julgamento';
  else if (!tribunalOficial && iLegislador >= 0 && (iJulgador < 0 || iLegislador < iJulgador) && (iIndicio < 0 || iLegislador < iIndicio)) tipo = 'legislativo';
  else if ((iJulgador >= 0 || tribunalOficial) && (resultados.length || fase === 'previsto' || iIndicio >= 0) && !tem(NAO_E_JULGAMENTO, t)) tipo = 'julgamento';

  let qualificado = false;
  if (fase === 'concluido') {
    if (tipo === 'julgamento') qualificado = true;
    else if (tipo === 'legislativo' || tipo === 'noticia') {
      const norma = (tem(NORMA, t) && resultados.some((r) => NORMA_PUBLICADA.has(r))) || tem(NORMA_NOVA, t);
      const votacao = tem(VOTACAO_NO_PLENARIO, t) && !tem(COMISSAO, t);
      qualificado = norma || votacao;
    }
  }

  const numeros = t.match(/\d[\d.,]*/g) || [];
  const marcas = [...resultados, ...(NEGACAO.test(t) ? ['nao'] : []), ...numeros.map(soDigitos)].sort().join(' ');
  return { tipo, areas: areas.length ? areas : [AREA_GERAL.id], orgao, evento, fase, qualificado, marcas, termos: termosDe(artigo.titulo) };
}
