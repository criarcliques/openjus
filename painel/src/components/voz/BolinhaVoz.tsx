// BOLINHA DE VOZ — fica no canto de todas as telas. A pessoa aperta, fala e o OpenJus faz: "abrir prazos" abre a tela
// na hora (sem IA, só comparando com o nome das telas que ela pode ver); qualquer outra frase vira pergunta para o
// OpenJus IA. Sem microfone (ou no Firefox), dá para digitar o mesmo comando.
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Keyboard, Mic, X } from 'lucide-react';
import { interpretar, type TelaDeVoz } from '../../lib/voz/comandos';
import { ouvir, vozDisponivel, type Escuta } from '../../lib/voz/reconhecimento';
import { pedirAoOpenJusIA } from '../../lib/voz/ponte';
import '../../ui/voz.css';

type Estado = 'parado' | 'aviso' | 'ouvindo' | 'feito' | 'escolher' | 'digitar' | 'erro';
const CHAVE_AVISO = 'openjus-voz-aviso-visto';
const jaViuAviso = () => { try { return localStorage.getItem(CHAVE_AVISO) === '1'; } catch { return false; } };

/** acima: sobe a bolinha nas telas que têm campo de mensagem e botão de enviar no canto de baixo */
export function BolinhaVoz({ telas, onAbrir, acima = false }: { telas: TelaDeVoz[]; onAbrir: (id: string) => void; acima?: boolean }) {
  const [estado, setEstado] = useState<Estado>('parado');
  const [texto, setTexto] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [opcoes, setOpcoes] = useState<TelaDeVoz[]>([]);
  const [digitado, setDigitado] = useState('');
  const escuta = useRef<Escuta | null>(null);
  const relogio = useRef<number | null>(null);
  const telasRef = useRef(telas);
  telasRef.current = telas;

  const limparRelogio = () => { if (relogio.current) { window.clearTimeout(relogio.current); relogio.current = null; } };
  const fechar = useCallback(() => { limparRelogio(); escuta.current?.cancelar(); escuta.current = null; setEstado('parado'); setTexto(''); setMensagem(''); setDigitado(''); }, []);
  const fecharEm = (ms: number) => { limparRelogio(); relogio.current = window.setTimeout(fechar, ms); };
  useEffect(() => () => { limparRelogio(); escuta.current?.cancelar(); }, []);
  useEffect(() => {
    if (estado === 'parado') return undefined;
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [estado, fechar]);

  const executar = useCallback((frase: string) => {
    escuta.current = null;
    const c = interpretar(frase, telasRef.current);
    setTexto(frase);
    if (c.tipo === 'abrir') { onAbrir(c.id); setMensagem(`Abrindo ${c.rotulo}`); setEstado('feito'); fecharEm(1600); }
    else if (c.tipo === 'perguntar') { pedirAoOpenJusIA(c.texto); setMensagem('Perguntando ao OpenJus IA'); setEstado('feito'); fecharEm(1600); }
    else if (c.tipo === 'escolher') { setOpcoes(c.opcoes); setMensagem('Qual delas?'); setEstado('escolher'); }
    else { setMensagem('Não ouvi nada. Aperte e fale de novo.'); setEstado('erro'); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onAbrir, fechar]);

  const comecar = useCallback(() => {
    limparRelogio();
    setTexto(''); setMensagem('');
    if (!vozDisponivel()) { setMensagem('Este navegador não reconhece voz. Digite o comando.'); setEstado('digitar'); return; }
    setEstado('ouvindo');
    escuta.current = ouvir(setTexto, executar, (m) => { escuta.current = null; setMensagem(m); setEstado('erro'); });
  }, [executar]);

  const apertar = () => {
    if (estado === 'ouvindo') { escuta.current?.parar(); return; } // segundo toque: terminei de falar
    if (estado !== 'parado' && estado !== 'erro' && estado !== 'feito') { fechar(); return; }
    if (vozDisponivel() && !jaViuAviso()) { setEstado('aviso'); return; }
    comecar();
  };
  const aceitarAviso = () => { try { localStorage.setItem(CHAVE_AVISO, '1'); } catch { /* navegador sem armazenamento: avisa de novo na próxima */ } comecar(); };
  const enviarDigitado = (e: FormEvent) => { e.preventDefault(); if (digitado.trim()) { const t = digitado.trim(); setDigitado(''); executar(t); } };
  const escolher = (t: TelaDeVoz) => { onAbrir(t.id); setMensagem(`Abrindo ${t.rotulo}`); setEstado('feito'); fecharEm(1400); };

  const aberto = estado !== 'parado';
  return (
    <div className="voz" data-estado={estado} data-acima={acima || undefined}>
      {aberto && (
        <div className="voz-balao" role="status" aria-live="polite">
          <button type="button" className="voz-fechar" aria-label="Fechar" onClick={fechar}><X className="w-3.5 h-3.5" /></button>
          {estado === 'aviso' && (<>
            <b>Antes de ligar a voz</b>
            <p>Quem transforma a sua fala em texto é o navegador: o áudio passa pelo serviço de voz dele (Google no Chrome e no Edge, Apple no Safari), fora do OpenJus. Evite ditar nome completo, CPF ou detalhe sigiloso de cliente.</p>
            <div className="voz-acoes"><button type="button" className="voz-botao voz-botao-cheio" onClick={aceitarAviso}>Entendi, ligar</button><button type="button" className="voz-botao" onClick={() => setEstado('digitar')}>Prefiro digitar</button></div>
          </>)}
          {estado === 'ouvindo' && (<>
            <small>Ouvindo</small>
            <p className="voz-frase">{texto || 'Fale o que você quer. Ex.: "abrir prazos" ou "o que vence esta semana?"'}</p>
            <div className="voz-acoes"><button type="button" className="voz-botao" onClick={() => { escuta.current?.cancelar(); escuta.current = null; setEstado('digitar'); }}><Keyboard className="w-3.5 h-3.5" /> Digitar</button></div>
          </>)}
          {estado === 'feito' && (<><small>{mensagem}</small><p className="voz-frase">{texto}</p></>)}
          {estado === 'erro' && (<>
            <p>{mensagem}</p>
            <div className="voz-acoes"><button type="button" className="voz-botao voz-botao-cheio" onClick={comecar}>Tentar de novo</button><button type="button" className="voz-botao" onClick={() => setEstado('digitar')}><Keyboard className="w-3.5 h-3.5" /> Digitar</button></div>
          </>)}
          {estado === 'escolher' && (<>
            <small>Você disse "{texto}". {mensagem}</small>
            <div className="voz-opcoes">{opcoes.map((t) => <button key={t.id} type="button" className="voz-botao" onClick={() => escolher(t)}>{t.rotulo}</button>)}</div>
          </>)}
          {estado === 'digitar' && (
            <form onSubmit={enviarDigitado}>
              {mensagem && <small>{mensagem}</small>}
              <input className="voz-campo" value={digitado} onChange={(e) => setDigitado(e.target.value)} placeholder='Ex.: "abrir prazos"' aria-label="Comando" autoFocus maxLength={500} />
            </form>
          )}
        </div>
      )}
      <button type="button" className="voz-bolinha" onClick={apertar} aria-pressed={estado === 'ouvindo'}
        aria-label={estado === 'ouvindo' ? 'Parar de ouvir' : 'Falar com o OpenJus'} title={estado === 'ouvindo' ? 'Toque quando terminar de falar' : 'Falar com o OpenJus'}>
        <Mic className="w-5 h-5" strokeWidth={2} />
      </button>
    </div>
  );
}
