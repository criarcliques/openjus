import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { OjResposta, OjTranscricao } from '../ui/icones';
import { ErroApi } from '../lib/api';
import { atendimentoWhatsappApi, type SituacaoTranscricao, type WaAnaliseAudio, type WaMidia, type WaTranscricao } from '../lib/api-atendimento';
import { urlDaMidia } from './MidiaWhatsapp';

// Áudio na conversa: o player, a transcrição pedida no clique e a análise com a resposta sugerida.
// Nada é enviado ao cliente daqui: "Usar resposta" só preenche a caixa de mensagem para a equipe revisar.

const NOME_MOTOR = (motor: string | null) => {
  if (!motor) return '';
  const [quem, modelo] = motor.split(':');
  return quem === 'local' ? `no servidor do escritório (Whisper ${modelo})` : quem === 'openai' ? 'pela OpenAI (chave do escritório)' : quem === 'gemini' ? 'pelo Gemini (chave do escritório)' : motor;
};

export function AudioNaMensagem({ midia, clara, onUsarResposta }: { midia: WaMidia; clara: boolean; onUsarResposta?: (texto: string) => void }) {
  const [t, setT] = useState<WaTranscricao | null>(midia.transcricao ?? null);
  const [erro, setErro] = useState<string | null>(null);
  const [analisando, setAnalisando] = useState(false);
  const [aberta, setAberta] = useState(false);
  const vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  // a conversa recarrega sozinha: o que veio do servidor vale, menos quando aqui já há algo mais novo em andamento
  useEffect(() => { setT((atual) => (atual?.estado === 'fila' ? atual : midia.transcricao ?? atual)); }, [midia.transcricao]);

  // na fila: consulta até ficar pronta (o modelo local leva perto de 2/3 da duração do áudio)
  useEffect(() => {
    if (t?.estado !== 'fila') return undefined;
    const id = window.setInterval(() => {
      atendimentoWhatsappApi.estadoTranscricao(midia.id)
        .then((r) => { if (vivo.current && r.transcricao.estado !== 'fila') setT(r.transcricao); })
        .catch(() => { /* rede oscilou: tenta de novo na próxima volta */ });
    }, 2500);
    return () => window.clearInterval(id);
  }, [t?.estado, midia.id]);

  const transcrever = useCallback(async (refazer = false) => {
    setErro(null);
    setT((a) => ({ estado: 'fila', texto: a?.texto ?? null, erro: null, motor: a?.motor ?? null, analise: null }));
    try {
      const r = await atendimentoWhatsappApi.transcreverAudio(midia.id, refazer);
      if (vivo.current) setT(r.transcricao);
    } catch (e) {
      if (!vivo.current) return;
      setT((a) => (a?.texto ? { ...a, estado: 'pronta' } : null));
      setErro(e instanceof ErroApi ? e.message : 'Não foi possível transcrever agora.');
    }
  }, [midia.id]);

  const analisar = useCallback(async (refazer = false) => {
    setErro(null);
    setAberta(true);
    if (t?.analise && !refazer) return;
    setAnalisando(true);
    try {
      const r = await atendimentoWhatsappApi.analisarAudio(midia.id, refazer);
      if (vivo.current) setT((a) => (a ? { ...a, analise: r.analise } : a));
    } catch (e) {
      if (vivo.current) setErro(e instanceof ErroApi ? e.message : 'Não foi possível analisar agora.');
    } finally { if (vivo.current) setAnalisando(false); }
  }, [midia.id, t?.analise]);

  const botao = `inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium cursor-pointer transition disabled:opacity-50 ${
    clara ? 'bg-[#f1efea] text-[#1c2026] hover:bg-[#e8e5de]' : 'bg-white/15 text-white hover:bg-white/25'}`;
  const fraco = clara ? 'text-neutral-500' : 'text-white/60';
  const caixa = clara ? 'bg-[#f6f5f2] text-[#1c2026]' : 'bg-white/10 text-white';

  return (
    <div className="oj-audio mb-1 w-72 max-w-full">
      <audio controls preload="metadata" src={urlDaMidia(midia.id)} className="h-10 w-full" />

      {!t?.estado && (
        <button type="button" className={`${botao} mt-1.5`} onClick={() => void transcrever()}>
          <OjTranscricao className="h-3.5 w-3.5" /> Transcrever
        </button>
      )}
      {t?.estado === 'fila' && (
        <p className={`mt-1.5 flex items-center gap-1.5 text-[11px] ${fraco}`} role="status">
          <Loader2 className="h-3 w-3 animate-spin" /> Transcrevendo… áudio longo pode levar alguns minutos.
        </p>
      )}
      {t?.estado === 'erro' && (
        <div className="mt-1.5">
          <p className={`flex items-start gap-1.5 text-[11px] ${clara ? 'text-[#a13d2b]' : 'text-[#ffc9bd]'}`}>
            <AlertTriangle className="mt-px h-3 w-3 shrink-0" /> <span>{t.erro || 'A transcrição falhou.'}</span>
          </p>
          <button type="button" className={`${botao} mt-1.5`} onClick={() => void transcrever(true)}>
            <RefreshCw className="h-3 w-3" /> Tentar de novo
          </button>
        </div>
      )}
      {t?.estado === 'pronta' && (
        <div className={`mt-1.5 rounded-xl px-3 py-2 ${caixa}`}>
          <p className="whitespace-pre-wrap text-[12.5px] leading-snug">{t.texto?.trim() || 'Não há fala neste áudio.'}</p>
          <p className={`mt-1.5 text-[10px] leading-snug ${fraco}`}>
            Transcrição automática {NOME_MOTOR(t.motor)}. Nomes, datas e valores podem sair errados: confira no áudio.
          </p>
          {!!t.texto?.trim() && !aberta && (
            <button type="button" className={`${botao} mt-2`} onClick={() => void analisar()}>
              <OjResposta className="h-3.5 w-3.5" /> Ver análise do áudio
            </button>
          )}
        </div>
      )}

      {aberta && (
        <div className={`mt-1.5 rounded-xl px-3 py-2 ${caixa}`}>
          {analisando && (
            <p className={`flex items-center gap-1.5 text-[11px] ${fraco}`} role="status"><Loader2 className="h-3 w-3 animate-spin" /> Lendo a conversa…</p>
          )}
          {!analisando && t?.analise && <Analise a={t.analise} clara={clara} botao={botao} fraco={fraco} onUsar={onUsarResposta} onRefazer={() => void analisar(true)} />}
        </div>
      )}
      {erro && <p className={`mt-1.5 text-[11px] ${clara ? 'text-[#a13d2b]' : 'text-[#ffc9bd]'}`} role="alert">{erro}</p>}
    </div>
  );
}

function Analise({ a, clara, botao, fraco, onUsar, onRefazer }: {
  a: WaAnaliseAudio; clara: boolean; botao: string; fraco: string; onUsar?: (t: string) => void; onRefazer: () => void;
}) {
  const rotulo = `text-[10px] font-semibold uppercase tracking-[0.06em] ${fraco}`;
  return (
    <div className="space-y-2 text-[12.5px] leading-snug">
      {a.urgencia === 'alta' && (
        <p className="inline-flex items-center gap-1 rounded-full bg-[var(--r-acento)] px-2 py-0.5 text-[10px] font-semibold text-white">
          <AlertTriangle className="h-3 w-3" /> Pode ser urgente
        </p>
      )}
      <div><p className={rotulo}>Resumo</p><p>{a.resumo}</p></div>
      {a.pedido && <div><p className={rotulo}>O que pede</p><p>{a.pedido}</p></div>}
      {a.sugestao ? (
        <div>
          <p className={rotulo}>Resposta sugerida</p>
          <p className={`mt-0.5 rounded-lg border px-2.5 py-2 ${clara ? 'border-black/10 bg-white' : 'border-white/20 bg-white/5'}`}>{a.sugestao}</p>
        </div>
      ) : (
        <p className={`text-[11px] ${fraco}`}>{a.aviso || 'Sem resposta sugerida para este áudio.'}</p>
      )}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {a.sugestao && onUsar && (
          <button type="button" className={botao} onClick={() => onUsar(a.sugestao)}>
            <OjResposta className="h-3.5 w-3.5" /> Revisar resposta
          </button>
        )}
        <button type="button" className={botao} onClick={onRefazer}><RefreshCw className="h-3 w-3" /> Refazer</button>
      </div>
      <p className={`text-[10px] ${fraco}`}>Sugestão feita por IA a partir da transcrição. “Revisar resposta” leva o texto para a caixa de mensagem: nada sai sem você.</p>
    </div>
  );
}

// Configurações › WhatsApp › IA: onde o áudio é transcrito
export function ConfigTranscricao({ ehDono, onOk, onErro }: { ehDono: boolean; onOk: (t: string) => void; onErro: (e: unknown, padrao: string) => void }) {
  const [s, setS] = useState<SituacaoTranscricao | null>(null);
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { atendimentoWhatsappApi.situacaoTranscricao().then(setS).catch(() => setS(null)); }, []);
  if (!s) return null;
  async function escolher(modo: 'local' | 'chave') {
    if (!s || modo === s.modo || salvando) return;
    setSalvando(true);
    try { setS(await atendimentoWhatsappApi.salvarModoTranscricao(modo)); onOk('Transcrição de áudio atualizada.'); } catch (e) { onErro(e, 'Não foi possível salvar.'); } finally { setSalvando(false); }
  }
  const opcao = (modo: 'local' | 'chave', titulo: string, texto: string, bloqueio?: string) => (
    <label className={`flex items-start gap-2.5 rounded-2xl border p-3 transition ${bloqueio ? 'opacity-60' : 'cursor-pointer'} ${
      s.modo === modo ? 'border-[#e07a5f] bg-[#fff7f4]' : 'border-black/[0.08] bg-white'}`}>
      <input type="radio" name="modo-transcricao" className="mt-1 accent-[#e07a5f]" checked={s.modo === modo} disabled={!ehDono || salvando || !!bloqueio} onChange={() => void escolher(modo)} />
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-[#1c2026]">{titulo}</span>
        <span className="block text-xs text-neutral-500">{texto}</span>
        {bloqueio && <span className="mt-1 block text-xs text-[#a13d2b]">{bloqueio}</span>}
      </span>
    </label>
  );
  return (
    <section className="rounded-[26px] card-superficie p-6 xl:col-span-2">
      <h2 className="text-sm font-semibold text-[#1c2026] mb-1">Transcrição de áudio</h2>
      <p className="text-xs text-neutral-500 mb-4">
        Na conversa, o botão “Transcrever” passa o áudio do cliente para texto. Depois, “Ver análise do áudio” resume o pedido e sugere uma resposta com a IA escolhida acima.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {opcao('local', 'No servidor do escritório (padrão)', `Whisper ${s.local.modelo}, gratuito. O áudio não sai do servidor.`)}
        {opcao('chave', 'Com a chave de IA do escritório', s.chave.disponivel ? `${s.chave.nome}: mais rápido, pago por uso. O áudio é enviado ao fornecedor.` : 'Mais rápido, pago por uso. O áudio é enviado ao fornecedor.',
          s.chave.disponivel ? undefined : s.chave.motivo)}
      </div>
      {!s.local.pronto && (
        <p className="mt-3 rounded-2xl bg-[#fff4e5] border border-[#f1d9a8] p-3 text-xs text-[#6b4a12]">
          A transcrição no servidor ainda não está instalada. {s.local.instrucao}
        </p>
      )}
      <p className="mt-3 text-xs text-neutral-500">
        Contato com processo em segredo de justiça é sempre transcrito no servidor, mesmo com a chave escolhida.
        {s.ia_texto ? '' : ' A análise e a sugestão de resposta precisam de uma IA de texto escolhida acima.'}
      </p>
    </section>
  );
}
