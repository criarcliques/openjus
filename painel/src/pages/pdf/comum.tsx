// Peças que as Ferramentas de PDF dividem: soltar arquivo, lista com miniatura e ordem, andamento e resultado.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Download, FileText, ImageIcon, Lock, ShieldCheck, Upload, X } from 'lucide-react';
import { Botao } from '../../ui/kit';
import { ErroApi } from '../../lib/api';
import { ErroPdf, tamanhoLegivel } from '../../lib/pdf/motor';
import { baixar, ehImagem, ehPdf, lerArquivo, miniaturaDoArquivo, prepararImagem } from '../../lib/pdf/leitor';
import { montarZip } from '../../lib/pdf/zip';
import type { ImagemEntrada } from '../../lib/pdf/motor';
import '../../ui/pdf.css';

export const MAX_ARQUIVO = 200 * 1024 * 1024; // o trabalho é na memória da aba: acima disso o navegador costuma travar
export const plural = (n: number, um: string, varios: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? um : varios}`;

// ---------------------------------------------------------------- arquivos escolhidos ----------------------------------------------------------------

export interface Item {
  id: string;
  nome: string;
  bytes: Uint8Array;
  tamanho: number;
  paginas?: number;
  mini?: string;
  /** só em imagens: o JPEG já na orientação certa */
  imagem?: ImagemEntrada;
  erro?: string;
  /** abriu, mas tem senha de abertura */
  comSenha?: boolean;
}

let serie = 0;
/** Lista de arquivos de uma ferramenta. As miniaturas e a contagem de páginas chegam depois, sem travar a tela. */
export function useItens(tipo: 'pdf' | 'imagem', multiplo = true) {
  const [itens, setItens] = useState<Item[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const vivo = useRef(true);
  useEffect(() => () => { vivo.current = false; }, []);

  const adicionar = useCallback(async (arquivos: FileList | File[] | null | undefined) => {
    const lista = Array.from(arquivos || []);
    if (!lista.length) return;
    const serve = tipo === 'pdf' ? ehPdf : ehImagem;
    const aceitos = lista.filter((f) => serve(f) && f.size <= MAX_ARQUIVO && f.size > 0);
    const recusados = lista.length - aceitos.length;
    setAviso(recusados ? `${plural(recusados, 'arquivo ficou', 'arquivos ficaram')} de fora: aqui entra só ${tipo === 'pdf' ? 'PDF' : 'imagem (JPG, PNG ou WEBP)'} de até ${tamanhoLegivel(MAX_ARQUIVO)}.` : null);
    for (const f of multiplo ? aceitos : aceitos.slice(0, 1)) {
      serie += 1;
      const id = `a${serie}`;
      const bytes = await lerArquivo(f);
      const novo: Item = { id, nome: f.name, bytes, tamanho: bytes.length };
      setItens((atual) => (multiplo ? [...atual, novo] : [novo]));
      const completar = (extra: Partial<Item>) => { if (vivo.current) setItens((atual) => atual.map((i) => (i.id === id ? { ...i, ...extra } : i))); };
      if (tipo === 'pdf') {
        void miniaturaDoArquivo(bytes).then((m) => completar({ mini: m.url, paginas: m.paginas }))
          .catch((e) => completar(e instanceof ErroPdf && e.codigo === 'senha' ? { comSenha: true } : { erro: e instanceof ErroPdf ? e.message : 'Não consegui ler este arquivo.' }));
      } else {
        void prepararImagem(f).then(({ previa, ...imagem }) => completar({ mini: previa, imagem })).catch((e) => completar({ erro: e instanceof ErroPdf ? e.message : 'Não consegui abrir esta imagem.' }));
      }
    }
  }, [tipo, multiplo]);

  const remover = useCallback((id: string) => setItens((a) => a.filter((i) => i.id !== id)), []);
  const mover = useCallback((de: number, para: number) => setItens((a) => {
    if (para < 0 || para >= a.length || de === para) return a;
    const b = [...a]; const [x] = b.splice(de, 1); b.splice(para, 0, x); return b;
  }), []);
  const renomear = useCallback((id: string, nome: string) => setItens((a) => a.map((i) => (i.id === id ? { ...i, nome } : i))), []);
  const limpar = useCallback(() => { setItens([]); setAviso(null); }, []);
  return { itens, aviso, adicionar, remover, mover, renomear, limpar };
}

export function Soltar({ tipo, multiplo = true, compacto, onArquivos, children }: {
  tipo: 'pdf' | 'imagem'; multiplo?: boolean; compacto?: boolean; onArquivos: (f: FileList | null) => void; children?: ReactNode;
}) {
  const [sobre, setSobre] = useState(false);
  const I = tipo === 'pdf' ? Upload : ImageIcon;
  const oQue = tipo === 'pdf' ? (multiplo ? 'os PDFs' : 'o PDF') : 'as imagens';
  return (
    <label className="pf-soltar" data-sobre={sobre} data-compacto={compacto}
      onDragOver={(e) => { e.preventDefault(); setSobre(true); }} onDragLeave={() => setSobre(false)}
      onDrop={(e) => { e.preventDefault(); setSobre(false); onArquivos(e.dataTransfer.files); }}>
      <I className={compacto ? 'w-4 h-4' : 'w-7 h-7'} strokeWidth={1.6} />
      <b>{compacto ? `Adicionar ${tipo === 'pdf' ? 'PDF' : 'imagens'}` : `Escolha ou solte ${oQue} aqui`}</b>
      {!compacto && <span>{children || (tipo === 'pdf' ? 'O arquivo é aberto só no seu navegador.' : 'JPG, PNG ou WEBP. Foto de celular já entra na posição certa.')}</span>}
      <input type="file" className="sr-only" multiple={multiplo} accept={tipo === 'pdf' ? 'application/pdf,.pdf' : 'image/png,image/jpeg,image/webp,image/bmp,image/gif'}
        onChange={(e) => { onArquivos(e.target.files); e.target.value = ''; }} />
    </label>
  );
}

export function Lista({ itens, onMover, onRemover, onRenomear, extra }: {
  itens: Item[]; onMover?: (de: number, para: number) => void; onRemover: (id: string) => void; onRenomear?: (id: string, nome: string) => void;
  extra?: (i: Item) => ReactNode;
}) {
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [alvo, setAlvo] = useState<number | null>(null);
  if (!itens.length) return null;
  const ordenavel = !!onMover && itens.length > 1;
  return (
    <ol className="pf-lista">
      {itens.map((i, idx) => (
        <li key={i.id} className="pf-item" draggable={ordenavel} data-arrastando={arrastando === idx} data-alvo={alvo === idx && arrastando !== null && arrastando !== idx} data-erro={!!i.erro}
          onDragStart={(e) => { setArrastando(idx); e.dataTransfer.effectAllowed = 'move'; }}
          onDragOver={(e) => { if (arrastando !== null) { e.preventDefault(); setAlvo(idx); } }}
          onDrop={(e) => { e.preventDefault(); if (arrastando !== null) onMover?.(arrastando, idx); setArrastando(null); setAlvo(null); }}
          onDragEnd={() => { setArrastando(null); setAlvo(null); }}>
          {ordenavel && <span className="pf-ordem">{idx + 1}</span>}
          <span className="pf-mini">{i.mini ? <img src={i.mini} alt="" /> : i.comSenha ? <Lock className="w-4 h-4" /> : <FileText className="w-4 h-4" />}</span>
          <span className="pf-item-texto">
            {onRenomear ? <input value={i.nome} onChange={(e) => onRenomear(i.id, e.target.value)} aria-label="Nome do documento" /> : <b title={i.nome}>{i.nome}</b>}
            {i.erro ? <small data-tom="urgente">{i.erro}</small>
              : <small>{[i.paginas ? plural(i.paginas, 'página', 'páginas') : null, tamanhoLegivel(i.tamanho), i.comSenha ? 'com senha' : null].filter(Boolean).join(' · ')}</small>}
          </span>
          {extra?.(i)}
          {ordenavel && (<>
            <button type="button" className="pf-botao-icone" disabled={idx === 0} onClick={() => onMover?.(idx, idx - 1)} aria-label={`Subir ${i.nome}`}><ArrowUp className="w-4 h-4" /></button>
            <button type="button" className="pf-botao-icone" disabled={idx === itens.length - 1} onClick={() => onMover?.(idx, idx + 1)} aria-label={`Descer ${i.nome}`}><ArrowDown className="w-4 h-4" /></button>
          </>)}
          <button type="button" className="pf-botao-icone" onClick={() => onRemover(i.id)} aria-label={`Tirar ${i.nome}`}><X className="w-4 h-4" /></button>
        </li>
      ))}
    </ol>
  );
}

// ---------------------------------------------------------------- andamento e erro ----------------------------------------------------------------

export interface Andamento { texto: string; feito?: number; total?: number }
/** Roda uma tarefa demorada mostrando andamento; erro vira mensagem (ErroPdf já vem com o texto certo). */
export function useTarefa() {
  const [andamento, setAndamento] = useState<Andamento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const rodar = useCallback(async (inicio: string, fn: (avisar: (texto: string, feito?: number, total?: number) => void) => Promise<void>) => {
    setErro(null); setAndamento({ texto: inicio });
    // dá um quadro para a tela mostrar o andamento antes de o trabalho pesado ocupar a aba
    await new Promise((ok) => setTimeout(ok, 30));
    try { await fn((texto, feito, total) => setAndamento({ texto, feito, total })); }
    catch (e) {
      const esperado = e instanceof ErroPdf || e instanceof ErroApi; // senha errada, intervalo inválido: já tem a mensagem certa
      if (!esperado) console.error(e);
      setErro(esperado ? e.message : 'Não deu certo. O arquivo pode ser grande demais para a memória do navegador ou estar corrompido.');
    } finally { setAndamento(null); }
  }, []);
  return { andamento, ocupado: !!andamento, erro, setErro, rodar };
}

export function BarraAndamento({ a }: { a: Andamento }) {
  const pct = a.total ? Math.round(((a.feito || 0) / a.total) * 100) : null;
  return (
    <div className="pf-andamento" role="status" aria-live="polite">
      <span>{a.texto}{pct !== null && a.total! > 1 ? ` ${pct}%` : ''}</span>
      <div className="pf-barra" data-indefinido={pct === null}><i style={{ width: `${pct ?? 35}%` }} /></div>
    </div>
  );
}

export function Privado({ children }: { children?: ReactNode }) {
  return <p className="pf-privado"><ShieldCheck className="w-4 h-4" strokeWidth={1.8} /><span>{children || 'Seus arquivos não saem do computador: tudo é feito no navegador, nada é enviado nem guardado no servidor.'}</span></p>;
}

// ---------------------------------------------------------------- resultado ----------------------------------------------------------------

export interface Saida { nome: string; bytes: Uint8Array; tipo?: string; nota?: string; tom?: 'ok' | 'alerta'; antes?: number }

export function Resultado({ saidas, nomeZip, titulo, onRecomecar, children }: { saidas: Saida[]; nomeZip: string; titulo?: ReactNode; onRecomecar: () => void; children?: ReactNode }) {
  const total = saidas.reduce((s, x) => s + x.bytes.length, 0);
  const antes = saidas.every((s) => s.antes) ? saidas.reduce((s, x) => s + (x.antes || 0), 0) : 0;
  const economia = antes ? Math.max(0, Math.round((1 - total / antes) * 100)) : 0;
  const tudo = () => (saidas.length === 1 ? baixar(saidas[0].nome, saidas[0].bytes, saidas[0].tipo) : baixar(nomeZip, montarZip(saidas), 'application/zip'));
  return (
    <section className="k-cartao pf-bloco pf-resultado">
      <h2>{titulo || 'Pronto'}</h2>
      <div className="pf-resumo">
        <div><b>{saidas.length}</b><span>{saidas.length === 1 ? 'arquivo' : 'arquivos'}</span></div>
        <div><b>{tamanhoLegivel(total)}</b><span>no total</span></div>
        {antes > 0 && <div data-tom={economia > 0 ? 'ok' : undefined}><b>{economia > 0 ? `−${economia}%` : '0%'}</b><span>{`antes eram ${tamanhoLegivel(antes)}`}</span></div>}
      </div>
      {children}
      <ol className="pf-lista">
        {saidas.map((s, i) => (
          <li key={`${s.nome}-${i}`} className="pf-item">
            <span className="pf-mini">{/\.(jpe?g|png)$/i.test(s.nome) ? <ImageIcon className="w-4 h-4" /> : <FileText className="w-4 h-4" />}</span>
            <span className="pf-item-texto">
              <b title={s.nome}>{s.nome}</b>
              <small>{tamanhoLegivel(s.bytes.length)}{s.antes ? ` (antes ${tamanhoLegivel(s.antes)})` : ''}</small>
              {s.nota && <small data-tom={s.tom === 'alerta' ? 'urgente' : s.tom}>{s.nota}</small>}
            </span>
            {saidas.length > 1 && <button type="button" className="pf-botao-icone" onClick={() => baixar(s.nome, s.bytes, s.tipo)} aria-label={`Baixar ${s.nome}`}><Download className="w-4 h-4" /></button>}
          </li>
        ))}
      </ol>
      <div className="pf-acoes">
        <Botao onClick={onRecomecar}>Fazer outro</Botao>
        <Botao escuro icone={Download} onClick={tudo}>{saidas.length === 1 ? 'Baixar' : `Baixar tudo (.zip)`}</Botao>
      </div>
    </section>
  );
}

/** opções em cartão (uma escolhida), com explicação embaixo de cada nome */
export function Opcoes<T extends string>({ opcoes, valor, onChange, rotulo }: { opcoes: Array<{ id: T; nome: string; ajuda: string }>; valor: T; onChange: (v: T) => void; rotulo: string }) {
  return (
    <div className="pf-opcoes" role="radiogroup" aria-label={rotulo}>
      {opcoes.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={valor === o.id} className="pf-opcao" data-ativo={valor === o.id} onClick={() => onChange(o.id)}>
          <i aria-hidden="true" /><span><b>{o.nome}</b><small>{o.ajuda}</small></span>
        </button>
      ))}
    </div>
  );
}

export function Marcar({ marcado, onChange, children, ajuda }: { marcado: boolean; onChange: (v: boolean) => void; children: ReactNode; ajuda?: ReactNode }) {
  return <label className="pf-chave"><input type="checkbox" checked={marcado} onChange={(e) => onChange(e.target.checked)} /><span>{children}{ajuda && <small>{ajuda}</small>}</span></label>;
}

/** número em MB digitado com vírgula ou ponto → bytes (0 se vazio ou inválido) */
export const mbParaBytes = (texto: string) => { const n = Number(String(texto).replace(',', '.')); return Number.isFinite(n) && n > 0 ? Math.round(n * 1024 * 1024) : 0; };
