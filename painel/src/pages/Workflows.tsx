// WORKFLOWS — o modelo de tarefas de cada rotina do escritório. Monta uma vez (tarefas, prazo de cada uma, honorários)
// e aplica a um cliente ou a um processo: as tarefas nascem no Quadro com as datas já contadas.
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Check, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { clientesApi, equipeApi, ErroApi, type Cliente, type MembroEquipe, type SessaoRito } from '../lib/api';
import { workflowsApi, type EtapaWorkflow, type Workflow } from '../lib/api-openjus';
import { formatarCentavosInput, hojeIso, parseReaisParaCentavos } from '../lib/format';
import { SeletorCliente } from '../components/SeletorCliente';
import { Botao, Campo, dataBr, Grupo, Migalha, Modal, Pagina, Pilula, reais, Topo, Vazio } from '../ui/kit';
import { OjWorkflow } from '../ui/icones';

const erroMsg = (e: unknown, padrao: string) => (e instanceof ErroApi ? e.message : padrao);
const etapaNova = (): EtapaWorkflow => ({ titulo: '', dias: 0, dias_uteis: true });

// pontos de partida: a pessoa ajusta antes de salvar
const EXEMPLOS: Array<{ nome: string; descricao: string; etapas: EtapaWorkflow[] }> = [
  { nome: 'Contratação de cliente', descricao: 'Do primeiro atendimento ao caso aberto.', etapas: [
    { titulo: 'Enviar contrato e procuração para assinatura', dias: 0, dias_uteis: true },
    { titulo: 'Conferir assinaturas e guardar na pasta do cliente', dias: 2, dias_uteis: true },
    { titulo: 'Pedir os documentos do caso', dias: 2, dias_uteis: true },
    { titulo: 'Conferir documentos recebidos', dias: 7, dias_uteis: true },
    { titulo: 'Dizer a chave de segurança ao cliente', dias: 7, dias_uteis: true },
  ] },
  { nome: 'Requerimento no INSS', descricao: 'Do extrato do CNIS ao protocolo.', etapas: [
    { titulo: 'Pedir o CNIS e os documentos ao cliente', dias: 0, dias_uteis: true },
    { titulo: 'Fazer a análise de tempo e de renda', dias: 5, dias_uteis: true },
    { titulo: 'Protocolar o requerimento no Meu INSS', dias: 10, dias_uteis: true },
    { titulo: 'Conferir se há exigência', dias: 30, dias_uteis: false },
    { titulo: 'Conferir a decisão', dias: 60, dias_uteis: false },
  ] },
  { nome: 'Ação nova', descricao: 'Da reunião ao protocolo da inicial.', etapas: [
    { titulo: 'Reunião de fatos e estratégia', dias: 0, dias_uteis: true },
    { titulo: 'Juntar provas e procuração', dias: 5, dias_uteis: true },
    { titulo: 'Redigir a petição inicial', dias: 10, dias_uteis: true },
    { titulo: 'Revisar a inicial', dias: 12, dias_uteis: true },
    { titulo: 'Protocolar e cadastrar o processo', dias: 15, dias_uteis: true },
  ] },
];

export function PaginaWorkflows({ sessao }: { sessao: SessaoRito }) {
  const advogado = sessao.permissoes.advogado;
  const [lista, setLista] = useState<Workflow[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [editando, setEditando] = useState<Workflow | 'novo' | (typeof EXEMPLOS)[number] | null>(null);
  const [aplicando, setAplicando] = useState<Workflow | null>(null);

  const carregar = useCallback(async () => {
    try { setLista((await workflowsApi.listar()).workflows); setErro(null); } catch (e) { setErro(erroMsg(e, 'Não foi possível carregar os workflows.')); }
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  async function abrirParaEditar(w: Workflow) {
    try { setEditando((await workflowsApi.abrir(w.id)).workflow); } catch (e) { setErro(erroMsg(e, 'Não foi possível abrir o workflow.')); }
  }
  async function abrirParaAplicar(w: Workflow) {
    try { setAplicando((await workflowsApi.abrir(w.id)).workflow); } catch (e) { setErro(erroMsg(e, 'Não foi possível abrir o workflow.')); }
  }

  return (
    <Pagina>
      <Topo
        linha={<Migalha para="agenda" rotulo="Agenda" />}
        titulo="Workflows"
        sub="Monte uma vez as tarefas, os prazos e os honorários de cada rotina. Depois, aplique a um cliente ou a um processo e tudo nasce com as datas contadas."
        acoes={advogado ? <Botao escuro icone={Plus} onClick={() => setEditando('novo')}>Novo workflow</Botao> : undefined}
      />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      {aviso && <div className="oj-nota"><Check className="w-4 h-4 mt-0.5 shrink-0" />{aviso}</div>}

      {lista && lista.length === 0 && (
        <Grupo icone={OjWorkflow} titulo="Comece por um exemplo">
          <div className="oj-wf-exemplos">
            {EXEMPLOS.map((ex) => (
              <button key={ex.nome} type="button" className="oj-wf-exemplo" disabled={!advogado} onClick={() => setEditando(ex)}>
                <b>{ex.nome}</b><span>{ex.descricao}</span><small>{ex.etapas.length} tarefas</small>
              </button>
            ))}
          </div>
          {!advogado && <p className="mt-3 text-[13px] k-suave">Só advogado cria ou altera workflows. Você pode aplicar os que existirem.</p>}
        </Grupo>
      )}

      {lista && lista.length > 0 && (
        <Grupo icone={OjWorkflow} titulo="Workflows do escritório">
          <div className="k-lista">
            {lista.map((w) => (
              <div key={w.id} className="k-linha">
                <span className="k-linha-corpo">
                  <b>{w.nome}</b>
                  <small>{w.tarefas} {w.tarefas === 1 ? 'tarefa' : 'tarefas'}{w.honorario_centavos ? ` · honorários de ${reais(w.honorario_centavos)}${w.honorario_parcelas > 1 ? ` em ${w.honorario_parcelas}x` : ''}` : ''}{w.descricao ? ` · ${w.descricao}` : ''}</small>
                </span>
                {!!w.aplicacoes && <Pilula semPonto tom="suave">aplicado {w.aplicacoes}x</Pilula>}
                <button type="button" className="sl-btn-escuro sl-btn-mini" onClick={() => void abrirParaAplicar(w)}><Play className="w-3.5 h-3.5" /> Aplicar</button>
                {advogado && <button type="button" className="oj-copiar" title="Editar" aria-label={`Editar ${w.nome}`} onClick={() => void abrirParaEditar(w)}><Pencil className="w-3.5 h-3.5" /></button>}
              </div>
            ))}
          </div>
        </Grupo>
      )}
      {!lista && !erro && <Vazio titulo="Carregando…" />}

      {editando && (
        <FormWorkflow
          inicial={editando === 'novo' ? null : editando}
          onFechar={() => setEditando(null)}
          onSalvo={async (msg) => { setEditando(null); setAviso(msg); await carregar(); }}
        />
      )}
      {aplicando && (
        <AplicarWorkflow
          workflow={aplicando}
          onFechar={() => setAplicando(null)}
          onAplicado={async (msg) => { setAplicando(null); setAviso(msg); await carregar(); }}
        />
      )}
    </Pagina>
  );
}

function FormWorkflow({ inicial, onFechar, onSalvo }: {
  inicial: Workflow | (typeof EXEMPLOS)[number] | null; onFechar: () => void; onSalvo: (msg: string) => void | Promise<void>;
}) {
  const id = inicial && 'id' in inicial ? inicial.id : null;
  const [nome, setNome] = useState(inicial?.nome || '');
  const [descricao, setDescricao] = useState(inicial?.descricao || '');
  const [etapas, setEtapas] = useState<EtapaWorkflow[]>(inicial?.etapas?.length ? inicial.etapas.map((e) => ({ ...e })) : [etapaNova()]);
  const hon = inicial && 'honorario_centavos' in inicial ? inicial : null;
  const [honValor, setHonValor] = useState(hon?.honorario_centavos ? formatarCentavosInput(hon.honorario_centavos) : '');
  const [honDesc, setHonDesc] = useState(hon?.honorario_descricao || '');
  const [honParcelas, setHonParcelas] = useState(String(hon?.honorario_parcelas || 1));
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const mudar = (i: number, m: Partial<EtapaWorkflow>) => setEtapas((l) => l.map((e, j) => (j === i ? { ...e, ...m } : e)));
  const mover = (i: number, d: -1 | 1) => setEtapas((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    const limpas = etapas.filter((x) => x.titulo.trim());
    if (!nome.trim()) return setErro('Dê um nome ao workflow.');
    if (!limpas.length) return setErro('Inclua ao menos uma tarefa.');
    const centavos = honValor.trim() ? parseReaisParaCentavos(honValor) : null;
    if (honValor.trim() && !centavos) return setErro('Valor dos honorários inválido.');
    const corpo = {
      nome: nome.trim(), descricao: descricao.trim() || null,
      honorario_centavos: centavos, honorario_descricao: honDesc.trim() || null, honorario_parcelas: Math.max(1, Number(honParcelas) || 1),
      etapas: limpas.map((x) => ({ titulo: x.titulo.trim(), dias: Math.max(0, Number(x.dias) || 0), dias_uteis: x.dias_uteis })),
    };
    setSalvando(true);
    try {
      if (id) await workflowsApi.salvar(id, corpo); else await workflowsApi.criar(corpo);
      await onSalvo(id ? 'Workflow atualizado.' : 'Workflow criado. Use "Aplicar" para gerar as tarefas.');
    } catch (err) { setErro(erroMsg(err, 'Não foi possível salvar.')); } finally { setSalvando(false); }
  }
  async function apagar() {
    if (!id) return;
    setSalvando(true);
    try { await workflowsApi.apagar(id); await onSalvo('Workflow apagado. As tarefas que ele já criou continuam.'); } catch (err) { setErro(erroMsg(err, 'Não foi possível apagar.')); setSalvando(false); }
  }

  return (
    <Modal titulo={id ? 'Editar workflow' : 'Novo workflow'} sub="O prazo de cada tarefa conta da data em que o workflow for aplicado." onFechar={onFechar} largura={760}>
      <form onSubmit={salvar} className="k-form">
        <div className="k-form k-form-2">
          <Campo rotulo="Nome"><input className="k-input" value={nome} onChange={(e) => setNome(e.target.value)} autoFocus placeholder="Ex.: Contratação de cliente" /></Campo>
          <Campo rotulo="Descrição (opcional)"><input className="k-input" value={descricao} onChange={(e) => setDescricao(e.target.value)} /></Campo>
        </div>
        <div className="oj-wf-etapas">
          <div className="oj-wf-etapa oj-wf-cab"><span>Tarefa</span><span>Prazo</span><span>Contagem</span><span /></div>
          {etapas.map((x, i) => (
            <div key={i} className="oj-wf-etapa">
              <input className="k-input" value={x.titulo} onChange={(e) => mudar(i, { titulo: e.target.value })} placeholder={`Tarefa ${i + 1}`} aria-label={`Título da tarefa ${i + 1}`} />
              <span className="oj-wf-dias"><input className="k-input k-mono" inputMode="numeric" value={String(x.dias)} onChange={(e) => mudar(i, { dias: Number(e.target.value.replace(/\D/g, '').slice(0, 4)) || 0 })} aria-label={`Prazo em dias da tarefa ${i + 1}`} /><small>dias</small></span>
              <select value={x.dias_uteis ? 'uteis' : 'corridos'} onChange={(e) => mudar(i, { dias_uteis: e.target.value === 'uteis' })} aria-label={`Contagem da tarefa ${i + 1}`}>
                <option value="uteis">úteis</option><option value="corridos">corridos</option>
              </select>
              <span className="oj-wf-acoes">
                <button type="button" className="oj-copiar" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir"><ArrowUp className="w-3.5 h-3.5" /></button>
                <button type="button" className="oj-copiar" onClick={() => mover(i, 1)} disabled={i === etapas.length - 1} aria-label="Descer"><ArrowDown className="w-3.5 h-3.5" /></button>
                <button type="button" className="oj-copiar" onClick={() => setEtapas((l) => (l.length > 1 ? l.filter((_, j) => j !== i) : [etapaNova()]))} aria-label="Tirar"><Trash2 className="w-3.5 h-3.5" /></button>
              </span>
            </div>
          ))}
          <button type="button" className="sl-btn-claro w-fit" onClick={() => setEtapas((l) => [...l, etapaNova()])}><Plus className="w-3.5 h-3.5" /> Tarefa</button>
        </div>
        <div className="k-form k-form-2">
          <Campo rotulo="Honorários da rotina (opcional)"><input className="k-input oj-mono" inputMode="decimal" placeholder="0,00" value={honValor} onChange={(e) => setHonValor(e.target.value)} /></Campo>
          <Campo rotulo="Parcelas"><input className="k-input k-mono" inputMode="numeric" value={honParcelas} onChange={(e) => setHonParcelas(e.target.value.replace(/\D/g, '').slice(0, 3))} disabled={!honValor.trim()} /></Campo>
        </div>
        {honValor.trim() && <Campo rotulo="Descrição do contrato"><input className="k-input" value={honDesc} onChange={(e) => setHonDesc(e.target.value)} placeholder="Ex.: Honorários iniciais" /></Campo>}
        {erro && <div className="k-modal-erro">{erro}</div>}
        <div className="k-modal-rodape">
          {id && <button type="button" className="sl-btn-claro mr-auto" onClick={() => void apagar()} disabled={salvando}><Trash2 className="w-3.5 h-3.5" /> Apagar</button>}
          <button type="button" className="sl-btn-claro border border-[var(--sl-linha)]" onClick={onFechar}>Cancelar</button>
          <button type="submit" className="sl-btn-escuro" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </form>
    </Modal>
  );
}

function AplicarWorkflow({ workflow: w, onFechar, onAplicado }: { workflow: Workflow; onFechar: () => void; onAplicado: (msg: string) => void | Promise<void> }) {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [equipe, setEquipe] = useState<MembroEquipe[]>([]);
  const [cliente, setCliente] = useState('');
  const [processos, setProcessos] = useState<Array<{ id: number; numero_cnj: string }>>([]);
  const [processo, setProcesso] = useState('');
  const [responsavel, setResponsavel] = useState('');
  const [inicio, setInicio] = useState(hojeIso());
  const [comHonorario, setComHonorario] = useState(true);
  const [previa, setPrevia] = useState<Array<{ titulo: string; vencimento: string }>>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    clientesApi.listar('', 'ativos', 500).then((r) => setClientes(r.clientes)).catch(() => null);
    equipeApi.listar().then((r) => setEquipe(r.equipe)).catch(() => null);
  }, []);
  useEffect(() => {
    setProcesso(''); setProcessos([]);
    if (cliente) clientesApi.ficha(Number(cliente)).then((f) => setProcessos(f.processos.filter((p) => !p.arquivado).map((p) => ({ id: p.id, numero_cnj: p.numero_cnj })))).catch(() => null);
  }, [cliente]);
  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio)) return;
    workflowsApi.previa(w.id, inicio).then((r) => setPrevia(r.etapas)).catch(() => setPrevia([]));
  }, [w.id, inicio]);
  const opcoesCliente = useMemo(() => clientes.map((c) => ({ id: c.id, nome: c.nome, documento: c.cpf_cnpj })), [clientes]);

  async function aplicar() {
    setOcupado(true); setErro(null);
    try {
      const r = await workflowsApi.aplicar(w.id, {
        inicio, cliente_id: cliente ? Number(cliente) : null, processo_id: processo ? Number(processo) : null,
        responsavel_id: responsavel ? Number(responsavel) : null, criar_honorario: comHonorario,
      });
      await onAplicado(r.aviso || `${r.tarefas.length} ${r.tarefas.length === 1 ? 'tarefa criada' : 'tarefas criadas'} no Quadro${r.honorario_id ? ', com o contrato de honorários' : ''}.`);
    } catch (e) { setErro(erroMsg(e, 'Não foi possível aplicar.')); setOcupado(false); }
  }

  return (
    <Modal titulo={`Aplicar: ${w.nome}`} sub="Escolha para quem e a partir de quando. Cliente e processo são opcionais." onFechar={onFechar} largura={680}>
      <div className="k-form">
        <div className="k-form k-form-2">
          <Campo rotulo="Cliente"><SeletorCliente clientes={opcoesCliente} valor={cliente} onChange={setCliente} vazio="Sem cliente" largo /></Campo>
          <Campo rotulo="Processo">
            <select value={processo} onChange={(e) => setProcesso(e.target.value)} disabled={!processos.length}>
              <option value="">{cliente ? (processos.length ? 'Sem processo' : 'Cliente sem processo ativo') : 'Escolha o cliente antes'}</option>
              {processos.map((p) => <option key={p.id} value={p.id}>{p.numero_cnj}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Começa em"><input className="k-input" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></Campo>
          <Campo rotulo="Responsável">
            <select value={responsavel} onChange={(e) => setResponsavel(e.target.value)}>
              <option value="">Eu</option>
              {equipe.filter((p) => p.ativo !== false).map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          </Campo>
        </div>
        <div className="oj-wf-previa">
          {previa.map((p, i) => (
            <div key={i}><time className="oj-mono">{dataBr(p.vencimento)}</time><span>{p.titulo}</span></div>
          ))}
        </div>
        {!!w.honorario_centavos && (
          <label className="flex items-center gap-2 text-[13.5px]">
            <input type="checkbox" checked={comHonorario} onChange={(e) => setComHonorario(e.target.checked)} disabled={!cliente} />
            Lançar o contrato de honorários ({reais(w.honorario_centavos)}{w.honorario_parcelas > 1 ? ` em ${w.honorario_parcelas}x` : ''}){!cliente ? ': escolha um cliente' : ''}
          </label>
        )}
        {erro && <div className="k-modal-erro">{erro}</div>}
        <div className="k-modal-rodape">
          <button type="button" className="sl-btn-claro border border-[var(--sl-linha)]" onClick={onFechar}>Cancelar</button>
          <button type="button" className="sl-btn-escuro" disabled={ocupado || !previa.length} onClick={() => void aplicar()}>{ocupado ? 'Aplicando…' : `Criar ${previa.length} ${previa.length === 1 ? 'tarefa' : 'tarefas'}`}</button>
        </div>
      </div>
    </Modal>
  );
}
