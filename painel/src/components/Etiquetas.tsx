// Etiquetas (com cor) de um cliente, processo, tarefa ou contrato, e os campos personalizados de cliente e processo.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Plus, Settings2, Tag, Trash2, X } from 'lucide-react';
import { ErroApi } from '../lib/api';
import { camposApi, etiquetasApi, type CampoPersonalizado, type CorEtiqueta, type EntidadeEtiqueta, type Etiqueta } from '../lib/api-openjus';
import { Campo, dataBr, Grupo, Modal } from '../ui/kit';

const CORES: CorEtiqueta[] = ['grafite', 'ambar', 'verde', 'azul', 'vermelho', 'areia'];
const msg = (e: unknown, p: string) => (e instanceof ErroApi ? e.message : p);

export function ChipEtiqueta({ e, onTirar }: { e: Etiqueta; onTirar?: () => void }) {
  return (
    <span className="oj-etiqueta" data-cor={e.cor}>
      {e.nome}
      {onTirar && <button type="button" onClick={onTirar} aria-label={`Tirar a etiqueta ${e.nome}`}><X className="w-3 h-3" /></button>}
    </span>
  );
}

/** As etiquetas do item, com "+" para escolher entre as do escritório ou criar uma nova. */
export function EtiquetasDoItem({ entidade, id, podeEditar = true }: { entidade: EntidadeEtiqueta; id: number; podeEditar?: boolean }) {
  const [minhas, setMinhas] = useState<Etiqueta[]>([]);
  const [todas, setTodas] = useState<Etiqueta[]>([]);
  const [aberto, setAberto] = useState(false);
  const [nova, setNova] = useState('');
  const [cor, setCor] = useState<CorEtiqueta>('ambar');
  const [erro, setErro] = useState<string | null>(null);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => { etiquetasApi.de(entidade, id).then((r) => setMinhas(r.etiquetas)).catch(() => setMinhas([])); }, [entidade, id]);
  useEffect(() => {
    if (!aberto) return undefined;
    etiquetasApi.listar().then((r) => setTodas(r.etiquetas)).catch(() => null);
    const fora = (ev: MouseEvent) => { if (!caixa.current?.contains(ev.target as Node)) setAberto(false); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fora); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);

  async function definir(lista: Etiqueta[]) {
    const antes = minhas;
    setMinhas(lista); setErro(null);
    try { await etiquetasApi.definir(entidade, id, lista.map((e) => e.id)); } catch (e) { setMinhas(antes); setErro(msg(e, 'Não foi possível salvar as etiquetas.')); }
  }
  const alternar = (e: Etiqueta) => void definir(minhas.some((x) => x.id === e.id) ? minhas.filter((x) => x.id !== e.id) : [...minhas, e].sort((a, b) => a.nome.localeCompare(b.nome)));
  async function criar(ev: FormEvent) {
    ev.preventDefault();
    if (!nova.trim()) return;
    try {
      const r = await etiquetasApi.criar(nova.trim(), cor);
      setNova('');
      setTodas((t) => (t.some((x) => x.id === r.etiqueta.id) ? t : [...t, r.etiqueta].sort((a, b) => a.nome.localeCompare(b.nome))));
      if (!minhas.some((x) => x.id === r.etiqueta.id)) await definir([...minhas, r.etiqueta].sort((a, b) => a.nome.localeCompare(b.nome)));
    } catch (e) { setErro(msg(e, 'Não foi possível criar a etiqueta.')); }
  }

  if (!podeEditar && !minhas.length) return null;
  return (
    <div className="oj-etiquetas" ref={caixa}>
      {minhas.map((e) => <ChipEtiqueta key={e.id} e={e} onTirar={podeEditar ? () => alternar(e) : undefined} />)}
      {podeEditar && (
        <button type="button" className="oj-etiqueta-mais" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>
          <Tag className="w-3 h-3" /> {minhas.length ? 'Etiquetas' : 'Etiquetar'}
        </button>
      )}
      {aberto && (
        <div className="oj-etiqueta-menu" role="dialog" aria-label="Etiquetas">
          {todas.length > 0 && (
            <ul>
              {todas.map((e) => {
                const tem = minhas.some((x) => x.id === e.id);
                return (
                  <li key={e.id}>
                    <button type="button" onClick={() => alternar(e)} aria-pressed={tem}>
                      <ChipEtiqueta e={e} />{tem && <Check className="w-3.5 h-3.5 ml-auto" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <form onSubmit={criar}>
            <input className="k-input" value={nova} maxLength={40} onChange={(e) => setNova(e.target.value)} placeholder="Nova etiqueta" aria-label="Nome da nova etiqueta" />
            <div className="oj-etiqueta-cores">
              {CORES.map((c) => <button key={c} type="button" data-cor={c} data-ativa={cor === c} onClick={() => setCor(c)} aria-label={`Cor ${c}`} aria-pressed={cor === c} />)}
              <button type="submit" className="sl-btn-escuro sl-btn-mini ml-auto" disabled={!nova.trim()}><Plus className="w-3 h-3" /> Criar</button>
            </div>
          </form>
          {erro && <p className="oj-etiqueta-erro">{erro}</p>}
        </div>
      )}
    </div>
  );
}

/** Filtro por etiqueta acima de uma lista. Carrega as etiquetas e o mapa item → etiquetas do tipo. */
export function useFiltroEtiquetas(entidade: EntidadeEtiqueta, versao: unknown = null) {
  const [etiquetas, setEtiquetas] = useState<Etiqueta[]>([]);
  const [mapa, setMapa] = useState<Record<string, number[]>>({});
  const [ativa, setAtiva] = useState<number | null>(null);
  useEffect(() => {
    etiquetasApi.listar().then((r) => setEtiquetas(r.etiquetas)).catch(() => setEtiquetas([]));
    etiquetasApi.mapa(entidade).then((r) => setMapa(r.itens)).catch(() => setMapa({}));
  }, [entidade, versao]);
  const usadas = etiquetas.filter((e) => Object.values(mapa).some((ids) => ids.includes(e.id)));
  const passa = useCallback((id: number) => ativa === null || (mapa[id] || []).includes(ativa), [ativa, mapa]);
  const doItem = useCallback((id: number) => (mapa[id] || []).map((x) => etiquetas.find((e) => e.id === x)).filter((e): e is Etiqueta => !!e), [mapa, etiquetas]);
  return { usadas, ativa, setAtiva, passa, doItem };
}

export function FiltroEtiquetas({ usadas, ativa, onMudar }: { usadas: Etiqueta[]; ativa: number | null; onMudar: (id: number | null) => void }) {
  if (!usadas.length) return null;
  return (
    <div className="oj-etiquetas oj-etiquetas-filtro" role="group" aria-label="Filtrar por etiqueta">
      {usadas.map((e) => (
        <button key={e.id} type="button" className="oj-etiqueta" data-cor={e.cor} data-ativa={ativa === e.id} data-apagada={ativa !== null && ativa !== e.id} aria-pressed={ativa === e.id} onClick={() => onMudar(ativa === e.id ? null : e.id)}>{e.nome}</button>
      ))}
    </div>
  );
}

/** Cartão com os campos personalizados do cliente ou do processo. Quem é dono também cria e tira campos aqui. */
export function CamposDoItem({ entidade, id, podeEditar, podeGerir }: { entidade: 'cliente' | 'processo'; id: number; podeEditar: boolean; podeGerir: boolean }) {
  const [campos, setCampos] = useState<CampoPersonalizado[] | null>(null);
  const [valores, setValores] = useState<Record<number, string>>({});
  const [sujo, setSujo] = useState(false);
  const [gerindo, setGerindo] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const carregar = useCallback(async () => {
    try {
      const r = await camposApi.valores(entidade, id);
      setCampos(r.campos); setValores(Object.fromEntries(r.campos.map((c) => [c.id, c.valor || '']))); setSujo(false);
    } catch { setCampos([]); }
  }, [entidade, id]);
  useEffect(() => { void carregar(); }, [carregar]);

  async function salvar() {
    setAviso(null);
    try { await camposApi.salvar(entidade, id, valores); setSujo(false); setAviso('Salvo.'); window.setTimeout(() => setAviso(null), 1800); } catch (e) { setAviso(msg(e, 'Não foi possível salvar.')); }
  }
  if (campos === null || (!campos.length && !podeGerir)) return null;
  const mudar = (cid: number, v: string) => { setValores((a) => ({ ...a, [cid]: v })); setSujo(true); };
  return (
    <Grupo icone={Settings2} titulo="Campos do escritório" extra={podeGerir ? <button type="button" className="sl-btn-claro" onClick={() => setGerindo(true)}>Gerenciar</button> : undefined}>
      <div className="k-lista py-4">
        {campos.length === 0 && <p className="text-[13px] k-suave">Crie os campos que o escritório controla, como número do benefício, data da perícia ou fase interna. Eles aparecem em todos os {entidade === 'cliente' ? 'clientes' : 'processos'}.</p>}
        {campos.length > 0 && (
          <div className="k-form">
            {campos.map((c) => (
              <Campo key={c.id} rotulo={c.nome}>
                {!podeEditar ? <span className="text-[13.5px]">{c.tipo === 'data' && valores[c.id] ? dataBr(valores[c.id]) : valores[c.id] || '—'}</span>
                  : c.tipo === 'opcao' ? <select value={valores[c.id] || ''} onChange={(e) => mudar(c.id, e.target.value)}><option value="">—</option>{c.opcoes.map((o) => <option key={o} value={o}>{o}</option>)}</select>
                    : <input className="k-input" type={c.tipo === 'data' ? 'date' : 'text'} inputMode={c.tipo === 'numero' ? 'decimal' : undefined} value={valores[c.id] || ''} onChange={(e) => mudar(c.id, e.target.value)} />}
              </Campo>
            ))}
            {podeEditar && <div className="flex items-center gap-3"><button type="button" className="sl-btn-escuro w-fit" disabled={!sujo} onClick={() => void salvar()}>Salvar campos</button>{aviso && <span className="text-[12.5px] k-suave">{aviso}</span>}</div>}
          </div>
        )}
      </div>
      {gerindo && <GerirCampos entidade={entidade} campos={campos} onFechar={() => { setGerindo(false); void carregar(); }} />}
    </Grupo>
  );
}

function GerirCampos({ entidade, campos, onFechar }: { entidade: 'cliente' | 'processo'; campos: CampoPersonalizado[]; onFechar: () => void }) {
  const [lista, setLista] = useState(campos);
  const [nome, setNome] = useState('');
  const [tipo, setTipo] = useState<CampoPersonalizado['tipo']>('texto');
  const [opcoes, setOpcoes] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  async function criar(e: FormEvent) {
    e.preventDefault(); setErro(null);
    try {
      const r = await camposApi.criar({ entidade, nome: nome.trim(), tipo, opcoes: tipo === 'opcao' ? opcoes.split(/[\n,;]/).map((x) => x.trim()).filter(Boolean) : undefined });
      setLista((l) => [...l, r.campo]); setNome(''); setOpcoes('');
    } catch (err) { setErro(msg(err, 'Não foi possível criar o campo.')); }
  }
  async function tirar(c: CampoPersonalizado) {
    try { await camposApi.apagar(c.id); setLista((l) => l.filter((x) => x.id !== c.id)); } catch (err) { setErro(msg(err, 'Não foi possível tirar o campo.')); }
  }
  return (
    <Modal titulo={`Campos de ${entidade === 'cliente' ? 'clientes' : 'processos'}`} sub="Valem para todo o escritório. Tirar um campo não apaga o que já foi preenchido." onFechar={onFechar} largura={560}>
      <div className="k-form">
        {lista.length > 0 && (
          <div className="k-lista">
            {lista.map((c) => (
              <div key={c.id} className="k-linha">
                <span className="k-linha-corpo"><b>{c.nome}</b><small>{{ texto: 'Texto', numero: 'Número', data: 'Data', opcao: `Opções: ${c.opcoes.join(', ')}` }[c.tipo]}</small></span>
                <button type="button" className="oj-copiar" onClick={() => void tirar(c)} aria-label={`Tirar o campo ${c.nome}`}><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </div>
        )}
        <form onSubmit={criar} className="k-form">
          <div className="k-form k-form-2">
            <Campo rotulo="Novo campo"><input className="k-input" value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Número do benefício" /></Campo>
            <Campo rotulo="Tipo"><select value={tipo} onChange={(e) => setTipo(e.target.value as CampoPersonalizado['tipo'])}><option value="texto">Texto</option><option value="numero">Número</option><option value="data">Data</option><option value="opcao">Lista de opções</option></select></Campo>
          </div>
          {tipo === 'opcao' && <Campo rotulo="Opções, separadas por vírgula"><input className="k-input" value={opcoes} onChange={(e) => setOpcoes(e.target.value)} placeholder="Triagem, Em análise, Protocolado" /></Campo>}
          {erro && <div className="k-modal-erro">{erro}</div>}
          <div className="k-modal-rodape">
            <button type="button" className="sl-btn-claro border border-[var(--sl-linha)]" onClick={onFechar}>Fechar</button>
            <button type="submit" className="sl-btn-escuro" disabled={!nome.trim()}><Plus className="w-3.5 h-3.5" /> Criar campo</button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
