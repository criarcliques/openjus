// FUNIL — os contatos do escritório em colunas, do primeiro contato ao fechamento. Arrasta ou move pelo teclado.
// "Perdido" pede o motivo; "Fechou" cadastra o cliente.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Flame, Megaphone, MessageCircle, Plus, TrendingUp, UserCheck, UserX } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { funilApi, linkWhatsapp, type CartaoLead, type EtapaFunil, type Funil } from '../lib/api-openjus';
import { formatarCentavosInput, parseReaisParaCentavos } from '../lib/format';
import { Avatar, Botao, Busca, Campo, Kpi, Modal, Pagina, Pilula, reais, Topo } from '../ui/kit';
import { Ilustra } from '../ui/Ilustra';

const ORDEM: EtapaFunil[] = ['novo', 'triagem', 'qualificado', 'reuniao', 'equipe', 'cliente', 'perdido'];
const ORIGEM: Record<string, string> = { site: 'Site', whatsapp: 'WhatsApp', indicacao: 'Indicação', meta_ads: 'Anúncio', instagram: 'Instagram', outro: 'Manual' };
const dias = (iso: string) => Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000));

export function PaginaFunil({ sessao, onAtualizarResumo }: { sessao: SessaoRito; onAtualizarResumo?: () => void }) {
  const [dados, setDados] = useState<Funil | null>(null);
  const [de, setDe] = useState<'eu' | 'todos'>(sessao.permissoes.juridico ? 'todos' : 'eu');
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [sobre, setSobre] = useState<{ etapa: EtapaFunil; antes: number | null } | null>(null);
  const [aberto, setAberto] = useState<CartaoLead | null>(null);
  const [perder, setPerder] = useState<CartaoLead | null>(null);
  const [novo, setNovo] = useState(false);
  const aviso = useRef<HTMLDivElement>(null);

  async function carregar() {
    try { setDados(await funilApi.ler(de)); setErro(null); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível carregar o funil.'); }
  }
  useEffect(() => { void carregar(); }, [de]);

  const termo = busca.trim().toLowerCase();
  const colunas = useMemo(() => (dados?.colunas || []).map((c) => ({
    ...c, leads: termo ? c.leads.filter((l) => `${l.nome || ''} ${l.telefone || ''} ${l.email || ''} ${l.area || ''} ${l.campanha_nome || ''}`.toLowerCase().includes(termo)) : c.leads,
  })), [dados, termo]);

  async function mover(l: CartaoLead, etapa: EtapaFunil, antes: number | null = null, motivo?: string) {
    if (etapa === l.funil && !antes) return;
    if (etapa === 'perdido' && l.funil !== 'perdido' && !motivo) { setPerder(l); return; }
    try {
      if (etapa === 'cliente' && !l.cliente_id) {
        if (!window.confirm(`Cadastrar ${l.nome || 'este contato'} como cliente do escritório?`)) return;
        await funilApi.virarCliente(l.id);
      } else await funilApi.mover(l.id, etapa, { antes_de: antes, motivo_perda: motivo });
      if (aviso.current) aviso.current.textContent = `Contato movido para ${dados?.colunas.find((c) => c.id === etapa)?.nome || etapa}.`;
      onAtualizarResumo?.();
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível mover o contato.'); }
    void carregar();
  }

  const r = dados?.resumo;
  const vazio = dados && !dados.colunas.some((c) => c.leads.length);
  return (
    <Pagina>
      <Topo
        titulo="Funil"
        sub="Do primeiro contato ao contrato fechado."
        acoes={
          <div className="oj-acoes-linha">
            <Busca valor={busca} onChange={setBusca} placeholder="Nome, telefone ou área" />
            {sessao.permissoes.juridico && (
              <nav className="k-abas" aria-label="De quem">
                <button type="button" data-ativo={de === 'todos'} onClick={() => setDe('todos')}>Escritório</button>
                <button type="button" data-ativo={de === 'eu'} onClick={() => setDe('eu')}>Meus</button>
              </nav>
            )}
            <Botao escuro icone={Plus} onClick={() => setNovo(true)}>Novo contato</Botao>
          </div>
        }
      />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      <div ref={aviso} className="sr-only" aria-live="polite" />

      {r && (
        <div className="oj-kpis">
          <Kpi icone={TrendingUp} rotulo="Entraram (30 dias)" valor={r.entraram} />
          <Kpi icone={UserCheck} rotulo="Fecharam (30 dias)" valor={r.fecharam} tom={r.fecharam ? 'ok' : undefined} />
          <Kpi icone={UserX} rotulo="Perdidos (30 dias)" valor={r.perdidos} nota={dados?.motivos_perda[0] ? `Principal motivo: ${dados.motivos_perda[0].motivo}` : undefined} />
          <Kpi rotulo="Conversão" valor={r.conversao_pct === null ? '—' : r.conversao_pct} unidade={r.conversao_pct === null ? undefined : '%'} nota="Fechados sobre fechados e perdidos" />
        </div>
      )}

      {!dados ? <div className="k-vazio">Carregando…</div> : vazio && !termo ? (
        <div className="oj-vazio-ilustrado">
          <Ilustra nome="funil" />
          <h2>Nenhum contato no funil ainda</h2>
          <p>Quem chega pelo site, pelo WhatsApp ou por anúncio entra aqui sozinho. Você também pode cadastrar à mão.</p>
          <Botao escuro icone={Plus} onClick={() => setNovo(true)}>Novo contato</Botao>
        </div>
      ) : (
        <div className="oj-quadro oj-quadro-funil" role="list" aria-label="Etapas do funil">
          {colunas.map((c) => {
            const soma = c.leads.reduce((s, l) => s + (l.valor_estimado_centavos || 0), 0);
            return (
              <section key={c.id} role="listitem" className="oj-coluna" data-etapa={c.id} data-sobre={sobre?.etapa === c.id && arrastando !== null}
                onDragOver={(e) => { e.preventDefault(); if (sobre?.etapa !== c.id || sobre.antes !== null) setSobre({ etapa: c.id, antes: null }); }}
                onDrop={(e) => {
                  e.preventDefault();
                  const l = dados.colunas.flatMap((x) => x.leads).find((x) => x.id === arrastando); const alvo = sobre;
                  setArrastando(null); setSobre(null);
                  if (l) void mover(l, c.id, alvo?.etapa === c.id ? alvo.antes : null);
                }}>
                <header className="oj-coluna-cab">
                  <h2>{c.nome}</h2>
                  <span className="oj-contagem">{c.leads.length}</span>
                  {soma > 0 && <span className="oj-contagem ml-auto">{reais(soma, true)}</span>}
                </header>
                <div className="oj-cartoes">
                  {c.leads.map((l) => {
                    const i = ORDEM.indexOf(l.funil);
                    const parado = dias(l.funil_em);
                    return (
                      <article key={l.id} className="oj-cartao" draggable tabIndex={0} data-arrastando={arrastando === l.id} data-alvo={sobre?.antes === l.id && arrastando !== l.id}
                        aria-label={`${l.nome || 'Contato sem nome'}. Etapa ${c.nome}. Enter abre; setas esquerda e direita movem.`}
                        onDragStart={(e) => { setArrastando(l.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(l.id)); }}
                        onDragEnd={() => { setArrastando(null); setSobre(null); }}
                        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); if (sobre?.antes !== l.id) setSobre({ etapa: c.id, antes: l.id }); }}
                        onClick={() => setAberto(l)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === 'Enter') { e.preventDefault(); setAberto(l); }
                          if (e.key === 'ArrowRight' && i < ORDEM.length - 1) { e.preventDefault(); void mover(l, ORDEM[i + 1]); }
                          if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); void mover(l, ORDEM[i - 1]); }
                        }}>
                        <div className="oj-cartao-titulo">{l.nome || l.telefone || l.email || 'Contato sem nome'}</div>
                        {(l.area || l.resumo) && <div className="oj-cartao-sub">{[l.area, l.resumo].filter(Boolean).join(' · ').slice(0, 110)}</div>}
                        {l.funil === 'perdido' && l.motivo_perda && <div className="oj-cartao-sub">Motivo: {l.motivo_perda}</div>}
                        <div className="oj-cartao-pe">
                          {l.urgente && <Pilula tom="urgente">Urgente</Pilula>}
                          {l.temperatura === 'quente' && <span className="oj-tag"><Flame className="w-3 h-3" />Quente</span>}
                          <span className="oj-tag oj-tag-neutra">{l.campanha_nome ? <><Megaphone className="w-3 h-3" />{l.campanha_nome.slice(0, 18)}</> : ORIGEM[l.origem] || l.origem}</span>
                          {l.valor_estimado_centavos ? <span className="oj-mono text-[12px]">{reais(l.valor_estimado_centavos, true)}</span> : null}
                          {parado >= 3 && !['cliente', 'perdido'].includes(l.funil) && <Pilula tom={parado >= 7 ? 'urgente' : 'alerta'}>{parado}d parado</Pilula>}
                          <span className="ml-auto flex items-center gap-1">
                            {i > 0 && <button type="button" className="oj-seta" aria-label="Mover para a etapa anterior" onClick={(e) => { e.stopPropagation(); void mover(l, ORDEM[i - 1]); }}><ArrowLeft className="w-3.5 h-3.5" /></button>}
                            {i < ORDEM.length - 1 && <button type="button" className="oj-seta" aria-label="Mover para a próxima etapa" onClick={(e) => { e.stopPropagation(); void mover(l, ORDEM[i + 1]); }}><ArrowRight className="w-3.5 h-3.5" /></button>}
                            {l.responsavel_nome && <span title={l.responsavel_nome}><Avatar nome={l.responsavel_nome} tamanho={22} /></span>}
                          </span>
                        </div>
                      </article>
                    );
                  })}
                  {!c.leads.length && <p className="oj-coluna-vazia">{termo ? 'Nada com esse termo.' : c.id === 'cliente' || c.id === 'perdido' ? 'Últimos 30 dias.' : 'Solte um contato aqui.'}</p>}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {dados && dados.motivos_perda.length > 0 && (
        <section className="k-cartao oj-motivos">
          <h2 className="sl-cab-titulo">Por que se perde (90 dias)</h2>
          <ul>{dados.motivos_perda.map((m) => {
            const max = dados.motivos_perda[0].n;
            return <li key={m.motivo}><span>{m.motivo}</span><i style={{ width: `${Math.max(6, (m.n / max) * 100)}%` }} /><b className="oj-mono">{m.n}</b></li>;
          })}</ul>
        </section>
      )}

      {perder && dados && <MotivoPerda lead={perder} sugestoes={dados.motivos_sugeridos} onFechar={() => setPerder(null)}
        onConfirmar={(m) => { const l = perder; setPerder(null); void mover(l, 'perdido', null, m); }} />}
      {aberto && dados && <DetalheLead lead={aberto} colunas={dados.colunas} onFechar={() => setAberto(null)} onMover={(e) => { const l = aberto; setAberto(null); void mover(l, e); }}
        onSalvo={() => { setAberto(null); void carregar(); }} />}
      {novo && <NovoLead onFechar={() => setNovo(false)} onCriado={() => { setNovo(false); void carregar(); onAtualizarResumo?.(); }} />}
    </Pagina>
  );
}

function MotivoPerda({ lead, sugestoes, onFechar, onConfirmar }: { lead: CartaoLead; sugestoes: string[]; onFechar: () => void; onConfirmar: (m: string) => void }) {
  const [motivo, setMotivo] = useState('');
  return (
    <Modal titulo="Por que este contato foi perdido?" sub={lead.nome || undefined} onFechar={onFechar} largura={480}
      rodape={<><span className="flex-1" /><Botao onClick={onFechar}>Cancelar</Botao><Botao escuro disabled={!motivo.trim()} onClick={() => onConfirmar(motivo.trim())}>Marcar como perdido</Botao></>}>
      <div className="k-form p-5">
        <div className="oj-opcoes">{sugestoes.map((s) => <button key={s} type="button" data-ativo={motivo === s} onClick={() => setMotivo(s)}>{s}</button>)}</div>
        <Campo rotulo="Ou escreva"><input className="k-input" value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo da perda" /></Campo>
        <p className="oj-ajuda">O motivo alimenta o quadro "Por que se perde" e ajuda a ajustar preço, atendimento e anúncio.</p>
      </div>
    </Modal>
  );
}

function DetalheLead({ lead, colunas, onFechar, onMover, onSalvo }: { lead: CartaoLead; colunas: Funil['colunas']; onFechar: () => void; onMover: (e: EtapaFunil) => void; onSalvo: () => void }) {
  const [valor, setValor] = useState(lead.valor_estimado_centavos ? formatarCentavosInput(lead.valor_estimado_centavos) : '');
  const [erro, setErro] = useState<string | null>(null);
  async function salvar() {
    try { await funilApi.valor(lead.id, valor.trim() ? parseReaisParaCentavos(valor) : null); onSalvo(); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível salvar.'); }
  }
  return (
    <Modal titulo={lead.nome || 'Contato'} sub={[ORIGEM[lead.origem] || lead.origem, lead.area].filter(Boolean).join(' · ')} onFechar={onFechar} largura={540}
      rodape={<>
        {lead.telefone && <a className="sl-btn-claro" href={linkWhatsapp(lead.telefone, '')} target="_blank" rel="noreferrer"><MessageCircle className="w-4 h-4" />WhatsApp</a>}
        <span className="flex-1" /><Botao onClick={onFechar}>Fechar</Botao><Botao escuro onClick={() => void salvar()}>Salvar</Botao>
      </>}>
      <div className="k-form p-5">
        {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
        <dl className="oj-ficha">
          {lead.telefone && <><dt>Telefone</dt><dd className="oj-mono">{lead.telefone}</dd></>}
          {lead.email && <><dt>E-mail</dt><dd>{lead.email}</dd></>}
          {lead.campanha_nome && <><dt>Campanha</dt><dd>{lead.campanha_nome}</dd></>}
          {lead.responsavel_nome && <><dt>Com</dt><dd>{lead.responsavel_nome}</dd></>}
          {lead.motivo_perda && <><dt>Motivo da perda</dt><dd>{lead.motivo_perda}</dd></>}
        </dl>
        {lead.resumo && <p className="oj-relatorio">{lead.resumo}</p>}
        <div className="k-form k-form-2">
          <Campo rotulo="Etapa">
            <select value={lead.funil} onChange={(e) => onMover(e.target.value as EtapaFunil)}>{colunas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>
          </Campo>
          <Campo rotulo="Honorários estimados (R$)"><input className="k-input" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" /></Campo>
        </div>
      </div>
    </Modal>
  );
}

function NovoLead({ onFechar, onCriado }: { onFechar: () => void; onCriado: () => void }) {
  const [nome, setNome] = useState(''); const [telefone, setTelefone] = useState(''); const [email, setEmail] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  async function criar() {
    try { await funilApi.criar({ nome: nome.trim(), telefone: telefone.trim() || undefined, email: email.trim() || undefined }); onCriado(); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível cadastrar.'); }
  }
  return (
    <Modal titulo="Novo contato" onFechar={onFechar} largura={460}
      rodape={<><span className="flex-1" /><Botao onClick={onFechar}>Cancelar</Botao><Botao escuro disabled={!nome.trim() && !telefone.trim() && !email.trim()} onClick={() => void criar()}>Adicionar ao funil</Botao></>}>
      <div className="k-form p-5">
        {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
        <Campo rotulo="Nome"><input autoFocus className="k-input" value={nome} maxLength={200} onChange={(e) => setNome(e.target.value)} /></Campo>
        <div className="k-form k-form-2">
          <Campo rotulo="Celular"><input className="k-input" inputMode="tel" value={telefone} maxLength={30} onChange={(e) => setTelefone(e.target.value)} /></Campo>
          <Campo rotulo="E-mail"><input className="k-input" type="email" value={email} maxLength={200} onChange={(e) => setEmail(e.target.value)} /></Campo>
        </div>
      </div>
    </Modal>
  );
}
