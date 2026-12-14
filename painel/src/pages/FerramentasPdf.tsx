// FERRAMENTAS DE PDF — juntar, dividir, comprimir, converter, proteger, gerar capa e separar por tipo de documento.
// Tudo roda no navegador de quem usa (o arquivo não é enviado ao servidor). As ferramentas e a biblioteca de PDF só
// são baixadas quando a pessoa abre uma delas.
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import type { SessaoRito } from '../lib/api';
import type { SecaoDestino } from '../components/RadarInicio';
import { Migalha, Pagina, Pilula, Topo } from '../ui/kit';
import { OjPdfCapa, OjPdfComprimir, OjPdfDividir, OjPdfImagem, OjPdfJuntar, OjPdfProteger, OjPdfSenha, OjPdfTipos } from '../ui/icones';
import { ShieldCheck } from 'lucide-react';
import '../ui/pdf.css';

// a nota de privacidade mora aqui (e não em pdf/comum) para esta tela não puxar a biblioteca de PDF para o pacote principal
const Privado = ({ children }: { children?: ReactNode }) => (
  <p className="pf-privado"><ShieldCheck className="w-4 h-4" strokeWidth={1.8} /><span>{children || 'Seus arquivos não saem do computador: tudo é feito no navegador, nada é enviado nem guardado no servidor.'}</span></p>
);

const carregar = () => import('./pdf/ferramentas');
const Juntar = lazy(() => carregar().then((m) => ({ default: m.Juntar })));
const Dividir = lazy(() => carregar().then((m) => ({ default: m.Dividir })));
const Comprimir = lazy(() => carregar().then((m) => ({ default: m.Comprimir })));
const ConverterImagens = lazy(() => carregar().then((m) => ({ default: m.ConverterImagens })));
const RemoverSenha = lazy(() => carregar().then((m) => ({ default: m.RemoverSenha })));
const Proteger = lazy(() => carregar().then((m) => ({ default: m.Proteger })));
const GerarCapa = lazy(() => carregar().then((m) => ({ default: m.GerarCapa })));
const DividirPorTipo = lazy(() => carregar().then((m) => ({ default: m.DividirPorTipo })));

interface Ferramenta { id: SecaoDestino; nome: string; resumo: string; sub: string; icone: ComponentType<{ className?: string }>; ia?: boolean }
const FERRAMENTAS: Ferramenta[] = [
  { id: 'pdf-capa', nome: 'Gerar capa', icone: OjPdfCapa, resumo: 'Capa com os dados do caso e índice dos documentos, na frente do dossiê.', sub: 'Monte a capa do dossiê e, se quiser, já junte os documentos atrás dela, com índice e páginas numeradas.' },
  { id: 'pdf-comprimir', nome: 'Comprimir', icone: OjPdfComprimir, resumo: 'Reduz o tamanho para caber no limite do sistema do tribunal ou do e-mail.', sub: 'Reduza o tamanho do PDF. Dá para pedir um tamanho máximo e deixar a ferramenta apertar só o necessário.' },
  { id: 'pdf-dividir', nome: 'Dividir', icone: OjPdfDividir, resumo: 'Tira páginas, corta por intervalos ou em partes de até tantos MB.', sub: 'Escolha páginas, corte por intervalos, a cada N páginas ou em partes com tamanho máximo.' },
  { id: 'pdf-imagens', nome: 'Converter imagens', icone: OjPdfImagem, resumo: 'Fotos e prints viram PDF; páginas de PDF viram imagem.', sub: 'Transforme fotos e prints em PDF, ou as páginas de um PDF em imagens.' },
  { id: 'pdf-juntar', nome: 'Juntar', icone: OjPdfJuntar, resumo: 'Vários PDFs num só, na ordem que você arrastar.', sub: 'Una vários PDFs num arquivo só, na ordem da lista.' },
  { id: 'pdf-senha', nome: 'Remover senha', icone: OjPdfSenha, resumo: 'Tira a senha de abertura (você informa) e as travas de impressão e cópia.', sub: 'Tire a senha de um PDF que você tem o direito de abrir, e as restrições de imprimir e copiar.' },
  { id: 'pdf-proteger', nome: 'Proteger', icone: OjPdfProteger, resumo: 'Põe senha para abrir, com criptografia AES de 256 bits.', sub: 'Coloque senha de abertura no PDF antes de mandar por e-mail ou WhatsApp.' },
  { id: 'pdf-tipos', nome: 'Dividir por tipo', icone: OjPdfTipos, ia: true, resumo: 'Separa o PDF único do cliente em procuração, RG, comprovante, contrato, já com nome.', sub: 'O PDF único com tudo junto vira um arquivo por documento, com o tipo reconhecido e o nome pronto.' },
];
const ir = (id: SecaoDestino) => window.dispatchEvent(new CustomEvent('rito:ir', { detail: id }));

export function PaginaFerramentasPdf({ secao, sessao }: { secao: SecaoDestino; sessao: SessaoRito }) {
  const atual = FERRAMENTAS.find((f) => f.id === secao);
  if (!atual) {
    return (
      <Pagina>
        <Topo titulo="Ferramentas de PDF" sub="O que o escritório faz todo dia com PDF, sem precisar de site de fora." />
        <Privado>Os arquivos são abertos e transformados no seu navegador: não sobem para o servidor do OpenJus nem para site de terceiros. Serve para documento de cliente sob sigilo.</Privado>
        <div className="pf-grade" style={{ marginTop: 16 }}>
          {FERRAMENTAS.map((f) => (
            <button key={f.id} type="button" className="pf-cartao" onClick={() => ir(f.id)}>
              <span className="pf-icone"><f.icone className="w-5 h-5" /></span>
              <b>{f.nome}{f.ia && <Pilula tom="alerta" semPonto>IA</Pilula>}</b>
              <small>{f.resumo}</small>
            </button>
          ))}
        </div>
      </Pagina>
    );
  }
  return (
    <Pagina>
      <Topo linha={<Migalha para="pdf" rotulo="Ferramentas de PDF" />} titulo={atual.nome} lado={atual.ia ? <Pilula tom="alerta" semPonto>IA</Pilula> : undefined} sub={atual.sub} />
      <Suspense fallback={<div className="k-cartao pf-bloco"><span className="oj-ajuda" style={{ margin: 0 }}>Carregando a ferramenta…</span></div>}>
        {/* key: trocar de ferramenta começa do zero (nenhum arquivo passa de uma para a outra sem a pessoa escolher) */}
        <div key={secao} className="pf-pilha">
          {secao === 'pdf-juntar' && <Juntar />}
          {secao === 'pdf-dividir' && <Dividir />}
          {secao === 'pdf-comprimir' && <Comprimir />}
          {secao === 'pdf-imagens' && <ConverterImagens />}
          {secao === 'pdf-senha' && <RemoverSenha />}
          {secao === 'pdf-proteger' && <Proteger />}
          {secao === 'pdf-capa' && <GerarCapa sessao={sessao} />}
          {secao === 'pdf-tipos' && <DividirPorTipo />}
          {secao !== 'pdf-capa' && secao !== 'pdf-tipos' && <Privado />}
        </div>
      </Suspense>
    </Pagina>
  );
}
