// Gerador de documentos (kit do cliente): o que se aplica, o padrão do escritório e a geração.
import { api } from './api';

export interface OpcoesKit {
  area: 'previdenciario' | 'geral'; objeto: string; substabelecer: 'com_ou_sem_reserva' | 'com_reserva' | 'vedado'; despesas: 'cliente' | 'escritorio';
  honorarios: { modalidade: 'exito' | 'fixo' | 'entrada_exito'; percentual: number; parcelas_beneficio: number; valor_centavos: number; parcelas: number; entrada_centavos: number };
  outro_regime: { recebe: boolean; beneficio: 'aposentadoria' | 'pensao'; ente: 'estadual' | 'municipal' | 'federal'; servidor: 'civil' | 'militar'; inicio: string | null; orgao: string };
}
export interface ItemDoKit { tipo: string; titulo: string; descricao: string; padrao: boolean; so_previdenciario: boolean; faltando: Array<{ campo: string; rotulo: string }> }
export interface KitDoCliente {
  cliente: { id: number; nome: string; pessoa_juridica: boolean; cpf_cnpj: string; endereco: string; sexo: 'M' | 'F' | null; email: string; telefone: string };
  advogados: string[]; itens: ItemDoKit[]; padrao: OpcoesKit; avisos: string[];
}
export interface ItemGerado { tipo: string; titulo: string; peca_id: number; documento_id: number; nome_arquivo: string; envelope_id?: number; link_assinatura?: string | null; erro_assinatura?: string }

export const geradorApi = {
  itens: (clienteId: number) => api<KitDoCliente>(`/api/gerador/itens?cliente_id=${clienteId}`),
  gerar: (dados: { cliente_id: number; processo_id?: number; itens: string[]; modo: 'pdf' | 'assinatura'; opcoes: OpcoesKit; lembrar?: boolean }) =>
    api<{ kit_id: number; modo: 'pdf' | 'assinatura'; itens: ItemGerado[]; avisos: string[] }>('/api/gerador/gerar', { method: 'POST', body: dados }),
};
