// BOM DIA — o resumo do dia que cada pessoa recebe no WhatsApp de manhã. Aqui se liga, escolhe a hora e vê a prévia.
import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Send, Sunrise } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { bomDiaApi, type ConfigBomDia, type TelaBomDia } from '../lib/api-openjus';
import { Botao, dataBr, Grupo, Pagina, Pilula, Topo } from '../ui/kit';
import { Ilustra } from '../ui/Ilustra';

function Chave({ ligado, onMudar, rotulo, ajuda, desabilitado }: { ligado: boolean; onMudar: (v: boolean) => void; rotulo: string; ajuda: string; desabilitado?: boolean }) {
  return (
    <label className="oj-chave" data-desabilitado={desabilitado}>
      <span className="min-w-0"><b>{rotulo}</b><small>{ajuda}</small></span>
      <input type="checkbox" role="switch" checked={ligado} disabled={desabilitado} onChange={(e) => onMudar(e.target.checked)} />
    </label>
  );
}
const SIT = { enviado: ['Enviado', 'ok'], sem_pendencias: ['Sem pendências', 'suave'], falhou: ['Falhou', 'urgente'] } as const;

export function PaginaBomDia(_p: { sessao: SessaoRito }) {
  const [d, setD] = useState<TelaBomDia | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function carregar() {
    try { setD(await bomDiaApi.ler()); setErro(null); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível carregar.'); }
  }
  useEffect(() => { void carregar(); }, []);
  async function mudar(c: Partial<ConfigBomDia>) {
    if (!d) return;
    setD({ ...d, config: { ...d.config, ...c } });
    try { await bomDiaApi.config(c); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível salvar.'); void carregar(); }
  }
  async function eu(receber: boolean) {
    if (!d) return;
    setD({ ...d, eu: { ...d.eu, receber } });
    try { await bomDiaApi.eu(receber); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível salvar.'); void carregar(); }
  }
  async function teste() {
    setEnviando(true); setOk(null); setErro(null);
    try { await bomDiaApi.teste(); setOk('Enviado para o seu WhatsApp.'); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível enviar.'); }
    setEnviando(false);
  }

  return (
    <Pagina>
      <Topo titulo="Bom dia do escritório" sub="O resumo do dia no WhatsApp de cada pessoa, toda manhã."
        lado={d ? <Pilula tom={d.config.ligado ? 'ok' : 'suave'}>{d.config.ligado ? `Ligado · ${String(d.config.hora).padStart(2, '0')}h` : 'Desligado'}</Pilula> : undefined} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      {ok && <div className="k-aviso" data-tom="ok"><Check className="w-4 h-4 mt-0.5" />{ok}</div>}
      {!d ? <div className="k-vazio">Carregando…</div> : (
        <div className="oj-bomdia">
          <div className="oj-bomdia-esq">
            <Grupo titulo="Como funciona" icone={Sunrise}>
              <div className="oj-lista">
                <Chave ligado={d.config.ligado} desabilitado={!d.pode_configurar} onMudar={(v) => void mudar({ ligado: v })} rotulo="Enviar o Bom dia"
                  ajuda={d.pode_configurar ? 'Sai pelo WhatsApp conectado do escritório, para o celular do cadastro de cada pessoa.' : 'Só o responsável pelo escritório liga ou desliga.'} />
                <label className="oj-chave" data-desabilitado={!d.pode_configurar}>
                  <span className="min-w-0"><b>Horário</b><small>No fuso do escritório. Se o servidor estiver fora do ar, envia até 3 horas depois.</small></span>
                  <select className="oj-hora" value={d.config.hora} disabled={!d.pode_configurar} onChange={(e) => void mudar({ hora: Number(e.target.value) })} aria-label="Horário do envio">
                    {[5, 6, 7, 8, 9, 10, 11].map((h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
                  </select>
                </label>
                <Chave ligado={d.config.dias_uteis} desabilitado={!d.pode_configurar} onMudar={(v) => void mudar({ dias_uteis: v })} rotulo="Só de segunda a sexta" ajuda="Desligado, envia também no sábado e no domingo." />
                <Chave ligado={d.config.enviar_sem_pendencias} desabilitado={!d.pode_configurar} onMudar={(v) => void mudar({ enviar_sem_pendencias: v })} rotulo="Avisar também quando não há nada"
                  ajuda="Ligado, a pessoa recebe a confirmação de que o dia está livre." />
                <Chave ligado={d.eu.receber} onMudar={(v) => void eu(v)} rotulo="Quero receber o meu" ajuda={d.eu.tem_telefone ? 'Vale só para você.' : 'Cadastre o seu celular em Configurações, Minha conta, para receber.'} />
              </div>
            </Grupo>

            {d.equipe && (
              <Grupo titulo="Quem recebe">
                <ul className="oj-lista">
                  {d.equipe.map((p) => (
                    <li key={p.id} className="oj-linha">
                      <span className="min-w-0"><b>{p.nome}</b><small>{!p.tem_telefone ? 'Sem celular no cadastro' : !p.bom_dia ? 'Preferiu não receber' : 'Recebe'}</small></span>
                      {p.ultimo && <Pilula tom={SIT[p.ultimo as keyof typeof SIT]?.[1]}>{SIT[p.ultimo as keyof typeof SIT]?.[0] || p.ultimo}</Pilula>}
                    </li>
                  ))}
                </ul>
              </Grupo>
            )}
            <p className="oj-ajuda">
              O texto traz o que fazer e o número do processo, sem nome de parte nem conteúdo de publicação. Com a API oficial do WhatsApp (Meta), mensagem iniciada pelo
              escritório fora da janela de 24 horas exige modelo aprovado, e a Meta cobra por ela. Com conexão por QR code não há esse custo.
            </p>
          </div>

          <div className="oj-bomdia-dir">
            <div className="oj-fone" aria-label="Prévia da mensagem de hoje">
              <div className="oj-fone-topo"><Ilustra nome="bomdia" />{String(d.config.hora).padStart(2, '0')}:00</div>
              <div className="oj-balao">{d.previa}</div>
            </div>
            <Botao escuro icone={Send} disabled={enviando || !d.eu.tem_telefone} onClick={() => void teste()}>{enviando ? 'Enviando…' : 'Enviar agora para mim'}</Botao>
            {d.ultimos.length > 0 && (
              <ul className="oj-trilha">
                {d.ultimos.map((u) => <li key={u.dia}><time>{dataBr(u.dia)}</time><span>{SIT[u.situacao][0]}{u.erro ? `: ${u.erro}` : ''}</span><small>{u.itens} {u.itens === 1 ? 'item' : 'itens'}</small></li>)}
              </ul>
            )}
          </div>
        </div>
      )}
    </Pagina>
  );
}
