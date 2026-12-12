// COFRE — certificados A1 e chaves do autenticador (2FA) dos tribunais, guardados cifrados no servidor.
// A equipe gera o código de 6 dígitos sem depender do celular do sócio, e cada uso fica registrado.
import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, KeyRound, Plus, ShieldCheck, Trash2, Users } from 'lucide-react';
import { ErroApi, api, type SessaoRito } from '../lib/api';
import { arquivoParaBase64, cofreApi, copiar, type ItemCofre, type UsoCofre } from '../lib/api-openjus';
import { Botao, Campo, dataBr, Grupo, Modal, Pagina, Pilula, Topo, Vazio } from '../ui/kit';

const ACAO: Record<string, string> = { codigo: 'Gerou código', baixar: 'Baixou o certificado', cadastrar: 'Cadastrou', permissao: 'Mudou quem pode usar', desativar: 'Apagou do cofre' };
const hora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function Codigo({ item }: { item: ItemCofre }) {
  const [codigo, setCodigo] = useState<{ codigo: string; ate: number } | null>(null);
  const [resta, setResta] = useState(0);
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    if (!codigo) return;
    const t = setInterval(() => { const r = Math.max(0, Math.ceil((codigo.ate - Date.now()) / 1000)); setResta(r); if (r === 0) setCodigo(null); }, 250);
    return () => clearInterval(t);
  }, [codigo]);
  async function gerar() {
    setErro(null);
    try {
      const r = await cofreApi.codigo(item.id);
      setCodigo({ codigo: r.codigo, ate: Date.now() + r.expira_em_s * 1000 }); setResta(r.expira_em_s);
      if (await copiar(r.codigo)) { setCopiado(true); setTimeout(() => setCopiado(false), 1800); }
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível gerar o código.'); }
  }
  if (erro) return <span className="k-aviso" data-tom="urgente">{erro}</span>;
  if (!codigo) return <button type="button" className="sl-btn-escuro sl-btn-mini" onClick={() => void gerar()}><KeyRound className="w-3.5 h-3.5" /> Gerar código</button>;
  return (
    <button type="button" className="oj-codigo" onClick={async () => { if (await copiar(codigo.codigo)) { setCopiado(true); setTimeout(() => setCopiado(false), 1800); } }} aria-label={`Código ${codigo.codigo.split('').join(' ')}, vale mais ${resta} segundos. Clique para copiar.`}>
      <span className="oj-codigo-num">{codigo.codigo.slice(0, 3)} {codigo.codigo.slice(3)}</span>
      <span className="oj-codigo-pe">{copiado ? <><Check className="w-3 h-3" /> copiado</> : <><Copy className="w-3 h-3" /> {resta}s</>}</span>
    </button>
  );
}

export function PaginaCofre({ sessao }: { sessao: SessaoRito }) {
  const [itens, setItens] = useState<ItemCofre[]>([]);
  const [admin, setAdmin] = useState(false);
  const [pronto, setPronto] = useState(true);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [novo, setNovo] = useState<'totp' | 'certificado' | null>(null);
  const [pessoasDe, setPessoasDe] = useState<ItemCofre | null>(null);
  const [usosDe, setUsosDe] = useState<ItemCofre | null>(null);

  async function carregar() {
    try { const r = await cofreApi.listar(); setItens(r.itens); setAdmin(r.pode_administrar); setPronto(r.cofre_pronto); setErro(null); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível abrir o cofre.'); }
    finally { setCarregando(false); }
  }
  useEffect(() => { void carregar(); }, []);

  async function apagar(i: ItemCofre) {
    if (!window.confirm(`Apagar "${i.nome}" do cofre? A chave é removida do servidor; o histórico de uso continua.`)) return;
    try { await cofreApi.apagar(i.id); await carregar(); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível apagar.'); }
  }
  async function baixar(i: ItemCofre) {
    if (!window.confirm('Baixar o certificado? O download fica registrado no histórico.')) return;
    try {
      const r = await cofreApi.baixar(i.id);
      const bytes = Uint8Array.from(atob(r.arquivo_base64), (c) => c.charCodeAt(0));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/x-pkcs12' })); a.download = r.nome_arquivo; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      window.alert(`Senha do certificado: ${r.senha || '(sem senha)'}`);
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível baixar.'); }
  }

  const totps = itens.filter((i) => i.tipo === 'totp');
  const certs = itens.filter((i) => i.tipo === 'certificado');

  return (
    <Pagina>
      <Topo titulo="Cofre" sub="O segundo fator do PJe e do eproc sem depender do celular de uma pessoa. Cada código gerado fica registrado."
        acoes={admin ? <><Botao icone={Plus} onClick={() => setNovo('certificado')}>Certificado A1</Botao><Botao escuro icone={Plus} onClick={() => setNovo('totp')}>Autenticador</Botao></> : undefined} />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
      {!pronto && admin && <div className="oj-nota"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />O servidor ainda não tem a chave que cifra os segredos (RITO_CHAVE_SEGREDOS no .env). Sem ela, o cofre não guarda nada.</div>}

      <Grupo pasta icone={KeyRound} titulo="Autenticadores (2FA)">
        {carregando ? <div className="k-vazio">Carregando…</div> : !totps.length ? (
          <Vazio icone={KeyRound} titulo="Nenhum autenticador">{admin ? 'Cadastre a chave que o tribunal mostra ao configurar o segundo fator.' : 'O responsável pelo escritório ainda não liberou nenhum para você.'}</Vazio>
        ) : (
          <div className="oj-lista">
            {totps.map((i) => (
              <div key={i.id} className="oj-linha">
                <div className="min-w-0">
                  <b>{i.nome}</b>
                  <small>{[i.sistema, i.titular, i.ultimo_uso_em ? `último uso ${hora(i.ultimo_uso_em)}` : 'nunca usado', `${i.usos_30d} usos em 30 dias`].filter(Boolean).join(' · ')}</small>
                  {admin && <small>{i.pessoas?.length ? `Liberado para ${i.pessoas.map((p) => p.nome.split(' ')[0]).join(', ')}` : 'Só você usa'}</small>}
                </div>
                <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                  <Codigo item={i} />
                  {admin && <>
                    <button type="button" className="sl-icone-btn" aria-label="Quem pode usar" title="Quem pode usar" onClick={() => setPessoasDe(i)}><Users className="w-4 h-4" /></button>
                    <button type="button" className="sl-icone-btn" aria-label="Histórico de uso" title="Histórico de uso" onClick={() => setUsosDe(i)}><ShieldCheck className="w-4 h-4" /></button>
                    <button type="button" className="sl-icone-btn" aria-label="Apagar" title="Apagar" onClick={() => void apagar(i)}><Trash2 className="w-4 h-4" /></button>
                  </>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Grupo>

      {(admin || certs.length > 0) && (
        <Grupo pasta icone={ShieldCheck} titulo="Certificados A1">
          {!certs.length ? <Vazio icone={ShieldCheck} titulo="Nenhum certificado">Guarde o .pfx para saber quando vence e ter a cópia segura do escritório.</Vazio> : (
            <div className="oj-lista">
              {certs.map((i) => {
                const d = i.dias_para_vencer;
                return (
                  <div key={i.id} className="oj-linha">
                    <div className="min-w-0">
                      <b>{i.nome}</b>
                      <small>{[i.titular, i.documento, i.emissor].filter(Boolean).join(' · ')}</small>
                      <small className="oj-mono">válido até {dataBr(i.valido_ate)}</small>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {d !== null && (d < 0 ? <Pilula tom="urgente">Vencido</Pilula> : d <= 30 ? <Pilula tom="urgente">Vence em {d} dias</Pilula> : d <= 60 ? <Pilula tom="alerta">Vence em {d} dias</Pilula> : <Pilula tom="ok">Válido</Pilula>)}
                      {admin && <>
                        <button type="button" className="sl-icone-btn" aria-label="Baixar" title="Baixar" onClick={() => void baixar(i)}><Download className="w-4 h-4" /></button>
                        <button type="button" className="sl-icone-btn" aria-label="Histórico" title="Histórico" onClick={() => setUsosDe(i)}><ShieldCheck className="w-4 h-4" /></button>
                        <button type="button" className="sl-icone-btn" aria-label="Apagar" title="Apagar" onClick={() => void apagar(i)}><Trash2 className="w-4 h-4" /></button>
                      </>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Grupo>
      )}

      {novo && <NovoItem tipo={novo} onFechar={() => setNovo(null)} onCriado={() => { setNovo(null); void carregar(); }} />}
      {pessoasDe && <QuemUsa item={pessoasDe} euId={sessao.usuario.id} onFechar={() => setPessoasDe(null)} onSalvo={() => { setPessoasDe(null); void carregar(); }} />}
      {usosDe && <Historico item={usosDe} onFechar={() => setUsosDe(null)} />}
    </Pagina>
  );
}

function NovoItem({ tipo, onFechar, onCriado }: { tipo: 'totp' | 'certificado'; onFechar: () => void; onCriado: () => void }) {
  const [nome, setNome] = useState('');
  const [sistema, setSistema] = useState('PJe');
  const [semente, setSemente] = useState('');
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [senha, setSenha] = useState('');
  const [consentimento, setConsentimento] = useState(false);
  const [conferir, setConferir] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar() {
    setErro(null); setSalvando(true);
    try {
      if (tipo === 'totp') {
        const r = await cofreApi.novoTotp({ nome: nome.trim(), sistema: sistema.trim() || undefined, semente: semente.trim(), consentimento });
        if (r.conferir) { setConferir(r.conferir.codigo); setSalvando(false); return; }
      } else {
        if (!arquivo) throw new ErroApi('Escolha o arquivo .pfx ou .p12.', 400);
        await cofreApi.novoCertificado({ nome: nome.trim(), sistema: sistema.trim() || undefined, arquivo_base64: await arquivoParaBase64(arquivo), senha, consentimento });
      }
      onCriado();
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível guardar.'); setSalvando(false); }
  }

  if (conferir) {
    return (
      <Modal titulo="Confira com o celular" onFechar={onCriado} largura={460} rodape={<><span className="flex-1" /><Botao escuro onClick={onCriado}>Confere</Botao></>}>
        <div className="p-5 grid gap-3 text-center">
          <p className="k-suave text-[14px]">O código abaixo precisa ser igual ao que o aplicativo autenticador mostra agora. Se for diferente, a chave foi copiada errada: apague e cadastre de novo.</p>
          <div className="oj-codigo-grande">{conferir.slice(0, 3)} {conferir.slice(3)}</div>
        </div>
      </Modal>
    );
  }
  return (
    <Modal titulo={tipo === 'totp' ? 'Novo autenticador' : 'Novo certificado A1'} onFechar={onFechar} largura={540}
      rodape={<><span className="flex-1" /><Botao onClick={onFechar}>Cancelar</Botao><Botao escuro disabled={salvando || !nome.trim() || !consentimento} onClick={() => void salvar()}>Guardar no cofre</Botao></>}>
      <div className="k-form p-5">
        {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
        <div className="k-form k-form-2">
          <Campo rotulo="Nome"><input className="k-input" value={nome} maxLength={120} placeholder={tipo === 'totp' ? 'PJe TRF5 · Dra. Ana' : 'A1 · Dra. Ana'} onChange={(e) => setNome(e.target.value)} /></Campo>
          <Campo rotulo="Sistema"><input className="k-input" value={sistema} maxLength={60} placeholder="PJe, eproc, e-SAJ" onChange={(e) => setSistema(e.target.value)} /></Campo>
        </div>
        {tipo === 'totp' ? (
          <Campo rotulo="Chave do autenticador">
            <textarea className="k-textarea oj-mono" rows={2} value={semente} placeholder="JBSWY3DPEHPK3PXP ou otpauth://totp/…" onChange={(e) => setSemente(e.target.value)} />
          </Campo>
        ) : (
          <div className="k-form k-form-2">
            <Campo rotulo="Arquivo (.pfx ou .p12)"><input type="file" accept=".pfx,.p12" className="k-input" onChange={(e) => setArquivo(e.target.files?.[0] || null)} /></Campo>
            <Campo rotulo="Senha do certificado"><input type="password" autoComplete="off" className="k-input" value={senha} onChange={(e) => setSenha(e.target.value)} /></Campo>
          </div>
        )}
        {tipo === 'totp' && <p className="oj-ajuda">No tribunal, ao configurar o segundo fator, escolha "não consigo ler o QR code" para ver a chave em texto. Cadastre a mesma chave também no aplicativo do titular.</p>}
        <label className="oj-check"><input type="checkbox" checked={consentimento} onChange={(e) => setConsentimento(e.target.checked)} /> O titular autorizou guardar {tipo === 'totp' ? 'esta chave' : 'este certificado'} no cofre do escritório e sabe que cada uso fica registrado.</label>
      </div>
    </Modal>
  );
}

function QuemUsa({ item, euId, onFechar, onSalvo }: { item: ItemCofre; euId: number; onFechar: () => void; onSalvo: () => void }) {
  const [equipe, setEquipe] = useState<Array<{ id: number; nome: string; papel_rotulo?: string; papel: string; ativo?: boolean }>>([]);
  const [marcados, setMarcados] = useState<Set<number>>(new Set((item.pessoas || []).map((p) => p.id)));
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    api<{ equipe?: typeof equipe; usuarios?: typeof equipe }>('/api/equipe').then((r) => setEquipe((r.equipe || r.usuarios || []).filter((p) => p.id !== euId && p.papel !== 'dono' && p.ativo !== false)))
      .catch(() => setErro('Não foi possível carregar a equipe.'));
  }, [euId]);
  async function salvar() {
    try { await cofreApi.permissoes(item.id, [...marcados]); onSalvo(); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível salvar.'); }
  }
  return (
    <Modal titulo="Quem pode usar" sub={item.nome} onFechar={onFechar} largura={460} rodape={<><span className="flex-1" /><Botao onClick={onFechar}>Cancelar</Botao><Botao escuro onClick={() => void salvar()}>Salvar</Botao></>}>
      <div className="p-5 grid gap-2">
        {erro && <div className="k-aviso" data-tom="urgente">{erro}</div>}
        {!equipe.length && !erro && <p className="k-suave text-[14px]">Cadastre pessoas na equipe para liberar o uso.</p>}
        {equipe.map((p) => (
          <label key={p.id} className="oj-check oj-linha">
            <span className="min-w-0"><b>{p.nome}</b><small>{p.papel_rotulo || p.papel}</small></span>
            <input type="checkbox" checked={marcados.has(p.id)} onChange={(e) => setMarcados((m) => { const n = new Set(m); if (e.target.checked) n.add(p.id); else n.delete(p.id); return n; })} />
          </label>
        ))}
      </div>
    </Modal>
  );
}

function Historico({ item, onFechar }: { item: ItemCofre; onFechar: () => void }) {
  const [usos, setUsos] = useState<UsoCofre[] | null>(null);
  useEffect(() => { cofreApi.usos(item.id).then((r) => setUsos(r.usos)).catch(() => setUsos([])); }, [item.id]);
  return (
    <Modal titulo="Histórico de uso" sub={item.nome} onFechar={onFechar} largura={560}>
      <div className="p-5">
        {!usos ? <div className="k-vazio">Carregando…</div> : !usos.length ? <p className="k-suave text-[14px]">Sem registros.</p> : (
          <ol className="oj-trilha">
            {usos.map((u) => <li key={u.id}><time className="oj-mono">{hora(u.criado_em)}</time><span>{ACAO[u.acao] || u.acao}{u.usuario_nome ? ` · ${u.usuario_nome}` : ''}{u.sistema ? ` · ${u.sistema}` : ''}</span>{u.ip && <small className="oj-mono">{u.ip}</small>}</li>)}
          </ol>
        )}
      </div>
    </Modal>
  );
}
