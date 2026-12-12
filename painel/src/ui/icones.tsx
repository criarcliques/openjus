// Ícones do OpenJus. Grade 24, traço 1.75, pontas redondas, e um único detalhe em âmbar por ícone: o "nó" da marca
// (o caminho com pontos). Mesma assinatura dos ícones do lucide, para trocar um pelo outro no menu.
// Por orientação da marca, nada de martelo nem balança.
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
const no = (cx: number, cy: number, r = 2) => <circle cx={cx} cy={cy} r={r} fill={A} stroke="none" />;

export const OjRadar = base('Radar', <><path d="M20.5 12a8.5 8.5 0 1 1-4.2-7.3" /><path d="M16 12a4 4 0 1 1-2-3.5" /><path d="M12 12l5-5" />{no(18.2, 5.8, 2.1)}</>);
export const OjConversa = base('Conversa', <><path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20 11.5z" /><path d="M9 11.5h.01M15.5 11.5h.01" />{no(12.2, 11.5, 1.5)}</>);
export const OjAssistente = base('Assistente', <><rect x="4.5" y="8" width="15" height="11" rx="3.5" /><path d="M12 8V5.2" /><path d="M9.2 13.2v1.2M14.8 13.2v1.2" /><path d="M2.5 12.5v2.5M21.5 12.5v2.5" />{no(12, 3.8, 1.9)}</>);
export const OjAgenda = base('Agenda', <><rect x="3.5" y="5" width="17" height="15" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /><rect x="13.2" y="12.8" width="4" height="4" rx="1.1" fill={A} stroke="none" /></>);
export const OjQuadro = base('Quadro', <><rect x="3.5" y="4" width="4.6" height="16" rx="1.6" /><rect x="15.9" y="4" width="4.6" height="9" rx="1.6" /><rect x="9.7" y="4" width="4.6" height="12" rx="1.6" stroke={A} /></>);
export const OjFunil = base('Funil', <><path d="M3.5 5h17l-6.5 7.6V17l-4 2.2v-6.6L3.5 5z" />{no(12, 21.2, 1.5)}</>);
export const OjClientes = base('Clientes', <><circle cx="9" cy="8.5" r="3.5" /><path d="M2.8 19.5c.4-3.4 3-5.5 6.2-5.5s5.8 2.1 6.2 5.5" /><path d="M17.2 13.6c2.2.4 3.7 2.3 4 5.4" />{no(16.8, 7.2, 2.2)}</>);
export const OjContato = base('Contato', <><circle cx="10" cy="8.5" r="3.5" /><path d="M3.5 19.5c.5-3.4 3.1-5.5 6.5-5.5 1.3 0 2.5.3 3.5.9" /><path d="M18 14v6M15 17h6" stroke={A} /></>);
export const OjDocumento = base('Documento', <><path d="M6.5 3.5h7.5l4.5 4.5v10.5a2 2 0 0 1-2 2h-10a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z" /><path d="M13.5 3.5V8.5h5" /><path d="M8.5 12.5h7" /><path d="M8.5 16h4.5" stroke={A} /></>);
export const OjCampanha = base('Campanha', <><path d="M4 10v4a1.5 1.5 0 0 0 1.5 1.5H8l7.5 4V4.5L8 8.5H5.5A1.5 1.5 0 0 0 4 10z" /><path d="M8 15.5l1.2 4.5" /><path d="M18.8 9.5a4 4 0 0 1 0 5" stroke={A} /></>);
export const OjAssinatura = base('Assinatura', <><path d="M15.5 4.2l4.3 4.3L9.5 18.8l-5 .8.8-5L15.5 4.2z" /><path d="M13.2 6.5l4.3 4.3" /><path d="M13 20.5c1.5-1.4 2.5-1.4 3.5 0s2.2 1.3 4-.2" stroke={A} /></>);
export const OjProcesso = base('Processo', <><path d="M3.5 8a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2V17.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V8z" /><path d="M7.5 15.5h5" stroke={A} />{no(16, 15.5, 1.5)}</>);
export const OjPrazo = base('Prazo', <><circle cx="12" cy="13" r="7.5" /><path d="M12 13V9" /><path d="M12 13l3 2" stroke={A} /><path d="M9.5 3h5" /></>);
export const OjIntimacao = base('Intimacao', <><path d="M4 13.5l2.2-7.2A2 2 0 0 1 8.1 5h7.8a2 2 0 0 1 1.9 1.3L20 13.5" /><path d="M4 13.5v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4h-4.5l-1.2 2.2h-4.6L8.5 13.5H4z" />{no(12, 9.3, 1.8)}</>);
export const OjPeca = base('Peca', <><path d="M6.5 3.5h7.5l4.5 4.5V11" /><path d="M13.5 3.5V8.5h5" /><path d="M11 20.5h-4.5a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2" /><path d="M19.2 13.3l1.5 1.5-5.5 5.5-2.2.7.7-2.2 5.5-5.5z" stroke={A} /></>);
export const OjPeticao = base('Peticao', <><path d="M20.5 3.5l-7 17-3.2-7.3L3 10l17.5-6.5z" /><path d="M10.3 13.2l4-4" stroke={A} /></>);
export const OjJurisprudencia = base('Jurisprudencia', <><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v14.5H6.5A1.5 1.5 0 0 0 5 19V4.5z" /><path d="M5 19a1.5 1.5 0 0 0 1.5 1.5H19" /><path d="M13.5 3v7l-2.2-1.7L9 10V3" stroke={A} /></>);
export const OjAutomacao = base('Automacao', <><path d="M13 3L5 13.5h6l-1 7.5 8-10.5h-6l1-7.5z" />{no(19.5, 5, 1.7)}</>);
export const OjSelo = base('Selo', <><path d="M12 3l2.2 1.6 2.7-.1.8 2.6 2.2 1.6-.9 2.5.9 2.6-2.2 1.5-.8 2.6-2.7-.1L12 19l-2.2-1.6-2.7.1-.8-2.6-2.2-1.5.9-2.6-.9-2.5 2.2-1.6.8-2.6 2.7.1L12 3z" /><circle cx="12" cy="11" r="3" stroke={A} /><path d="M9 18.5V22l3-1.5 3 1.5v-3.5" /></>);
export const OjGrafico = base('Grafico', <><path d="M4 4v14.5a1.5 1.5 0 0 0 1.5 1.5H20" /><circle cx="9" cy="13" r="1.3" /><circle cx="13" cy="9.5" r="1.3" /><circle cx="16.5" cy="14" r="1.3" />{no(19, 6.5, 1.9)}</>);
export const OjFinanceiro = base('Financeiro', <><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17a1.5 1.5 0 0 1 1.5 1.5V8" /><path d="M4 7.5V17a2.5 2.5 0 0 0 2.5 2.5h11.5a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2H6.5A2.5 2.5 0 0 1 4 7.5z" />{no(16, 13.8, 1.8)}</>);
export const OjCaixa = base('Caixa', <><path d="M4 4v14.5a1.5 1.5 0 0 0 1.5 1.5H20" /><path d="M7.5 15.5l3.5-4 3 2.5 4.5-6" stroke={A} />{no(18.8, 7.5, 1.9)}</>);
export const OjContrato = base('Contrato', <><path d="M6 3.5h12v17l-2.5-1.5L13 20.5 10.5 19 8 20.5 6 19.5v-16z" /><path d="M9 8h6M9 11.5h6" /><path d="M9 15h3" stroke={A} /></>);
export const OjHoras = base('Horas', <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12" /><path d="M12 12l3.2 1.8" stroke={A} /></>);
export const OjDespesa = base('Despesa', <><rect x="5" y="3.5" width="14" height="17" rx="2.5" /><rect x="8" y="6.5" width="8" height="3.5" rx="1" stroke={A} /><path d="M8.5 13.5h.01M12 13.5h.01M15.5 13.5h.01M8.5 17h.01M12 17h.01M15.5 17h.01" /></>);
export const OjRelatorio = base('Relatorio', <><path d="M4 20h16" /><rect x="5.5" y="11" width="3.2" height="6.5" rx="1" /><rect x="15.3" y="8" width="3.2" height="9.5" rx="1" /><rect x="10.4" y="4.5" width="3.2" height="13" rx="1" stroke={A} /></>);
export const OjEquipe = base('Equipe', <><circle cx="5.5" cy="16.5" r="2.5" /><circle cx="18.5" cy="16.5" r="2.5" /><path d="M7.2 14.6l3.2-5M16.8 14.6l-3.2-5M8 16.5h8" />{no(12, 7, 2.8)}</>);
export const OjPessoas = base('Pessoas', <><circle cx="10" cy="8" r="3.5" /><path d="M3.5 19.5c.5-3.5 3.2-5.5 6.5-5.5 1 0 2 .2 2.8.5" /><circle cx="17.5" cy="17" r="2.3" stroke={A} /><path d="M17.5 13.2v1.5M17.5 19.3v1.5M13.9 17h1.4M19.7 17h1.4" stroke={A} /></>);
export const OjCargo = base('Cargo', <><path d="M12 3l7 3v5.5c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6l7-3z" /><path d="M9 12l2.2 2.2L15.2 10" stroke={A} /></>);
export const OjAuditoria = base('Auditoria', <><path d="M5 5.5h14M5 10.5h7M5 15.5h5" /><circle cx="16" cy="15" r="3.5" stroke={A} /><path d="M18.6 17.6L21 20" stroke={A} /></>);
export const OjBomDia = base('BomDia', <><path d="M3 17.5h18M6.5 21h11" /><path d="M12 4v2.5M4.8 9.3l1.8 1.5M19.2 9.3l-1.8 1.5" /><path d="M7.5 17.5a4.5 4.5 0 0 1 9 0z" fill={A} stroke={A} /></>);
export const OjCofre = base('Cofre', <><rect x="3.5" y="4.5" width="17" height="14" rx="3" /><path d="M7 18.5V21M17 18.5V21" /><circle cx="12" cy="11.5" r="3" stroke={A} /><path d="M12 8.5V7M12 16v-1.5M15 11.5h1.5M7.5 11.5H9" /></>);
export const OjChat = base('Chat', <><path d="M4 6.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2V12a2 2 0 0 1-2 2H9l-3.5 3v-3A2 2 0 0 1 4 12V6.5z" /><path d="M19 9.5a2 2 0 0 1 1 1.7V16a2 2 0 0 1-1.5 1.9V20.5L16 18h-4" stroke={A} /></>);
export const OjApoio = base('Apoio', <><path d="M12 20s-7.5-4.3-7.5-10A4.3 4.3 0 0 1 12 7.2 4.3 4.3 0 0 1 19.5 10c0 5.7-7.5 10-7.5 10z" />{no(12, 11.5, 1.8)}</>);
export const OjAjustes = base('Ajustes', <><path d="M4 7h9M17.5 7H20M4 17h2.5M11 17h9" /><circle cx="15.2" cy="7" r="2.3" /><circle cx="8.7" cy="17" r="2.3" stroke={A} /></>);
export const OjImportar = base('Importar', <><rect x="4" y="4" width="16" height="16" rx="2.5" /><path d="M4 9.5h16M9.5 9.5V20" /><path d="M15 12.5v4.5M12.8 15l2.2 2.2 2.2-2.2" stroke={A} /></>);
export const OjRaioX = base('RaioX', <><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2" /><path d="M8.5 15.5a5 5 0 0 1 7 0" /><path d="M3.5 12h17" stroke={A} />{no(12, 12, 1.9)}</>);
export const OjCalculo = base('Calculo', <><rect x="5" y="3.5" width="14" height="17" rx="2.5" /><path d="M8.5 7.5h7" /><path d="M8.5 12h.01M12 12h.01M8.5 16h.01M12 16h.01" /><path d="M15.5 12v4" stroke={A} />{no(15.5, 16.4, 1.6)}</>);
