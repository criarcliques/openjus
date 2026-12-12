// BANCADA DE ATUALIZAÇÃO — o cálculo em tela cheia: dados à esquerda, resultado e memória à direita. O resultado
// recalcula sozinho enquanto a pessoa preenche (a conta é do servidor: api/src/calculo). Salvar guarda a entrada e a
// memória; um(a) advogado(a) marca "Conferi".
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Download, Loader2, Plus, Printer, Save, Trash2, X } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import {
  calculosApi, NOME_REGIME, type Calculo, type EntradaAtualizacao, type IndiceCorrecao, type LinhaMemoria, type Regime, type ResultadoAtualizacao,
} from '../lib/api-calculos';
import { formatarCentavosInput, hojeIso, parseReaisParaCentavos } from '../lib/format';
import { baixarCsv, Botao, Campo, Chips, dataBr, Migalha, Pilula, reais } from '../ui/kit';
import { useVinculos, Vinculos } from './CalculoQuadro';

interface LinhaValor { data: string; valor: string; descricao: string }
interface LinhaPag { data: string; valor: string }
interface Form {
  titulo: string; clienteId: string; processoId: string; regime: Regime;
  parcelas: LinhaValor[]; dataFinal: string; dataJuros: string; pagamentos: LinhaPag[];
  multa523: boolean; hon523: boolean; honPct: string;
  criterio: 'selic' | 'indice_juros' | 'convencionado'; indice: IndiceCorrecao; jurosAm: string;
  natureza: 'previdenciaria' | 'servidor'; selicBase: 'principal' | 'consolidado'; posEc136: 'selic' | 'ipca_2';
  dataAjuizamento: string; selicConvencao: 'pro_rata' | 'receita';
}

const formNovo = (regime: Regime): Form => ({
  titulo: '', clienteId: '', processoId: '', regime, parcelas: [{ data: '', valor: '', descricao: '' }], dataFinal: hojeIso(), dataJuros: '', pagamentos: [],
  multa523: false, hon523: false, honPct: '', criterio: 'selic', indice: 'ipca', jurosAm: '1',
  natureza: 'previdenciaria', selicBase: 'principal', posEc136: 'selic', dataAjuizamento: '', selicConvencao: 'pro_rata',
});

function formDoCalculo(c: Calculo): Form {
  const e = c.entrada;
  return {
    ...formNovo(e.regime), titulo: c.titulo, clienteId: c.cliente_id ? String(c.cliente_id) : '', processoId: c.processo_id ? String(c.processo_id) : '',
    parcelas: e.parcelas.map((p) => ({ data: p.data, valor: formatarCentavosInput(p.valor_centavos), descricao: p.descricao || '' })),
    dataFinal: e.data_final, dataJuros: e.data_juros || '',
    pagamentos: (e.pagamentos || []).map((p) => ({ data: p.data, valor: formatarCentavosInput(p.valor_centavos) })),
    multa523: !!e.multa_523, hon523: !!e.honorarios_523, honPct: e.honorarios_pct ? String(e.honorarios_pct).replace('.', ',') : '',
    criterio: e.criterio || 'selic', indice: e.indice || 'ipca', jurosAm: (e.juros_am || '1').replace('.', ','),
    natureza: e.natureza || 'previdenciaria', selicBase: e.selic_base || 'principal', posEc136: e.pos_ec136 || 'selic',
    dataAjuizamento: e.data_ajuizamento || '', selicConvencao: e.selic_convencao || 'pro_rata',
  };
}

/** Monta a entrada do motor. Enquanto faltar algo essencial, devolve o que falta (em palavras) em vez da entrada. */
function entradaDoForm(f: Form): { entrada?: EntradaAtualizacao; falta?: string } {
  const parcelas = [];
  for (const [i, p] of f.parcelas.entries()) {
    const rot = f.parcelas.length > 1 ? `da parcela ${i + 1}` : '';
    if (!p.valor.trim() && !p.data && f.parcelas.length > 1) continue; // linha em branco
    const centavos = parseReaisParaCentavos(p.valor);
    if (!centavos) return { falta: `Informe o valor ${rot}`.trim() };
    if (!p.data) return { falta: `Informe a data ${rot}`.trim() };
    parcelas.push({ data: p.data, valor_centavos: centavos, descricao: p.descricao.trim() || null });
  }
  if (!parcelas.length) return { falta: 'Informe o valor e a data' };
  if (!f.dataFinal) return { falta: 'Informe até quando atualizar' };
  if (f.regime === 'trabalhista' && !f.dataAjuizamento) return { falta: 'Informe a data do ajuizamento' };
  const pagamentos = [];
  for (const [i, p] of f.pagamentos.entries()) {
    if (!p.valor.trim() && !p.data) continue;
    const centavos = parseReaisParaCentavos(p.valor);
    if (!centavos || !p.data) return { falta: `Complete o pagamento ${i + 1} (data e valor)` };
    pagamentos.push({ data: p.data, valor_centavos: centavos });
  }
  const e: EntradaAtualizacao = {
    regime: f.regime, data_final: f.dataFinal, parcelas, pagamentos,
    multa_523: f.multa523, honorarios_523: f.hon523, honorarios_pct: f.honPct.trim() ? f.honPct.trim().replace(',', '.') : null,
  };
  if (f.regime === 'civel' || f.regime === 'fazenda') e.data_juros = f.dataJuros || null;
  if (f.regime === 'civel') Object.assign(e, { criterio: f.criterio, indice: f.indice, juros_am: f.jurosAm.trim().replace(',', '.') || '1' });
  if (f.regime === 'fazenda') Object.assign(e, { natureza: f.natureza, selic_base: f.selicBase, pos_ec136: f.posEc136 });
  if (f.regime === 'trabalhista') e.data_ajuizamento = f.dataAjuizamento;
  if (f.regime !== 'tributario') e.selic_convencao = f.selicConvencao;
  return { entrada: e };
}

const INDICES: Array<{ id: IndiceCorrecao; nome: string }> = [
  { id: 'ipca', nome: 'IPCA' }, { id: 'inpc', nome: 'INPC (tabela do TJSP)' }, { id: 'ipca_e', nome: 'IPCA-E' }, { id: 'igpm', nome: 'IGP-M' }, { id: 'nenhum', nome: 'Sem correção' },
];
const SOBRE_REGIME: Record<Regime, string> = {
  civel: 'Dívida entre particulares, indenização, contrato, condomínio, cumprimento de sentença cível.',
  fazenda: 'Condenação contra União, INSS, autarquias, estados e municípios, até a expedição do precatório ou da RPV.',
  trabalhista: 'Verbas trabalhistas pela ADC 58 do STF. Para petição e conferência: não gera o arquivo do PJe-Calc.',
  tributario: 'Tributo federal pago a maior ou indevidamente: Selic simples da Lei 9.250/1995, sem outra correção.',
};
const pct = (t: string) => `${Number(t).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 6 })}%`;
const fator = (t: string) => Number(t).toLocaleString('pt-BR', { minimumFractionDigits: 6, maximumFractionDigits: 8 });
const ultimoDia = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

export function BancadaAtualizacao({ sessao, id, regimeInicial, onFechar, onCriado }: {
  sessao: SessaoRito; id: number | null; regimeInicial: Regime; onFechar: () => void; onCriado: (id: number) => void;
}) {
  const [f, setF] = useState<Form>(() => formNovo(regimeInicial));
  const [salvo, setSalvo] = useState<Calculo | null>(null);
  const [carregando, setCarregando] = useState(id !== null);
  const [res, setRes] = useState<ResultadoAtualizacao | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [erroCalc, setErroCalc] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const { clientes, processos } = useVinculos();
  const mudar = (m: Partial<Form>) => setF((a) => ({ ...a, ...m }));
  useEffect(() => {
    if (id === null) return;
    let vivo = true;
    calculosApi.ler(id).then((r) => { if (!vivo) return; setSalvo(r.calculo); setF(formDoCalculo(r.calculo)); setRes(r.calculo.resultado); })
      .catch((e) => { if (vivo) setErro(e instanceof ErroApi ? e.message : 'Não foi possível abrir o cálculo.'); })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [id]);

  const montada = useMemo(() => entradaDoForm(f), [f]);
  const chave = montada.entrada ? JSON.stringify(montada.entrada) : '';
  const chaveSalva = useMemo(() => (salvo ? JSON.stringify(entradaDoForm(formDoCalculo(salvo)).entrada) : ''), [salvo]);
  const mudouConta = !!salvo && chave !== chaveSalva;
  const mudou = !salvo || mudouConta || f.titulo.trim() !== salvo.titulo || (f.clienteId || '') !== (salvo.cliente_id ? String(salvo.cliente_id) : '') || (f.processoId || '') !== (salvo.processo_id ? String(salvo.processo_id) : '');

  // recalcula sozinho, com um respiro para não chamar a API a cada tecla
  const pedido = useRef(0);
  useEffect(() => {
    if (carregando) return;
    if (!montada.entrada) { setRes(null); setErroCalc(null); setCalculando(false); return; }
    if (salvo && !mudouConta) { setRes(salvo.resultado); setErroCalc(null); setCalculando(false); return; }
    const n = ++pedido.current;
    const ctrl = new AbortController();
    setCalculando(true);
    const t = window.setTimeout(() => {
      calculosApi.simular(montada.entrada as EntradaAtualizacao, ctrl.signal)
        .then((r) => { if (n === pedido.current) { setRes(r.resultado); setErroCalc(null); } })
        .catch((e) => { if (n === pedido.current && !ctrl.signal.aborted) { setRes(null); setErroCalc(e instanceof ErroApi ? e.message : 'Não foi possível calcular.'); } })
        .finally(() => { if (n === pedido.current) setCalculando(false); });
    }, 450);
    return () => { window.clearTimeout(t); ctrl.abort(); };
  }, [chave, carregando, salvo, mudouConta]);

  const tituloSugerido = `Atualização ${NOME_REGIME[f.regime].toLowerCase()}${clientes.find((c) => String(c.id) === f.clienteId) ? `: ${clientes.find((c) => String(c.id) === f.clienteId)?.nome}` : ''}`;

  async function salvar() {
    if (!montada.entrada) return;
    setOcupado(true); setErro(null);
    try {
      const dados = { titulo: f.titulo.trim() || tituloSugerido, cliente_id: f.clienteId ? Number(f.clienteId) : null, processo_id: f.processoId ? Number(f.processoId) : null, entrada: montada.entrada };
      const r = salvo ? await calculosApi.salvar(salvo.id, dados) : await calculosApi.criar(dados);
      setSalvo(r.calculo); setF(formDoCalculo(r.calculo)); setRes(r.calculo.resultado);
      if (!salvo) onCriado(r.calculo.id);
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível salvar.'); }
    finally { setOcupado(false); }
  }
  async function conferir(sim: boolean) {
    if (!salvo) return;
    setOcupado(true); setErro(null);
    try { const r = await calculosApi.conferir(salvo.id, sim); setSalvo(r.calculo); }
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
    const linhas: Array<Array<string | number>> = [];
    res.parcelas.forEach((p, i) => p.linhas.forEach((l) => linhas.push([
      i + 1, p.descricao || '', dataBr(p.data), reais(p.valor_centavos), dataBr(l.de), dataBr(ultimoDia(l.ate)), l.rotulo,
      l.correcao ? l.correcao.nome : '', l.correcao ? l.correcao.fator.replace('.', ',') : '', l.juros ? l.juros.nome : '', l.juros ? l.juros.taxa_pct.replace('.', ',') : '',
      reais(l.principal_centavos), reais(l.juros_trecho_centavos), reais(l.juros_acumulado_centavos),
    ])));
    baixarCsv(`calculo-${(f.titulo || tituloSugerido).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50)}.csv`,
      ['Parcela', 'Descrição', 'Data', 'Valor original', 'De', 'Até', 'Critério', 'Índice', 'Fator de correção', 'Juros', 'Taxa de juros (%)', 'Principal corrigido', 'Juros do período', 'Juros acumulados'], linhas);
  }

  const podeConferir = sessao.permissoes.advogado;
  const umaParcela = f.parcelas.length === 1;
  const rotData = f.regime === 'tributario' ? 'Data do pagamento indevido' : f.regime === 'trabalhista' ? 'Vencimento da verba' : 'Corrigir desde';

  if (carregando) return <div className="sl-palco k-pagina"><div className="k-vazio">Abrindo o cálculo…</div></div>;

  return (
    <div className="sl-palco k-pagina oj-calc-bancada">
      <header className="k-topo">
        <div className="min-w-0 flex-1">
          <div className="k-topo-linha"><Migalha rotulo="Cálculos" onClick={onFechar} />
            {salvo && (salvo.estado === 'conferido' && !mudouConta ? <Pilula tom="ok">Conferido{salvo.conferido_por_nome ? ` por ${salvo.conferido_por_nome}` : ''}</Pilula> : <Pilula tom="alerta">A conferir</Pilula>)}
            {salvo && mudou && <Pilula tom="suave">Alterações não salvas</Pilula>}
          </div>
          <input className="oj-calc-titulo" value={f.titulo} onChange={(e) => mudar({ titulo: e.target.value })} placeholder={tituloSugerido} maxLength={160} aria-label="Título do cálculo" />
        </div>
        <div className="k-acoes">
          {salvo && <Botao icone={Trash2} onClick={() => void apagar()} disabled={ocupado} aria-label="Apagar cálculo" title="Apagar" />}
          <Botao icone={Download} onClick={csv} disabled={!res}>Planilha</Botao>
          <Botao icone={Printer} onClick={() => window.print()} disabled={!res}>Imprimir</Botao>
          {salvo && !mudou && podeConferir && (salvo.estado === 'conferido'
            ? <Botao onClick={() => void conferir(false)} disabled={ocupado}>Desfazer conferência</Botao>
            : <Botao icone={Check} onClick={() => void conferir(true)} disabled={ocupado}>Conferi</Botao>)}
          <Botao escuro icone={Save} onClick={() => void salvar()} disabled={ocupado || !montada.entrada || !!erroCalc || (!!salvo && !mudou)}>{salvo ? 'Salvar alterações' : 'Salvar'}</Botao>
        </div>
      </header>
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}

      <div className="oj-calc-grade">
        <div className="oj-calc-form">
          <section className="k-cartao">
            <h2 className="oj-calc-h">Regime</h2>
            <Chips<Regime> opcoes={(Object.keys(NOME_REGIME) as Regime[]).map((r) => ({ id: r, rotulo: NOME_REGIME[r] }))} valor={f.regime} onChange={(regime) => mudar({ regime })} />
            <p className="oj-ajuda">{SOBRE_REGIME[f.regime]}</p>

            {f.regime === 'civel' && (
              <div className="oj-calc-opcoes">
                <Escolha titulo="Critério até 29/08/2024" valor={f.criterio} onChange={(criterio) => mudar({ criterio })} opcoes={[
                  { id: 'selic', nome: 'Selic a partir da mora', nota: 'STJ, Tema 1.368: sem critério no título, a Selic faz as vezes de correção e juros.' },
                  { id: 'indice_juros', nome: 'Índice + juros do título', nota: 'A sentença fixou correção e juros (por exemplo, INPC + 1% ao mês).' },
                  { id: 'convencionado', nome: 'Convencionado, todo o período', nota: 'Contrato com índice e juros próprios, também depois de 30/08/2024.' },
                ]} />
                <div className="k-form k-form-2">
                  <Campo rotulo={f.criterio === 'selic' ? 'Correção antes da mora' : 'Índice de correção'}>
                    <select className="k-select" value={f.indice} onChange={(e) => mudar({ indice: e.target.value as IndiceCorrecao })}>{INDICES.map((i) => <option key={i.id} value={i.id}>{i.nome}</option>)}</select>
                  </Campo>
                  {f.criterio !== 'selic' && <Campo rotulo="Juros de mora (% ao mês)"><input className="k-input" inputMode="decimal" value={f.jurosAm} onChange={(e) => mudar({ jurosAm: e.target.value })} /></Campo>}
                </div>
                {f.criterio !== 'convencionado' && <p className="oj-ajuda">De 30/08/2024 em diante vale a Lei 14.905/2024: IPCA e taxa legal.</p>}
              </div>
            )}
            {f.regime === 'fazenda' && (
              <div className="oj-calc-opcoes">
                <Escolha titulo="Natureza do débito" valor={f.natureza} onChange={(natureza) => mudar({ natureza })} opcoes={[
                  { id: 'previdenciaria', nome: 'Previdenciária (INSS)', nota: 'INPC e juros da poupança até 11/2021. A partir de 09/2006.' },
                  { id: 'servidor', nome: 'Servidores e empregados públicos', nota: 'IPCA-E e juros da poupança até 11/2021. A partir de 09/2001.' },
                ]} />
                <Escolha titulo="Depois de 10/09/2025 (EC 136/2025)" valor={f.posEc136} onChange={(posEc136) => mudar({ posEc136 })} opcoes={[
                  { id: 'selic', nome: 'Manter a Selic', nota: 'Critério que vinha sendo aplicado à fase anterior ao requisitório.' },
                  { id: 'ipca_2', nome: 'IPCA + 2% ao ano, com teto na Selic', nota: 'Tese em discussão no STF (Tema 1.484): estender à fase anterior a regra do requisitório.' },
                ]} />
                <Escolha titulo="Selic da EC 113/2021 incide sobre" valor={f.selicBase} onChange={(selicBase) => mudar({ selicBase })} opcoes={[
                  { id: 'principal', nome: 'Principal corrigido', nota: 'Os juros até 11/2021 ficam congelados e são somados.' },
                  { id: 'consolidado', nome: 'Valor consolidado', nota: 'Principal corrigido mais os juros até 11/2021.' },
                ]} />
              </div>
            )}
            {f.regime === 'trabalhista' && (
              <div className="oj-calc-opcoes k-form k-form-2">
                <Campo rotulo="Ajuizamento da reclamação"><input className="k-input" type="date" value={f.dataAjuizamento} onChange={(e) => mudar({ dataAjuizamento: e.target.value })} /></Campo>
              </div>
            )}
            {f.regime !== 'tributario' && (
              <details className="oj-calc-avancado">
                <summary>Opções avançadas</summary>
                <Escolha titulo="Como acumular a Selic" valor={f.selicConvencao} onChange={(selicConvencao) => mudar({ selicConvencao })} opcoes={[
                  { id: 'pro_rata', nome: 'Pro rata por dias corridos', nota: 'A taxa de cada mês na proporção dos dias. É o padrão do OpenJus.' },
                  { id: 'receita', nome: 'Convenção da Receita Federal', nota: 'Meses cheios a partir do mês seguinte e 1% no mês final.' },
                ]} />
              </details>
            )}
          </section>

          <section className="k-cartao">
            <h2 className="oj-calc-h">{umaParcela ? 'Valor' : 'Valores'}</h2>
            <div className="oj-calc-linhas">
              {f.parcelas.map((p, i) => (
                <div key={i} className="oj-calc-linha" data-desc="true">
                  <Campo rotulo={i === 0 ? rotData : <span className="sr-only">{rotData}</span>}><input className="k-input" type="date" value={p.data} max={f.dataFinal || undefined} onChange={(e) => mudar({ parcelas: f.parcelas.map((x, j) => (j === i ? { ...x, data: e.target.value } : x)) })} /></Campo>
                  <Campo rotulo={i === 0 ? 'Valor (R$)' : <span className="sr-only">Valor</span>}><input className="k-input oj-mono" inputMode="decimal" placeholder="0,00" value={p.valor} onChange={(e) => mudar({ parcelas: f.parcelas.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)) })} /></Campo>
                  <Campo rotulo={i === 0 ? 'Descrição (opcional)' : <span className="sr-only">Descrição</span>}><input className="k-input" maxLength={120} placeholder={umaParcela ? 'Ex.: danos morais' : `Parcela ${i + 1}`} value={p.descricao} onChange={(e) => mudar({ parcelas: f.parcelas.map((x, j) => (j === i ? { ...x, descricao: e.target.value } : x)) })} /></Campo>
                  {!umaParcela && <button type="button" className="oj-calc-tirar" aria-label={`Remover parcela ${i + 1}`} onClick={() => mudar({ parcelas: f.parcelas.filter((_, j) => j !== i) })}><X className="w-4 h-4" /></button>}
                </div>
              ))}
            </div>
            <div><Botao icone={Plus} onClick={() => mudar({ parcelas: [...f.parcelas, { data: '', valor: '', descricao: '' }] })}>Adicionar parcela</Botao></div>
            <div className="k-form k-form-2 oj-calc-datas">
              <Campo rotulo="Atualizar até"><input className="k-input" type="date" value={f.dataFinal} onChange={(e) => mudar({ dataFinal: e.target.value })} /></Campo>
              {(f.regime === 'civel' || f.regime === 'fazenda') && (
                <Campo rotulo="Juros de mora desde (citação ou evento)"><input className="k-input" type="date" value={f.dataJuros} max={f.dataFinal || undefined} onChange={(e) => mudar({ dataJuros: e.target.value })} /></Campo>
              )}
            </div>
            {(f.regime === 'civel' || f.regime === 'fazenda') && <p className="oj-ajuda">Sem data de juros, eles correm desde a data de cada valor.{f.regime === 'fazenda' ? ' A Selic da EC 113/2021 incide a partir de 12/2021 mesmo antes da citação.' : ''}</p>}
          </section>

          {f.regime !== 'tributario' && (
            <section className="k-cartao">
              <h2 className="oj-calc-h">Pagamentos parciais</h2>
              {f.pagamentos.length === 0 ? <p className="oj-ajuda">Depósitos, penhoras e pagamentos já feitos. Cada um quita primeiro os juros e depois o principal (Código Civil, art. 354).</p> : (
                <div className="oj-calc-linhas">
                  {f.pagamentos.map((p, i) => (
                    <div key={i} className="oj-calc-linha">
                      <Campo rotulo={i === 0 ? 'Data' : <span className="sr-only">Data</span>}><input className="k-input" type="date" value={p.data} max={f.dataFinal || undefined} onChange={(e) => mudar({ pagamentos: f.pagamentos.map((x, j) => (j === i ? { ...x, data: e.target.value } : x)) })} /></Campo>
                      <Campo rotulo={i === 0 ? 'Valor pago (R$)' : <span className="sr-only">Valor pago</span>}><input className="k-input oj-mono" inputMode="decimal" placeholder="0,00" value={p.valor} onChange={(e) => mudar({ pagamentos: f.pagamentos.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)) })} /></Campo>
                      <button type="button" className="oj-calc-tirar" aria-label={`Remover pagamento ${i + 1}`} onClick={() => mudar({ pagamentos: f.pagamentos.filter((_, j) => j !== i) })}><X className="w-4 h-4" /></button>
                    </div>
                  ))}
                </div>
              )}
              <div><Botao icone={Plus} onClick={() => mudar({ pagamentos: [...f.pagamentos, { data: '', valor: '' }] })}>Adicionar pagamento</Botao></div>
            </section>
          )}

          <section className="k-cartao">
            <h2 className="oj-calc-h">Cumprimento de sentença</h2>
            <label className="oj-calc-check"><input type="checkbox" checked={f.multa523} onChange={(e) => mudar({ multa523: e.target.checked })} /><span>Multa de 10% <small>CPC, art. 523, § 1º</small></span></label>
            <label className="oj-calc-check"><input type="checkbox" checked={f.hon523} onChange={(e) => mudar({ hon523: e.target.checked })} /><span>Honorários de 10% do cumprimento <small>CPC, art. 523, § 1º</small></span></label>
            <div className="k-form k-form-2">
              <Campo rotulo="Honorários de sucumbência (%)"><input className="k-input" inputMode="decimal" placeholder="Ex.: 10" value={f.honPct} onChange={(e) => mudar({ honPct: e.target.value })} /></Campo>
            </div>
          </section>
          <Vinculos clientes={clientes} processos={processos} clienteId={f.clienteId} processoId={f.processoId} onCliente={(clienteId) => mudar({ clienteId })} onProcesso={(processoId) => mudar({ processoId })} />
        </div>

        <aside className="oj-calc-res" aria-live="polite">
          <section className="k-cartao oj-calc-total" data-calculando={calculando || undefined}>
            <div className="oj-calc-total-rot">{res ? `Total em ${dataBr(res.data_final)}` : 'Total atualizado'}{calculando && <Loader2 className="w-4 h-4 animate-spin" />}</div>
            <div className="oj-calc-total-valor oj-mono">{res ? reais(res.totais.total_centavos) : 'R$ —'}</div>
            {!res && !erroCalc && <p className="oj-ajuda">{montada.falta ? `${montada.falta} para ver o resultado.` : 'Calculando…'}</p>}
            {erroCalc && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erroCalc}</div>}
            {res && <Totais r={res} />}
          </section>

          {res && res.avisos.map((a) => <div key={a} className="k-aviso oj-calc-aviso" data-tom="alerta"><AlertTriangle className="w-4 h-4 mt-0.5" /><span>{a}</span></div>)}

          {res && (
            <section className="k-cartao">
              <h2 className="oj-calc-h">Como foi calculado</h2>
              {res.parcelas.map((p, i) => (
                <details key={i} className="oj-calc-parcela" open={res.parcelas.length <= 3}>
                  <summary><span>{p.descricao || (res.parcelas.length > 1 ? `Parcela ${i + 1}` : 'Valor')} · <span className="oj-mono">{reais(p.valor_centavos)}</span> de {dataBr(p.data)}</span><b className="oj-mono">{reais(p.total_centavos)}</b></summary>
                  <ol className="oj-calc-fases">
                    {p.linhas.map((l, j) => <Fase key={j} l={l} />)}
                  </ol>
                </details>
              ))}
              {res.eventos.length > 0 && (
                <div className="oj-calc-eventos">
                  <h3>Pagamentos</h3>
                  {res.eventos.map((e, i) => (
                    <p key={i}><b className="oj-mono">{dataBr(e.data)}</b> pagou <span className="oj-mono">{reais(e.valor_centavos)}</span>: <span className="oj-mono">{reais(e.abatido_juros_centavos)}</span> de juros e <span className="oj-mono">{reais(e.abatido_principal_centavos)}</span> de principal. Saldo: <span className="oj-mono">{reais(e.saldo_depois_centavos)}</span>.</p>
                  ))}
                </div>
              )}
              <div className="oj-calc-fund">
                <h3>Fundamentos</h3>
                <ul>{res.fundamentos.map((x) => <li key={x.fase}><b>{x.rotulo}.</b> {x.texto}</li>)}</ul>
              </div>
              <p className="oj-ajuda">
                {Object.values(res.indices_usados).length > 0 && <>Índices: {Object.values(res.indices_usados).map((u) => `${u.nome} de ${u.de.slice(5)}/${u.de.slice(0, 4)} a ${u.ate.slice(5)}/${u.ate.slice(0, 4)}`).join('; ')}. </>}
                Correção por mês cheio e juros simples pro rata por dias corridos. Motor {res.versao_motor}. {res.aviso}
              </p>
            </section>
          )}
        </aside>
      </div>
      {res && <Impressao titulo={f.titulo.trim() || tituloSugerido} escritorio={sessao.conta.nome} cliente={clientes.find((c) => String(c.id) === f.clienteId)?.nome || null} r={res} conferido={salvo && !mudouConta && salvo.estado === 'conferido' ? salvo.conferido_por_nome : null} />}
    </div>
  );
}

function Escolha<T extends string>({ titulo, valor, onChange, opcoes }: { titulo: string; valor: T; onChange: (v: T) => void; opcoes: Array<{ id: T; nome: string; nota: string }> }) {
  return (
    <fieldset className="oj-calc-escolha">
      <legend>{titulo}</legend>
      {opcoes.map((o) => (
        <label key={o.id} data-ativo={o.id === valor}>
          <input type="radio" name={titulo} checked={o.id === valor} onChange={() => onChange(o.id)} />
          <span><b>{o.nome}</b><small>{o.nota}</small></span>
        </label>
      ))}
    </fieldset>
  );
}

function Totais({ r }: { r: ResultadoAtualizacao }) {
  const t = r.totais;
  const linhas: Array<[string, number, boolean?]> = [['Valor original', t.original_centavos]];
  if (t.pago_centavos) linhas.push(['Pagamentos feitos', -t.pago_centavos]);
  linhas.push([t.pago_centavos ? 'Principal em aberto, corrigido' : 'Principal corrigido', t.principal_centavos], ['Juros', t.juros_centavos]);
  if (t.excedente_centavos) linhas.push(['Pago além do devido', -t.excedente_centavos]);
  if (t.honorarios_centavos) linhas.push([`Honorários de sucumbência (${String(r.entrada.honorarios_pct).replace('.', ',')}%)`, t.honorarios_centavos]);
  if (t.multa_523_centavos) linhas.push(['Multa do art. 523 (10%)', t.multa_523_centavos]);
  if (t.honorarios_523_centavos) linhas.push(['Honorários do art. 523 (10%)', t.honorarios_523_centavos]);
  return (
    <dl className="oj-calc-totais">
      {linhas.map(([rot, v]) => <div key={rot}><dt>{rot}</dt><dd className="oj-mono">{reais(v)}</dd></div>)}
    </dl>
  );
}

function Fase({ l }: { l: LinhaMemoria }) {
  return (
    <li data-teto={l.teto_selic || undefined}>
      <div className="oj-calc-fase-cab"><span className="oj-mono">{dataBr(l.de)} a {dataBr(ultimoDia(l.ate))}</span><b>{l.rotulo}</b></div>
      <div className="oj-calc-fase-nums">
        {l.correcao && <span>{l.correcao.nome}: fator <b className="oj-mono">{fator(l.correcao.fator)}</b></span>}
        {l.juros && <span>{l.juros.nome}: <b className="oj-mono">{pct(l.juros.taxa_pct)}</b> sobre {l.juros.base}</span>}
        {!l.correcao && !l.juros && <span>Sem correção nem juros neste trecho</span>}
      </div>
      <div className="oj-calc-fase-nums"><span>Principal <b className="oj-mono">{reais(l.principal_centavos)}</b></span><span>Juros do período <b className="oj-mono">{reais(l.juros_trecho_centavos)}</b></span><span>Juros acumulados <b className="oj-mono">{reais(l.juros_acumulado_centavos)}</b></span></div>
      {l.detalhe && l.detalhe.length > 0 && (
        <details className="oj-calc-meses">
          <summary>Mês a mês ({l.detalhe.length})</summary>
          <table><tbody>
            {l.detalhe.map((d, i) => (
              <tr key={i}><td className="oj-mono">{d.mes.slice(5)}/{d.mes.slice(0, 4)}</td><td>{d.tipo === 'correcao' ? 'Correção' : 'Juros'}</td><td className="oj-mono">{pct(d.pct)}</td>
                <td>{d.nota || (d.dias && d.dias !== d.dias_no_mes ? `${d.dias} de ${d.dias_no_mes} dias` : 'mês cheio')}</td></tr>
            ))}
          </tbody></table>
        </details>
      )}
    </li>
  );
}

/** Versão para papel (Imprimir ou salvar em PDF): fica fora da tela e é a única coisa que sai na impressão. */
function Impressao({ titulo, escritorio, cliente, r, conferido }: { titulo: string; escritorio: string; cliente: string | null; r: ResultadoAtualizacao; conferido: string | null }) {
  return createPortal(
    <div className="oj-calc-impressao">
      <header><h1>{titulo}</h1><p>{escritorio}{cliente ? ` · ${cliente}` : ''} · {r.regime_nome} · atualizado até {dataBr(r.data_final)}</p></header>
      <table className="oj-imp-totais"><tbody>
        <tr><td>Valor original</td><td>{reais(r.totais.original_centavos)}</td></tr>
        {r.totais.pago_centavos > 0 && <tr><td>Pagamentos feitos</td><td>{reais(-r.totais.pago_centavos)}</td></tr>}
        <tr><td>Principal corrigido</td><td>{reais(r.totais.principal_centavos)}</td></tr>
        <tr><td>Juros</td><td>{reais(r.totais.juros_centavos)}</td></tr>
        {r.totais.excedente_centavos > 0 && <tr><td>Pago além do devido</td><td>{reais(-r.totais.excedente_centavos)}</td></tr>}
        {r.totais.honorarios_centavos > 0 && <tr><td>Honorários de sucumbência ({String(r.entrada.honorarios_pct).replace('.', ',')}%)</td><td>{reais(r.totais.honorarios_centavos)}</td></tr>}
        {r.totais.multa_523_centavos > 0 && <tr><td>Multa do art. 523, § 1º, do CPC (10%)</td><td>{reais(r.totais.multa_523_centavos)}</td></tr>}
        {r.totais.honorarios_523_centavos > 0 && <tr><td>Honorários do art. 523, § 1º, do CPC (10%)</td><td>{reais(r.totais.honorarios_523_centavos)}</td></tr>}
        <tr className="oj-imp-total"><td>Total</td><td>{reais(r.totais.total_centavos)}</td></tr>
      </tbody></table>
      <h2>Memória de cálculo</h2>
      <table className="oj-imp-memoria">
        <thead><tr><th>Parcela</th><th>Período</th><th>Critério</th><th>Correção</th><th>Juros</th><th>Principal</th><th>Juros do período</th><th>Juros acumulados</th></tr></thead>
        <tbody>
          {r.parcelas.map((p, i) => p.linhas.map((l, j) => (
            <tr key={`${i}-${j}`}>
              <td>{j === 0 ? <>{p.descricao || `${i + 1}`}<br />{reais(p.valor_centavos)} em {dataBr(p.data)}</> : ''}</td>
              <td>{dataBr(l.de)} a {dataBr(ultimoDia(l.ate))}</td><td>{l.rotulo}</td>
              <td>{l.correcao ? `${l.correcao.nome} × ${fator(l.correcao.fator)}` : '—'}</td>
              <td>{l.juros ? `${l.juros.nome}: ${pct(l.juros.taxa_pct)}` : '—'}</td>
              <td>{reais(l.principal_centavos)}</td><td>{reais(l.juros_trecho_centavos)}</td><td>{reais(l.juros_acumulado_centavos)}</td>
            </tr>
          )))}
        </tbody>
      </table>
      {r.eventos.length > 0 && (<><h2>Pagamentos (imputação do art. 354 do Código Civil)</h2>
        <table className="oj-imp-memoria"><thead><tr><th>Data</th><th>Pago</th><th>Devido antes</th><th>Abatido dos juros</th><th>Abatido do principal</th><th>Saldo</th></tr></thead>
          <tbody>{r.eventos.map((e, i) => <tr key={i}><td>{dataBr(e.data)}</td><td>{reais(e.valor_centavos)}</td><td>{reais(e.devido_antes_centavos)}</td><td>{reais(e.abatido_juros_centavos)}</td><td>{reais(e.abatido_principal_centavos)}</td><td>{reais(e.saldo_depois_centavos)}</td></tr>)}</tbody></table></>)}
      <h2>Critérios e fundamentos</h2>
      <ul>{r.fundamentos.map((x) => <li key={x.fase}><b>{x.rotulo}.</b> {x.texto}</li>)}</ul>
      <p>Correção monetária por competência cheia (do mês inicial ao mês anterior ao final). Juros simples, pro rata por dias corridos, sobre o principal corrigido.
        {Object.values(r.indices_usados).length > 0 && <> Índices: {Object.values(r.indices_usados).map((u) => `${u.nome} de ${u.de.slice(5)}/${u.de.slice(0, 4)} a ${u.ate.slice(5)}/${u.ate.slice(0, 4)}`).join('; ')} (Banco Central do Brasil, SGS).</>}</p>
      {r.avisos.length > 0 && <><h2>Observações</h2><ul>{r.avisos.map((a) => <li key={a}>{a}</li>)}</ul></>}
      <footer>{conferido ? `Conferido por ${conferido}. ` : 'Cálculo ainda não conferido por advogado(a). '}Gerado no OpenJus, motor de cálculo {r.versao_motor}.</footer>
    </div>,
    document.body,
  );
}
