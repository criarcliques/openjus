// Privacidade do chat: o que vai para um provedor de IA NA NUVEM sai com os dados pessoais trocados por marcadores
// ([CPF_1], [NOME_2]...), e a resposta volta com os dados no lugar. Em cima de src/sigilo.js. Com IA local (Ollama)
// nada sai do servidor e a máscara fica desligada.
import { ocultar, revelar, novoMapa } from '../sigilo.js';

// fim de pedaço que pode ser o começo de um marcador ("[CP" + "F_1]"): fica retido até o próximo pedaço
const COMECO_DE_MARCADOR = /\[[A-Z_]{0,12}\d{0,4}$/;

export function criarMascara(ligada) {
  const mapa = novoMapa();
  const nomes = new Set();
  const esconder = (texto) => (ligada ? ocultar(String(texto ?? ''), mapa, { nomes: [...nomes] }) : String(texto ?? ''));
  const mostrar = (texto) => (ligada ? revelar(String(texto ?? ''), mapa) : String(texto ?? ''));
  return {
    ligada,
    /** nomes de clientes e partes que as ferramentas devolveram: o sigilo.js não reconhece nome sozinho */
    conhecer(lista) { for (const n of lista || []) if (typeof n === 'string' && n.trim().length >= 3) nomes.add(n.trim()); },
    nomes: () => [...nomes],
    ocultar: esconder,
    revelar: mostrar,
    /** oculta os textos de um valor qualquer (resultado de ferramenta), mantendo a forma */
    ocultarValor(v) {
      if (!ligada) return v;
      if (typeof v === 'string') return esconder(v);
      if (Array.isArray(v)) return v.map((x) => this.ocultarValor(x));
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, this.ocultarValor(x)]));
      return v;
    },
    /** revela um texto que chega aos pedaços, sem deixar marcador partido escapar */
    fluxo() {
      let retido = '';
      return {
        empurrar(delta) {
          if (!ligada) return delta;
          const tudo = retido + delta;
          const m = COMECO_DE_MARCADOR.exec(tudo);
          retido = m ? tudo.slice(m.index) : '';
          return mostrar(m ? tudo.slice(0, m.index) : tudo);
        },
        fim() { const r = mostrar(retido); retido = ''; return r; },
      };
    },
  };
}
