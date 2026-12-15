// Ícones do OpenJus. Grade 24, traço 1.75, pontas redondas, e um único detalhe em âmbar por ícone.
// Os desenhos feitos com marca() são os 36 SVGs do Guia de marca 2.0 (seção 8), copiados traço a traço: a forma em
// currentColor e o detalhe em âmbar (--oj-icone-acento; defina como currentColor no pai para a versão de uma cor).
// Radar é círculo (a visão do dia) e Raio-X é moldura quadrada (a análise da carteira): não trocar as silhuetas.
// Os feitos com base() são anteriores ao guia e cobrem telas que ele não desenhou (Equipe, Cargos, Horas...).
// Mesma assinatura dos ícones do lucide, para trocar um pelo outro no menu. Por orientação da marca, nada de martelo nem balança.
import type { ReactNode, SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { strokeWidth?: number | string };
const A = 'var(--oj-icone-acento, #F5AD28)';

function base(nome: string, desenho: ReactNode) {
  const I = ({ strokeWidth = 1.75, className, ...r }: P) => (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
      className={`oj-icone ${className || ''}`} aria-hidden="true" {...r}>{desenho}</svg>
  );
  I.displayName = `Oj${nome}`;
  return I;
}
// ícone do guia: o traço principal e o detalhe âmbar (cheio = o detalhe é preenchido, como o sol e o caminho)
const marca = (nome: string, linhas: string, sinal: string, cheio = false) =>
  base(nome, <><path d={linhas} /><path d={sinal} stroke={A} fill={cheio ? A : undefined} /></>);
const no = (cx: number, cy: number, r = 2) => <circle cx={cx} cy={cy} r={r} fill={A} stroke="none" />;

export const OjInicio = base('Inicio', <><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" stroke={A} /></>);
export const OjWorkflow = base('Workflow', <><rect x="3.5" y="3.5" width="7" height="5" rx="1.5" /><rect x="13.5" y="9.5" width="7" height="5" rx="1.5" /><rect x="3.5" y="15.5" width="7" height="5" rx="1.5" stroke={A} /><path d="M10.5 6h3a3.5 3.5 0 0 1 3.5 3.5M17 14.5A3.5 3.5 0 0 1 13.5 18h-3" /></>);
export const OjIa = base('Ia', <><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H8l-4 2.5V11.5A7.5 7.5 0 0 1 11.5 4H12" /><path d="M17.5 2.5l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1 1-2.5z" stroke={A} /><path d="M8.5 11.5h5M8.5 14.5h3" /></>);
export const OjHabilidade = base('Habilidade', <><path d="M5 4.5h10a2 2 0 0 1 2 2V11" /><path d="M5 4.5v13a2 2 0 0 0 2 2h4" /><path d="M8.5 9h5M8.5 12.5h3" /><path d="M17.5 13.5l1 2.5 2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1 1-2.5z" stroke={A} /></>);
export const OjRadar = marca('Radar', 'M20.5 8a9.4 9.4 0 1 1-5-5M17.3 11a5.4 5.4 0 1 1-4.5-4.4', 'M12 12l8-8');
export const OjConversa = marca('Conversa', 'M21 11.5a9 9 0 0 1-13 8L3 21l1.5-5A9 9 0 1 1 21 11.5ZM8 10h8', 'M8 14h5');
export const OjAssistente = base('Assistente', <><rect x="4.5" y="8" width="15" height="11" rx="3.5" /><path d="M12 8V5.2" /><path d="M9.2 13.2v1.2M14.8 13.2v1.2" /><path d="M2.5 12.5v2.5M21.5 12.5v2.5" />{no(12, 3.8, 1.9)}</>);
export const OjAgenda = marca('Agenda', 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 10h18M8 3v4m8-4v4', 'M9 15l2 2 4-4');
export const OjQuadro = marca('Quadro', 'M3 4h18M5 8v12m14-12v7', 'M12 8v9');
export const OjFunil = marca('Funil', 'M3 4h18l-7 8v7l-4 2v-9Z', 'M9 8h6');
export const OjClientes = marca('Clientes', 'M2 20a7 6 0 0 1 14 0M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 5a3 3 0 0 1 0 6', 'M18 14q4 1 4 6');
export const OjContato = base('Contato', <><circle cx="10" cy="8.5" r="3.5" /><path d="M3.5 19.5c.5-3.4 3.1-5.5 6.5-5.5 1.3 0 2.5.3 3.5.9" /><path d="M18 14v6M15 17h6" stroke={A} /></>);
export const OjDocumento = marca('Documento', 'M5 2.5h9l5 5v14H5ZM13 3v6h6M9 13h6', 'M9 17h4');
export const OjCampanha = base('Campanha', <><path d="M4 10v4a1.5 1.5 0 0 0 1.5 1.5H8l7.5 4V4.5L8 8.5H5.5A1.5 1.5 0 0 0 4 10z" /><path d="M8 15.5l1.2 4.5" /><path d="M18.8 9.5a4 4 0 0 1 0 5" stroke={A} /></>);
export const OjAssinatura = marca('Assinatura', 'M3 17l1-4L15.5 1.5l4 4L8 17l-5 1ZM13 4l4 4', 'M3 21h8q3-6 4-3t6-1');
export const OjProcesso = marca('Processo', 'M4 5h5l3 3h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM2 11h20', 'M6 15h5');
export const OjPrazo = marca('Prazo', 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5', 'M12 12l4 2');
export const OjIntimacao = marca('Intimacao', 'M6 9a6 6 0 1 1 12 0v4l2.5 4H3.5L6 13ZM10 20a2.5 2.5 0 0 0 4 0', 'M12 7v3');
export const OjPeca = base('Peca', <><path d="M6.5 3.5h7.5l4.5 4.5V11" /><path d="M13.5 3.5V8.5h5" /><path d="M11 20.5h-4.5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2" /><path d="M19.2 13.3l1.5 1.5-5.5 5.5-2.2.7.7-2.2 5.5-5.5z" stroke={A} /></>);
export const OjPeticao = base('Peticao', <><path d="M20.5 3.5l-7 17-3.2-7.3L3 10l17.5-6.5z" /><path d="M10.3 13.2l4-4" stroke={A} /></>);
export const OjJurisprudencia = base('Jurisprudencia', <><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v14.5H6.5A1.5 1.5 0 0 0 5 19V4.5z" /><path d="M5 19a1.5 1.5 0 0 0 1.5 1.5H19" /><path d="M13.5 3v7l-2.2-1.7L9 10V3" stroke={A} /></>);
export const OjAutomacao = marca('Automacao', 'M8 6h6a4 4 0 0 1 4 4v4M6 9v5a4 4 0 0 0 4 4h5M3 3h6v6H3Z', 'M15 15h6v6h-6Z');
export const OjSelo = base('Selo', <><path d="M12 3l2.2 1.6 2.7-.1.8 2.6 2.2 1.6-.9 2.5.9 2.6-2.2 1.5-.8 2.6-2.7-.1L12 19l-2.2-1.6-2.7.1-.8-2.6-2.2-1.5.9-2.6-.9-2.5 2.2-1.6.8-2.6 2.7.1L12 3z" /><circle cx="12" cy="11" r="3" stroke={A} /><path d="M9 18.5V22l3-1.5 3 1.5v-3.5" /></>);
export const OjGrafico = marca('Grafico', 'M10 3a9 9 0 1 0 11 11H10Z', 'M14 2.5V10h7.5A9 9 0 0 0 14 2.5Z');
export const OjFinanceiro = marca('Financeiro', 'M20 7H5a2 2 0 0 1 0-4h12M3 5v13a2 2 0 0 0 2 2h15V7M21 11h-5a2.5 2.5 0 1 0 0 5h5Z', 'M16 13.5h.3');
export const OjCaixa = marca('Caixa', 'M3 3v18h18M7 17v-5m5 5V9m5 8v-4', 'M6 8l5-4 5 4 5-5');
export const OjContrato = base('Contrato', <><path d="M6 3.5h12v17l-2.5-1.5L13 20.5 10.5 19 8 20.5 6 19.5v-16z" /><path d="M9 8h6M9 11.5h6" /><path d="M9 15h3" stroke={A} /></>);
export const OjHoras = base('Horas', <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12" /><path d="M12 12l3.2 1.8" stroke={A} /></>);
export const OjDespesa = base('Despesa', <><rect x="5" y="3.5" width="14" height="17" rx="2.5" /><rect x="8" y="6.5" width="8" height="3.5" rx="1" stroke={A} /><path d="M8.5 13.5h.01M12 13.5h.01M15.5 13.5h.01M8.5 17h.01M12 17h.01M15.5 17h.01" /></>);
export const OjRelatorio = marca('Relatorio', 'M5 3h14v18H5ZM9 8h6m-6 9v-3m3 3v-6', 'M15 17v-4');
export const OjEquipe = base('Equipe', <><circle cx="5.5" cy="16.5" r="2.5" /><circle cx="18.5" cy="16.5" r="2.5" /><path d="M7.2 14.6l3.2-5M16.8 14.6l-3.2-5M8 16.5h8" />{no(12, 7, 2.8)}</>);
export const OjPessoas = base('Pessoas', <><circle cx="10" cy="8" r="3.5" /><path d="M3.5 19.5c.5-3.5 3.2-5.5 6.5-5.5 1 0 2 .2 2.8.5" /><circle cx="17.5" cy="17" r="2.3" stroke={A} /><path d="M17.5 13.2v1.5M17.5 19.3v1.5M13.9 17h1.4M19.7 17h1.4" stroke={A} /></>);
export const OjCargo = base('Cargo', <><path d="M12 3l7 3v5.5c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6l7-3z" /><path d="M9 12l2.2 2.2L15.2 10" stroke={A} /></>);
export const OjAuditoria = base('Auditoria', <><path d="M5 5.5h14M5 10.5h7M5 15.5h5" /><circle cx="16" cy="15" r="3.5" stroke={A} /><path d="M18.6 17.6L21 20" stroke={A} /></>);
export const OjBomDia = base('BomDia', <><path d="M3 17.5h18M6.5 21h11" /><path d="M12 4v2.5M4.8 9.3l1.8 1.5M19.2 9.3l-1.8 1.5" /><path d="M7.5 17.5a4.5 4.5 0 0 1 9 0z" fill={A} stroke={A} /></>);
export const OjCofre = marca('Cofre', 'M3 4h18v16H3ZM6 20v2m12-2v2M6 8v2m0 4v2M17 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0', 'M13 12l2-2');
export const OjChat = base('Chat', <><path d="M4 6.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2V12a2 2 0 0 1-2 2H9l-3.5 3v-3A2 2 0 0 1 4 12V6.5z" /><path d="M19 9.5a2 2 0 0 1 1 1.7V16a2 2 0 0 1-1.5 1.9V20.5L16 18h-4" stroke={A} /></>);
export const OjApoio = base('Apoio', <><path d="M12 20s-7.5-4.3-7.5-10A4.3 4.3 0 0 1 12 7.2 4.3 4.3 0 0 1 19.5 10c0 5.7-7.5 10-7.5 10z" />{no(12, 11.5, 1.8)}</>);
export const OjAjustes = base('Ajustes', <><path d="M4 7h9M17.5 7H20M4 17h2.5M11 17h9" /><circle cx="15.2" cy="7" r="2.3" /><circle cx="8.7" cy="17" r="2.3" stroke={A} /></>);
export const OjImportar = base('Importar', <><rect x="4" y="4" width="16" height="16" rx="2.5" /><path d="M4 9.5h16M9.5 9.5V20" /><path d="M15 12.5v4.5M12.8 15l2.2 2.2 2.2-2.2" stroke={A} /></>);
export const OjRaioX = marca('RaioX', 'M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M8 7v2m4-3v3m4-2v2M8 15v2m4-2v3m4-3v2', 'M2 12h20');
export const OjPrevidenciario = marca('Previdenciario', 'M4 20h16M6 20V10m4 10V10m4 10V10m4 10V10M3.5 10h17L12 4Z', 'M9.5 15.5h5');
export const OjCalculo = marca('Calculo', 'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2ZM8 6h8M8 11h.2m3.8 0h.2m3.8 0h.2M8 15h.2m3.8 0h.2M8 18h.2m3.8 0h.2', 'M16 15v3');

// ---------- Ferramentas de PDF (desenhados no mesmo traço do guia) ----------
export const OjPdf = marca('Pdf', 'M6.5 2.5H14l5 5V20a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V4a1.5 1.5 0 0 1 1.5-1.5ZM14 2.5V8h5', 'M8.5 13h7M8.5 16.5h4');
export const OjPdfCapa = marca('PdfCapa', 'M6 3h12a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 18 21H6a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 6 3ZM8.5 17h7M8.5 13.5h4', 'M8.5 6.5h4v3.5h-4Z');
export const OjPdfComprimir = marca('PdfComprimir', 'M4 4l5.5 5.5M9.5 5v4.5H5M20 20l-5.5-5.5M14.5 19v-4.5H19', 'M4 20l5-5M20 4l-5 5');
export const OjPdfDividir = marca('PdfDividir', 'M5 9V4.5A1.5 1.5 0 0 1 6.5 3H14l5 5v1M14 3v5h5M19 16v3.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5V16', 'M2.5 12.5h3M8 12.5h3M13.5 12.5h3M19 12.5h2.5');
export const OjPdfImagem = marca('PdfImagem', 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3.5 17l4.5-4.5 4 4 3-3 5.5 5.5', 'M10 8.75a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0');
export const OjPdfJuntar = marca('PdfJuntar', 'M12 3l9 4.5-9 4.5-9-4.5ZM3 12l9 4.5 9-4.5', 'M3 16.5 12 21l9-4.5');
export const OjPdfSenha = marca('PdfSenha', 'M7 10V7a5 5 0 0 1 9.6-2M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z', 'M12 14v3');
export const OjPdfProteger = marca('PdfProteger', 'M7 10V7a5 5 0 1 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z', 'M9 15.5l2 2 4-4');
export const OjPdfTipos = marca('PdfTipos', 'M5 12V4.5A1.5 1.5 0 0 1 6.5 3H14l5 5v3M14 3v5h5M5 16v3.5A1.5 1.5 0 0 0 6.5 21H11', 'M17.5 13q0 4-4 4 4 0 4 4 0-4 4-4-4 0-4-4Z', true);

// ---------- do guia, sem tela própria no menu (usados dentro das telas) ----------
export const OjPortal = marca('Portal', 'M4 20V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v15M9 16V9l6-2v9', 'M3 21l12-5-6 5H3Z', true);
export const OjInfinito = marca('Infinito', 'M12 12C9.5 8.5 8.4 7 6 7a5 5 0 1 0 0 10c4.6 0 7.4-10 12-10a5 5 0 1 1 0 10c-2.4 0-3.5-1.5-6-5', 'M10.4 14.1l3.2-4.2');
export const OjRecife = marca('Recife', 'M2 13h20M3 18a4.5 4.5 0 0 1 9 0 4.5 4.5 0 0 1 9 0M3 21h5m3 0h10', 'M7 9a5 5 0 0 1 10 0Z', true);
export const OjConta = marca('Conta', 'M4 21v-1a8 6 0 0 1 16 0v1M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0', 'M9.7 14.5 12 17l2.3-2.5');
export const OjCadeado = marca('Cadeado', 'M7 10V7a5 5 0 1 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z', 'M12 14v3');
export const OjAjuda = marca('Ajuda', 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M9 9a3 3 0 1 1 4.5 2.6q-1.5.8-1.5 2.1', 'M12 17v.2');
export const OjLink = marca('Link', 'M10 7l2-2a5 5 0 1 1 7 7l-2 2M7 10l-2 2a5 5 0 1 0 7 7l2-2', 'M9 15l6-6');
export const OjHistorico = marca('Historico', 'M5 3v4m0 5v3m0 5v1M4 7h2v4H4ZM4 15h2v4H4ZM10 9h10m-10 8h7', 'M10 5h6');
export const OjAudio = marca('Audio', 'M3 10v4M7.5 6v12m9-11v10M21 10v4', 'M12 3v18');
export const OjTranscricao = marca('Transcricao', 'M3 5v4m4-6v8m4-6v4m4-2h6M3 16h18M3 20h12', 'M15 11h6');
export const OjResposta = marca('Resposta', 'M12 4H6a3 3 0 0 0-3 3v13l5-4h10a3 3 0 0 0 3-3v-1M7 9h5m-5 3h3', 'M18 2q0 4-4 4 4 0 4 4 0-4 4-4-4 0-4-4Z', true);
export const OjLimite = marca('Limite', 'M7 10V7a5 5 0 0 1 9-3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z', 'M9 16h6');
export const OjAtualizacao = marca('Atualizacao', 'M3 10a9 9 0 0 1 16-4l2 3M21 4v5h-5M21 14a9 9 0 0 1-16 4l-2-3m0 5v-5h5', 'M10 9h4m-4 6h4M12 9v6');
export const OjAposentadoria = marca('Aposentadoria', 'M4 4h16v7H4ZM4 11v9h7M8 2v4m8-4v4M21.5 17a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0', 'M17 15v2l1.5 1');
export const OjRescisao = marca('Rescisao', 'M3 7h18v13H3ZM8 7V4h8v3M3 12h18', 'M10 15h4');
export const OjPensao = marca('Pensao', 'M6 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M2 15v-2a2 2 0 0 1 4 0v5M22 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M22 15v-2a2 2 0 0 0-4 0v5M9 20h6', 'M12 15l-3-3a2 2 0 0 1 3-3 2 2 0 0 1 3 3Z');
export const OjRevisional = marca('Revisional', 'M2 8 12 2l10 6H2ZM5 11v6m5-6v6M3 20h9M20 15a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0', 'M19 18l3 3');
