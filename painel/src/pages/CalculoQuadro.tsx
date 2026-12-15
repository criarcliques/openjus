// BANCADA DAS CALCULADORAS EM QUADRO — aposentadoria (tempo e regras), rescisão, alimentos e revisional bancária.
// O formulário é montado a partir do catálogo que a API devolve (api/src/calculo/tipos.js) e o resultado vem num
// formato só (destaque, resumo, tabelas, avisos, fundamentos). Recalcula sozinho; salvar guarda entrada e resultado.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Download, FileUp, Info, Loader2, Plus, Printer, Save, Trash2, X } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { calculosApi, type CalculoQuadro, type CampoCalculo, type Celula, type ResultadoQuadro, type TipoCatalogo } from '../lib/api-calculos';
import { formatarCentavosInput, hojeIso, parseReaisParaCentavos } from '../lib/format';
import { baixarCsv, Botao, Campo, dataBr, Migalha, Pilula, reais } from '../ui/kit';
import { SeletorCliente } from '../components/SeletorCliente';
import { lerArquivoCnis, type LeituraCnis } from '../lib/cnis';

type Linha = Record<string, string | boolean>;
type Valores = Record<string, string | boolean | Linha[]>;
type Coluna = Omit<CampoCalculo, 'grupo'>;

const padraoDe = (c: Coluna): string | boolean => (c.tipo === 'sim_nao' ? c.padrao === true : c.padrao === 'hoje' ? hojeIso() : typeof c.padrao === 'string' ? c.padrao : '');
const linhaNova = (c: CampoCalculo): Linha => Object.fromEntries((c.colunas || []).map((x) => [x.id, padraoDe(x)]));
const visivel = (c: CampoCalculo, v: Valores) => !c.se || c.se.em.includes(String(v[c.se.campo] ?? ''));

function valoresIniciais(t: TipoCatalogo): Valores {
  const v: Valores = {};
  for (const c of t.campos) {
    if (c.id in v && c.se) continue; // campo repetido com condições diferentes (ex.: aviso): vale o primeiro padrão
    v[c.id] = c.tipo === 'lista' ? Array.from({ length: c.minimo || 0 }, () => linhaNova(c)) : padraoDe(c);
  }
  return v;
}
/** entrada guardada → valores do formulário (centavos viram texto em reais) */
function valoresDaEntrada(t: TipoCatalogo, e: Record<string, unknown>): Valores {
  const v = valoresIniciais(t);
  const texto = (c: Coluna, x: unknown): string | boolean => {
    if (c.tipo === 'sim_nao') return x === true;
    if (x === null || x === undefined) return '';
    if (c.tipo === 'dinheiro') return formatarCentavosInput(Number(x));
    return c.tipo === 'percentual' ? String(x).replace('.', ',') : String(x);
  };
  for (const c of t.campos) {
    if (!(c.id in e)) continue;
    if (c.tipo === 'lista') v[c.id] = (Array.isArray(e[c.id]) ? e[c.id] as Array<Record<string, unknown>> : []).map((l) => Object.fromEntries((c.colunas || []).map((x) => [x.id, texto(x, l[x.id])])));
    else v[c.id] = texto(c, e[c.id]);
  }
  return v;
}

/** valores do formulário → entrada do motor; devolve o que falta, em palavras, enquanto não dá para calcular */
function montar(t: TipoCatalogo, v: Valores): { entrada?: Record<string, unknown>; falta?: string } {
  const converter = (c: Coluna, bruto: string | boolean, rot: string): { valor?: unknown; falta?: string } => {
    if (c.tipo === 'sim_nao') return { valor: bruto === true };
    let s = String(bruto ?? '').trim();
    // opção que não existe nesta lista (o campo mudou de lista por causa de outra escolha): vale o padrão
    if (c.tipo === 'opcao' && !(c.opcoes || []).some((o) => o.id === s)) s = String(c.padrao ?? '');
    if (!s) return c.obrigatorio ? { falta: `Informe ${rot}` } : { valor: null };
    if (c.tipo === 'dinheiro') { const n = parseReaisParaCentavos(s); return n === null ? { falta: `Valor inválido em ${rot}` } : { valor: n }; }
    if (c.tipo === 'percentual') return { valor: s.replace(',', '.') };
    if (c.numero || c.tipo === 'numero') return /^\d+$/.test(s) ? { valor: Number(s) } : { falta: `Número inválido em ${rot}` };
    return { valor: s };
  };
  const e: Record<string, unknown> = {};
  for (const c of t.campos) {
    if (!visivel(c, v)) continue;
    if (c.tipo === 'lista') {
      const linhas = [];
      for (const [i, l] of ((v[c.id] as Linha[]) || []).entries()) {
        if ((c.colunas || []).every((x) => x.tipo === 'opcao' || x.tipo === 'sim_nao' || !String(l[x.id] ?? '').trim())) continue; // linha em branco
        const o: Record<string, unknown> = {};
        for (const x of c.colunas || []) {
          const r = converter(x, l[x.id], `${x.rotulo.toLowerCase()} (${c.rotulo.toLowerCase()} ${i + 1})`);
          if (r.falta) return { falta: r.falta };
          o[x.id] = r.valor;
        }
        linhas.push(o);
      }
      if ((c.minimo || 0) > linhas.length) return { falta: `Informe ao menos um(a) ${c.rotulo.toLowerCase()}` };
      e[c.id] = linhas;
    } else {
      const r = converter(c, v[c.id] as string | boolean, c.rotulo.toLowerCase().replace(/ \(.*$/, ''));
      if (r.falta) return { falta: r.falta };
      e[c.id] = r.valor;
    }
  }
  return { entrada: e };
}

const txt = (x: Celula) => (typeof x === 'string' ? x : reais(x.c));

export function BancadaQuadro({ sessao, tipo, inicial, onFechar, onCriado }: {
  sessao: SessaoRito; tipo: TipoCatalogo; inicial: CalculoQuadro | null; onFechar: () => void; onCriado: (id: number) => void;
}) {
  const [v, setV] = useState<Valores>(() => (inicial ? valoresDaEntrada(tipo, inicial.entrada) : valoresIniciais(tipo)));
  const [titulo, setTitulo] = useState(inicial?.titulo || '');
  const [clienteId, setClienteId] = useState(inicial?.cliente_id ? String(inicial.cliente_id) : '');
  const [processoId, setProcessoId] = useState(inicial?.processo_id ? String(inicial.processo_id) : '');
  const [salvo, setSalvo] = useState<CalculoQuadro | null>(inicial);
  const [res, setRes] = useState<ResultadoQuadro | null>(inicial?.resultado || null);
  const [calculando, setCalculando] = useState(false);
  const [erroCalc, setErroCalc] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { clientes, processos } = useVinculos();
  const mudar = (id: string, valor: string | boolean | Linha[]) => setV((a) => ({ ...a, [id]: valor }));

  const montada = useMemo(() => montar(tipo, v), [tipo, v]);
  const chave = montada.entrada ? JSON.stringify(montada.entrada) : '';
  const chaveSalva = useMemo(() => (salvo ? JSON.stringify(montar(tipo, valoresDaEntrada(tipo, salvo.entrada)).entrada) : ''), [salvo, tipo]);
  const mudouConta = !!salvo && chave !== chaveSalva;
  const mudou = !salvo || mudouConta || titulo.trim() !== salvo.titulo || clienteId !== (salvo.cliente_id ? String(salvo.cliente_id) : '') || processoId !== (salvo.processo_id ? String(salvo.processo_id) : '');

  const pedido = useRef(0);
  useEffect(() => {
    if (!montada.entrada) { setRes(null); setErroCalc(null); setCalculando(false); return; }
    if (salvo && !mudouConta) { setRes(salvo.resultado); setErroCalc(null); setCalculando(false); return; }
    const n = ++pedido.current;
    const ctrl = new AbortController();
    setCalculando(true);
    const t = window.setTimeout(() => {
      calculosApi.simularQuadro(tipo.id, montada.entrada, ctrl.signal)
        .then((r) => { if (n === pedido.current) { setRes(r.resultado); setErroCalc(null); } })
        .catch((e) => { if (n === pedido.current && !ctrl.signal.aborted) { setRes(null); setErroCalc(e instanceof ErroApi ? e.message : 'Não foi possível calcular.'); } })
        .finally(() => { if (n === pedido.current) setCalculando(false); });
    }, 450);
    return () => { window.clearTimeout(t); ctrl.abort(); };
  }, [chave, salvo, mudouConta, tipo.id]);

  const nomeCliente = clientes.find((c) => String(c.id) === clienteId)?.nome;
  const tituloSugerido = `${tipo.nome}${nomeCliente ? `: ${nomeCliente}` : ''}`;

  async function salvar() {
    if (!montada.entrada) return;
    setOcupado(true); setErro(null);
    try {
      const dados = { titulo: titulo.trim() || tituloSugerido, cliente_id: clienteId ? Number(clienteId) : null, processo_id: processoId ? Number(processoId) : null, entrada: montada.entrada, tipo: tipo.id };
      const r = (salvo ? await calculosApi.salvar(salvo.id, dados) : await calculosApi.criar(dados)).calculo as unknown as CalculoQuadro;
      setSalvo(r); setTitulo(r.titulo); setV(valoresDaEntrada(tipo, r.entrada)); setRes(r.resultado);
      if (!salvo) onCriado(r.id);
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível salvar.'); }
    finally { setOcupado(false); }
  }
  async function conferir(sim: boolean) {
    if (!salvo) return;
    setOcupado(true); setErro(null);
    try { setSalvo((await calculosApi.conferir(salvo.id, sim)).calculo as unknown as CalculoQuadro); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível marcar.'); }
    finally { setOcupado(false); }
  }
  async function apagar() {
    if (!salvo || !window.confirm('Apagar este cálculo? Não dá para desfazer.')) return;
    setOcupado(true);
    try { await calculosApi.apagar(salvo.id); onFechar(); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível apagar.'); setOcupado(false); }
  }
  function csv() {
    if (!res) return;
    const linhas: string[][] = [[res.destaque.rotulo, res.destaque.texto ?? reais(res.destaque.centavos || 0)], ...res.resumo.map((x) => [x.rotulo, x.texto ?? reais(x.centavos || 0)])];
    for (const t of res.tabelas) { linhas.push([], [t.titulo], t.colunas, ...t.linhas.map((l) => l.map(txt))); }
    baixarCsv(`calculo-${(titulo || tituloSugerido).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').slice(0, 50)}.csv`, ['Item', 'Valor'], linhas);
  }

  const grupos = [...new Set(tipo.campos.map((c) => c.grupo))];
  return (
    <div className="sl-palco k-pagina oj-calc-bancada">
      <header className="k-topo">
        <div className="min-w-0 flex-1">
          <div className="k-topo-linha"><Migalha rotulo="Cálculos" onClick={onFechar} />
            {salvo && (salvo.estado === 'conferido' && !mudouConta ? <Pilula tom="ok">Conferido{salvo.conferido_por_nome ? ` por ${salvo.conferido_por_nome}` : ''}</Pilula> : <Pilula tom="alerta">A conferir</Pilula>)}
            {salvo && mudou && <Pilula tom="suave">Alterações não salvas</Pilula>}
          </div>
          <input className="oj-calc-titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={tituloSugerido} maxLength={160} aria-label="Título do cálculo" />
        </div>
        <div className="k-acoes">
          {salvo && <Botao icone={Trash2} onClick={() => void apagar()} disabled={ocupado} aria-label="Apagar cálculo" title="Apagar" />}
          <Botao icone={Download} onClick={csv} disabled={!res}>Planilha</Botao>
          <Botao icone={Printer} onClick={() => window.print()} disabled={!res}>Imprimir</Botao>
          {salvo && !mudou && sessao.permissoes.advogado && (salvo.estado === 'conferido'
            ? <Botao onClick={() => void conferir(false)} disabled={ocupado}>Desfazer conferência</Botao>
            : <Botao icone={Check} onClick={() => void conferir(true)} disabled={ocupado}>Conferi</Botao>)}
          <Botao escuro icone={Save} onClick={() => void salvar()} disabled={ocupado || !montada.entrada || !!erroCalc || (!!salvo && !mudou)}>{salvo ? 'Salvar alterações' : 'Salvar'}</Botao>
        </div>
      </header>
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}

      <div className="oj-calc-grade">
        <div className="oj-calc-form">
          {tipo.id === 'previdenciario' && (
            <ImportarCnis temVinculos={((v.vinculos as Linha[]) || []).some((l) => String(l.inicio || '').trim())} onLido={(r) => setV((a) => ({
              ...a,
              vinculos: r.periodos.map((p) => ({ inicio: p.inicio, fim: p.fim || '', tipo: 'comum', descricao: p.descricao })),
              ...(r.salarios?.length ? { salarios: r.salarios.map((x) => ({ competencia: x.competencia, valor_centavos: formatarCentavosInput(x.valor_centavos) })) } : {}),
              ...(r.segurado.data_nascimento ? { data_nascimento: r.segurado.data_nascimento } : {}),
            }))} />
          )}
          {grupos.map((g) => {
            const campos = tipo.campos.filter((c) => c.grupo === g && visivel(c, v));
            if (!campos.length) return null;
            const simples = campos.filter((c) => c.tipo !== 'lista' && c.tipo !== 'sim_nao');
            return (
              <section key={g} className="k-cartao">
                <h2 className="oj-calc-h">{g}</h2>
                {simples.length > 0 && <div className="k-form k-form-2">{simples.map((c) => <CampoSimples key={`${c.id}-${c.rotulo}`} c={c} valor={v[c.id] as string} onChange={(x) => mudar(c.id, x)} />)}</div>}
                {campos.filter((c) => c.tipo === 'sim_nao').map((c) => (
                  <label key={c.id} className="oj-calc-check"><input type="checkbox" checked={v[c.id] === true} onChange={(e) => mudar(c.id, e.target.checked)} /><span>{c.rotulo}{c.ajuda && <small className="block !ml-0">{c.ajuda}</small>}</span></label>
                ))}
                {campos.filter((c) => c.tipo === 'lista').map((c) => <Lista key={c.id} c={c} linhas={(v[c.id] as Linha[]) || []} onChange={(l) => mudar(c.id, l)} />)}
                {simples.filter((c) => c.ajuda).map((c) => <p key={c.id} className="oj-ajuda">{c.ajuda}</p>)}
              </section>
            );
          })}
          <Vinculos clientes={clientes} processos={processos} clienteId={clienteId} processoId={processoId} onCliente={setClienteId} onProcesso={setProcessoId} />
        </div>

        <aside className="oj-calc-res" aria-live="polite">
          <section className="k-cartao oj-calc-total" data-calculando={calculando || undefined}>
            <div className="oj-calc-total-rot">{res ? res.destaque.rotulo : 'Resultado'}{calculando && <Loader2 className="w-4 h-4 animate-spin" />}</div>
            <div className={`oj-calc-total-valor ${res?.destaque.texto ? 'oj-calc-total-texto' : 'oj-mono'}`}>{res ? (res.destaque.texto ?? reais(res.destaque.centavos || 0)) : '—'}</div>
            {!res && !erroCalc && <p className="oj-ajuda">{montada.falta ? `${montada.falta} para ver o resultado.` : 'Calculando…'}</p>}
            {erroCalc && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erroCalc}</div>}
            {res && <dl className="oj-calc-totais">{res.resumo.map((x) => <div key={x.rotulo}><dt>{x.rotulo}</dt><dd className={x.texto ? '' : 'oj-mono'}>{x.texto ?? reais(x.centavos || 0)}</dd></div>)}</dl>}
          </section>
          {res && res.avisos.map((a) => <div key={a} className="k-aviso oj-calc-aviso" data-tom="alerta"><AlertTriangle className="w-4 h-4 mt-0.5" /><span>{a}</span></div>)}
          {res && res.tabelas.map((t) => (
            <section key={t.titulo} className="k-cartao">
              <h2 className="oj-calc-h">{t.titulo}</h2>
              <div className="oj-calc-tabela-caixa"><Quadro t={t} /></div>
            </section>
          ))}
          {res && (
            <section className="k-cartao">
              <div className="oj-calc-fund !border-0 !pt-0"><h3>Fundamentos</h3><ul>{res.fundamentos.map((x) => <li key={x.rotulo}><b>{x.rotulo}.</b> {x.texto}</li>)}</ul></div>
              <p className="oj-ajuda">Motor {res.versao_motor}. {res.aviso}</p>
            </section>
          )}
        </aside>
      </div>
      {res && createPortal(
        <div className="oj-calc-impressao">
          <header><h1>{titulo.trim() || tituloSugerido}</h1><p>{sessao.conta.nome}{nomeCliente ? ` · ${nomeCliente}` : ''} · {tipo.nome} · {dataBr(res.data_final)}</p></header>
          <table className="oj-imp-totais"><tbody>
            {res.resumo.map((x) => <tr key={x.rotulo}><td>{x.rotulo}</td><td>{x.texto ?? reais(x.centavos || 0)}</td></tr>)}
            <tr className="oj-imp-total"><td>{res.destaque.rotulo}</td><td>{res.destaque.texto ?? reais(res.destaque.centavos || 0)}</td></tr>
          </tbody></table>
          {res.tabelas.map((t) => <div key={t.titulo}><h2>{t.titulo}</h2><Quadro t={t} /></div>)}
          <h2>Fundamentos</h2>
          <ul>{res.fundamentos.map((x) => <li key={x.rotulo}><b>{x.rotulo}.</b> {x.texto}</li>)}</ul>
          {res.avisos.length > 0 && <><h2>Observações</h2><ul>{res.avisos.map((a) => <li key={a}>{a}</li>)}</ul></>}
          <footer>{salvo && !mudouConta && salvo.estado === 'conferido' ? `Conferido por ${salvo.conferido_por_nome}. ` : 'Cálculo ainda não conferido por advogado(a). '}Gerado no OpenJus, motor de cálculo {res.versao_motor}.</footer>
        </div>, document.body)}
    </div>
  );
}

function Quadro({ t }: { t: ResultadoQuadro['tabelas'][number] }) {
  return (
    <table className="oj-calc-quadro oj-imp-memoria">
      <thead><tr>{t.colunas.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
      <tbody>{t.linhas.map((l, i) => <tr key={i}>{l.map((x, j) => <td key={j} className={typeof x === 'string' ? '' : 'oj-mono oj-calc-num'}>{txt(x)}</td>)}</tr>)}</tbody>
    </table>
  );
}

function Entrada({ c, valor, onChange }: { c: Coluna; valor: string; onChange: (v: string) => void }) {
  if (c.tipo === 'opcao') return <select className="k-select" value={(c.opcoes || []).some((o) => o.id === valor) ? valor : String(c.padrao ?? '')} onChange={(e) => onChange(e.target.value)}>{(c.opcoes || []).map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}</select>;
  if (c.tipo === 'data') return <input className="k-input" type="date" value={valor} onChange={(e) => onChange(e.target.value)} />;
  if (c.tipo === 'mes') return <input className="k-input" type="month" value={valor} onChange={(e) => onChange(e.target.value)} />;
  if (c.tipo === 'texto') return <input className="k-input" value={valor} maxLength={80} onChange={(e) => onChange(e.target.value)} />;
  return <input className={`k-input ${c.tipo === 'dinheiro' ? 'oj-mono' : ''}`} inputMode={c.tipo === 'numero' ? 'numeric' : 'decimal'} placeholder={c.tipo === 'dinheiro' ? '0,00' : ''} value={valor} onChange={(e) => onChange(e.target.value)} />;
}
function CampoSimples({ c, valor, onChange }: { c: CampoCalculo; valor: string; onChange: (v: string) => void }) {
  return <Campo rotulo={c.rotulo}><Entrada c={c} valor={valor ?? ''} onChange={onChange} /></Campo>;
}
function Lista({ c, linhas, onChange }: { c: CampoCalculo; linhas: Linha[]; onChange: (l: Linha[]) => void }) {
  const cols = c.colunas || [];
  return (
    <>
      {c.ajuda && <p className="oj-ajuda">{c.ajuda}</p>}
      <div className="oj-calc-linhas">
        {linhas.map((l, i) => (
          <div key={i} className="oj-calc-lista-linha" style={{ gridTemplateColumns: `${cols.map((x) => (x.tipo === 'texto' ? 'minmax(0, 1.4fr)' : 'minmax(0, 1fr)')).join(' ')} auto` }}>
            {cols.map((x) => <Campo key={x.id} rotulo={i === 0 ? x.rotulo : <span className="sr-only">{x.rotulo}</span>}><Entrada c={x} valor={String(l[x.id] ?? '')} onChange={(nv) => onChange(linhas.map((y, j) => (j === i ? { ...y, [x.id]: nv } : y)))} /></Campo>)}
            <button type="button" className="oj-calc-tirar" aria-label={`Remover ${c.rotulo.toLowerCase()} ${i + 1}`} disabled={linhas.length <= (c.minimo || 0)} onClick={() => onChange(linhas.filter((_, j) => j !== i))}><X className="w-4 h-4" /></button>
          </div>
        ))}
      </div>
      <div><Botao icone={Plus} onClick={() => onChange([...linhas, linhaNova(c)])}>Adicionar {c.rotulo.toLowerCase()}</Botao></div>
    </>
  );
}

// ---------- importar o extrato do CNIS (aposentadoria) ----------
export function ImportarCnis({ temVinculos, onLido }: { temVinculos: boolean; onLido: (r: LeituraCnis) => void }) {
  const [etapa, setEtapa] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [lido, setLido] = useState<LeituraCnis | null>(null);
  const [sobre, setSobre] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  async function ler(arquivo: File | undefined) {
    if (!arquivo || etapa) return;
    if (temVinculos && !window.confirm('Os vínculos já preenchidos serão trocados pelos do extrato. Continuar?')) return;
    setErro(null); setLido(null); setEtapa('Lendo o arquivo…');
    try { const r = await lerArquivoCnis(arquivo, setEtapa); setLido(r); onLido(r); }
    catch (e) { setErro(e instanceof Error && e.message ? e.message : 'Não consegui ler o extrato.'); }
    finally { setEtapa(null); if (entrada.current) entrada.current.value = ''; }
  }
  return (
    <section className="k-cartao">
      <h2 className="oj-calc-h">Extrato do CNIS</h2>
      <label className="oj-calc-soltar" data-sobre={sobre || undefined} data-ocupado={!!etapa || undefined}
        onDragOver={(e) => { e.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)}
        onDrop={(e) => { e.preventDefault(); setSobre(false); void ler(e.dataTransfer.files[0]); }}>
        <input ref={entrada} type="file" accept="application/pdf,image/png,image/jpeg,image/webp" className="sr-only" disabled={!!etapa} onChange={(e) => void ler(e.target.files?.[0])} />
        {etapa ? <Loader2 className="w-5 h-5 animate-spin" /> : <FileUp className="w-5 h-5" strokeWidth={1.7} />}
        <span><b>{etapa || 'Solte aqui o PDF do CNIS ou clique para escolher'}</b>
          <small>{etapa ? 'Extrato escaneado ou foto demora mais: a leitura é feita no seu navegador.' : 'Baixe no Meu INSS a versão com vínculos e remunerações. Foto ou PDF escaneado também serve, com leitura por OCR. O arquivo não é guardado.'}</small></span>
      </label>
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      {lido && (
        <div className="oj-calc-cnis">
          <p><b>{lido.segurado.nome || 'Extrato lido'}</b>{lido.segurado.cpf ? ` · CPF ${lido.segurado.cpf}` : ''} · {lido.resumo.vinculos} vínculo(s), {lido.resumo.competencias} remuneração(ões){lido.resumo.beneficios ? `, ${lido.resumo.beneficios} benefício(s)` : ''}{lido.origem === 'ocr' ? ' · lido por OCR' : ''}</p>
          <p className="oj-ajuda !mt-0">{lido.aviso} Os {lido.resumo.periodos} período(s) estão na lista abaixo e podem ser corrigidos.</p>
          {lido.alertas.length > 0 && (
            <ul>
              {lido.alertas.map((a, i) => (
                <li key={i} data-nivel={a.nivel}>{a.nivel === 'info' ? <Info className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}<span>{a.texto}</span></li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

// ---------- vínculo com cliente e processo (usado também pela bancada de atualização) ----------
type ClienteOpcao = { id: number; nome: string; documento?: string | null };
type ProcessoOpcao = { id: number; numero_cnj: string; classe?: string | null };
export function useVinculos() {
  const [clientes, setClientes] = useState<ClienteOpcao[]>([]);
  const [processos, setProcessos] = useState<ProcessoOpcao[]>([]);
  useEffect(() => {
    calculosApi.clientes().then((r) => setClientes(r.clientes.map((c) => ({ id: c.id, nome: c.nome, documento: c.cpf_cnpj })))).catch(() => {});
    calculosApi.processos().then((r) => setProcessos(r.processos)).catch(() => {});
  }, []);
  return { clientes, processos };
}
export function Vinculos({ clientes, processos, clienteId, processoId, onCliente, onProcesso }: {
  clientes: ClienteOpcao[]; processos: ProcessoOpcao[]; clienteId: string; processoId: string; onCliente: (v: string) => void; onProcesso: (v: string) => void;
}) {
  return (
    <section className="k-cartao">
      <h2 className="oj-calc-h">Vincular (opcional)</h2>
      <div className="k-form k-form-2">
        <Campo rotulo="Cliente"><SeletorCliente clientes={clientes} valor={clienteId} onChange={onCliente} vazio="Sem cliente" largo /></Campo>
        <Campo rotulo="Processo">
          <select className="k-select" value={processoId} onChange={(e) => onProcesso(e.target.value)}>
            <option value="">Sem processo</option>
            {processos.map((p) => <option key={p.id} value={p.id}>{p.numero_cnj}{p.classe ? ` · ${p.classe.slice(0, 40)}` : ''}</option>)}
          </select>
        </Campo>
      </div>
      <p className="oj-ajuda">Vinculado, o cálculo aparece no histórico filtrado pelo cliente e pelo processo.</p>
    </section>
  );
}
