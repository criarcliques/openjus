// Assinar a agenda do OpenJus no Google Agenda, no iPhone e no Mac, por um link secreto (iCalendar).
import { useEffect, useState } from 'react';
import { CalendarSync, Check, Copy } from 'lucide-react';
import { ErroApi } from '../lib/api';
import { agendaAssinaturaApi, type AssinaturaAgenda } from '../lib/api-openjus';
import { dataBr, Modal } from '../ui/kit';

export function SincronizarAgenda() {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" className="sl-btn-claro" onClick={() => setAberto(true)}><CalendarSync className="w-4 h-4" /> Sincronizar</button>
      {aberto && <ModalSincronizar onFechar={() => setAberto(false)} />}
    </>
  );
}

function ModalSincronizar({ onFechar }: { onFechar: () => void }) {
  const [a, setA] = useState<AssinaturaAgenda | null>(null);
  const [podeEscritorio, setPodeEscritorio] = useState(false);
  const [escopo, setEscopo] = useState<'minha' | 'escritorio'>('minha');
  const [comNomes, setComNomes] = useState(true);
  const [url, setUrl] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    agendaAssinaturaApi.ler().then((r) => {
      setA(r.assinatura); setPodeEscritorio(r.pode_escritorio);
      if (r.assinatura.ativo) { setEscopo(r.assinatura.escopo || 'minha'); setComNomes(r.assinatura.com_nomes !== false); }
    }).catch(() => setA({ ativo: false }));
  }, []);

  async function gerar() {
    if (a?.ativo && !window.confirm('Gerar outro link desliga o link atual. Os calendários que usam o link antigo param de atualizar. Continuar?')) return;
    setOcupado(true); setErro(null);
    try {
      const r = await agendaAssinaturaApi.gerar({ escopo, com_nomes: comNomes });
      setA(r.assinatura);
      const u = r.assinatura.url || '';
      setUrl(u.startsWith('/') ? `${window.location.origin}${u}` : u);
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível gerar o link.'); } finally { setOcupado(false); }
  }
  async function desligar() {
    if (!window.confirm('Desligar a sincronização? Os calendários que usam o link param de atualizar.')) return;
    setOcupado(true); setErro(null);
    try { const r = await agendaAssinaturaApi.desligar(); setA(r.assinatura); setUrl(null); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível desligar.'); } finally { setOcupado(false); }
  }
  const webcal = url ? url.replace(/^https?:\/\//, 'webcal://') : '';

  return (
    <Modal titulo="Sincronizar a agenda" sub="Veja compromissos, prazos e tarefas com data no Google Agenda, no iPhone e no Mac." onFechar={onFechar} largura={600}
      rodape={<>
        {a?.ativo && <button type="button" className="sl-btn-claro" disabled={ocupado} onClick={desligar}>Desligar</button>}
        <button type="button" className="sl-btn-escuro" disabled={ocupado || !a} onClick={gerar}>{a?.ativo ? 'Gerar outro link' : 'Gerar link'}</button>
      </>}>
      <div className="oj-sinc">
        {a?.ativo && !url && (
          <div className="k-aviso" data-tom="info">
            Sincronização ligada desde {dataBr(a.criado_em || '')}{a.ultimo_acesso_em ? `, lida pela última vez em ${dataBr(a.ultimo_acesso_em)}` : ', ainda não lida por nenhum calendário'}.
            O endereço só aparece na hora em que é gerado. Se perdeu, gere outro.
          </div>
        )}
        {url && (
          <>
            <div className="oj-sinc-url">
              <input className="k-input k-mono" readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Endereço da agenda" />
              <button type="button" className="sl-btn-claro" onClick={() => { void navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 1800); }}>
                {copiado ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copiado ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <div className="oj-sinc-atalhos">
              <a className="sl-btn-claro sl-btn-mini" href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noreferrer">Abrir no Google Agenda</a>
              <a className="sl-btn-claro sl-btn-mini" href={webcal}>Abrir no iPhone ou Mac</a>
            </div>
            <ol className="oj-sinc-passos">
              <li><b>Google Agenda:</b> no computador, em Outras agendas, clique em + e em De URL. Cole o endereço.</li>
              <li><b>iPhone:</b> Ajustes, Calendário, Contas, Adicionar Conta, Outra, Adicionar Calendário Assinado. Cole o endereço.</li>
              <li><b>Mac:</b> no Calendário, menu Arquivo, Nova Assinatura de Calendário. Cole o endereço.</li>
            </ol>
          </>
        )}
        <fieldset className="oj-sinc-opcoes" disabled={ocupado}>
          <label><input type="radio" name="escopo" checked={escopo === 'minha'} onChange={() => setEscopo('minha')} /> Só a minha agenda</label>
          {podeEscritorio && <label><input type="radio" name="escopo" checked={escopo === 'escritorio'} onChange={() => setEscopo('escritorio')} /> A agenda de todo o escritório</label>}
          <label><input type="checkbox" checked={comNomes} onChange={(e) => setComNomes(e.target.checked)} /> Mostrar nome do cliente, número do processo e local</label>
        </fieldset>
        <p className="k-suave oj-sinc-nota">
          O outro calendário lê o OpenJus de tempos em tempos (o Google pode levar algumas horas). O que você mudar lá não volta para o OpenJus.
          Quem tiver o endereço vê a agenda: não compartilhe. Sem os nomes, os eventos saem como "Audiência", "Prazo processual" e "Tarefa".
        </p>
        {erro && <div className="k-modal-erro">{erro}</div>}
      </div>
    </Modal>
  );
}
