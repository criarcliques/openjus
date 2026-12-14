// Notas de um cliente, processo ou tarefa. Digitar "@" abre a lista da equipe; quem for mencionado recebe o aviso no
// sino em poucos segundos, sem recarregar a página.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AtSign, MessageSquareText, Send, Trash2 } from 'lucide-react';
import { equipeApi, ErroApi, type MembroEquipe } from '../lib/api';
import { notasApi, type Nota } from '../lib/api-openjus';
import { Grupo } from '../ui/kit';

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** texto com as menções em destaque (@Nome de alguém da equipe) */
function TextoDaNota({ texto, nomes }: { texto: string; nomes: string[] }) {
  if (!nomes.length) return <>{texto}</>;
  const esc = nomes.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length);
  const partes = texto.split(new RegExp(`(@(?:${esc.join('|')}))`, 'g'));
  return <>{partes.map((p, i) => (p.startsWith('@') && nomes.includes(p.slice(1)) ? <mark key={i} className="oj-nota-mencao">{p}</mark> : p))}</>;
}

export function Notas({ entidade, id, usuarioId, podeApagarTodas = false, semMoldura = false }: {
  entidade: 'cliente' | 'processo' | 'tarefa'; id: number; usuarioId: number; podeApagarTodas?: boolean; semMoldura?: boolean;
}) {
  const [notas, setNotas] = useState<Nota[] | null>(null);
  const [equipe, setEquipe] = useState<MembroEquipe[]>([]);
  const [texto, setTexto] = useState('');
  const [mencionados, setMencionados] = useState<MembroEquipe[]>([]);
  const [sugestao, setSugestao] = useState<{ inicio: number; termo: string; i: number } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);

  const carregar = useCallback(() => { notasApi.listar(entidade, id).then((r) => setNotas(r.notas)).catch(() => setNotas([])); }, [entidade, id]);
  useEffect(() => { carregar(); equipeApi.listar().then((r) => setEquipe(r.equipe.filter((p) => p.id !== usuarioId))).catch(() => null); }, [carregar, usuarioId]);

  const opcoes = useMemo(() => {
    if (!sugestao) return [];
    const t = semAcento(sugestao.termo);
    return equipe.filter((p) => !t || semAcento(p.nome).includes(t)).slice(0, 6);
  }, [sugestao, equipe]);

  function aoDigitar(v: string, cursor: number) {
    setTexto(v);
    // "@" seguido de letras até o cursor abre a lista
    const antes = v.slice(0, cursor);
    const m = /(^|\s)@([\p{L}]{0,30})$/u.exec(antes);
    setSugestao(m ? { inicio: cursor - m[2].length - 1, termo: m[2], i: 0 } : null);
  }
  function escolher(p: MembroEquipe) {
    if (!sugestao) return;
    const nome = p.nome.split(' ')[0];
    const fim = sugestao.inicio + 1 + sugestao.termo.length;
    const novo = `${texto.slice(0, sugestao.inicio)}@${nome} ${texto.slice(fim)}`;
    setTexto(novo);
    setMencionados((l) => (l.some((x) => x.id === p.id) ? l : [...l, p]));
    setSugestao(null);
    window.requestAnimationFrame(() => { const pos = sugestao.inicio + nome.length + 2; campo.current?.focus(); campo.current?.setSelectionRange(pos, pos); });
  }
  function teclas(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (sugestao && opcoes.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setSugestao({ ...sugestao, i: (sugestao.i + (e.key === 'ArrowDown' ? 1 : opcoes.length - 1)) % opcoes.length }); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); escolher(opcoes[sugestao.i]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setSugestao(null); return; }
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void enviar(); }
  }
  async function enviar(e?: FormEvent) {
    e?.preventDefault();
    if (!texto.trim() || enviando) return;
    setEnviando(true); setErro(null);
    // só vale a menção cujo @Nome continua no texto
    const ids = mencionados.filter((p) => texto.includes(`@${p.nome.split(' ')[0]}`)).map((p) => p.id);
    try { await notasApi.criar(entidade, id, texto.trim(), ids); setTexto(''); setMencionados([]); carregar(); } catch (err) { setErro(err instanceof ErroApi ? err.message : 'Não foi possível salvar a nota.'); } finally { setEnviando(false); }
  }
  async function apagar(n: Nota) {
    try { await notasApi.apagar(n.id); carregar(); } catch (err) { setErro(err instanceof ErroApi ? err.message : 'Não foi possível apagar.'); }
  }

  const corpo = (
    <div className={semMoldura ? 'oj-notas' : 'k-lista py-4 oj-notas'}>
      <form onSubmit={enviar} className="oj-notas-form">
        <textarea ref={campo} className="k-textarea" rows={2} value={texto} maxLength={4000} placeholder="Escreva uma nota. Use @ para chamar um colega."
          onChange={(e) => aoDigitar(e.target.value, e.target.selectionStart ?? e.target.value.length)} onKeyDown={teclas} onBlur={() => window.setTimeout(() => setSugestao(null), 150)} aria-label="Nova nota" />
        {sugestao && opcoes.length > 0 && (
          <ul className="oj-notas-sugestoes" role="listbox" aria-label="Mencionar">
            {opcoes.map((p, i) => (
              <li key={p.id} role="option" aria-selected={i === sugestao.i}>
                <button type="button" data-ativo={i === sugestao.i} onMouseDown={(ev) => { ev.preventDefault(); escolher(p); }}><AtSign className="w-3.5 h-3.5" />{p.nome}<small>{p.papel_rotulo}</small></button>
              </li>
            ))}
          </ul>
        )}
        <div className="oj-notas-rodape">
          <span className="k-suave">{mencionados.filter((p) => texto.includes(`@${p.nome.split(' ')[0]}`)).length > 0 ? `Vai avisar: ${mencionados.filter((p) => texto.includes(`@${p.nome.split(' ')[0]}`)).map((p) => p.nome.split(' ')[0]).join(', ')}` : 'Ctrl + Enter envia'}</span>
          <button type="submit" className="sl-btn-escuro sl-btn-mini" disabled={!texto.trim() || enviando}><Send className="w-3.5 h-3.5" /> Anotar</button>
        </div>
      </form>
      {erro && <div className="k-modal-erro">{erro}</div>}
      {notas && notas.length > 0 && (
        <ul className="oj-notas-lista">
          {notas.map((n) => (
            <li key={n.id}>
              <div className="oj-notas-cab"><b>{n.autor_nome}</b><time>{quando(n.criado_em)}</time>
                {(n.autor_id === usuarioId || podeApagarTodas) && <button type="button" className="oj-copiar" onClick={() => void apagar(n)} aria-label="Apagar a nota"><Trash2 className="w-3.5 h-3.5" /></button>}
              </div>
              <p><TextoDaNota texto={n.texto} nomes={n.mencoes.map((m) => (m.nome || '').split(' ')[0]).filter(Boolean)} /></p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return semMoldura ? corpo : <Grupo icone={MessageSquareText} titulo="Notas">{corpo}</Grupo>;
}
