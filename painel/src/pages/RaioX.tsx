// RAIO-X — a carteira do escritório lida de ponta a ponta: processos das OABs escolhidas (a sua e as dos sócios),
// fase, réu, ritmo de novas ações, score e potencial de limite. Simulação sem compromisso: não há oferta aqui.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Info, Plus, RefreshCw, ScanSearch, Trash2 } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { raioXApi, type FaixaRX, type OabRaioX, type ProcessoRX, type ResultadoRX, type TelaRaioX } from '../lib/api-openjus';
import { Botao, Campo, Chips, dataBr, MESES_CURTOS, Modal, Pagina, Pilula, reais, Tabela, Topo, type Coluna } from '../ui/kit';
import { Ilustra } from '../ui/Ilustra';

const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
const FAIXA: Record<FaixaRX, string> = { alta: 'Alta', media: 'Média', baixa: 'Baixa', critica: 'Crítica' };
const TOM: Record<FaixaRX, 'ok' | 'alerta' | 'suave' | 'urgente'> = { alta: 'ok', media: 'alerta', baixa: 'suave', critica: 'urgente' };
const nivel = (v: number): [string, FaixaRX] => (v >= 750 ? ['Forte', 'alta'] : v >= 550 ? ['Bom', 'media'] : v >= 300 ? ['Regular', 'baixa'] : ['Fraco', 'critica']);
const pct = (v: number, d = 0) => `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: d })}%`;
const ARCO = 271;

function Medidor({ fracao, grande, pequeno, faixa }: { fracao: number; grande: string; pequeno: string; faixa?: FaixaRX }) {
  return (
    <div className="oj-medidor" data-faixa={faixa} role="img" aria-label={`${grande}, ${pequeno}`}>
      <svg viewBox="0 0 200 108" fill="none">
        <path className="oj-medidor-trilho" d="M14 100A86 86 0 0 1 186 100" strokeWidth="11" strokeLinecap="round" />
        <path className="oj-medidor-arco" d="M14 100A86 86 0 0 1 186 100" strokeWidth="11" strokeLinecap="round" strokeDasharray={`${Math.max(0, Math.min(1, fracao)) * ARCO} ${ARCO}`} />
      </svg>
      <div><b>{grande}</b><span>{pequeno}</span></div>
    </div>
  );
}

export function PaginaRaioX({ sessao }: { sessao: SessaoRito }) {
  const [tela, setTela] = useState<TelaRaioX | null>(null);
  const [sel, setSel] = useState<number[] | null>(null); // null = todas as prontas
  const [res, setRes] = useState<ResultadoRX | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [novo, setNovo] = useState(false);
  const [aberto, setAberto] = useState<ProcessoRX | null>(null);
  const [fase, setFase] = useState<'todas' | ProcessoRX['fase']>('todas');
  const varrendoAntes = useRef(false);

  async function carregar() {
    try { const t = await raioXApi.tela(); setTela(t); return t; }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível carregar o Raio-X.'); return null; }
  }
  async function calcular(ids: number[] | null, t = tela) {
    const prontas = (t?.oabs || []).filter((o) => o.situacao === 'pronta').map((o) => o.id);
    const usar = ids ? ids.filter((i) => prontas.includes(i)) : prontas;
    setCalculando(true);
    try { setRes(await raioXApi.resultado(usar)); setErro(null); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível calcular.'); }
    setCalculando(false);
  }
  useEffect(() => { void (async () => { const t = await carregar(); if (t && (t.oabs.some((o) => o.situacao === 'pronta'))) void calcular(null, t); })(); }, []);

  // enquanto alguma OAB está sendo varrida, acompanha o avanço; ao terminar, recalcula
  const varrendo = !!tela?.oabs.some((o) => o.situacao === 'varrendo' || o.situacao === 'pendente');
  useEffect(() => {
    if (!varrendo) { if (varrendoAntes.current) { varrendoAntes.current = false; void calcular(sel); } return undefined; }
    varrendoAntes.current = true;
    const t = window.setInterval(() => void carregar(), 3000);
    return () => window.clearInterval(t);
  }, [varrendo]);

  async function incluir(numero: string, uf: string) {
    try { await raioXApi.incluir(numero, uf); setNovo(false); setErro(null); await carregar(); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível incluir a OAB.'); setNovo(false); }
  }
  async function remover(o: OabRaioX) {
    if (!window.confirm(`Tirar a OAB ${o.numero}/${o.uf} do Raio-X? Ela continua contando no limite de ${tela?.limite_oabs} OABs do escritório.`)) return;
    try { await raioXApi.remover(o.id); const t = await carregar(); setSel(null); void calcular(null, t); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível remover.'); }
  }
  async function varrer(o: OabRaioX) {
    try { await raioXApi.varrer(o.id); await carregar(); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível atualizar.'); }
  }
  function alternar(id: number) {
    const prontas = (tela?.oabs || []).filter((o) => o.situacao === 'pronta').map((o) => o.id);
    const atual = sel ?? prontas;
    const prox = atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id];
    if (!prox.length) return;
    setSel(prox); void calcular(prox);
  }

  const marcadas = sel ?? (tela?.oabs || []).filter((o) => o.situacao === 'pronta').map((o) => o.id);
  const lista = useMemo(() => (res?.processos || []).filter((p) => fase === 'todas' || p.fase === fase), [res, fase]);
  const cumpr = res?.fases.find((f) => f.id === 'cumpr');
  const meses = useMemo(() => {
    const h = new Date();
    return (res?.ritmo.serie || []).map((_, i) => { const d = new Date(h.getFullYear(), h.getMonth() - (23 - i), 1); return `${MESES_CURTOS[d.getMonth()]}/${String(d.getFullYear()).slice(2)}`; });
  }, [res]);
  const maxMes = Math.max(1, ...(res?.ritmo.serie || [0]));
  const tend = res ? (res.ritmo.tendencia >= 1.1 ? ['Em alta', 'ok'] : res.ritmo.tendencia <= 0.9 ? ['Em queda', 'urgente'] : ['Estável', 'suave']) as [string, 'ok' | 'urgente' | 'suave'] : null;

  const colunas: Coluna<ProcessoRX>[] = [
    { id: 'proc', titulo: 'Processo', celula: (p) => <div className="min-w-0"><span className="oj-mono">{p.numero_cnj}</span><small className="block text-[12.5px] opacity-70 truncate max-w-[300px]">{[p.cliente, p.reu_nome].filter(Boolean).join(' × ') || p.classe || '—'}</small></div> },
    { id: 'fase', titulo: 'Fase', celula: (p) => <span className="oj-selo" data-tipo={p.fase === 'cumpr' ? 'precatorio' : p.fase === 'req' ? 'rpv' : undefined}>{p.fase_nome}</span>, ordem: (p) => p.fase },
    { id: 'reu', titulo: 'Réu', celula: (p) => p.reu_tipo },
    { id: 'score', titulo: 'Nota', celula: (p) => <Pilula tom={TOM[p.faixa]}><span className="oj-mono">{p.score}</span></Pilula>, ordem: (p) => p.score },
    { id: 'hon', titulo: 'Honorários', classe: 'text-right', celula: (p) => <span className="oj-mono">{reais(p.honorarios_centavos)}{p.origem_valor === 'estimado' ? ' *' : ''}</span>, ordem: (p) => p.honorarios_centavos },
    { id: 'lastro', titulo: 'Lastro', classe: 'text-right', celula: (p) => <b className="oj-mono font-medium">{reais(p.lastro_centavos)}</b>, ordem: (p) => p.lastro_centavos },
  ];

  const semOab = tela && !tela.oabs.length;
  return (
    <Pagina>
      <Topo titulo="Raio-X da carteira" sub="Quanto os honorários dos seus processos sustentam de crédito."
        lado={<Pilula semPonto>Simulação sem compromisso</Pilula>} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}

      {/* OABs que entram na conta */}
      {tela && (
        <section className="k-cartao oj-rx-oabs">
          <div className="oj-rx-oabs-cab">
            <div><h2 className="sl-cab-titulo">OABs na consulta</h2><p className="oj-ajuda" style={{ marginTop: 2 }}>Marque a sua e as dos sócios: os processos de todos entram juntos, sem repetir.</p></div>
            <span className="oj-contagem">{tela.usadas} de {tela.limite_oabs} OABs usadas</span>
          </div>
          <div className="oj-rx-lista">
            {tela.oabs.map((o) => {
              const pronta = o.situacao === 'pronta';
              return (
                <div key={o.id} className="oj-rx-oab" data-marcada={pronta && marcadas.includes(o.id)} data-situacao={o.situacao}>
                  <label>
                    <input type="checkbox" checked={pronta && marcadas.includes(o.id)} disabled={!pronta} onChange={() => alternar(o.id)} aria-label={`Incluir a OAB ${o.numero}/${o.uf} no cálculo`} />
                    <span className="min-w-0"><b className="oj-mono">OAB/{o.uf} {Number(o.numero).toLocaleString('pt-BR')}</b>
                      <small>{o.titular_nome || o.usuario_nome || 'Sócio'}{pronta ? ` · ${o.processos} ${o.processos === 1 ? 'processo' : 'processos'} no DJEN` : ''}</small></span>
                  </label>
                  {o.situacao === 'varrendo' || o.situacao === 'pendente' ? (
                    <span className="oj-rx-prog" role="progressbar" aria-valuenow={o.progresso} aria-valuemin={0} aria-valuemax={100} aria-label="Lendo publicações"><i style={{ width: `${Math.max(4, o.progresso)}%` }} /><em>{o.progresso}%</em></span>
                  ) : o.situacao === 'erro' ? (
                    <span className="flex items-center gap-2"><Pilula tom="urgente">Falhou</Pilula><button type="button" className="oj-seta" style={{ opacity: 1 }} aria-label="Tentar de novo" title={o.erro || undefined} onClick={() => void varrer(o)}><RefreshCw className="w-3.5 h-3.5" /></button></span>
                  ) : (
                    <span className="flex items-center gap-1">
                      <small className="oj-rx-quando">lida em {dataBr(o.varrida_em)}</small>
                      <button type="button" className="oj-seta" style={{ opacity: 1 }} aria-label="Ler as publicações de novo" onClick={() => void varrer(o)}><RefreshCw className="w-3.5 h-3.5" /></button>
                      {sessao.usuario.papel === 'dono' && <button type="button" className="oj-seta" style={{ opacity: 1 }} aria-label="Remover do Raio-X" onClick={() => void remover(o)}><Trash2 className="w-3.5 h-3.5" /></button>}
                    </span>
                  )}
                </div>
              );
            })}
            {tela.sugestoes.map((s) => (
              <div key={`${s.numero}${s.uf}`} className="oj-rx-oab" data-sugestao="true">
                <span className="min-w-0"><b className="oj-mono">OAB/{s.uf} {Number(s.numero).toLocaleString('pt-BR')}</b><small>{s.nome} · do cadastro da equipe</small></span>
                <Botao icone={Plus} onClick={() => void incluir(s.numero, s.uf)} disabled={tela.usadas >= tela.limite_oabs || (s.usuario_id !== sessao.usuario.id && !tela.pode_incluir_socio)}>Incluir</Botao>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            {tela.pode_incluir_socio && tela.usadas < tela.limite_oabs && <Botao icone={Plus} onClick={() => setNovo(true)}>Incluir OAB de sócio</Botao>}
            {varrendo && <span className="oj-ajuda" style={{ margin: 0 }}>Lendo {tela.meses} meses de publicações no DJEN. Leva alguns minutos; pode sair desta tela.</span>}
          </div>
        </section>
      )}

      {semOab && !tela.sugestoes.length && (
        <div className="oj-vazio-ilustrado"><Ilustra nome="creditos" /><h2>Comece pela sua OAB</h2>
          <p>Cadastre a sua inscrição em Configurações, Minha conta. Com ela, o Raio-X encontra os seus processos nas publicações do DJEN e soma os que já estão no sistema.</p></div>
      )}

      {res && res.n === 0 && !varrendo && !semOab && (
        <div className="oj-vazio-ilustrado"><Ilustra nome="vazio" /><h2>Nenhum processo encontrado ainda</h2>
          <p>Inclua uma OAB ou cadastre os processos do escritório. A busca por OAB enxerga quem teve publicação no DJEN nos últimos {tela?.meses} meses.</p></div>
      )}

      {res && res.n > 0 && (<>
        <div className="oj-rx-topo" data-calculando={calculando}>
          <section className="k-cartao oj-rx-potencial">
            <p className="oj-rx-sobre">Potencial de limite</p>
            <Medidor fracao={res.potencial_centavos / res.teto_centavos} grande={reais(res.potencial_centavos)} pequeno={`de até ${reais(res.teto_centavos)}`} />
            <p className="oj-ajuda">Estimativa a partir de {res.n} {res.n === 1 ? 'processo' : 'processos'} de {res.oabs.length} {res.oabs.length === 1 ? 'OAB' : 'OABs'}. Não é oferta nem aprovação de crédito.</p>
            <div className="oj-rx-trio">
              <div><b className="oj-mono">{res.n}</b><span>processos</span></div>
              <div><b className="oj-mono">{cumpr?.n ?? 0}</b><span>em cumprimento de sentença</span></div>
              <div><b className="oj-mono">{reais(res.honorarios_centavos, true)}</b><span>honorários estimados</span></div>
            </div>
          </section>

          <section className="k-cartao oj-rx-score">
            <div className="flex items-center justify-between gap-3"><h2 className="sl-cab-titulo">Score da carteira</h2><Pilula tom={TOM[res.faixa]}>Faixa {FAIXA[res.faixa].toLowerCase()}</Pilula></div>
            <Medidor fracao={res.score / 1000} grande={String(res.score)} pequeno="de 1000" faixa={res.faixa} />
            {([['Qualidade dos processos', '45%', res.fatores.processos, null], ['Ritmo de novas ações', '20%', res.fatores.ritmo, `${res.ritmo.media_mensal.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} por mês`],
              ['Êxito histórico', '20%', res.fatores.exito, 'premissa de 60%'], ['Diversificação entre réus', '15%', res.fatores.diversificacao, null]] as const).map(([n, peso, v, nota]) => {
              const [rot, fx] = nivel(v);
              return <div key={n} className="oj-rx-fator"><span>{n}<small> · peso {peso}{nota ? ` · ${nota}` : ''}</small></span><i><em data-faixa={fx} style={{ width: `${Math.max(3, Math.min(100, v / 10))}%` }} /></i><Pilula tom={TOM[fx]} semPonto>{rot}</Pilula></div>;
            })}
          </section>
        </div>

        <div className="oj-rx-duas">
          <section className="k-cartao" style={{ padding: 20 }}>
            <div className="flex items-center justify-between gap-3"><h2 className="sl-cab-titulo">Ações ajuizadas por mês</h2>{tend && <Pilula tom={tend[1]}>{tend[0]}</Pilula>}</div>
            <p className="oj-ajuda" style={{ marginTop: 2 }}>Média de {res.ritmo.media_mensal.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} por mês em 24 meses. Quanto mais constante a entrada de ações novas, melhor a nota.</p>
            <div className="oj-rx-barras" role="img" aria-label="Ações ajuizadas em cada um dos últimos 24 meses">
              {res.ritmo.serie.map((v, i) => <span key={i} title={`${meses[i]}: ${v} ${v === 1 ? 'ação' : 'ações'}`} style={{ height: v ? `${Math.max(4, (v / maxMes) * 100)}%` : '2px' }} data-zero={v === 0} />)}
              <i style={{ bottom: `${(res.ritmo.media_mensal / maxMes) * 100}%` }} />
            </div>
            <div className="oj-rx-eixo">{meses.map((m, i) => <span key={i}>{i % 6 === 0 || i === 23 ? m : ''}</span>)}</div>
          </section>

          <section className="k-cartao" style={{ padding: 20 }}>
            <h2 className="sl-cab-titulo">Quanto cada fase libera</h2>
            <table className="oj-rx-fases">
              <thead><tr><th>Fase</th><th>Processos</th><th>Libera até</th><th>Lastro</th></tr></thead>
              <tbody>{res.fases.map((f) => <tr key={f.id} data-destaque={f.id === 'cumpr'}><td>{f.nome}</td><td className="oj-mono">{f.n}</td><td className="oj-mono">{f.conv ? pct(f.conv) : '—'}</td><td className="oj-mono">{reais(f.lastro_centavos, true)}</td></tr>)}</tbody>
              <tfoot><tr><td>Lastro reconhecido</td><td className="oj-mono">{res.n}</td><td /><td className="oj-mono">{reais(res.lastro_bruto_centavos, true)}</td></tr>
                <tr><td colSpan={3}>Após a trava de concentração (nenhum processo acima de 30%)</td><td className="oj-mono">{reais(res.lastro_centavos, true)}</td></tr></tfoot>
            </table>
            {res.reus.length > 0 && <>
              <h2 className="sl-cab-titulo" style={{ marginTop: 18 }}>Lastro por réu</h2>
              <ul className="oj-rx-reus">{res.reus.slice(0, 4).map((r) => <li key={r.nome}><span>{r.nome}<small>{r.tipo}</small></span><i><em style={{ width: `${Math.max(4, (r.lastro_centavos / (res.reus[0].lastro_centavos || 1)) * 100)}%` }} /></i><b className="oj-mono">{reais(r.lastro_centavos, true)}</b></li>)}</ul>
            </>}
          </section>
        </div>

        <section>
          <div className="flex items-center justify-between gap-3 flex-wrap" style={{ marginBottom: 12 }}>
            <h2 className="sl-cab-titulo">Processos</h2>
            <Chips<'todas' | ProcessoRX['fase']> valor={fase} onChange={setFase} opcoes={[{ id: 'todas', rotulo: 'Todas', qtd: res.n }, ...res.fases.map((f) => ({ id: f.id, rotulo: f.nome, qtd: f.n }))]} />
          </div>
          <div className="k-tabela-caixa" style={{ border: '1px solid var(--sl-linha)' }}>
            <Tabela colunas={colunas} linhas={lista} chave={(p) => p.numero_cnj} onLinha={setAberto} reiniciarCom={fase} rotulo="processos" porPagina={15} />
          </div>
          {res.sem_valor > 0 && <p className="oj-ajuda">* Sem valor da causa: honorários pela mediana da matéria, com desconto de 50%.</p>}
        </section>

        <section className="oj-nota oj-rx-avisos"><Info className="w-4 h-4 mt-0.5 shrink-0" /><ul>{res.avisos.map((a) => <li key={a}>{a}</li>)}</ul></section>
      </>)}

      {novo && tela && <NovaOab onFechar={() => setNovo(false)} onIncluir={(n, uf) => void incluir(n, uf)} restam={tela.limite_oabs - tela.usadas} />}
      {aberto && <Detalhe p={aberto} onFechar={() => setAberto(null)} />}
    </Pagina>
  );
}

function NovaOab({ onFechar, onIncluir, restam }: { onFechar: () => void; onIncluir: (numero: string, uf: string) => void; restam: number }) {
  const [numero, setNumero] = useState(''); const [uf, setUf] = useState('SP'); const [ok, setOk] = useState(false);
  return (
    <Modal titulo="Incluir OAB de sócio" onFechar={onFechar} largura={460}
      rodape={<><span className="flex-1" /><Botao onClick={onFechar}>Cancelar</Botao><Botao escuro icone={ScanSearch} disabled={!numero || !ok} onClick={() => onIncluir(numero, uf)}>Incluir e ler publicações</Botao></>}>
      <div className="k-form p-5">
        <div className="k-form k-form-2">
          <Campo rotulo="Número da OAB"><input autoFocus className="k-input oj-mono" inputMode="numeric" value={numero} maxLength={7} onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))} /></Campo>
          <Campo rotulo="Seccional"><select value={uf} onChange={(e) => setUf(e.target.value)}>{UFS.map((u) => <option key={u}>{u}</option>)}</select></Campo>
        </div>
        <label className="oj-check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /><span>Esta inscrição é de um sócio ou advogado deste escritório, que sabe desta consulta.</span></label>
        <p className="oj-ajuda">Uma OAB só pode estar no Raio-X de um escritório. Cada consulta fica registrada, e o escritório tem {restam} {restam === 1 ? 'inclusão restante' : 'inclusões restantes'}: a OAB removida continua contando.</p>
      </div>
    </Modal>
  );
}

function Detalhe({ p, onFechar }: { p: ProcessoRX; onFechar: () => void }) {
  const barra = (n: string, v: number, peso: string) => <div className="oj-rx-fator" key={n}><span>{n}<small> · {peso}</small></span><i><em data-faixa={p.faixa} style={{ width: `${Math.max(3, v * 100)}%` }} /></i><span className="oj-mono">{pct(v)}</span></div>;
  return (
    <Modal titulo={p.numero_cnj} sub={[p.cliente, p.reu_nome].filter(Boolean).join(' × ') || p.classe || undefined} onFechar={onFechar} largura={520}
      rodape={<><span className="flex-1" />{p.processo_id && <Botao onClick={() => { onFechar(); window.dispatchEvent(new CustomEvent('rito:abrir-processo', { detail: p.processo_id })); }}>Abrir processo</Botao>}<Botao escuro onClick={onFechar}>Fechar</Botao></>}>
      <div className="k-form p-5">
        <div className="flex gap-2 flex-wrap">
          <Pilula tom={TOM[p.faixa]}>Nota {p.score} · {FAIXA[p.faixa]}</Pilula>
          <Pilula semPonto>{p.origem === 'cadastrado' ? 'Cadastrado no escritório' : 'Encontrado no DJEN'}</Pilula>
          {p.parado && <Pilula tom="alerta">Sem andamento há 180 dias</Pilula>}{p.suspenso && <Pilula tom="alerta">Suspenso</Pilula>}
          {p.oabs.map((o) => <Pilula key={o} semPonto>OAB {o}</Pilula>)}
        </div>
        <ul className="oj-rx-passos">
          {p.origem_valor === 'estimado'
            ? <li><span>Valor da causa</span><span>não informado (mediana de {p.materia_nome.toLowerCase()}, com desconto)</span></li>
            : <li><span>Valor da causa</span><span className="oj-mono">{p.valor_causa_centavos ? reais(p.valor_causa_centavos) : 'contrato cadastrado'}</span></li>}
          <li data-total="true"><span>Honorários estimados{p.origem_valor === 'contrato' ? ' (pelo contrato)' : ''}</span><span className="oj-mono">{reais(p.honorarios_centavos)}</span></li>
          <li><span>× conversão da fase, {p.fase_nome.toLowerCase()}</span><span className="oj-mono">{pct(p.conv)}</span></li>
          <li><span>× nota do processo</span><span className="oj-mono">{p.score} de 1000</span></li>
          <li data-total="true"><span>Lastro reconhecido</span><span className="oj-mono">{reais(p.lastro_centavos)}</span></li>
          <li><span>Recebimento estimado em</span><span className="oj-mono">{p.meses} meses</span></li>
        </ul>
        <div>{barra('Êxito', p.p_exito, '40%')}{barra('Recebimento', p.p_receb, `30% · ${p.reu_tipo.toLowerCase()}`)}{barra('Liquidez', p.liquidez, '30%')}</div>
        {p.origem === 'djen' && <p className="oj-ajuda"><Check className="w-3.5 h-3.5 inline -mt-0.5" /> Cadastre este processo e o contrato de honorários para trocar a estimativa pelo valor real.</p>}
      </div>
    </Modal>
  );
}
