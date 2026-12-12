// ASSINATURAS — envia um PDF para assinar por link, acompanha quem já assinou e guarda a via final com as evidências.
import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, FileSignature, MessageCircle, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import { ErroApi } from '../lib/api';
import {
  arquivoParaBase64, assinaturasApi, copiar, linkWhatsapp,
  type Envelope, type EnvelopeResumo, type EventoAssinatura, type LinkAssinatura, type SituacaoEnvelope,
} from '../lib/api-openjus';
import { Botao, Campo, Chips, dataBr, Grupo, Modal, Pagina, Pilula, Tabela, Topo, Vazio, type Coluna } from '../ui/kit';

const SITUACAO: Record<SituacaoEnvelope, { rotulo: string; tom?: 'ok' | 'alerta' | 'urgente' | 'suave' }> = {
  aguardando: { rotulo: 'Aguardando', tom: 'alerta' },
  concluido: { rotulo: 'Assinado', tom: 'ok' },
  cancelado: { rotulo: 'Cancelado', tom: 'suave' },
  recusado: { rotulo: 'Recusado', tom: 'urgente' },
};
const EVENTO: Record<string, string> = {
  criado: 'Enviado para assinatura', visualizado: 'Abriu o documento', assinado: 'Assinou', recusado: 'Recusou', cancelado: 'Envio cancelado',
  concluido: 'Todas as assinaturas concluídas', link_renovado: 'Link renovado', cpf_divergente: 'Tentativa com CPF diferente',
};
const hora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const mensagemPara = (nome: string, titulo: string, url: string) => `Olá, ${nome.split(' ')[0]}. Segue o documento "${titulo}" para assinar: ${url}`;

export function PaginaAssinaturas() {
  const [envelopes, setEnvelopes] = useState<EnvelopeResumo[]>([]);
  const [filtro, setFiltro] = useState<'todos' | SituacaoEnvelope>('todos');
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [novo, setNovo] = useState(false);
  const [aberto, setAberto] = useState<number | null>(null);
  const [links, setLinks] = useState<{ titulo: string; links: LinkAssinatura[] } | null>(null);

  async function carregar() {
    try { setEnvelopes((await assinaturasApi.listar()).envelopes); setErro(null); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível carregar as assinaturas.'); }
    finally { setCarregando(false); }
  }
  useEffect(() => { void carregar(); }, []);

  const visiveis = envelopes.filter((e) => filtro === 'todos' || e.situacao === filtro);
  const conta = (s: SituacaoEnvelope) => envelopes.filter((e) => e.situacao === s).length;
  const colunas: Coluna<EnvelopeResumo>[] = [
    { id: 'doc', titulo: 'Documento', celula: (e) => (
      <div className="k-celula-nome"><FileSignature className="w-4 h-4 shrink-0 k-suave" strokeWidth={1.7} />
        <div className="min-w-0"><b>{e.titulo}</b><small>{[e.cliente_nome, e.numero_cnj].filter(Boolean).join(' · ') || '—'}</small></div></div>
    ) },
    { id: 'quem', titulo: 'Assinaturas', largura: 140, celula: (e) => <span className="tabular-nums">{e.assinaram} de {e.total}</span> },
    { id: 'sit', titulo: 'Situação', largura: 140, celula: (e) => <Pilula tom={SITUACAO[e.situacao].tom}>{SITUACAO[e.situacao].rotulo}</Pilula> },
    { id: 'data', titulo: 'Enviado em', largura: 130, celula: (e) => <span className="tabular-nums k-suave">{dataBr(e.criado_em)}</span> },
  ];

  return (
    <Pagina>
      <Topo titulo="Assinaturas" sub="Contrato de honorários, procuração ou acordo: envie o PDF, mande o link e receba a via assinada com o registro de evidências."
        acoes={<Botao escuro icone={Plus} onClick={() => setNovo(true)}>Enviar para assinar</Botao>} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      <Grupo pasta icone={FileSignature} titulo="Envios" extra={
        <Chips valor={filtro} onChange={setFiltro} opcoes={[
          { id: 'todos', rotulo: 'Todos', qtd: envelopes.length },
          { id: 'aguardando', rotulo: 'Aguardando', qtd: conta('aguardando') },
          { id: 'concluido', rotulo: 'Assinados', qtd: conta('concluido') },
        ]} />
      }>
        {carregando ? <div className="k-tabela-caixa"><div className="k-vazio">Carregando…</div></div> : (
          <Tabela colunas={colunas} linhas={visiveis} chave={(e) => String(e.id)} onLinha={(e) => setAberto(e.id)} porPagina={12} reiniciarCom={filtro} rotulo="envios"
            vazio={<Vazio icone={FileSignature} titulo="Nenhum documento enviado">Envie o primeiro PDF para assinatura.</Vazio>} />
        )}
      </Grupo>

      {novo && <NovoEnvio onFechar={() => setNovo(false)} onCriado={(titulo, ls) => { setNovo(false); setLinks({ titulo, links: ls }); void carregar(); }} />}
      {links && <LinksCriados titulo={links.titulo} links={links.links} onFechar={() => setLinks(null)} />}
      {aberto !== null && <Detalhe id={aberto} onFechar={() => setAberto(null)} onMudou={() => void carregar()} />}
    </Pagina>
  );
}

interface LinhaSignatario { nome: string; cpf: string; telefone: string; papel: string }
const VAZIO: LinhaSignatario = { nome: '', cpf: '', telefone: '', papel: 'Signatário' };

function NovoEnvio({ onFechar, onCriado }: { onFechar: () => void; onCriado: (titulo: string, links: LinkAssinatura[]) => void }) {
  const [titulo, setTitulo] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [emOrdem, setEmOrdem] = useState(false);
  const [pessoas, setPessoas] = useState<LinhaSignatario[]>([{ ...VAZIO, papel: 'Contratante' }]);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const mudar = (i: number, m: Partial<LinhaSignatario>) => setPessoas((ps) => ps.map((p, j) => (j === i ? { ...p, ...m } : p)));

  async function enviar() {
    setErro(null);
    if (!arquivo) return setErro('Escolha o PDF.');
    if (arquivo.size > 5 * 1024 * 1024) return setErro('O PDF precisa ter até 5 MB.');
    const lista = pessoas.filter((p) => p.nome.trim());
    if (!lista.length) return setErro('Informe ao menos uma pessoa para assinar.');
    setEnviando(true);
    try {
      const r = await assinaturasApi.criar({
        titulo: titulo.trim() || arquivo.name.replace(/\.pdf$/i, ''), mensagem: mensagem.trim() || undefined, em_ordem: emOrdem,
        arquivo: { nome: arquivo.name, base64: await arquivoParaBase64(arquivo) },
        signatarios: lista.map((p) => ({ nome: p.nome.trim(), cpf: p.cpf.trim() || undefined, telefone: p.telefone.trim() || undefined, papel: p.papel.trim() || undefined })),
      });
      onCriado(r.envelope.titulo, r.links);
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível enviar.'); setEnviando(false); }
  }

  return (
    <Modal titulo="Enviar para assinar" sub="Cada pessoa recebe um link só dela." onFechar={onFechar} largura={720}
      rodape={<><span className="flex-1" /><Botao onClick={onFechar}>Cancelar</Botao><Botao escuro disabled={enviando} onClick={() => void enviar()}>{enviando ? 'Enviando…' : 'Gerar links'}</Botao></>}>
      <div className="k-form p-5">
        {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
        <label className="oj-soltar">
          <Upload className="w-5 h-5" strokeWidth={1.6} />
          <span>{arquivo ? <b>{arquivo.name}</b> : <>Escolha o <b>PDF</b> (até 5 MB)</>}</span>
          <input type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(e) => { const f = e.target.files?.[0] || null; setArquivo(f); if (f && !titulo) setTitulo(f.name.replace(/\.pdf$/i, '')); }} />
        </label>
        <Campo rotulo="Título"><input className="k-input" value={titulo} maxLength={200} placeholder="Contrato de honorários" onChange={(e) => setTitulo(e.target.value)} /></Campo>
        <Campo rotulo="Mensagem para quem assina (opcional)"><textarea className="k-textarea" rows={2} value={mensagem} maxLength={1000} onChange={(e) => setMensagem(e.target.value)} /></Campo>

        <div>
          <div className="oj-rotulo">Quem assina</div>
          <div className="grid gap-2">
            {pessoas.map((p, i) => (
              <div key={i} className="oj-signatario">
                <input className="k-input" placeholder="Nome completo" aria-label={`Nome do signatário ${i + 1}`} value={p.nome} onChange={(e) => mudar(i, { nome: e.target.value })} />
                <input className="k-input oj-mono" placeholder="CPF (opcional)" aria-label={`CPF do signatário ${i + 1}`} inputMode="numeric" value={p.cpf} onChange={(e) => mudar(i, { cpf: e.target.value })} />
                <input className="k-input oj-mono" placeholder="WhatsApp (opcional)" aria-label={`WhatsApp do signatário ${i + 1}`} inputMode="tel" value={p.telefone} onChange={(e) => mudar(i, { telefone: e.target.value })} />
                <input className="k-input" placeholder="Papel" aria-label={`Papel do signatário ${i + 1}`} value={p.papel} onChange={(e) => mudar(i, { papel: e.target.value })} />
                <button type="button" className="sl-icone-btn" aria-label="Remover" disabled={pessoas.length === 1} onClick={() => setPessoas((ps) => ps.filter((_, j) => j !== i))}><X className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-4 mt-3 flex-wrap">
            <button type="button" className="sl-btn-claro sl-btn-mini border border-[var(--sl-linha)]" onClick={() => setPessoas((ps) => [...ps, { ...VAZIO }])}><Plus className="w-3.5 h-3.5" /> Outra pessoa</button>
            <label className="oj-check"><input type="checkbox" checked={emOrdem} onChange={(e) => setEmOrdem(e.target.checked)} /> Assinar na ordem da lista</label>
          </div>
          <p className="oj-ajuda">Com o CPF informado, só aquela pessoa consegue assinar: o CPF digitado na hora precisa ser o mesmo.</p>
        </div>
      </div>
    </Modal>
  );
}

function BotoesLink({ link, titulo }: { link: LinkAssinatura; titulo: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="flex gap-1.5 shrink-0">
      <button type="button" className="sl-btn-escuro sl-btn-mini" onClick={async () => { if (await copiar(link.url)) { setCopiado(true); setTimeout(() => setCopiado(false), 1800); } }}>
        {copiado ? <><Check className="w-3.5 h-3.5" /> Copiado</> : <><Copy className="w-3.5 h-3.5" /> Copiar link</>}
      </button>
      <a className="sl-btn-claro sl-btn-mini border border-[var(--sl-linha)]" target="_blank" rel="noreferrer" href={linkWhatsapp(link.telefone, mensagemPara(link.nome, titulo, link.url))}>
        <MessageCircle className="w-3.5 h-3.5" /> WhatsApp
      </a>
    </div>
  );
}

function LinksCriados({ titulo, links, onFechar }: { titulo: string; links: LinkAssinatura[]; onFechar: () => void }) {
  return (
    <Modal titulo="Links prontos" sub={titulo} onFechar={onFechar} largura={620} rodape={<><span className="flex-1" /><Botao escuro onClick={onFechar}>Concluir</Botao></>}>
      <div className="p-5 grid gap-3">
        <div className="oj-nota"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />Copie ou envie agora. Por segurança, o link completo não fica guardado; se perder, gere um novo na tela do envio.</div>
        {links.map((l) => (
          <div key={l.signatario_id} className="oj-linha">
            <div className="min-w-0"><b>{l.nome}</b><small className="oj-mono truncate block">{l.url}</small></div>
            <BotoesLink link={l} titulo={titulo} />
          </div>
        ))}
      </div>
    </Modal>
  );
}

function Detalhe({ id, onFechar, onMudou }: { id: number; onFechar: () => void; onMudou: () => void }) {
  const [env, setEnv] = useState<Envelope | null>(null);
  const [eventos, setEventos] = useState<EventoAssinatura[]>([]);
  const [novos, setNovos] = useState<Record<number, LinkAssinatura>>({});
  const [erro, setErro] = useState<string | null>(null);
  async function carregar() {
    try { const r = await assinaturasApi.detalhe(id); setEnv(r.envelope); setEventos(r.eventos); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível abrir.'); }
  }
  useEffect(() => { void carregar(); }, [id]);
  async function cancelar() {
    if (!window.confirm('Cancelar este envio? Os links deixam de funcionar.')) return;
    try { await assinaturasApi.cancelar(id); await carregar(); onMudou(); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível cancelar.'); }
  }
  async function renovar(sid: number) {
    try { const r = await assinaturasApi.novoLink(id, sid); setNovos((n) => ({ ...n, [sid]: r.link })); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível gerar o link.'); }
  }
  return (
    <Modal titulo={env?.titulo || 'Envio'} sub={env ? `Enviado em ${hora(env.criado_em)}${env.criado_por_nome ? ` por ${env.criado_por_nome}` : ''}` : undefined} onFechar={onFechar} largura={680}
      rodape={env && <>
        {env.situacao === 'aguardando' && <Botao icone={Trash2} onClick={() => void cancelar()}>Cancelar envio</Botao>}
        <span className="flex-1" />
        <a className="k-botao" href={`/api/documentos/${env.documento_id}/download`}><Download className="w-4 h-4" />Original</a>
        {env.documento_final_id && <a className="k-botao k-botao-escuro" href={`/api/documentos/${env.documento_final_id}/download`}><Download className="w-4 h-4" />Via assinada</a>}
      </>}>
      <div className="p-5 grid gap-4">
        {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
        {!env ? <div className="k-vazio">Carregando…</div> : (
          <>
            <div className="flex items-center gap-3 flex-wrap">
              <Pilula tom={SITUACAO[env.situacao].tom}>{SITUACAO[env.situacao].rotulo}</Pilula>
              {env.em_ordem && <Pilula semPonto>Em ordem</Pilula>}
              <span className="oj-mono k-suave text-[12px] truncate" title={env.sha256}>SHA-256 {env.sha256.slice(0, 20)}…</span>
            </div>
            <div className="grid gap-2">
              {env.signatarios.map((s) => (
                <div key={s.id} className="oj-linha">
                  <div className="min-w-0">
                    <b>{s.nome}</b>
                    <small>{s.papel}{s.situacao === 'assinado' && s.assinado_em ? ` · assinou em ${hora(s.assinado_em)}` : s.situacao === 'recusado' ? ` · recusou${s.recusa_motivo ? `: ${s.recusa_motivo}` : ''}` : s.visualizado_em ? ` · abriu em ${hora(s.visualizado_em)}` : ' · ainda não abriu'}</small>
                  </div>
                  {s.situacao === 'assinado' ? <Pilula tom="ok">Assinou</Pilula>
                    : s.situacao === 'recusado' ? <Pilula tom="urgente">Recusou</Pilula>
                      : env.situacao !== 'aguardando' ? <Pilula tom="suave">Pendente</Pilula>
                        : novos[s.id] ? <BotoesLink link={novos[s.id]} titulo={env.titulo} />
                          : <button type="button" className="sl-btn-claro sl-btn-mini border border-[var(--sl-linha)]" onClick={() => void renovar(s.id)}><RefreshCw className="w-3.5 h-3.5" /> Novo link</button>}
                </div>
              ))}
            </div>
            <div>
              <div className="oj-rotulo">Registro de evidências</div>
              <ol className="oj-trilha">
                {eventos.map((ev) => (
                  <li key={ev.id}><time className="oj-mono">{hora(ev.criado_em)}</time><span>{EVENTO[ev.tipo] || ev.tipo}{ev.signatario_nome ? ` · ${ev.signatario_nome}` : ''}</span>{ev.ip && <small className="oj-mono">{ev.ip}</small>}</li>
                ))}
              </ol>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
