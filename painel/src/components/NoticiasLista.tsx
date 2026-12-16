// Notícias jurídicas: a lista completa dos últimos sete dias, num painel lateral (tela cheia no celular).
//
// As matérias abrem em outra aba, então filtros, páginas carregadas e rolagem ficam como estavam na volta. Fechar e
// reabrir também preserva tudo: o componente continua montado e só deixa de desenhar.
// Matéria que chega durante a leitura não empurra a lista: aparece o botão "Ver novas notícias".
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { ErroApi } from '../lib/api';
import { noticiasApi, type FiltrosNoticias, type GrupoNoticia, type ListaNoticias } from '../lib/api-noticias';
import { etiquetaDoTipo, horaNoFuso, rotuloDoDia } from '../lib/noticias';
import { medicaoAtiva, registrarUso } from '../lib/uso';
import { LinkDaMateria } from './NoticiasJuridicas';

const POR_VEZ = 20;
const QUINZE_MINUTOS = 15 * 60 * 1000;
const FOCAVEIS = 'a[href], button:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

interface Props {
  aberta: boolean;
  onFechar: () => void;
  abertos: Set<string>;
  onAbrirLink: (id: string) => void;
  /** de quem é a sessão: trocou a pessoa ou o escritório, a lista recomeça vazia */
  dono: string;
}

export function NoticiasLista({ aberta, onFechar, abertos, onAbrirLink, dono }: Props) {
  const [filtros, setFiltros] = useState<FiltrosNoticias>({});
  const [itens, setItens] = useState<GrupoNoticia[]>([]);
  const [resposta, setResposta] = useState<ListaNoticias | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [carregando, setCarregando] = useState<'inicio' | 'mais' | null>(null);
  const [erro, setErro] = useState<'inicio' | 'mais' | null>(null);
  const [haNovas, setHaNovas] = useState(false);
  const pedido = useRef<AbortController | null>(null);
  const buscadoEm = useRef(0);
  const diaDaBusca = useRef('');
  const rolagem = useRef(0);
  const painel = useRef<HTMLDivElement>(null);
  const corpo = useRef<HTMLDivElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);

  const carregarInicio = useCallback(async (f: FiltrosNoticias) => {
    pedido.current?.abort();
    const ctrl = new AbortController();
    pedido.current = ctrl;
    setCarregando('inicio');
    setErro(null);
    try {
      const r = await noticiasApi.lista({ ...f, limite: POR_VEZ }, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setItens(r.itens);
      setResposta(r);
      setCursor(r.proximo_cursor);
      setHaNovas(false);
      buscadoEm.current = Date.now();
      diaDaBusca.current = new Date().toDateString();
      rolagem.current = 0;
      if (corpo.current) corpo.current.scrollTop = 0;
    } catch {
      if (ctrl.signal.aborted) return;
      setErro('inicio');
    } finally {
      if (!ctrl.signal.aborted) setCarregando(null);
    }
  }, []);

  const carregarMais = useCallback(async () => {
    if (!cursor) return;
    pedido.current?.abort();
    const ctrl = new AbortController();
    pedido.current = ctrl;
    setCarregando('mais');
    setErro(null);
    try {
      const r = await noticiasApi.lista({ ...filtros, cursor, limite: POR_VEZ }, ctrl.signal);
      if (ctrl.signal.aborted) return;
      // um grupo nunca aparece duas vezes, mesmo que a página venha com algo que já está na tela
      setItens((atuais) => { const ja = new Set(atuais.map((g) => g.grupo_id)); return [...atuais, ...r.itens.filter((g) => !ja.has(g.grupo_id))]; });
      setResposta((antes) => (antes ? { ...antes, estado: r.estado, verificado_em: r.verificado_em, fontes_atrasadas: r.fontes_atrasadas } : r));
      setCursor(r.proximo_cursor);
      if (r.novas > 0) setHaNovas(true);
    } catch (e) {
      if (ctrl.signal.aborted) return;
      // o ponto da lista venceu (ex.: a aba ficou aberta por muito tempo): recomeça do início, com os mesmos filtros
      if (e instanceof ErroApi && e.status === 400) { void carregarInicio(filtros); return; }
      setErro('mais');
    } finally {
      if (!ctrl.signal.aborted) setCarregando(null);
    }
  }, [cursor, filtros, carregarInicio]);

  // outra pessoa ou outro escritório: nada da lista anterior fica guardado
  useEffect(() => {
    pedido.current?.abort();
    setFiltros({}); setItens([]); setResposta(null); setCursor(null); setErro(null); setHaNovas(false);
    buscadoEm.current = 0;
  }, [dono]);

  // abriu: busca se ainda não buscou, se passou de 15 minutos ou se o dia virou; senão mostra o que já estava carregado
  useEffect(() => {
    if (!aberta) return;
    const vencida = Date.now() - buscadoEm.current >= QUINZE_MINUTOS || diaDaBusca.current !== new Date().toDateString();
    if (!buscadoEm.current || vencida) void carregarInicio(filtros);
    // os filtros só disparam busca em mudarFiltros (abaixo): aqui interessa só o momento de abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberta, dono]);

  useEffect(() => () => pedido.current?.abort(), []);

  // voltou do site do veículo depois de um tempo: confere se há novidade, sem mexer no que está na tela
  useEffect(() => {
    if (!aberta) return undefined;
    const aoVoltar = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - buscadoEm.current < QUINZE_MINUTOS || carregando) return;
      buscadoEm.current = Date.now();
      try {
        const r = await noticiasApi.lista({ ...filtros, limite: 1 });
        if (r.itens[0] && r.itens[0].grupo_id !== itens[0]?.grupo_id) setHaNovas(true);
      } catch { /* a conferência é só um aviso: se falhar, a lista continua como está */ }
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [aberta, filtros, itens, carregando]);

  // foco no título ao abrir; Escape fecha; Tab não sai do painel
  useEffect(() => {
    if (!aberta) return undefined;
    titulo.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onFechar(); return; }
      if (e.key !== 'Tab' || !painel.current) return;
      const focaveis = [...painel.current.querySelectorAll<HTMLElement>(FOCAVEIS)].filter((el) => el.offsetParent !== null);
      if (!focaveis.length) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      const atual = document.activeElement;
      if (e.shiftKey && (atual === primeiro || atual === titulo.current)) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && atual === ultimo) { e.preventDefault(); primeiro.focus(); }
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [aberta, onFechar]);

  // a rolagem volta para onde estava quando o painel é reaberto
  useLayoutEffect(() => {
    if (aberta && corpo.current) corpo.current.scrollTop = rolagem.current;
  }, [aberta]);

  if (!aberta) return null;

  const mudarFiltros = (novo: FiltrosNoticias) => {
    if (novo.area || novo.fonte) registrarUso('nt_filtro'); // conta que filtrou; qual filtro, não
    setFiltros(novo); void carregarInicio(novo);
  };
  const comFiltro = !!(filtros.area || filtros.fonte);
  const fuso = resposta?.fuso || 'America/Sao_Paulo';
  const hoje = resposta?.data_local || '';
  const nomeDaArea = new Map((resposta?.filtros.areas || []).map((a) => [a.id, a.nome]));
  let diaAnterior = '';

  return (
    <div className="oj-nl-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      <div ref={painel} className="oj-nl" role="dialog" aria-modal="true" aria-labelledby="oj-nl-nome">
        <header className="oj-nl-cab">
          <div className="min-w-0">
            <h2 id="oj-nl-nome" ref={titulo} tabIndex={-1}>Notícias jurídicas</h2>
            <p>Últimas dos últimos sete dias, da mais recente para a mais antiga.</p>
          </div>
          <button type="button" className="sl-icone-btn oj-nl-fechar" onClick={onFechar} aria-label="Fechar as notícias"><X className="w-4 h-4" /></button>
        </header>

        <div className="oj-nl-filtros">
          <label>
            <span>Área</span>
            <select className="k-select" value={filtros.area || ''} disabled={!resposta} onChange={(e) => mudarFiltros({ ...filtros, area: e.target.value || undefined })}>
              <option value="">Todas</option>
              {(resposta?.filtros.areas || []).map((a) => <option key={a.id} value={a.id}>{a.nome}</option>)}
            </select>
          </label>
          <label>
            <span>Fonte</span>
            <select className="k-select" value={filtros.fonte || ''} disabled={!resposta} onChange={(e) => mudarFiltros({ ...filtros, fonte: e.target.value || undefined })}>
              <option value="">Todas</option>
              {(resposta?.filtros.fontes || []).map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
            </select>
          </label>
          {comFiltro && <button type="button" className="oj-nl-limpar" onClick={() => mudarFiltros({})}>Limpar filtros</button>}
        </div>

        <div ref={corpo} className="oj-nl-corpo" onScroll={(e) => { rolagem.current = e.currentTarget.scrollTop; }}>
          {haNovas && (
            <div className="oj-nl-novas">
              <button type="button" onClick={() => void carregarInicio(filtros)}>
                <RefreshCw className="w-4 h-4" strokeWidth={1.8} aria-hidden="true" />Ver novas notícias
              </button>
            </div>
          )}

          <div aria-live="polite" className="sr-only">
            {carregando === 'inicio' ? 'Carregando as notícias…' : carregando === 'mais' ? 'Carregando mais notícias…' : resposta ? `${itens.length} ${itens.length === 1 ? 'notícia na lista' : 'notícias na lista'}.${haNovas ? ' Há notícias novas: use o botão Ver novas notícias.' : ''}` : ''}
          </div>

          {carregando === 'inicio' && itens.length === 0 && (
            <div className="oj-nt-espera" aria-hidden="true">{[0, 1, 2, 3].map((i) => <span key={i} className="oj-nt-osso" />)}</div>
          )}

          {erro === 'inicio' && (
            <div className="oj-nt-aviso" role="alert">
              <p>Não foi possível carregar as notícias.</p>
              <button type="button" className="k-botao" onClick={() => void carregarInicio(filtros)}>
                <RefreshCw className="w-4 h-4" strokeWidth={1.8} aria-hidden="true" />Tentar novamente
              </button>
            </div>
          )}

          {!erro && !carregando && resposta && itens.length === 0 && (
            <div className="oj-nt-aviso">
              <p>{comFiltro ? 'Nenhuma notícia com estes filtros.' : 'Nenhuma notícia nos últimos sete dias.'}</p>
              {comFiltro && <button type="button" className="k-botao" onClick={() => mudarFiltros({})}>Limpar filtros</button>}
            </div>
          )}

          {erro !== 'inicio' && itens.length > 0 && (
            <ol className="oj-nl-lista" data-esmaecida={carregando === 'inicio'}>
              {itens.map((g) => {
                const novoDia = g.dia_local !== diaAnterior;
                diaAnterior = g.dia_local;
                const areas = g.areas.map((a) => nomeDaArea.get(a)).filter((n) => n && n !== 'Geral');
                const etiqueta = etiquetaDoTipo(g);
                return (
                  <li key={g.grupo_id}>
                    {novoDia && <h3 className="oj-nl-dia">{rotuloDoDia(g.dia_local, hoje)}</h3>}
                    <article className="oj-nl-item">
                      <p className="oj-nt-meta">
                        <span>{g.fonte}</span>
                        <time dateTime={g.publicado_em}>{horaNoFuso(g.publicado_em, fuso)}</time>
                        {areas.length > 0 && <span>{areas.join(', ')}</span>}
                        {etiqueta && <span className="oj-nl-etiqueta">{etiqueta}</span>}
                      </p>
                      <LinkDaMateria materia={g} aberto={abertos.has(g.artigo_id)} onAbrir={onAbrirLink} className="oj-nt-titulo oj-nl-titulo" />
                      {g.outras_fontes.length > 0 && (
                        <p className="oj-nl-tambem">
                          <span>Também em</span>
                          {g.outras_fontes.map((o) => (
                            <LinkDaMateria key={o.artigo_id} materia={o} aberto={abertos.has(o.artigo_id)} onAbrir={onAbrirLink} className="oj-nt-outra">{o.fonte}</LinkDaMateria>
                          ))}
                        </p>
                      )}
                    </article>
                  </li>
                );
              })}
            </ol>
          )}

          {erro === 'mais' && (
            <div className="oj-nt-aviso" role="alert">
              <p>Não foi possível carregar mais notícias.</p>
              <button type="button" className="k-botao" onClick={() => void carregarMais()}>Tentar novamente</button>
            </div>
          )}

          {cursor && erro !== 'mais' && itens.length > 0 && (
            <button type="button" className="k-botao oj-nl-mais" onClick={() => void carregarMais()} disabled={carregando !== null}>
              {carregando === 'mais' ? 'Carregando…' : 'Mostrar mais'}
            </button>
          )}

          {resposta && (
            <footer className="oj-nl-rodape">
              <h3>Fontes e critérios</h3>
              <p>
                Os destaques da Área de trabalho consideram a atualidade, o tipo de publicação, a cobertura por mais de um veículo e a
                variedade de veículos. Esta lista mostra tudo o que saiu nos últimos sete dias, sem seleção.
              </p>
              <p>
                Notícias dos tribunais e do Legislativo vêm dos canais oficiais de cada órgão. Reportagens são dos veículos jornalísticos.
                Opiniões aparecem marcadas e ficam fora dos destaques. O OpenJus mostra só o título, a data e o link: a matéria abre no site de origem.
              </p>
              <p>
                <strong>Fontes:</strong> {resposta.filtros.fontes.map((f) => f.nome).join(', ') || 'nenhuma ligada'}.
                {resposta.fontes_atrasadas.length > 0 && (
                  <> <span className="oj-nl-atraso">Sem conferência recente: {resposta.fontes_atrasadas.map((f) => f.nome).join(', ')}.</span></>
                )}
              </p>
              {medicaoAtiva() && (
                <p>
                  <strong>Medição do piloto:</strong> para saber se este bloco é útil, o OpenJus conta, por dia, se você o viu e
                  quantas matérias abriu. Não registra quais matérias, nem os filtros que você escolheu.
                </p>
              )}
              {resposta.portais.length > 0 && (
                <p className="oj-nl-portais">
                  <strong>Consultar portais:</strong>
                  {resposta.portais.map((p) => (
                    <a key={p.url} href={p.url} target="_blank" rel="noopener noreferrer" className="oj-nt-outra">
                      <span>{p.nome}</span><span className="sr-only"> (página inicial, abre em nova aba)</span>
                    </a>
                  ))}
                  <span>Ainda não integrados: o link abre a página inicial do portal.</span>
                </p>
              )}
            </footer>
          )}
        </div>
      </div>
    </div>
  );
}
