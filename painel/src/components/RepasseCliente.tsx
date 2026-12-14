// Cadastro do cliente: dados para repasse (banco e PIX) e chave de segurança contra o golpe do falso advogado.
// Só advogado altera; a secretaria e o estágio veem e copiam.
import { useState, type FormEvent } from 'react';
import { Check, Copy, KeyRound, Landmark, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { clientesApi, ErroApi, type Cliente } from '../lib/api';
import { formatarCpfCnpj } from '../lib/format';
import { Campo, dataBr, Grupo, Modal } from '../ui/kit';

const erroMsg = (e: unknown, padrao: string) => (e instanceof ErroApi ? e.message : padrao);
const TIPO_CONTA: Record<string, string> = { corrente: 'Conta corrente', poupanca: 'Poupança', pagamento: 'Conta de pagamento' };
const TIPO_PIX: Record<string, string> = { cpf: 'CPF', cnpj: 'CNPJ', telefone: 'Telefone', email: 'E-mail', aleatoria: 'Chave aleatória' };

function Copiar({ valor, rotulo }: { valor: string; rotulo: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      className="oj-copiar"
      title={`Copiar ${rotulo}`}
      aria-label={`Copiar ${rotulo}`}
      onClick={() => { void navigator.clipboard.writeText(valor).then(() => { setOk(true); window.setTimeout(() => setOk(false), 1600); }); }}
    >
      {ok ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  );
}

/** texto pronto para colar na mensagem de repasse ou conferir com o cliente */
function resumoRepasse(c: Cliente): string {
  const l: string[] = [];
  l.push(`Titular: ${c.titular_nome || c.nome}`);
  const doc = c.titular_documento || c.cpf_cnpj;
  if (doc) l.push(`CPF/CNPJ: ${formatarCpfCnpj(doc)}`);
  if (c.pix_chave) l.push(`PIX (${TIPO_PIX[c.pix_tipo || ''] || 'chave'}): ${c.pix_chave}`);
  if (c.banco) l.push(`Banco: ${c.banco}`);
  if (c.agencia) l.push(`Agência: ${c.agencia}`);
  if (c.conta_bancaria) l.push(`Conta: ${c.conta_bancaria}${c.conta_tipo ? ` (${TIPO_CONTA[c.conta_tipo].toLowerCase()})` : ''}`);
  return l.join('\n');
}

export function RepasseDoCliente({ cliente: c, podeEditar, onSalvo }: { cliente: Cliente; podeEditar: boolean; onSalvo: () => void | Promise<void> }) {
  const [editando, setEditando] = useState(false);
  const tem = !!(c.pix_chave || c.banco || c.conta_bancaria);
  return (
    <Grupo
      icone={Landmark}
      titulo="Dados para repasse"
      extra={podeEditar ? (
        <button type="button" className="sl-btn-claro" onClick={() => setEditando(true)}><Pencil className="w-3.5 h-3.5" /> {tem ? 'Editar' : 'Preencher'}</button>
      ) : undefined}
    >
      <div className="k-lista py-4">
        {tem ? (
          <>
            <dl className="k-dados">
              {c.pix_chave && (<><dt>PIX · {TIPO_PIX[c.pix_tipo || ''] || 'chave'}</dt><dd className="oj-com-copiar"><span className="k-mono">{c.pix_chave}</span><Copiar valor={c.pix_chave} rotulo="a chave PIX" /></dd></>)}
              {c.banco && (<><dt>Banco</dt><dd>{c.banco}</dd></>)}
              {c.agencia && (<><dt>Agência</dt><dd className="k-mono">{c.agencia}</dd></>)}
              {c.conta_bancaria && (<><dt>Conta</dt><dd><span className="k-mono">{c.conta_bancaria}</span>{c.conta_tipo ? ` · ${TIPO_CONTA[c.conta_tipo].toLowerCase()}` : ''}</dd></>)}
              <dt>Titular</dt>
              <dd>{c.titular_nome ? <>{c.titular_nome}{c.titular_documento ? ` · ${formatarCpfCnpj(c.titular_documento)}` : ''} <span className="oj-tag">conta de terceiro</span></> : 'o próprio cliente'}</dd>
            </dl>
            <div className="oj-repasse-rodape">
              <span className="k-suave">{c.repasse_atualizado_em ? `Conferido em ${dataBr(c.repasse_atualizado_em)}` : ''}</span>
              <span className="oj-com-copiar">Copiar tudo <Copiar valor={resumoRepasse(c)} rotulo="os dados de repasse" /></span>
            </div>
          </>
        ) : (
          <p className="text-[13px] k-suave">
            Guarde aqui a conta e a chave PIX do cliente. Na hora de repassar um alvará, uma RPV ou um acordo, está a um clique.
            {!podeEditar && ' Só advogado preenche ou altera.'}
          </p>
        )}
      </div>
      {editando && <FormRepasse cliente={c} onFechar={() => setEditando(false)} onSalvo={async () => { setEditando(false); await onSalvo(); }} />}
    </Grupo>
  );
}

export function FormRepasse({ cliente: c, onFechar, onSalvo }: { cliente: Cliente; onFechar: () => void; onSalvo: () => void | Promise<void> }) {
  const [pixTipo, setPixTipo] = useState<string>(c.pix_tipo || 'cpf');
  const [pix, setPix] = useState(c.pix_chave || '');
  const [banco, setBanco] = useState(c.banco || '');
  const [agencia, setAgencia] = useState(c.agencia || '');
  const [conta, setConta] = useState(c.conta_bancaria || '');
  const [contaTipo, setContaTipo] = useState<string>(c.conta_tipo || '');
  const [terceiro, setTerceiro] = useState(!!c.titular_nome);
  const [titular, setTitular] = useState(c.titular_nome || '');
  const [titularDoc, setTitularDoc] = useState(c.titular_documento ? formatarCpfCnpj(c.titular_documento) : '');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    if (terceiro && !titular.trim()) return setErro('Informe o nome do titular da conta.');
    setSalvando(true);
    try {
      await clientesApi.atualizar(c.id, {
        pix_tipo: pix.trim() ? (pixTipo as Cliente['pix_tipo']) : null, pix_chave: pix.trim() || null,
        banco: banco.trim() || null, agencia: agencia.trim() || null, conta_bancaria: conta.trim() || null,
        conta_tipo: (contaTipo || null) as Cliente['conta_tipo'],
        titular_nome: terceiro ? titular.trim() : null, titular_documento: terceiro ? titularDoc.trim() || null : null,
      });
      await onSalvo();
    } catch (err) { setErro(erroMsg(err, 'Não foi possível salvar.')); } finally { setSalvando(false); }
  }

  return (
    <Modal titulo="Dados para repasse" sub={`${c.nome}. A alteração fica registrada na auditoria.`} onFechar={onFechar} largura={600}>
      <form onSubmit={salvar} className="k-form">
        <div className="k-form k-form-2">
          <Campo rotulo="Tipo da chave PIX">
            <select value={pixTipo} onChange={(e) => setPixTipo(e.target.value)}>
              {Object.entries(TIPO_PIX).map(([id, r]) => <option key={id} value={id}>{r}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Chave PIX"><input className="k-input k-mono" value={pix} onChange={(e) => setPix(e.target.value)} autoFocus /></Campo>
          <Campo rotulo="Banco"><input className="k-input" value={banco} onChange={(e) => setBanco(e.target.value)} placeholder="Ex.: Banco do Brasil" /></Campo>
          <Campo rotulo="Tipo de conta">
            <select value={contaTipo} onChange={(e) => setContaTipo(e.target.value)}>
              <option value="">Não informado</option>
              {Object.entries(TIPO_CONTA).map(([id, r]) => <option key={id} value={id}>{r}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Agência"><input className="k-input k-mono" value={agencia} onChange={(e) => setAgencia(e.target.value)} /></Campo>
          <Campo rotulo="Conta com dígito"><input className="k-input k-mono" value={conta} onChange={(e) => setConta(e.target.value)} /></Campo>
        </div>
        <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" checked={terceiro} onChange={(e) => setTerceiro(e.target.checked)} /> A conta é de outra pessoa (cônjuge, filho, procurador)</label>
        {terceiro && (
          <div className="k-form k-form-2">
            <Campo rotulo="Nome do titular"><input className="k-input" value={titular} onChange={(e) => setTitular(e.target.value)} /></Campo>
            <Campo rotulo="CPF ou CNPJ do titular"><input className="k-input k-mono" value={titularDoc} onChange={(e) => setTitularDoc(e.target.value)} /></Campo>
          </div>
        )}
        {terceiro && <div className="oj-nota">Repasse para conta de terceiro pede autorização por escrito do cliente. Guarde o documento na pasta dele.</div>}
        {erro && <div className="k-modal-erro">{erro}</div>}
        <div className="k-modal-rodape">
          <button type="button" className="sl-btn-claro border border-[var(--sl-linha)]" onClick={onFechar}>Cancelar</button>
          <button type="submit" className="sl-btn-escuro" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function ChaveDoCliente({ cliente: c, podeEditar, onSalvo }: { cliente: Cliente; podeEditar: boolean; onSalvo: () => void | Promise<void> }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmarTroca, setConfirmarTroca] = useState(false);
  async function fazer(acao: 'gerar' | 'apagar') {
    setOcupado(true); setErro(null);
    try {
      await (acao === 'gerar' ? clientesApi.gerarChave(c.id) : clientesApi.apagarChave(c.id));
      setConfirmarTroca(false);
      await onSalvo();
    } catch (e) { setErro(erroMsg(e, 'Não foi possível concluir.')); } finally { setOcupado(false); }
  }
  return (
    <Grupo icone={KeyRound} titulo="Chave de segurança">
      <div className="k-lista py-4">
        {c.chave_seguranca ? (
          <>
            <div className="oj-chave-valor"><span className="k-mono">{c.chave_seguranca}</span><Copiar valor={c.chave_seguranca} rotulo="a chave de segurança" /></div>
            <p className="mt-3 text-[13px] k-suave">
              Diga esta chave ao cliente sempre que falar em nome do escritório. Oriente: quem pedir dinheiro e não souber a chave não é do escritório.
              {c.chave_seguranca_em ? ` Criada em ${dataBr(c.chave_seguranca_em)}.` : ''}
            </p>
            {podeEditar && !confirmarTroca && (
              <div className="oj-repasse-rodape">
                <button type="button" className="sl-btn-claro" disabled={ocupado} onClick={() => setConfirmarTroca(true)}><RefreshCw className="w-3.5 h-3.5" /> Trocar</button>
                <button type="button" className="sl-btn-claro" disabled={ocupado} onClick={() => void fazer('apagar')}><Trash2 className="w-3.5 h-3.5" /> Apagar</button>
              </div>
            )}
            {confirmarTroca && (
              <div className="oj-nota mt-3 flex-col">
                <span>A chave antiga deixa de valer. Avise o cliente da nova pelo canal de sempre.</span>
                <span className="flex gap-2">
                  <button type="button" className="sl-btn-escuro" disabled={ocupado} onClick={() => void fazer('gerar')}>Trocar a chave</button>
                  <button type="button" className="sl-btn-claro" onClick={() => setConfirmarTroca(false)}>Cancelar</button>
                </span>
              </div>
            )}
          </>
        ) : (
          <>
            <p className="text-[13px] k-suave">
              Proteção contra o golpe do falso advogado: uma frase curta que só o cliente e o escritório conhecem. Ela também aparece no link de acompanhamento do processo enviado a este cliente.
            </p>
            {podeEditar
              ? <button type="button" className="sl-btn-escuro mt-3" disabled={ocupado} onClick={() => void fazer('gerar')}><KeyRound className="w-3.5 h-3.5" /> Gerar chave</button>
              : <p className="mt-2 text-[13px] k-suave">Só advogado gera a chave.</p>}
          </>
        )}
        {erro && <div className="k-modal-erro mt-3">{erro}</div>}
      </div>
    </Grupo>
  );
}
