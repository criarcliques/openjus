// Arquivos anexados a uma tarefa e o histórico de versões de um arquivo.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, History, Paperclip, Upload } from 'lucide-react';
import { arquivosApi, ErroApi, type DocumentoArquivo } from '../lib/api';
import { dataBr, Modal } from '../ui/kit';

const MAX = 5 * 1024 * 1024;
const kb = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);
export const lerBase64 = (f: File) => new Promise<string>((ok, erro) => {
  const l = new FileReader();
  l.onload = () => ok(String(l.result).replace(/^data:[^;]+;base64,/, ''));
  l.onerror = () => erro(new Error('Não foi possível ler o arquivo.'));
  l.readAsDataURL(f);
});

/** Botão que escolhe um arquivo e envia como nova versão do documento. */
export function NovaVersao({ doc, onEnviado, onErro, className = 'sl-icone-btn k-icone-borda' }: { doc: DocumentoArquivo; onEnviado: () => void | Promise<void>; onErro: (m: string) => void; className?: string }) {
  const entrada = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState(false);
  async function enviar(f: File) {
    if (f.size > MAX) return onErro('O arquivo passa de 5 MB.');
    setOcupado(true);
    try { await arquivosApi.enviar({ versao_de_id: doc.id, titulo: doc.titulo, nome_arquivo: f.name, conteudo_base64: await lerBase64(f) }); await onEnviado(); } catch (e) { onErro(e instanceof ErroApi ? e.message : 'Não foi possível enviar a nova versão.'); } finally { setOcupado(false); }
  }
  return (
    <>
      <button type="button" className={className} title="Enviar nova versão" aria-label={`Enviar nova versão de ${doc.titulo}`} disabled={ocupado} onClick={() => entrada.current?.click()}><Upload className="w-3.5 h-3.5" /></button>
      <input ref={entrada} type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.txt" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void enviar(f); }} />
    </>
  );
}

export function HistoricoVersoes({ doc, onFechar }: { doc: DocumentoArquivo; onFechar: () => void }) {
  const [lista, setLista] = useState<DocumentoArquivo[] | null>(null);
  useEffect(() => { arquivosApi.historico(doc.id).then((r) => setLista(r.documentos)).catch(() => setLista([])); }, [doc.id]);
  return (
    <Modal titulo="Histórico de versões" sub={doc.titulo} onFechar={onFechar} largura={560}>
      <div className="k-lista">
        {!lista && <div className="k-vazio">Carregando…</div>}
        {lista?.map((d) => (
          <div key={d.id} className="k-linha">
            <span className="k-linha-corpo"><b>Versão {d.versao}{d.atual ? ' (atual)' : ''}</b><small>{d.nome_arquivo} · {kb(d.tamanho_bytes)} · {dataBr(d.criado_em)}{d.criado_por_nome ? ` · ${d.criado_por_nome}` : ''}</small></span>
            <a className="sl-icone-btn k-icone-borda" href={arquivosApi.urlDownload(d.id)} title="Baixar" aria-label={`Baixar a versão ${d.versao}`}><Download className="w-3.5 h-3.5" /></a>
          </div>
        ))}
      </div>
    </Modal>
  );
}

/** Anexos de uma tarefa: lista, enviar, nova versão e histórico. Também aparecem na pasta do cliente da tarefa. */
export function AnexosDaTarefa({ tarefaId }: { tarefaId: number }) {
  const [docs, setDocs] = useState<DocumentoArquivo[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [historico, setHistorico] = useState<DocumentoArquivo | null>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const carregar = useCallback(() => { arquivosApi.daTarefa(tarefaId).then((r) => setDocs(r.documentos)).catch(() => setDocs([])); }, [tarefaId]);
  useEffect(() => { carregar(); }, [carregar]);
  async function anexar(f: File) {
    if (f.size > MAX) return setErro('O arquivo passa de 5 MB.');
    setEnviando(true); setErro(null);
    try { await arquivosApi.enviar({ tarefa_id: tarefaId, titulo: f.name.replace(/\.[^.]+$/, '').slice(0, 200) || 'Anexo', nome_arquivo: f.name, conteudo_base64: await lerBase64(f) }); carregar(); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível anexar.'); } finally { setEnviando(false); }
  }
  return (
    <div className="oj-anexos">
      <div className="oj-anexos-cab">
        <span><Paperclip className="w-3.5 h-3.5" /> Anexos{docs.length ? ` (${docs.length})` : ''}</span>
        <button type="button" className="sl-btn-claro sl-btn-mini" disabled={enviando} onClick={() => entrada.current?.click()}>{enviando ? 'Enviando…' : 'Anexar arquivo'}</button>
        <input ref={entrada} type="file" className="hidden" accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.txt" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void anexar(f); }} />
      </div>
      {docs.map((d) => (
        <div key={d.id} className="oj-anexo">
          <a href={arquivosApi.urlDownload(d.id)} title="Baixar"><b>{d.titulo}</b><small>{d.nome_arquivo} · {kb(d.tamanho_bytes)}{(d.versao || 1) > 1 ? ` · versão ${d.versao}` : ''}</small></a>
          {(d.versao || 1) > 1 && <button type="button" className="oj-copiar" title="Histórico de versões" aria-label="Histórico de versões" onClick={() => setHistorico(d)}><History className="w-3.5 h-3.5" /></button>}
          {!d.assinado && <NovaVersao doc={d} onEnviado={carregar} onErro={setErro} className="oj-copiar" />}
        </div>
      ))}
      {erro && <div className="k-modal-erro">{erro}</div>}
      {historico && <HistoricoVersoes doc={historico} onFechar={() => setHistorico(null)} />}
    </div>
  );
}
