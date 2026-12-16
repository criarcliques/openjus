// Medição de uso do piloto (docs/medicao.md): o lado do painel.
//
// Só envia quando a API diz que a medição está ligada para esta pessoa (sessao.recursos.medicao). O que sai daqui são
// nomes de evento e, no máximo, dois tempos em milissegundos. Nunca título, link, nome de tela, cliente ou processo.
//   - dia ativo: a primeira interação humana (clique ou tecla de verdade) em cada data. Página que recarrega sozinha
//     e aba esquecida não contam, porque sem a pessoa não há interação.
//   - bloco de notícias: visto (só com as manchetes na tela e a aba à vista), fonte aberta, lista, filtro, cobertura.
//   - operação: quanto levou para a Área de trabalho aparecer e para a pessoa abrir a primeira tela; se abriu prazos.
// A medição nunca atrapalha: envio em lote, fora do caminho das telas, e qualquer erro é descartado em silêncio.
import { api, type SessaoRito } from './api';

export type EventoUso = 'dia' | 'prazos' | 'nt_exposto' | 'nt_clique' | 'nt_lista' | 'nt_filtro' | 'nt_cobertura';

const ESPERA_MS = 1500;
const POR_ENVIO = 40;
const CARGA_MAX_MS = 120000;
const TRABALHO_MAX_MS = 1800000;
const hoje = () => new Date().toDateString();

let ligada = false;
let dono = '';
let fila: EventoUso[] = [];
let temporizador = 0;
// o que já foi contado hoje (na memória e, depois do envio aceito, no navegador)
let marcas = { dia: '', exposto: '', prazos: '', trabalho: '' };
let prazosPendente = false;       // abriu prazos por link direto, antes de qualquer interação
let cargaMs: number | null = null;
let trabalhoMs: number | null = null;
let areaMostradaEm: number | null = null;
let primeiraSecao = true;
let interagiuAlgumaVez = false;
let blocoAVista = false;

const chave = () => `oj-uso:${dono}`;
function lerMarcas() {
  try {
    const v = JSON.parse(window.localStorage.getItem(chave()) || '{}');
    const texto = (x: unknown) => (typeof x === 'string' ? x : '');
    return { dia: texto(v.dia), exposto: texto(v.exposto), prazos: texto(v.prazos), trabalho: texto(v.trabalho) };
  } catch {
    return { dia: '', exposto: '', prazos: '', trabalho: '' };
  }
}
const guardarMarcas = () => { try { window.localStorage.setItem(chave(), JSON.stringify(marcas)); } catch { /* navegação privada */ } };

function agendar(agora = false) {
  if (temporizador) { if (!agora) return; window.clearTimeout(temporizador); }
  temporizador = window.setTimeout(() => { void enviar(); }, agora ? 0 : ESPERA_MS);
}

async function enviar() {
  temporizador = 0;
  if (!ligada || fila.length === 0) return;
  const eventos = fila.splice(0, POR_ENVIO);
  const corpo: { eventos: EventoUso[]; carga_ms?: number; trabalho_ms?: number } = { eventos };
  if (cargaMs !== null) corpo.carga_ms = cargaMs;
  if (trabalhoMs !== null) corpo.trabalho_ms = trabalhoMs;
  cargaMs = null; trabalhoMs = null;
  const deQuem = dono;
  try {
    await api('/api/uso', { method: 'POST', body: corpo, keepalive: true });
    if (deQuem === dono) guardarMarcas();
  } catch {
    // não deu (sem rede, medição desligada no meio do dia): o que era "uma vez por dia" volta a poder ser contado
    if (deQuem !== dono) return;
    if (eventos.includes('dia')) marcas.dia = '';
    if (eventos.includes('nt_exposto')) marcas.exposto = '';
    if (eventos.includes('prazos')) marcas.prazos = '';
  }
  if (fila.length) agendar();
}

function enfileirar(e: EventoUso) {
  if (!ligada || fila.length >= POR_ENVIO * 3) return;
  fila.push(e);
  agendar();
}

/** o bloco só conta como visto com as manchetes na tela, a aba à vista e a pessoa presente hoje */
function talvezVisto() {
  if (!ligada || !blocoAVista || document.visibilityState !== 'visible') return;
  if (marcas.dia !== hoje() || marcas.exposto === hoje()) return;
  marcas.exposto = hoje();
  enfileirar('nt_exposto');
}

function interagiu(e: Event) {
  if (!e.isTrusted) return; // evento disparado por código não é a pessoa
  interagiuAlgumaVez = true;
  if (!ligada || marcas.dia === hoje()) return;
  marcas.dia = hoje();
  enfileirar('dia');
  if (prazosPendente) { prazosPendente = false; contarPrazos(); }
  talvezVisto();
}

function contarPrazos() {
  if (marcas.prazos === hoje()) return;
  marcas.prazos = hoje();
  enfileirar('prazos');
}

if (typeof window !== 'undefined') {
  // os ouvintes existem sempre (só anotam que houve interação); enviar depende de a medição estar ligada
  window.addEventListener('pointerdown', interagiu, { capture: true, passive: true });
  window.addEventListener('keydown', interagiu, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { if (fila.length) agendar(true); } else talvezVisto();
  });
}

/** chamada quando a sessão muda: liga ou desliga a medição para a pessoa que está no painel */
export function iniciarMedicao(sessao: SessaoRito | null) {
  const novoDono = sessao ? `${sessao.conta.id}:${sessao.usuario.id}` : '';
  const novaLigada = !!sessao?.recursos?.medicao;
  if (novoDono !== dono) {
    // outra pessoa neste navegador: nada do que estava na fila é dela
    fila = []; cargaMs = null; trabalhoMs = null; prazosPendente = false; areaMostradaEm = null; blocoAVista = false;
    dono = novoDono;
    marcas = novoDono ? lerMarcas() : { dia: '', exposto: '', prazos: '', trabalho: '' };
  }
  ligada = novaLigada;
  if (!ligada) fila = [];
}

export const medicaoAtiva = () => ligada;

/** uso do bloco de notícias: fonte aberta, lista, filtro, cobertura. Sempre vem de um clique ou tecla da pessoa. */
export function registrarUso(e: Exclude<EventoUso, 'dia' | 'prazos' | 'nt_exposto'>) {
  if (!ligada) return;
  if (marcas.dia !== hoje()) { marcas.dia = hoje(); enfileirar('dia'); }
  enfileirar(e);
}

/** o bloco de notícias, com manchetes, entrou ou saiu da área visível da tela */
export function blocoVisivel(visivel: boolean) {
  blocoAVista = visivel;
  if (visivel) talvezVisto();
}

/** a tela mudou (ou é a primeira): mede a chegada à Área de trabalho, a saída para a primeira tela e a ida a prazos */
export function registrarSecao(secao: string) {
  const primeira = primeiraSecao;
  primeiraSecao = false;
  if (!ligada) return;
  const t = performance.now();
  if (secao === 'inicio') {
    areaMostradaEm = t;
    // só a abertura direta do painel: com login no meio do caminho, o tempo seria o da digitação
    if (primeira && !interagiuAlgumaVez && t <= CARGA_MAX_MS) cargaMs = Math.round(t);
    return;
  }
  if (secao === 'prazos') { if (marcas.dia === hoje()) contarPrazos(); else prazosPendente = true; }
  if (areaMostradaEm !== null && marcas.trabalho !== hoje() && marcas.dia === hoje()) {
    const levou = Math.round(t - areaMostradaEm);
    marcas.trabalho = hoje();
    if (levou <= TRABALHO_MAX_MS) { trabalhoMs = levou; enfileirar('dia'); } // o 'dia' leva o tempo junto; repetir não soma
  }
  areaMostradaEm = null;
}
