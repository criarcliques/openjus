// CÁLCULOS — central dos cálculos do escritório. Daqui a pessoa abre a bancada (tela cheia) de um cálculo novo ou
// guardado. Cada cálculo tem endereço próprio (?calculo=12), para abrir em outra aba ou mandar o link.
import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, RefreshCw } from 'lucide-react';
import { OjAposentadoria, OjAtualizacao, OjCalculo, OjContrato, OjPensao, OjRelatorio, OjRescisao, OjRevisional, OjSelo } from '../ui/icones';
import { ErroApi, type SessaoRito } from '../lib/api';
import { calculosApi, NOME_REGIME, NOME_TIPO, type CalculoQuadro, type CalculoResumo, type Regime, type SerieIndice, type TipoCalculo, type TipoCatalogo } from '../lib/api-calculos';
import { Botao, Chips, dataBr, Grupo, Modal, Pagina, Pilula, reais, Tabela, Topo, type Coluna } from '../ui/kit';
import { BancadaAtualizacao } from './CalculoAtualizacao';
import { BancadaQuadro } from './CalculoQuadro';

type TipoQuadro = TipoCatalogo['id'];
type Aberto = { id: number } | { novo: Regime } | { quadro: TipoQuadro } | null;
const REGIMES: Regime[] = ['civel', 'fazenda', 'trabalhista', 'tributario'];
const QUADROS: TipoQuadro[] = ['previdenciario', 'rescisao', 'alimentos', 'bancario'];
const ICONE_QUADRO: Record<TipoQuadro, typeof OjCalculo> = { previdenciario: OjAposentadoria, rescisao: OjRescisao, alimentos: OjPensao, bancario: OjRevisional };

function abertoDoEndereco(): Aberto {
  const v = new URL(window.location.href).searchParams.get('calculo');
  if (!v) return null;
  if (/^\d+$/.test(v)) return { id: Number(v) };
  const r = v.replace(/^novo-/, '');
  if (REGIMES.includes(r as Regime)) return { novo: r as Regime };
  return QUADROS.includes(r as TipoQuadro) ? { quadro: r as TipoQuadro } : null;
}
function gravarEndereco(a: Aberto, substituir = false) {
  const url = new URL(window.location.href);
  if (!a) url.searchParams.delete('calculo');
  else url.searchParams.set('calculo', 'id' in a ? String(a.id) : `novo-${'novo' in a ? a.novo : a.quadro}`);
  if (substituir) window.history.replaceState(null, '', url); else window.history.pushState(null, '', url);
}

const CARTOES: Array<{ regime: Regime; icone: typeof OjCalculo; titulo: string; texto: string }> = [
  { regime: 'civel', icone: OjAtualizacao, titulo: 'Cível', texto: 'Dívidas entre particulares, indenizações e cumprimento de sentença. IPCA e taxa legal depois de 30/08/2024.' },
  { regime: 'fazenda', icone: OjSelo, titulo: 'Fazenda Pública', texto: 'Condenações contra União, INSS, estados e municípios. Poupança, Selic da EC 113 e o critério depois da EC 136.' },
  { regime: 'trabalhista', icone: OjContrato, titulo: 'Trabalhista', texto: 'ADC 58: IPCA-E e TR antes do ajuizamento, Selic depois, IPCA e taxa legal a partir de 30/08/2024.' },
  { regime: 'tributario', icone: OjRelatorio, titulo: 'Indébito tributário', texto: 'Restituição de tributo federal pago a maior: Selic simples da Lei 9.250/1995.' },
];

export function PaginaCalculos({ sessao, onBancada }: { sessao: SessaoRito; onBancada: (aberta: boolean) => void }) {
  const [aberto, setAberto] = useState<Aberto>(abertoDoEndereco);
  const [lista, setLista] = useState<CalculoResumo[] | null>(null);
  const [series, setSeries] = useState<SerieIndice[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [verIndices, setVerIndices] = useState(false);
  const [tipos, setTipos] = useState<TipoCatalogo[] | null>(null);
  const [filtro, setFiltro] = useState<'todos' | TipoCalculo>('todos');
  useEffect(() => { calculosApi.tipos().then((r) => setTipos(r.tipos)).catch(() => setTipos([])); }, []);

  async function carregar() {
    try {
      const [l, i] = await Promise.all([calculosApi.listar(), calculosApi.indices()]);
      setLista(l.calculos); setSeries(i.series); setErro(null);
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível carregar os cálculos.'); }
  }
  useEffect(() => { if (!aberto) void carregar(); }, [aberto]);
  useEffect(() => { onBancada(!!aberto); return () => onBancada(false); }, [aberto, onBancada]);
  useEffect(() => {
    const voltar = () => setAberto(abertoDoEndereco());
    window.addEventListener('popstate', voltar);
    return () => window.removeEventListener('popstate', voltar);
  }, []);

  const abrir = (a: Aberto) => { gravarEndereco(a); setAberto(a); };

  if (aberto) {
    const fechar = () => abrir(null);
    const criado = (id: number) => { gravarEndereco({ id }, true); setAberto({ id }); };
    if ('novo' in aberto) return <BancadaAtualizacao key={`n${aberto.novo}`} sessao={sessao} id={null} regimeInicial={aberto.novo} onFechar={fechar} onCriado={criado} />;
    return <Abrir key={'id' in aberto ? `c${aberto.id}` : `q${aberto.quadro}`} sessao={sessao} aberto={aberto} onFechar={fechar} onCriado={criado} />;
  }

  const semIndices = !!series && series.every((s) => s.meses === 0);
  const comErro = series?.filter((s) => s.erro) || [];
  const colunas: Coluna<CalculoResumo>[] = [
    { id: 'titulo', titulo: 'Cálculo', ordem: (c) => c.titulo.toLowerCase(), celula: (c) => <div className="font-medium">{c.titulo}<small className="block text-[12.5px] font-normal opacity-70">{c.tipo === 'atualizacao' ? `Atualização · ${NOME_REGIME[c.regime as Regime] || ''}` : NOME_TIPO[c.tipo]}{c.cliente_nome ? ` · ${c.cliente_nome}` : ''}{c.numero_cnj ? ` · ${c.numero_cnj}` : ''}</small></div> },
    { id: 'ate', titulo: 'Data-base', ordem: (c) => c.data_final, celula: (c) => <span className="oj-mono">{dataBr(c.data_final)}</span> },
    { id: 'total', titulo: 'Resultado', classe: 'text-right', ordem: (c) => c.total_centavos, celula: (c) => <span className="oj-mono">{c.total_centavos ? reais(c.total_centavos) : '—'}</span> },
    { id: 'estado', titulo: 'Situação', ordem: (c) => c.estado, celula: (c) => (c.estado === 'conferido' ? <Pilula tom="ok">Conferido{c.conferido_por_nome ? ` por ${c.conferido_por_nome.split(' ')[0]}` : ''}</Pilula> : <Pilula tom="alerta">A conferir</Pilula>) },
    { id: 'quando', titulo: 'Salvo em', ordem: (c) => c.atualizado_em, celula: (c) => <span className="oj-mono opacity-70">{dataBr(c.atualizado_em)}</span> },
  ];

  return (
    <Pagina>
      <Topo titulo="Cálculos" sub="Atualização de valores com a memória pronta para a petição."
        acoes={<Botao icone={Database} onClick={() => setVerIndices(true)}>Índices</Botao>} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      {semIndices && (
        <div className="k-aviso" data-tom="alerta"><AlertTriangle className="w-4 h-4 mt-0.5" />
          <span>A base ainda não tem os índices do Banco Central. O servidor busca sozinho alguns segundos depois de ligar e precisa de acesso à internet.
            {sessao.usuario.papel === 'dono' ? ' Em "Índices" dá para pedir a sincronização agora.' : ' Peça ao responsável pelo escritório para sincronizar em "Índices".'}</span></div>
      )}
      {!semIndices && comErro.length > 0 && (
        <div className="k-aviso" data-tom="alerta"><AlertTriangle className="w-4 h-4 mt-0.5" />
          <span>A última sincronização falhou em {comErro.map((s) => s.nome).join(', ')}. Os cálculos usam o que já estava na base.</span></div>
      )}

      <section aria-label="Novo cálculo">
        <h2 className="oj-calc-secao">Atualizar um valor</h2>
        <div className="oj-calc-cartoes">
          {CARTOES.map((c) => (
            <button key={c.regime} type="button" className="oj-calc-cartao" onClick={() => abrir({ novo: c.regime })}>
              <span className="oj-calc-cartao-icone"><c.icone className="w-5 h-5" strokeWidth={1.7} /></span>
              <b>{c.titulo}</b>
              <span>{c.texto}</span>
            </button>
          ))}
        </div>
        <p className="oj-ajuda">Em todos: várias parcelas, pagamentos parciais com imputação (juros primeiro), multa e honorários do art. 523 do CPC. </p>
      </section>

      <section aria-label="Calculadoras">
        <h2 className="oj-calc-secao">Calculadoras</h2>
        <div className="oj-calc-cartoes">
          {(tipos || []).map((t) => {
            const I = ICONE_QUADRO[t.id] || OjCalculo;
            return (
              <button key={t.id} type="button" className="oj-calc-cartao" onClick={() => abrir({ quadro: t.id })}>
                <span className="oj-calc-cartao-icone"><I className="w-5 h-5" strokeWidth={1.7} /></span>
                <b>{t.nome}</b>
                <span>{t.resumo}</span>
              </button>
            );
          })}
        </div>
      </section>

      <Grupo pasta titulo="Histórico de cálculos" extra={lista && lista.length > 0 ? (
        <Chips<'todos' | TipoCalculo> valor={filtro} onChange={setFiltro} opcoes={[{ id: 'todos', rotulo: 'Todos', qtd: lista.length },
          ...(Object.keys(NOME_TIPO) as TipoCalculo[]).filter((t) => lista.some((c) => c.tipo === t)).map((t) => ({ id: t, rotulo: NOME_TIPO[t], qtd: lista.filter((c) => c.tipo === t).length }))]} />
      ) : undefined}>
        {!lista ? <div className="k-vazio">Carregando…</div> : (
          <Tabela colunas={colunas} linhas={filtro === 'todos' ? lista : lista.filter((c) => c.tipo === filtro)} chave={(c) => c.id} rotulo="cálculos" reiniciarCom={filtro} onLinha={(c) => abrir({ id: c.id })}
            vazio={<div className="k-vazio"><b>Nenhum cálculo guardado</b>Escolha um cálculo acima, preencha e salve. Tudo o que for salvo fica aqui, com data e quem fez.</div>} />
        )}
      </Grupo>

      {verIndices && <Indices dono={sessao.usuario.papel === 'dono'} onFechar={() => { setVerIndices(false); void carregar(); }} />}
    </Pagina>
  );
}

/** Abre um cálculo guardado (descobre o tipo) ou uma calculadora nova do catálogo. */
function Abrir({ sessao, aberto, onFechar, onCriado }: { sessao: SessaoRito; aberto: { id: number } | { quadro: TipoQuadro }; onFechar: () => void; onCriado: (id: number) => void }) {
  const [tipos, setTipos] = useState<TipoCatalogo[] | null>(null);
  const [calc, setCalc] = useState<CalculoQuadro | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const id = 'id' in aberto ? aberto.id : null;
  useEffect(() => {
    let vivo = true;
    Promise.all([calculosApi.tipos(), id !== null ? calculosApi.ler(id) : Promise.resolve(null)])
      .then(([t, c]) => { if (vivo) { setTipos(t.tipos); setCalc(c ? c.calculo as unknown as CalculoQuadro : null); } })
      .catch((e) => { if (vivo) setErro(e instanceof ErroApi ? e.message : 'Não foi possível abrir o cálculo.'); });
    return () => { vivo = false; };
  }, [id]);
  if (erro) return <Pagina><div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div><div><Botao onClick={onFechar}>Voltar aos cálculos</Botao></div></Pagina>;
  if (!tipos || (id !== null && !calc)) return <Pagina><div className="k-vazio">Abrindo o cálculo…</div></Pagina>;
  if (calc && calc.tipo === 'atualizacao') return <BancadaAtualizacao sessao={sessao} id={calc.id} regimeInicial="civel" onFechar={onFechar} onCriado={onCriado} />;
  const tipo = tipos.find((t) => t.id === (calc ? calc.tipo : 'quadro' in aberto ? aberto.quadro : ''));
  if (!tipo) return <Pagina><div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />Tipo de cálculo desconhecido.</div><div><Botao onClick={onFechar}>Voltar aos cálculos</Botao></div></Pagina>;
  return <BancadaQuadro sessao={sessao} tipo={tipo} inicial={calc} onFechar={onFechar} onCriado={onCriado} />;
}

const brMes = (m: string | null) => (m ? `${m.slice(5, 7)}/${m.slice(0, 4)}` : '—');

function Indices({ dono, onFechar }: { dono: boolean; onFechar: () => void }) {
  const [series, setSeries] = useState<SerieIndice[] | null>(null);
  const [rodando, setRodando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function ler() {
    try { const r = await calculosApi.indices(); setSeries(r.series); setRodando(r.sincronizando); return r.sincronizando; }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível ler os índices.'); return false; }
  }
  useEffect(() => { void ler(); }, []);
  useEffect(() => {
    if (!rodando) return;
    const t = window.setInterval(() => { void ler(); }, 2500);
    return () => window.clearInterval(t);
  }, [rodando]);

  async function sincronizar() {
    setErro(null);
    try { await calculosApi.sincronizar(); setRodando(true); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível iniciar a sincronização.'); }
  }

  return (
    <Modal titulo="Índices oficiais" sub="Vêm da API pública do Banco Central (SGS). O servidor confere sozinho a cada 6 horas." onFechar={onFechar} largura={720}
      rodape={<><span className="flex-1" />{dono && <Botao icone={RefreshCw} onClick={() => void sincronizar()} disabled={rodando} className={rodando ? '[&_svg]:animate-spin' : ''}>{rodando ? 'Sincronizando…' : 'Sincronizar agora'}</Botao>}<Botao escuro onClick={onFechar}>Fechar</Botao></>}>
      <div className="p-5">
        {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
        {!series ? <div className="k-vazio">Carregando…</div> : (
          <table className="oj-calc-indices">
            <thead><tr><th>Índice</th><th>De</th><th>Até</th><th>Situação</th></tr></thead>
            <tbody>
              {series.map((s) => (
                <tr key={s.serie}>
                  <td>{s.nome}<small>{s.fonte}</small></td>
                  <td className="oj-mono">{brMes(s.primeiro)}</td>
                  <td className="oj-mono">{brMes(s.ultimo)}</td>
                  <td>{s.erro ? <Pilula tom="urgente">Falhou</Pilula> : s.meses ? <Pilula tom="ok"><CheckCircle2 className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />{s.sincronizado_em ? dataBr(s.sincronizado_em) : 'Em dia'}</Pilula> : <Pilula tom="alerta">Sem dados</Pilula>}
                    {s.erro && <small>{s.erro}</small>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="oj-ajuda">A Selic do mês em curso só entra depois de o mês fechar. Os juros da poupança são calculados da meta da Selic do dia 1º de cada mês (Lei 8.177/1991, art. 12, II).</p>
      </div>
    </Modal>
  );
}
