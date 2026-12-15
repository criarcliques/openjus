// As ferramentas de PDF, uma por componente. Todas trabalham no navegador (lib/pdf); só "Dividir por tipo" consulta a
// API, e manda apenas o começo do texto de cada página.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Plus, Sparkles, X } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { SessaoRito } from '../../lib/api';
import { Abas, Botao, Campo, Chips, Pilula } from '../../ui/kit';
import {
  abrir, comprimirImagens, comSufixo, dividir, dividirPorTamanho, ErroPdf, extrair, gerarCapa, gruposACada, imagensParaPdf, juntar, lerIntervalos,
  montarDeImagens, montarDossie, proteger, removerSenha, salvar, tamanhoLegivel, temProtecao, type DadosCapa, type NivelCompressao,
} from '../../lib/pdf/motor';
import { abrirLeitura, desenhar, lerTextos, miniatura, paginasComoJpeg, pdfParaImagens, recodificarNoCanvas } from '../../lib/pdf/leitor';
import { pdfApi, type DocumentoSeparado, type InfoSeparacao, type Separacao } from '../../lib/api-pdf';
import { BarraAndamento, Lista, Marcar, mbParaBytes, Opcoes, plural, Privado, Resultado, Soltar, useItens, useTarefa, type Item, type Saida } from './comum';

const Erro = ({ texto }: { texto: string | null }) => (texto ? <div className="k-aviso" data-tom="urgente" role="alert"><AlertTriangle className="w-4 h-4 mt-0.5" />{texto}</div> : null);
const Aviso = ({ texto }: { texto: string | null }) => (texto ? <div className="k-aviso" data-tom="alerta"><AlertTriangle className="w-4 h-4 mt-0.5" />{texto}</div> : null);
const semExt = (nome: string) => nome.replace(/\.[a-z0-9]{2,5}$/i, '') || 'arquivo';
const nomePdf = (nome: string) => `${semExt(nome.trim()) || 'arquivo'}.pdf`;
const prontos = (itens: Item[]) => itens.filter((i) => !i.erro && !i.comSenha);
const comProblema = (itens: Item[]) => (itens.some((i) => i.comSenha) ? 'Há PDF com senha na lista. Tire a senha antes em "Remover senha" ou retire o arquivo.' : itens.some((i) => i.erro) ? 'Retire da lista o arquivo que não pôde ser lido.' : null);

// ================================================================ Juntar ================================================================

export function Juntar() {
  const a = useItens('pdf');
  const t = useTarefa();
  const [nome, setNome] = useState('documentos-juntos');
  const [saidas, setSaidas] = useState<Saida[] | null>(null);
  const paginas = a.itens.reduce((s, i) => s + (i.paginas || 0), 0);
  const problema = comProblema(a.itens);

  if (saidas) return <Resultado saidas={saidas} nomeZip="pdfs.zip" onRecomecar={() => { setSaidas(null); a.limpar(); }} />;
  return (
    <section className="k-cartao pf-bloco">
      <Soltar tipo="pdf" compacto={a.itens.length > 0} onArquivos={(f) => void a.adicionar(f)}>Solte dois ou mais PDFs. Depois é só arrastar para acertar a ordem.</Soltar>
      <Aviso texto={a.aviso} />
      <Lista itens={a.itens} onMover={a.mover} onRemover={a.remover} />
      {a.itens.length > 0 && (<>
        <Campo rotulo="Nome do arquivo final"><input className="k-input" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} /></Campo>
        <Erro texto={t.erro || problema} />
        {t.andamento && <BarraAndamento a={t.andamento} />}
        <div className="pf-acoes">
          {paginas > 0 && <span className="oj-ajuda" style={{ margin: 0, marginRight: 'auto' }}>{plural(a.itens.length, 'arquivo', 'arquivos')}, {plural(paginas, 'página', 'páginas')} no total</span>}
          <Botao escuro disabled={t.ocupado || a.itens.length < 2 || !!problema} onClick={() => void t.rodar('Juntando…', async (avisar) => {
            const bytes = await juntar(a.itens.map((i) => i.bytes), (f, n) => avisar(`Juntando ${Math.min(f + 1, n)} de ${n}…`, f, n));
            setSaidas([{ nome: nomePdf(nome), bytes }]);
          })}>{a.itens.length < 2 ? 'Adicione mais um PDF' : `Juntar ${a.itens.length} PDFs`}</Botao>
        </div>
      </>)}
    </section>
  );
}

// ================================================================ Dividir ================================================================

const MAX_MINIATURAS = 240;
/** grade de páginas com miniaturas que vão chegando; clique marca ou desmarca */
function GradePaginas({ bytes, total, marcadas, onAlternar }: { bytes: Uint8Array; total: number; marcadas: Set<number>; onAlternar: (n: number) => void }) {
  const [minis, setMinis] = useState<Record<number, string>>({});
  useEffect(() => {
    let vivo = true;
    let doc: PDFDocumentProxy | null = null;
    setMinis({});
    void (async () => {
      try {
        doc = await abrirLeitura(bytes);
        for (let n = 1; n <= Math.min(total, MAX_MINIATURAS) && vivo; n += 1) {
          const url = await miniatura(doc, n, 110);
          if (vivo) setMinis((m) => ({ ...m, [n]: url }));
        }
      } catch { /* sem miniatura: a grade continua funcionando pelos números */ } finally { void doc?.loadingTask.destroy(); }
    })();
    return () => { vivo = false; };
  }, [bytes, total]);
  return (
    <div className="pf-paginas" role="group" aria-label="Páginas do PDF">
      {Array.from({ length: total }, (_, k) => k + 1).map((n) => (
        <button key={n} type="button" className="pf-pagina" data-ativo={marcadas.has(n)} aria-pressed={marcadas.has(n)} onClick={() => onAlternar(n)} aria-label={`Página ${n}`}>
          <span className="pf-folha" style={minis[n] ? { backgroundImage: `url(${minis[n]})` } : undefined} />{n}
        </button>
      ))}
    </div>
  );
}

type ModoDividir = 'escolher' | 'intervalos' | 'cada' | 'tamanho';
export function Dividir() {
  const a = useItens('pdf', false);
  const t = useTarefa();
  const arq = a.itens[0];
  const total = arq?.paginas || 0;
  const [modo, setModo] = useState<ModoDividir>('escolher');
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [separadas, setSeparadas] = useState(false);
  const [intervalos, setIntervalos] = useState('');
  const [cada, setCada] = useState('10');
  const [mb, setMb] = useState('5');
  const [saidas, setSaidas] = useState<Saida[] | null>(null);
  useEffect(() => { setMarcadas(new Set()); setIntervalos(''); }, [arq?.id]);

  const base = arq ? semExt(arq.nome) : '';
  const casas = (n: number) => String(n).length < 2 ? 2 : String(n).length;
  const previa = useMemo((): { grupos: number[][]; erro: string | null } => {
    if (!total) return { grupos: [], erro: null };
    try {
      if (modo === 'escolher') { const p = [...marcadas].sort((x, y) => x - y).map((n) => n - 1); return { grupos: !p.length ? [] : separadas ? p.map((i) => [i]) : [p], erro: null }; }
      if (modo === 'intervalos') return { grupos: intervalos.trim() ? lerIntervalos(intervalos, total) : [], erro: null };
      if (modo === 'cada') { const n = Number(cada); return Number.isInteger(n) && n >= 1 ? { grupos: gruposACada(total, n), erro: null } : { grupos: [], erro: 'Informe de quantas em quantas páginas cortar.' }; }
      return { grupos: [], erro: mbParaBytes(mb) < 50 * 1024 ? 'Informe o tamanho máximo de cada parte, em MB.' : null };
    } catch (e) { return { grupos: [], erro: e instanceof ErroPdf ? e.message : 'Intervalo inválido.' }; }
  }, [modo, marcadas, separadas, intervalos, cada, mb, total]);
  const pode = !!arq && total > 0 && !previa.erro && (modo === 'tamanho' || previa.grupos.length > 0);

  async function executar() {
    await t.rodar('Dividindo…', async (avisar) => {
      if (modo === 'tamanho') {
        const partes = await dividirPorTamanho(arq.bytes, mbParaBytes(mb), (f, n) => avisar(`Montando as partes (página ${Math.min(f + 1, n)} de ${n})…`, f, n));
        setSaidas(partes.map((p, i) => ({ nome: `${base}-parte-${String(i + 1).padStart(casas(partes.length), '0')}.pdf`, bytes: p.bytes,
          nota: `páginas ${p.de} a ${p.ate}${p.acima ? `: esta página sozinha passa de ${mb} MB. Passe a parte por "Comprimir".` : ''}`, tom: p.acima ? 'alerta' : undefined })));
        return;
      }
      const g = previa.grupos;
      const partes = await dividir(arq.bytes, g, (f, n) => avisar(`Gerando ${Math.min(f + 1, n)} de ${n}…`, f, n));
      setSaidas(partes.map((bytes, i) => {
        const [ini, fim] = [g[i][0] + 1, g[i][g[i].length - 1] + 1];
        const contiguo = g[i].every((p, k) => k === 0 || p === g[i][k - 1] + 1);
        const rotulo = !contiguo ? 'paginas-escolhidas' : ini === fim ? `pagina-${String(ini).padStart(casas(total), '0')}` : `paginas-${ini}-a-${fim}`;
        return { nome: `${base}-${rotulo}.pdf`, bytes, nota: plural(g[i].length, 'página', 'páginas') };
      }));
    });
  }

  if (saidas) return <Resultado saidas={saidas} nomeZip={`${base}-dividido.zip`} onRecomecar={() => setSaidas(null)} />;
  return (
    <section className="k-cartao pf-bloco">
      {!arq ? <Soltar tipo="pdf" multiplo={false} onArquivos={(f) => void a.adicionar(f)}>Um PDF por vez. Você escolhe as páginas, os intervalos ou o tamanho de cada parte.</Soltar>
        : <Lista itens={a.itens} onRemover={a.remover} />}
      <Aviso texto={a.aviso} />
      <Erro texto={arq ? comProblema(a.itens) : null} />
      {arq && total > 0 && (<>
        <Chips<ModoDividir> valor={modo} onChange={setModo} opcoes={[{ id: 'escolher', rotulo: 'Escolher páginas' }, { id: 'intervalos', rotulo: 'Por intervalos' }, { id: 'cada', rotulo: 'A cada N páginas' }, { id: 'tamanho', rotulo: 'Por tamanho (MB)' }]} />
        {modo === 'escolher' && (<>
          <div className="pf-acoes" style={{ justifyContent: 'space-between' }}>
            <span className="oj-ajuda" style={{ margin: 0 }}>Clique nas páginas que quer tirar. {marcadas.size > 0 && <b>{plural(marcadas.size, 'marcada', 'marcadas')}.</b>}</span>
            <span className="flex gap-2">
              <Botao onClick={() => setMarcadas(new Set(Array.from({ length: total }, (_, k) => k + 1)))}>Todas</Botao>
              <Botao onClick={() => setMarcadas(new Set())} disabled={!marcadas.size}>Nenhuma</Botao>
            </span>
          </div>
          <GradePaginas bytes={arq.bytes} total={total} marcadas={marcadas} onAlternar={(n) => setMarcadas((m) => { const s = new Set(m); if (s.has(n)) s.delete(n); else s.add(n); return s; })} />
          <Marcar marcado={separadas} onChange={setSeparadas} ajuda="Desmarcado, as páginas escolhidas saem juntas num PDF só.">Um arquivo para cada página</Marcar>
        </>)}
        {modo === 'intervalos' && <Campo rotulo={`Intervalos (o PDF tem ${plural(total, 'página', 'páginas')}). Cada trecho entre vírgulas vira um arquivo.`}>
          <input className="k-input" value={intervalos} onChange={(e) => setIntervalos(e.target.value)} placeholder="1-3, 4-10, 11-" autoFocus />
        </Campo>}
        {modo === 'cada' && <Campo rotulo="Cortar a cada quantas páginas" className="max-w-[240px]"><input className="k-input" inputMode="numeric" value={cada} onChange={(e) => setCada(e.target.value.replace(/\D/g, ''))} /></Campo>}
        {modo === 'tamanho' && (<>
          <Campo rotulo="Tamanho máximo de cada parte, em MB" className="max-w-[240px]"><input className="k-input" inputMode="decimal" value={mb} onChange={(e) => setMb(e.target.value.replace(/[^\d.,]/g, ''))} /></Campo>
          <p className="oj-ajuda" style={{ margin: 0 }}>Para protocolar em sistema que limita o tamanho de cada arquivo: as partes saem na ordem das páginas, cada uma dentro do limite. Confira o limite no sistema do tribunal antes de enviar.</p>
        </>)}
        <Erro texto={t.erro || previa.erro} />
        {t.andamento && <BarraAndamento a={t.andamento} />}
        <div className="pf-acoes">
          <Botao escuro disabled={!pode || t.ocupado} onClick={() => void executar()}>
            {modo === 'tamanho' ? `Dividir em partes de até ${mb || '?'} MB` : previa.grupos.length ? `Gerar ${plural(previa.grupos.length, 'arquivo', 'arquivos')}` : 'Dividir'}
          </Botao>
        </div>
      </>)}
    </section>
  );
}

// ================================================================ Comprimir ================================================================

type Nivel = 'leve' | 'recomendada' | 'forte' | 'maxima';
const NIVEIS: Array<{ id: Nivel; nome: string; ajuda: string; imagem?: NivelCompressao; paginas?: { dpi: number; qualidade: number } }> = [
  { id: 'leve', nome: 'Leve', ajuda: 'Quase sem perda visível. Reduz as imagens e fotos de dentro do PDF; o texto continua texto.', imagem: { qualidade: 0.78, ladoMax: 2200 } },
  { id: 'recomendada', nome: 'Recomendada', ajuda: 'Bom equilíbrio para documento escaneado: fica legível na tela e na impressão. O texto continua texto.', imagem: { qualidade: 0.62, ladoMax: 1650 } },
  { id: 'forte', nome: 'Forte', ajuda: 'Imagens bem menores, com perda perceptível em foto e carimbo. O texto continua texto.', imagem: { qualidade: 0.45, ladoMax: 1240 } },
  { id: 'maxima', nome: 'Máxima (página vira imagem)', ajuda: 'Cada página é refeita como imagem. É o que mais reduz, mas o texto deixa de ser selecionável e pesquisável. Use só quando as outras não bastarem.', paginas: { dpi: 110, qualidade: 0.5 } },
];

export function Comprimir() {
  const a = useItens('pdf');
  const t = useTarefa();
  const [nivel, setNivel] = useState<Nivel>('recomendada');
  const [mb, setMb] = useState('');
  const [saidas, setSaidas] = useState<Saida[] | null>(null);
  const alvo = mbParaBytes(mb);
  const problema = comProblema(a.itens);

  async function comprimirUm(bytes: Uint8Array, n: (typeof NIVEIS)[number], avisar: (f: number, total: number) => void): Promise<Uint8Array> {
    if (n.paginas) return montarDeImagens(await paginasComoJpeg(bytes, n.paginas.dpi, n.paginas.qualidade, avisar));
    const doc = await abrir(bytes);
    await comprimirImagens(doc, n.imagem as NivelCompressao, recodificarNoCanvas, avisar);
    return salvar(doc);
  }
  async function executar() {
    await t.rodar('Comprimindo…', async (avisar) => {
      const feitos: Saida[] = [];
      const inicio = NIVEIS.findIndex((n) => n.id === nivel);
      for (const [k, item] of a.itens.entries()) {
        const onde = a.itens.length > 1 ? ` (${k + 1} de ${a.itens.length})` : '';
        let melhor = item.bytes;
        let usado: string | null = null;
        // com tamanho-alvo, sobe de nível até caber; sem alvo, só o nível escolhido
        for (let i = inicio; i < NIVEIS.length; i += 1) {
          const n = NIVEIS[i];
          const r = await comprimirUm(item.bytes, n, (f, total) => avisar(`${item.nome}${onde}: ${n.nome.toLowerCase()}…`, f, total));
          if (r.length < melhor.length) { melhor = r; usado = n.nome; }
          if (!alvo || melhor.length <= alvo) break;
        }
        const coube = !alvo || melhor.length <= alvo;
        const nota = !usado ? 'Já estava enxuto: não deu para reduzir. O arquivo foi mantido como veio.'
          : !coube ? `Chegou a ${tamanhoLegivel(melhor.length)}, acima do alvo de ${mb} MB mesmo no nível máximo. Divida em "Dividir" por tamanho.`
            : `Nível usado: ${usado.toLowerCase()}${usado.startsWith('Máxima') ? ' (o texto virou imagem)' : ''}`;
        feitos.push({ nome: comSufixo(item.nome, 'comprimido'), bytes: melhor, antes: item.tamanho, nota, tom: !usado || !coube ? 'alerta' : 'ok' });
      }
      setSaidas(feitos);
    });
  }

  if (saidas) return <Resultado saidas={saidas} nomeZip="pdfs-comprimidos.zip" onRecomecar={() => { setSaidas(null); a.limpar(); }} />;
  return (
    <section className="k-cartao pf-bloco">
      <Soltar tipo="pdf" compacto={a.itens.length > 0} onArquivos={(f) => void a.adicionar(f)}>Um ou vários PDFs. O ganho é maior em documento escaneado e em PDF com fotos.</Soltar>
      <Aviso texto={a.aviso} />
      <Lista itens={a.itens} onRemover={a.remover} />
      {a.itens.length > 0 && (<>
        <Opcoes<Nivel> rotulo="Nível de compressão" valor={nivel} onChange={setNivel} opcoes={NIVEIS} />
        <Campo rotulo="Tamanho máximo por arquivo, em MB (opcional)" className="max-w-[300px]">
          <input className="k-input" inputMode="decimal" value={mb} onChange={(e) => setMb(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="Ex.: 5" />
        </Campo>
        {alvo > 0 && <p className="oj-ajuda" style={{ margin: 0 }}>Com tamanho máximo, a compressão começa em "{NIVEIS.find((n) => n.id === nivel)?.nome}" e só aperta mais se o arquivo ainda não couber em {mb} MB.</p>}
        <Erro texto={t.erro || problema} />
        {t.andamento && <BarraAndamento a={t.andamento} />}
        <div className="pf-acoes"><Botao escuro disabled={t.ocupado || !!problema || !prontos(a.itens).length} onClick={() => void executar()}>{`Comprimir ${plural(a.itens.length, 'PDF', 'PDFs')}`}</Botao></div>
      </>)}
    </section>
  );
}

// ================================================================ Converter imagens ================================================================

type Sentido = 'para-pdf' | 'para-imagem';
export function ConverterImagens() {
  const [sentido, setSentido] = useState<Sentido>('para-pdf');
  return (<>
    <Abas<Sentido> valor={sentido} onChange={setSentido} opcoes={[{ id: 'para-pdf', rotulo: 'Imagens para PDF' }, { id: 'para-imagem', rotulo: 'PDF para imagens' }]} />
    {sentido === 'para-pdf' ? <ImagensParaPdf /> : <PdfParaImagens />}
  </>);
}

function ImagensParaPdf() {
  const a = useItens('imagem');
  const t = useTarefa();
  const [pagina, setPagina] = useState<'a4' | 'ajustada'>('a4');
  const [nome, setNome] = useState('documento');
  const [saidas, setSaidas] = useState<Saida[] | null>(null);
  const boas = a.itens.filter((i) => i.imagem);
  const carregando = a.itens.some((i) => !i.imagem && !i.erro);

  if (saidas) return <Resultado saidas={saidas} nomeZip="pdf.zip" onRecomecar={() => { setSaidas(null); a.limpar(); }} />;
  return (
    <section className="k-cartao pf-bloco">
      <Soltar tipo="imagem" compacto={a.itens.length > 0} onArquivos={(f) => void a.adicionar(f)}>Fotos de documento, prints, imagens escaneadas. Cada imagem vira uma página, na ordem da lista.</Soltar>
      <Aviso texto={a.aviso} />
      <Lista itens={a.itens} onMover={a.mover} onRemover={a.remover} />
      {a.itens.length > 0 && (<>
        <Opcoes rotulo="Tamanho da página" valor={pagina} onChange={setPagina} opcoes={[
          { id: 'a4', nome: 'Folha A4', ajuda: 'A imagem é centralizada na folha, com margem. Em pé ou deitada conforme a imagem. É o formato que os tribunais esperam.' },
          { id: 'ajustada', nome: 'Página do tamanho da imagem', ajuda: 'Sem margem: a página acompanha a proporção de cada imagem.' },
        ]} />
        <Campo rotulo="Nome do PDF"><input className="k-input" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} /></Campo>
        <Erro texto={t.erro || (a.itens.some((i) => i.erro) ? 'Retire da lista a imagem que não pôde ser aberta.' : null)} />
        {t.andamento && <BarraAndamento a={t.andamento} />}
        <div className="pf-acoes">
          <Botao escuro disabled={t.ocupado || carregando || !boas.length || a.itens.some((i) => i.erro)} onClick={() => void t.rodar('Montando o PDF…', async () => {
            setSaidas([{ nome: nomePdf(nome), bytes: await imagensParaPdf(boas.map((i) => i.imagem!), { pagina, margem: 24 }), nota: plural(boas.length, 'página', 'páginas') }]);
          })}>{carregando ? 'Preparando as imagens…' : `Gerar PDF com ${plural(boas.length, 'imagem', 'imagens')}`}</Botao>
        </div>
      </>)}
    </section>
  );
}

function PdfParaImagens() {
  const a = useItens('pdf', false);
  const t = useTarefa();
  const arq = a.itens[0];
  const [formato, setFormato] = useState<'jpg' | 'png'>('jpg');
  const [dpi, setDpi] = useState<'100' | '150' | '220'>('150');
  const [saidas, setSaidas] = useState<Saida[] | null>(null);
  const problema = comProblema(a.itens);

  if (saidas) return <Resultado saidas={saidas} nomeZip={`${semExt(arq?.nome || 'pdf')}-imagens.zip`} onRecomecar={() => setSaidas(null)} />;
  return (
    <section className="k-cartao pf-bloco">
      {!arq ? <Soltar tipo="pdf" multiplo={false} onArquivos={(f) => void a.adicionar(f)}>Cada página do PDF vira uma imagem.</Soltar> : <Lista itens={a.itens} onRemover={a.remover} />}
      <Aviso texto={a.aviso} />
      {arq && (<>
        <div className="pf-linha-campos">
          <Campo rotulo="Formato"><Chips valor={formato} onChange={setFormato} opcoes={[{ id: 'jpg', rotulo: 'JPG (menor)' }, { id: 'png', rotulo: 'PNG (sem perda)' }]} /></Campo>
          <Campo rotulo="Nitidez"><Chips valor={dpi} onChange={setDpi} opcoes={[{ id: '100', rotulo: 'Tela' }, { id: '150', rotulo: 'Boa' }, { id: '220', rotulo: 'Impressão' }]} /></Campo>
        </div>
        <Erro texto={t.erro || problema} />
        {t.andamento && <BarraAndamento a={t.andamento} />}
        <div className="pf-acoes">
          <Botao escuro disabled={t.ocupado || !!problema || !arq.paginas} onClick={() => void t.rodar('Convertendo…', async (avisar) => {
            const imagens = await pdfParaImagens(arq.bytes, semExt(arq.nome), { dpi: Number(dpi), formato }, (f, n) => avisar(`Página ${Math.min(f + 1, n)} de ${n}…`, f, n));
            setSaidas(imagens.map((i) => ({ ...i, tipo: formato === 'png' ? 'image/png' : 'image/jpeg' })));
          })}>{arq.paginas ? `Converter ${plural(arq.paginas, 'página', 'páginas')}` : 'Converter'}</Botao>
        </div>
      </>)}
    </section>
  );
}

// ================================================================ Remover senha ================================================================

export function RemoverSenha() {
  const a = useItens('pdf', false);
  const t = useTarefa();
  const arq = a.itens[0];
  const [senha, setSenha] = useState('');
  const [estado, setEstado] = useState<'vendo' | 'livre' | 'restrito' | 'trancado'>('vendo');
  const [saidas, setSaidas] = useState<Saida[] | null>(null);
  useEffect(() => {
    setSenha(''); setEstado('vendo'); t.setErro(null);
    if (!arq) return;
    let vivo = true;
    void (async () => {
      if (!(await temProtecao(arq.bytes))) { if (vivo) setEstado('livre'); return; }
      // abre sem senha? então só tem restrição (imprimir, copiar): sai sem pedir nada
      try { await removerSenha(arq.bytes); if (vivo) setEstado('restrito'); } catch { if (vivo) setEstado('trancado'); }
    })();
    return () => { vivo = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arq?.id]);

  if (saidas) return <Resultado saidas={saidas} nomeZip="pdf.zip" titulo="Senha removida" onRecomecar={() => { setSaidas(null); a.limpar(); }} />;
  return (
    <section className="k-cartao pf-bloco">
      {!arq ? <Soltar tipo="pdf" multiplo={false} onArquivos={(f) => void a.adicionar(f)}>Para o PDF que pede senha ao abrir ou que não deixa imprimir e copiar. Você precisa saber a senha de abertura: a ferramenta não descobre senha.</Soltar>
        : <Lista itens={a.itens.map((i) => ({ ...i, erro: undefined }))} onRemover={a.remover} />}
      <Aviso texto={a.aviso} />
      {arq && estado === 'livre' && <div className="k-aviso" data-tom="ok">Este PDF não tem senha nem restrição. Não há o que remover.</div>}
      {arq && estado === 'restrito' && <p className="oj-ajuda" style={{ margin: 0 }}>Este PDF abre sem senha, mas veio com restrição (imprimir, copiar ou editar). Dá para tirar sem informar nada.</p>}
      {arq && estado === 'trancado' && (
        <Campo rotulo="Senha de abertura do PDF" className="max-w-[360px]">
          <input className="k-input" type="password" autoComplete="off" value={senha} onChange={(e) => { setSenha(e.target.value); t.setErro(null); }} autoFocus />
        </Campo>
      )}
      <Erro texto={t.erro} />
      {t.andamento && <BarraAndamento a={t.andamento} />}
      {arq && (estado === 'restrito' || estado === 'trancado') && (
        <div className="pf-acoes">
          <Botao escuro disabled={t.ocupado || (estado === 'trancado' && !senha)} onClick={() => void t.rodar('Removendo a senha…', async () => {
            setSaidas([{ nome: comSufixo(arq.nome, 'sem-senha'), bytes: await removerSenha(arq.bytes, estado === 'trancado' ? senha : undefined) }]);
          })}>{estado === 'restrito' ? 'Tirar as restrições' : 'Remover a senha'}</Botao>
        </div>
      )}
    </section>
  );
}

// ================================================================ Proteger ================================================================

export function Proteger() {
  const a = useItens('pdf');
  const t = useTarefa();
  const [senha, setSenha] = useState('');
  const [repetir, setRepetir] = useState('');
  const [mostrar, setMostrar] = useState(false);
  const [imprimir, setImprimir] = useState(true);
  const [copiar, setCopiar] = useState(true);
  const [editar, setEditar] = useState(false);
  const [saidas, setSaidas] = useState<Saida[] | null>(null);
  const problema = comProblema(a.itens);
  const aviso = senha && senha.length < 6 ? 'Use pelo menos 6 caracteres.' : repetir && senha !== repetir ? 'As duas senhas não conferem.' : null;
  const pode = senha.length >= 6 && senha === repetir && !problema && prontos(a.itens).length > 0;

  if (saidas) return (
    <Resultado saidas={saidas} nomeZip="pdfs-protegidos.zip" titulo="PDF protegido" onRecomecar={() => { setSaidas(null); setSenha(''); setRepetir(''); a.limpar(); }}>
      <div className="oj-nota"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /><span>Guarde a senha (o Cofre do escritório serve para isso). Ela não fica registrada aqui e, sem ela, o arquivo não abre. Mande a senha ao cliente por um canal diferente do que leva o arquivo.</span></div>
    </Resultado>
  );
  return (
    <section className="k-cartao pf-bloco">
      <Soltar tipo="pdf" compacto={a.itens.length > 0} onArquivos={(f) => void a.adicionar(f)}>O PDF passa a pedir senha para abrir (criptografia AES de 256 bits). Vários arquivos recebem a mesma senha.</Soltar>
      <Aviso texto={a.aviso} />
      <Lista itens={a.itens} onRemover={a.remover} />
      {a.itens.length > 0 && (<>
        <div className="pf-linha-campos">
          <Campo rotulo="Senha para abrir"><input className="k-input" type={mostrar ? 'text' : 'password'} autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} /></Campo>
          <Campo rotulo="Repita a senha"><input className="k-input" type={mostrar ? 'text' : 'password'} autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} /></Campo>
        </div>
        <Marcar marcado={mostrar} onChange={setMostrar}>Mostrar a senha</Marcar>
        <div className="pf-pilha">
          <span className="oj-rotulo" style={{ margin: 0 }}>Quem abrir com a senha pode</span>
          <Marcar marcado={imprimir} onChange={setImprimir}>Imprimir</Marcar>
          <Marcar marcado={copiar} onChange={setCopiar}>Copiar texto</Marcar>
          <Marcar marcado={editar} onChange={setEditar} ajuda="Essas permissões são respeitadas pelos leitores de PDF comuns; o que protege de verdade o conteúdo é a senha de abertura.">Editar, anotar e preencher</Marcar>
        </div>
        <Erro texto={t.erro || problema} />
        <Aviso texto={aviso} />
        {t.andamento && <BarraAndamento a={t.andamento} />}
        <div className="pf-acoes">
          <Botao escuro disabled={!pode || t.ocupado} onClick={() => void t.rodar('Protegendo…', async (avisar) => {
            const feitos: Saida[] = [];
            for (const [k, item] of a.itens.entries()) {
              avisar(`Protegendo ${k + 1} de ${a.itens.length}…`, k, a.itens.length);
              feitos.push({ nome: comSufixo(item.nome, 'protegido'), bytes: await proteger(item.bytes, { senha, imprimir, copiar, editar }) });
            }
            setSaidas(feitos);
          })}>{`Proteger ${plural(a.itens.length, 'PDF', 'PDFs')}`}</Botao>
        </div>
      </>)}
    </section>
  );
}

// ================================================================ Gerar capa ================================================================

const CHAVE_CAPA = 'openjus-pdf-capa';
interface Preferido { escritorio?: string; logo?: string }
function lerPreferido(usuarioId: number): Preferido { try { return JSON.parse(window.localStorage.getItem(`${CHAVE_CAPA}-${usuarioId}`) || '{}') || {}; } catch { return {}; } }
function guardarPreferido(usuarioId: number, p: Preferido) { try { window.localStorage.setItem(`${CHAVE_CAPA}-${usuarioId}`, JSON.stringify(p)); } catch { /* sem espaço: só não lembra */ } }
function logoDeDataUrl(url?: string): DadosCapa['logo'] {
  const m = url?.match(/^data:image\/(png|jpeg);base64,(.+)$/);
  if (!m) return null;
  const bin = atob(m[2]);
  return { bytes: Uint8Array.from(bin, (c) => c.charCodeAt(0)), tipo: m[1] === 'png' ? 'png' : 'jpg' };
}
/** logo escolhida → PNG pequeno (até 600 px), para caber no navegador e manter a transparência */
async function logoParaDataUrl(f: File): Promise<string> {
  const img = await createImageBitmap(f);
  const k = Math.min(1, 600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  (c.getContext('2d') as CanvasRenderingContext2D).drawImage(img, 0, 0, c.width, c.height);
  img.close();
  return c.toDataURL('image/png');
}

export function GerarCapa({ sessao }: { sessao: SessaoRito }) {
  const a = useItens('pdf');
  const t = useTarefa();
  const inicial = useMemo(() => lerPreferido(sessao.usuario.id), [sessao.usuario.id]);
  const [escritorio, setEscritorio] = useState(inicial.escritorio ?? sessao.conta.nome);
  const [logo, setLogo] = useState<string | undefined>(inicial.logo);
  const [tipo, setTipo] = useState('Dossiê do cliente');
  const [titulo, setTitulo] = useState('');
  const [cliente, setCliente] = useState('');
  const [processo, setProcesso] = useState('');
  const [juizo, setJuizo] = useState('');
  const [contraria, setContraria] = useState('');
  const [responsavel, setResponsavel] = useState([sessao.usuario.nome, sessao.usuario.oab ? `OAB ${sessao.usuario.oab}` : ''].filter(Boolean).join(', '));
  const [data, setData] = useState(new Date().toLocaleDateString('pt-BR'));
  const [observacao, setObservacao] = useState('');
  const [comIndice, setComIndice] = useState(true);
  const [numerar, setNumerar] = useState(true);
  const [previa, setPrevia] = useState<string | null>(null);
  const [saidas, setSaidas] = useState<Saida[] | null>(null);
  const [erroLogo, setErroLogo] = useState<string | null>(null);
  useEffect(() => { guardarPreferido(sessao.usuario.id, { escritorio, logo }); }, [sessao.usuario.id, escritorio, logo]);

  const dados: DadosCapa = useMemo(() => ({
    escritorio, tipo, titulo: titulo.trim() || 'Título do dossiê', data, observacao, logo: logoDeDataUrl(logo),
    campos: [{ rotulo: 'Cliente', valor: cliente }, { rotulo: 'Processo', valor: processo }, { rotulo: 'Juízo', valor: juizo }, { rotulo: 'Parte contrária', valor: contraria }, { rotulo: 'Responsável', valor: responsavel }],
  }), [escritorio, tipo, titulo, data, observacao, logo, cliente, processo, juizo, contraria, responsavel]);
  const docs = prontos(a.itens);
  const assinatura = docs.map((i) => `${i.nome}:${i.paginas || 0}`).join('|');

  // prévia da capa: refeita meio segundo depois da última tecla
  useEffect(() => {
    let vivo = true;
    const espera = setTimeout(async () => {
      try {
        let pagina = 2;
        const indice = comIndice && docs.length ? docs.map((i) => { const item = { nome: semExt(i.nome).replace(/_+/g, ' '), pagina, paginas: i.paginas || 1 }; pagina += item.paginas; return item; }) : undefined;
        const doc = await abrirLeitura(await gerarCapa({ ...dados, indice }));
        const { canvas } = await desenhar(doc, 1, { larguraMax: 760 });
        const url = canvas.toDataURL('image/jpeg', 0.85);
        void doc.loadingTask.destroy();
        if (vivo) setPrevia(url);
      } catch { /* a prévia é só conforto: o erro de verdade aparece ao gerar */ }
    }, 450);
    return () => { vivo = false; clearTimeout(espera); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, comIndice, assinatura]);

  async function escolherLogo(f?: File | null) {
    setErroLogo(null);
    if (!f) return;
    try { setLogo(await logoParaDataUrl(f)); } catch { setErroLogo('Não consegui abrir a imagem da logo. Use PNG ou JPG.'); }
  }
  const problema = comProblema(a.itens);
  const base = (cliente.trim() || titulo.trim() || 'capa').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'capa';

  if (saidas) return <Resultado saidas={saidas} nomeZip="dossie.zip" titulo={docs.length ? 'Dossiê pronto' : 'Capa pronta'} onRecomecar={() => setSaidas(null)} />;
  return (
    <div className="pf-colunas">
      <div className="pf-pilha">
        <section className="k-cartao pf-bloco">
          <h2>Dados da capa</h2>
          <Campo rotulo="Título"><input className="k-input" value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Documentos para ação de concessão de aposentadoria" maxLength={160} autoFocus /></Campo>
          <div className="pf-linha-campos">
            <Campo rotulo="Linha acima do título"><input className="k-input" value={tipo} onChange={(e) => setTipo(e.target.value)} maxLength={60} /></Campo>
            <Campo rotulo="Data"><input className="k-input" value={data} onChange={(e) => setData(e.target.value)} maxLength={40} /></Campo>
          </div>
          <div className="pf-linha-campos">
            <Campo rotulo="Cliente"><input className="k-input" value={cliente} onChange={(e) => setCliente(e.target.value)} maxLength={120} /></Campo>
            <Campo rotulo="Número do processo"><input className="k-input" value={processo} onChange={(e) => setProcesso(e.target.value)} maxLength={60} /></Campo>
          </div>
          <div className="pf-linha-campos">
            <Campo rotulo="Juízo ou vara"><input className="k-input" value={juizo} onChange={(e) => setJuizo(e.target.value)} maxLength={140} /></Campo>
            <Campo rotulo="Parte contrária"><input className="k-input" value={contraria} onChange={(e) => setContraria(e.target.value)} maxLength={120} /></Campo>
          </div>
          <Campo rotulo="Responsável"><input className="k-input" value={responsavel} onChange={(e) => setResponsavel(e.target.value)} maxLength={120} /></Campo>
          <Campo rotulo="Observação (opcional)"><textarea className="k-textarea" rows={2} value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={400} /></Campo>
          <p className="oj-ajuda" style={{ margin: 0 }}>Campo em branco não aparece na capa.</p>
        </section>

        <section className="k-cartao pf-bloco">
          <h2>Escritório</h2>
          <div className="pf-linha-campos">
            <Campo rotulo="Nome na capa"><input className="k-input" value={escritorio} onChange={(e) => setEscritorio(e.target.value)} maxLength={100} /></Campo>
            <Campo rotulo="Logo (PNG ou JPG, opcional)">
              <span className="flex gap-2 items-center">
                <label className="k-botao" style={{ cursor: 'pointer' }}>{logo ? 'Trocar logo' : 'Escolher logo'}
                  <input type="file" className="sr-only" accept="image/png,image/jpeg" onChange={(e) => { void escolherLogo(e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                {logo && <Botao onClick={() => setLogo(undefined)}>Tirar</Botao>}
              </span>
            </Campo>
          </div>
          <Erro texto={erroLogo} />
          <p className="oj-ajuda" style={{ margin: 0 }}>O nome e a logo ficam lembrados neste navegador para as próximas capas.</p>
        </section>

        <section className="k-cartao pf-bloco">
          <h2>Documentos do dossiê (opcional)</h2>
          <Soltar tipo="pdf" compacto={a.itens.length > 0} onArquivos={(f) => void a.adicionar(f)}>Solte os PDFs que vão atrás da capa. Sem documentos, sai só a capa.</Soltar>
          <Aviso texto={a.aviso} />
          <Lista itens={a.itens} onMover={a.mover} onRemover={a.remover} onRenomear={a.renomear} />
          {a.itens.length > 0 && (<>
            <p className="oj-ajuda" style={{ margin: 0 }}>O nome de cada arquivo é o que aparece no índice: clique no nome para ajustar.</p>
            <Marcar marcado={comIndice} onChange={setComIndice}>Índice na capa, com a página de cada documento</Marcar>
            <Marcar marcado={numerar} onChange={setNumerar}>Numerar as páginas (Pág. 2 de 40, no rodapé)</Marcar>
          </>)}
        </section>

        <Erro texto={t.erro || problema} />
        {t.andamento && <BarraAndamento a={t.andamento} />}
        <div className="pf-acoes">
          <Botao escuro disabled={t.ocupado || !!problema || !titulo.trim() || a.itens.some((i) => !i.paginas && !i.erro && !i.comSenha)} onClick={() => void t.rodar('Montando…', async (avisar) => {
            const r = await montarDossie({ ...dados, titulo: titulo.trim() }, docs.map((i) => ({ nome: i.nome, bytes: i.bytes })), { indice: comIndice, numerar }, (f, n) => avisar(`Montando ${Math.min(f + 1, n)} de ${n}…`, f, n));
            setSaidas([{ nome: `${docs.length ? 'dossie' : 'capa'}-${base}.pdf`, bytes: r.bytes, nota: plural(r.paginas, 'página', 'páginas') }]);
          })}>{!titulo.trim() ? 'Preencha o título' : docs.length ? `Gerar dossiê (capa + ${plural(docs.length, 'documento', 'documentos')})` : 'Gerar capa'}</Botao>
        </div>
      </div>

      <aside className="pf-previa" aria-label="Prévia da capa">
        <div className="pf-previa-folha">{previa ? <img src={previa} alt="Prévia da capa" /> : 'Montando a prévia…'}</div>
        <Privado />
      </aside>
    </div>
  );
}

// ================================================================ Dividir por tipo (IA) ================================================================

interface LinhaDoc { chave: number; tipo: string; nome: string; de: string; ate: string }
let chaveDoc = 0;
const paraLinha = (d: DocumentoSeparado): LinhaDoc => ({ chave: (chaveDoc += 1), tipo: d.tipo, nome: d.nome_arquivo, de: String(d.pagina_inicio), ate: String(d.pagina_fim) });

export function DividirPorTipo() {
  const a = useItens('pdf', false);
  const t = useTarefa();
  const arq = a.itens[0];
  const total = arq?.paginas || 0;
  const [info, setInfo] = useState<InfoSeparacao | null>(null);
  const [usarIa, setUsarIa] = useState(true);
  const [analise, setAnalise] = useState<(Separacao & { lidasPorOcr: number }) | null>(null);
  const [linhas, setLinhas] = useState<LinhaDoc[]>([]);
  const [minis, setMinis] = useState<Record<number, string>>({});
  const [saidas, setSaidas] = useState<Saida[] | null>(null);
  const docRef = useRef<PDFDocumentProxy | null>(null);
  useEffect(() => { void pdfApi.info().then(setInfo).catch(() => setInfo(null)); }, []);
  useEffect(() => { setAnalise(null); setLinhas([]); setMinis({}); return () => { void docRef.current?.loadingTask.destroy(); docRef.current = null; }; }, [arq?.id]);

  // miniatura da primeira página de cada documento proposto
  const primeiras = [...new Set(linhas.map((l) => Number(l.de)).filter((n) => Number.isInteger(n) && n >= 1 && n <= total))].join(',');
  useEffect(() => {
    let vivo = true;
    void (async () => {
      for (const n of primeiras.split(',').filter(Boolean).map(Number)) {
        if (!vivo || !docRef.current) return;
        if (minis[n]) continue;
        try { const url = await miniatura(docRef.current, n, 80); if (vivo) setMinis((m) => ({ ...m, [n]: url })); } catch { /* fica sem miniatura */ }
      }
    })();
    return () => { vivo = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primeiras]);

  const rotuloDe = (id: string) => info?.tipos.find((x) => x.id === id)?.rotulo || id;
  const iaLigada = !!info?.ia.ligada;
  const limite = info?.max_paginas || 500;

  async function analisar() {
    await t.rodar('Abrindo o PDF…', async (avisar) => {
      void docRef.current?.loadingTask.destroy();
      const doc = await abrirLeitura(arq.bytes);
      docRef.current = doc;
      const lido = await lerTextos(doc, { maxPorPagina: info?.max_trecho || 700, ocr: true }, (texto, f, n) => avisar(texto, f, n));
      avisar(iaLigada && usarIa ? 'Separando os documentos com a IA do escritório…' : 'Separando os documentos…');
      const r = await pdfApi.classificar(lido.textos, !usarIa);
      setAnalise({ ...r, lidasPorOcr: lido.lidasPorOcr });
      setLinhas(r.documentos.map(paraLinha));
    });
  }

  const validade = linhas.map((l) => { const de = Number(l.de); const ate = Number(l.ate); return Number.isInteger(de) && Number.isInteger(ate) && de >= 1 && ate >= de && ate <= total && l.nome.trim().length > 0; });
  const cobertas = new Set(linhas.flatMap((l, i) => (validade[i] ? Array.from({ length: Number(l.ate) - Number(l.de) + 1 }, (_, k) => Number(l.de) + k) : [])));
  const deFora = total - cobertas.size;
  const mudar = (chave: number, campo: Partial<LinhaDoc>) => setLinhas((ls) => ls.map((l, i) => {
    if (l.chave !== chave) return l;
    // trocou o tipo: o nome acompanha, mantendo o número de ordem
    const nome = campo.tipo && campo.tipo !== l.tipo ? `${String(i + 1).padStart(2, '0')}_${campo.tipo}.pdf` : l.nome;
    return { ...l, nome, ...campo };
  }));

  async function separar() {
    await t.rodar('Separando…', async (avisar) => {
      const origem = await abrir(arq.bytes);
      const feitos: Saida[] = [];
      for (const [i, l] of linhas.entries()) {
        avisar(`Gerando ${i + 1} de ${linhas.length}…`, i, linhas.length);
        const de = Number(l.de); const ate = Number(l.ate);
        feitos.push({ nome: nomePdf(l.nome), bytes: await extrair(origem, Array.from({ length: ate - de + 1 }, (_, k) => de - 1 + k)), nota: `${rotuloDe(l.tipo)} · ${de === ate ? `página ${de}` : `páginas ${de} a ${ate}`}` });
      }
      setSaidas(feitos);
    });
  }

  if (saidas) return <Resultado saidas={saidas} nomeZip={`${semExt(arq?.nome || 'documentos')}-separado.zip`} titulo="Documentos separados" onRecomecar={() => setSaidas(null)} />;
  return (
    <div className="pf-pilha">
      <section className="k-cartao pf-bloco">
        {!arq ? <Soltar tipo="pdf" multiplo={false} onArquivos={(f) => void a.adicionar(f)}>O PDF único que o cliente mandou com tudo junto: procuração, RG, comprovante de residência, contrato. Sai um arquivo para cada documento, já com nome.</Soltar>
          : <Lista itens={a.itens} onRemover={a.remover} />}
        <Aviso texto={a.aviso} />
        <Erro texto={arq ? comProblema(a.itens) : null} />
        {arq && total > limite && <Erro texto={`Este PDF tem ${total} páginas e o limite aqui é ${limite}. Divida o arquivo antes em "Dividir".`} />}
        {arq && !analise && total > 0 && total <= limite && (<>
          <div className="oj-nota">
            <Sparkles className="w-4 h-4 mt-0.5 shrink-0" />
            <span>
              O arquivo fica no seu navegador. O que vai para o servidor é só o começo do texto de cada página, para reconhecer o tipo do documento; nada é guardado.{' '}
              {info === null ? '' : iaLigada
                ? <>A separação por palavras-chave é revisada pela IA do escritório ({info.ia.nome}){info.ia.nuvem ? ', que fica na nuvem: CPF, RG, telefone e e-mail são trocados por marcadores antes de sair, mas nomes podem aparecer no trecho.' : ', que roda no próprio servidor.'}</>
                : 'O escritório está sem IA ligada: a separação é feita por palavras-chave, que já reconhecem os documentos mais comuns.'}
              {' '}Você confere e ajusta o resultado antes de cortar.
            </span>
          </div>
          {iaLigada && <Marcar marcado={usarIa} onChange={setUsarIa} ajuda={total > (info?.max_paginas_ia || 80) ? `Com mais de ${info?.max_paginas_ia} páginas a IA não é usada: ficam as palavras-chave.` : undefined}>Usar a IA para revisar a separação</Marcar>}
          <Erro texto={t.erro} />
          {t.andamento && <BarraAndamento a={t.andamento} />}
          <div className="pf-acoes"><Botao escuro icone={Sparkles} disabled={t.ocupado} onClick={() => void analisar()}>{`Analisar ${plural(total, 'página', 'páginas')}`}</Botao></div>
        </>)}
      </section>

      {arq && analise && (
        <section className="k-cartao pf-bloco">
          <div className="pf-acoes" style={{ justifyContent: 'space-between' }}>
            <h2>Confira antes de cortar</h2>
            <span className="flex gap-2 flex-wrap">
              <Pilula tom={analise.origem === 'ia' ? 'ok' : 'suave'}>{analise.origem === 'ia' ? 'Revisado pela IA' : 'Por palavras-chave'}</Pilula>
              {analise.lidasPorOcr > 0 && <Pilula tom="suave">{plural(analise.lidasPorOcr, 'página lida por OCR', 'páginas lidas por OCR')}</Pilula>}
            </span>
          </div>
          {analise.sem_texto > 0 && <Aviso texto={`${plural(analise.sem_texto, 'página ficou', 'páginas ficaram')} sem texto legível (imagem ruim ou em branco) e ${analise.sem_texto === 1 ? 'foi juntada' : 'foram juntadas'} ao documento anterior. Confira pelas miniaturas.`} />}
          <div className="pf-docs">
            {linhas.map((l, i) => (
              <div key={l.chave} className="pf-doc" data-erro={!validade[i]}>
                <span className="pf-mini">{minis[Number(l.de)] ? <img src={minis[Number(l.de)]} alt="" /> : null}</span>
                <select value={l.tipo} onChange={(e) => mudar(l.chave, { tipo: e.target.value })} aria-label={`Tipo do documento ${i + 1}`}>
                  {(info?.tipos || [{ id: l.tipo, rotulo: l.tipo }]).map((x) => <option key={x.id} value={x.id}>{x.rotulo}</option>)}
                </select>
                <input value={l.nome} onChange={(e) => mudar(l.chave, { nome: e.target.value })} aria-label={`Nome do arquivo ${i + 1}`} maxLength={120} />
                <span className="pf-faixa">p.
                  <input inputMode="numeric" value={l.de} onChange={(e) => mudar(l.chave, { de: e.target.value.replace(/\D/g, '') })} aria-label="Página inicial" />a
                  <input inputMode="numeric" value={l.ate} onChange={(e) => mudar(l.chave, { ate: e.target.value.replace(/\D/g, '') })} aria-label="Página final" />
                </span>
                <button type="button" className="pf-botao-icone" onClick={() => setLinhas((ls) => ls.filter((x) => x.chave !== l.chave))} aria-label={`Tirar o documento ${i + 1}`}><X className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
          <div className="pf-acoes" style={{ justifyContent: 'flex-start' }}>
            <Botao icone={Plus} onClick={() => setLinhas((ls) => [...ls, { chave: (chaveDoc += 1), tipo: 'outro', nome: `${String(ls.length + 1).padStart(2, '0')}_outro.pdf`, de: '', ate: '' }])}>Adicionar documento</Botao>
          </div>
          {validade.some((v) => !v) && <Erro texto={`Há linha com página fora do PDF (ele tem ${total}) ou sem nome.`} />}
          {deFora > 0 && validade.every(Boolean) && <Aviso texto={`${plural(deFora, 'página não entra', 'páginas não entram')} em nenhum documento e ${deFora === 1 ? 'vai ficar' : 'vão ficar'} de fora.`} />}
          <Erro texto={t.erro} />
          {t.andamento && <BarraAndamento a={t.andamento} />}
          <div className="pf-acoes">
            <Botao onClick={() => { setAnalise(null); setLinhas([]); }}>Analisar de novo</Botao>
            <Botao escuro disabled={t.ocupado || !linhas.length || validade.some((v) => !v)} onClick={() => void separar()}>{`Separar em ${plural(linhas.length, 'arquivo', 'arquivos')}`}</Botao>
          </div>
        </section>
      )}
    </div>
  );
}
