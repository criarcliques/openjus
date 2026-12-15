// ATIVIDADES — todas as tarefas do escritório numa tela: uma barra de filtros só, visões salvas, a pauta da semana,
// as atrasadas, as sem data e as concluídas (por dia, com os dias de atraso). Cada tarefa tem executor, revisor e
// quem acompanha.
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Bookmark, Check, ChevronDown, Plus, RotateCcw, Users, X } from 'lucide-react';
import { equipeApi, ErroApi, type MembroEquipe, type SessaoRito } from '../lib/api';
import { atividadesApi, etiquetasApi, type Atividade, type Etiqueta, type FiltrosAtividades, type PapelAtividade, type VisaoAtividades } from '../lib/api-openjus';
import { diffDiasIso, hojeIso, somarDiasIso } from '../lib/format';
import { ChipEtiqueta, EtiquetasDoItem } from '../components/Etiquetas';
import { Notas } from '../components/Notas';
import { AnexosDaTarefa } from '../components/Anexos';
import { SincronizarAgenda } from '../components/SincronizarAgenda';
import { Busca, Campo, dataBr, Migalha, Pagina, Pilula, Topo, Vazio } from '../ui/kit';
import { OjPrazo } from '../ui/icones';

type Aba = 'semana' | 'atrasadas' | 'sem_data' | 'todas' | 'concluidas';
const ABAS: Array<{ id: Aba; rotulo: string }> = [
  { id: 'semana', rotulo: 'Pauta da semana' }, { id: 'atrasadas', rotulo: 'Atrasadas' }, { id: 'sem_data', rotulo: 'Sem data' },
  { id: 'todas', rotulo: 'Todas as abertas' }, { id: 'concluidas', rotulo: 'Concluídas' },
];
const PAPEIS: Array<{ id: PapelAtividade; rotulo: string }> = [
  { id: 'qualquer', rotulo: 'em qualquer papel' }, { id: 'executor', rotulo: 'executa' }, { id: 'revisor', rotulo: 'revisa' }, { id: 'interessado', rotulo: 'acompanha' },
];
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const msg = (e: unknown, p: string) => (e instanceof ErroApi ? e.message : p);
const dia = (iso: string | null) => (iso ? iso.slice(0, 10) : '');
const nomeDoDia = (iso: string) => DIAS[new Date(`${iso}T12:00:00Z`).getUTCDay()];
const chaveFiltros = (id: number) => `openjus-atividades-${id}`;

export function PaginaAtividades({ sessao }: { sessao: SessaoRito }) {
  const eu = sessao.usuario.id;
  const [tarefas, setTarefas] = useState<Atividade[] | null>(null);
  const [veTodas, setVeTodas] = useState(false);
  const [equipe, setEquipe] = useState<MembroEquipe[]>([]);
  const [etiquetas, setEtiquetas] = useState<Etiqueta[]>([]);
  const [visoes, setVisoes] = useState<VisaoAtividades[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  // os filtros ficam lembrados no navegador (o papel escolhido "fica salvo", como a pessoa deixou)
  const [f, setF] = useState<FiltrosAtividades>(() => {
    try { return { pessoa: 'eu', papel: 'qualquer', aba: 'semana', ...JSON.parse(window.localStorage.getItem(chaveFiltros(eu)) || '{}') }; } catch { return { pessoa: 'eu', papel: 'qualquer', aba: 'semana' }; }
  });
  useEffect(() => { try { window.localStorage.setItem(chaveFiltros(eu), JSON.stringify(f)); } catch { /* sem armazenamento: vale só nesta visita */ } }, [f, eu]);
  const aba = (ABAS.some((a) => a.id === f.aba) ? f.aba : 'semana') as Aba;
  const [aberta, setAberta] = useState<number | null>(null);
  const [novo, setNovo] = useState('');
  const [novoPrazo, setNovoPrazo] = useState('');

  const carregar = useCallback(async () => {
    try { const r = await atividadesApi.listar(); setTarefas(r.tarefas); setVeTodas(r.ve_todas); setErro(null); } catch (e) { setErro(msg(e, 'Não foi possível carregar as atividades.')); }
  }, []);
  useEffect(() => {
    void carregar();
    equipeApi.listar().then((r) => setEquipe(r.equipe)).catch(() => null);
    etiquetasApi.listar().then((r) => setEtiquetas(r.etiquetas)).catch(() => null);
    atividadesApi.visoes().then((r) => setVisoes(r.visoes)).catch(() => null);
  }, [carregar]);

  const hoje = hojeIso();
  const filtradas = useMemo(() => {
    const t = (f.busca || '').trim().toLowerCase();
    const pessoa = f.pessoa === 'eu' ? eu : f.pessoa && f.pessoa !== 'todos' ? Number(f.pessoa) : null;
    return (tarefas || []).filter((x) => {
      if (pessoa) {
        const papeis = { executor: x.responsavel_id === pessoa, revisor: x.revisor_id === pessoa, interessado: x.interessados.includes(pessoa) };
        if (f.papel && f.papel !== 'qualquer' ? !papeis[f.papel] : !(papeis.executor || papeis.revisor || papeis.interessado)) return false;
      }
      if (f.etiqueta && !x.etiquetas.includes(f.etiqueta)) return false;
      if (t && !`${x.titulo} ${x.cliente_nome || ''} ${x.numero_cnj || ''}`.toLowerCase().includes(t)) return false;
      return true;
    });
  }, [tarefas, f, eu]);
  const abertas = filtradas.filter((x) => x.situacao === 'aberta');
  const grupos = {
    semana: abertas.filter((x) => x.vencimento && dia(x.vencimento) >= hoje && dia(x.vencimento) <= somarDiasIso(hoje, 6)),
    atrasadas: abertas.filter((x) => x.vencimento && dia(x.vencimento) < hoje),
    sem_data: abertas.filter((x) => !x.vencimento),
    todas: abertas,
    concluidas: filtradas.filter((x) => x.situacao === 'concluida').sort((a, b) => (b.concluida_em || '').localeCompare(a.concluida_em || '')),
  };
  const lista = grupos[aba];
  // pauta e concluídas: agrupadas por dia
  const porDia = useMemo(() => {
    const m = new Map<string, Atividade[]>();
    for (const x of lista) { const k = aba === 'concluidas' ? dia(x.concluida_em) : dia(x.vencimento); m.set(k, [...(m.get(k) || []), x]); }
    return [...m.entries()].sort((a, b) => (aba === 'concluidas' ? b[0].localeCompare(a[0]) : a[0].localeCompare(b[0])));
  }, [lista, aba]);

  async function agir(fn: () => Promise<unknown>) {
    try { await fn(); await carregar(); } catch (e) { setErro(msg(e, 'Não foi possível concluir a ação.')); }
  }
  async function criar(e: FormEvent) {
    e.preventDefault();
    if (!novo.trim()) return;
    await agir(() => atividadesApi.criar({ titulo: novo.trim(), vencimento: novoPrazo || null }));
    setNovo(''); setNovoPrazo('');
  }
  async function salvarVisao() {
    const nome = window.prompt('Nome da visão (por exemplo: "Minhas revisões")')?.trim();
    if (!nome) return;
    try { const r = await atividadesApi.salvarVisao(nome, f); setVisoes((v) => [...v, r.visao].sort((a, b) => a.nome.localeCompare(b.nome))); } catch (e) { setErro(msg(e, 'Não foi possível salvar a visão.')); }
  }
  async function apagarVisao(v: VisaoAtividades) {
    try { await atividadesApi.apagarVisao(v.id); setVisoes((l) => l.filter((x) => x.id !== v.id)); } catch (e) { setErro(msg(e, 'Não foi possível apagar a visão.')); }
  }

  const linha = (x: Atividade) => {
    const atraso = x.vencimento ? (x.situacao === 'concluida' && x.concluida_em ? diffDiasIso(dia(x.concluida_em), dia(x.vencimento)) : diffDiasIso(hoje, dia(x.vencimento))) : 0;
    return (
      <div key={x.id} className="oj-atv-item" data-aberta={aberta === x.id}>
        <div className="oj-atv-linha">
          <button type="button" className="oj-atv-check" data-feita={x.situacao === 'concluida'} aria-label={x.situacao === 'concluida' ? `Reabrir ${x.titulo}` : `Concluir ${x.titulo}`}
            onClick={() => void agir(() => (x.situacao === 'concluida' ? atividadesApi.reabrir(x.id) : atividadesApi.concluir(x.id)))}>
            {x.situacao === 'concluida' ? <RotateCcw className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
          </button>
          <button type="button" className="oj-atv-corpo" onClick={() => setAberta(aberta === x.id ? null : x.id)} aria-expanded={aberta === x.id}>
            <b>{x.titulo}</b>
            <small>
              {[x.cliente_nome, x.numero_cnj].filter(Boolean).join(' · ') || 'Sem cliente'}
              {x.responsavel_nome ? ` · executa ${x.responsavel_nome.split(' ')[0]}` : ' · sem executor'}
              {x.revisor_nome ? ` · revisa ${x.revisor_nome.split(' ')[0]}` : ''}
              {x.interessados.length ? ` · ${x.interessados.length} acompanhando` : ''}
            </small>
            {x.etiquetas.length > 0 && <span className="oj-etiquetas mt-1">{x.etiquetas.map((id) => etiquetas.find((e) => e.id === id)).filter((e): e is Etiqueta => !!e).map((e) => <ChipEtiqueta key={e.id} e={e} />)}</span>}
          </button>
          {x.situacao === 'concluida'
            ? (atraso > 0 ? <Pilula tom="alerta">{atraso} {atraso === 1 ? 'dia' : 'dias'} de atraso</Pilula> : <Pilula tom="ok">No prazo</Pilula>)
            : x.vencimento ? (atraso > 0 ? <Pilula tom="urgente">{atraso} {atraso === 1 ? 'dia' : 'dias'} de atraso</Pilula> : <Pilula semPonto>{dataBr(x.vencimento)}</Pilula>) : <Pilula semPonto tom="suave">Sem data</Pilula>}
          <ChevronDown className="w-4 h-4 k-suave shrink-0" style={{ transform: aberta === x.id ? 'rotate(180deg)' : undefined }} />
        </div>
        {aberta === x.id && x.situacao === 'aberta' && (
          <div className="oj-atv-detalhe">
            <Campo rotulo="Prazo"><input className="k-input" type="date" defaultValue={dia(x.vencimento)} onChange={(e) => void agir(() => atividadesApi.editar(x.id, { vencimento: e.target.value || null }))} /></Campo>
            <Campo rotulo="Executa">
              <select value={x.responsavel_id ?? ''} onChange={(e) => void agir(() => atividadesApi.editar(x.id, { responsavel_id: e.target.value ? Number(e.target.value) : null }))}>
                <option value="">Ninguém</option>{equipe.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
              </select>
            </Campo>
            <Campo rotulo="Revisa">
              <select value={x.revisor_id ?? ''} onChange={(e) => void agir(() => atividadesApi.papeis(x.id, { revisor_id: e.target.value ? Number(e.target.value) : null }))}>
                <option value="">Ninguém</option>{equipe.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
              </select>
            </Campo>
            <div className="oj-atv-acompanha">
              <span>Acompanham</span>
              <div>
                {equipe.map((p) => {
                  const tem = x.interessados.includes(p.id);
                  return <button key={p.id} type="button" data-ativo={tem} aria-pressed={tem} onClick={() => void agir(() => atividadesApi.papeis(x.id, { interessados: tem ? x.interessados.filter((i) => i !== p.id) : [...x.interessados, p.id] }))}>{p.nome.split(' ')[0]}</button>;
                })}
              </div>
            </div>
            <div className="oj-atv-etq"><EtiquetasDoItem entidade="tarefa" id={x.id} /></div>
            <div className="oj-atv-etq"><AnexosDaTarefa tarefaId={x.id} /></div>
            <div className="oj-atv-etq"><Notas entidade="tarefa" id={x.id} usuarioId={eu} podeApagarTodas={sessao.permissoes.advogado} semMoldura /></div>
          </div>
        )}
      </div>
    );
  };

  return (
    <Pagina>
      <Topo linha={<Migalha para="agenda" rotulo="Agenda" />} titulo="Atividades"
        sub={veTodas ? 'As tarefas de todo o escritório, pelo papel de cada pessoa.' : 'As tarefas em que você executa, revisa ou acompanha.'} acoes={<SincronizarAgenda />} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}

      {/* uma barra de filtros só */}
      <div className="oj-atv-barra">
        <Busca valor={f.busca || ''} onChange={(v) => setF({ ...f, busca: v })} placeholder="Tarefa, cliente ou processo" />
        <label className="oj-atv-pessoa"><Users className="w-4 h-4" />
          <select className="k-select" value={f.pessoa || 'eu'} onChange={(e) => setF({ ...f, pessoa: e.target.value })} aria-label="Pessoa">
            <option value="eu">Eu</option>
            {veTodas && <option value="todos">Todo o escritório</option>}
            {veTodas && equipe.filter((p) => p.id !== eu).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
        </label>
        {f.pessoa !== 'todos' && (
          <select className="k-select" value={f.papel || 'qualquer'} onChange={(e) => setF({ ...f, papel: e.target.value as PapelAtividade })} aria-label="Papel">
            {PAPEIS.map((p) => <option key={p.id} value={p.id}>{p.rotulo}</option>)}
          </select>
        )}
        {etiquetas.length > 0 && (
          <select className="k-select" value={f.etiqueta ?? ''} onChange={(e) => setF({ ...f, etiqueta: e.target.value ? Number(e.target.value) : null })} aria-label="Etiqueta">
            <option value="">Qualquer etiqueta</option>{etiquetas.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
          </select>
        )}
        <button type="button" className="sl-btn-claro" onClick={() => void salvarVisao()}><Bookmark className="w-3.5 h-3.5" /> Salvar visão</button>
      </div>
      {visoes.length > 0 && (
        <div className="oj-atv-visoes" role="group" aria-label="Visões salvas">
          {visoes.map((v) => (
            <span key={v.id} className="oj-atv-visao">
              <button type="button" onClick={() => setF({ pessoa: 'eu', papel: 'qualquer', aba: 'semana', busca: '', etiqueta: null, ...v.filtros })}><Bookmark className="w-3 h-3" /> {v.nome}</button>
              <button type="button" onClick={() => void apagarVisao(v)} aria-label={`Apagar a visão ${v.nome}`}><X className="w-3 h-3" /></button>
            </span>
          ))}
        </div>
      )}

      <div className="oj-atv-abas" role="tablist">
        {ABAS.map((a) => (
          <button key={a.id} type="button" role="tab" aria-selected={aba === a.id} data-ativa={aba === a.id} data-urgente={a.id === 'atrasadas' && grupos.atrasadas.length > 0} onClick={() => setF({ ...f, aba: a.id })}>
            {a.rotulo}<span>{grupos[a.id].length}</span>
          </button>
        ))}
      </div>

      <form className="oj-atv-nova" onSubmit={criar}>
        <Plus className="w-4 h-4 k-suave shrink-0" />
        <input value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Nova tarefa: escreva e aperte Enter" maxLength={200} aria-label="Título da nova tarefa" />
        <input type="date" value={novoPrazo} onChange={(e) => setNovoPrazo(e.target.value)} aria-label="Prazo da nova tarefa" />
      </form>

      {tarefas === null && !erro && <Vazio titulo="Carregando…" />}
      {tarefas !== null && lista.length === 0 && (
        <Vazio icone={OjPrazo} titulo={{ semana: 'Nada com prazo nos próximos sete dias.', atrasadas: 'Nada atrasado.', sem_data: 'Nenhuma tarefa sem data.', todas: 'Nenhuma tarefa aberta.', concluidas: 'Nenhuma tarefa concluída nos últimos 60 dias.' }[aba]}>
          {f.pessoa !== 'todos' && veTodas ? 'O filtro está em uma pessoa só. Troque para "Todo o escritório" para ver as demais.' : undefined}
        </Vazio>
      )}
      {lista.length > 0 && (aba === 'semana' || aba === 'concluidas') && porDia.map(([d, itens]) => (
        <section key={d} className="oj-atv-dia">
          <h2>{d === hoje ? 'Hoje' : d === somarDiasIso(hoje, 1) ? 'Amanhã' : nomeDoDia(d)}<span>{dataBr(d)}</span><em>{itens.length}</em></h2>
          <div className="k-lista">{itens.map(linha)}</div>
        </section>
      ))}
      {lista.length > 0 && aba !== 'semana' && aba !== 'concluidas' && <div className="k-lista">{lista.slice(0, 300).map(linha)}</div>}
      {lista.length > 300 && aba !== 'semana' && aba !== 'concluidas' && <p className="text-[12.5px] k-suave px-2">Mostrando as 300 primeiras de {lista.length}. Use os filtros para chegar no que procura.</p>}
    </Pagina>
  );
}
