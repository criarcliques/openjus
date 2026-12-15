// Argumentos que a IA manda para uma ferramenta: ajuste de tipo e validação. Subconjunto de JSON Schema (type, enum,
// pattern, required, additionalProperties, minimum, maximum, maxLength) mais duas marcas nossas: `formato` (texto de
// ajuda na mensagem de erro) e `dataReal` (a data precisa existir no calendário). Sem biblioteca.
import { dataValida } from '../datas.js';

const PADROES = new Map(); // o mesmo `pattern` é usado a cada chamada: compila uma vez
const padrao = (fonte) => { let re = PADROES.get(fonte); if (!re) { re = new RegExp(fonte); PADROES.set(fonte, re); } return re; };
const ehObjeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Modelo pequeno costuma mandar número e sim/não como texto ("7", "true") e campo opcional como "" ou null. Ajusta só
 * o que não tem ambiguidade; o resto segue como veio e a validação recusa. Não altera o objeto recebido.
 */
export function ajustarArgumentos(esquema, valor) {
  if (esquema?.type !== 'object' || !ehObjeto(valor)) return valor;
  const saida = {};
  for (const [k, v] of Object.entries(valor)) {
    const sub = esquema.properties?.[k];
    if (v === null || v === undefined || (typeof v === 'string' && !v.trim() && !(esquema.required || []).includes(k))) continue; // opcional vazio = não informado
    if (!sub) { saida[k] = v; continue; }
    if (typeof v === 'string') {
      const t = v.trim();
      if ((sub.type === 'integer' && /^-?\d{1,15}$/.test(t)) || (sub.type === 'number' && /^-?\d{1,15}(\.\d+)?$/.test(t))) { saida[k] = Number(t); continue; }
      if (sub.type === 'boolean' && /^(true|false)$/i.test(t)) { saida[k] = t.toLowerCase() === 'true'; continue; }
      saida[k] = sub.type === 'string' ? t : v;
    } else saida[k] = v;
  }
  return saida;
}

/** → lista de erros em português (vazia = ok). */
export function validarArgumentos(esquema, valor, caminho = '') {
  const onde = caminho || 'argumentos';
  if (esquema.type === 'object') {
    if (!ehObjeto(valor)) return [`${onde}: precisa ser um objeto`];
    const erros = [];
    for (const k of esquema.required || []) {
      const v = valor[k];
      if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) erros.push(`${k}: obrigatório`);
    }
    for (const [k, v] of Object.entries(valor)) {
      const sub = esquema.properties?.[k];
      if (!sub) { if (esquema.additionalProperties === false) erros.push(`${k}: parâmetro desconhecido`); continue; }
      if (v === undefined || v === null) continue;
      erros.push(...validarArgumentos(sub, v, k));
    }
    return erros;
  }
  const erros = [];
  if (esquema.type === 'string') {
    if (typeof valor !== 'string') return [`${onde}: precisa ser texto`];
    if (esquema.maxLength && valor.length > esquema.maxLength) erros.push(`${onde}: no máximo ${esquema.maxLength} caracteres`);
    if (esquema.pattern && !padrao(esquema.pattern).test(valor)) erros.push(`${onde}: formato inválido${esquema.formato ? ` (use ${esquema.formato})` : ''}`);
    else if (esquema.dataReal && !dataValida(valor)) erros.push(`${onde}: essa data não existe`);
  } else if (esquema.type === 'integer' || esquema.type === 'number') {
    const inteiro = esquema.type === 'integer';
    if (typeof valor !== 'number' || !Number.isFinite(valor) || (inteiro && !Number.isInteger(valor))) return [`${onde}: precisa ser número${inteiro ? ' inteiro' : ''}`];
    if (esquema.minimum !== undefined && valor < esquema.minimum) erros.push(`${onde}: mínimo ${esquema.minimum}`);
    if (esquema.maximum !== undefined && valor > esquema.maximum) erros.push(`${onde}: máximo ${esquema.maximum}`);
  } else if (esquema.type === 'boolean' && typeof valor !== 'boolean') return [`${onde}: precisa ser verdadeiro ou falso`];
  if (esquema.enum && !esquema.enum.includes(valor)) erros.push(`${onde}: use ${esquema.enum.join(', ')}`);
  return erros;
}

// o que é só nosso (ou que um provedor recusa) não vai no esquema apresentado à IA
const SO_NOSSO = new Set(['formato', 'dataReal', 'default']);
const GEMINI_RECUSA = new Set(['additionalProperties', 'pattern']);

/** O esquema como o provedor aceita. semAdicionais: o Gemini recusa additionalProperties e pattern. */
export function esquemaParaProvedor(esquema, { semAdicionais = false } = {}) {
  if (!ehObjeto(esquema)) return esquema;
  const saida = {};
  for (const [k, v] of Object.entries(esquema)) {
    if (SO_NOSSO.has(k) || (semAdicionais && GEMINI_RECUSA.has(k))) continue;
    saida[k] = k === 'properties' ? Object.fromEntries(Object.entries(v).map(([n, s]) => [n, esquemaParaProvedor(s, { semAdicionais })])) : v;
  }
  return saida;
}
