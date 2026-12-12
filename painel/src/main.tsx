import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';
import './ui/openjus.css';
import './ui/openjus-redesign.css';
import { PaginaAcompanhar, PaginaAssinar } from './publico/Publico';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {(() => {
      // páginas públicas do OpenJus (sem login): /assinar/<token> e /acompanhar/<token>
      const m = /^\/(assinar|acompanhar)\/([^/]+)\/?$/.exec(window.location.pathname);
      if (m?.[1] === 'assinar') return <PaginaAssinar token={decodeURIComponent(m[2])} />;
      if (m?.[1] === 'acompanhar') return <PaginaAcompanhar token={decodeURIComponent(m[2])} />;
      return <App />;
    })()}
  </StrictMode>,
);
