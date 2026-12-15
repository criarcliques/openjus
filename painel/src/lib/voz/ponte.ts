// Leva uma pergunta falada até o OpenJus IA: guarda o texto, abre a tela e avisa. A tela consome ao montar (ou na
// hora, se já estiver aberta). Fica só na memória da aba.
let pendente: string | null = null;
export const EVENTO_PERGUNTA = 'openjus:ia-perguntar';

export function pedirAoOpenJusIA(texto: string) {
  pendente = texto;
  window.dispatchEvent(new CustomEvent('rito:ir', { detail: 'ia' }));
  window.dispatchEvent(new CustomEvent(EVENTO_PERGUNTA));
}
/** Pega a pergunta que está esperando (uma vez só). */
export function consumirPergunta(): string | null { const t = pendente; pendente = null; return t; }
