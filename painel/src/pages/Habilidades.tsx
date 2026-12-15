// HABILIDADES DO ESCRITÓRIO — o escritório escreve uma vez como faz cada tarefa e a IA segue essas instruções para toda
// a equipe (assistente do processo).
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Pencil, Plus, Trash2 } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { habilidadesApi, type Habilidade } from '../lib/api-openjus';
import { Botao, Campo, Grupo, Migalha, Modal, Pagina, Pilula, Topo, Vazio } from '../ui/kit';
import { OjHabilidade } from '../ui/icones';

const QUANDO: Record<Habilidade['quando'], string> = { sempre: 'Em todo pedido', resumir: 'Ao resumir', proximos_passos: 'Nos próximos passos', mensagem_cliente: 'Na mensagem ao cliente', peca: 'Na minuta de petição' };
const EXEMPLOS: Array<Omit<Habilidade, 'id'>> = [
  { nome: 'Tom com o cliente', quando: 'mensagem_cliente', ativa: true, instrucoes: 'Trate o cliente por "senhor" ou "senhora". Mensagem de no máximo cinco linhas. Termine com "Equipe [nome do escritório]". Nunca fale em valores.' },
  { nome: 'Como resumimos um processo', quando: 'resumir', ativa: true, instrucoes: 'Comece pela fase atual em uma frase. Depois, o último ato e a data. Por fim, o que depende do escritório e o que depende do juízo.' },
  { nome: 'Padrão das nossas petições', quando: 'peca', ativa: true, instrucoes: 'Parágrafos curtos e numerados. Pedidos em lista, do principal para os subsidiários. Feche com "Termos em que, pede deferimento."' },
];
const msg = (e: unknown, p: string) => (e instanceof ErroApi ? e.message : p);

export function PaginaHabilidades({ sessao }: { sessao: SessaoRito }) {
  const advogado = sessao.permissoes.advogado;
  const [lista, setLista] = useState<Habilidade[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [form, setForm] = useState<Habilidade | Omit<Habilidade, 'id'> | null>(null);
  const carregar = useCallback(async () => { try { setLista((await habilidadesApi.listar()).habilidades); setErro(null); } catch (e) { setErro(msg(e, 'Não foi possível carregar as habilidades.')); } }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  return (
    <Pagina>
      <Topo linha={<Migalha para="configuracoes" rotulo="Configurações" />} titulo="Habilidades do escritório"
        sub="Escreva uma vez como o seu escritório faz cada tarefa. O assistente do processo e o OpenJus IA seguem essas instruções para toda a equipe."
        acoes={advogado ? <Botao escuro icone={Plus} onClick={() => setForm({ nome: '', quando: 'sempre', instrucoes: '', ativa: true })}>Nova habilidade</Botao> : undefined} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      {lista && lista.length === 0 && (
        <Grupo icone={OjHabilidade} titulo="Comece por um exemplo">
          <div className="oj-wf-exemplos">
            {EXEMPLOS.map((ex) => (
              <button key={ex.nome} type="button" className="oj-wf-exemplo" disabled={!advogado} onClick={() => setForm(ex)}>
                <b>{ex.nome}</b><span>{ex.instrucoes}</span><small>{QUANDO[ex.quando]}</small>
              </button>
            ))}
          </div>
          {!advogado && <p className="mt-3 text-[13px] k-suave">Só advogado cria ou altera habilidades.</p>}
        </Grupo>
      )}
      {lista && lista.length > 0 && (
        <Grupo icone={OjHabilidade} titulo="Instruções em uso">
          <div className="k-lista">
            {lista.map((h) => (
              <div key={h.id} className="k-linha">
                <span className="k-linha-corpo"><b>{h.nome}</b><small>{h.instrucoes}</small></span>
                <Pilula semPonto tom="suave">{QUANDO[h.quando]}</Pilula>
                {!h.ativa && <Pilula tom="alerta">Desligada</Pilula>}
                {advogado && <button type="button" className="oj-copiar" onClick={() => setForm(h)} aria-label={`Editar ${h.nome}`}><Pencil className="w-3.5 h-3.5" /></button>}
              </div>
            ))}
          </div>
        </Grupo>
      )}
      {!lista && !erro && <Vazio titulo="Carregando…" />}
      {form && <FormHabilidade inicial={form} onFechar={() => setForm(null)} onSalvo={async () => { setForm(null); await carregar(); }} />}
    </Pagina>
  );
}

function FormHabilidade({ inicial, onFechar, onSalvo }: { inicial: Habilidade | Omit<Habilidade, 'id'>; onFechar: () => void; onSalvo: () => void | Promise<void> }) {
  const id = 'id' in inicial ? inicial.id : null;
  const [nome, setNome] = useState(inicial.nome);
  const [quando, setQuando] = useState(inicial.quando);
  const [instrucoes, setInstrucoes] = useState(inicial.instrucoes);
  const [quandoUsar, setQuandoUsar] = useState(inicial.quando_usar || '');
  const [ativa, setAtiva] = useState(inicial.ativa);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!nome.trim() || !instrucoes.trim()) return setErro('Preencha o nome e as instruções.');
    setOcupado(true); setErro(null);
    const d = { nome: nome.trim(), quando, instrucoes: instrucoes.trim(), ativa, quando_usar: quandoUsar.trim() };
    try { if (id) await habilidadesApi.salvar(id, d); else await habilidadesApi.criar(d); await onSalvo(); } catch (err) { setErro(msg(err, 'Não foi possível salvar.')); setOcupado(false); }
  }
  async function apagar() {
    if (!id) return;
    setOcupado(true);
    try { await habilidadesApi.apagar(id); await onSalvo(); } catch (err) { setErro(msg(err, 'Não foi possível apagar.')); setOcupado(false); }
  }
  return (
    <Modal titulo={id ? 'Editar habilidade' : 'Nova habilidade'} sub="Escreva como você explicaria a um colega novo. Seja específico." onFechar={onFechar} largura={640}>
      <form onSubmit={salvar} className="k-form">
        <div className="k-form k-form-2">
          <Campo rotulo="Nome"><input className="k-input" value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} autoFocus /></Campo>
          <Campo rotulo="No assistente do processo"><select value={quando} onChange={(e) => setQuando(e.target.value as Habilidade['quando'])}>{Object.entries(QUANDO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Campo>
        </div>
        <Campo rotulo="Instruções"><textarea className="k-textarea" rows={7} value={instrucoes} maxLength={25000} onChange={(e) => setInstrucoes(e.target.value)} /></Campo>
        <Campo rotulo="No OpenJus IA (chat), usar quando">
          <input className="k-input" value={quandoUsar} maxLength={400} placeholder="Ex.: quando pedirem mensagem de cobrança de honorários. Em branco, o chat não usa." onChange={(e) => setQuandoUsar(e.target.value)} />
        </Campo>
        <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" checked={ativa} onChange={(e) => setAtiva(e.target.checked)} /> Em uso</label>
        <div className="oj-nota">As instruções mudam o jeito de escrever, não os fatos: o assistente continua usando só o que está no processo.</div>
        {erro && <div className="k-modal-erro">{erro}</div>}
        <div className="k-modal-rodape">
          {id && <button type="button" className="sl-btn-claro mr-auto" onClick={() => void apagar()} disabled={ocupado}><Trash2 className="w-3.5 h-3.5" /> Apagar</button>}
          <button type="button" className="sl-btn-claro border border-[var(--sl-linha)]" onClick={onFechar}>Cancelar</button>
          <button type="submit" className="sl-btn-escuro" disabled={ocupado}>{ocupado ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </form>
    </Modal>
  );
}
