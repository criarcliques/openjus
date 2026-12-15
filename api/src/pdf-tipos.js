// Ferramentas de PDF: "Dividir por tipo". O PDF nunca chega aqui: o painel lê o texto de cada página no navegador
// (camada de texto ou OCR) e manda só o começo de cada página. Esta rota devolve onde cada documento começa e termina
// e que tipo ele é (procuração, identidade, comprovante de residência...), para o painel cortar o arquivo.
//
// Duas camadas, na ordem:
//   1. regras por palavras-chave (sempre rodam, sem IA, sem custo): já resolvem o pacote comum de documentos de cliente;
//   2. a IA do escritório (Ajustes do WhatsApp), se houver uma pronta, revisa a separação. Antes de o texto sair, os
//      dados pessoais viram marcadores (src/sigilo.js). A resposta só é aceita se cobrir todas as páginas, em ordem,
//      sem buraco nem sobreposição, e só com tipos do catálogo; fora disso valem as regras.
// Nada é guardado: nem o texto, nem o resultado.
import { falha, depoisDaConexao } from './http.js';
import { excedeu } from './auth.js';
import { gerarTexto, lerIa, apresentarIa, PROVEDORES } from './ia.js';
import { ocultar, novoMapa } from './sigilo.js';

export const MAX_PAGINAS = 500;
export const MAX_TRECHO = 700; // caracteres por página que o painel pode mandar
const MAX_PAGINAS_IA = 80; // acima disso o pedido não cabe com folga num modelo local: ficam as regras
const LIMIAR = 2;

// Padrões sobre o texto já normalizado (minúsculas, sem acento). "forte" é título ou marca inconfundível do
// documento; "fraco" é vocabulário que só reforça. titulado: documento que começa com um título na primeira página
// (dois seguidos do mesmo tipo são dois documentos); os demais (frente e verso de RG, folhas do CNIS) ficam juntos.
// A ordem desempata: o mais específico vem antes do genérico. generico: só vale quando nenhum tipo específico teve
// título reconhecido (um contrato de honorários também tem "contratante" e "cláusula primeira").
export const TIPOS = [
  { id: 'substabelecimento', rotulo: 'Substabelecimento', titulado: true, forte: [/\bsubstabelec(imento|o)\b/], fraco: [/\bsubstabelecid[oa]\b/, /reserva de (iguais )?poderes/] },
  { id: 'procuracao', rotulo: 'Procuração', titulado: true, forte: [/\bprocuracao\b/, /\binstrumento (particular|publico) de mandato\b/], fraco: [/\boutorgante/, /\boutorgad[oa]/, /ad judicia/, /foro em geral/] },
  { id: 'contrato_honorarios', rotulo: 'Contrato de honorários', titulado: true, forte: [/contrato de (prestacao de servicos advocaticios|honorarios)/, /prestacao de servicos (juridicos|de advocacia)/], fraco: [/honorarios (advocaticios|contratuais)/, /\bcontratante\b/, /\bcontratad[oa]\b/] },
  { id: 'declaracao_hipossuficiencia', rotulo: 'Declaração de hipossuficiência', titulado: true, forte: [/declaracao de (hipossuficiencia|pobreza|insuficiencia)/], fraco: [/justica gratuita/, /gratuidade d[ae] justica/, /sem prejuizo do (proprio )?sustento/] },
  { id: 'cnis', rotulo: 'CNIS', forte: [/cadastro nacional de informacoes sociais/, /extrato previdenciario/], fraco: [/\bcnis\b/, /relacoes previdenciarias/, /\bnit\b/] },
  { id: 'ctps', rotulo: 'Carteira de trabalho', forte: [/carteira de trabalho/, /\bctps\b/], fraco: [/contrato de trabalho/, /previdencia social/, /anotacoes gerais/] },
  { id: 'identidade', rotulo: 'Documento de identidade (RG ou CNH)', forte: [/carteira de identidade/, /carteira nacional de habilitacao/, /registro geral/, /cedula de identidade/, /carteira de identidade nacional/],
    fraco: [/secretaria d[ae] seguranca publica/, /\bssp\b/, /\b(denatran|senatran|detran)\b/, /valida em todo o territorio nacional/, /\bfiliacao\b/, /\bnaturalidade\b/, /instituto de identificacao/] },
  { id: 'cpf', rotulo: 'CPF', forte: [/comprovante de (inscricao|situacao cadastral) no cpf/, /cadastro de pessoas fisicas/], fraco: [/situacao cadastral/, /receita federal/] },
  { id: 'certidao_civil', rotulo: 'Certidão de nascimento, casamento ou óbito', titulado: true, forte: [/certidao de (nascimento|casamento|obito)/], fraco: [/registro civil/, /oficial de registro/, /\bmatricula\b/] },
  { id: 'comprovante_residencia', rotulo: 'Comprovante de residência', forte: [/comprovante de (residencia|endereco)/, /declaracao de residencia/, /conta de (luz|energia|agua|telefone|gas)/, /unidade consumidora/, /nota fiscal ?\/? ?conta de energia/],
    fraco: [/\bkwh\b/, /\b(neoenergia|celpe|enel|cemig|copel|light|equatorial|coelba|cosern|cpfl|energisa|sabesp|compesa|cedae|sanepar|embasa|copasa|caesb|comgas)\b/, /fatura/, /leitura (atual|anterior)/, /consumo/, /vencimento/] },
  { id: 'holerite', rotulo: 'Holerite ou contracheque', forte: [/demonstrativo de pagamento/, /recibo de pagamento de salario/, /\b(contracheque|holerite)\b/], fraco: [/salario base/, /total de (vencimentos|descontos)/, /\bfgts\b/, /liquido a receber/] },
  { id: 'imposto_renda', rotulo: 'Declaração de imposto de renda', forte: [/declaracao de ajuste anual/, /imposto sobre a renda/], fraco: [/\birpf\b/, /rendimentos tributaveis/, /exercicio \d{4}/] },
  { id: 'extrato_bancario', rotulo: 'Extrato bancário', forte: [/extrato (de conta|bancario|consolidado|para simples conferencia)/, /extrato de (movimentacao|conta corrente|poupanca)/], fraco: [/saldo (anterior|disponivel|do dia)/, /\bagencia\b/, /lancamentos/] },
  { id: 'comprovante_pagamento', rotulo: 'Comprovante de pagamento ou guia', forte: [/comprovante de (pagamento|transferencia|pix|deposito)/, /guia de recolhimento/, /documento de arrecadacao/], fraco: [/\b(gru|darf|dae|gps)\b/, /autenticacao (mecanica|bancaria)/, /custas/] },
  { id: 'laudo_medico', rotulo: 'Laudo, atestado ou exame médico', titulado: true, forte: [/(laudo|atestado|relatorio) (medico|pericial|psicologico)/, /receituario/, /resultado de exame/], fraco: [/\bcrm\b/, /\bcid\b/, /\bpaciente\b/, /diagnostico/] },
  { id: 'precatorio', rotulo: 'Ofício requisitório, precatório ou RPV', titulado: true, forte: [/oficio requisitorio/, /requisicao de (pagamento|pequeno valor)/, /\bprecatorio\b/], fraco: [/\brpv\b/, /ente devedor/, /natureza (alimentar|comum)/] },
  { id: 'calculo', rotulo: 'Memória de cálculo', titulado: true, forte: [/(memoria|planilha|demonstrativo) de (calculo|debito)/], fraco: [/correcao monetaria/, /juros de mora/, /valor atualizado/] },
  { id: 'decisao', rotulo: 'Sentença, decisão ou acórdão', titulado: true, forte: [/^.{0,400}\b(sentenca|acordao|decisao interlocutoria|despacho)\b/, /julgo (parcialmente )?(im)?procedente/], fraco: [/\bdispositivo\b/, /publique-se/, /intimem-se/, /\brelator\b/, /vistos/] },
  { id: 'certidao', rotulo: 'Certidão', titulado: true, forte: [/certidao (negativa|positiva|de transito em julgado|de objeto e pe|de inteiro teor|de distribuicao)/], fraco: [/\bcertifico\b/, /\bdou fe\b/] },
  { id: 'peticao', rotulo: 'Petição', titulado: true, forte: [/excelentissim[oa]/, /\bexm[oa]\.? ?s(enho)?r/], fraco: [/vem,? respeitosamente/, /nestes termos/, /pede deferimento/, /dos fatos/, /do direito/, /dos pedidos/] },
  { id: 'contrato', rotulo: 'Contrato', titulado: true, generico: true, forte: [/^.{0,300}\bcontrato\b/, /instrumento particular de/], fraco: [/clausula (primeira|1)/, /\bcontratante\b/, /\bcontratad[oa]\b/, /\blocador\b/, /\blocatari[oa]\b/, /as partes/] },
];
export const OUTRO = { id: 'outro', rotulo: 'Outro documento' };
const POR_ID = new Map([...TIPOS, OUTRO].map((t) => [t.id, t]));
export const catalogo = () => [...TIPOS, OUTRO].map(({ id, rotulo }) => ({ id, rotulo }));

export const normalizar = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Tipo de UMA página pelas palavras-chave: { tipo, inicia } (tipo null = não deu para saber). */
export function tipoDaPagina(textoBruto) {
  const t = normalizar(textoBruto);
  if (t.length < 12) return { tipo: null, inicia: false };
  const topo = t.slice(0, 260);
  const candidatos = [];
  for (const tipo of TIPOS) {
    let pontos = 0;
    let inicia = false;
    let titulo = false;
    for (const re of tipo.forte) {
      if (re.test(topo)) { pontos += 3; inicia = true; titulo = true; } else if (re.test(t)) { pontos += 2; titulo = true; }
    }
    for (const re of tipo.fraco) if (re.test(t)) pontos += 1;
    if (pontos >= LIMIAR) candidatos.push({ tipo: tipo.id, pontos, inicia, titulo, generico: !!tipo.generico });
  }
  const especificos = candidatos.filter((c) => c.titulo && !c.generico);
  const melhor = (especificos.length ? especificos : candidatos).reduce((a, c) => (!a || c.pontos > a.pontos ? c : a), null);
  return melhor ? { tipo: melhor.tipo, inicia: melhor.inicia } : { tipo: null, inicia: false };
}

/** Junta as páginas em documentos. Página sem tipo continua o documento anterior (2ª folha de um contrato). */
export function agrupar(porPagina) {
  const docs = [];
  porPagina.forEach((p, i) => {
    const n = i + 1;
    const atual = docs.at(-1);
    if (!p.tipo) {
      if (atual) atual.pagina_fim = n; else docs.push({ tipo: OUTRO.id, pagina_inicio: n, pagina_fim: n });
      return;
    }
    const mesmo = atual && atual.tipo === p.tipo;
    if (mesmo && !(p.inicia && POR_ID.get(p.tipo).titulado)) { atual.pagina_fim = n; return; }
    docs.push({ tipo: p.tipo, pagina_inicio: n, pagina_fim: n });
  });
  return docs;
}

export const separarPorRegras = (textos) => agrupar(textos.map(tipoDaPagina));

/** nome de arquivo de cada documento: 01_procuracao.pdf, 02_identidade.pdf, 03_identidade_2.pdf */
export function nomear(docs) {
  const vistos = {};
  const largura = String(docs.length).length < 2 ? 2 : String(docs.length).length;
  return docs.map((d, i) => {
    const tipo = POR_ID.has(d.tipo) ? d.tipo : OUTRO.id;
    vistos[tipo] = (vistos[tipo] || 0) + 1;
    const sufixo = vistos[tipo] > 1 ? `_${vistos[tipo]}` : '';
    return { tipo, rotulo: POR_ID.get(tipo).rotulo, nome_arquivo: `${String(i + 1).padStart(largura, '0')}_${tipo}${sufixo}.pdf`, pagina_inicio: d.pagina_inicio, pagina_fim: d.pagina_fim };
  });
}

// ---------- IA ----------
export const SISTEMA_SEPARAR = [
  'Você separa um PDF de um escritório de advocacia brasileiro nos documentos que ele contém.',
  'Recebe o começo do texto de cada página e uma separação sugerida por palavras-chave. Corrija a sugestão só onde ela estiver claramente errada.',
  'Responda APENAS com JSON, sem comentário, no formato {"documentos":[{"tipo":"<id>","pagina_inicio":1,"pagina_fim":2}]}.',
  'Regras: use somente os ids da lista de tipos; cubra todas as páginas, da primeira à última, em ordem, sem pular e sem repetir página;',
  'páginas seguidas do mesmo documento ficam no mesmo item; quando não der para saber, use "outro".',
  'Marcadores como [CPF_1] ou [RG_1] são dados pessoais ocultados: ignore-os.',
].join(' ');

/** Lê a resposta da IA. Devolve a lista só se ela for uma partição exata de 1..total com tipos do catálogo; senão null. */
export function interpretarSeparacao(bruto, total) {
  const s = String(bruto || '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  let obj;
  try { obj = JSON.parse(s.slice(a, b + 1)); } catch { return null; }
  const lista = obj?.documentos;
  if (!Array.isArray(lista) || !lista.length || lista.length > total) return null;
  const docs = [];
  let esperado = 1;
  for (const d of lista) {
    const ini = Number(d?.pagina_inicio);
    const fim = Number(d?.pagina_fim);
    if (!Number.isInteger(ini) || !Number.isInteger(fim) || ini !== esperado || fim < ini || fim > total) return null;
    docs.push({ tipo: POR_ID.has(d.tipo) ? d.tipo : OUTRO.id, pagina_inicio: ini, pagina_fim: fim });
    esperado = fim + 1;
  }
  return esperado === total + 1 ? docs : null;
}

function pedido(textos, sugestao) {
  const trecho = textos.length > 40 ? 220 : 360;
  const mapa = novoMapa();
  const paginas = textos.map((t, i) => `[${i + 1}] ${ocultar(String(t || '').replace(/\s+/g, ' ').trim().slice(0, trecho), mapa) || '(sem texto)'}`);
  return [
    `Tipos: ${[...TIPOS, OUTRO].map((t) => `${t.id} (${t.rotulo})`).join('; ')}.`,
    `Total de páginas: ${textos.length}.`,
    `Sugestão por palavras-chave: ${JSON.stringify(sugestao.map(({ tipo, pagina_inicio, pagina_fim }) => ({ tipo, pagina_inicio, pagina_fim })))}`,
    'Páginas:', ...paginas,
  ].join('\n');
}

/** Separa o PDF em documentos. `textos`: o começo do texto de cada página, na ordem. */
export async function separarDocumentos(textos, { cfg = null, fetchFn, gerar = gerarTexto } = {}) {
  const regras = separarPorRegras(textos);
  let docs = regras;
  let origem = 'regras';
  const temIa = cfg && cfg.provedor !== 'nenhum';
  if (temIa && textos.length <= MAX_PAGINAS_IA && textos.some((t) => String(t || '').trim().length >= 12)) {
    const bruto = await gerar({ sistema: SISTEMA_SEPARAR, usuario: pedido(textos, regras) }, { fetchFn, cfg });
    const daIa = interpretarSeparacao(bruto, textos.length);
    if (daIa) { docs = daIa; origem = 'ia'; }
  }
  return { documentos: nomear(docs), origem, paginas: textos.length, sem_texto: textos.filter((t) => String(t || '').trim().length < 12).length };
}

// ---------- rotas ----------
export async function rotasPdf(req, caminho, corpo, u) {
  if (!caminho.startsWith('/api/pdf')) return null;
  const m = req.method;

  // o que a tela precisa para explicar como a separação será feita (com IA local, na nuvem ou só por regras)
  if (caminho === '/api/pdf/tipos' && m === 'GET') {
    const ia = apresentarIa(await lerIa());
    return [200, { tipos: catalogo(), max_paginas: MAX_PAGINAS, max_paginas_ia: MAX_PAGINAS_IA, max_trecho: MAX_TRECHO,
      ia: { ligada: ia.provedor !== 'nenhum' && ia.pronta, provedor: ia.provedor, nome: PROVEDORES[ia.provedor]?.nome || ia.provedor, nuvem: ia.nuvem } }];
  }

  if (caminho === '/api/pdf/classificar' && m === 'POST') {
    const paginas = corpo?.paginas;
    if (!Array.isArray(paginas) || !paginas.length) falha(400, 'Envie o texto das páginas do PDF.');
    if (paginas.length > MAX_PAGINAS) falha(400, `O PDF passa de ${MAX_PAGINAS} páginas. Divida o arquivo antes.`);
    const textos = paginas.map((p) => {
      if (p !== null && typeof p !== 'string') falha(400, 'O texto de cada página precisa ser texto.');
      return String(p || '').slice(0, MAX_TRECHO);
    });
    const cfg = corpo.sem_ia === true ? null : await lerIa();
    let pronta = cfg && apresentarIa(cfg).pronta ? cfg : null;
    // a revisão pela IA pode levar um minuto: em rajada, cai para as regras (que respondem na hora) em vez de enfileirar a IA
    if (pronta && excedeu(`pdf-ia:${u.conta_id}:${u.id}`, 6, 1)) pronta = null;
    // só texto e IA daqui em diante: a espera acontece sem segurar a conexão do banco
    return depoisDaConexao(async () => [200, await separarDocumentos(textos, { cfg: pronta })]);
  }
  return null;
}
