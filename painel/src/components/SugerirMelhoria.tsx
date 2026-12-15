// SUGERIR MELHORIA — a aba de feedback do produto dentro da Ajuda. A pessoa diz o que falta, o que atrapalha ou o que
// gostou; embaixo, acompanha a situação e a resposta da equipe do OpenJus para o que já enviou.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, Send, Trash2 } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { sugestoesApi, type ImpactoSugestao, type SituacaoSugestao, type Sugestao, type TipoSugestao } from '../lib/api-sugestoes';
import { Botao, Campo, Chips, Grupo, Pilula, Vazio, dataBr } from '../ui/kit';
import { OjHistorico, OjResposta } from '../ui/icones';

const TIPOS: Array<{ id: TipoSugestao; rotulo: string; titulo: string; descricao: string }> = [
  { id: 'melhoria', rotulo: 'Ideia de melhoria', titulo: 'Ex.: filtrar os prazos por tribunal', descricao: 'Que problema do escritório isso resolve? Como você faz hoje?' },
  { id: 'problema', rotulo: 'Algo não funciona', titulo: 'Ex.: a busca não acha cliente pelo CPF', descricao: 'O que você fez, o que esperava e o que aconteceu? Sem dados de cliente.' },
  { id: 'elogio', rotulo: 'Gostei de algo', titulo: 'Ex.: o Quadro de tarefas ficou ótimo', descricao: 'O que ajudou no seu dia a dia? Saber o que funciona também orienta o produto.' },
];
const IMPACTOS: Array<{ id: ImpactoSugestao; rotulo: string }> = [
  { id: 'todo_dia', rotulo: 'Todo dia' }, { id: 'toda_semana', rotulo: 'Toda semana' }, { id: 'as_vezes', rotulo: 'Às vezes' },
];
// ids das telas do menu (App.tsx); "" = não é de uma tela só
const AREAS: Array<[string, string]> = [
  ['', 'Geral ou não sei'], ['inicio', 'Área de trabalho'], ['processos', 'Processos'], ['prazos', 'Prazos e tarefas'], ['intimacoes', 'Intimações'],
  ['agenda', 'Agenda e Quadro'], ['clientes', 'Clientes e Funil'], ['whatsapp', 'WhatsApp'], ['documentos', 'Documentos e peças'], ['assinaturas', 'Assinaturas'],
  ['pdf', 'Ferramentas de PDF'], ['calculos', 'Cálculos'], ['financeiro', 'Financeiro'], ['relatorios', 'Relatórios'], ['raiox', 'Raio-X da carteira'],
  ['ia', 'OpenJus IA e voz'], ['equipes', 'Equipe e permissões'], ['cofre', 'Cofre'], ['configuracoes', 'Configurações'], ['ajuda', 'Ajuda'],
];
const SITUACAO: Record<SituacaoSugestao, { rotulo: string; tom?: 'ok' | 'alerta' | 'suave' }> = {
  recebida: { rotulo: 'Recebida', tom: 'suave' },
  em_analise: { rotulo: 'Em análise', tom: 'alerta' },
  planejada: { rotulo: 'Planejada', tom: 'alerta' },
  entregue: { rotulo: 'Entregue', tom: 'ok' },
  nao_agora: { rotulo: 'Não agora', tom: 'suave' },
};
const ROTULO_TIPO: Record<TipoSugestao, string> = { melhoria: 'Melhoria', problema: 'Problema', elogio: 'Elogio' };
const nomeArea = (id: string | null) => AREAS.find(([a]) => a === (id || ''))?.[1];
const msg = (e: unknown, p: string) => (e instanceof ErroApi ? e.message : p);

export function SugerirMelhoria({ sessao, inicial }: { sessao: SessaoRito; inicial?: string }) {
  const [tipo, setTipo] = useState<TipoSugestao>('melhoria');
  const [area, setArea] = useState('');
  const [titulo, setTitulo] = useState('');
  const [descricao, setDescricao] = useState(inicial || '');
  const [impacto, setImpacto] = useState<ImpactoSugestao>('as_vezes');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviada, setEnviada] = useState(false);
  const [lista, setLista] = useState<Sugestao[] | null>(null);
  const [veTodas, setVeTodas] = useState(false);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const modelo = TIPOS.find((t) => t.id === tipo)!;

  const carregar = useCallback(async () => {
    try { const r = await sugestoesApi.listar(); setLista(r.sugestoes); setVeTodas(r.ve_todas); setErroLista(null); } catch (e) { setErroLista(msg(e, 'Não foi possível carregar as sugestões.')); }
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (titulo.trim().length < 4) return setErro('Dê um título curto à sugestão.');
    if (descricao.trim().length < 10) return setErro('Conte um pouco mais na descrição.');
    setOcupado(true); setErro(null);
    try {
      await sugestoesApi.enviar({ tipo, area: area || null, titulo: titulo.trim(), descricao: descricao.trim(), impacto });
      setTitulo(''); setDescricao(''); setArea(''); setImpacto('as_vezes'); setEnviada(true);
      await carregar();
    } catch (err) { setErro(msg(err, 'Não foi possível enviar. Tente de novo.')); }
    setOcupado(false);
  }
  async function retirar(s: Sugestao) {
    try { await sugestoesApi.retirar(s.id); await carregar(); } catch (e) { setErroLista(msg(e, 'Não foi possível retirar a sugestão.')); }
  }

  return (<>
    <Grupo icone={OjResposta} titulo="Sugerir melhoria">
      <form className="aj-form" onSubmit={enviar}>
        <p className="aj-form-intro">O OpenJus é construído com quem usa. Conte o que falta, o que atrapalha ou o que funcionou: cada sugestão fica registrada para a equipe do produto.</p>
        <Chips opcoes={TIPOS.map((t) => ({ id: t.id, rotulo: t.rotulo }))} valor={tipo} onChange={(t) => { setTipo(t); setEnviada(false); }} />
        <div className="k-form k-form-2">
          <Campo rotulo="Título"><input className="k-input" value={titulo} maxLength={120} placeholder={modelo.titulo} onChange={(e) => { setTitulo(e.target.value); setEnviada(false); }} /></Campo>
          <Campo rotulo="Onde no sistema"><select value={area} onChange={(e) => setArea(e.target.value)}>{AREAS.map(([id, r]) => <option key={id} value={id}>{r}</option>)}</select></Campo>
        </div>
        <Campo rotulo="Descrição"><textarea className="k-textarea" rows={5} value={descricao} maxLength={4000} placeholder={modelo.descricao} onChange={(e) => { setDescricao(e.target.value); setEnviada(false); }} /></Campo>
        {tipo !== 'elogio' && (
          <div className="aj-impacto">
            <span>Com que frequência isso pesa no seu trabalho?</span>
            <Chips opcoes={IMPACTOS} valor={impacto} onChange={setImpacto} />
          </div>
        )}
        <div className="oj-nota">Não escreva nome, CPF ou número de processo de cliente. Vão junto o seu nome, o seu e-mail e o nome do escritório, para a equipe poder responder.</div>
        {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
        {enviada && <div className="k-aviso" data-tom="ok"><Check className="w-4 h-4 mt-0.5" />Sugestão enviada. Obrigado, {sessao.usuario.nome.split(' ')[0]}. A situação dela aparece na lista abaixo.</div>}
        <div className="aj-form-acoes"><Botao escuro icone={Send} type="submit" disabled={ocupado}>{ocupado ? 'Enviando…' : 'Enviar sugestão'}</Botao></div>
      </form>
    </Grupo>

    <Grupo pasta icone={OjHistorico} titulo={veTodas ? 'Sugestões do escritório' : 'Minhas sugestões'}>
      {erroLista && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erroLista}</div>}
      {!lista && !erroLista && <Vazio titulo="Carregando…" />}
      {lista && lista.length === 0 && <Vazio icone={OjHistorico} titulo="Nenhuma sugestão ainda">O que você enviar aparece aqui, com a situação e a resposta da equipe.</Vazio>}
      {lista && lista.length > 0 && (
        <div className="aj-lista">
          {lista.map((s) => (
            <article key={s.id} className="aj-sug">
              <header>
                <b>{s.titulo}</b>
                <Pilula tom={SITUACAO[s.situacao].tom}>{SITUACAO[s.situacao].rotulo}</Pilula>
              </header>
              <small>{[ROTULO_TIPO[s.tipo], nomeArea(s.area), dataBr(s.criado_em), veTodas && !s.minha ? s.usuario_nome : null].filter(Boolean).join(' · ')}</small>
              <p>{s.descricao}</p>
              {s.resposta && <div className="aj-sug-resposta"><span>Resposta da equipe do OpenJus{s.respondido_em ? ` · ${dataBr(s.respondido_em)}` : ''}</span>{s.resposta}</div>}
              {s.minha && s.situacao === 'recebida' && (
                <button type="button" className="aj-sug-retirar" onClick={() => void retirar(s)}><Trash2 className="w-3.5 h-3.5" />Retirar</button>
              )}
            </article>
          ))}
        </div>
      )}
    </Grupo>
  </>);
}
