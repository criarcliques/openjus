// KIT DE DOCUMENTOS DO CLIENTE — abre sozinho logo depois do cadastro (e pelo botão na ficha). Já vem com procuração,
// contrato de honorários e declaração de hipossuficiência marcados: no caso comum é um clique em "Gerar documentos".
// O que faltar no cadastro é pedido aqui mesmo, sem sair da tela.
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, Copy, Download, FileSignature, FileText, PenLine } from 'lucide-react';
import { ErroApi, clientesApi, arquivosApi, type Cliente } from '../lib/api';
import { docApi, type Sexo } from '../lib/api-doc';
import { geradorApi, type ItemGerado, type KitDoCliente, type OpcoesKit } from '../lib/api-gerador';
import { documentoValido, limparDocumento, mascaraCpfCnpj } from '../lib/documento';
import { montarZip } from '../lib/pdf/zip';
import { Campo, Chips, Modal } from '../ui/kit';
import '../ui/kit-documentos.css';

const msg = (e: unknown, p: string) => (e instanceof ErroApi || e instanceof Error ? e.message : p);
/** "3.000,50" → 300050 centavos (0 se não der para ler) */
const paraCentavos = (texto: string) => { const n = Number(texto.replace(/[^\d,]/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : 0; };
const deCentavos = (c: number) => (c > 0 ? (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '');

function baixar(bytes: Uint8Array, nome: string, tipo: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove(); // fora da página, alguns navegadores ignoram o nome do arquivo
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function KitDocumentos({ cliente, recemCadastrado = false, podeDefinirPadrao, onFechar, onMudouCadastro }: {
  cliente: Pick<Cliente, 'id' | 'nome' | 'tipo_pessoa'>; recemCadastrado?: boolean; podeDefinirPadrao: boolean; onFechar: () => void; onMudouCadastro?: () => void;
}) {
  const [info, setInfo] = useState<KitDoCliente | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [opcoes, setOpcoes] = useState<OpcoesKit | null>(null);
  const [doc, setDoc] = useState('');
  const [endereco, setEndereco] = useState('');
  const [sexo, setSexo] = useState<Sexo | null>(null);
  const [valor, setValor] = useState('');
  const [entrada, setEntrada] = useState('');
  const [lembrar, setLembrar] = useState(false);
  const [gerando, setGerando] = useState<'pdf' | 'assinatura' | null>(null);
  const [feito, setFeito] = useState<{ modo: 'pdf' | 'assinatura'; itens: ItemGerado[]; avisos: string[] } | null>(null);
  const [copiado, setCopiado] = useState<number | null>(null);
  const pj = cliente.tipo_pessoa === 'PJ';

  const carregar = useCallback(async (primeira: boolean) => {
    try {
      const r = await geradorApi.itens(cliente.id);
      setInfo(r);
      if (primeira) {
        setMarcados(new Set(r.itens.filter((i) => i.padrao).map((i) => i.tipo)));
        setOpcoes(r.padrao);
        setValor(deCentavos(r.padrao.honorarios.valor_centavos));
        setEntrada(deCentavos(r.padrao.honorarios.entrada_centavos));
        setDoc(r.cliente.cpf_cnpj ? mascaraCpfCnpj(r.cliente.cpf_cnpj, cliente.tipo_pessoa) : '');
        setEndereco(r.cliente.endereco);
        setSexo(r.cliente.sexo);
      }
    } catch (e) { setErro(msg(e, 'Não foi possível abrir o kit de documentos.')); }
  }, [cliente.id, cliente.tipo_pessoa]);
  useEffect(() => { void carregar(true); }, [carregar]);

  const previdenciario = opcoes?.area === 'previdenciario';
  const visiveis = useMemo(() => (info?.itens || []).filter((i) => previdenciario || !i.so_previdenciario), [info, previdenciario]);
  const escolhidos = visiveis.filter((i) => marcados.has(i.tipo));
  const falta = (campo: string) => escolhidos.some((i) => i.faltando.some((f) => f.campo === campo));
  const pedeDocumento = falta('documento') || falta('cpf');
  const pedeEndereco = falta('endereco');
  const semAdvogado = falta('advogado');
  const temContrato = marcados.has('contrato_honorarios');
  const temOutroRegime = previdenciario && marcados.has('declaracao_outro_regime');
  const mudar = (parte: Partial<OpcoesKit>) => setOpcoes((o) => (o ? { ...o, ...parte } : o));
  const mudarHonorarios = (parte: Partial<OpcoesKit['honorarios']>) => setOpcoes((o) => (o ? { ...o, honorarios: { ...o.honorarios, ...parte } } : o));
  const mudarRegime = (parte: Partial<OpcoesKit['outro_regime']>) => setOpcoes((o) => (o ? { ...o, outro_regime: { ...o.outro_regime, ...parte } } : o));
  const alternar = (tipo: string) => setMarcados((m) => { const n = new Set(m); if (n.has(tipo)) n.delete(tipo); else n.add(tipo); return n; });

  async function gerar(modo: 'pdf' | 'assinatura', e?: FormEvent) {
    e?.preventDefault();
    if (!opcoes || !info || gerando) return;
    setErro(null);
    if (!escolhidos.length) return setErro('Marque ao menos um documento.');
    if (pedeDocumento && !limparDocumento(doc, cliente.tipo_pessoa)) return setErro(pj ? 'Informe o CNPJ.' : 'Informe o CPF.');
    if (pedeDocumento && !documentoValido(doc, cliente.tipo_pessoa)) return setErro(pj ? 'CNPJ inválido.' : 'CPF inválido.');
    if (pedeEndereco && endereco.trim().length < 8) return setErro('Informe o endereço completo do cliente.');
    setGerando(modo);
    try {
      // o que foi completado aqui vai para o cadastro antes de gerar
      const cadastro: Partial<Cliente> = {};
      if (pedeDocumento) cadastro.cpf_cnpj = limparDocumento(doc, cliente.tipo_pessoa);
      if (pedeEndereco) cadastro.endereco = endereco.trim();
      if (Object.keys(cadastro).length) await clientesApi.atualizar(cliente.id, cadastro);
      if (!pj && sexo && sexo !== info.cliente.sexo) {
        const { cliente_id: _id, atualizado_em: _em, ...atuais } = await docApi.dadosCliente(cliente.id);
        await docApi.salvarDadosCliente(cliente.id, { ...atuais, sexo });
      }
      const r = await geradorApi.gerar({
        cliente_id: cliente.id, modo, lembrar: lembrar && podeDefinirPadrao, itens: escolhidos.map((i) => i.tipo),
        opcoes: { ...opcoes, honorarios: { ...opcoes.honorarios, valor_centavos: paraCentavos(valor), entrada_centavos: paraCentavos(entrada) } },
      });
      setFeito(r);
      onMudouCadastro?.();
    } catch (err) {
      const faltando = err instanceof ErroApi ? (err.dados as { faltando?: Array<{ titulo: string; faltando: string[] }> } | undefined)?.faltando : undefined;
      setErro(faltando?.length ? `Falta: ${faltando.map((f) => `${f.titulo} (${[...new Set(f.faltando)].join(', ')})`).join('; ')}.` : msg(err, 'Não foi possível gerar os documentos.'));
      void carregar(false);
    } finally { setGerando(null); }
  }

  async function baixarTodos() {
    if (!feito) return;
    try {
      const arquivos = await Promise.all(feito.itens.map(async (i) => {
        const r = await fetch(arquivosApi.urlDownload(i.documento_id), { credentials: 'include' });
        if (!r.ok) throw new Error('Não foi possível baixar um dos documentos.');
        return { nome: i.nome_arquivo, bytes: new Uint8Array(await r.arrayBuffer()) };
      }));
      // nome sem acento: há navegador que descarta o nome inteiro do arquivo quando ele tem acento
      const semAcento = cliente.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w .-]+/g, ' ').trim();
      baixar(montarZip(arquivos), `Documentos - ${semAcento}.zip`, 'application/zip');
    } catch (e) { setErro(msg(e, 'Não foi possível baixar os documentos.')); }
  }
  const copiar = async (i: ItemGerado) => { if (!i.link_assinatura) return; try { await navigator.clipboard.writeText(i.link_assinatura); setCopiado(i.documento_id); window.setTimeout(() => setCopiado(null), 1600); } catch { /* sem acesso à área de transferência */ } };

  // ---------- depois de gerar ----------
  if (feito) {
    return (
      <Modal titulo={feito.itens.length === 1 ? 'Documento pronto' : `${feito.itens.length} documentos prontos`} sub={`Guardados nos documentos de ${cliente.nome}. Cada um pode ser editado antes de assinar.`} onFechar={onFechar} largura={640}>
        <div className="kitdoc">
          <ul className="kitdoc-prontos">
            {feito.itens.map((i) => (
              <li key={i.documento_id}>
                <FileText className="w-4 h-4 shrink-0" />
                <b>{i.titulo}</b>
                <a className="sl-btn-claro" href={arquivosApi.urlDownload(i.documento_id)} download={i.nome_arquivo}><Download className="w-3.5 h-3.5" /> PDF</a>
                <button type="button" className="sl-btn-claro" onClick={() => { onFechar(); window.dispatchEvent(new CustomEvent('rito:abrir-peca', { detail: i.peca_id })); }}><PenLine className="w-3.5 h-3.5" /> Editar</button>
                {i.link_assinatura && <button type="button" className="sl-btn-claro" onClick={() => void copiar(i)}>{copiado === i.documento_id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} Link para assinar</button>}
                {i.erro_assinatura && <small className="kitdoc-falha">{i.erro_assinatura}</small>}
              </li>
            ))}
          </ul>
          {feito.modo === 'assinatura' && feito.itens.some((i) => i.link_assinatura) && <p className="kitdoc-nota">O OpenJus não envia nada ao cliente: copie o link de cada documento e mande pelo canal que preferir. O andamento fica em Assinaturas.</p>}
          {feito.avisos.map((a) => <p key={a} className="kitdoc-aviso"><AlertTriangle className="w-4 h-4 shrink-0" />{a}</p>)}
          {erro && <div className="k-modal-erro">{erro}</div>}
          <div className="k-modal-rodape">
            {feito.itens.length > 1 && <button type="button" className="sl-btn-claro border border-[var(--sl-linha)]" onClick={() => void baixarTodos()}><Download className="w-4 h-4" /> Baixar todos (.zip)</button>}
            <button type="button" className="sl-btn-escuro" onClick={onFechar}>Concluir</button>
          </div>
        </div>
      </Modal>
    );
  }

  // ---------- escolher e gerar ----------
  return (
    <Modal titulo={recemCadastrado ? 'Cliente cadastrado. Gerar os documentos?' : 'Gerar documentos'}
      sub={recemCadastrado ? 'Os três do início já estão marcados. Confira e gere: sai tudo preenchido com o cadastro.' : `Preenchidos com o cadastro de ${cliente.nome}.`} onFechar={onFechar} largura={680}>
      {!info || !opcoes ? <div className="k-vazio">{erro || 'Carregando…'}</div> : (
        <form className="kitdoc" onSubmit={(e) => void gerar('pdf', e)}>
          <Chips valor={opcoes.area} onChange={(area) => mudar({ area })} opcoes={[{ id: 'previdenciario', rotulo: 'Previdenciário (INSS)' }, { id: 'geral', rotulo: 'Outras áreas' }]} />
          {!previdenciario && (
            <Campo rotulo="Para que o cliente está contratando (em branco: defesa de direitos em geral)">
              <input className="k-input" value={opcoes.objeto} maxLength={400} placeholder="Ex.: a cobrança judicial de aluguéis em atraso" onChange={(e) => mudar({ objeto: e.target.value })} />
            </Campo>
          )}

          <div className="kitdoc-itens">
            {visiveis.map((i) => (
              <label key={i.tipo} className="kitdoc-item" data-marcado={marcados.has(i.tipo)}>
                <input type="checkbox" checked={marcados.has(i.tipo)} onChange={() => alternar(i.tipo)} />
                <span><b>{i.titulo}</b><small>{i.descricao}</small></span>
              </label>
            ))}
          </div>

          {(pedeDocumento || pedeEndereco || semAdvogado) && (
            <div className="kitdoc-falta">
              <b>Falta no cadastro</b>
              {(pedeDocumento || pedeEndereco) && (
                <div className="k-form k-form-2">
                  {pedeDocumento && <Campo rotulo={pj ? 'CNPJ' : 'CPF'}><input className="k-input k-mono" value={doc} autoFocus onChange={(e) => setDoc(mascaraCpfCnpj(e.target.value, cliente.tipo_pessoa))} /></Campo>}
                  {pedeEndereco && <Campo rotulo="Endereço completo"><input className="k-input" value={endereco} placeholder="Rua, número, bairro, cidade/UF, CEP" onChange={(e) => setEndereco(e.target.value)} /></Campo>}
                </div>
              )}
              {semAdvogado && <p>Nenhum advogado com OAB cadastrada. <button type="button" className="kitdoc-link" onClick={() => { onFechar(); window.dispatchEvent(new CustomEvent('rito:ir', { detail: 'configuracoes' })); }}>Cadastrar em Configurações › Documentos</button></p>}
            </div>
          )}

          {!pj && !info.cliente.sexo && (
            <div className="kitdoc-linha">
              <span>Tratamento no texto</span>
              <Chips valor={sexo || 'x'} onChange={(v) => setSexo(v === 'x' ? null : v)} opcoes={[{ id: 'F', rotulo: 'a outorgante' }, { id: 'M', rotulo: 'o outorgante' }, { id: 'x', rotulo: 'o(a)' }]} />
            </div>
          )}

          {temContrato && (
            <fieldset className="kitdoc-bloco">
              <legend>Honorários do contrato</legend>
              <Chips valor={opcoes.honorarios.modalidade} onChange={(modalidade) => mudarHonorarios({ modalidade })}
                opcoes={[{ id: 'exito', rotulo: 'Só no êxito' }, { id: 'entrada_exito', rotulo: 'Entrada + êxito' }, { id: 'fixo', rotulo: 'Valor fixo' }]} />
              <div className="k-form k-form-2">
                {opcoes.honorarios.modalidade === 'entrada_exito' && <Campo rotulo="Entrada (R$)"><input className="k-input" inputMode="decimal" value={entrada} placeholder="1.500,00" onChange={(e) => setEntrada(e.target.value)} /></Campo>}
                {opcoes.honorarios.modalidade !== 'fixo' && <Campo rotulo="Percentual sobre o proveito (%)"><input className="k-input" type="number" min={1} max={50} step={0.5} value={opcoes.honorarios.percentual} onChange={(e) => mudarHonorarios({ percentual: Number(e.target.value) })} /></Campo>}
                {opcoes.honorarios.modalidade !== 'fixo' && previdenciario && <Campo rotulo="Mais quantas parcelas do benefício (0 = nenhuma)"><input className="k-input" type="number" min={0} max={12} value={opcoes.honorarios.parcelas_beneficio} onChange={(e) => mudarHonorarios({ parcelas_beneficio: Number(e.target.value) })} /></Campo>}
                {opcoes.honorarios.modalidade === 'fixo' && <Campo rotulo="Valor total (R$)"><input className="k-input" inputMode="decimal" value={valor} placeholder="3.000,00" onChange={(e) => setValor(e.target.value)} /></Campo>}
                {opcoes.honorarios.modalidade === 'fixo' && <Campo rotulo="Em quantas parcelas"><input className="k-input" type="number" min={1} max={60} value={opcoes.honorarios.parcelas} onChange={(e) => mudarHonorarios({ parcelas: Number(e.target.value) })} /></Campo>}
              </div>
              {podeDefinirPadrao && <label className="kitdoc-lembrar"><input type="checkbox" checked={lembrar} onChange={(e) => setLembrar(e.target.checked)} /> Usar como padrão do escritório nos próximos kits</label>}
            </fieldset>
          )}

          {temOutroRegime && (
            <fieldset className="kitdoc-bloco">
              <legend>Benefício em outro regime de previdência</legend>
              <Chips valor={opcoes.outro_regime.recebe ? 'sim' : 'nao'} onChange={(v) => mudarRegime({ recebe: v === 'sim' })} opcoes={[{ id: 'nao', rotulo: 'Não recebe' }, { id: 'sim', rotulo: 'Recebe' }]} />
              {opcoes.outro_regime.recebe && (
                <div className="k-form k-form-2">
                  <Campo rotulo="Benefício"><select className="k-select" value={opcoes.outro_regime.beneficio} onChange={(e) => mudarRegime({ beneficio: e.target.value as 'aposentadoria' | 'pensao' })}><option value="aposentadoria">Aposentadoria</option><option value="pensao">Pensão</option></select></Campo>
                  <Campo rotulo="Ente de origem"><select className="k-select" value={opcoes.outro_regime.ente} onChange={(e) => mudarRegime({ ente: e.target.value as 'estadual' | 'municipal' | 'federal' })}><option value="estadual">Estadual</option><option value="municipal">Municipal</option><option value="federal">Federal</option></select></Campo>
                  <Campo rotulo="Tipo de servidor"><select className="k-select" value={opcoes.outro_regime.servidor} onChange={(e) => mudarRegime({ servidor: e.target.value as 'civil' | 'militar' })}><option value="civil">Civil</option><option value="militar">Militar</option></select></Campo>
                  <Campo rotulo="Início do benefício"><input className="k-input" type="date" value={opcoes.outro_regime.inicio || ''} onChange={(e) => mudarRegime({ inicio: e.target.value || null })} /></Campo>
                  <Campo rotulo="Órgão que paga"><input className="k-input" value={opcoes.outro_regime.orgao} maxLength={160} onChange={(e) => mudarRegime({ orgao: e.target.value })} /></Campo>
                </div>
              )}
            </fieldset>
          )}

          {info.advogados.length > 0 && <p className="kitdoc-nota">Advogado{info.advogados.length > 1 ? 's' : ''} nos documentos: {info.advogados.join(', ')}.</p>}
          {info.avisos.map((a) => <p key={a} className="kitdoc-nota">{a}</p>)}
          {erro && <div className="k-modal-erro">{erro}</div>}
          <div className="k-modal-rodape">
            <button type="button" className="sl-btn-claro border border-[var(--sl-linha)]" onClick={onFechar}>{recemCadastrado ? 'Agora não' : 'Cancelar'}</button>
            <button type="button" className="sl-btn-claro border border-[var(--sl-linha)]" disabled={!!gerando || semAdvogado || !escolhidos.length} onClick={() => void gerar('assinatura')}>
              <FileSignature className="w-4 h-4" /> {gerando === 'assinatura' ? 'Gerando…' : 'Gerar e criar links de assinatura'}
            </button>
            <button type="submit" className="sl-btn-escuro" disabled={!!gerando || semAdvogado || !escolhidos.length}>
              {gerando === 'pdf' ? 'Gerando…' : `Gerar ${escolhidos.length === 1 ? 'documento' : `${escolhidos.length} documentos`}`}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
