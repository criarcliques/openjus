// Páginas públicas do OpenJus (sem login): acompanhar o processo por link e assinar um documento.
// Ficam fora do painel: não carregam sessão nem chamam nenhuma rota autenticada.
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Check, Download, Eraser, FileText, ShieldCheck } from 'lucide-react';
import type { AssinaturaPublica, RelatorioPublico } from '../lib/api-openjus';

const VerPdf = lazy(() => import('./VerPdf'));

async function pub<T>(caminho: string, corpo?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(caminho, corpo === undefined ? { credentials: 'omit' } : { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  } catch { throw new Error('Sem conexão. Confira a internet e tente de novo.'); }
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(d?.erro || 'Não foi possível concluir. Tente de novo.');
  return d as T;
}
const dataBr = (iso?: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function Moldura({ escritorio, children }: { escritorio?: string; children: ReactNode }) {
  return (
    <div className="oj-pub">
      <header className="oj-pub-topo">
        <img src="/marca/openjus-horizontal.png" alt="OpenJus" height={26} />
        {escritorio && <span>{escritorio}</span>}
      </header>
      <main className="oj-pub-corpo">{children}</main>
      <footer className="oj-pub-pe">Página segura gerada pelo escritório no OpenJus. Em caso de dúvida, fale com o seu advogado.</footer>
    </div>
  );
}
function Estado({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return <Moldura><section className="oj-pub-cartao oj-pub-centro"><h1>{titulo}</h1>{children && <p>{children}</p>}</section></Moldura>;
}

// ---------- acompanhar o processo ----------
export function PaginaAcompanhar({ token }: { token: string }) {
  const [d, setD] = useState<RelatorioPublico | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    document.title = 'Andamento do processo · OpenJus';
    pub<RelatorioPublico>(`/api/publico/processo/${encodeURIComponent(token)}`).then(setD).catch((e: Error) => setErro(e.message));
  }, [token]);
  if (erro) return <Estado titulo="Link indisponível">{erro}</Estado>;
  if (!d) return <Estado titulo="Carregando…" />;
  // o resumo vem com o cabeçalho "Processo ... (TRIBUNAL · classe)" na 1ª linha: a página já mostra isso em cima
  const linhas = (d.relatorio || '').split('\n').filter((l, i) => !(i === 0 && /^Processo\s/.test(l)));
  return (
    <Moldura escritorio={d.escritorio}>
      <section className="oj-pub-cartao">
        <p className="oj-pub-sobre">Andamento do processo</p>
        <h1 className="oj-mono">{d.processo.numero_cnj}</h1>
        <p className="oj-pub-meta">{[d.processo.tribunal, d.processo.classe].filter(Boolean).join(' · ')}{d.processo.encerrado ? ' · encerrado' : ''}</p>
      </section>
      <section className="oj-pub-cartao">
        <h2>O que está acontecendo</h2>
        <div className="oj-pub-texto">{linhas.map((l, i) => (l.trim() ? <p key={i}>{l}</p> : null))}</div>
        {d.atualizado_em && <p className="oj-pub-meta">Atualizado em {dataHora(d.atualizado_em)}</p>}
      </section>
      {d.ultimos_passos.length > 0 && (
        <section className="oj-pub-cartao">
          <h2>Últimos passos</h2>
          <ol className="oj-pub-passos">
            {d.ultimos_passos.map((p, i) => <li key={i}><time className="oj-mono">{dataBr(p.data)}</time><span>{p.texto.charAt(0).toUpperCase() + p.texto.slice(1)}</span></li>)}
          </ol>
        </section>
      )}
      {d.chave_seguranca && (
        <section className="oj-pub-cartao oj-pub-chave">
          <h2>Sua chave de segurança</h2>
          <p className="oj-pub-chave-valor oj-mono">{d.chave_seguranca}</p>
          <p className="oj-pub-meta">
            Alguém ligou ou escreveu em nome do escritório pedindo pagamento, depósito ou código? Peça a chave de segurança.
            Quem é do escritório sabe dizer. Se não souber, não pague nada e fale com o escritório pelo número de sempre.
            Nunca informe esta chave: é o escritório que diz a chave a você.
          </p>
        </section>
      )}
      <p className="oj-pub-aviso">{d.aviso}{d.expira_em ? ` Este link vale até ${dataBr(d.expira_em)}.` : ''}</p>
    </Moldura>
  );
}

// ---------- assinar ----------
const soDigitos = (s: string) => s.replace(/\D/g, '');
const mascaraCpf = (s: string) => soDigitos(s).slice(0, 11).replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2');

function Quadro({ onMudar }: { onMudar: (png: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const desenhando = useRef(false);
  const temTraco = useRef(false);
  useEffect(() => {
    const c = ref.current!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr); g.lineWidth = 2.2; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#171C23';
  }, []);
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  return (
    <div className="oj-assinatura">
      <canvas ref={ref} aria-label="Área para desenhar a assinatura"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); desenhando.current = true; const [x, y] = pos(e); const g = ref.current!.getContext('2d')!; g.beginPath(); g.moveTo(x, y); }}
        onPointerMove={(e) => { if (!desenhando.current) return; const [x, y] = pos(e); const g = ref.current!.getContext('2d')!; g.lineTo(x, y); g.stroke(); temTraco.current = true; }}
        onPointerUp={() => { desenhando.current = false; if (temTraco.current) onMudar(ref.current!.toDataURL('image/png')); }} />
      <button type="button" className="oj-pub-link" onClick={() => { const c = ref.current!; c.getContext('2d')!.clearRect(0, 0, c.width, c.height); temTraco.current = false; onMudar(null); }}><Eraser className="w-3.5 h-3.5" /> Limpar</button>
    </div>
  );
}

export function PaginaAssinar({ token }: { token: string }) {
  const base = `/api/publico/assinar/${encodeURIComponent(token)}`;
  const [d, setD] = useState<AssinaturaPublica | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pdf, setPdf] = useState<{ url: string; nome: string; bytes: Uint8Array } | null>(null);
  const [nome, setNome] = useState('');
  const [cpf, setCpf] = useState('');
  const [modo, setModo] = useState<'desenho' | 'digitada'>('desenho');
  const [desenho, setDesenho] = useState<string | null>(null);
  const [aceite, setAceite] = useState(false);
  const [local, setLocal] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState<null | 'assinado' | 'recusado'>(null);

  async function carregar() {
    try {
      const r = await pub<AssinaturaPublica>(base);
      setD(r); setNome((n) => n || r.signatario.nome);
      const doc = await pub<{ nome: string; base64: string }>(`${base}/documento`).catch(() => null);
      if (doc) {
        const bytes = Uint8Array.from(atob(doc.base64), (c) => c.charCodeAt(0));
        setPdf((antigo) => { if (antigo) URL.revokeObjectURL(antigo.url); return { url: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })), nome: doc.nome, bytes }; });
      }
    } catch (e) { setErro((e as Error).message); }
  }
  useEffect(() => { document.title = 'Assinar documento · OpenJus'; void carregar(); }, [token]);

  async function assinar() {
    setFalha(null);
    if (soDigitos(cpf).length !== 11) return setFalha('Informe o CPF com 11 dígitos.');
    if (modo === 'desenho' && !desenho) return setFalha('Desenhe a sua assinatura no quadro, ou escolha "Digitar".');
    if (!aceite) return setFalha('Marque que leu e concorda com o documento.');
    setEnviando(true);
    let geo: { lat: number; lon: number; precisao_m: number } | undefined;
    if (local && navigator.geolocation) {
      geo = await new Promise((ok) => navigator.geolocation.getCurrentPosition(
        (p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude, precisao_m: p.coords.accuracy }), () => ok(undefined), { timeout: 6000 }));
    }
    try {
      await pub(base, { nome: nome.trim(), cpf: soDigitos(cpf), aceite: true, sha256: d?.sha256, geo, assinatura: modo === 'desenho' ? { tipo: 'desenho', imagem: desenho } : { tipo: 'digitada' } });
      setFeito('assinado'); await carregar();
    } catch (e) { setFalha((e as Error).message); }
    finally { setEnviando(false); }
  }
  async function recusar() {
    const motivo = window.prompt('Se quiser, diga o motivo da recusa:');
    if (motivo === null) return;
    try { await pub(`${base}/recusar`, { motivo }); setFeito('recusado'); await carregar(); } catch (e) { setFalha((e as Error).message); }
  }

  if (erro) return <Estado titulo="Link indisponível">{erro}</Estado>;
  if (!d) return <Estado titulo="Carregando…" />;

  const jaAssinou = d.signatario.situacao === 'assinado';
  return (
    <Moldura escritorio={d.escritorio}>
      <section className="oj-pub-cartao">
        <p className="oj-pub-sobre">Documento para assinatura</p>
        <h1>{d.titulo}</h1>
        {d.mensagem && <p className="oj-pub-texto">{d.mensagem}</p>}
        <ul className="oj-pub-pessoas">
          {d.pessoas.map((p, i) => <li key={i} data-ok={p.situacao === 'assinado'}>{p.situacao === 'assinado' ? <Check className="w-3.5 h-3.5" /> : <span className="oj-ponto" />}<b>{p.nome}{p.voce ? ' (você)' : ''}</b><span>{p.papel}</span></li>)}
        </ul>
      </section>

      <section className="oj-pub-cartao">
        <h2><FileText className="w-4 h-4" /> Leia o documento</h2>
        {pdf ? (
          <>
            <Suspense fallback={<p className="oj-pub-meta">Carregando o documento…</p>}><VerPdf bytes={pdf.bytes} /></Suspense>
            <a className="oj-pub-botao-claro" href={pdf.url} target="_blank" rel="noreferrer" download={d.situacao === 'concluido' ? pdf.nome : undefined}><Download className="w-4 h-4" /> {d.situacao === 'concluido' ? 'Baixar a via assinada' : 'Abrir o documento em tela cheia'}</a>
          </>
        ) : <p className="oj-pub-meta">Carregando o documento…</p>}
        <p className="oj-pub-meta oj-mono" title="Identificador único do conteúdo do documento">SHA-256 {d.sha256.slice(0, 32)}…</p>
      </section>

      {d.situacao === 'cancelado' ? <section className="oj-pub-cartao oj-pub-centro"><h2>Este envio foi cancelado</h2><p>Fale com o escritório se ainda precisar assinar.</p></section>
        : d.situacao === 'recusado' || feito === 'recusado' ? <section className="oj-pub-cartao oj-pub-centro"><h2>Assinatura recusada</h2><p>O escritório foi avisado.</p></section>
          : jaAssinou ? (
            <section className="oj-pub-cartao oj-pub-centro" role="status">
              <span className="oj-pub-selo"><ShieldCheck className="w-6 h-6" /></span>
              <h2>Assinatura registrada</h2>
              <p>{d.situacao === 'concluido' ? 'Todas as pessoas já assinaram. A via assinada está disponível acima.' : 'Falta a assinatura de outras pessoas. Este mesmo link mostrará a via final quando todos assinarem.'}</p>
              {d.signatario.assinado_em && <p className="oj-pub-meta">Assinado em {dataHora(d.signatario.assinado_em)}</p>}
            </section>
          ) : d.aguardando_outros ? <section className="oj-pub-cartao oj-pub-centro"><h2>Ainda não é a sua vez</h2><p>Outra pessoa precisa assinar antes de você. Volte a este link depois.</p></section>
            : (
              <section className="oj-pub-cartao">
                <h2>Assine</h2>
                <div className="oj-pub-form">
                  <label><span>Nome completo</span><input value={nome} maxLength={160} autoComplete="name" onChange={(e) => setNome(e.target.value)} /></label>
                  <label><span>CPF</span><input className="oj-mono" value={cpf} inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" onChange={(e) => setCpf(mascaraCpf(e.target.value))} /></label>
                </div>
                <div className="oj-pub-abas" role="tablist" aria-label="Como assinar">
                  <button type="button" role="tab" aria-selected={modo === 'desenho'} onClick={() => setModo('desenho')}>Desenhar</button>
                  <button type="button" role="tab" aria-selected={modo === 'digitada'} onClick={() => setModo('digitada')}>Digitar</button>
                </div>
                {modo === 'desenho' ? <Quadro onMudar={setDesenho} /> : <div className="oj-assinatura-digitada" aria-label="Prévia da assinatura">{nome || 'Seu nome'}</div>}
                <label className="oj-pub-check"><input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} /><span>Li o documento e concordo em assiná-lo eletronicamente. Sei que ficam registrados meu nome, CPF, data, hora e endereço IP.</span></label>
                <label className="oj-pub-check"><input type="checkbox" checked={local} onChange={(e) => setLocal(e.target.checked)} /><span>Incluir minha localização aproximada no registro (opcional).</span></label>
                {falha && <div className="oj-pub-erro" role="alert"><AlertTriangle className="w-4 h-4 shrink-0" />{falha}</div>}
                <button type="button" className="oj-pub-botao" disabled={enviando} onClick={() => void assinar()}>{enviando ? 'Registrando…' : 'Assinar documento'}</button>
                <button type="button" className="oj-pub-link" onClick={() => void recusar()}>Não vou assinar</button>
              </section>
            )}
    </Moldura>
  );
}
