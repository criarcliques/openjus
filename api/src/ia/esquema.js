// Validador pequeno dos argumentos que a IA manda para uma ferramenta (subconjunto de JSON Schema: type, enum,
// pattern, required, additionalProperties, minimum, maximum, maxLength). Sem biblioteca. → lista de erros (vazia = ok).
export function validarArgumentos(esquema, valor, caminho = '') {
  const erros = [];
  const onde = caminho || 'argumentos';
  if (esquema.type === 'object') {
    if (!valor || typeof valor !== 'object' || Array.isArray(valor)) return [`${onde}: precisa ser um objeto`];
    for (const k of esquema.required || []) if (valor[k] === undefined || valor[k] === null || valor[k] === '') erros.push(`${k}: obrigatório`);
    for (const [k, v] of Object.entries(valor)) {
      const sub = esquema.properties?.[k];
      if (!sub) { if (esquema.additionalProperties === false) erros.push(`${k}: parâmetro desconhecido`); continue; }
      if (v === undefined || v === null) continue;
      erros.push(...validarArgumentos(sub, v, k));
    }
    return erros;
  }
  if (esquema.type === 'string') {
    if (typeof valor !== 'string') return [`${onde}: precisa ser texto`];
    if (esquema.maxLength && valor.length > esquema.maxLength) erros.push(`${onde}: no máximo ${esquema.maxLength} caracteres`);
    if (esquema.pattern && !new RegExp(esquema.pattern).test(valor)) erros.push(`${onde}: formato inválido${esquema.formato ? ` (use ${esquema.formato})` : ''}`);
  } else if (esquema.type === 'integer' || esquema.type === 'number') {
    if (typeof valor !== 'number' || !Number.isFinite(valor) || (esquema.type === 'integer' && !Number.isInteger(valor))) return [`${onde}: precisa ser número${esquema.type === 'integer' ? ' inteiro' : ''}`];
    if (esquema.minimum !== undefined && valor < esquema.minimum) erros.push(`${onde}: mínimo ${esquema.minimum}`);
    if (esquema.maximum !== undefined && valor > esquema.maximum) erros.push(`${onde}: máximo ${esquema.maximum}`);
  } else if (esquema.type === 'boolean') {
    if (typeof valor !== 'boolean') return [`${onde}: precisa ser verdadeiro ou falso`];
  }
  if (esquema.enum && !esquema.enum.includes(valor)) erros.push(`${onde}: use ${esquema.enum.join(', ')}`);
  return erros;
}

/** O que cada provedor aceita num esquema é menos do que usamos para validar: tira o que não é padrão. */
export function esquemaParaProvedor(esquema, { semAdicionais = false } = {}) {
  if (!esquema || typeof esquema !== 'object') return esquema;
  if (Array.isArray(esquema)) return esquema.map((e) => esquemaParaProvedor(e, { semAdicionais }));
  const saida = {};
  for (const [k, v] of Object.entries(esquema)) {
    if (k === 'formato' || k === 'default') continue;
    if (semAdicionais && (k === 'additionalProperties' || k === 'pattern')) continue;
    saida[k] = k === 'properties' ? Object.fromEntries(Object.entries(v).map(([n, s]) => [n, esquemaParaProvedor(s, { semAdicionais })])) : v;
  }
  return saida;
}
