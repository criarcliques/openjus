// AJUDA — perguntas frequentes e suporte automático. A pessoa escreve a dúvida com as palavras dela e recebe na hora
// a resposta da base (src/lib/ajuda/base.ts). Não usa IA nem servidor: a dúvida não sai do navegador. Quando a base
// não tem a resposta, o suporte automático diz que não tem e mostra o atendimento por pessoa.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowUp, ArrowUpRight, ChevronDown, Lightbulb, Mail, MessageCircle, RotateCcw, ThumbsDown, ThumbsUp } from 'lucide-react';
import type { SessaoRito } from '../lib/api';
import { BASE, CATEGORIAS, SUGESTOES_INICIAIS, type CategoriaAjuda, type ItemAjuda } from '../lib/ajuda/base';
import { buscar, responder, type Resposta } from '../lib/ajuda/responder';
import { Abas, Botao, Busca, Chips, Grupo, Pagina, Topo, Vazio } from '../ui/kit';
import { SugerirMelhoria } from '../components/SugerirMelhoria';
import { OjAjuda, OjResposta } from '../ui/icones';
import '../ui/ajuda.css';

// atendimento por pessoa: definido na publicação do painel (painel/.env). Sem isso, a tela não mostra canal nenhum.
const WHATSAPP_SUPORTE = String(import.meta.env.VITE_SUPORTE_WHATSAPP || '').replace(/\D/g, '');
const EMAIL_SUPORTE = String(import.meta.env.VITE_SUPORTE_EMAIL || '').trim();

const porId = new Map(BASE.map((i) => [i.id, i]));
const irPara = (tela: string) => window.dispatchEvent(new CustomEvent('rito:ir', { detail: tela }));

type Fala =
  | { chave: number; de: 'eu'; texto: string }
  | { chave: number; de: 'suporte'; pergunta: string; resposta: Resposta; util: boolean | null };

function TextoResposta({ item, onSugerir }: { item: ItemAjuda; onSugerir: () => void }) {
  return (
    <div className="aj-texto">
      {item.resposta.split('\n\n').map((p, i) => <p key={i}>{p}</p>)}
      {item.passos && <ol>{item.passos.map((p, i) => <li key={i}>{p}</li>)}</ol>}
      {item.tela && (
        <button type="button" className="aj-abrir" onClick={() => irPara(item.tela!)}>
          {item.rotuloTela}<ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2} />
        </button>
      )}
      {item.acao === 'sugerir' && (
        <button type="button" className="aj-abrir" onClick={onSugerir}>Abrir Sugerir melhoria<ArrowUpRight className="w-3.5 h-3.5" strokeWidth={2} /></button>
      )}
    </div>
  );
}

function Humano({ pergunta, admin }: { pergunta?: string; admin: boolean }) {
  const texto = pergunta ? `Olá! Preciso de ajuda no OpenJus: ${pergunta}` : 'Olá! Preciso de ajuda no OpenJus.';
  if (!WHATSAPP_SUPORTE && !EMAIL_SUPORTE) {
    return (
      <p className="aj-humano-vazio">
        O atendimento por pessoa ainda não tem canal cadastrado aqui.
        {admin && ' Para mostrar os botões, defina VITE_SUPORTE_WHATSAPP ou VITE_SUPORTE_EMAIL na publicação do painel.'}
      </p>
    );
  }
  return (
    <div className="aj-humano">
      {WHATSAPP_SUPORTE && (
        <a className="k-botao k-botao-escuro" href={`https://wa.me/${WHATSAPP_SUPORTE}?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer">
          <MessageCircle className="w-4 h-4" strokeWidth={1.8} />Falar no WhatsApp
        </a>
      )}
      {EMAIL_SUPORTE && (
        <a className="k-botao" href={`mailto:${EMAIL_SUPORTE}?subject=${encodeURIComponent('Ajuda no OpenJus')}&body=${encodeURIComponent(texto)}`}>
          <Mail className="w-4 h-4" strokeWidth={1.8} />Enviar e-mail
        </a>
      )}
    </div>
  );
}

export function PaginaAjuda({ sessao }: { sessao: SessaoRito }) {
  const admin = sessao.permissoes.admin;
  // duas abas: tirar dúvida (suporte automático + perguntas frequentes) e sugerir melhoria (feedback do produto)
  const [aba, setAba] = useState<'duvida' | 'sugerir'>('duvida');
  const [rascunho, setRascunho] = useState('');
  const sugerir = (texto = '') => { setRascunho(texto); setAba('sugerir'); window.scrollTo({ top: 0 }); };
  // ---------- suporte automático ----------
  const [falas, setFalas] = useState<Fala[]>([]);
  const [texto, setTexto] = useState('');
  const serie = useRef(0);
  const fim = useRef<HTMLDivElement | null>(null);
  useEffect(() => { fim.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [falas]);

  function perguntar(pergunta: string, resposta: Resposta = responder(pergunta)) {
    const limpa = pergunta.trim();
    if (!limpa) return;
    setFalas((f) => [...f, { chave: (serie.current += 1), de: 'eu', texto: limpa }, { chave: (serie.current += 1), de: 'suporte', pergunta: limpa, resposta, util: null }]);
    setTexto('');
  }
  // escolher uma pergunta pronta responde com ela mesma, sem passar pela busca
  const escolher = (item: ItemAjuda) => perguntar(item.pergunta, { tipo: 'resposta', item, relacionadas: [] });
  const enviar = (e: FormEvent) => { e.preventDefault(); perguntar(texto); };
  const avaliar = (chave: number, util: boolean) => setFalas((f) => f.map((x) => (x.chave === chave && x.de === 'suporte' ? { ...x, util } : x)));

  // ---------- perguntas frequentes ----------
  const [categoria, setCategoria] = useState<CategoriaAjuda | 'todas'>('todas');
  const [termo, setTermo] = useState('');
  const [aberta, setAberta] = useState<string | null>(null);
  const lista = useMemo(() => {
    if (termo.trim()) return buscar(termo).map((a) => a.item);
    return categoria === 'todas' ? BASE : BASE.filter((i) => i.categoria === categoria);
  }, [termo, categoria]);
  const opcoesCategoria = useMemo(() => [
    { id: 'todas' as const, rotulo: 'Todas', qtd: BASE.length },
    ...CATEGORIAS.map((c) => ({ id: c.id, rotulo: c.rotulo, qtd: BASE.filter((i) => i.categoria === c.id).length })),
  ], []);
  const nomeCategoria = (id: CategoriaAjuda) => CATEGORIAS.find((c) => c.id === id)?.rotulo;

  return (
    <Pagina>
      <Topo titulo="Ajuda" sub="Tire uma dúvida na hora ou diga o que o OpenJus deveria fazer melhor." />
      <Abas opcoes={[{ id: 'duvida', rotulo: 'Tirar dúvida', icone: OjAjuda }, { id: 'sugerir', rotulo: 'Sugerir melhoria', icone: Lightbulb }]} valor={aba} onChange={setAba} />
      {aba === 'sugerir' && <SugerirMelhoria key={rascunho} sessao={sessao} inicial={rascunho} />}
      {aba === 'duvida' && (<>

      <Grupo icone={OjResposta} titulo="Suporte automático"
        extra={falas.length > 0 ? <Botao icone={RotateCcw} onClick={() => setFalas([])}>Recomeçar</Botao> : undefined}>
        <div className="aj-chat">
          <div className="aj-fio" aria-live="polite">
            {falas.length === 0 && (
              <div className="aj-inicio">
                <p>Olá, {sessao.usuario.nome.split(' ')[0]}. Pergunte com as suas palavras ou comece por uma destas:</p>
                <div className="aj-sugestoes">
                  {SUGESTOES_INICIAIS.map((id) => porId.get(id)).filter((i): i is ItemAjuda => !!i).map((i) => (
                    <button key={i.id} type="button" className="aj-sugestao" onClick={() => escolher(i)}>{i.pergunta}</button>
                  ))}
                </div>
              </div>
            )}
            {falas.map((f) => f.de === 'eu' ? <div key={f.chave} className="aj-eu">{f.texto}</div> : (
              <div key={f.chave} className="aj-ela">
                {f.resposta.tipo === 'resposta' && (<>
                  <b className="aj-titulo-resposta">{f.resposta.item.pergunta}</b>
                  <TextoResposta item={f.resposta.item} onSugerir={() => sugerir()} />
                  {f.resposta.relacionadas.length > 0 && (
                    <div className="aj-sugestoes">
                      <span className="aj-rotulo">Também pode ajudar</span>
                      {f.resposta.relacionadas.map((i) => <button key={i.id} type="button" className="aj-sugestao" onClick={() => escolher(i)}>{i.pergunta}</button>)}
                    </div>
                  )}
                  {f.util === null && (
                    <div className="aj-util">
                      <span>Isso resolveu?</span>
                      <button type="button" onClick={() => avaliar(f.chave, true)}><ThumbsUp className="w-3.5 h-3.5" />Sim</button>
                      <button type="button" onClick={() => avaliar(f.chave, false)}><ThumbsDown className="w-3.5 h-3.5" />Não</button>
                    </div>
                  )}
                  {f.util === true && <p className="aj-nota">Que bom. Se aparecer outra dúvida, é só escrever.</p>}
                  {f.util === false && (<>
                    <p className="aj-nota">Tente escrever a dúvida de outro jeito, com o nome da tela ou do documento. Se preferir, fale com uma pessoa:</p>
                    <Humano pergunta={f.pergunta} admin={admin} />
                  </>)}
                </>)}
                {f.resposta.tipo === 'opcoes' && (<>
                  <p>Não tenho certeza do que você precisa. É alguma destas?</p>
                  <div className="aj-sugestoes">
                    {f.resposta.opcoes.map((i) => <button key={i.id} type="button" className="aj-sugestao" onClick={() => escolher(i)}>{i.pergunta}</button>)}
                  </div>
                  <p className="aj-nota">Se não for nenhuma, escreva de novo com mais detalhes.</p>
                </>)}
                {f.resposta.tipo === 'conversa' && <p>{f.resposta.texto}</p>}
                {f.resposta.tipo === 'humano' && (<>
                  <p>Claro. Para agilizar, diga o nome do escritório, a tela em que estava e o que esperava que acontecesse.</p>
                  <Humano admin={admin} />
                </>)}
                {f.resposta.tipo === 'nada' && (<>
                  <p>Não encontrei resposta para isso na ajuda, e prefiro não chutar. Tente com outras palavras ou fale com uma pessoa:</p>
                  <Humano pergunta={f.pergunta} admin={admin} />
                  <button type="button" className="aj-abrir" onClick={() => sugerir(f.pergunta)}><Lightbulb className="w-3.5 h-3.5" strokeWidth={2} />Sugerir que o OpenJus faça isso</button>
                </>)}
              </div>
            ))}
            <div ref={fim} />
          </div>
          <form className="aj-caixa" onSubmit={enviar}>
            <input value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={300} placeholder="Ex.: como conecto o WhatsApp do escritório?" aria-label="Sua dúvida" />
            <button type="submit" disabled={!texto.trim()} aria-label="Enviar dúvida"><ArrowUp className="w-4 h-4" strokeWidth={2.2} /></button>
          </form>
          <p className="aj-rodape">Respostas prontas da equipe do OpenJus, sem IA. A sua dúvida não sai deste navegador.</p>
        </div>
      </Grupo>

      <Grupo pasta icone={OjAjuda} titulo="Perguntas frequentes" meio={<Busca valor={termo} onChange={setTermo} placeholder="Buscar nas perguntas…" />}>
        {!termo.trim() && <div className="aj-categorias"><Chips opcoes={opcoesCategoria} valor={categoria} onChange={setCategoria} /></div>}
        {lista.length === 0 ? <Vazio icone={OjAjuda} titulo="Nada encontrado">Tente outra palavra ou escreva a dúvida inteira no suporte automático, acima.</Vazio> : (
          <div className="aj-lista">
            {lista.map((i) => {
              const abriu = aberta === i.id;
              return (
                <div key={i.id} className="aj-item" data-aberto={abriu}>
                  <button type="button" className="aj-pergunta" aria-expanded={abriu} aria-controls={`aj-${i.id}`} onClick={() => setAberta(abriu ? null : i.id)}>
                    <span><b>{i.pergunta}</b>{(termo.trim() || categoria === 'todas') && <small>{nomeCategoria(i.categoria)}</small>}</span>
                    <ChevronDown className="w-4 h-4" strokeWidth={1.8} />
                  </button>
                  {abriu && <div id={`aj-${i.id}`} className="aj-resposta"><TextoResposta item={i} onSugerir={() => sugerir()} /></div>}
                </div>
              );
            })}
          </div>
        )}
      </Grupo>

      <Grupo icone={MessageCircle} titulo="Não achou o que precisava?">
        <div className="aj-contato">
          <p>Fale com uma pessoa do suporte. Diga o nome do escritório, a tela em que estava e o que esperava que acontecesse. Não envie senha nem dados de cliente.</p>
          <Humano admin={admin} />
          <p className="aj-nota">Tem uma ideia para o produto? <button type="button" className="aj-link" onClick={() => sugerir()}>Sugira uma melhoria</button>.</p>
        </div>
      </Grupo>
      </>)}
    </Pagina>
  );
}
