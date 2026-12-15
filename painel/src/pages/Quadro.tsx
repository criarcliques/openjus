// QUADRO — as tarefas do escritório em colunas (A fazer, Fazendo, Aguardando, Feito).
// Arrasta com o mouse ou move pelo teclado (setas dentro do cartão). "Feito" conclui a tarefa.
import { ChipEtiqueta, EtiquetasDoItem, FiltroEtiquetas, useFiltroEtiquetas } from '../components/Etiquetas';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, CalendarClock, Plus, Sparkles, Trash2 } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { quadroApi, type CartaoTarefa, type ColunaQuadro, type Etapa } from '../lib/api-openjus';
import { diffDiasIso } from '../lib/format';
import { Avatar, Botao, Busca, Campo, dataBr, Modal, Pagina, Pilula, Topo } from '../ui/kit';

const ORDEM: Etapa[] = ['a_fazer', 'fazendo', 'aguardando', 'feito'];

function prazoDoCartao(t: CartaoTarefa): { rotulo: string; tom?: 'urgente' | 'alerta' | 'ok' } | null {
  if (t.etapa === 'feito') return { rotulo: 'Concluída', tom: 'ok' };
  if (!t.vencimento) return null;
  const d = diffDiasIso(t.vencimento.slice(0, 10));
  if (d < 0) return { rotulo: `Atrasada ${-d}d`, tom: 'urgente' };
  if (d === 0) return { rotulo: 'Hoje', tom: 'urgente' };
  if (d === 1) return { rotulo: 'Amanhã', tom: 'alerta' };
  if (d <= 7) return { rotulo: `Em ${d} dias`, tom: 'alerta' };
  return { rotulo: dataBr(t.vencimento) };
}

export function PaginaQuadro({ sessao, onAtualizarResumo }: { sessao: SessaoRito; onAtualizarResumo?: () => void }) {
  const [colunas, setColunas] = useState<ColunaQuadro[]>([]);
  const [de, setDe] = useState<'eu' | 'todos'>(sessao.permissoes.juridico ? 'todos' : 'eu');
  const [busca, setBusca] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [sobre, setSobre] = useState<{ etapa: Etapa; antes: number | null } | null>(null);
  const [aberta, setAberta] = useState<CartaoTarefa | null>(null);
  const [novaEm, setNovaEm] = useState<Etapa | null>(null);
  const [tituloNovo, setTituloNovo] = useState('');
  const aviso = useRef<HTMLDivElement>(null);
  const [versaoEtq, setVersaoEtq] = useState(0);
  const etq = useFiltroEtiquetas('tarefa', versaoEtq);

  async function carregar() {
    try { setColunas((await quadroApi.ler(de)).colunas); setErro(null); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível carregar o quadro.'); }
    finally { setCarregando(false); }
  }
  useEffect(() => { void carregar(); }, [de]);

  const termo = busca.trim().toLowerCase();
  const visiveis = useMemo(() => colunas.map((c) => ({
    ...c,
    tarefas: c.tarefas.filter((t) => etq.passa(t.id) && (!termo || `${t.titulo} ${t.cliente_nome || ''} ${t.numero_cnj || ''} ${t.responsavel_nome || ''}`.toLowerCase().includes(termo))),
  })), [colunas, termo, etq.passa]);

  async function mover(id: number, etapa: Etapa, antes: number | null = null) {
    // muda na tela na hora; se a API recusar, recarrega
    setColunas((cs) => {
      const cartao = cs.flatMap((c) => c.tarefas).find((t) => t.id === id);
      if (!cartao) return cs;
      return cs.map((c) => {
        const sem = c.tarefas.filter((t) => t.id !== id);
        if (c.id !== etapa) return { ...c, tarefas: sem };
        const i = antes ? sem.findIndex((t) => t.id === antes) : -1;
        const novo = { ...cartao, etapa };
        return { ...c, tarefas: i >= 0 ? [...sem.slice(0, i), novo, ...sem.slice(i)] : [...sem, novo] };
      });
    });
    try {
      await quadroApi.mover(id, etapa, antes);
      if (aviso.current) aviso.current.textContent = `Tarefa movida para ${colunas.find((c) => c.id === etapa)?.nome || etapa}.`;
      onAtualizarResumo?.();
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível mover a tarefa.'); }
    void carregar();
  }

  async function criar(etapa: Etapa) {
    const titulo = tituloNovo.trim();
    if (!titulo) { setNovaEm(null); return; }
    try {
      const { tarefa } = await quadroApi.criar({ titulo });
      if (etapa !== 'a_fazer') await quadroApi.mover(tarefa.id, etapa);
      setTituloNovo(''); setNovaEm(null); await carregar(); onAtualizarResumo?.();
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível criar a tarefa.'); }
  }

  const total = colunas.filter((c) => c.id !== 'feito').reduce((s, c) => s + c.tarefas.length, 0);

  return (
    <Pagina>
      <Topo
        titulo="Quadro"
        sub="Arraste os cartões entre as colunas. Publicações novas entram aqui sozinhas, já com prazo sugerido."
        lado={total > 0 ? <Pilula semPonto>{total === 1 ? '1 tarefa aberta' : `${total} tarefas abertas`}</Pilula> : undefined}
        acoes={
          <div className="oj-acoes-linha">
            <Busca valor={busca} onChange={setBusca} placeholder="Tarefa, cliente ou processo" />
            {sessao.permissoes.juridico && (
              <nav className="k-abas" aria-label="De quem">
                <button type="button" data-ativo={de === 'todos'} onClick={() => setDe('todos')}>Escritório</button>
                <button type="button" data-ativo={de === 'eu'} onClick={() => setDe('eu')}>Minhas</button>
              </nav>
            )}
          </div>
        }
      />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      <div ref={aviso} className="sr-only" aria-live="polite" />
      <FiltroEtiquetas usadas={etq.usadas} ativa={etq.ativa} onMudar={etq.setAtiva} />

      {carregando ? <div className="k-vazio">Carregando…</div> : (
        <div className="oj-quadro" role="list" aria-label="Colunas do quadro">
          {visiveis.map((c) => (
            <section
              key={c.id}
              role="listitem"
              className="oj-coluna"
              data-sobre={sobre?.etapa === c.id && arrastando !== null}
              onDragOver={(e) => { e.preventDefault(); if (sobre?.etapa !== c.id || sobre.antes !== null) setSobre({ etapa: c.id, antes: null }); }}
              onDrop={(e) => { e.preventDefault(); const id = arrastando; const alvo = sobre; setArrastando(null); setSobre(null); if (id !== null) void mover(id, c.id, alvo?.etapa === c.id ? alvo.antes : null); }}
            >
              <header className="oj-coluna-cab">
                <h2>{c.nome}</h2>
                <span className="oj-contagem">{c.tarefas.length}</span>
                <button type="button" className="sl-icone-btn ml-auto" aria-label={`Nova tarefa em ${c.nome}`} onClick={() => { setNovaEm(c.id); setTituloNovo(''); }}><Plus className="w-4 h-4" /></button>
              </header>
              {novaEm === c.id && (
                <form className="oj-cartao oj-cartao-novo" onSubmit={(e) => { e.preventDefault(); void criar(c.id); }}>
                  <input autoFocus className="k-input" placeholder="O que precisa ser feito?" value={tituloNovo} maxLength={200}
                    onChange={(e) => setTituloNovo(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNovaEm(null); }} aria-label="Título da tarefa" />
                  <div className="flex gap-2 justify-end">
                    <button type="button" className="sl-btn-claro sl-btn-mini" onClick={() => setNovaEm(null)}>Cancelar</button>
                    <button type="submit" className="sl-btn-escuro sl-btn-mini">Adicionar</button>
                  </div>
                </form>
              )}
              <div className="oj-cartoes">
                {c.tarefas.map((t) => {
                  const p = prazoDoCartao(t);
                  const i = ORDEM.indexOf(t.etapa);
                  return (
                    <article
                      key={t.id}
                      className="oj-cartao"
                      draggable
                      tabIndex={0}
                      data-arrastando={arrastando === t.id}
                      data-alvo={sobre?.antes === t.id && arrastando !== t.id}
                      aria-label={`${t.titulo}. Coluna ${c.nome}. Enter abre; setas esquerda e direita movem.`}
                      onDragStart={(e) => { setArrastando(t.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(t.id)); }}
                      onDragEnd={() => { setArrastando(null); setSobre(null); }}
                      onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); if (sobre?.antes !== t.id) setSobre({ etapa: c.id, antes: t.id }); }}
                      onClick={() => setAberta(t)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter') { e.preventDefault(); setAberta(t); }
                        if (e.key === 'ArrowRight' && i < ORDEM.length - 1) { e.preventDefault(); void mover(t.id, ORDEM[i + 1]); }
                        if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); void mover(t.id, ORDEM[i - 1]); }
                      }}
                    >
                      <div className="oj-cartao-titulo">{t.numero_cnj && t.titulo.endsWith(` · ${t.numero_cnj}`) ? t.titulo.slice(0, -(t.numero_cnj.length + 3)) : t.titulo}</div>
                      {(t.cliente_nome || t.numero_cnj) && <div className="oj-cartao-sub">{t.cliente_nome}{t.cliente_nome && t.numero_cnj ? ' · ' : ''}{t.numero_cnj && <span className="oj-mono">{t.numero_cnj}</span>}</div>}
                      {etq.doItem(t.id).length > 0 && <div className="oj-etiquetas">{etq.doItem(t.id).map((e) => <ChipEtiqueta key={e.id} e={e} />)}</div>}
                      <div className="oj-cartao-pe">
                        {p && <Pilula tom={p.tom}>{p.rotulo}</Pilula>}
                        {t.origem === 'automacao' && <span className="oj-tag" title="Criada a partir de uma publicação"><Sparkles className="w-3 h-3" />Publicação</span>}
                        <span className="ml-auto flex items-center gap-1">
                          {i > 0 && <button type="button" className="oj-seta" aria-label="Mover para a coluna anterior" onClick={(e) => { e.stopPropagation(); void mover(t.id, ORDEM[i - 1]); }}><ArrowLeft className="w-3.5 h-3.5" /></button>}
                          {i < ORDEM.length - 1 && <button type="button" className="oj-seta" aria-label="Mover para a próxima coluna" onClick={(e) => { e.stopPropagation(); void mover(t.id, ORDEM[i + 1]); }}><ArrowRight className="w-3.5 h-3.5" /></button>}
                          {t.responsavel_nome && <span title={t.responsavel_nome}><Avatar nome={t.responsavel_nome} tamanho={22} /></span>}
                        </span>
                      </div>
                    </article>
                  );
                })}
                {!c.tarefas.length && novaEm !== c.id && <p className="oj-coluna-vazia">{termo || etq.ativa !== null ? 'Nada com esse filtro.' : c.id === 'feito' ? 'O que for concluído aparece aqui por 14 dias.' : 'Solte um cartão aqui.'}</p>}
              </div>
            </section>
          ))}
        </div>
      )}

      {aberta && <EditarTarefa tarefa={aberta} onFechar={() => { setAberta(null); setVersaoEtq((v) => v + 1); }} onSalvo={() => { setAberta(null); setVersaoEtq((v) => v + 1); void carregar(); onAtualizarResumo?.(); }} />}
    </Pagina>
  );
}

function EditarTarefa({ tarefa, onFechar, onSalvo }: { tarefa: CartaoTarefa; onFechar: () => void; onSalvo: () => void }) {
  const [titulo, setTitulo] = useState(tarefa.titulo);
  const [descricao, setDescricao] = useState(tarefa.descricao || '');
  const [vencimento, setVencimento] = useState(tarefa.vencimento?.slice(0, 10) || '');
  const [etapa, setEtapa] = useState<Etapa>(tarefa.etapa);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    setSalvando(true);
    try {
      await quadroApi.editar(tarefa.id, { titulo: titulo.trim(), descricao: descricao.trim() || null, vencimento: vencimento || null });
      if (etapa !== tarefa.etapa) await quadroApi.mover(tarefa.id, etapa);
      onSalvo();
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível salvar.'); setSalvando(false); }
  }
  async function cancelar() {
    if (!window.confirm('Cancelar esta tarefa? Ela sai do quadro.')) return;
    try { await quadroApi.cancelar(tarefa.id); onSalvo(); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível cancelar.'); }
  }

  return (
    <Modal titulo="Tarefa" sub={[tarefa.cliente_nome, tarefa.numero_cnj].filter(Boolean).join(' · ') || undefined} onFechar={onFechar} largura={560}
      rodape={<>
        <Botao icone={Trash2} onClick={() => void cancelar()}>Cancelar tarefa</Botao>
        <span className="flex-1" />
        <Botao onClick={onFechar}>Fechar</Botao>
        <Botao escuro disabled={salvando || !titulo.trim()} onClick={() => void salvar()}>Salvar</Botao>
      </>}>
      <div className="k-form p-5">
        {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
        {tarefa.origem === 'automacao' && <div className="oj-nota"><CalendarClock className="w-4 h-4 mt-0.5 shrink-0" />Tarefa criada a partir de uma publicação. Revise o prazo calculado antes de confirmar.</div>}
        <Campo rotulo="Título"><input className="k-input" value={titulo} maxLength={200} onChange={(e) => setTitulo(e.target.value)} /></Campo>
        <EtiquetasDoItem entidade="tarefa" id={tarefa.id} />
        <Campo rotulo="Descrição"><textarea className="k-textarea" rows={7} value={descricao} maxLength={5000} onChange={(e) => setDescricao(e.target.value)} /></Campo>
        <div className="k-form k-form-2">
          <Campo rotulo="Vencimento"><input type="date" className="k-input" value={vencimento} onChange={(e) => setVencimento(e.target.value)} /></Campo>
          <Campo rotulo="Coluna">
            <select value={etapa} onChange={(e) => setEtapa(e.target.value as Etapa)}>
              <option value="a_fazer">A fazer</option><option value="fazendo">Fazendo</option><option value="aguardando">Aguardando</option><option value="feito">Feito</option>
            </select>
          </Campo>
        </div>
      </div>
    </Modal>
  );
}
