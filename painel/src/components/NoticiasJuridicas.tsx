// Notícias jurídicas: o bloco da Área de trabalho. Até quatro manchetes, cada uma abre a matéria no site de origem.
//
// Carrega sozinho: a agenda, os atalhos e os avisos não esperam por ele. Não consulta em segundo plano; só volta a
// buscar quando a pessoa retorna à aba depois de 15 minutos ou na virada do dia. Se a API falhar, mostra o que já tinha
// chegado nesta sessão, com a hora real e o aviso de atraso.
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { ArrowRight, ChevronDown, ExternalLink, RefreshCw } from 'lucide-react';
import type { SessaoRito } from '../lib/api';
import { noticiasApi, type DestaquesNoticias, type GrupoNoticia, type MateriaNoticia } from '../lib/api-noticias';
import { assuntoDe, destaquesLembrados, diaNoFuso, donoDasNoticias, horaNoFuso, lembrarDestaques, linksAbertos, marcarAberto } from '../lib/noticias';
import { blocoVisivel, registrarUso } from '../lib/uso';
import { NoticiasLista } from './NoticiasLista';

const QUINZE_MINUTOS = 15 * 60 * 1000;
const NO_CELULAR = 2; // manchetes que ficam à vista em tela estreita (o resto está em "Ver todas")

/** link para a matéria: abre em nova aba, avisa o leitor de tela e marca o que já foi aberto neste navegador */
export function LinkDaMateria({ materia, aberto, onAbrir, className, children }: {
  materia: MateriaNoticia; aberto: boolean; onAbrir: (id: string) => void; className?: string; children?: React.ReactNode;
}) {
  const marcar = (e: MouseEvent) => { if (e.button === 0 || e.button === 1) onAbrir(materia.artigo_id); };
  return (
    <a
      className={className}
      href={materia.url}
      target="_blank"
      rel="noopener noreferrer"
      data-aberto={aberto}
      onClick={marcar}
      onAuxClick={marcar}
    >
      <span>{children ?? materia.titulo}</span>
      <ExternalLink className="oj-nt-fora" aria-hidden="true" strokeWidth={1.8} />
      <span className="sr-only"> (abre em nova aba{aberto ? '; link já aberto' : ''})</span>
    </a>
  );
}

function Manchete({ g, fuso, comData, aberto, abertos, onAbrir, escondidaNoCelular }: {
  g: GrupoNoticia; fuso: string; comData: boolean; aberto: boolean; abertos: Set<string>; onAbrir: (id: string) => void; escondidaNoCelular: boolean;
}) {
  const [outras, setOutras] = useState(false);
  const assunto = assuntoDe(g);
  const n = g.outras_fontes.length;
  const idOutras = `oj-nt-outras-${g.grupo_id}`;
  return (
    <li className="oj-nt-item" data-extra={escondidaNoCelular}>
      <p className="oj-nt-meta">
        <span>{g.fonte}</span>
        <time dateTime={g.publicado_em}>{comData ? `${diaNoFuso(g.publicado_em, fuso)} · ` : ''}{horaNoFuso(g.publicado_em, fuso)}</time>
        {assunto && <span>{assunto}</span>}
      </p>
      <LinkDaMateria materia={g} aberto={aberto} onAbrir={onAbrir} className="oj-nt-titulo" />
      {n > 0 && (
        <>
          <button type="button" className="oj-nt-mais" aria-expanded={outras} aria-controls={idOutras} onClick={() => { if (!outras) registrarUso('nt_cobertura'); setOutras((v) => !v); }}>
            Mais {n} {n === 1 ? 'fonte' : 'fontes'}
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" data-virado={outras} />
          </button>
          {outras && (
            <ul id={idOutras} className="oj-nt-outras">
              {g.outras_fontes.map((o) => (
                <li key={o.artigo_id}>
                  <LinkDaMateria materia={o} aberto={abertos.has(o.artigo_id)} onAbrir={onAbrir} className="oj-nt-outra">
                    {o.fonte} · {horaNoFuso(o.publicado_em, fuso)}
                  </LinkDaMateria>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </li>
  );
}

/** "Verificado às 09h40", com a data quando não é de hoje */
function quando(iso: string, dados: DestaquesNoticias) {
  const hora = horaNoFuso(iso, dados.fuso);
  const dia = diaNoFuso(iso, dados.fuso);
  const hoje = `${dados.data_local.slice(8, 10)}/${dados.data_local.slice(5, 7)}`;
  return dia === hoje ? `às ${hora}` : `em ${dia}, às ${hora}`;
}

export function NoticiasJuridicas({ sessao }: { sessao: SessaoRito }) {
  const dono = donoDasNoticias(sessao);
  const [dados, setDados] = useState<DestaquesNoticias | null>(() => destaquesLembrados(dono)?.dados ?? null);
  const [carregando, setCarregando] = useState(true);
  const [falhou, setFalhou] = useState(false);
  const [abertos, setAbertos] = useState<Set<string>>(() => linksAbertos(dono));
  const [lista, setLista] = useState(false);
  const pedido = useRef<AbortController | null>(null);
  const buscadoEm = useRef(0);
  const diaDaBusca = useRef('');
  const botaoLista = useRef<HTMLButtonElement>(null);
  const secaoRef = useRef<HTMLElement>(null);

  const carregar = useCallback(async () => {
    pedido.current?.abort();
    const ctrl = new AbortController();
    pedido.current = ctrl;
    setCarregando(true);
    try {
      const r = await noticiasApi.destaques(ctrl.signal);
      if (ctrl.signal.aborted) return;
      lembrarDestaques(dono, r);
      setDados(r);
      setFalhou(false);
      buscadoEm.current = Date.now();
      diaDaBusca.current = new Date().toDateString();
    } catch {
      if (ctrl.signal.aborted) return; // resposta de um pedido que já foi trocado por outro
      setFalhou(true);
    } finally {
      if (!ctrl.signal.aborted) setCarregando(false);
    }
  }, [dono]);

  // outra pessoa ou outro escritório neste navegador: nada do que era da sessão anterior continua na tela
  // Voltou para a Área de trabalho há menos de 15 minutos, no mesmo dia: vale o que já tinha chegado, sem nova consulta.
  useEffect(() => {
    const lembrado = destaquesLembrados(dono);
    setDados(lembrado?.dados ?? null);
    setAbertos(linksAbertos(dono));
    setFalhou(false);
    const fresco = !!lembrado && Date.now() - lembrado.recebidoEm < QUINZE_MINUTOS && new Date(lembrado.recebidoEm).toDateString() === new Date().toDateString();
    if (fresco) {
      buscadoEm.current = lembrado.recebidoEm;
      diaDaBusca.current = new Date(lembrado.recebidoEm).toDateString();
      setCarregando(false);
    } else {
      void carregar();
    }
    return () => pedido.current?.abort();
  }, [dono, carregar]);

  // voltou para a aba: só busca de novo depois de 15 minutos ou se o dia virou. Aba escondida não consulta nada.
  useEffect(() => {
    const aoVoltar = () => {
      if (document.visibilityState !== 'visible') return;
      const virouODia = diaDaBusca.current !== '' && diaDaBusca.current !== new Date().toDateString();
      if (virouODia || Date.now() - buscadoEm.current >= QUINZE_MINUTOS) void carregar();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [carregar]);

  // a medição do piloto conta que uma fonte foi aberta; qual matéria, não sai daqui
  const abrir = useCallback((id: string) => { registrarUso('nt_clique'); setAbertos((atuais) => marcarAberto(dono, id, atuais)); }, [dono]);
  const fecharLista = useCallback(() => { setLista(false); window.setTimeout(() => botaoLista.current?.focus(), 0); }, []);

  const itens = dados?.itens ?? [];
  // "visto" só vale com manchetes na tela e pelo menos metade do bloco dentro da janela
  const temManchetes = itens.length > 0;
  useEffect(() => {
    const el = secaoRef.current;
    if (!temManchetes || !el || typeof IntersectionObserver === 'undefined') return undefined;
    const obs = new IntersectionObserver(([e]) => blocoVisivel(e.isIntersecting && e.intersectionRatio >= 0.5), { threshold: [0, 0.5] });
    obs.observe(el);
    return () => { obs.disconnect(); blocoVisivel(false); };
  }, [temManchetes]);
  const deHoje = itens.filter((g) => g.periodo !== 'anteriores');
  const anteriores = itens.filter((g) => g.periodo === 'anteriores');

  let situacao: string | null = null;
  if (dados) {
    const v = dados.verificado_em;
    if (falhou) situacao = `Sem conexão agora${v ? ` · verificado ${quando(v, dados)}` : ''}`;
    else if (dados.estado === 'ok') situacao = v ? `Verificado ${quando(v, dados)}` : null;
    else if (dados.estado === 'parcial') situacao = `Atualização parcial${v ? ` · verificado ${quando(v, dados)}` : ''}`;
    else situacao = `Atualização atrasada${v ? ` · última ${quando(v, dados)}` : ''}`;
  }
  const atencao = !!dados && (falhou || dados.estado !== 'ok');

  // a lista completa fica ao lado do bloco, não dentro: é um diálogo que cobre a tela, com as cores da própria página
  return (
    <>
    <section ref={secaoRef} className="oj-at-painel oj-nt" aria-labelledby="oj-nt-nome" aria-busy={carregando && !dados}>
      <h2 id="oj-nt-nome">Notícias jurídicas</h2>

      {!dados && carregando && (
        <div className="oj-nt-espera" role="status">
          <span className="sr-only">Carregando as notícias…</span>
          {[0, 1, 2].map((i) => <span key={i} className="oj-nt-osso" aria-hidden="true" />)}
        </div>
      )}

      {!dados && !carregando && (
        <div className="oj-nt-aviso" role="alert">
          <p>Não foi possível carregar as notícias.</p>
          <button type="button" className="k-botao" onClick={() => void carregar()}>
            <RefreshCw className="w-4 h-4" strokeWidth={1.8} aria-hidden="true" />Tentar novamente
          </button>
        </div>
      )}

      {dados && (
        <>
          <p className="oj-nt-sub" data-atencao={atencao}>
            {deHoje.length > 0 && <span>Destaques de hoje</span>}
            {situacao && <span>{situacao}</span>}
            {falhou && (
              <button type="button" className="oj-nt-denovo" onClick={() => void carregar()} disabled={carregando}>Tentar novamente</button>
            )}
          </p>

          {itens.length === 0 && <p className="oj-nt-vazio">Sem destaques recentes.</p>}

          {deHoje.length > 0 && (
            <ol className="oj-nt-lista">
              {deHoje.map((g, i) => (
                <Manchete key={g.grupo_id} g={g} fuso={dados.fuso} comData={false} aberto={abertos.has(g.artigo_id)} abertos={abertos} onAbrir={abrir} escondidaNoCelular={i >= NO_CELULAR} />
              ))}
            </ol>
          )}

          {anteriores.length > 0 && (
            <div className="oj-nt-antes" data-extra={deHoje.length >= NO_CELULAR}>
              <h3>Dias anteriores</h3>
              <ol className="oj-nt-lista">
                {anteriores.map((g, i) => (
                  <Manchete key={g.grupo_id} g={g} fuso={dados.fuso} comData aberto={abertos.has(g.artigo_id)} abertos={abertos} onAbrir={abrir} escondidaNoCelular={deHoje.length + i >= NO_CELULAR} />
                ))}
              </ol>
            </div>
          )}
        </>
      )}

      <button ref={botaoLista} type="button" className="oj-nt-todas" onClick={() => { registrarUso('nt_lista'); setLista(true); }} aria-haspopup="dialog">
        Ver todas as notícias
        <ArrowRight className="w-4 h-4" strokeWidth={1.8} aria-hidden="true" />
      </button>
    </section>
    <NoticiasLista aberta={lista} onFechar={fecharLista} abertos={abertos} onAbrirLink={abrir} dono={dono} />
    </>
  );
}
