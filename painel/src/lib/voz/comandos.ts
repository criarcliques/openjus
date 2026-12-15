// Comando falado → o que fazer. Sem IA: compara a frase com os nomes das telas que a pessoa pode ver. O que não é
// pedido de abrir tela vira pergunta para o OpenJus IA. Função pura (testada em scripts/testar-voz.mjs).
export interface TelaDeVoz { id: string; rotulo: string }
export type Comando =
  | { tipo: 'abrir'; id: string; rotulo: string }
  | { tipo: 'escolher'; opcoes: TelaDeVoz[] }
  | { tipo: 'perguntar'; texto: string }
  | { tipo: 'vazio' };

// outros jeitos de chamar cada tela (além do nome do menu)
const APELIDOS: Record<string, string[]> = {
  inicio: ['inicio', 'tela inicial', 'pagina inicial', 'home'],
  ia: ['ia', 'inteligencia artificial', 'assistente de ia', 'chat da ia', 'chat com a ia'],
  whatsapp: ['conversas', 'zap', 'whats', 'atendimento', 'mensagens'],
  assistente: ['assistente do whatsapp', 'secretaria virtual'],
  prazos: ['prazos', 'prazo', 'pra fazer', 'para fazer', 'pendencias'],
  intimacoes: ['intimacao', 'publicacoes', 'publicacao', 'diario'],
  pecas: ['peca', 'modelos de peca', 'editor de pecas'],
  peticoes: ['peticao', 'peticionamento', 'protocolo'],
  creditos: ['precatorios', 'precatorio', 'rpv', 'creditos judiciais', 'creditos'],
  calculos: ['calculo', 'calculadora', 'calculos juridicos'],
  pdf: ['pdf', 'pdfs', 'ferramentas pdf'],
  'pdf-juntar': ['juntar pdf', 'unir pdf', 'mesclar pdf'],
  'pdf-dividir': ['dividir pdf', 'separar pdf'],
  'pdf-comprimir': ['comprimir pdf', 'reduzir pdf', 'diminuir pdf'],
  'pdf-senha': ['remover senha', 'tirar senha do pdf'],
  'pdf-proteger': ['proteger pdf', 'colocar senha no pdf'],
  'pdf-imagens': ['converter imagens', 'imagem em pdf', 'converter pdf'],
  'pdf-capa': ['gerar capa', 'capa'],
  'pdf-tipos': ['dividir por tipo', 'separar por tipo'],
  honorarios: ['honorarios', 'contratos', 'recebimentos', 'contratos de honorarios'],
  faturamento: ['faturamento', 'fatura'],
  caixa: ['caixa', 'fluxo de caixa'],
  raiox: ['raio x', 'raiox'],
  equipes: ['equipes', 'time'],
  equipe: ['pessoas', 'usuarios', 'acessos'],
  chat: ['chat', 'chat interno', 'bate papo'],
  configuracoes: ['configuracao', 'ajustes', 'preferencias', 'minha conta'],
  habilidades: ['habilidades', 'habilidade'],
  quadro: ['kanban', 'quadro de tarefas', 'tarefas'],
  agenda: ['calendario', 'compromissos'],
  clientes: ['cliente', 'carteira de clientes'],
  documentos: ['documento', 'arquivos'],
  assinaturas: ['assinatura', 'assinatura digital'],
  relatorios: ['relatorio'],
  previdenciario: ['previdencia', 'cnis', 'analise previdenciaria'],
  bomdia: ['bom dia', 'resumo do dia'],
};

// "abra", "vá para", "quero ver"... no começo da frase: é pedido de navegação
const VERBO = /^(?:por favor |openjus |oi openjus |ei openjus )*(?:abr[aei]r?|abre|ir|v[aá]|vai|vamos|mostr[ae]r?|me mostr[ae]|me lev[ae]|lev[ae] me|entr[ae]r?|acess[ae]r?|quero ver|quero abrir|quero ir|navegu?[ae]r?|volt[ae]r?)\b/;
const RECHEIO = /\b(?:por favor|pra mim|para mim|agora|a|o|as|os|de|da|do|das|dos|em|na|no|nas|nos|para|pra|pro|ao|aos|ate|tela|pagina|aba|area|modulo|funcao|ferramenta|parte|secao|menu|minha|meu|minhas|meus|la|ali)\b/g;

export const normalizar = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const semRecheio = (s: string) => s.replace(RECHEIO, ' ').replace(/\s+/g, ' ').trim();

/** Nomes pelos quais a tela atende: o do menu e os apelidos, já normalizados e sem palavras de recheio. */
function nomesDe(t: TelaDeVoz): string[] {
  return [...new Set([t.rotulo, ...(APELIDOS[t.id] || [])].map((n) => semRecheio(normalizar(n))).filter(Boolean))];
}

/** Telas que casam com o alvo, a melhor primeiro. 4 = nome exato; 3 = o nome começa pelo alvo; 2 = o alvo contém o nome inteiro (e sobra algo). */
function casar(alvo: string, telas: TelaDeVoz[]): Array<{ tela: TelaDeVoz; nota: number; tamanho: number }> {
  const palavras = ` ${alvo} `;
  const achados: Array<{ tela: TelaDeVoz; nota: number; tamanho: number }> = [];
  for (const tela of telas) {
    let melhor = { nota: 0, tamanho: 0 };
    for (const nome of nomesDe(tela)) {
      const nota = nome === alvo ? 4 : alvo.length >= 4 && ` ${nome} `.startsWith(` ${alvo} `) ? 3 : palavras.includes(` ${nome} `) ? 2 : 0;
      // começo de nome não desempata por tamanho: "abrir relatório" com dois relatórios é escolha da pessoa
      const tamanho = nota === 3 ? 0 : nome.length;
      if (nota > melhor.nota || (nota === melhor.nota && nota > 0 && tamanho > melhor.tamanho)) melhor = { nota, tamanho };
    }
    if (melhor.nota) achados.push({ tela, ...melhor });
  }
  return achados.sort((a, b) => b.nota - a.nota || b.tamanho - a.tamanho);
}

export function interpretar(frase: string, telas: TelaDeVoz[]): Comando {
  const texto = frase.replace(/\s+/g, ' ').trim();
  const limpo = normalizar(texto);
  if (!limpo) return { tipo: 'vazio' };
  const verbo = VERBO.exec(limpo);
  const alvo = semRecheio(verbo ? limpo.slice(verbo[0].length) : limpo);
  if (!alvo) return { tipo: 'perguntar', texto };
  const achados = casar(alvo, telas);
  // sem verbo, só o nome exato da tela abre ("prazos"); frase solta que cita uma tela é pergunta ("quais prazos vencem")
  const validos = verbo ? achados : achados.filter((a) => a.nota === 4);
  if (!validos.length) return { tipo: 'perguntar', texto };
  const topo = validos.filter((a) => a.nota === validos[0].nota && a.tamanho === validos[0].tamanho);
  // "abra o processo do João": cita a tela mas pede algo dentro dela; isso é com a IA
  if (validos[0].nota === 2 && sobra(alvo, validos[0].tela).split(' ').filter(Boolean).length >= 2) return { tipo: 'perguntar', texto };
  if (topo.length > 1) return { tipo: 'escolher', opcoes: topo.slice(0, 4).map((a) => a.tela) };
  return { tipo: 'abrir', id: topo[0].tela.id, rotulo: topo[0].tela.rotulo };
}

/** O que resta do alvo depois de tirar o nome da tela. */
function sobra(alvo: string, tela: TelaDeVoz): string {
  let menor = alvo;
  for (const nome of nomesDe(tela)) { const r = ` ${alvo} `.replace(` ${nome} `, ' ').trim(); if (r.length < menor.length) menor = r; }
  return menor;
}
