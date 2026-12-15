// Cadastro que alimenta as variáveis dos documentos: dados pessoais do cliente, perfil do escritório e outorgados.
import { api } from './api';

export type Sexo = 'M' | 'F';
export type EstadoCivil = 'solteiro' | 'casado' | 'uniao_estavel' | 'separado' | 'divorciado' | 'viuvo';
export interface Endereco { cep: string | null; logradouro: string | null; numero: string | null; complemento: string | null; bairro: string | null; cidade: string | null; uf: string | null }
export interface Representante { nome: string; cpf: string | null; qualidade: 'mae' | 'pai' | 'tutor' | 'curador' | 'outro' }
export interface DadosCliente extends Endereco {
  cliente_id: number; sexo: Sexo | null; nacionalidade: string | null; estado_civil: EstadoCivil | null; profissao: string | null;
  data_nascimento: string | null; nome_mae: string | null; nome_pai: string | null; rg: string | null; rg_orgao: string | null; rg_emissao: string | null;
  nit: string | null; representante: Representante | null; atualizado_em: string | null;
}
export interface PerfilEscritorio extends Endereco { nome_exibicao: string | null; documento: string | null; oab_sociedade: string | null; email: string | null; telefone: string | null; site: string | null }
export interface Outorgado {
  id: number; usuario_id: number | null; nome: string; oab: string; sexo: Sexo | null; cpf: string | null; nacionalidade: string | null; estado_civil: EstadoCivil | null;
  email: string | null; telefone: string | null; endereco_profissional: string | null; padrao: boolean; ativo: boolean; ordem: number;
}

export const ESTADO_CIVIL: Record<EstadoCivil, string> = { solteiro: 'Solteiro(a)', casado: 'Casado(a)', uniao_estavel: 'União estável', separado: 'Separado(a)', divorciado: 'Divorciado(a)', viuvo: 'Viúvo(a)' };
export const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];

export const docApi = {
  dadosCliente: (id: number) => api<{ dados: DadosCliente }>(`/api/clientes/${id}/dados`).then((r) => r.dados),
  salvarDadosCliente: (id: number, dados: Partial<Omit<DadosCliente, 'cliente_id' | 'atualizado_em'>>) => api<{ dados: DadosCliente }>(`/api/clientes/${id}/dados`, { method: 'PUT', body: dados }).then((r) => r.dados),
  perfil: () => api<{ perfil: PerfilEscritorio }>('/api/doc/escritorio-perfil').then((r) => r.perfil),
  salvarPerfil: (p: Partial<PerfilEscritorio>) => api<{ perfil: PerfilEscritorio }>('/api/doc/escritorio-perfil', { method: 'PUT', body: p }).then((r) => r.perfil),
  outorgados: () => api<{ outorgados: Outorgado[] }>('/api/doc/outorgados').then((r) => r.outorgados),
  criarOutorgado: (o: Partial<Outorgado>) => api<{ outorgado: Outorgado }>('/api/doc/outorgados', { method: 'POST', body: o }).then((r) => r.outorgado),
  salvarOutorgado: (id: number, o: Partial<Outorgado>) => api<{ outorgado: Outorgado }>(`/api/doc/outorgados/${id}`, { method: 'PUT', body: o }).then((r) => r.outorgado),
  apagarOutorgado: (id: number) => api<{ ok: true }>(`/api/doc/outorgados/${id}`, { method: 'DELETE' }),
};
