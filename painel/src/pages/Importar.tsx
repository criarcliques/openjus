// IMPORTAR — traz clientes, processos e honorários de uma planilha (CSV ou XLSX). Três passos: escolher o que a
// planilha traz, conferir as colunas reconhecidas e gravar.
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Briefcase, Check, FileSpreadsheet, Receipt, Upload, Users } from 'lucide-react';
import { ErroApi } from '../lib/api';
import { arquivoParaBase64, importadorApi, type AnaliseImportacao, type ImportacaoFeita, type ResultadoImportacao, type TipoImportacao } from '../lib/api-openjus';
import { baixarCsv, Botao, dataBr, Grupo, Pagina, Pilula, Tabela, Topo, type Coluna } from '../ui/kit';
import { Ilustra } from '../ui/Ilustra';

const TIPOS: Array<{ id: TipoImportacao; nome: string; icone: typeof Users; ajuda: string; modelo: [string[], string[]] }> = [
  { id: 'clientes', nome: 'Clientes', icone: Users, ajuda: 'Nome, CPF ou CNPJ, celular, e-mail, endereço.',
    modelo: [['Nome', 'CPF/CNPJ', 'Celular', 'E-mail', 'Endereço', 'Observações'], ['Maria Exemplo', '', '(11) 90000-0000', 'maria@exemplo.com', '', '']] },
  { id: 'processos', nome: 'Processos', icone: Briefcase, ajuda: 'Número CNJ, cliente e polo. O cliente que não existir é criado.',
    modelo: [['Número do processo', 'Cliente', 'CPF/CNPJ', 'Polo', 'Observações'], ['0000000-00.0000.0.00.0000', 'Maria Exemplo', '', 'Autor', '']] },
  { id: 'honorarios', nome: 'Honorários', icone: Receipt, ajuda: 'Cliente, valor, parcelas, vencimento e percentual de êxito.',
    modelo: [['Cliente', 'CPF/CNPJ', 'Número do processo', 'Descrição', 'Tipo', 'Valor', 'Parcelas', 'Percentual de êxito', 'Vencimento'], ['Maria Exemplo', '', '', 'Contrato inicial', 'Parcelado', '6.000,00', '6', '', '10/02/2027']] },
];
const ROTULO: Record<string, string> = { nome: 'Nome', cpf_cnpj: 'CPF ou CNPJ', telefone: 'Celular', email: 'E-mail', endereco: 'Endereço', observacoes: 'Observações', numero: 'Número do processo',
  cliente: 'Cliente', polo: 'Polo', anotacoes: 'Anotações', descricao: 'Descrição', modalidade: 'Tipo', valor: 'Valor', parcelas: 'Parcelas', percentual: 'Percentual de êxito', vencimento: 'Vencimento' };

export function PaginaImportar() {
  const [tipo, setTipo] = useState<TipoImportacao>('clientes');
  const [arquivo, setArquivo] = useState<{ nome: string; base64: string } | null>(null);
  const [analise, setAnalise] = useState<AnaliseImportacao | null>(null);
  const [mapa, setMapa] = useState<Record<string, number | null>>({});
  const [campos, setCampos] = useState<Record<TipoImportacao, string[]> | null>(null);
  const [obrig, setObrig] = useState<Record<TipoImportacao, string[]> | null>(null);
  const [historico, setHistorico] = useState<ImportacaoFeita[]>([]);
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  async function info() {
    try { const i = await importadorApi.info(); setCampos(i.campos); setObrig(i.obrigatorios); setHistorico(i.historico); } catch { /* a tela funciona sem o histórico */ }
  }
  useEffect(() => { void info(); }, []);

  async function analisar(arq: { nome: string; base64: string }, t: TipoImportacao, m?: Record<string, number | null>) {
    setOcupado(true); setErro(null); setResultado(null);
    try { const a = await importadorApi.analisar({ tipo: t, arquivo: arq, mapa: m }); setAnalise(a); setMapa(a.mapa); }
    catch (e) { setAnalise(null); setErro(e instanceof ErroApi ? e.message : 'Não foi possível ler a planilha.'); }
    finally { setOcupado(false); }
  }
  async function escolher(f?: File | null) {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { setErro('A planilha passa de 5 MB. Divida o arquivo em partes.'); return; }
    const arq = { nome: f.name, base64: await arquivoParaBase64(f) };
    setArquivo(arq); await analisar(arq, tipo);
  }
  async function executar() {
    if (!arquivo) return;
    setOcupado(true); setErro(null);
    try { setResultado(await importadorApi.executar({ tipo, arquivo, mapa })); setAnalise(null); setArquivo(null); void info(); }
    catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível importar.'); }
    finally { setOcupado(false); }
  }
  function trocarTipo(t: TipoImportacao) { setTipo(t); setResultado(null); if (arquivo) void analisar(arquivo, t); }
  function trocarColuna(campo: string, v: string) {
    const novo = { ...mapa, [campo]: v === '' ? null : Number(v) };
    setMapa(novo); if (arquivo) void analisar(arquivo, tipo, novo);
  }

  const atual = TIPOS.find((t) => t.id === tipo)!;
  const colunasHist: Coluna<ImportacaoFeita>[] = [
    { id: 'quando', titulo: 'Quando', celula: (i) => dataBr(i.criado_em) },
    { id: 'tipo', titulo: 'O quê', celula: (i) => TIPOS.find((t) => t.id === i.tipo)?.nome || i.tipo },
    { id: 'arq', titulo: 'Arquivo', celula: (i) => i.arquivo_nome || '—' },
    { id: 'n', titulo: 'Criados', celula: (i) => <span className="oj-mono">{i.criados}</span> },
    { id: 'at', titulo: 'Atualizados', celula: (i) => <span className="oj-mono">{i.atualizados}</span> },
    { id: 'ig', titulo: 'Já existiam', celula: (i) => <span className="oj-mono">{i.ignorados}</span> },
    { id: 'er', titulo: 'Com erro', celula: (i) => (i.erros ? <Pilula tom="alerta">{i.erros}</Pilula> : <span className="oj-mono">0</span>) },
    { id: 'por', titulo: 'Por', celula: (i) => i.por || '—' },
  ];

  return (
    <Pagina>
      <Topo titulo="Importar planilha" sub="Traga clientes, processos e honorários de outro sistema ou de uma planilha." />
      {erro && <div className="k-aviso" data-tom="urgente"><AlertTriangle className="w-4 h-4 mt-0.5" />{erro}</div>}

      <div className="oj-passos">
        <section className="k-cartao oj-passo">
          <h2><span className="oj-num">1</span>O que a planilha traz</h2>
          <div className="oj-tipos">
            {TIPOS.map((t) => (
              <button key={t.id} type="button" data-ativo={tipo === t.id} onClick={() => trocarTipo(t.id)}>
                <t.icone className="w-5 h-5" strokeWidth={1.7} /><b>{t.nome}</b><small>{t.ajuda}</small>
              </button>
            ))}
          </div>
          <p className="oj-ajuda">Importe nesta ordem: clientes, depois processos, depois honorários. Assim cada linha encontra o cliente e o processo já cadastrados.</p>
        </section>

        <section className="k-cartao oj-passo">
          <h2><span className="oj-num">2</span>O arquivo</h2>
          <label className="oj-soltar" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void escolher(e.dataTransfer.files[0]); }}>
            <FileSpreadsheet className="w-6 h-6 shrink-0" strokeWidth={1.6} />
            <span className="min-w-0"><b>{arquivo ? arquivo.nome : 'Escolha ou solte a planilha aqui'}</b><br />CSV ou XLSX, até 5 MB e 5.000 linhas. A primeira linha é o cabeçalho.</span>
            <input ref={entrada} type="file" accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e) => { void escolher(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          <p className="oj-ajuda">
            No sistema que você usa hoje, procure "Exportar" na lista de {atual.nome.toLowerCase()} e salve em Excel ou CSV. Não tem de onde exportar?{' '}
            <button type="button" className="oj-link" onClick={() => baixarCsv(`modelo-${tipo}.csv`, atual.modelo[0], [atual.modelo[1]])}>Baixe o modelo de {atual.nome.toLowerCase()}</button>.
          </p>
        </section>
      </div>

      {analise && campos && (
        <section className="k-cartao oj-passo">
          <h2><span className="oj-num">3</span>Confira as colunas</h2>
          <div className="oj-mapa">
            {campos[tipo].map((c) => (
              <label key={c}>
                <span>{ROTULO[c] || c}{obrig?.[tipo].includes(c) && <em> obrigatório</em>}</span>
                <select value={mapa[c] ?? ''} onChange={(e) => trocarColuna(c, e.target.value)} data-falta={analise.faltam.includes(c)}>
                  <option value="">Não importar</option>
                  {analise.cabecalho.map((h, i) => <option key={i} value={i}>{h || `Coluna ${i + 1}`}</option>)}
                </select>
              </label>
            ))}
          </div>
          {analise.faltam.length > 0
            ? <div className="k-aviso" data-tom="alerta"><AlertTriangle className="w-4 h-4 mt-0.5" />Indique a coluna de: {analise.faltam.map((f) => ROTULO[f] || f).join(', ')}.</div>
            : (
              <div className="oj-resumo-import">
                <div><b className="oj-mono">{analise.validas}</b><span>linhas prontas</span></div>
                <div data-tom={analise.total_erros ? 'alerta' : undefined}><b className="oj-mono">{analise.total_erros}</b><span>com problema (ficam de fora)</span></div>
                <div><b className="oj-mono">{analise.linhas}</b><span>linhas no arquivo</span></div>
              </div>
            )}
          {analise.erros.length > 0 && (
            <details className="oj-erros"><summary>Ver as linhas com problema</summary>
              <ul>{analise.erros.map((e) => <li key={e.linha}><span className="oj-mono">Linha {e.linha}</span>{e.erro}</li>)}</ul>
              {analise.total_erros > analise.erros.length && <p className="oj-ajuda">E mais {analise.total_erros - analise.erros.length}.</p>}
            </details>
          )}
          <div className="flex gap-2 justify-end flex-wrap">
            <Botao onClick={() => { setAnalise(null); setArquivo(null); }}>Trocar arquivo</Botao>
            <Botao escuro icone={Upload} disabled={ocupado || analise.faltam.length > 0 || !analise.validas} onClick={() => void executar()}>
              {ocupado ? 'Importando…' : `Importar ${analise.validas} ${analise.validas === 1 ? 'linha' : 'linhas'}`}
            </Botao>
          </div>
          <p className="oj-ajuda">Quem já está cadastrado com o mesmo CPF ou CNPJ não é duplicado: só os campos vazios são preenchidos. Processo que já existe é mantido como está.</p>
        </section>
      )}

      {resultado && (
        <section className="k-cartao oj-passo oj-feito">
          <Ilustra nome="importar" />
          <div>
            <h2><Check className="w-5 h-5" />Importação concluída</h2>
            <p>{resultado.criados} {resultado.criados === 1 ? 'registro criado' : 'registros criados'}
              {resultado.atualizados ? `, ${resultado.atualizados} completados` : ''}{resultado.ignorados ? `, ${resultado.ignorados} já existiam` : ''}
              {resultado.clientes_criados ? `, ${resultado.clientes_criados} clientes novos` : ''}{resultado.total_erros ? `, ${resultado.total_erros} com erro` : ''}.</p>
            {tipo === 'processos' && resultado.criados > 0 && <p className="oj-ajuda">Os processos novos são consultados no tribunal aos poucos, na rotina de monitoramento. As movimentações aparecem nas próximas horas.</p>}
            {resultado.erros.length > 0 && <ul className="oj-erros-lista">{resultado.erros.slice(0, 12).map((e) => <li key={e.linha}><span className="oj-mono">Linha {e.linha}</span>{e.erro}</li>)}</ul>}
          </div>
        </section>
      )}

      {!analise && !resultado && !historico.length && (
        <div className="oj-vazio-ilustrado"><Ilustra nome="importar" /><h2>Troque de sistema sem redigitar</h2><p>A planilha é lida no servidor do escritório. Nada é enviado a terceiros.</p></div>
      )}
      {historico.length > 0 && (
        <Grupo titulo="Importações feitas" pasta><Tabela colunas={colunasHist} linhas={historico} chave={(i) => i.id} rotulo="importações" /></Grupo>
      )}
    </Pagina>
  );
}
