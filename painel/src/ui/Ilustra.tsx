// Ilustrações da marca (estados vazios, entrada). Geradas no Higgsfield a partir do guia de marca: traço grafite,
// um caminho âmbar, porta, círculos abertos e linha com nós. Ficam em public/ilustra, com versão para o tema escuro.
export type NomeIlustra = 'funil' | 'importar' | 'creditos' | 'caixa' | 'bomdia' | 'entrada' | 'vazio';
const SO_UMA: NomeIlustra[] = ['bomdia', 'entrada']; // já nascem sobre carvão

export function Ilustra({ nome, className = '' }: { nome: NomeIlustra; className?: string }) {
  if (SO_UMA.includes(nome)) return <img className={`oj-ilustra ${className}`} src={`/ilustra/${nome}.webp`} alt="" aria-hidden="true" decoding="async" />;
  return (
    <>
      <img className={`oj-ilustra oj-so-claro ${className}`} src={`/ilustra/${nome}.webp`} alt="" aria-hidden="true" loading="lazy" decoding="async" />
      <img className={`oj-ilustra oj-so-escuro ${className}`} src={`/ilustra/${nome}-escuro.webp`} alt="" aria-hidden="true" loading="lazy" decoding="async" />
    </>
  );
}
