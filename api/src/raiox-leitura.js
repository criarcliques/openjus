// OpenJus: leitura de texto para o Raio-X (funções puras). Duas coisas:
//   1. o resultado de uma sentença publicada no DJEN (para medir a taxa de êxito do escritório);
//   2. os valores de um documento enviado pelo advogado (valor da causa, condenação ou execução, sucumbência).
// É leitura por regra, sem IA: o que sai daqui é sempre mostrado com o trecho de origem, e o advogado confirma.

const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Resultado de uma comunicação do DJEN, ou null se ela não é uma sentença com dispositivo reconhecível.
 *  Só sentença de 1º grau: em acórdão, "nego provimento" depende de quem recorreu, e isso o DJEN não diz. */
export function resultadoDe(com) {
  const tipo = semAcento(com.tipo_documento);
  const t = semAcento(String(com.texto || '')).replace(/\s+/g, ' ');
  if (!/sentenca/.test(tipo) && !/\bjulgo\b|homologo/.test(t)) return null;
  if (/acordao|ementa/.test(tipo)) return null;
  // o dispositivo costuma estar no fim: o último "julgo ..." manda
  const achados = [...t.matchAll(/julgo\s+(?:\w+\s+){0,3}?(parcialmente procedente|procedente em parte|improcedente|procedente)|(homologo)[^.]{0,60}(acordo|transacao|conciliacao)|(extingo|julgo extint|declaro extint)[^.]{0,120}(sem resolucao|sem julgamento)|(homologo)[^.]{0,60}(desistencia)/g)];
  if (!achados.length) return null;
  const m = achados[achados.length - 1];
  if (m[1]) return /parcial|em parte/.test(m[1]) ? 'parcial' : m[1] === 'improcedente' ? 'improcedente' : 'procedente';
  if (m[2]) return 'acordo';
  return 'extinto';
}

/** Taxa de êxito a partir dos resultados. itens: [{ resultado, polo }]. Acordo e procedência parcial contam como
 *  êxito (geram honorário); extinção sem mérito fica de fora da conta. Com poucas sentenças, a taxa é puxada para a
 *  premissa neutra (60%): 10 sentenças "de crédito" antes de a medida valer por inteiro. */
export function medirExito(itens, { neutro = 0.6, peso = 10 } = {}) {
  let decididas = 0, favoraveis = 0;
  const conta = { procedente: 0, parcial: 0, improcedente: 0, acordo: 0, extinto: 0 };
  for (const i of itens) {
    if (!i.resultado || conta[i.resultado] === undefined) continue;
    conta[i.resultado] += 1;
    if (i.resultado === 'extinto') continue;
    decididas += 1;
    const ganhouAutor = i.resultado !== 'improcedente';
    if (i.polo === 'passivo' ? i.resultado === 'improcedente' || i.resultado === 'acordo' : ganhouAutor) favoraveis += 1;
  }
  const bruta = decididas ? favoraveis / decididas : null;
  const usada = (favoraveis + neutro * peso) / (decididas + peso);
  return { decididas, favoraveis, taxa_medida: bruta, taxa_usada: Math.round(usada * 1000) / 1000, por_resultado: conta, confianca: Math.min(1, decididas / (decididas + peso)) };
}

// ---------- valores de um documento ----------
const centavos = (s) => { const n = Number(String(s).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * 100) : null; };
const VALOR = 'R\\$\\s*([0-9]{1,3}(?:\\.[0-9]{3})*,[0-9]{2}|[0-9]+,[0-9]{2})';
const trechoDe = (texto, i, tam) => texto.slice(Math.max(0, i - 90), Math.min(texto.length, i + tam + 60)).replace(/\s+/g, ' ').trim();

/** Lê os valores de um texto (sentença, cumprimento, inicial). Devolve candidatos com o trecho de onde saíram. */
export function lerValoresDoTexto(textoBruto) {
  const texto = String(textoBruto || '').replace(/[ \t]+/g, ' ');
  const candidatos = [];
  const colher = (tipo, re, rotulo) => {
    for (const m of texto.matchAll(re)) {
      const v = centavos(m[m.length - 1]);
      if (v && v >= 10000 && !candidatos.some((c) => c.tipo === tipo && c.centavos === v)) candidatos.push({ tipo, rotulo, centavos: v, trecho: trechoDe(texto, m.index, m[0].length) });
    }
  };
  // [^$.] entre o rótulo e o valor: não atravessa o fim da frase nem outro valor
  colher('causa', new RegExp(`(?:valor\\s+d[ae]\\s+causa|causa\\s+o\\s+valor\\s+de)[^$.]{0,60}?${VALOR}`, 'gi'), 'Valor da causa');
  colher('execucao', new RegExp(`(?:valor|montante|import[eâ]ncia|total)\\s+(?:total\\s+)?(?:d[oae]\\s+)?(?:d[ée]bito|execu[çc][ãa]o|exequendo|cr[ée]dito|devido|atualizado|geral)[^$.]{0,80}?${VALOR}`, 'gi'), 'Valor da execução');
  colher('execucao', new RegExp(`(?:pagar|pagamento|deposit[ea]r?)[^$.]{0,120}?(?:quantia|valor|import[eâ]ncia|montante)\\s+de\\s+${VALOR}`, 'gi'), 'Valor da execução');
  colher('condenacao', new RegExp(`conden[oa]r?\\s[^$.]{0,260}?${VALOR}`, 'gi'), 'Condenação');
  // sucumbência: "honorários ... em 10% (dez por cento)"
  let sucumbencia = null;
  const hs = texto.match(/honor[áa]rios[^.]{0,160}?(\d{1,2})\s?%/i);
  if (hs && Number(hs[1]) > 0 && Number(hs[1]) <= 30) sucumbencia = { pct: Number(hs[1]), trecho: trechoDe(texto, hs.index, hs[0].length) };
  const t = semAcento(texto.slice(0, 20000));
  const tipo = /cumprimento de sentenca|art\. ?523|exequente/.test(t) ? 'cumprimento' : /\bjulgo\b|dispositivo|sentenca/.test(t) ? 'sentenca' : /excelentissimo|dos pedidos|requer/.test(t) ? 'inicial' : 'outro';
  // sugestão: o maior valor de execução; sem ele, a maior condenação; a causa fica como valor da causa
  const maior = (tp) => candidatos.filter((c) => c.tipo === tp).sort((a, b) => b.centavos - a.centavos)[0] || null;
  const sugestao = { condenacao_centavos: (maior('execucao') || maior('condenacao'))?.centavos ?? null, valor_causa_centavos: maior('causa')?.centavos ?? null, sucumbencia_pct: sucumbencia?.pct ?? null };
  return { tipo, candidatos: candidatos.slice(0, 12), sucumbencia, sugestao };
}
