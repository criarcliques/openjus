// Sugestões de melhoria (Ajuda › Sugerir melhoria). API em api/src/sugestoes.js.
import { api } from './api';

export type TipoSugestao = 'melhoria' | 'problema' | 'elogio';
export type ImpactoSugestao = 'todo_dia' | 'toda_semana' | 'as_vezes';
export type SituacaoSugestao = 'recebida' | 'em_analise' | 'planejada' | 'entregue' | 'nao_agora';
export interface Sugestao {
  id: number;
  tipo: TipoSugestao;
  area: string | null;
  titulo: string;
  descricao: string;
  impacto: ImpactoSugestao;
  situacao: SituacaoSugestao;
  resposta: string | null;
  respondido_em: string | null;
  criado_em: string;
  usuario_nome: string | null;
  minha: boolean;
}
export type NovaSugestao = Pick<Sugestao, 'tipo' | 'area' | 'titulo' | 'descricao' | 'impacto'>;

export const sugestoesApi = {
  listar: () => api<{ sugestoes: Sugestao[]; ve_todas: boolean }>('/api/sugestoes'),
  enviar: (d: NovaSugestao) => api<{ sugestao: Sugestao }>('/api/sugestoes', { method: 'POST', body: d }),
  retirar: (id: number) => api<{ ok: true }>(`/api/sugestoes/${id}`, { method: 'DELETE', body: {} }),
};
