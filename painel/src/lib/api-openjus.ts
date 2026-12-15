// OpenJus: quadro de tarefas, link do processo, assinatura eletrônica, automação de publicações e cofre.
import { api } from './api';

// ---------- quadro (kanban) ----------
export type Etapa = 'a_fazer' | 'fazendo' | 'aguardando' | 'feito';
export interface CartaoTarefa {
  id: number; titulo: string; descricao: string | null; vencimento: string | null; etapa: Etapa; ordem: number;
  situacao: 'aberta' | 'concluida' | 'cancelada'; origem: 'manual' | 'automacao'; intimacao_id: number | null;
  responsavel_id: number | null; responsavel_nome: string | null; cliente_id: number | null; cliente_nome: string | null;
  processo_id: number | null; numero_cnj: string | null; concluida_em: string | null; criado_em: string;
}
export interface ColunaQuadro { id: Etapa; nome: string; tarefas: CartaoTarefa[] }
export const quadroApi = {
  ler: (de: 'eu' | 'todos') => api<{ colunas: ColunaQuadro[] }>(`/api/kanban?de=${de}`),
  mover: (id: number, etapa: Etapa, antesDe?: number | null) =>
    api<{ tarefa: CartaoTarefa }>(`/api/tarefas/${id}/mover`, { method: 'POST', body: { etapa, antes_de: antesDe ?? undefined } }),
  criar: (dados: { titulo: string; descricao?: string; vencimento?: string | null; responsavel_id?: number | null }) =>
    api<{ tarefa: CartaoTarefa }>('/api/tarefas', { method: 'POST', body: dados }),
  editar: (id: number, dados: Partial<{ titulo: string; descricao: string | null; vencimento: string | null; responsavel_id: number | null }>) =>
    api<{ tarefa: CartaoTarefa }>(`/api/tarefas/${id}`, { method: 'PATCH', body: dados }),
  cancelar: (id: number) => api<{ tarefa: CartaoTarefa }>(`/api/tarefas/${id}/cancelar`, { method: 'POST' }),
};

// ---------- link do processo ----------
export interface LinkProcesso {
  id: number; processo_id: number; cliente_id: number | null; cliente_nome: string | null; criado_em: string; criado_por_nome: string | null;
  expira_em: string | null; revogado_em: string | null; acessos: number; ultimo_acesso_em: string | null; relatorio_em: string | null;
  relatorio_fonte: 'ia' | 'modelo' | null; ativo: boolean;
}
export const linkProcessoApi = {
  listar: (processoId: number) => api<{ links: LinkProcesso[] }>(`/api/processos/${processoId}/links`),
  criar: (processoId: number, dados: { cliente_id?: number | null; validade_dias?: number; sem_validade?: boolean }) =>
    api<{ link: LinkProcesso; url: string; token: string; relatorio: string | null; relatorio_fonte: 'ia' | 'modelo' | null }>(`/api/processos/${processoId}/links`, { method: 'POST', body: dados }),
  revogar: (processoId: number, id: number) => api<{ ok: true }>(`/api/processos/${processoId}/links/${id}`, { method: 'DELETE' }),
};
export interface RelatorioPublico {
  /** só quando o link foi criado para um cliente que tem chave */
  chave_seguranca?: string | null;
  escritorio: string;
  processo: { numero_cnj: string; tribunal: string | null; classe: string | null; encerrado: boolean };
  relatorio: string | null; relatorio_fonte: string | null; atualizado_em: string | null;
  ultimos_passos: Array<{ data: string; texto: string }>; expira_em: string | null; aviso: string;
}

// ---------- assinatura eletrônica ----------
export type SituacaoEnvelope = 'aguardando' | 'concluido' | 'cancelado' | 'recusado';
export interface Signatario {
  id: number; nome: string; email: string | null; telefone: string | null; cpf: string | null; papel: string; ordem: number;
  situacao: 'pendente' | 'assinado' | 'recusado'; visualizado_em: string | null; assinado_em: string | null; recusa_motivo: string | null;
}
export interface EnvelopeResumo {
  id: number; titulo: string; situacao: SituacaoEnvelope; criado_em: string; concluido_em: string | null; cliente_id: number | null;
  cliente_nome: string | null; processo_id: number | null; numero_cnj: string | null; documento_id: number; documento_final_id: number | null;
  total: number; assinaram: number;
}
export interface Envelope extends Omit<EnvelopeResumo, 'total' | 'assinaram'> {
  mensagem: string | null; sha256: string; em_ordem: boolean; nome_arquivo: string; criado_por_nome: string | null; signatarios: Signatario[];
}
export interface LinkAssinatura { signatario_id: number; nome: string; telefone: string | null; url: string; token: string }
export interface EventoAssinatura { id: number; tipo: string; criado_em: string; ip: string | null; signatario_id: number | null; signatario_nome: string | null }
export const assinaturasApi = {
  listar: () => api<{ envelopes: EnvelopeResumo[] }>('/api/assinaturas'),
  detalhe: (id: number) => api<{ envelope: Envelope; eventos: EventoAssinatura[] }>(`/api/assinaturas/${id}`),
  criar: (dados: {
    titulo: string; mensagem?: string; cliente_id?: number | null; processo_id?: number | null; em_ordem?: boolean;
    documento_id?: number; arquivo?: { nome: string; base64: string };
    signatarios: Array<{ nome: string; email?: string; telefone?: string; cpf?: string; papel?: string }>;
  }) => api<{ envelope: Envelope; links: LinkAssinatura[] }>('/api/assinaturas', { method: 'POST', body: dados }),
  cancelar: (id: number) => api<{ envelope: Envelope }>(`/api/assinaturas/${id}/cancelar`, { method: 'POST' }),
  novoLink: (id: number, signatarioId: number) => api<{ link: LinkAssinatura }>(`/api/assinaturas/${id}/signatarios/${signatarioId}/novo-link`, { method: 'POST' }),
};
export interface AssinaturaPublica {
  escritorio: string; titulo: string; mensagem: string | null; situacao: SituacaoEnvelope; sha256: string;
  signatario: { nome: string; papel: string; situacao: 'pendente' | 'assinado' | 'recusado'; assinado_em: string | null };
  pode_assinar: boolean; aguardando_outros: boolean;
  pessoas: Array<{ nome: string; papel: string; situacao: string; voce: boolean }>;
}

// ---------- automação de publicações ----------
export interface ItemAutomacao {
  id: number; intimacao_id: number; prazo_id: number | null; tarefa_id: number | null; fonte: 'ia' | 'regras'; resultado: 'criado' | 'sem_prazo' | 'ignorado';
  criado_em: string; numero_cnj: string | null; sigla_tribunal: string | null; tipo_documento: string | null; vencimento: string | null;
  conferido_em: string | null; tarefa_titulo: string | null;
  decisao: { dias: number | null; dias_uteis: boolean | null; providencia: string | null; base: string | null; divergencia: string | null; urgente: boolean } | null;
}
export interface ConfigAutomacao { automacao_publicacoes: boolean; automacao_com_ia: boolean }
export const automacaoApi = {
  config: () => api<ConfigAutomacao>('/api/automacao/publicacoes/config'),
  salvar: (dados: Partial<ConfigAutomacao>) => api<ConfigAutomacao>('/api/automacao/publicacoes/config', { method: 'PUT', body: dados }),
  historico: () => api<{ itens: ItemAutomacao[] }>('/api/automacao/publicacoes?limite=100'),
  conferir: (prazoId: number) => api<{ prazo: { id: number; conferido_em: string } }>(`/api/prazos/${prazoId}/conferir`, { method: 'POST' }),
};

// ---------- cofre ----------
export interface ItemCofre {
  id: number; tipo: 'certificado' | 'totp'; nome: string; sistema: string | null; titular: string | null; documento: string | null;
  emissor: string | null; valido_de: string | null; valido_ate: string | null; impressao: string | null; criado_em: string;
  dias_para_vencer: number | null; ultimo_uso_em: string | null; usos_30d: number; pessoas?: Array<{ id: number; nome: string }>;
}
export interface UsoCofre { id: number; acao: string; sistema: string | null; ip: string | null; criado_em: string; usuario_id: number | null; usuario_nome: string | null }
export const cofreApi = {
  listar: () => api<{ pode_administrar: boolean; cofre_pronto: boolean; itens: ItemCofre[] }>('/api/cofre'),
  novoTotp: (dados: { nome: string; sistema?: string; titular?: string; semente: string; consentimento: boolean }) =>
    api<{ item: ItemCofre; conferir: { codigo: string; expira_em_s: number } | null }>('/api/cofre/totp', { method: 'POST', body: dados }),
  novoCertificado: (dados: { nome: string; sistema?: string; arquivo_base64: string; senha: string; consentimento: boolean }) =>
    api<{ item: ItemCofre }>('/api/cofre/certificados', { method: 'POST', body: dados }),
  codigo: (id: number) => api<{ codigo: string; expira_em_s: number }>(`/api/cofre/${id}/codigo`, { method: 'POST', body: { sistema: 'painel' } }),
  permissoes: (id: number, usuarios: number[]) => api<{ usuarios: number[] }>(`/api/cofre/${id}/permissoes`, { method: 'PUT', body: { usuarios } }),
  usos: (id: number) => api<{ usos: UsoCofre[] }>(`/api/cofre/${id}/usos`),
  baixar: (id: number) => api<{ nome_arquivo: string; arquivo_base64: string; senha: string }>(`/api/cofre/${id}/baixar`, { method: 'POST' }),
  apagar: (id: number) => api<{ ok: true }>(`/api/cofre/${id}`, { method: 'DELETE' }),
};

// ---------- utilidades ----------
export const arquivoParaBase64 = (f: File) => new Promise<string>((ok, erro) => {
  const l = new FileReader();
  l.onload = () => ok(String(l.result).replace(/^data:[^;]+;base64,/, ''));
  l.onerror = () => erro(new Error('Não foi possível ler o arquivo.'));
  l.readAsDataURL(f);
});
export async function copiar(texto: string) {
  try { await navigator.clipboard.writeText(texto); return true; } catch { return false; }
}
/** link do WhatsApp com a mensagem pronta (só dígitos; assume Brasil quando falta o DDI) */
export function linkWhatsapp(telefone: string | null | undefined, mensagem: string) {
  const d = String(telefone || '').replace(/\D/g, '');
  const numero = d.length >= 12 ? d : d.length >= 10 ? `55${d}` : '';
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensagem)}`;
}

// ---------- v2: funil de leads ----------
export type EtapaFunil = 'novo' | 'triagem' | 'qualificado' | 'reuniao' | 'equipe' | 'cliente' | 'perdido';
export interface CartaoLead {
  id: number; nome: string | null; telefone: string | null; email: string | null; origem: string; funil: EtapaFunil; funil_em: string; area: string | null;
  resumo: string | null; urgente: boolean | null; temperatura: string | null; motivo_perda: string | null; valor_estimado_centavos: number | null;
  campanha_nome: string | null; cliente_id: number | null; responsavel_id: number | null; responsavel_nome: string | null; ultima_entrada_em: string | null; criado_em: string;
}
export interface Funil {
  colunas: Array<{ id: EtapaFunil; nome: string; leads: CartaoLead[] }>;
  resumo: { entraram: number; fecharam: number; perdidos: number; conversao_pct: number | null };
  motivos_perda: Array<{ motivo: string; n: number }>; motivos_sugeridos: string[];
}
export const funilApi = {
  ler: (de: 'eu' | 'todos') => api<Funil>(`/api/funil?de=${de}`),
  mover: (id: number, etapa: EtapaFunil, extra: { antes_de?: number | null; motivo_perda?: string } = {}) =>
    api<{ lead: CartaoLead }>(`/api/leads/${id}/funil`, { method: 'POST', body: { etapa, ...extra } }),
  valor: (id: number, centavos: number | null) => api<{ lead: CartaoLead }>(`/api/leads/${id}/valor`, { method: 'PUT', body: { valor_estimado_centavos: centavos } }),
  criar: (dados: { nome: string; telefone?: string; email?: string }) => api<{ lead: CartaoLead }>('/api/leads', { method: 'POST', body: { ...dados, origem: 'outro' } }),
  virarCliente: (id: number) => api<unknown>(`/api/leads/${id}/cliente`, { method: 'POST', body: {} }),
};

// ---------- v2: importador ----------
export type TipoImportacao = 'clientes' | 'processos' | 'honorarios';
export interface AnaliseImportacao {
  tipo: TipoImportacao; arquivo: string; cabecalho: string[]; mapa: Record<string, number>; faltam: string[]; linhas: number; validas: number;
  erros: Array<{ linha: number; erro: string }>; total_erros: number; amostra: Array<Record<string, unknown>>;
}
export interface ResultadoImportacao { id: number; total: number; criados: number; atualizados: number; ignorados: number; clientes_criados?: number; erros: Array<{ linha: number; erro: string }>; total_erros: number }
export interface ImportacaoFeita { id: number; tipo: TipoImportacao; arquivo_nome: string | null; total: number; criados: number; atualizados: number; ignorados: number; erros: number; criado_em: string; por: string | null }
type CorpoImportacao = { tipo: TipoImportacao; arquivo: { nome: string; base64: string }; mapa?: Record<string, number | null> };
export const importadorApi = {
  info: () => api<{ campos: Record<TipoImportacao, string[]>; obrigatorios: Record<TipoImportacao, string[]>; historico: ImportacaoFeita[] }>('/api/importar'),
  analisar: (c: CorpoImportacao) => api<AnaliseImportacao>('/api/importar/analisar', { method: 'POST', body: c }),
  executar: (c: CorpoImportacao) => api<ResultadoImportacao>('/api/importar/executar', { method: 'POST', body: c }),
};

// ---------- v2: precatórios e RPV ----------
export interface ProcessoComCredito {
  id: number; numero_cnj: string; tribunal: string | null; classe: string | null; valor_causa: string | null; requisitorio: 'precatorio' | 'rpv' | null;
  requisitorio_em: string | null; fase_execucao: boolean; ente_publico: boolean; credito_base: string | null; responsavel_nome: string | null; clientes: string | null;
}
export const creditoJudicialApi = {
  listar: (tipo?: string) => api<{ processos: ProcessoComCredito[]; totais: { precatorios: number; rpvs: number; em_execucao: number; processos: number }; aviso: string }>(`/api/credito-judicial${tipo ? `?tipo=${tipo}` : ''}`),
  reavaliar: () => api<{ avaliados: number }>('/api/credito-judicial/reavaliar', { method: 'POST', body: {} }),
};

// ---------- v2: previsão de caixa ----------
export interface ItemCaixa {
  honorario_id: number; cliente_nome: string; descricao: string; numero_cnj: string | null; modalidade: string; tipo: 'firme' | 'exito'; valor_centavos: number;
  valor_cheio_centavos?: number; chance_exito?: number | null; vencimento: string | null; parcela?: string | null;
}
export interface MesCaixa { mes: string; firme_centavos: number; exito_centavos: number; itens: ItemCaixa[]; custo_fixo_centavos: number | null; saldo_centavos: number | null; alerta: boolean }
export interface PrevisaoCaixa {
  hoje: string; meses: MesCaixa[]; atrasado: { total_centavos: number; itens: ItemCaixa[] }; sem_data: { total_centavos: number; itens: ItemCaixa[] };
  depois: { firme_centavos: number; exito_centavos: number }; custo_fixo_mensal_centavos: number | null;
  totais: { firme_centavos: number; exito_centavos: number; meses_em_alerta: number }; aviso: string;
}
export const caixaApi = {
  ler: (meses: number) => api<PrevisaoCaixa>(`/api/previsao-caixa?meses=${meses}`),
  custoFixo: (centavos: number | null) => api<unknown>('/api/previsao-caixa/config', { method: 'PUT', body: { custo_fixo_mensal_centavos: centavos } }),
  previsao: (id: number, previsao_exito: string | null, chance_exito: number | null) => api<unknown>(`/api/honorarios/${id}/previsao`, { method: 'PUT', body: { previsao_exito, chance_exito } }),
};

// ---------- v2: bom dia do escritório ----------
export interface ConfigBomDia { ligado: boolean; hora: number; dias_uteis: boolean; enviar_sem_pendencias: boolean }
export interface TelaBomDia {
  config: ConfigBomDia; pode_configurar: boolean; eu: { receber: boolean; tem_telefone: boolean }; previa: string;
  resumo: { vencem_hoje: number; atrasados: number; compromissos: number; tarefas: number; intimacoes: number; a_conferir: number };
  ultimos: Array<{ dia: string; situacao: 'enviado' | 'sem_pendencias' | 'falhou'; erro: string | null; itens: number }>;
  equipe?: Array<{ id: number; nome: string; bom_dia: boolean; tem_telefone: boolean; ultimo: string | null }>;
}
export const bomDiaApi = {
  ler: () => api<TelaBomDia>('/api/bom-dia'),
  config: (c: Partial<ConfigBomDia>) => api<{ config: ConfigBomDia }>('/api/bom-dia/config', { method: 'PUT', body: c }),
  eu: (receber: boolean) => api<unknown>('/api/bom-dia/eu', { method: 'PUT', body: { receber } }),
  teste: () => api<{ ok: true }>('/api/bom-dia/teste', { method: 'POST', body: {} }),
};

// ---------- Raio-X da carteira ----------
export interface OabRaioX { id: number; numero: string; uf: string; usuario_id: number | null; usuario_nome: string | null; titular_nome: string | null;
  situacao: 'pendente' | 'varrendo' | 'pronta' | 'erro'; progresso: number; erro: string | null; varrida_em: string | null; processos: number }
export interface TelaRaioX { oabs: OabRaioX[]; sugestoes: Array<{ numero: string; uf: string; usuario_id: number; nome: string }>; limite_oabs: number; usadas: number; pode_incluir_socio: boolean; meses: number }
export type FaixaRX = 'alta' | 'media' | 'baixa' | 'critica';
export interface ProcessoRX {
  numero_cnj: string; processo_id: number | null; origem: 'cadastrado' | 'djen'; oabs: string[]; tribunal: string | null; classe: string | null; cliente: string | null;
  materia: string; materia_nome: string; fase: 'req' | 'cumpr' | 'rec' | 'conh'; fase_nome: string; reu: string; reu_tipo: string; reu_nome: string | null; polo: string;
  valor_causa_centavos: number; origem_valor: 'contrato' | 'valor_causa' | 'estimado' | 'documento'; honorarios_centavos: number; conv: number; score: number; faixa: FaixaRX;
  lastro_centavos: number; meses: number; p_exito: number; p_receb: number; liquidez: number; parado: boolean; suspenso: boolean; ultima: string | null;
  resultado: 'procedente' | 'parcial' | 'improcedente' | 'acordo' | 'extinto' | null; condenacao_centavos: number; sucumbencia_pct: number | null;
}
export interface ExitoRX { decididas: number; favoraveis: number; taxa_medida: number | null; taxa_usada: number; confianca: number; por_resultado: Record<string, number> }
export interface LeituraDocRX {
  numero_cnj: string; paginas: number; tipo: 'cumprimento' | 'sentenca' | 'inicial' | 'outro'; cita_o_processo: boolean; aviso: string | null;
  candidatos: Array<{ tipo: 'causa' | 'execucao' | 'condenacao'; rotulo: string; centavos: number; trecho: string }>; sucumbencia: { pct: number; trecho: string } | null;
  sugestao: { condenacao_centavos: number | null; valor_causa_centavos: number | null; sucumbencia_pct: number | null };
}
export interface ResultadoRX {
  oabs: Array<{ id: number; numero: string; uf: string; titular: string | null }>; aguardando: number; n: number; cadastrados: number; so_djen: number;
  score: number; faixa: FaixaRX; potencial_centavos: number; define: 'teto' | 'lastro'; teto_centavos: number; lastro_bruto_centavos: number; lastro_centavos: number; honorarios_centavos: number;
  fatores: { processos: number; ritmo: number; exito: number; diversificacao: number };
  ritmo: { media_mensal: number; estabilidade: number; tendencia: number; score: number; serie: number[] }; exito_premissa: number; sem_valor: number; lastro_estimado_centavos: number;
  fases: Array<{ id: ProcessoRX['fase']; nome: string; n: number; lastro_centavos: number; honorarios_centavos: number; conv: number | null }>;
  materias: Array<{ id: string; nome: string; n: number; lastro_centavos: number }>; reus: Array<{ nome: string; tipo: string; n: number; lastro_centavos: number }>;
  processos: ProcessoRX[]; avisos: string[]; exito: ExitoRX;
}
export const raioXApi = {
  tela: () => api<TelaRaioX>('/api/raio-x'),
  incluir: (numero: string, uf: string) => api<{ oab: OabRaioX; varrendo: boolean }>('/api/raio-x/oabs', { method: 'POST', body: { numero, uf } }),
  varrer: (id: number) => api<{ varrendo: boolean }>(`/api/raio-x/oabs/${id}/varrer`, { method: 'POST', body: {} }),
  remover: (id: number) => api<{ ok: true }>(`/api/raio-x/oabs/${id}`, { method: 'DELETE', body: {} }),
  lerDocumento: (numero_cnj: string, arquivo: { nome: string; base64: string }) => api<LeituraDocRX>('/api/raio-x/documentos/analisar', { method: 'POST', body: { numero_cnj, arquivo } }),
  salvarValores: (dados: { numero_cnj: string; valor_causa_centavos?: number | null; condenacao_centavos?: number | null; sucumbencia_pct?: number | null; arquivo_nome?: string | null; trechos?: string[] }) =>
    api<unknown>('/api/raio-x/valores', { method: 'PUT', body: dados }),
  apagarValores: (numero_cnj: string) => api<unknown>(`/api/raio-x/valores/${numero_cnj.replace(/\D/g, '')}`, { method: 'DELETE', body: {} }),
  resultado: (ids: number[]) => api<ResultadoRX>(`/api/raio-x/resultado${ids.length ? `?oabs=${ids.join(',')}` : ''}`),
};

// ---------- workflows ----------
export interface EtapaWorkflow { id?: number; ordem?: number; titulo: string; descricao?: string | null; dias: number; dias_uteis: boolean }
export interface Workflow {
  id: number; nome: string; descricao: string | null; honorario_descricao: string | null; honorario_centavos: number | null; honorario_parcelas: number;
  tarefas?: number; aplicacoes?: number; etapas?: EtapaWorkflow[];
}
export type CorpoWorkflow = Pick<Workflow, 'nome' | 'descricao' | 'honorario_descricao' | 'honorario_centavos' | 'honorario_parcelas'> & { etapas: EtapaWorkflow[] };
export const workflowsApi = {
  listar: () => api<{ workflows: Workflow[] }>('/api/workflows'),
  abrir: (id: number) => api<{ workflow: Workflow }>(`/api/workflows/${id}`),
  criar: (dados: CorpoWorkflow) => api<{ workflow: Workflow }>('/api/workflows', { method: 'POST', body: dados }),
  salvar: (id: number, dados: CorpoWorkflow) => api<{ workflow: Workflow }>(`/api/workflows/${id}`, { method: 'PUT', body: dados }),
  apagar: (id: number) => api<{ ok: true }>(`/api/workflows/${id}`, { method: 'DELETE', body: {} }),
  previa: (id: number, inicio: string) => api<{ inicio: string; etapas: Array<{ titulo: string; dias: number; dias_uteis: boolean; vencimento: string }> }>(`/api/workflows/${id}/previa`, { method: 'POST', body: { inicio } }),
  aplicar: (id: number, dados: { inicio: string; cliente_id?: number | null; processo_id?: number | null; responsavel_id?: number | null; criar_honorario?: boolean }) =>
    api<{ aplicacao_id: number; tarefas: Array<{ id: number; titulo: string; vencimento: string }>; honorario_id: number | null; aviso: string | null }>(`/api/workflows/${id}/aplicar`, { method: 'POST', body: dados }),
};

// ---------- etiquetas e campos personalizados ----------
export type CorEtiqueta = 'grafite' | 'ambar' | 'verde' | 'azul' | 'vermelho' | 'areia';
export type EntidadeEtiqueta = 'cliente' | 'processo' | 'tarefa' | 'honorario';
export interface Etiqueta { id: number; nome: string; cor: CorEtiqueta; usos?: number }
export const etiquetasApi = {
  listar: () => api<{ etiquetas: Etiqueta[]; cores: CorEtiqueta[] }>('/api/etiquetas'),
  criar: (nome: string, cor: CorEtiqueta) => api<{ etiqueta: Etiqueta }>('/api/etiquetas', { method: 'POST', body: { nome, cor } }),
  apagar: (id: number) => api<{ ok: true }>(`/api/etiquetas/${id}`, { method: 'DELETE', body: {} }),
  mapa: (entidade: EntidadeEtiqueta) => api<{ itens: Record<string, number[]> }>(`/api/etiquetas/de/${entidade}`),
  de: (entidade: EntidadeEtiqueta, id: number) => api<{ etiquetas: Etiqueta[] }>(`/api/etiquetas/de/${entidade}/${id}`),
  definir: (entidade: EntidadeEtiqueta, id: number, ids: number[]) => api<{ ids: number[] }>(`/api/etiquetas/de/${entidade}/${id}`, { method: 'PUT', body: { ids } }),
};
export interface CampoPersonalizado { id: number; entidade?: 'cliente' | 'processo'; nome: string; tipo: 'texto' | 'numero' | 'data' | 'opcao'; opcoes: string[]; valor?: string | null }
export const camposApi = {
  valores: (entidade: 'cliente' | 'processo', id: number) => api<{ campos: CampoPersonalizado[] }>(`/api/campos/valores/${entidade}/${id}`),
  salvar: (entidade: 'cliente' | 'processo', id: number, valores: Record<number, string>) => api<{ ok: true }>(`/api/campos/valores/${entidade}/${id}`, { method: 'PUT', body: { valores } }),
  criar: (dados: { entidade: 'cliente' | 'processo'; nome: string; tipo: CampoPersonalizado['tipo']; opcoes?: string[] }) => api<{ campo: CampoPersonalizado }>('/api/campos', { method: 'POST', body: dados }),
  apagar: (id: number) => api<{ ok: true }>(`/api/campos/${id}`, { method: 'DELETE', body: {} }),
};

// ---------- painel de atividades ----------
export interface Atividade {
  id: number; titulo: string; descricao: string | null; vencimento: string | null; situacao: 'aberta' | 'concluida'; concluida_em: string | null; criado_em: string;
  responsavel_id: number | null; responsavel_nome: string | null; revisor_id: number | null; revisor_nome: string | null;
  cliente_id: number | null; cliente_nome: string | null; processo_id: number | null; numero_cnj: string | null;
  interessados: number[]; etiquetas: number[];
}
export type PapelAtividade = 'qualquer' | 'executor' | 'revisor' | 'interessado';
export interface FiltrosAtividades { busca?: string; pessoa?: string; papel?: PapelAtividade; etiqueta?: number | null; aba?: string }
export interface VisaoAtividades { id: number; nome: string; filtros: FiltrosAtividades }
export const atividadesApi = {
  listar: () => api<{ tarefas: Atividade[]; dias_concluidas: number; ve_todas: boolean }>('/api/atividades'),
  criar: (dados: { titulo: string; vencimento?: string | null; responsavel_id?: number | null }) => api<{ tarefa: { id: number } }>('/api/tarefas', { method: 'POST', body: dados }),
  concluir: (id: number) => api<unknown>(`/api/tarefas/${id}/concluir`, { method: 'POST', body: {} }),
  reabrir: (id: number) => api<unknown>(`/api/tarefas/${id}/reabrir`, { method: 'POST', body: {} }),
  editar: (id: number, dados: { vencimento?: string | null; responsavel_id?: number | null; titulo?: string }) => api<unknown>(`/api/tarefas/${id}`, { method: 'PATCH', body: dados }),
  papeis: (id: number, dados: { revisor_id?: number | null; interessados?: number[] }) => api<{ revisor_id: number | null; interessados: number[] }>(`/api/tarefas/${id}/papeis`, { method: 'PUT', body: dados }),
  visoes: () => api<{ visoes: VisaoAtividades[] }>('/api/atividades/visoes'),
  salvarVisao: (nome: string, filtros: FiltrosAtividades) => api<{ visao: VisaoAtividades }>('/api/atividades/visoes', { method: 'POST', body: { nome, filtros } }),
  apagarVisao: (id: number) => api<{ ok: true }>(`/api/atividades/visoes/${id}`, { method: 'DELETE', body: {} }),
};

// ---------- notas com menção ----------
export interface Nota { id: number; autor_id: number | null; autor_nome: string; texto: string; criado_em: string; mencoes: Array<{ id: number; nome?: string }> }
export const notasApi = {
  listar: (entidade: 'cliente' | 'processo' | 'tarefa', id: number) => api<{ notas: Nota[] }>(`/api/notas/${entidade}/${id}`),
  criar: (entidade: 'cliente' | 'processo' | 'tarefa', id: number, texto: string, mencoes: number[]) => api<{ nota: Nota; mencionados: number }>(`/api/notas/${entidade}/${id}`, { method: 'POST', body: { texto, mencoes } }),
  apagar: (id: number) => api<{ ok: true }>(`/api/notas/${id}`, { method: 'DELETE', body: {} }),
  novasMencoes: () => api<{ novas: number }>('/api/mencoes/novas'),
};

// ---------- habilidades do escritório e assistente do processo ----------
export type PedidoAssistente = 'resumir' | 'proximos_passos' | 'mensagem_cliente' | 'peca' | 'livre';
export interface Habilidade { id: number; nome: string; quando: 'sempre' | Exclude<PedidoAssistente, 'livre'>; instrucoes: string; ativa: boolean;
  /** situação, em texto livre, em que o OpenJus IA (o chat) carrega esta habilidade; vazio = só no assistente do processo */
  quando_usar?: string }
export interface RespostaAssistente { pedido: PedidoAssistente; texto: string; provedor: string; na_nuvem: boolean; habilidades: string[]; aviso: string }
export const habilidadesApi = {
  listar: () => api<{ habilidades: Habilidade[] }>('/api/habilidades'),
  criar: (d: Omit<Habilidade, 'id'>) => api<{ habilidade: Habilidade }>('/api/habilidades', { method: 'POST', body: d }),
  salvar: (id: number, d: Omit<Habilidade, 'id'>) => api<{ habilidade: Habilidade }>(`/api/habilidades/${id}`, { method: 'PUT', body: d }),
  apagar: (id: number) => api<{ ok: true }>(`/api/habilidades/${id}`, { method: 'DELETE', body: {} }),
};
export const assistenteProcessoApi = {
  pedir: (processoId: number, pedido: PedidoAssistente, pergunta?: string) => api<RespostaAssistente>(`/api/processos/${processoId}/assistente`, { method: 'POST', body: { pedido, pergunta } }),
  criarTarefa: (processoId: number, titulo: string, descricao: string) => api<{ tarefa: { id: number } }>('/api/tarefas', { method: 'POST', body: { titulo, descricao, processo_id: processoId } }),
};

// ---------- agenda em outros calendários (link iCalendar) ----------
export interface AssinaturaAgenda {
  ativo: boolean; escopo?: 'minha' | 'escritorio'; com_nomes?: boolean; criado_em?: string; acessos?: number; ultimo_acesso_em?: string | null;
  /** só vem na resposta de quem acabou de gerar */
  url?: string | null;
}
export const agendaAssinaturaApi = {
  ler: () => api<{ assinatura: AssinaturaAgenda; pode_escritorio: boolean }>('/api/agenda/assinatura'),
  gerar: (dados: { escopo: 'minha' | 'escritorio'; com_nomes: boolean }) => api<{ assinatura: AssinaturaAgenda }>('/api/agenda/assinatura', { method: 'POST', body: dados }),
  desligar: () => api<{ assinatura: AssinaturaAgenda }>('/api/agenda/assinatura', { method: 'DELETE', body: {} }),
};

// ---------- previdenciário: análise com períodos tipados ----------
export interface PeriodoPrev {
  id?: number | null; inicio: string; fim: string | null; categoria: string; especial: string; fator_personalizado: string | null;
  deficiencia: string | null; conta_carencia: boolean; considerar: boolean; origem: string; cnis_seq: number | null;
  empregador: string | null; cnpj: string | null; indicadores: string[]; justificativa: string | null;
  atualizado_em?: string; atualizado_por_nome?: string | null;
}
export interface AlertaPrev { periodo: number | null; nivel: 'info' | 'atencao' | 'bloqueia'; texto: string }
export interface ContagemPrev {
  versao_motor: string; der: string;
  totais: { dias_simples: number; dias_convertidos: number; acrescimo_conversao: number; dias_ate_reforma: number; carencia_meses: number; dias_magisterio: number; texto: string; texto_simples: string };
  por_categoria: Array<{ categoria: string; rotulo: string; dias: number; dias_convertidos: number; texto: string }>;
  por_especial: Array<{ especial: string; rotulo: string; dias: number; texto: string }>;
  por_deficiencia: Array<{ grau: string; rotulo: string; dias: number; texto: string }>;
  periodos: Array<{ indice: number; id: number | null; dias_brutos: number; dias_contados: number; situacao: 'contado' | 'parcial' | 'nao_contado'; motivo: string | null }>;
  linha_do_tempo: Array<{ inicio: string; fim: string; dias: number; periodo: number; categoria: string; especial: string; fator: number; deficiencia: string | null }>;
  lacunas: Array<{ inicio: string; fim: string; dias: number }>;
  alertas: AlertaPrev[];
}
export interface AnalisePrevResumo {
  id: number; cliente_id: number; cliente_nome: string | null; processo_id: number | null; numero_cnj: string | null; origem_id: number | null;
  titulo: string; sexo: 'M' | 'F'; data_nascimento: string; der: string; estado: 'a_conferir' | 'conferido';
  premissas: { professor?: boolean; projetar?: boolean; expectativa_sobrevida?: string | null; cnis_alertas?: Array<{ seq: number | null; nivel: string; texto: string }>; cnis_lido_em?: string };
  conferido_em: string | null; conferido_por_nome: string | null; criado_em: string; atualizado_em: string; criado_por_nome: string | null;
  tempo: string | null; carencia_meses: number | null; alertas: number;
}
export interface TabelaQuadro { titulo: string; colunas: string[]; linhas: Array<Array<string | { c: number }>> }
export interface AnalisePrevCompleta {
  analise: AnalisePrevResumo & { resultado: { contagem: ContagemPrev; regras: { tabelas: TabelaQuadro[]; avisos: string[]; resumo: Array<{ rotulo: string; texto?: string; centavos?: number }>; versao_motor: string } | null; regras_erro: string | null; calculado_em: string } | null };
  periodos: PeriodoPrev[];
  salarios: { quantidade: number; de: string | null; ate: string | null };
}
export interface HistoricoPeriodoPrev { id: number; periodo_id: number | null; acao: 'criar' | 'alterar' | 'remover'; antes: Partial<PeriodoPrev> | null; depois: Partial<PeriodoPrev> | null; usuario_nome: string | null; criado_em: string }
export const previdenciarioApi = {
  catalogo: () => api<{ categorias: Record<string, string>; especiais: Record<string, string>; origens: Record<string, string>; deficiencias: Record<string, string> }>('/api/previdenciario/catalogo'),
  listar: (clienteId?: number) => api<{ analises: AnalisePrevResumo[] }>(`/api/previdenciario/analises${clienteId ? `?cliente_id=${clienteId}` : ''}`),
  criar: (dados: { cliente_id: number; sexo: string; data_nascimento: string; der: string; titulo?: string; cnis?: unknown }) => api<AnalisePrevCompleta>('/api/previdenciario/analises', { method: 'POST', body: dados }),
  abrir: (id: number) => api<AnalisePrevCompleta>(`/api/previdenciario/analises/${id}`),
  alterar: (id: number, dados: Record<string, unknown>) => api<AnalisePrevCompleta>(`/api/previdenciario/analises/${id}`, { method: 'PATCH', body: dados }),
  apagar: (id: number) => api<{ ok: true }>(`/api/previdenciario/analises/${id}`, { method: 'DELETE', body: {} }),
  duplicar: (id: number) => api<AnalisePrevCompleta>(`/api/previdenciario/analises/${id}/duplicar`, { method: 'POST', body: {} }),
  periodos: (id: number, periodos: PeriodoPrev[]) => api<AnalisePrevCompleta>(`/api/previdenciario/analises/${id}/periodos`, { method: 'PUT', body: { periodos } }),
  cnis: (id: number, cnis: unknown) => api<AnalisePrevCompleta>(`/api/previdenciario/analises/${id}/cnis`, { method: 'POST', body: { cnis } }),
  conferir: (id: number, conferido: boolean) => api<AnalisePrevCompleta>(`/api/previdenciario/analises/${id}/conferir`, { method: 'POST', body: { conferido } }),
  historico: (id: number) => api<{ historico: HistoricoPeriodoPrev[] }>(`/api/previdenciario/analises/${id}/historico`),
};
