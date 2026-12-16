// Área de trabalho: a primeira tela do painel. Atalhos para tudo o que a pessoa pode abrir, agrupados por assunto,
// com uma busca só de opções e, ao lado, o que pede atenção agora e as novidades do OpenJus.
// O menu lateral continua existindo; esta tela é o mapa dele (resolve o "menu gigante" sem esconder nada).
import { useMemo, useState, useSyncExternalStore, type ComponentType } from 'react';
import { ArrowUpRight, Pin, PinOff, Search, X } from 'lucide-react';
import type { SessaoRito } from '../lib/api';
import { primeiroNome, saudacao } from '../lib/format';
import { Pagina } from '../ui/kit';
import { NOVIDADES } from '../lib/novidades';
import type { SecaoDestino } from '../components/RadarInicio';
import { NoticiasJuridicas } from '../components/NoticiasJuridicas';

export interface AtalhoArea {
  id: SecaoDestino;
  rotulo: string;
  icone: ComponentType<{ className?: string }>;
}

interface Props {
  sessao: SessaoRito;
  /** telas que esta pessoa pode abrir (o App já filtrou por permissão e cargo) */
  telas: AtalhoArea[];
  resumo: { criticas: number; prazos: number; leads: number; whatsapp: number };
  avisosDe: (id: SecaoDestino) => number;
  fixos: SecaoDestino[];
  maxFixos: number;
  onFixar: (id: SecaoDestino) => void;
  onIrPara: (id: SecaoDestino) => void;
  onBuscaGeral: () => void;
}

// o que cada tela faz, em uma linha (aparece no cartão e entra na busca)
const DESCRICAO: Partial<Record<SecaoDestino, string>> = {
  radar: 'O que pede atenção hoje: prazos, audiências e publicações.',
  agenda: 'Compromissos, audiências e tarefas no calendário.',
  quadro: 'Tarefas em colunas, arrastando de uma etapa para a outra.',
  atividades: 'As tarefas de todos: pauta da semana, atrasadas, concluídas e quem executa, revisa e acompanha.',
  workflows: 'Modelos de tarefas de cada rotina, com os prazos já contados.',
  prazos: 'Sua lista de prazos e tarefas, do mais urgente ao mais distante.',
  intimacoes: 'Publicações e intimações que chegaram, já com o prazo sugerido.',
  whatsapp: 'Conversas com clientes, com áudio transcrito e resposta sugerida.',
  assistente: 'O atendente automático que responde e faz a triagem.',
  clientes: 'Cadastro dos clientes, com casos, documentos e cobranças.',
  contatos: 'Quem procurou o escritório e ainda não virou cliente.',
  funil: 'Contatos em andamento, da primeira conversa ao contrato.',
  campanhas: 'Anúncios e de onde vêm os novos contatos.',
  importar: 'Traga clientes e processos de uma planilha ou de outro sistema.',
  processos: 'Todos os processos do escritório, com movimentações.',
  pecas: 'Escreva peças no editor, a partir dos seus modelos.',
  peticoes: 'Protocolo e acompanhamento do que foi peticionado.',
  jurisprudencia: 'Pesquise julgados e guarde os que servem ao caso.',
  calculos: 'Atualização monetária, previdenciário, trabalhista e outros.',
  previdenciario: 'Análise do CNIS por cliente: períodos, tempo, carência e regras.',
  creditos: 'Processos com precatório ou RPV identificados.',
  automacao: 'Regras que transformam publicação em prazo e tarefa.',
  documentos: 'Arquivos do escritório, organizados por cliente.',
  assinaturas: 'Envie contratos e procurações para assinatura eletrônica.',
  habilidades: 'Ensine à IA como o seu escritório resume, escreve ao cliente e peticiona.',
  cofre: 'Certificados digitais e senhas, guardados com criptografia.',
  financeiro: 'Receitas, despesas e o que há para receber.',
  caixa: 'O que deve entrar e sair nos próximos meses.',
  honorarios: 'Contratos de honorários e parcelas recebidas.',
  horas: 'Horas trabalhadas por caso e por pessoa.',
  despesas: 'Custas e despesas, com reembolso do cliente.',
  faturamento: 'Faturas emitidas e a emitir.',
  relatorios: 'Números do escritório: produção, carteira e resultados.',
  raiox: 'Sua carteira de processos lida em números.',
  jurimetria: 'Tempo e desfecho por vara, assunto e tribunal.',
  equipes: 'Equipes do escritório e quem cuida de quê.',
  equipe: 'Convide pessoas e defina o que cada uma acessa.',
  cargos: 'Modelos de permissão: recepção, estágio, advogado.',
  chat: 'Conversa interna da equipe.',
  bomdia: 'Resumo do dia enviado às 7h no WhatsApp.',
  auditoria: 'Quem fez o quê, e quando.',
  configuracoes: 'Sua conta, o escritório, integrações e aparência.',
};

const SECOES: Array<{ titulo: string; ids: SecaoDestino[] }> = [
  { titulo: 'Meu dia', ids: ['radar', 'agenda', 'atividades', 'prazos', 'quadro', 'workflows', 'intimacoes', 'whatsapp'] },
  { titulo: 'Clientes e atendimento', ids: ['clientes', 'contatos', 'funil', 'assistente', 'campanhas', 'importar'] },
  { titulo: 'Processos e peças', ids: ['processos', 'pecas', 'peticoes', 'jurisprudencia', 'calculos', 'previdenciario', 'creditos', 'automacao'] },
  { titulo: 'Documentos e assinatura', ids: ['documentos', 'assinaturas', 'cofre'] },
  { titulo: 'Financeiro e resultados', ids: ['financeiro', 'caixa', 'honorarios', 'horas', 'despesas', 'faturamento', 'relatorios', 'raiox', 'jurimetria'] },
  { titulo: 'Gestão do escritório', ids: ['equipes', 'equipe', 'cargos', 'chat', 'bomdia', 'habilidades', 'auditoria', 'configuracoes'] },
];

// a mesma largura em que a grade vira uma coluna só (openjus.css)
const ESTREITA = '(max-width: 1100px)';
const ouvirLargura = (avisar: () => void) => {
  const m = window.matchMedia(ESTREITA);
  m.addEventListener('change', avisar);
  return () => m.removeEventListener('change', avisar);
};
const telaEstreita = () => window.matchMedia(ESTREITA).matches;

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function PaginaAreaDeTrabalho({ sessao, telas, resumo, avisosDe, fixos, maxFixos, onFixar, onIrPara, onBuscaGeral }: Props) {
  const [busca, setBusca] = useState('');
  const porId = useMemo(() => new Map(telas.map((t) => [t.id, t])), [telas]);

  const secoes = useMemo(() => {
    const termo = semAcento(busca.trim());
    const usados = new Set<SecaoDestino>();
    const casa = (t: AtalhoArea) => !termo || semAcento(`${t.rotulo} ${DESCRICAO[t.id] || ''}`).includes(termo);
    const lista = SECOES.map((s) => ({
      titulo: s.titulo,
      itens: s.ids.map((id) => porId.get(id)).filter((t): t is AtalhoArea => !!t && casa(t)),
    }));
    for (const s of lista) for (const t of s.itens) usados.add(t.id);
    // tela nova no menu que ainda não foi encaixada numa seção: aparece no fim, não some
    const soltas = telas.filter((t) => !SECOES.some((s) => s.ids.includes(t.id)) && casa(t));
    if (soltas.length) lista.push({ titulo: 'Outras telas', itens: soltas });
    return lista.filter((s) => s.itens.length > 0);
  }, [busca, porId, telas]);

  const primeira = secoes[0]?.itens[0];
  const agora: Array<{ rotulo: string; valor: number; para: SecaoDestino; urgente?: boolean }> = [
    { rotulo: 'Urgentes no Radar', valor: resumo.criticas, para: 'radar', urgente: true },
    { rotulo: 'Prazos em aberto', valor: resumo.prazos, para: 'prazos' },
    { rotulo: 'Conversas aguardando', valor: resumo.whatsapp, para: 'whatsapp' },
    { rotulo: 'Contatos novos', valor: resumo.leads, para: 'contatos' },
  ].filter((a) => porId.has(a.para as SecaoDestino)) as Array<{ rotulo: string; valor: number; para: SecaoDestino; urgente?: boolean }>;

  // Notícias jurídicas: só para o escritório que está no piloto (sem a chave, o bloco não existe e nada é consultado).
  // Em tela estreita, as prioridades e as notícias sobem para antes do catálogo, na mesma ordem em que são lidas.
  const comNoticias = !!sessao.recursos?.noticias;
  const estreita = useSyncExternalStore(ouvirLargura, telaEstreita);
  const noTopo = comNoticias && estreita;
  const painelAgora = agora.length > 0 && (
    <section className="oj-at-painel" aria-label="Agora no escritório">
      <h2>Agora no escritório</h2>
      <ul className="oj-at-agora">
        {agora.map((a) => (
          <li key={a.rotulo}>
            <button type="button" onClick={() => onIrPara(a.para)}>
              <strong data-urgente={!!a.urgente && a.valor > 0}>{a.valor}</strong>
              <span>{a.rotulo}</span>
              <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.8} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
  const painelNoticias = comNoticias && <NoticiasJuridicas sessao={sessao} />;

  return (
    <Pagina>
      <header className="oj-at-topo">
        <div className="min-w-0">
          <p className="oj-at-saudacao">{saudacao()}, {primeiroNome(sessao.usuario.nome)}</p>
          <h1 className="k-titulo">Área de trabalho</h1>
        </div>
        <form
          className="oj-at-busca"
          role="search"
          onSubmit={(e) => { e.preventDefault(); if (primeira) onIrPara(primeira.id); }}
        >
          <Search className="w-4 h-4 shrink-0" strokeWidth={1.8} />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Pesquise a opção desejada"
            aria-label="Pesquisar uma opção da área de trabalho"
            autoFocus
          />
          {busca && (
            <button type="button" onClick={() => setBusca('')} aria-label="Limpar"><X className="w-3.5 h-3.5" /></button>
          )}
        </form>
      </header>

      <div className="oj-at-grade">
        {noTopo && <div className="oj-at-antes">{painelAgora}{painelNoticias}</div>}
        <div className="oj-at-principal">
          {secoes.map((s) => (
            <section key={s.titulo} aria-label={s.titulo}>
              <h2 className="oj-at-secao">{s.titulo}</h2>
              <div className="oj-at-atalhos">
                {s.itens.map((t) => {
                  const Icone = t.icone;
                  const avisos = avisosDe(t.id);
                  const fixado = fixos.includes(t.id);
                  return (
                    <div key={t.id} className="oj-at-atalho">
                      <button type="button" className="oj-at-abrir" onClick={() => onIrPara(t.id)}>
                        <span className="oj-at-icone"><Icone className="w-[19px] h-[19px]" /></span>
                        <span className="oj-at-nome">
                          {t.rotulo}
                          {avisos > 0 && <span className="oj-at-avisos" aria-label={`${avisos} avisos`}>{avisos}</span>}
                        </span>
                        <span className="oj-at-desc">{DESCRICAO[t.id] || ''}</span>
                      </button>
                      <button
                        type="button"
                        className="oj-at-fixar"
                        data-fixado={fixado}
                        onClick={() => onFixar(t.id)}
                        title={fixado ? 'Tirar do topo do menu' : `Fixar no topo do menu (até ${maxFixos})`}
                        aria-label={fixado ? `Tirar ${t.rotulo} do topo do menu` : `Fixar ${t.rotulo} no topo do menu`}
                        aria-pressed={fixado}
                      >
                        {fixado ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          {secoes.length === 0 && (
            <div className="oj-at-vazio">
              <p>Nenhuma opção com “{busca}”.</p>
              <button type="button" className="k-botao" onClick={onBuscaGeral}>
                Procurar clientes, processos e documentos
              </button>
            </div>
          )}
        </div>

        <aside className="oj-at-lateral">
          {!noTopo && painelAgora}
          {!noTopo && painelNoticias}

          <section className="oj-at-painel" aria-label="Novidades do OpenJus">
            <h2>Novidades do OpenJus</h2>
            <ul className="oj-at-novidades">
              {NOVIDADES.slice(0, 5).map((n) => {
                const abre = n.tela && porId.has(n.tela);
                return (
                  <li key={n.titulo}>
                    <time dateTime={n.data}>{n.data.slice(8, 10)}/{n.data.slice(5, 7)}</time>
                    <div>
                      {abre
                        ? <button type="button" onClick={() => onIrPara(n.tela!)}>{n.titulo}</button>
                        : <strong>{n.titulo}</strong>}
                      <p>{n.resumo}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>

          <button type="button" className="oj-at-dica" onClick={onBuscaGeral}>
            <Search className="w-4 h-4 shrink-0" strokeWidth={1.8} />
            <span>Procurar cliente, processo ou documento</span>
            <kbd>Ctrl K</kbd>
          </button>
        </aside>
      </div>
    </Pagina>
  );
}
