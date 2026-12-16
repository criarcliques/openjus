// Notícias jurídicas: o que o painel guarda do lado de cá.
//   - memória da sessão: os últimos destaques que chegaram, para mostrar (com aviso) se a API falhar depois
//   - links já abertos: no navegador de cada pessoa (localStorage), nunca no servidor. Clique não comprova leitura.
//   - datas: sempre no fuso que a resposta informa (o do escritório), não no do computador
import type { SessaoRito } from './api';
import type { DestaquesNoticias, GrupoNoticia } from './api-noticias';

/** de quem é o que está guardado: outra pessoa, ou a mesma pessoa em outro escritório, começa do zero */
export const donoDasNoticias = (s: SessaoRito) => `${s.conta.id}:${s.usuario.id}`;

// ---------- memória da sessão ----------
let memoria: { dono: string; dados: DestaquesNoticias; recebidoEm: number } | null = null;

export function lembrarDestaques(dono: string, dados: DestaquesNoticias) {
  memoria = { dono, dados, recebidoEm: Date.now() };
}
/** os últimos destaques desta pessoa nesta sessão do navegador, ou null (o que era de outra sessão é descartado) */
export function destaquesLembrados(dono: string) {
  if (memoria && memoria.dono !== dono) memoria = null;
  return memoria;
}

// ---------- links já abertos ----------
const CHAVE = 'oj-noticias-abertas';
const GUARDAR = 400;          // quantas marcas, no máximo
const DIAS = 35;              // um pouco além da retenção das matérias no servidor
type Marcas = Array<[string, number]>; // [artigo_id, dia (dias desde 1970)]

const diaDeHoje = () => Math.floor(Date.now() / 86400000);

function lerMarcas(dono: string): Marcas {
  try {
    const v = JSON.parse(window.localStorage.getItem(`${CHAVE}:${dono}`) || '[]');
    if (!Array.isArray(v)) return [];
    const limite = diaDeHoje() - DIAS;
    return v.filter((m): m is [string, number] => Array.isArray(m) && typeof m[0] === 'string' && typeof m[1] === 'number' && m[1] >= limite);
  } catch {
    return [];
  }
}

export const linksAbertos = (dono: string) => new Set(lerMarcas(dono).map((m) => m[0]));

/** marca o link como aberto neste navegador; devolve o conjunto novo. Sem localStorage, vale só até recarregar. */
export function marcarAberto(dono: string, artigoId: string, atuais: Set<string>) {
  if (atuais.has(artigoId)) return atuais;
  const marcas = [...lerMarcas(dono).filter((m) => m[0] !== artigoId), [artigoId, diaDeHoje()] as [string, number]].slice(-GUARDAR);
  try { window.localStorage.setItem(`${CHAVE}:${dono}`, JSON.stringify(marcas)); } catch { /* navegação privada, cota cheia */ }
  return new Set([...atuais, artigoId]);
}

// ---------- datas ----------
const formatadores = new Map<string, Intl.DateTimeFormat>();
function partes(iso: string, fuso: string) {
  let f = formatadores.get(fuso);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('pt-BR', { timeZone: fuso, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    } catch {
      f = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    }
    formatadores.set(fuso, f);
  }
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(new Date(iso))) p[x.type] = x.value;
  return p;
}
/** "09h12" no fuso da resposta */
export const horaNoFuso = (iso: string, fuso: string) => { const p = partes(iso, fuso); return `${p.hour}h${p.minute}`; };
/** "15/12" no fuso da resposta */
export const diaNoFuso = (iso: string, fuso: string) => { const p = partes(iso, fuso); return `${p.day}/${p.month}`; };

const DIAS_DA_SEMANA = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
/** "Hoje", "Ontem" ou "segunda-feira, 14/12", a partir de dois dias AAAA-MM-DD já calculados no mesmo fuso */
export function rotuloDoDia(dia: string, hoje: string) {
  if (dia === hoje) return 'Hoje';
  const d = new Date(`${dia}T12:00:00Z`);
  const h = new Date(`${hoje}T12:00:00Z`);
  if (Math.round((h.getTime() - d.getTime()) / 86400000) === 1) return 'Ontem';
  return `${DIAS_DA_SEMANA[d.getUTCDay()]}, ${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
}

// ---------- rótulos ----------
// espelho de api/src/noticias/classificar.js (a lista completa recebe os nomes pela API; o cartão usa estes)
const AREAS: Record<string, string> = {
  previdenciario: 'Previdenciário', trabalhista: 'Trabalhista', tributario: 'Tributário', civel: 'Cível',
  'processo-civil': 'Processo civil', penal: 'Penal', consumidor: 'Consumidor', 'familia-sucessoes': 'Família e sucessões',
  administrativo: 'Administrativo', constitucional: 'Constitucional',
};
const TIPOS: Record<string, string> = {
  julgamento: 'Julgamento', legislativo: 'Atividade legislativa', opiniao: 'Opinião', institucional: 'Institucional', agenda: 'Agenda',
};
/** o assunto que acompanha a manchete: a primeira área; sem área, o tipo (quando diz algo além de "notícia") */
export function assuntoDe(g: GrupoNoticia) {
  const area = g.areas.find((a) => AREAS[a]);
  return area ? AREAS[area] : TIPOS[g.tipo] || null;
}
/** etiqueta do que não é notícia nem decisão: o leitor precisa saber antes de abrir */
export const etiquetaDoTipo = (g: GrupoNoticia) => (g.tipo === 'opiniao' || g.tipo === 'institucional' || g.tipo === 'agenda' ? TIPOS[g.tipo] : null);
