// OpenJus IA: estado, conversas e avaliação (a conversa em fluxo está em lib/ia/stream.ts).
import { api } from './api';
import type { PropostaIa } from './ia/stream';

export interface EstadoIa { pronta: boolean; pendencia: string | null; provedor: string | null; modelo: string | null; local: boolean; consultas: number; habilidades: number;
  sugestoes: Array<{ titulo: string; texto: string; completar: boolean }> }
export interface ConversaIa { id: number; titulo: string; ultima_mensagem_em: string }
export type ParteIa = { tipo: 'ferramenta'; nome: string; chip: string; resumo: string; estado: 'ok' | 'erro' | 'andando' } | { tipo: 'habilidade'; id: number; titulo: string } | { tipo: 'proposta'; id: number };
export interface MensagemIa { id: number; papel: 'usuario' | 'assistente'; conteudo: string; partes: ParteIa[]; estado: 'ok' | 'cancelada' | 'erro'; erro: string | null; nota: -1 | 1 | null }

export const iaApi = {
  estado: () => api<EstadoIa>('/api/ia/estado'),
  conversas: () => api<{ conversas: ConversaIa[] }>('/api/ia/conversas'),
  conversa: (id: number) => api<{ conversa: ConversaIa; mensagens: MensagemIa[]; propostas: PropostaIa[] }>(`/api/ia/conversas/${id}`),
  renomear: (id: number, titulo: string) => api<{ ok: true }>(`/api/ia/conversas/${id}`, { method: 'PUT', body: { titulo } }),
  apagar: (id: number) => api<{ ok: true }>(`/api/ia/conversas/${id}`, { method: 'DELETE', body: {} }),
  decidirProposta: (id: number, acao: 'confirmar' | 'descartar') => api<{ proposta: PropostaIa }>(`/api/ia/propostas/${id}/${acao}`, { method: 'POST', body: {} }),
  avaliar: (mensagemId: number, nota: -1 | 0 | 1) => api<{ ok: true }>(`/api/ia/mensagens/${mensagemId}/avaliacao`, { method: 'POST', body: { nota } }),
};
