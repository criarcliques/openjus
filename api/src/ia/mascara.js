// Privacidade do chat: o que vai para um provedor de IA NA NUVEM sai com os dados pessoais trocados por marcadores
// ([CPF_1], [NOME_2]...), e a resposta volta com os dados no lugar. Em cima de src/sigilo.js. Com IA local (Ollama)
// nada sai do servidor e a máscara fica desligada.
import { ocultar, revelar, novoMapa } from '../sigilo.js';

// Fim de pedaço que pode ser o começo de um marcador fica retido até o próximo pedaço chegar: "[CP" + "F_1]" e, como o
// revelar() também aceita o marcador sem colchetes, "NOME" + "_1".
const TIPOS = 'EMAIL|PIX|CARTAO|CNPJ|CPF|OAB|RG|CONTA|CEP|TELEFONE|NOME';
const COMECO_DE_MARCADOR = new RegExp(`(?:\\[[A-Z_]{0,12}\\d{0,4}|(?<![\\p{L}\\d_])(?:${TIPOS})(?:_\\d{0,4})?)$`, 'u');
const MAX_NOMES = 300;

export function criarMascara(ligada) {
  const mapa = novoMapa();
  const nomes = new Map(); // minúsculas → como foi escrito
  /** Só os nomes que aparecem no texto: o sigilo.js monta uma expressão por nome, e a lista chega a centenas. */
  const nomesEm = (texto) => { const baixo = texto.toLowerCase(); const achados = []; for (const [chave, nome] of nomes) if (baixo.includes(chave)) achados.push(nome); return achados; };
  const esconder = (valor) => { const t = String(valor ?? ''); return ligada && t ? ocultar(t, mapa, { nomes: nomesEm(t) }) : t; };
  const mostrar = (valor) => { const t = String(valor ?? ''); return ligada ? revelar(t, mapa) : t; };
  const esconderValor = (v) => {
    if (typeof v === 'string') return esconder(v);
    if (Array.isArray(v)) return v.map(esconderValor);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, esconderValor(x)]));
    return v;
  };
  return {
    ligada,
    /** Nomes de clientes e partes que as consultas devolveram: o sigilo.js não reconhece nome sozinho. */
    conhecer(lista) {
      for (const n of lista || []) {
        const nome = typeof n === 'string' ? n.trim() : '';
        if (nome.length >= 3 && nomes.size < MAX_NOMES) nomes.set(nome.toLowerCase(), nome);
      }
    },
    nomes: () => [...nomes.values()],
    ocultar: esconder,
    revelar: mostrar,
    /** Oculta os textos de um valor qualquer (resultado de consulta), mantendo a forma. */
    ocultarValor: (v) => (ligada ? esconderValor(v) : v),
    /** Revela um texto que chega aos pedaços, sem deixar marcador partido escapar. */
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
