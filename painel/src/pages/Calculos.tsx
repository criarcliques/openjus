// CÁLCULOS — central dos cálculos do escritório. Daqui a pessoa abre a bancada (tela cheia) de um cálculo novo ou
// guardado. Cada cálculo tem endereço próprio (?calculo=12), para abrir em outra aba ou mandar o link.
import { useEffect, useState } from 'react';
import { AlertTriangle, Building2, CheckCircle2, Database, Landmark, RefreshCw, Scale, Briefcase } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { calculosApi, NOME_REGIME, type CalculoResumo, type Regime, type SerieIndice } from '../lib/api-calculos';
import { Botao, dataBr, Grupo, Modal, Pagina, Pilula, reais, Tabela, Topo, type Coluna } from '../ui/kit';
import { BancadaAtualizacao } from './CalculoAtualizacao';

type Aberto = { id: number } | { novo: Regime } | null;
const REGIMES: Regime[] = ['civel', 'fazenda', 'trabalhista', 'tributario'];

function abertoDoEndereco(): Aberto {
  const v = new URL(window.location.href).searchParams.get('calculo');
  if (!v) return null;
  if (/^\d+$/.test(v)) return { id: Number(v) };
  const r = v.replace(/^novo-/, '') as Regime;
  return REGIMES.includes(r) ? { novo: r } : null;
}
function gravarEndereco(a: Aberto, substituir = false) {
  const url = new URL(window.location.href);
  if (!a) url.searchParams.delete('calculo');
  else url.searchParams.set('calculo', 'id' in a ? String(a.id) : `novo-${a.novo}`);
  if (substituir) window.history.replaceState(null, '', url); else window.history.pushState(null, '', url);
}

const CARTOES: Array<{ regime: Regime; icone: typeof Scale; titulo: string; texto: string }> = [
  { regime: 'civel', icone: Scale, titulo: 'Cível', texto: 'Dívidas entre particulares, indenizações e cumprimento de sentença. IPCA e taxa legal depois de 30/08/2024.' },
  { regime: 'fazenda', icone: Landmark, titulo: 'Fazenda Pública', texto: 'Condenações contra União, INSS, estados e municípios. Poupança, Selic da EC 113 e o critério depois da EC 136.' },
  { regime: 'trabalhista', icone: Briefcase, titulo: 'Trabalhista', texto: 'ADC 58: IPCA-E e TR antes do ajuizamento, Selic depois, IPCA e taxa legal a partir de 30/08/2024.' },
  { regime: 'tributario', icone: Building2, titulo: 'Indébito tributário', texto: 'Restituição de tributo federal pago a maior: Selic simples da Lei 9.250/1995.' },
];

export function PaginaCalculos({ sessao, onBancada }: { sessao: SessaoRito; onBancada: (aberta: boolean) => void }) {
  const [aberto, setAberto] = useState<Aberto>(abertoDoEndereco);
  const [lista, setLista] = useState<CalculoResumo[] | null>(null);
  const [series, setSeries] = useState<SerieIndice[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [verIndices, setVerIndices] = useState(false);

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
    return (
      <BancadaAtualizacao
        key={'id' in aberto ? `c${aberto.id}` : `n${aberto.novo}`}
        sessao={sessao}
        id={'id' in aberto ? aberto.id : null}
        regimeInicial={'novo' in aberto ? aberto.novo : 'civel'}
        onFechar={() => abrir(null)}
        onCriado={(id) => { gravarEndereco({ id }, true); setAberto({ id }); }}
      />
    );
  }

  const semIndices = !!series && series.every((s) => s.meses === 0);
  const comErro = series?.filter((s) => s.erro) || [];
  const colunas: Coluna<CalculoResumo>[] = [
    { id: 'titulo', titulo: 'Cálculo', ordem: (c) => c.titulo.toLowerCase(), celula: (c) => <div className="font-medium">{c.titulo}<small className="block text-[12.5px] font-normal opacity-70">{NOME_REGIME[c.regime]}{c.cliente_nome ? ` · ${c.cliente_nome}` : ''}{c.numero_cnj ? ` · ${c.numero_cnj}` : ''}</small></div> },
    { id: 'ate', titulo: 'Atualizado até', ordem: (c) => c.data_final, celula: (c) => <span className="oj-mono">{dataBr(c.data_final)}</span> },
    { id: 'total', titulo: 'Total', classe: 'text-right', ordem: (c) => c.total_centavos, celula: (c) => <span className="oj-mono">{reais(c.total_centavos)}</span> },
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
        <p className="oj-ajuda">Em todos: várias parcelas, pagamentos parciais com imputação (juros primeiro), multa e honorários do art. 523 do CPC. Próximas etapas: aposentadorias a partir do CNIS, atrasados previdenciários e rescisão trabalhista.</p>
      </section>

      <Grupo pasta titulo="Cálculos guardados">
        {!lista ? <div className="k-vazio">Carregando…</div> : (
          <Tabela colunas={colunas} linhas={lista} chave={(c) => c.id} rotulo="cálculos" onLinha={(c) => abrir({ id: c.id })}
            vazio={<div className="k-vazio"><b>Nenhum cálculo guardado</b>Escolha um regime acima, preencha o valor e as datas e salve para voltar depois.</div>} />
        )}
      </Grupo>

      {verIndices && <Indices dono={sessao.usuario.papel === 'dono'} onFechar={() => { setVerIndices(false); void carregar(); }} />}
    </Pagina>
  );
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
