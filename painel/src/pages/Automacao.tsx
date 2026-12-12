// AUTOMAÇÃO — publicação nova vira prazo e tarefa sozinha. Aqui se liga, desliga e confere o que foi criado.
import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Sparkles, Zap } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { automacaoApi, type ConfigAutomacao, type ItemAutomacao } from '../lib/api-openjus';
import { dataBr, Grupo, Migalha, Pagina, Pilula, Tabela, Topo, Vazio, type Coluna } from '../ui/kit';

function Chave({ ligado, onMudar, rotulo, ajuda, desabilitado }: { ligado: boolean; onMudar: (v: boolean) => void; rotulo: string; ajuda: string; desabilitado?: boolean }) {
  return (
    <label className="oj-chave" data-desabilitado={desabilitado}>
      <span className="min-w-0"><b>{rotulo}</b><small>{ajuda}</small></span>
      <input type="checkbox" role="switch" checked={ligado} disabled={desabilitado} onChange={(e) => onMudar(e.target.checked)} />
    </label>
  );
}

export function PaginaAutomacao({ sessao }: { sessao: SessaoRito }) {
  const dono = sessao.usuario.papel === 'dono';
  const [cfg, setCfg] = useState<ConfigAutomacao | null>(null);
  const [itens, setItens] = useState<ItemAutomacao[]>([]);
  const [erro, setErro] = useState<string | null>(null);

  async function carregar() {
    try {
      const [c, h] = await Promise.all([automacaoApi.config(), automacaoApi.historico()]);
      setCfg(c); setItens(h.itens); setErro(null);
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível carregar a automação.'); }
  }
  useEffect(() => { void carregar(); }, []);
  async function mudar(m: Partial<ConfigAutomacao>) {
    try { setCfg(await automacaoApi.salvar(m)); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível salvar.'); }
  }
  async function conferir(prazoId: number) {
    try { await automacaoApi.conferir(prazoId); await carregar(); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível marcar como conferido.'); }
  }
  const aConferir = itens.filter((i) => i.prazo_id && !i.conferido_em).length;

  const colunas: Coluna<ItemAutomacao>[] = [
    { id: 'pub', titulo: 'Publicação', celula: (i) => (
      <div className="k-celula-nome"><Sparkles className="w-4 h-4 shrink-0 k-suave" strokeWidth={1.7} />
        <div className="min-w-0 max-w-[520px]"><b>{i.decisao?.providencia || i.tarefa_titulo || 'Publicação'}</b>
          <small><span className="oj-mono">{i.numero_cnj}</span>{i.sigla_tribunal ? ` · ${i.sigla_tribunal}` : ''}{i.tipo_documento ? ` · ${i.tipo_documento}` : ''}</small>
          {i.decisao?.divergencia && <small className="text-[var(--sl-acento)]">{i.decisao.divergencia}</small>}</div></div>
    ) },
    { id: 'prazo', titulo: 'Prazo', largura: 150, celula: (i) => (i.vencimento
      ? <span className="tabular-nums">{dataBr(i.vencimento)}<small className="block k-suave">{i.decisao?.dias} dias {i.decisao?.dias_uteis ? 'úteis' : 'corridos'}</small></span>
      : <span className="k-suave">Sem prazo</span>) },
    { id: 'fonte', titulo: 'Lido por', largura: 110, celula: (i) => <Pilula semPonto tom="suave">{i.fonte === 'ia' ? 'IA + regras' : 'Regras'}</Pilula> },
    { id: 'acao', titulo: '', classe: 'k-acao', celula: (i) => (!i.prazo_id ? null : i.conferido_em
      ? <Pilula tom="ok">Conferido</Pilula>
      : sessao.permissoes.advogado ? <button type="button" className="sl-btn-escuro sl-btn-mini" onClick={() => void conferir(i.prazo_id!)}><Check className="w-3.5 h-3.5" /> Conferi</button> : <Pilula tom="alerta">A conferir</Pilula>) },
  ];

  return (
    <Pagina>
      <Topo linha={<Migalha para="intimacoes" rotulo="Intimações" />} titulo="Automação de publicações"
        sub="Cada intimação nova é lida, o prazo é calculado pelo calendário do tribunal e a tarefa entra no Quadro, com responsável."
        lado={aConferir > 0 ? <Pilula tom="alerta">{aConferir === 1 ? '1 prazo a conferir' : `${aConferir} prazos a conferir`}</Pilula> : undefined} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      <div className="oj-nota"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />O prazo criado é uma sugestão calculada. Confira nos autos e marque "Conferi": a responsabilidade pelo prazo continua sendo do advogado.</div>

      {cfg && (
        <Grupo cartao icone={Zap} titulo="Como funciona">
          <div className="grid gap-2 p-1">
            <Chave ligado={cfg.automacao_publicacoes} desabilitado={!dono} onMudar={(v) => void mudar({ automacao_publicacoes: v })}
              rotulo="Criar prazo e tarefa quando chegar publicação" ajuda="Desligado, as intimações continuam chegando ao Radar e você cria o prazo à mão." />
            <Chave ligado={cfg.automacao_com_ia} desabilitado={!dono || !cfg.automacao_publicacoes} onMudar={(v) => void mudar({ automacao_com_ia: v })}
              rotulo="Ler o texto com a IA do escritório" ajuda="Usa a IA escolhida em Configurações (Ollama no próprio servidor, por padrão). Dados pessoais são trocados por marcadores antes do envio. Sem IA, valem as regras." />
            {!dono && <small className="k-suave">Só o responsável pelo escritório muda estas opções.</small>}
          </div>
        </Grupo>
      )}

      <Grupo pasta icone={Sparkles} titulo="O que a automação criou">
        <Tabela colunas={colunas} linhas={itens} chave={(i) => String(i.id)} porPagina={12} rotulo="publicações"
          vazio={<Vazio icone={Sparkles} titulo="Nada ainda">Quando chegar a próxima intimação, o prazo e a tarefa aparecem aqui.</Vazio>} />
      </Grupo>
    </Pagina>
  );
}
