// Mostra o PDF página a página em <canvas> (pdf.js). Funciona no celular, onde o navegador não exibe PDF embutido.
import { useEffect, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const MAX_PAGINAS = 60;

export default function VerPdf({ bytes }: { bytes: Uint8Array }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [estado, setEstado] = useState<{ paginas: number; erro: boolean }>({ paginas: 0, erro: false });
  useEffect(() => {
    let vivo = true;
    const el = caixa.current!;
    el.replaceChildren();
    (async () => {
      try {
        // cópia: o pdf.js transfere o buffer para o worker
        const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
        if (!vivo) return;
        setEstado({ paginas: doc.numPages, erro: false });
        const largura = el.clientWidth || 600;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGINAS); n += 1) {
          const pg = await doc.getPage(n);
          if (!vivo) return;
          const base = pg.getViewport({ scale: 1 });
          const vp = pg.getViewport({ scale: (largura / base.width) * dpr });
          const c = document.createElement('canvas');
          c.width = vp.width; c.height = vp.height;
          c.style.width = '100%'; c.style.height = 'auto';
          c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Página ${n} de ${doc.numPages}`);
          el.appendChild(c);
          await pg.render({ canvas: c, canvasContext: c.getContext('2d')!, viewport: vp }).promise;
        }
      } catch { if (vivo) setEstado({ paginas: 0, erro: true }); }
    })();
    return () => { vivo = false; };
  }, [bytes]);
  return (
    <>
      <div ref={caixa} className="oj-pub-pdf" tabIndex={0} aria-label="Documento" />
      {estado.erro && <p className="oj-pub-meta">Não foi possível mostrar o documento aqui. Use o botão abaixo para abrir.</p>}
      {estado.paginas > 0 && <p className="oj-pub-meta">{estado.paginas === 1 ? '1 página' : `${estado.paginas} páginas`}. Role para ler até o fim.</p>}
    </>
  );
}
