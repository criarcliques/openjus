// Ferramentas de PDF: a única chamada à API é a de "Dividir por tipo", e ela leva só o começo do texto de cada
// página (nunca o arquivo). O resto roda no navegador (lib/pdf).
import { api } from './api';

export interface TipoDocumento { id: string; rotulo: string }
export interface DocumentoSeparado { tipo: string; rotulo: string; nome_arquivo: string; pagina_inicio: number; pagina_fim: number }
export interface InfoSeparacao {
  tipos: TipoDocumento[];
  max_paginas: number; max_paginas_ia: number; max_trecho: number;
  ia: { ligada: boolean; provedor: string; nome: string; nuvem: boolean };
}
export interface Separacao { documentos: DocumentoSeparado[]; origem: 'ia' | 'regras'; paginas: number; sem_texto: number }

export const pdfApi = {
  info: () => api<InfoSeparacao>('/api/pdf/tipos'),
  classificar: (paginas: string[], semIa = false) => api<Separacao>('/api/pdf/classificar', { method: 'POST', body: { paginas, sem_ia: semIa } }),
};
