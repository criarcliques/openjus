// OPENJUS IA — o assistente do escritório. A pessoa pergunta em português; a IA consulta agenda, prazos, publicações,
// processos, clientes, assinaturas e honorários (só o que quem pergunta pode ver) e responde em fluxo. Só consulta: não
// cria nada sozinha: monta a proposta (tarefa, compromisso, prazo) e a pessoa confirma. Não envia mensagem a ninguém.
import { Fragment, useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AlertTriangle, ArrowUp, Check, Copy, Loader2, Lock, Plus, Square, ThumbsDown, ThumbsUp, Trash2, X } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { iaApi, type ConversaIa, type EstadoIa, type ParteIa } from '../lib/api-ia';
import { transmitir, type CartaoIa, type PropostaIa } from '../lib/ia/stream';
import { consumirPergunta, EVENTO_PERGUNTA } from '../lib/voz/ponte';
import { Botao, Pagina, Topo, Vazio } from '../ui/kit';
import { OjIa } from '../ui/icones';
import '../ui/ia.css';

interface Fala {
  chave: string;
  id: number | null;
  papel: 'usuario' | 'assistente';
  texto: string;
  partes: ParteIa[];
  cartoes: CartaoIa[];
  estado: 'ok' | 'cancelada' | 'erro' | 'andando';
  erro: string | null;
  nota: -1 | 1 | null;
}
const msg = (e: unknown, p: string) => (e instanceof ErroApi || e instanceof Error ? e.message : p);
let serie = 0;
const novaChave = () => `f${(serie += 1)}`;

// ---------- Markdown enxuto e seguro: vira elemento React, nunca HTML cru ----------
function emLinha(texto: string): ReactNode[] {
  return texto.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).filter(Boolean).map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**') && p.length > 4) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.startsWith('`') && p.endsWith('`') && p.length > 2) return <code key={i}>{p.slice(1, -1)}</code>;
    return <Fragment key={i}>{p}</Fragment>;
  });
}
function Markdown({ texto }: { texto: string }) {
  const blocos: ReactNode[] = [];
  const linhas = texto.replace(/\r/g, '').split('\n');
  let i = 0;
  while (i < linhas.length) {
    const l = linhas[i];
    if (!l.trim()) { i += 1; continue; }
    if (l.startsWith('```')) {
      const corpo: string[] = [];
      i += 1;
      while (i < linhas.length && !linhas[i].startsWith('```')) { corpo.push(linhas[i]); i += 1; }
      i += 1;
      blocos.push(<pre key={blocos.length}>{corpo.join('\n')}</pre>);
    } else if (/^#{1,4}\s/.test(l)) {
      blocos.push(<h4 key={blocos.length}>{emLinha(l.replace(/^#{1,4}\s+/, ''))}</h4>);
      i += 1;
    } else if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const numerada = /^\s*\d+[.)]\s+/.test(l);
      const itens: string[] = [];
      while (i < linhas.length && /^\s*([-*•]|\d+[.)])\s+/.test(linhas[i])) { itens.push(linhas[i].replace(/^\s*([-*•]|\d+[.)])\s+/, '')); i += 1; }
      const filhos = itens.map((t, n) => <li key={n}>{emLinha(t)}</li>);
      blocos.push(numerada ? <ol key={blocos.length}>{filhos}</ol> : <ul key={blocos.length}>{filhos}</ul>);
    } else {
      const par: string[] = [];
      while (i < linhas.length && linhas[i].trim() && !/^(```|#{1,4}\s|\s*([-*•]|\d+[.)])\s+)/.test(linhas[i])) { par.push(linhas[i]); i += 1; }
      blocos.push(<p key={blocos.length}>{par.map((t, n) => <Fragment key={n}>{n > 0 && <br />}{emLinha(t)}</Fragment>)}</p>);
    }
  }
  return <>{blocos}</>;
}

function Cartao({ cartao }: { cartao: CartaoIa }) {
  return (
    <div className="ia-cartao">
      <div className="ia-cartao-topo">
        <span>{cartao.titulo}</span>
        {cartao.destino && <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('rito:ir', { detail: cartao.destino }))}>Abrir no sistema</button>}
      </div>
      <ul>
        {cartao.itens.map((it, i) => (
          <li key={i}>{it.marca && <i data-marca={it.marca}>{it.marca}</i>}<b>{it.principal}</b>{it.detalhe && <small>{it.detalhe}</small>}</li>
        ))}
      </ul>
    </div>
  );
}

const NOME_PROPOSTA: Record<PropostaIa['tipo'], string> = { tarefa: 'Tarefa', compromisso: 'Compromisso', prazo: 'Prazo' };
const DESTINO_PROPOSTA: Record<PropostaIa['tipo'], string> = { tarefa: 'agenda', compromisso: 'agenda', prazo: 'prazos' };

/** A IA propõe; só o clique em Confirmar cria. */
function Proposta({ proposta, onDecidida }: { proposta: PropostaIa; onDecidida: (p: PropostaIa) => void }) {
  const [ocupado, setOcupado] = useState<'confirmar' | 'descartar' | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const decidir = async (acao: 'confirmar' | 'descartar') => {
    setOcupado(acao); setErro(null);
    try { onDecidida({ ...proposta, ...(await iaApi.decidirProposta(proposta.id, acao)).proposta }); } catch (e) { setErro(msg(e, 'Não foi possível concluir.')); } finally { setOcupado(null); }
  };
  return (
    <div className="ia-proposta" data-estado={proposta.estado}>
      <div className="ia-proposta-topo"><span>Proposta de {NOME_PROPOSTA[proposta.tipo].toLowerCase()}</span>
        {proposta.estado === 'confirmada' && <b><Check className="w-3.5 h-3.5" /> Criado</b>}
        {proposta.estado === 'descartada' && <b>Descartada</b>}
        {proposta.estado === 'expirada' && <b>Venceu</b>}
      </div>
      <h5>{proposta.titulo}</h5>
      <dl>{proposta.linhas.map((l, i) => <Fragment key={i}><dt>{l.rotulo}</dt><dd>{l.valor}</dd></Fragment>)}</dl>
      {proposta.aviso && proposta.estado === 'pendente' && <p className="ia-proposta-aviso">{proposta.aviso}</p>}
      {erro && <div className="ia-erro"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /><span>{erro}</span></div>}
      {proposta.estado === 'pendente' && (
        <div className="ia-proposta-acoes">
          <Botao escuro icone={Check} disabled={!!ocupado} onClick={() => void decidir('confirmar')}>{ocupado === 'confirmar' ? 'Criando…' : `Confirmar e criar`}</Botao>
          <Botao disabled={!!ocupado} onClick={() => void decidir('descartar')}>Descartar</Botao>
          <small>Nada é criado antes de você confirmar.</small>
        </div>
      )}
      {proposta.estado === 'confirmada' && (
        <div className="ia-proposta-acoes"><Botao onClick={() => window.dispatchEvent(new CustomEvent('rito:ir', { detail: DESTINO_PROPOSTA[proposta.tipo] }))}>Abrir em {proposta.tipo === 'prazo' ? 'Prazos' : 'Agenda'}</Botao></div>
      )}
    </div>
  );
}

export function PaginaOpenJusIA({ sessao }: { sessao: SessaoRito }) {
  const [estado, setEstado] = useState<EstadoIa | null>(null);
  const [conversas, setConversas] = useState<ConversaIa[]>([]);
  const [conversaId, setConversaId] = useState<number | null>(null);
  const [falas, setFalas] = useState<Fala[]>([]);
  const [propostas, setPropostas] = useState<Record<number, PropostaIa>>({});
  const guardarProposta = (p: PropostaIa) => setPropostas((ps) => ({ ...ps, [p.id]: p }));
  const [texto, setTexto] = useState('');
  const [respondendo, setRespondendo] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [copiada, setCopiada] = useState<string | null>(null);
  const parada = useRef<AbortController | null>(null);
  const rolo = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const grudado = useRef(true); // segue o fim da conversa enquanto a pessoa não rola para cima

  const carregarConversas = useCallback(async () => { try { setConversas((await iaApi.conversas()).conversas); } catch { /* a lista é acessória */ } }, []);
  useEffect(() => {
    iaApi.estado().then(setEstado).catch((e) => setAviso(msg(e, 'Não foi possível carregar o OpenJus IA.')));
    void carregarConversas();
    return () => parada.current?.abort();
  }, [carregarConversas]);
  useEffect(() => { if (grudado.current && rolo.current) rolo.current.scrollTop = rolo.current.scrollHeight; }, [falas]);
  useEffect(() => { const c = campo.current; if (c) { c.style.height = 'auto'; c.style.height = `${Math.min(c.scrollHeight, 180)}px`; } }, [texto]);

  const abrir = async (id: number) => {
    if (respondendo) return;
    try {
      const r = await iaApi.conversa(id);
      setConversaId(id);
      setFalas(r.mensagens.map((m) => ({ chave: novaChave(), id: m.id, papel: m.papel, texto: m.conteudo, partes: m.partes || [], cartoes: [], estado: m.estado, erro: m.erro, nota: m.nota })));
      setPropostas(Object.fromEntries((r.propostas || []).map((p) => [p.id, p])));
      setAviso(null);
      grudado.current = true;
    } catch (e) { setAviso(msg(e, 'Não foi possível abrir a conversa.')); }
  };
  const nova = () => { if (respondendo) return; setConversaId(null); setFalas([]); setAviso(null); campo.current?.focus(); };
  const apagar = async (id: number) => {
    if (!window.confirm('Apagar esta conversa? Não dá para desfazer.')) return;
    try { await iaApi.apagar(id); if (id === conversaId) { setConversaId(null); setFalas([]); } await carregarConversas(); } catch (e) { setAviso(msg(e, 'Não foi possível apagar.')); }
  };

  const enviar = async (pergunta: string) => {
    const t = pergunta.trim();
    if (!t || respondendo) return;
    const chave = novaChave();
    const mudar = (fn: (f: Fala) => Fala) => setFalas((fs) => fs.map((f) => (f.chave === chave ? fn(f) : f)));
    setFalas((fs) => [...fs,
      { chave: novaChave(), id: null, papel: 'usuario', texto: t, partes: [], cartoes: [], estado: 'ok', erro: null, nota: null },
      { chave, id: null, papel: 'assistente', texto: '', partes: [], cartoes: [], estado: 'andando', erro: null, nota: null }]);
    setTexto('');
    setAviso(null);
    setRespondendo(true);
    grudado.current = true;
    const ctrl = new AbortController();
    parada.current = ctrl;
    let terminou = false;
    try {
      await transmitir({ texto: t, conversa_id: conversaId }, (e) => {
        if (e.evento === 'inicio') setConversaId(e.dados.conversa_id);
        else if (e.evento === 'texto') mudar((f) => ({ ...f, texto: f.texto + e.dados.delta }));
        else if (e.evento === 'ferramenta_inicio') mudar((f) => ({ ...f, partes: [...f.partes, { tipo: 'ferramenta', nome: e.dados.id, chip: e.dados.chip, resumo: '', estado: 'andando' }] }));
        else if (e.evento === 'ferramenta_fim') mudar((f) => ({ ...f,
          partes: f.partes.map((p) => (p.tipo === 'ferramenta' && p.nome === e.dados.id ? { ...p, resumo: e.dados.resumo, estado: e.dados.estado } : p)),
          cartoes: e.dados.cartao ? [...f.cartoes, e.dados.cartao] : f.cartoes }));
        else if (e.evento === 'proposta') { guardarProposta(e.dados); mudar((f) => ({ ...f, partes: [...f.partes, { tipo: 'proposta', id: e.dados.id }] })); }
        else if (e.evento === 'habilidade') mudar((f) => ({ ...f, partes: [...f.partes, { tipo: 'habilidade', id: e.dados.id, titulo: e.dados.titulo }] }));
        else if (e.evento === 'erro') mudar((f) => ({ ...f, estado: 'erro', erro: e.dados.mensagem }));
        else if (e.evento === 'fim') { terminou = true; mudar((f) => ({ ...f, id: e.dados.mensagem_id, estado: f.estado === 'erro' ? 'erro' : e.dados.estado })); }
      }, ctrl.signal);
      if (!terminou) mudar((f) => ({ ...f, estado: ctrl.signal.aborted ? 'cancelada' : f.estado === 'erro' ? 'erro' : 'ok' }));
    } catch (e) {
      mudar((f) => ({ ...f, estado: 'erro', erro: msg(e, 'Não foi possível falar com a IA agora.') }));
    } finally {
      parada.current = null;
      setRespondendo(false);
      void carregarConversas();
      campo.current?.focus();
    }
  };
  // pergunta que veio da bolinha de voz: envia ao abrir a tela, ou na hora se a tela já está aberta
  const enviarRef = useRef(enviar);
  enviarRef.current = enviar;
  const ocupadoRef = useRef(respondendo);
  ocupadoRef.current = respondendo;
  useEffect(() => {
    // chegou no meio de outra resposta: fica no campo para a pessoa enviar depois (antes, a pergunta se perdia)
    const receber = () => { const t = consumirPergunta(); if (!t) return; if (ocupadoRef.current) setTexto(t); else void enviarRef.current(t); };
    receber();
    window.addEventListener(EVENTO_PERGUNTA, receber);
    return () => window.removeEventListener(EVENTO_PERGUNTA, receber);
  }, []);
  const aoTeclar = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void enviar(texto); } };
  const avaliar = async (f: Fala, nota: -1 | 1) => {
    if (!f.id) return;
    const novaNota = f.nota === nota ? null : nota;
    setFalas((fs) => fs.map((x) => (x.chave === f.chave ? { ...x, nota: novaNota } : x)));
    try { await iaApi.avaliar(f.id, novaNota ?? 0); } catch { setFalas((fs) => fs.map((x) => (x.chave === f.chave ? { ...x, nota: f.nota } : x))); }
  };
  const copiar = async (f: Fala) => { try { await navigator.clipboard.writeText(f.texto); setCopiada(f.chave); window.setTimeout(() => setCopiada(null), 1600); } catch { /* sem permissão de área de transferência */ } };
  const usarSugestao = (s: EstadoIa['sugestoes'][number]) => { if (s.completar) { setTexto(s.texto); campo.current?.focus(); } else void enviar(s.texto); };

  const primeiroNome = sessao.usuario.nome.split(' ')[0];
  const semIa = estado !== null && !estado.pronta;

  return (
    <Pagina>
      <Topo titulo="OpenJus IA" sub="Pergunte em português. A IA consulta o que você pode ver no escritório e responde. Para criar tarefa, compromisso ou prazo, ela monta a proposta e você confirma. Ela não envia mensagem a ninguém."
        acoes={<Botao icone={Plus} onClick={nova} disabled={respondendo}>Nova conversa</Botao>} />
      {semIa ? (
        <Vazio icone={OjIa} titulo="A IA do escritório ainda não está ligada">
          <p>{estado.pendencia} {sessao.permissoes.admin ? 'Ligue em Configurações › WhatsApp › IA.' : 'Peça ao responsável pelo escritório.'}</p>
          {sessao.permissoes.admin && <Botao escuro onClick={() => window.dispatchEvent(new CustomEvent('rito:ir', { detail: 'configuracoes' }))}>Abrir configurações</Botao>}
        </Vazio>
      ) : (
        <div className="ia">
          <aside className="ia-lado" aria-label="Conversas">
            <div className="ia-lista">
              {conversas.length === 0 && <p className="ia-lado-vazio">Suas conversas ficam aqui. Só você as vê.</p>}
              {conversas.map((c) => (
                <div key={c.id} className="ia-conv" role="button" tabIndex={0} aria-current={c.id === conversaId} onClick={() => void abrir(c.id)} onKeyDown={(e) => { if (e.key === 'Enter') void abrir(c.id); }}>
                  <span title={c.titulo}>{c.titulo}</span>
                  <button type="button" aria-label={`Apagar a conversa ${c.titulo}`} onClick={(e) => { e.stopPropagation(); void apagar(c.id); }}><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
            {estado && (
              <p className="ia-selo">
                <Lock className="w-3.5 h-3.5" />
                <span>{estado.local
                  ? `${estado.provedor} (${estado.modelo}) roda no servidor do escritório: nada sai daqui.`
                  : `${estado.provedor} (${estado.modelo}) é na nuvem: nomes, CPF, telefone e e-mail saem trocados por marcadores.`}</span>
              </p>
            )}
          </aside>

          <section className="ia-palco">
            <div className="ia-rolo" ref={rolo} onScroll={(e) => { const el = e.currentTarget; grudado.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
              {falas.length === 0 ? (
                <div className="ia-boas">
                  <h2>Olá, {primeiroNome}.<br /><em>O que você precisa saber hoje?</em></h2>
                  <p>Agenda, prazos, publicações, processos, clientes, assinaturas e honorários: pergunte como perguntaria a um colega. {estado && estado.habilidades > 0 ? `O escritório tem ${estado.habilidades} habilidade(s) que eu sigo quando o pedido combina.` : ''}</p>
                  <div className="ia-sugestoes">
                    {(estado?.sugestoes || []).map((s) => (
                      <button key={s.titulo} type="button" className="ia-sugestao" onClick={() => usarSugestao(s)}>{s.titulo}<small>{s.completar ? `${s.texto}…` : s.texto}</small></button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="ia-fio" aria-live="polite">
                  {falas.map((f) => (f.papel === 'usuario' ? <div key={f.chave} className="ia-eu">{f.texto}</div> : (
                    <div key={f.chave} className="ia-ela">
                      {f.partes.some((p) => p.tipo !== 'proposta') && (
                        <div className="ia-chips">
                          {f.partes.map((p, i) => (p.tipo === 'proposta' ? null : p.tipo === 'habilidade'
                            ? <span key={i} className="ia-chip" data-tipo="habilidade">Seguindo a habilidade <b>{p.titulo}</b></span>
                            : <span key={i} className="ia-chip" data-estado={p.estado} title={p.resumo}>
                              {p.estado === 'andando' ? <Loader2 className="w-3 h-3" /> : p.estado === 'erro' ? <X className="w-3 h-3" /> : <Check className="w-3 h-3" />}
                              {p.chip}{p.resumo && p.estado !== 'andando' && <b>{p.resumo}</b>}
                            </span>))}
                        </div>
                      )}
                      {f.cartoes.map((c, i) => <Cartao key={i} cartao={c} />)}
                      {(f.texto || f.estado === 'andando') && <div className={`ia-texto${f.estado === 'andando' ? ' ia-cursor' : ''}`}>{f.texto ? <Markdown texto={f.texto} /> : f.partes.length === 0 ? <p style={{ color: 'var(--sl-suave)' }}>Pensando</p> : null}</div>}
                      {f.partes.map((p) => (p.tipo === 'proposta' && propostas[p.id] ? <Proposta key={p.id} proposta={propostas[p.id]} onDecidida={guardarProposta} /> : null))}
                      {f.estado === 'erro' && <div className="ia-erro"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /><span>{f.erro || 'Não foi possível responder.'}</span></div>}
                      {f.estado === 'cancelada' && <p className="ia-pe">Resposta interrompida.</p>}
                      {f.estado === 'ok' && f.texto && (
                        <div className="ia-pe">
                          <button type="button" aria-label="Copiar a resposta" onClick={() => void copiar(f)}>{copiada === f.chave ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}</button>
                          {f.id && <>
                            <button type="button" aria-label="Boa resposta" aria-pressed={f.nota === 1} onClick={() => void avaliar(f, 1)}><ThumbsUp className="w-3.5 h-3.5" /></button>
                            <button type="button" aria-label="Resposta ruim" aria-pressed={f.nota === -1} onClick={() => void avaliar(f, -1)}><ThumbsDown className="w-3.5 h-3.5" /></button>
                          </>}
                        </div>
                      )}
                    </div>
                  )))}
                </div>
              )}
            </div>
            <div className="ia-caixa">
              {aviso && <div className="ia-erro" style={{ maxWidth: 760, margin: '0 auto 10px' }}><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /><span>{aviso}</span></div>}
              <div className="ia-campo">
                <textarea ref={campo} rows={1} value={texto} maxLength={8000} placeholder="Pergunte sobre a agenda, um prazo, um cliente, um processo" aria-label="Sua pergunta"
                  onChange={(e) => setTexto(e.target.value)} onKeyDown={aoTeclar} autoFocus />
                {respondendo
                  ? <button type="button" className="ia-enviar" data-parar="true" aria-label="Parar a resposta" onClick={() => parada.current?.abort()}><Square className="w-4 h-4" fill="currentColor" /></button>
                  : <button type="button" className="ia-enviar" aria-label="Enviar" disabled={!texto.trim()} onClick={() => void enviar(texto)}><ArrowUp className="w-4 h-4" /></button>}
              </div>
              <p className="ia-nota">A IA pode errar. Confira datas, prazos e valores antes de agir: a decisão é do advogado.</p>
            </div>
          </section>
        </div>
      )}
    </Pagina>
  );
}
