// PRECATÓRIOS E RPV — processos da carteira com requisitório expedido, ou em execução contra ente público.
// É um selo calculado pelas movimentações: serve para o escritório enxergar a própria carteira. Não há oferta aqui.
import { useEffect, useState } from 'react';
import { AlertTriangle, Download, RefreshCw, ScrollText, Stamp, Building2 } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { creditoJudicialApi, type ProcessoComCredito } from '../lib/api-openjus';
import { baixarCsv, Botao, Chips, dataBr, Grupo, Kpi, Pagina, reais, Tabela, Topo, type Coluna } from '../ui/kit';
import { Ilustra } from '../ui/Ilustra';

type Filtro = 'todos' | 'precatorio' | 'rpv' | 'execucao';
export function Selo({ p }: { p: Pick<ProcessoComCredito, 'requisitorio' | 'fase_execucao' | 'ente_publico'> }) {
  if (p.requisitorio === 'precatorio') return <span className="oj-selo" data-tipo="precatorio"><Stamp className="w-3 h-3" />Precatório</span>;
  if (p.requisitorio === 'rpv') return <span className="oj-selo" data-tipo="rpv"><Stamp className="w-3 h-3" />RPV</span>;
  if (p.fase_execucao && p.ente_publico) return <span className="oj-selo" data-tipo="execucao">Execução contra ente público</span>;
  return null;
}

export function PaginaCreditos({ sessao }: { sessao: SessaoRito }) {
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [lista, setLista] = useState<ProcessoComCredito[]>([]);
  const [totais, setTotais] = useState<{ precatorios: number; rpvs: number; em_execucao: number; processos: number } | null>(null);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function carregar() {
    try { const r = await creditoJudicialApi.listar(filtro === 'todos' ? undefined : filtro); setLista(r.processos); setTotais(r.totais); setAviso(r.aviso); setErro(null); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível carregar.'); }
  }
  useEffect(() => { void carregar(); }, [filtro]);
  async function reavaliar() {
    setOcupado(true);
    try { await creditoJudicialApi.reavaliar(); await carregar(); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível reavaliar.'); }
    setOcupado(false);
  }

  const colunas: Coluna<ProcessoComCredito>[] = [
    { id: 'proc', titulo: 'Processo', celula: (p) => <div><span className="oj-mono">{p.numero_cnj}</span><small className="block text-[12.5px] opacity-70">{[p.tribunal, p.classe].filter(Boolean).join(' · ')}</small></div> },
    { id: 'cli', titulo: 'Cliente', celula: (p) => p.clientes || '—' },
    { id: 'selo', titulo: 'Situação', celula: (p) => <Selo p={p} /> },
    { id: 'em', titulo: 'Expedido em', celula: (p) => <span className="oj-mono">{dataBr(p.requisitorio_em)}</span>, ordem: (p) => p.requisitorio_em || '' },
    { id: 'valor', titulo: 'Valor da causa', celula: (p) => (p.valor_causa ? <span className="oj-mono">{reais(Math.round(Number(p.valor_causa) * 100))}</span> : '—') },
    { id: 'base', titulo: 'Por que foi marcado', celula: (p) => <span className="text-[12.5px] opacity-80">{p.credito_base || '—'}</span> },
  ];
  const nada = totais && !totais.precatorios && !totais.rpvs && !totais.em_execucao;

  return (
    <Pagina>
      <Topo titulo="Precatórios e RPV" sub="Créditos contra o poder público na carteira do escritório."
        acoes={<div className="oj-acoes-linha">
          {lista.length > 0 && <Botao icone={Download} className="!min-w-0" onClick={() => baixarCsv('precatorios-e-rpv.csv', ['Processo', 'Tribunal', 'Classe', 'Cliente', 'Situação', 'Expedido em', 'Valor da causa', 'Base'],
            lista.map((p) => [p.numero_cnj, p.tribunal, p.classe, p.clientes, p.requisitorio === 'precatorio' ? 'Precatório' : p.requisitorio === 'rpv' ? 'RPV' : 'Execução contra ente público', dataBr(p.requisitorio_em), p.valor_causa, p.credito_base]))}>Baixar lista</Botao>}
          {sessao.usuario.papel === 'dono' && <Botao icone={RefreshCw} disabled={ocupado} onClick={() => void reavaliar()}>{ocupado ? 'Reavaliando…' : 'Reavaliar carteira'}</Botao>}
        </div>} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}

      {totais && (
        <div className="oj-kpis">
          <Kpi icone={Stamp} rotulo="Precatórios expedidos" valor={totais.precatorios} onClick={() => setFiltro('precatorio')} />
          <Kpi icone={ScrollText} rotulo="RPVs expedidas" valor={totais.rpvs} onClick={() => setFiltro('rpv')} />
          <Kpi icone={Building2} rotulo="Em execução contra ente público" valor={totais.em_execucao} nota="Ainda sem requisitório" onClick={() => setFiltro('execucao')} />
          <Kpi rotulo="Processos avaliados" valor={totais.processos} />
        </div>
      )}

      {nada ? (
        <div className="oj-vazio-ilustrado"><Ilustra nome="creditos" /><h2>Nenhum crédito contra o poder público por enquanto</h2>
          <p>Quando uma movimentação indicar a expedição de precatório ou RPV, o processo recebe o selo e aparece aqui.</p></div>
      ) : (
        <Grupo pasta titulo="Processos marcados"
          extra={<Chips<Filtro> opcoes={[{ id: 'todos', rotulo: 'Todos' }, { id: 'precatorio', rotulo: 'Precatório' }, { id: 'rpv', rotulo: 'RPV' }, { id: 'execucao', rotulo: 'Em execução' }]} valor={filtro} onChange={setFiltro} />}>
          <Tabela colunas={colunas} linhas={lista} chave={(p) => p.id} rotulo="processos" reiniciarCom={filtro}
            onLinha={(p) => window.dispatchEvent(new CustomEvent('rito:abrir-processo', { detail: p.id }))} vazio={<p className="oj-tabela-vazia">Nenhum processo neste filtro.</p>} />
        </Grupo>
      )}
      {aviso && <p className="oj-ajuda">{aviso}</p>}
    </Pagina>
  );
}
