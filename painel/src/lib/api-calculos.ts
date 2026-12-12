// Cálculos jurídicos (etapa 1: atualização monetária e juros). O motor roda na API (api/src/calculo).
import { api } from './api';

export type Regime = 'civel' | 'fazenda' | 'trabalhista' | 'tributario';
export type IndiceCorrecao = 'ipca' | 'inpc' | 'ipca_e' | 'igpm' | 'nenhum';

export interface ParcelaEntrada { data: string; valor_centavos: number; descricao?: string | null }
export interface PagamentoEntrada { data: string; valor_centavos: number }

export interface EntradaAtualizacao {
  regime: Regime;
  data_final: string;
  parcelas: ParcelaEntrada[];
  pagamentos?: PagamentoEntrada[];
  /** citação ou evento a partir do qual correm os juros de mora (vazio = desde a data de cada parcela) */
  data_juros?: string | null;
  honorarios_pct?: string | null;
  multa_523?: boolean;
  honorarios_523?: boolean;
  selic_convencao?: 'pro_rata' | 'receita';
  // cível
  criterio?: 'selic' | 'indice_juros' | 'convencionado';
  indice?: IndiceCorrecao;
  juros_am?: string;
  // Fazenda Pública
  natureza?: 'previdenciaria' | 'servidor';
  selic_base?: 'principal' | 'consolidado';
  pos_ec136?: 'selic' | 'ipca_2';
  // trabalhista
  data_ajuizamento?: string;
}

export interface LinhaMemoria {
  de: string; ate: string; fase: string; rotulo: string;
  correcao: { serie: string; nome: string; fator: string } | null;
  juros: { nome: string; taxa_pct: string; base: string } | null;
  principal_centavos: number; juros_trecho_centavos: number; juros_acumulado_centavos: number;
  teto_selic?: boolean;
  detalhe?: Array<{ mes: string; tipo: 'correcao' | 'juros'; serie: string; pct: string; dias?: number; dias_no_mes?: number; nota?: string }>;
}
export interface ParcelaResultado {
  descricao: string | null; data: string; juros_desde: string;
  valor_centavos: number; principal_centavos: number; juros_centavos: number; total_centavos: number;
  linhas: LinhaMemoria[];
}
export interface EventoPagamento {
  tipo: 'pagamento'; data: string; valor_centavos: number; devido_antes_centavos: number;
  abatido_juros_centavos: number; abatido_principal_centavos: number; saldo_depois_centavos: number; excedente_centavos: number;
}
export interface ResultadoAtualizacao {
  versao_motor: string; regime: Regime; regime_nome: string; data_final: string;
  entrada: EntradaAtualizacao;
  parcelas: ParcelaResultado[];
  eventos: EventoPagamento[];
  totais: {
    original_centavos: number; principal_centavos: number; juros_centavos: number; pago_centavos: number; excedente_centavos: number;
    subtotal_centavos: number; honorarios_centavos: number; multa_523_centavos: number; honorarios_523_centavos: number; total_centavos: number;
  };
  fundamentos: Array<{ fase: string; rotulo: string; texto: string }>;
  indices_usados: Record<string, { nome: string; de: string; ate: string }>;
  avisos: string[];
  aviso?: string;
}

export type TipoCalculo = 'atualizacao' | 'previdenciario' | 'rescisao' | 'alimentos' | 'bancario';
export interface CalculoResumo {
  id: number; tipo: TipoCalculo; titulo: string; regime: string;
  cliente_id: number | null; cliente_nome: string | null; processo_id: number | null; numero_cnj: string | null;
  total_centavos: number; data_final: string; estado: 'a_conferir' | 'conferido'; conferido_em: string | null; conferido_por_nome: string | null;
  criado_por_nome: string | null; criado_em: string; atualizado_em: string;
}
export interface Calculo extends CalculoResumo { entrada: EntradaAtualizacao; resultado: ResultadoAtualizacao; aviso: string }

// ---------- calculadoras "em quadro" (aposentadoria, rescisão, alimentos, bancário) ----------
export type Celula = string | { c: number };
export interface CampoCalculo {
  grupo: string; id: string; rotulo: string;
  tipo: 'data' | 'mes' | 'dinheiro' | 'numero' | 'percentual' | 'texto' | 'opcao' | 'sim_nao' | 'lista';
  padrao?: string | boolean; obrigatorio?: boolean; ajuda?: string; numero?: boolean; minimo?: number;
  opcoes?: Array<{ id: string; nome: string }>;
  se?: { campo: string; em: string[] };
  colunas?: Array<Omit<CampoCalculo, 'grupo'>>;
}
export interface TipoCatalogo { id: Exclude<TipoCalculo, 'atualizacao'>; nome: string; resumo: string; campos: CampoCalculo[] }
export interface ResultadoQuadro {
  versao_motor: string; tipo: string; subtipo: string; entrada: Record<string, unknown>; data_final: string; total_centavos: number;
  destaque: { rotulo: string; centavos?: number; texto?: string };
  resumo: Array<{ rotulo: string; centavos?: number; texto?: string }>;
  tabelas: Array<{ titulo: string; colunas: string[]; linhas: Celula[][] }>;
  avisos: string[];
  fundamentos: Array<{ rotulo: string; texto: string }>;
  aviso?: string;
}
export interface CalculoQuadro extends CalculoResumo { entrada: Record<string, unknown>; resultado: ResultadoQuadro; aviso: string }
export interface DadosSalvar { titulo: string; cliente_id: number | null; processo_id: number | null; entrada: unknown; tipo?: TipoCalculo }

export interface SerieIndice {
  serie: string; nome: string; fonte: string; primeiro: string | null; ultimo: string | null; meses: number;
  sincronizado_em: string | null; tentativa_em: string | null; erro: string | null;
}

export const calculosApi = {
  listar: () => api<{ calculos: CalculoResumo[]; regimes: Record<Regime, string>; versao_motor: string }>('/api/calculos'),
  ler: (id: number) => api<{ calculo: Calculo }>(`/api/calculos/${id}`),
  simular: (entrada: EntradaAtualizacao, signal?: AbortSignal) =>
    api<{ resultado: ResultadoAtualizacao }>('/api/calculos/atualizacao/simular', { method: 'POST', body: { entrada }, signal }),
  criar: (dados: DadosSalvar) => api<{ calculo: Calculo }>('/api/calculos', { method: 'POST', body: dados }),
  salvar: (id: number, dados: DadosSalvar) => api<{ calculo: Calculo }>(`/api/calculos/${id}`, { method: 'PUT', body: dados }),
  tipos: () => api<{ tipos: TipoCatalogo[] }>('/api/calculos/tipos'),
  simularQuadro: (tipo: string, entrada: unknown, signal?: AbortSignal) =>
    api<{ resultado: ResultadoQuadro }>(`/api/calculos/${tipo}/simular`, { method: 'POST', body: { entrada }, signal }),
  processos: () => api<{ processos: Array<{ id: number; numero_cnj: string; classe?: string | null }> }>('/api/processos'),
  conferir: (id: number, conferido: boolean) => api<{ calculo: Calculo }>(`/api/calculos/${id}/conferir`, { method: 'POST', body: { conferido } }),
  apagar: (id: number) => api<{ ok: true }>(`/api/calculos/${id}`, { method: 'DELETE', body: {} }),
  indices: () => api<{ sincronizando: boolean; series: SerieIndice[] }>('/api/calculos/indices'),
  sincronizar: () => api<{ iniciada: boolean }>('/api/calculos/indices/sincronizar', { method: 'POST', body: {} }),
  clientes: () => api<{ clientes: Array<{ id: number; nome: string; cpf_cnpj: string | null }> }>('/api/clientes'),
};

export const NOME_TIPO: Record<TipoCalculo, string> = {
  atualizacao: 'Atualização', previdenciario: 'Aposentadoria', rescisao: 'Rescisão', alimentos: 'Alimentos', bancario: 'Revisional',
};
export const NOME_REGIME: Record<Regime, string> = {
  civel: 'Cível', fazenda: 'Fazenda Pública', trabalhista: 'Trabalhista', tributario: 'Indébito tributário',
};
