// Notícias jurídicas: as duas rotas de leitura (docs/noticias.md). A resposta é igual para todo mundo; o que é de cada
// pessoa ("link já aberto") fica no navegador, em lib/noticias.ts.
import { api } from './api';

export type TipoNoticia = 'julgamento' | 'legislativo' | 'noticia' | 'opiniao' | 'institucional' | 'agenda';

export interface MateriaNoticia {
  artigo_id: string;
  titulo: string;
  /** nome do veículo, pronto para mostrar */
  fonte: string;
  veiculo: string;
  url: string;
  /** instante da publicação, em UTC */
  publicado_em: string;
}

export interface GrupoNoticia extends MateriaNoticia {
  grupo_id: string;
  /** AAAA-MM-DD da publicação no fuso da resposta */
  dia_local: string;
  areas: string[];
  tipo: TipoNoticia;
  /** o mesmo fato em outros veículos, cada um com o próprio link */
  outras_fontes: MateriaNoticia[];
  /** só nos destaques */
  periodo?: 'hoje' | 'anteriores';
}

export interface EstadoNoticias {
  data_local: string;
  fuso: string;
  verificado_em: string | null;
  estado: 'ok' | 'parcial' | 'atrasado';
  fontes_atrasadas: Array<{ id: string; nome: string; veiculo: string }>;
}

export interface DestaquesNoticias extends EstadoNoticias {
  itens: GrupoNoticia[];
}

export interface ListaNoticias extends EstadoNoticias {
  itens: GrupoNoticia[];
  proximo_cursor: string | null;
  /** matérias que chegaram depois da primeira página desta leitura */
  novas: number;
  filtros: {
    areas: Array<{ id: string; nome: string }>;
    fontes: Array<{ id: string; nome: string }>;
    tipos: Array<{ id: string; nome: string }>;
  };
  /** veículos que esta instalação não integra: só o atalho para a página inicial */
  portais: Array<{ nome: string; url: string }>;
}

export interface FiltrosNoticias {
  area?: string;
  fonte?: string;
}

export const noticiasApi = {
  destaques: (signal?: AbortSignal) => api<DestaquesNoticias>('/api/noticias/destaques', { signal }),
  lista: (filtros: FiltrosNoticias & { cursor?: string | null; limite?: number }, signal?: AbortSignal) => {
    const q = new URLSearchParams();
    if (filtros.area) q.set('area', filtros.area);
    if (filtros.fonte) q.set('fonte', filtros.fonte);
    if (filtros.cursor) q.set('cursor', filtros.cursor);
    q.set('limite', String(filtros.limite ?? 20));
    return api<ListaNoticias>(`/api/noticias?${q}`, { signal });
  },
};
