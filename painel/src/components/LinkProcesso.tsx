// Link compartilhável do processo: uma página pública com o resumo em linguagem simples (sem portal, sem login).
import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, ExternalLink, Link2, MessageCircle, Trash2 } from 'lucide-react';
import { ErroApi, type Cliente } from '../lib/api';
import { copiar, linkProcessoApi, linkWhatsapp, type LinkProcesso } from '../lib/api-openjus';
import { Botao, Campo, dataBr, Modal, Pilula } from '../ui/kit';

export function ModalLinkProcesso({ processoId, numeroCnj, clientes, onFechar }: {
  processoId: number; numeroCnj: string; clientes: Array<Pick<Cliente, 'id' | 'nome'> & { telefone?: string | null }>; onFechar: () => void;
}) {
  const [links, setLinks] = useState<LinkProcesso[]>([]);
  const [clienteId, setClienteId] = useState<number | ''>(clientes.length === 1 ? clientes[0].id : '');
  const [validade, setValidade] = useState('90');
  const [criado, setCriado] = useState<{ url: string; relatorio: string | null; fonte: string | null; telefone: string | null; nome: string | null } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);

  async function carregar() {
    try { setLinks((await linkProcessoApi.listar(processoId)).links); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível carregar os links.'); }
  }
  useEffect(() => { void carregar(); }, [processoId]);

  async function gerar() {
    setErro(null); setGerando(true);
    try {
      const r = await linkProcessoApi.criar(processoId, { cliente_id: clienteId || null, ...(validade === '0' ? { sem_validade: true } : { validade_dias: Number(validade) }) });
      const c = clientes.find((x) => x.id === clienteId);
      setCriado({ url: r.url, relatorio: r.relatorio, fonte: r.relatorio_fonte, telefone: c?.telefone ?? null, nome: c?.nome ?? null });
      await carregar();
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível gerar o link.'); }
    finally { setGerando(false); }
  }
  async function revogar(id: number) {
    if (!window.confirm('Desativar este link? Quem tiver o endereço não consegue mais abrir.')) return;
    try { await linkProcessoApi.revogar(processoId, id); await carregar(); } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível desativar.'); }
  }
  const msg = criado ? `Olá${criado.nome ? `, ${criado.nome.split(' ')[0]}` : ''}. Você pode acompanhar o andamento do seu processo por este link: ${criado.url}` : '';

  return (
    <Modal titulo="Compartilhar andamento" sub={<span className="oj-mono">{numeroCnj}</span>} onFechar={onFechar} largura={620}
      rodape={<><span className="flex-1" /><Botao onClick={onFechar}>Fechar</Botao></>}>
      <div className="p-5 grid gap-4">
        {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}
        <p className="k-suave text-[14px]">Quem abrir o link lê o que está acontecendo e os últimos passos, em linguagem simples. A página não mostra nomes, CPF, valores nem o texto das publicações.</p>

        {criado ? (
          <div className="grid gap-3">
            <div className="oj-linha">
              <div className="min-w-0"><b>Link pronto</b><small className="oj-mono truncate block">{criado.url}</small></div>
              <div className="flex gap-1.5 shrink-0">
                <button type="button" className="sl-btn-escuro sl-btn-mini" onClick={async () => { if (await copiar(criado.url)) { setCopiado(true); setTimeout(() => setCopiado(false), 1800); } }}>
                  {copiado ? <><Check className="w-3.5 h-3.5" /> Copiado</> : <><Copy className="w-3.5 h-3.5" /> Copiar</>}
                </button>
                <a className="sl-btn-claro sl-btn-mini border border-[var(--sl-linha)]" target="_blank" rel="noreferrer" href={linkWhatsapp(criado.telefone, msg)}><MessageCircle className="w-3.5 h-3.5" /> WhatsApp</a>
                <a className="sl-icone-btn" target="_blank" rel="noreferrer" href={criado.url} aria-label="Abrir a página"><ExternalLink className="w-4 h-4" /></a>
              </div>
            </div>
            <div className="oj-nota"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />Copie agora: por segurança, o endereço completo não fica guardado. Se perder, gere outro.</div>
            {criado.relatorio && (
              <div>
                <div className="oj-rotulo">O que a pessoa vai ler {criado.fonte === 'ia' ? '(escrito pela IA do escritório)' : '(texto padrão)'}</div>
                <p className="oj-relatorio">{criado.relatorio}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="k-form k-form-2 items-end">
            <Campo rotulo="Para quem (opcional)">
              <select value={clienteId} onChange={(e) => setClienteId(e.target.value ? Number(e.target.value) : '')}>
                <option value="">Sem cliente específico</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </Campo>
            <Campo rotulo="Validade">
              <select value={validade} onChange={(e) => setValidade(e.target.value)}>
                <option value="30">30 dias</option><option value="90">90 dias</option><option value="365">1 ano</option><option value="0">Sem validade</option>
              </select>
            </Campo>
            <Botao escuro icone={Link2} disabled={gerando} onClick={() => void gerar()} className="col-span-full justify-center">{gerando ? 'Preparando o resumo…' : 'Gerar link'}</Botao>
          </div>
        )}

        {links.length > 0 && (
          <div>
            <div className="oj-rotulo">Links deste processo</div>
            <div className="grid gap-2">
              {links.map((l) => (
                <div key={l.id} className="oj-linha">
                  <div className="min-w-0">
                    <b>{l.cliente_nome || 'Sem cliente específico'}</b>
                    <small>Criado em {dataBr(l.criado_em)}{l.expira_em ? ` · vale até ${dataBr(l.expira_em)}` : ' · sem validade'} · {l.acessos === 1 ? '1 acesso' : `${l.acessos} acessos`}</small>
                  </div>
                  {l.ativo ? <><Pilula tom="ok">Ativo</Pilula><button type="button" className="sl-icone-btn" aria-label="Desativar link" title="Desativar" onClick={() => void revogar(l.id)}><Trash2 className="w-4 h-4" /></button></>
                    : <Pilula tom="suave">{l.revogado_em ? 'Desativado' : 'Vencido'}</Pilula>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
