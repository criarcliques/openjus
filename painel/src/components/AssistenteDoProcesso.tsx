// Assistente na página do processo: já sabe de qual processo se fala. Resume, lista os próximos passos, escreve a
// mensagem para o cliente, rascunha uma petição ou responde a uma pergunta, seguindo as Habilidades do escritório.
import { useState, type FormEvent } from 'react';
import { Check, Copy, ListChecks, Loader2, MessageCircle, PenLine, ScrollText, Send, Sparkles } from 'lucide-react';
import { ErroApi } from '../lib/api';
import { assistenteProcessoApi, type PedidoAssistente, type RespostaAssistente } from '../lib/api-openjus';
import { Grupo } from '../ui/kit';

const ATALHOS: Array<{ id: Exclude<PedidoAssistente, 'livre'>; rotulo: string; icone: typeof Sparkles }> = [
  { id: 'resumir', rotulo: 'Resumir a situação', icone: ScrollText },
  { id: 'proximos_passos', rotulo: 'Próximos passos', icone: ListChecks },
  { id: 'mensagem_cliente', rotulo: 'Mensagem para o cliente', icone: MessageCircle },
  { id: 'peca', rotulo: 'Minuta de petição', icone: PenLine },
];

export function AssistenteDoProcesso({ processoId }: { processoId: number }) {
  const [resposta, setResposta] = useState<RespostaAssistente | null>(null);
  const [pedindo, setPedindo] = useState<PedidoAssistente | null>(null);
  const [pergunta, setPergunta] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState<string | null>(null);

  async function pedir(pedido: PedidoAssistente, texto?: string) {
    setPedindo(pedido); setErro(null); setFeito(null);
    try { setResposta(await assistenteProcessoApi.pedir(processoId, pedido, texto)); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'A IA não respondeu. Tente de novo.'); } finally { setPedindo(null); }
  }
  function perguntar(e: FormEvent) {
    e.preventDefault();
    if (pergunta.trim().length >= 5) void pedir('livre', pergunta.trim());
  }
  async function copiar() {
    if (!resposta) return;
    try { await navigator.clipboard.writeText(resposta.texto); setFeito('Copiado.'); } catch { setFeito('Não deu para copiar: selecione o texto.'); }
  }
  async function virarTarefa() {
    if (!resposta) return;
    const titulo = window.prompt('Título da tarefa', resposta.texto.split('\n').find((l) => l.trim())?.replace(/^[-•*\d.\s]+/, '').slice(0, 120) || 'Providência do processo')?.trim();
    if (!titulo) return;
    try { await assistenteProcessoApi.criarTarefa(processoId, titulo, resposta.texto.slice(0, 4500)); setFeito('Tarefa criada no Quadro, ligada a este processo.'); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível criar a tarefa.'); }
  }

  return (
    <Grupo icone={Sparkles} titulo="Assistente do processo">
      <div className="k-lista py-4 oj-assist">
        <div className="oj-assist-atalhos">
          {ATALHOS.map((a) => (
            <button key={a.id} type="button" disabled={pedindo !== null} onClick={() => void pedir(a.id)}>
              {pedindo === a.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <a.icone className="w-3.5 h-3.5" />}{a.rotulo}
            </button>
          ))}
        </div>
        <form onSubmit={perguntar} className="oj-assist-pergunta">
          <input className="k-input" value={pergunta} maxLength={1000} onChange={(e) => setPergunta(e.target.value)} placeholder="Ou pergunte sobre este processo" aria-label="Pergunta sobre o processo" />
          <button type="submit" className="sl-btn-escuro" disabled={pedindo !== null || pergunta.trim().length < 5} aria-label="Perguntar">{pedindo === 'livre' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}</button>
        </form>
        {pedindo && <p className="text-[12.5px] k-suave">Lendo o processo e escrevendo… com a IA local pode levar até um minuto.</p>}
        {erro && <div className="k-modal-erro">{erro}</div>}
        {resposta && !pedindo && (
          <div className="oj-assist-resposta">
            <p>{resposta.texto}</p>
            <div className="oj-assist-rodape">
              <span className="k-suave">{resposta.aviso} {resposta.provedor}{resposta.na_nuvem ? ' (dados pessoais trocados por marcadores no envio)' : ''}.{resposta.habilidades.length ? ` Habilidades: ${resposta.habilidades.join(', ')}.` : ''}</span>
              <span className="flex gap-2">
                <button type="button" className="sl-btn-claro sl-btn-mini" onClick={() => void copiar()}><Copy className="w-3.5 h-3.5" /> Copiar</button>
                <button type="button" className="sl-btn-claro sl-btn-mini" onClick={() => void virarTarefa()}><Check className="w-3.5 h-3.5" /> Criar tarefa</button>
              </span>
            </div>
            {feito && <p className="text-[12.5px] k-suave">{feito}</p>}
          </div>
        )}
      </div>
    </Grupo>
  );
}
