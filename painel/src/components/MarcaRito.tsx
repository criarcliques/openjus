// Símbolo do OpenJus (arte aprovada, raster; a matriz vetorial final vem do designer: marca/openjus/LEIA-ME.md).
// Mantém o nome e a interface do componente original do Rito para não mexer em quem usa.
export function MarcaRito({ className }: { bater?: unknown; className?: string }) {
  return (
    <span className={`oj-simbolo ${className || ''}`} role="img" aria-label="OpenJus">
      <img src="/marca/openjus-simbolo.png" alt="" className="oj-simbolo-claro" />
      <img src="/marca/openjus-simbolo-negativo.png" alt="" className="oj-simbolo-escuro" />
    </span>
  );
}
