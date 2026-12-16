// OpenJus · Notícias jurídicas: cadastro dos canais (um canal = um endereço de RSS de um veículo).
//
// O cadastro fica no código, não no banco: endereço, domínios e regras de cada canal são revisados em PR, como o resto.
// O banco (noticias_canais) guarda só o que muda a cada coleta. Ficha de homologação de cada canal: docs/noticias.md.
//
// Campos:
//   id             identificador curto (vira chave no banco e opção do comando de coleta)
//   veiculo        quem publica. Dois canais do mesmo veículo dividem as matérias (não duplicam)
//   url            endereço do RSS. Sempre https, sempre fixo: a coleta nunca consulta endereço vindo de fora
//   dominios       hosts aceitos na consulta e em cada redirecionamento
//   dominiosLinks  hosts aceitos no link das matérias (link para outro lugar é descartado)
//   hostCanonico   { 'www.exemplo.com': 'exemplo.com' }: o mesmo artigo não entra duas vezes por causa do "www"
//   intervaloMin   espera mínima entre duas consultas (respeita o cache que o veículo anuncia)
//   retencaoDias   por quanto tempo a manchete fica guardada (padrão: RETENCAO_DIAS)
//   data           como ler a data de publicação (src/noticias/normalizar.js, lerData):
//                    { formato: 'rfc822' }                    data com fuso, como o RSS manda (padrão)
//                    { formato: 'rfc822', gmtEh: '<fuso>' }   o canal escreve "GMT" mas o relógio é o do fuso informado
//                    { formato: 'stj', fuso: '<fuso>' }       "Qua, dez 16 2026 15:49:00", sem fuso
//   idExterno      (item) => identificador estável da matéria no veículo, ou null
//   padrao         true = ligado em toda instalação. false = só liga com NOTICIAS_CANAIS (ver "autorizacao")
//   autorizacao    texto: o que precisa estar combinado com o veículo antes de ligar o canal
export const RETENCAO_DIAS = 30;
const BRASILIA = 'America/Sao_Paulo';

const numeroNo = (texto, regex) => (String(texto || '').match(regex) || [])[1] || null;

// orgao: o veículo é o canal oficial deste órgão (a notícia dele sobre um ato próprio é a fonte primária do ato).
// site: página inicial, para o atalho "Consultar portais" enquanto o veículo não está integrado.
export const VEICULOS = {
  stj: { nome: 'STJ', orgao: 'stj', site: 'https://www.stj.jus.br/' },
  camara: { nome: 'Agência Câmara', orgao: 'camara', site: 'https://www.camara.leg.br/noticias' },
  migalhas: { nome: 'Migalhas', site: 'https://www.migalhas.com.br/' },
  conjur: { nome: 'ConJur', site: 'https://www.conjur.com.br/' },
};

export const CANAIS = [
  {
    id: 'stj',
    veiculo: 'stj',
    nome: 'STJ · Notícias',
    url: 'https://res.stj.jus.br/hrestp-c-portalp/RSS.xml',
    dominios: ['res.stj.jus.br'],
    dominiosLinks: ['www.stj.jus.br'],
    intervaloMin: 15,
    // a data vem por extenso e sem fuso; o portal é de Brasília
    data: { formato: 'stj', fuso: BRASILIA },
    // o guid do canal é o próprio endereço da matéria (com o título dentro): não serve de identificador estável
    idExterno: () => null,
    padrao: true,
  },
  {
    id: 'camara-direito-justica',
    veiculo: 'camara',
    nome: 'Agência Câmara · Direito e Justiça',
    url: 'https://www.camara.leg.br/noticias/rss/dinamico/DIREITO-E-JUSTICA',
    dominios: ['www.camara.leg.br'],
    dominiosLinks: ['www.camara.leg.br'],
    intervaloMin: 15,
    data: { formato: 'rfc822' },
    // .../noticias/1330446-comissao-aprova-...: o número não muda quando o título (e o endereço) é corrigido
    idExterno: (item) => numeroNo(item.link, /\/noticias\/(\d{3,12})-/),
    padrao: true,
  },
  {
    id: 'camara-trabalho-previdencia',
    veiculo: 'camara',
    nome: 'Agência Câmara · Trabalho e Previdência',
    url: 'https://www.camara.leg.br/noticias/rss/dinamico/TRABALHO-E-PREVIDENCIA',
    dominios: ['www.camara.leg.br'],
    dominiosLinks: ['www.camara.leg.br'],
    intervaloMin: 15,
    data: { formato: 'rfc822' },
    idExterno: (item) => numeroNo(item.link, /\/noticias\/(\d{3,12})-/),
    padrao: true,
  },
  {
    id: 'migalhas',
    veiculo: 'migalhas',
    nome: 'Migalhas',
    url: 'https://www.migalhas.com.br/rss/rss.xml',
    dominios: ['www.migalhas.com.br'],
    dominiosLinks: ['www.migalhas.com.br'],
    intervaloMin: 15,
    // o canal escreve "GMT", mas o relógio é o de Brasília (conferido com a página da matéria em 16/12/2026)
    data: { formato: 'rfc822', gmtEh: BRASILIA },
    idExterno: (item) => numeroNo(item.guid, /^migalhas-(\d{3,12})$/),
    padrao: false,
    autorizacao: 'Os termos de uso do portal não autorizam reproduzir o conteúdo sem pedido à redação. Ligue só com a autorização por escrito para exibir título, data e link.',
  },
  {
    id: 'conjur',
    veiculo: 'conjur',
    nome: 'ConJur',
    url: 'https://conjur.com.br/feed/',
    dominios: ['conjur.com.br', 'www.conjur.com.br'],
    dominiosLinks: ['conjur.com.br', 'www.conjur.com.br'],
    hostCanonico: { 'www.conjur.com.br': 'conjur.com.br' },
    intervaloMin: 20, // o canal anuncia cache de 20 minutos
    data: { formato: 'rfc822' },
    idExterno: (item) => numeroNo(item.guid, /[?&]p=(\d{3,12})$/),
    padrao: false,
    autorizacao: 'Falta confirmar com o veículo o canal, as condições de uso no painel e os campos permitidos.',
  },
];

const PELO_ID = new Map(CANAIS.map((c) => [c.id, c]));
export const canalPorId = (id) => PELO_ID.get(id) || null;

/**
 * Canais ligados nesta instalação. Sem NOTICIAS_CANAIS, os de `padrao: true`. Com NOTICIAS_CANAIS (ids separados por
 * vírgula), exatamente os listados: é assim que se liga um canal que depende de autorização e que se desliga um padrão.
 */
export function canaisLigados(env = process.env) {
  const bruto = String(env.NOTICIAS_CANAIS ?? '').trim();
  if (!bruto) return CANAIS.filter((c) => c.padrao);
  const pedidos = bruto.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const desconhecidos = pedidos.filter((id) => !PELO_ID.has(id));
  if (desconhecidos.length) console.warn(`Notícias: canal desconhecido em NOTICIAS_CANAIS: ${desconhecidos.join(', ')}`);
  return CANAIS.filter((c) => pedidos.includes(c.id));
}

/**
 * O bloco de notícias aparece no painel deste escritório? Controle independente da coleta e dos canais:
 *   NOTICIAS_PAINEL vazio       ninguém vê (as rotas respondem 403 e o painel nem chama)
 *   NOTICIAS_PAINEL=todos       todo escritório vê
 *   NOTICIAS_PAINEL=12,40       só os escritórios piloto (ids das contas; "1" é a conta 1, não "ligado")
 */
export function noticiasNoPainel(contaId, env = process.env) {
  const v = String(env.NOTICIAS_PAINEL ?? '').trim().toLowerCase();
  if (!v) return false;
  if (v === 'todos') return true;
  return v.split(',').map((x) => x.trim()).includes(String(contaId));
}

export const retencaoDoVeiculo = (veiculo, canais = CANAIS) => {
  const dias = canais.filter((c) => c.veiculo === veiculo).map((c) => c.retencaoDias).filter((n) => Number.isInteger(n) && n > 0);
  return Math.min(RETENCAO_DIAS, ...dias);
};
