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
