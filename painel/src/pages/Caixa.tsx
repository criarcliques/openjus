// PREVISÃO DE CAIXA — o que o escritório tem a receber mês a mês, o êxito esperado e os meses em que o contratado
// não cobre o custo fixo.
import { useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, Hourglass, PiggyBank, TrendingUp, Wallet } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { caixaApi, type ItemCaixa, type MesCaixa, type PrevisaoCaixa } from '../lib/api-openjus';
import { formatarCentavosInput, parseReaisParaCentavos } from '../lib/format';
import { Botao, Campo, Chips, dataBr, Grupo, Kpi, MESES_CURTOS, Modal, Pagina, Pilula, reais, Tabela, Topo, type Coluna } from '../ui/kit';
import { Ilustra } from '../ui/Ilustra';

const rotMes = (m: string) => `${MESES_CURTOS[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;

function Grafico({ meses, custo, sel, onSel }: { meses: MesCaixa[]; custo: number | null; sel: string; onSel: (m: string) => void }) {
  const max = Math.max(1, custo || 0, ...meses.map((m) => m.firme_centavos + m.exito_centavos));
  return (
    <div className="oj-caixa-grafico" role="list" aria-label="Recebimentos previstos por mês">
      {custo ? <div className="oj-caixa-custo" style={{ bottom: `calc(28px + ${(custo / max) * 100}% * 0.82)` }}><span>Custo fixo {reais(custo, true)}</span></div> : null}
      {meses.map((m) => (
        <button key={m.mes} type="button" role="listitem" className="oj-caixa-col" data-sel={sel === m.mes} data-alerta={m.alerta} onClick={() => onSel(m.mes)}
          aria-label={`${rotMes(m.mes)}: ${reais(m.firme_centavos)} contratado${m.exito_centavos ? `, ${reais(m.exito_centavos)} de êxito esperado` : ''}${m.alerta ? '. Abaixo do custo fixo' : ''}`}>
          <span className="oj-caixa-valor oj-mono">{reais(m.firme_centavos, true)}</span>
          <span className="oj-caixa-barras">
            {m.exito_centavos > 0 && <i data-tipo="exito" style={{ height: `${(m.exito_centavos / max) * 100}%` }} />}
            <i data-tipo="firme" style={{ height: m.firme_centavos ? `${Math.max(2, (m.firme_centavos / max) * 100)}%` : '2px' }} />
          </span>
          <span className="oj-caixa-mes">{rotMes(m.mes)}</span>
        </button>
      ))}
    </div>
  );
}

export function PaginaCaixa({ sessao }: { sessao: SessaoRito }) {
  const [meses, setMeses] = useState<'6' | '12'>('6');
  const [d, setD] = useState<PrevisaoCaixa | null>(null);
  const [sel, setSel] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [custoAberto, setCustoAberto] = useState(false);
  const [exito, setExito] = useState<ItemCaixa | null>(null);
  const dono = sessao.usuario.papel === 'dono';

  async function carregar() {
    try { const r = await caixaApi.ler(Number(meses)); setD(r); setSel((s) => (r.meses.some((m) => m.mes === s) ? s : (r.meses.find((m) => m.itens.length) || r.meses[0])?.mes || '')); setErro(null); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível carregar a previsão.'); }
  }
  useEffect(() => { void carregar(); }, [meses]);

  const mes = d?.meses.find((m) => m.mes === sel);
  const colunas: Coluna<ItemCaixa>[] = [
    { id: 'venc', titulo: 'Quando', celula: (i) => <span className="oj-mono">{dataBr(i.vencimento)}</span> },
    { id: 'cli', titulo: 'Cliente', celula: (i) => <div>{i.cliente_nome}<small className="block text-[12.5px] opacity-70">{i.descricao}{i.parcela ? ` · parcela ${i.parcela}` : ''}</small></div> },
    { id: 'tipo', titulo: 'Tipo', celula: (i) => (i.tipo === 'exito' ? <Pilula tom="alerta">Êxito esperado{i.chance_exito != null ? ` · ${i.chance_exito}%` : ''}</Pilula> : <Pilula tom="ok">Contratado</Pilula>) },
    { id: 'valor', titulo: 'Valor', classe: 'text-right', celula: (i) => <span className="oj-mono">{reais(i.valor_centavos)}</span> },
  ];
  const semNada = d && !d.totais.firme_centavos && !d.totais.exito_centavos && !d.atrasado.total_centavos && !d.sem_data.itens.length;

  return (
    <Pagina>
      <Topo titulo="Previsão de caixa" sub="O que está contratado para entrar, mês a mês."
        acoes={<div className="oj-acoes-linha">
          <Chips<'6' | '12'> opcoes={[{ id: '6', rotulo: '6 meses' }, { id: '12', rotulo: '12 meses' }]} valor={meses} onChange={setMeses} />
          {dono && <Botao icone={PiggyBank} onClick={() => setCustoAberto(true)}>{d?.custo_fixo_mensal_centavos ? 'Custo fixo' : 'Informar custo fixo'}</Botao>}
        </div>} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      {!d ? <div className="k-vazio">Carregando…</div> : semNada ? (
        <div className="oj-vazio-ilustrado"><Ilustra nome="caixa" /><h2>Sem recebimentos previstos</h2>
          <p>Cadastre os contratos de honorários no Financeiro, com valor e vencimento. A previsão se monta sozinha.</p></div>
      ) : (<>
        {d.totais.meses_em_alerta > 0 && (
          <div className="k-aviso" data-tom="alerta"><AlertTriangle className="w-4 h-4 mt-0.5" />
            <span>{d.totais.meses_em_alerta === 1 ? 'Em 1 mês' : `Em ${d.totais.meses_em_alerta} meses`} o que está contratado não cobre o custo fixo: {d.meses.filter((m) => m.alerta).map((m) => `${rotMes(m.mes)} (${reais(m.saldo_centavos || 0)})`).join(', ')}.</span></div>
        )}
        <div className="oj-kpis">
          <Kpi icone={Wallet} rotulo={`Contratado (${meses} meses)`} valor={reais(d.totais.firme_centavos)} />
          <Kpi icone={TrendingUp} rotulo="Êxito esperado no período" valor={reais(d.totais.exito_centavos)} nota="Expectativa, não entra no saldo" />
          <Kpi icone={CalendarClock} rotulo="Vencido e não recebido" valor={reais(d.atrasado.total_centavos)} tom={d.atrasado.total_centavos ? 'urgente' : undefined} />
          <Kpi icone={Hourglass} rotulo="Êxitos sem previsão" valor={d.sem_data.itens.filter((i) => i.tipo === 'exito').length} nota="Informe a data esperada" />
        </div>

        <section className="k-cartao">
          <div className="oj-caixa-legenda"><span data-tipo="firme">Contratado</span><span data-tipo="exito">Êxito esperado</span>{d.custo_fixo_mensal_centavos ? <span data-tipo="custo">Custo fixo</span> : null}</div>
          <Grafico meses={d.meses} custo={d.custo_fixo_mensal_centavos} sel={sel} onSel={setSel} />
        </section>

        {mes && (
          <Grupo pasta titulo={`Entradas de ${rotMes(mes.mes)}`} extra={mes.alerta ? <Pilula tom="urgente">Faltam {reais(-(mes.saldo_centavos || 0))} para o custo fixo</Pilula> : undefined}>
            <Tabela colunas={colunas} linhas={mes.itens} chave={(i) => `${i.honorario_id}-${i.parcela || i.tipo}`} rotulo="entradas" reiniciarCom={sel}
              onLinha={(i) => { if (i.tipo === 'exito') setExito(i); }} vazio={<p className="oj-tabela-vazia">Nada previsto para este mês.</p>} />
          </Grupo>
        )}
        {d.sem_data.itens.length > 0 && (
          <Grupo pasta titulo="Sem data prevista">
            <Tabela colunas={colunas} linhas={d.sem_data.itens} chave={(i) => `${i.honorario_id}-${i.parcela || i.tipo}`} rotulo="contratos" onLinha={(i) => { if (i.tipo === 'exito') setExito(i); }} />
            <p className="oj-ajuda px-4 pb-3">Toque em um êxito para informar quando o escritório espera receber e com que chance.</p>
          </Grupo>
        )}
        {d.atrasado.itens.length > 0 && (
          <Grupo pasta titulo="Vencido e não recebido"><Tabela colunas={colunas} linhas={d.atrasado.itens} chave={(i) => `${i.honorario_id}-${i.parcela || i.tipo}`} rotulo="parcelas" /></Grupo>
        )}
        <p className="oj-ajuda">{d.aviso}</p>
      </>)}

      {custoAberto && d && <CustoFixo atual={d.custo_fixo_mensal_centavos} onFechar={() => setCustoAberto(false)} onSalvo={() => { setCustoAberto(false); void carregar(); }} />}
      {exito && <PrevisaoExito item={exito} onFechar={() => setExito(null)} onSalvo={() => { setExito(null); void carregar(); }} />}
    </Pagina>
  );
}

function CustoFixo({ atual, onFechar, onSalvo }: { atual: number | null; onFechar: () => void; onSalvo: () => void }) {
  const [v, setV] = useState(atual ? formatarCentavosInput(atual) : '');
  const [erro, setErro] = useState<string | null>(null);
  async function salvar() {
    try { await caixaApi.custoFixo(v.trim() ? parseReaisParaCentavos(v) : null); onSalvo(); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível salvar.'); }
  }
  return (
    <Modal titulo="Custo fixo mensal" onFechar={onFechar} largura={440} rodape={<><span className="flex-1" /><Botao onClick={onFechar}>Cancelar</Botao><Botao escuro onClick={() => void salvar()}>Salvar</Botao></>}>
      <div className="k-form p-5">
        {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
        <Campo rotulo="Quanto o escritório gasta por mês (R$)"><input autoFocus className="k-input" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder="0,00" /></Campo>
        <p className="oj-ajuda">Aluguel, folha, sistemas, contador. Com esse número a tela avisa os meses em que o contratado não cobre o custo. Deixe vazio para desligar o alerta.</p>
      </div>
    </Modal>
  );
}

function PrevisaoExito({ item, onFechar, onSalvo }: { item: ItemCaixa; onFechar: () => void; onSalvo: () => void }) {
  const [quando, setQuando] = useState(item.vencimento?.slice(0, 10) || '');
  const [chance, setChance] = useState(item.chance_exito != null ? String(item.chance_exito) : '');
  const [erro, setErro] = useState<string | null>(null);
  async function salvar() {
    try { await caixaApi.previsao(item.honorario_id, quando || null, chance === '' ? null : Number(chance)); onSalvo(); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível salvar.'); }
  }
  return (
    <Modal titulo="Êxito esperado" sub={`${item.cliente_nome} · ${item.descricao}`} onFechar={onFechar} largura={460}
      rodape={<><span className="flex-1" /><Botao onClick={onFechar}>Cancelar</Botao><Botao escuro onClick={() => void salvar()}>Salvar</Botao></>}>
      <div className="k-form p-5">
        {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
        <p className="oj-ajuda">Valor cheio do êxito: <b className="oj-mono">{reais(item.valor_cheio_centavos || item.valor_centavos)}</b>{item.numero_cnj ? <> · <span className="oj-mono">{item.numero_cnj}</span></> : null}</p>
        <div className="k-form k-form-2">
          <Campo rotulo="Quando espera receber"><input type="date" className="k-input" value={quando} onChange={(e) => setQuando(e.target.value)} /></Campo>
          <Campo rotulo="Chance (%)"><input className="k-input" inputMode="numeric" value={chance} maxLength={3} onChange={(e) => setChance(e.target.value.replace(/\D/g, ''))} placeholder="Ex.: 60" /></Campo>
        </div>
        <p className="oj-ajuda">Com a chance informada, a previsão mostra o valor pesado por ela. Sem chance, mostra o valor cheio.</p>
      </div>
    </Modal>
  );
}
