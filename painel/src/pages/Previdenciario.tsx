// PREVIDENCIÁRIO — análise previdenciária por cliente, com períodos tipados e editáveis (P1).
// A lista mostra as análises do escritório. Aberta, a análise tem o segurado, a linha do tempo, os períodos (cada um
// com categoria, tempo especial, deficiência, origem e justificativa), os alertas, a contagem e o quadro de regras.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, History, Info, Plus, Save, Trash2 } from 'lucide-react';
import { clientesApi, ErroApi, type Cliente, type SessaoRito } from '../lib/api';
import { previdenciarioApi, type AnalisePrevCompleta, type AnalisePrevResumo, type HistoricoPeriodoPrev, type PeriodoPrev, type TabelaQuadro } from '../lib/api-openjus';
import { hojeIso } from '../lib/format';
import type { LeituraCnis } from '../lib/cnis';
import { SeletorCliente } from '../components/SeletorCliente';
import { ImportarCnis } from './CalculoQuadro';
import { Botao, Campo, dataBr, Kpi, Migalha, Modal, Pagina, Pilula, reais, Tabela, Topo, Vazio, type Coluna } from '../ui/kit';
import { OjPrevidenciario } from '../ui/icones';

const erroMsg = (e: unknown, padrao: string) => (e instanceof ErroApi ? e.message : padrao);
type Catalogo = Awaited<ReturnType<typeof previdenciarioApi.catalogo>>;
const periodoNovo = (): PeriodoPrev => ({ inicio: '', fim: null, categoria: 'empregado', especial: 'comum', fator_personalizado: null, deficiencia: null,
  conta_carencia: true, considerar: true, origem: 'ctps', cnis_seq: null, empregador: null, cnpj: null, indicadores: [], justificativa: null });
const ehAdvogado = (s: SessaoRito) => s.usuario.papel === 'dono' || s.usuario.papel === 'advogado';

export function PaginaPrevidenciario({ sessao }: { sessao: SessaoRito }) {
  const [lista, setLista] = useState<AnalisePrevResumo[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<number | null>(null);
  const [nova, setNova] = useState(false);
  const [catalogo, setCatalogo] = useState<Catalogo | null>(null);

  const carregar = useCallback(async () => {
    try { setLista((await previdenciarioApi.listar()).analises); setErro(null); } catch (e) { setErro(erroMsg(e, 'Não foi possível carregar as análises.')); }
  }, []);
  useEffect(() => { void carregar(); previdenciarioApi.catalogo().then(setCatalogo).catch(() => null); }, [carregar]);

  if (aberta && catalogo) return <Analise id={aberta} sessao={sessao} catalogo={catalogo} onVoltar={() => { setAberta(null); void carregar(); }} onAbrir={setAberta} />;

  const colunas: Coluna<AnalisePrevResumo>[] = [
    { id: 'titulo', titulo: 'Análise', ordem: (a) => a.titulo.toLowerCase(), celula: (a) => <span className="min-w-0 block"><b className="font-medium block truncate">{a.titulo}</b><small className="k-suave block truncate">{a.cliente_nome}{a.numero_cnj ? ` · ${a.numero_cnj}` : ''}</small></span> },
    { id: 'tempo', titulo: 'Tempo de contribuição', celula: (a) => a.tempo || '—' },
    { id: 'car', titulo: 'Carência', classe: 'k-num', ordem: (a) => a.carencia_meses || 0, celula: (a) => (a.carencia_meses === null ? '—' : `${a.carencia_meses} meses`) },
    { id: 'alertas', titulo: 'Alertas', classe: 'k-num', ordem: (a) => a.alertas, celula: (a) => (a.alertas ? <Pilula tom="alerta">{a.alertas}</Pilula> : <span className="k-suave">0</span>) },
    { id: 'estado', titulo: 'Situação', ordem: (a) => a.estado, celula: (a) => (a.estado === 'conferido' ? <Pilula tom="ok">Conferida</Pilula> : <Pilula tom="suave">A conferir</Pilula>) },
    { id: 'data', titulo: 'Alterada em', classe: 'k-num', ordem: (a) => a.atualizado_em, celula: (a) => <span className="k-suave">{dataBr(a.atualizado_em)}</span> },
  ];

  return (
    <Pagina>
      <Topo linha={<Migalha para="processos" rotulo="Processos" />} titulo="Previdenciário"
        sub="Análise de tempo de contribuição por cliente: importe o CNIS, classifique cada período e veja a contagem e as regras."
        acoes={<Botao escuro icone={Plus} onClick={() => setNova(true)}>Nova análise</Botao>} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      {lista && lista.length === 0 && (
        <Vazio icone={OjPrevidenciario} titulo="Nenhuma análise ainda">
          Comece pelo extrato do CNIS do cliente. Os vínculos viram períodos com o tipo sugerido e um alerta para cada ponto que pede conferência.
        </Vazio>
      )}
      {lista && lista.length > 0 && <Tabela colunas={colunas} linhas={lista} chave={(a) => a.id} onLinha={(a) => setAberta(a.id)} rotulo="análises" />}
      {nova && <NovaAnalise onFechar={() => setNova(false)} onCriada={(id) => { setNova(false); setAberta(id); }} />}
    </Pagina>
  );
}

function NovaAnalise({ onFechar, onCriada }: { onFechar: () => void; onCriada: (id: number) => void }) {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [cliente, setCliente] = useState('');
  const [sexo, setSexo] = useState('');
  const [nasc, setNasc] = useState('');
  const [der, setDer] = useState(hojeIso());
  const [cnis, setCnis] = useState<LeituraCnis | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { clientesApi.listar().then((r) => setClientes(r.clientes)).catch(() => setClientes([])); }, []);

  async function criar() {
    if (!cliente) return setErro('Escolha o cliente.');
    if (!sexo) return setErro('Informe o sexo do segurado: as regras mudam para homem e mulher.');
    if (!nasc) return setErro('Informe a data de nascimento.');
    setSalvando(true); setErro(null);
    try { onCriada((await previdenciarioApi.criar({ cliente_id: Number(cliente), sexo, data_nascimento: nasc, der, cnis: cnis || undefined })).analise.id); }
    catch (e) { setErro(erroMsg(e, 'Não foi possível criar a análise.')); setSalvando(false); }
  }
  return (
    <Modal titulo="Nova análise previdenciária" sub="Com o CNIS, os períodos já nascem preenchidos. Sem ele, você inclui à mão." onFechar={onFechar} largura={680}
      rodape={<><button type="button" className="sl-btn-claro" onClick={onFechar}>Cancelar</button><button type="button" className="sl-btn-escuro" disabled={salvando} onClick={criar}>{salvando ? 'Criando…' : 'Criar análise'}</button></>}>
      <div className="oj-prev-form">
        <Campo rotulo="Cliente"><SeletorCliente clientes={clientes} valor={cliente} onChange={setCliente} obrigatorio largo /></Campo>
        <ImportarCnis temVinculos={false} onLido={(r) => { setCnis(r); if (r.segurado.data_nascimento && !nasc) setNasc(r.segurado.data_nascimento); }} />
        <div className="oj-prev-linha3">
          <Campo rotulo="Sexo"><select className="k-select" value={sexo} onChange={(e) => setSexo(e.target.value)}><option value="">Escolha</option><option value="F">Mulher</option><option value="M">Homem</option></select></Campo>
          <Campo rotulo="Nascimento"><input type="date" className="k-input" value={nasc} onChange={(e) => setNasc(e.target.value)} /></Campo>
          <Campo rotulo="Data de referência (DER)"><input type="date" className="k-input" value={der} onChange={(e) => setDer(e.target.value)} /></Campo>
        </div>
        {erro && <div className="k-modal-erro">{erro}</div>}
      </div>
    </Modal>
  );
}

// tons da linha do tempo: poucos, sem roxo nem degradê
const TOM: Record<string, string> = { empregado: 'a', domestico: 'a', avulso: 'a', professor: 'a', contribuinte_individual: 'b', facultativo: 'b', segurado_especial: 'c', beneficio_incapacidade: 'd', aposentadoria_invalidez: 'd', salario_maternidade: 'd' };

function Analise({ id, sessao, catalogo, onVoltar, onAbrir }: { id: number; sessao: SessaoRito; catalogo: Catalogo; onVoltar: () => void; onAbrir: (id: number) => void }) {
  const [d, setD] = useState<AnalisePrevCompleta | null>(null);
  const [periodos, setPeriodos] = useState<PeriodoPrev[]>([]);
  const [seg, setSeg] = useState({ titulo: '', sexo: 'M', data_nascimento: '', der: '', professor: false, projetar: true });
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [historico, setHistorico] = useState<HistoricoPeriodoPrev[] | null>(null);
  const [reimportar, setReimportar] = useState(false);

  const receber = useCallback((r: AnalisePrevCompleta) => {
    setD(r); setPeriodos(r.periodos.map((p) => ({ ...p })));
    setSeg({ titulo: r.analise.titulo, sexo: r.analise.sexo, data_nascimento: r.analise.data_nascimento, der: r.analise.der, professor: r.analise.premissas.professor === true, projetar: r.analise.premissas.projetar !== false });
  }, []);
  useEffect(() => { setD(null); previdenciarioApi.abrir(id).then(receber).catch((e) => setErro(erroMsg(e, 'Não foi possível abrir a análise.'))); }, [id, receber]);

  const sujo = useMemo(() => !!d && JSON.stringify(periodos) !== JSON.stringify(d.periodos), [periodos, d]);
  const segSujo = !!d && (seg.titulo !== d.analise.titulo || seg.sexo !== d.analise.sexo || seg.data_nascimento !== d.analise.data_nascimento || seg.der !== d.analise.der
    || seg.professor !== (d.analise.premissas.professor === true) || seg.projetar !== (d.analise.premissas.projetar !== false));

  async function rodar(fn: () => Promise<AnalisePrevCompleta>, ok: string) {
    setOcupado(true); setErro(null); setAviso(null);
    try { receber(await fn()); setAviso(ok); } catch (e) { setErro(erroMsg(e, 'Não foi possível salvar.')); } finally { setOcupado(false); }
  }
  const mudar = (i: number, m: Partial<PeriodoPrev>) => setPeriodos((l) => l.map((p, k) => (k === i ? { ...p, ...m } : p)));

  if (!d) return <Pagina><Topo linha={<Migalha rotulo="Previdenciário" onClick={onVoltar} />} titulo="Análise" />{erro ? <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div> : <p className="k-suave">Carregando…</p>}</Pagina>;
  const c = d.analise.resultado?.contagem;
  const regras = d.analise.resultado?.regras;
  const alertasCnis = d.analise.premissas.cnis_alertas || [];
  const situacaoDe = (i: number) => (sujo ? null : c?.periodos.find((x) => x.indice === i) || null);
  const total = c && c.linha_do_tempo.length ? { a: Date.parse(c.linha_do_tempo[0].inicio), b: Date.parse(c.der) + 86400000 } : null;

  return (
    <Pagina>
      <Topo linha={<Migalha rotulo="Previdenciário" onClick={onVoltar} />} titulo={d.analise.titulo}
        lado={d.analise.estado === 'conferido' ? <Pilula tom="ok">Conferida por {d.analise.conferido_por_nome}</Pilula> : <Pilula tom="suave">A conferir</Pilula>}
        sub={`${d.analise.cliente_nome}${d.analise.numero_cnj ? ` · ${d.analise.numero_cnj}` : ''} · data de referência ${dataBr(d.analise.der)}`}
        acoes={<>
          <Botao icone={History} onClick={() => previdenciarioApi.historico(id).then((r) => setHistorico(r.historico)).catch((e) => setErro(erroMsg(e, 'Não foi possível ler o histórico.')))}>Histórico</Botao>
          <Botao icone={Copy} disabled={ocupado} onClick={async () => { try { onAbrir((await previdenciarioApi.duplicar(id)).analise.id); } catch (e) { setErro(erroMsg(e, 'Não foi possível duplicar.')); } }}>Duplicar</Botao>
          {ehAdvogado(sessao) && <Botao escuro icone={Check} disabled={ocupado || sujo || segSujo} onClick={() => rodar(() => previdenciarioApi.conferir(id, d.analise.estado !== 'conferido'), d.analise.estado === 'conferido' ? 'Análise reaberta.' : 'Análise marcada como conferida.')}>{d.analise.estado === 'conferido' ? 'Reabrir' : 'Marcar conferida'}</Botao>}
        </>} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      {aviso && <div className="k-aviso" data-tom="ok"><Check className="w-4 h-4 mt-0.5" />{aviso}</div>}

      {c && (
        <div className="oj-prev-kpis">
          <Kpi rotulo="Tempo de contribuição" valor={String(Math.floor(c.totais.dias_convertidos / 365))} unidade="anos" nota={`${c.totais.texto.split(', ').slice(1).join(', ')} · ${c.totais.dias_convertidos} dias${c.totais.acrescimo_conversao ? `, ${c.totais.acrescimo_conversao} da conversão de tempo especial` : ''}`} />
          <Kpi rotulo="Carência" valor={String(c.totais.carencia_meses)} unidade="meses" nota={c.totais.carencia_meses >= 180 ? 'Cumpre os 180 meses' : `Faltam ${180 - c.totais.carencia_meses} para 180`} />
          <Kpi rotulo="Até a reforma (13/11/2019)" valor={String(Math.floor(c.totais.dias_ate_reforma / 365))} unidade="anos" nota={`${c.totais.dias_ate_reforma} dias, com conversão`} />
          <Kpi rotulo="Alertas para conferir" valor={String(c.alertas.filter((a) => a.nivel !== 'info').length)} tom={c.alertas.some((a) => a.nivel === 'bloqueia') ? 'urgente' : undefined} nota={`${c.lacunas.length} intervalo(s) sem contribuição`} />
        </div>
      )}

      <section className="k-cartao oj-prev-sec">
        <h2 className="oj-calc-h">Segurado e premissas</h2>
        <div className="oj-prev-seg">
          <Campo rotulo="Título" className="oj-prev-tit"><input className="k-input" value={seg.titulo} maxLength={160} onChange={(e) => setSeg({ ...seg, titulo: e.target.value })} /></Campo>
          <Campo rotulo="Sexo"><select className="k-select" value={seg.sexo} onChange={(e) => setSeg({ ...seg, sexo: e.target.value })}><option value="F">Mulher</option><option value="M">Homem</option></select></Campo>
          <Campo rotulo="Nascimento"><input type="date" className="k-input" value={seg.data_nascimento} onChange={(e) => setSeg({ ...seg, data_nascimento: e.target.value })} /></Campo>
          <Campo rotulo="Data de referência (DER)"><input type="date" className="k-input" value={seg.der} onChange={(e) => setSeg({ ...seg, der: e.target.value })} /></Campo>
        </div>
        <div className="oj-prev-marcas">
          <label><input type="checkbox" checked={seg.professor} onChange={(e) => setSeg({ ...seg, professor: e.target.checked })} /> Professor (magistério na educação infantil, no fundamental ou no médio)</label>
          <label><input type="checkbox" checked={seg.projetar} onChange={(e) => setSeg({ ...seg, projetar: e.target.checked })} /> Projetar as datas considerando que a pessoa continua contribuindo</label>
          <Botao escuro icone={Save} disabled={ocupado || !segSujo} onClick={() => rodar(() => previdenciarioApi.alterar(id, { titulo: seg.titulo, sexo: seg.sexo, data_nascimento: seg.data_nascimento, der: seg.der, premissas: { professor: seg.professor, projetar: seg.projetar } }), 'Dados salvos e contagem refeita.')}>Salvar</Botao>
        </div>
      </section>

      {c && total && !sujo && (
        <section className="k-cartao oj-prev-sec">
          <h2 className="oj-calc-h">Linha do tempo</h2>
          <div className="oj-prev-faixa" role="img" aria-label={`Linha do tempo de ${dataBr(c.linha_do_tempo[0].inicio)} a ${dataBr(c.der)}`}>
            {c.linha_do_tempo.map((t, i) => {
              const a = Date.parse(t.inicio); const b = Date.parse(t.fim) + 86400000;
              return <span key={i} data-tom={TOM[t.categoria] || 'e'} data-especial={t.especial !== 'comum' || undefined} title={`${dataBr(t.inicio)} a ${dataBr(t.fim)} · ${catalogo.categorias[t.categoria]}${t.especial !== 'comum' ? ` · ${catalogo.especiais[t.especial]}` : ''} · ${t.dias} dias`}
                style={{ left: `${((a - total.a) / (total.b - total.a)) * 100}%`, width: `${Math.max(0.15, ((b - a) / (total.b - total.a)) * 100)}%` }} />;
            })}
          </div>
          <div className="oj-prev-eixo"><span>{c.linha_do_tempo[0].inicio.slice(0, 4)}</span><span>{c.der.slice(0, 4)}</span></div>
          <div className="oj-prev-legenda">
            <span data-tom="a">Empregado, doméstico, avulso, professor</span><span data-tom="b">Contribuinte individual e facultativo</span><span data-tom="c">Rural</span><span data-tom="d">Benefício</span><span data-tom="e">Outros</span><span data-especial>Tempo especial</span>
          </div>
        </section>
      )}

      <section className="k-cartao oj-prev-sec">
        <div className="oj-prev-cab">
          <h2 className="oj-calc-h">Períodos ({periodos.length})</h2>
          <div className="flex gap-2 flex-wrap">
            <Botao onClick={() => setReimportar(true)}>Ler outro CNIS</Botao>
            <Botao icone={Plus} onClick={() => setPeriodos((l) => [...l, periodoNovo()])}>Adicionar período</Botao>
            <Botao escuro icone={Save} disabled={ocupado || !sujo} onClick={() => rodar(() => previdenciarioApi.periodos(id, periodos), 'Períodos salvos e contagem refeita.')}>Salvar períodos</Botao>
          </div>
        </div>
        {sujo && <p className="oj-ajuda !mt-0">Há alterações não salvas. A contagem e os alertas abaixo são da última versão salva.</p>}
        {periodos.length === 0 && <p className="k-suave">Nenhum período. Leia o CNIS ou adicione à mão.</p>}
        <div className="oj-prev-periodos">
          {periodos.map((p, i) => {
            const s = situacaoDe(i);
            const foraCnis = p.origem !== 'cnis' && p.origem !== 'carta';
            return (
              <div key={p.id ?? `n${i}`} className="oj-prev-periodo" data-fora={!p.considerar || s?.situacao === 'nao_contado' || undefined}>
                <div className="oj-prev-p1">
                  <b>{i + 1}</b>
                  <Campo rotulo="Início"><input type="date" className="k-input" value={p.inicio} onChange={(e) => mudar(i, { inicio: e.target.value })} /></Campo>
                  <Campo rotulo="Fim"><input type="date" className="k-input" value={p.fim || ''} onChange={(e) => mudar(i, { fim: e.target.value || null })} /></Campo>
                  <Campo rotulo="Categoria"><select className="k-select" value={p.categoria} onChange={(e) => mudar(i, { categoria: e.target.value })}>{Object.entries(catalogo.categorias).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Campo>
                  <Campo rotulo="Tempo especial"><select className="k-select" value={p.especial} onChange={(e) => mudar(i, { especial: e.target.value, fator_personalizado: e.target.value === 'personalizado' ? p.fator_personalizado : null })}>{Object.entries(catalogo.especiais).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Campo>
                  {p.especial === 'personalizado' && <Campo rotulo="Fator"><input className="k-input" inputMode="decimal" placeholder="1,67" value={p.fator_personalizado || ''} onChange={(e) => mudar(i, { fator_personalizado: e.target.value.replace(',', '.') || null })} /></Campo>}
                  <button type="button" className="sl-icone-btn k-icone-borda" title="Remover período" aria-label={`Remover o período ${i + 1}`} onClick={() => setPeriodos((l) => l.filter((_, k) => k !== i))}><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
                <div className="oj-prev-p2">
                  <Campo rotulo="Empregador ou descrição"><input className="k-input" value={p.empregador || ''} maxLength={120} onChange={(e) => mudar(i, { empregador: e.target.value || null })} /></Campo>
                  <Campo rotulo="Origem"><select className="k-select" value={p.origem} onChange={(e) => mudar(i, { origem: e.target.value })}>{Object.entries(catalogo.origens).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Campo>
                  <Campo rotulo="Deficiência"><select className="k-select" value={p.deficiencia || ''} onChange={(e) => mudar(i, { deficiencia: e.target.value || null })}><option value="">Sem deficiência</option>{Object.entries(catalogo.deficiencias).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Campo>
                  <Campo rotulo={foraCnis || p.especial === 'personalizado' ? 'Justificativa (obrigatória)' : 'Justificativa'}><input className="k-input" value={p.justificativa || ''} maxLength={500} placeholder={foraCnis ? 'Documento que comprova: CTPS, CTC, sentença…' : ''} onChange={(e) => mudar(i, { justificativa: e.target.value || null })} /></Campo>
                </div>
                <div className="oj-prev-p3">
                  <label><input type="checkbox" checked={p.considerar} onChange={(e) => mudar(i, { considerar: e.target.checked })} /> Considerar na contagem</label>
                  <label><input type="checkbox" checked={p.conta_carencia} onChange={(e) => mudar(i, { conta_carencia: e.target.checked })} /> Conta para carência</label>
                  {p.cnis_seq !== null && <span className="k-suave">CNIS, seq. {p.cnis_seq}</span>}
                  {p.indicadores.map((x) => <Pilula key={x} tom="alerta" semPonto>{x}</Pilula>)}
                  {s && <span className="oj-prev-sit">{s.situacao === 'nao_contado' ? `Não contado: ${s.motivo}` : s.situacao === 'parcial' ? `${s.dias_contados} de ${s.dias_brutos} dias contados` : `${s.dias_contados} dias`}</span>}
                  {p.atualizado_por_nome && <span className="k-suave">Alterado por {p.atualizado_por_nome} em {dataBr(p.atualizado_em)}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {c && (c.alertas.length > 0 || alertasCnis.length > 0) && (
        <section className="k-cartao oj-prev-sec">
          <h2 className="oj-calc-h">Alertas</h2>
          <div className="oj-calc-cnis"><ul>
            {c.alertas.map((a, i) => <li key={`a${i}`} data-nivel={a.nivel}>{a.nivel === 'info' ? <Info className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}<span>{a.texto}</span></li>)}
            {alertasCnis.map((a, i) => <li key={`c${i}`} data-nivel={a.nivel}><Info className="w-4 h-4" /><span><b>Leitura do CNIS.</b> {a.texto}</span></li>)}
          </ul></div>
        </section>
      )}

      {c && (
        <section className="k-cartao oj-prev-sec">
          <h2 className="oj-calc-h">Contagem</h2>
          <QuadroSimples t={{ titulo: '', colunas: ['Categoria', 'Dias', 'Com conversão', 'Tempo'], linhas: [
            ...c.por_categoria.map((x) => [x.rotulo, String(x.dias), String(x.dias_convertidos), x.texto]),
            ['Total', String(c.totais.dias_simples), String(c.totais.dias_convertidos), c.totais.texto],
          ] }} />
          {(c.por_especial.length > 0 || c.por_deficiencia.length > 0) && <QuadroSimples t={{ titulo: '', colunas: ['Tempo qualificado (sem conversão)', 'Dias', 'Tempo'], linhas: [
            ...c.por_especial.map((x) => [x.rotulo, String(x.dias), x.texto]), ...c.por_deficiencia.map((x) => [`Deficiência ${x.rotulo.toLowerCase()}`, String(x.dias), x.texto]),
          ] }} />}
          {c.lacunas.length > 0 && <QuadroSimples t={{ titulo: '', colunas: ['Intervalos sem contribuição', 'Dias'], linhas: c.lacunas.map((l) => [`${dataBr(l.inicio)} a ${dataBr(l.fim)}`, String(l.dias)]) }} />}
          <p className="oj-ajuda">Salários de contribuição guardados: {d.salarios.quantidade ? `${d.salarios.quantidade} competências, de ${d.salarios.de?.split('-').reverse().join('/')} a ${d.salarios.ate?.split('-').reverse().join('/')}` : 'nenhum (a renda não é estimada)'}. Cada dia conta uma vez só; ano de 365 dias e mês de 30. Motor de períodos {c.versao_motor}.</p>
        </section>
      )}

      {regras && (
        <section className="k-cartao oj-prev-sec">
          <h2 className="oj-calc-h">Regras de aposentadoria</h2>
          {regras.tabelas.filter((t) => t.titulo !== 'Vínculos considerados' && t.titulo !== 'Contagem').map((t) => <div key={t.titulo}><h3 className="oj-prev-h3">{t.titulo}</h3><QuadroSimples t={t} /></div>)}
          {regras.avisos.length > 0 && <ul className="oj-prev-obs">{regras.avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
        </section>
      )}
      {d.analise.resultado?.regras_erro && <div className="k-aviso"><Info className="w-4 h-4 mt-0.5" />Regras não calculadas: {d.analise.resultado.regras_erro}</div>}
      <p className="k-suave oj-prev-rodape">Conferência obrigatória: a contagem depende da classificação de cada período e ainda não foi validada contra cartas de concessão reais.</p>

      {historico && (
        <Modal titulo="Histórico dos períodos" sub="Quem alterou, quando, e o que mudou." onFechar={() => setHistorico(null)} largura={680}>
          <div className="k-lista">
            {historico.length === 0 && <div className="k-vazio">Nenhuma alteração registrada.</div>}
            {historico.map((h) => {
              const ref = h.depois || h.antes || {};
              const mudou = h.acao === 'alterar' && h.antes && h.depois ? Object.keys(h.depois).filter((k) => JSON.stringify((h.antes as Record<string, unknown>)[k]) !== JSON.stringify((h.depois as Record<string, unknown>)[k])) : [];
              return (
                <div key={h.id} className="k-linha"><span className="k-linha-corpo">
                  <b>{h.acao === 'criar' ? 'Incluído' : h.acao === 'remover' ? 'Removido' : 'Alterado'}: {ref.empregador || catalogo.categorias[ref.categoria || ''] || 'período'} ({dataBr(ref.inicio)} a {ref.fim ? dataBr(ref.fim) : 'sem fim'})</b>
                  <small>{h.usuario_nome || 'Sistema'} · {new Date(h.criado_em).toLocaleString('pt-BR')}{mudou.length ? ` · ${mudou.map((k) => `${k}: ${String((h.antes as Record<string, unknown>)[k] ?? 'vazio')} → ${String((h.depois as Record<string, unknown>)[k] ?? 'vazio')}`).join('; ')}` : ''}</small>
                </span></div>
              );
            })}
          </div>
        </Modal>
      )}
      {reimportar && (
        <Modal titulo="Ler outro CNIS" sub="Os períodos que vieram do CNIS são trocados pelos da nova leitura. Os que você incluiu de outra origem ficam." onFechar={() => setReimportar(false)} largura={640}>
          <ImportarCnis temVinculos={periodos.some((p) => p.origem === 'cnis')} onLido={(r) => { setReimportar(false); void rodar(() => previdenciarioApi.cnis(id, r), 'CNIS lido. Confira os períodos.'); }} />
        </Modal>
      )}
    </Pagina>
  );
}

function QuadroSimples({ t }: { t: TabelaQuadro }) {
  return (
    <div className="oj-prev-rolar"><table className="oj-calc-quadro">
      <thead><tr>{t.colunas.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
      <tbody>{t.linhas.map((l, i) => <tr key={i}>{l.map((x, j) => <td key={j} className={typeof x === 'string' ? '' : 'oj-mono oj-calc-num'}>{typeof x === 'string' ? x : reais(x.c)}</td>)}</tr>)}</tbody>
    </table></div>
  );
}
