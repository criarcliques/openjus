// OpenJus: dados de repasse do cliente (banco, agência, conta, PIX) e chave de segurança contra o golpe do falso advogado.
import crypto from 'node:crypto';
import { falha, opcao, texto } from './http.js';
import { cpfValido, cnpjValido } from './sigilo.js';

/** colunas de repasse (a anonimização da LGPD apaga todas) */
export const CAMPOS_REPASSE = ['banco', 'agencia', 'conta_bancaria', 'conta_tipo', 'pix_tipo', 'pix_chave', 'titular_nome', 'titular_documento'];

const soDigitos = (s) => String(s || '').replace(/\D/g, '');

// confere a chave PIX pelo tipo e devolve como deve ser guardada
function chavePix(tipo, valor) {
  const v = String(valor || '').trim();
  if (tipo === 'cpf') { const d = soDigitos(v); if (!cpfValido(d)) falha(400, 'Chave PIX: CPF inválido.'); return d; }
  if (tipo === 'cnpj') { const d = soDigitos(v); if (!cnpjValido(d)) falha(400, 'Chave PIX: CNPJ inválido.'); return d; }
  if (tipo === 'telefone') {
    let d = soDigitos(v);
    if (d.length === 10 || d.length === 11) d = `55${d}`;
    if (!/^55\d{10,11}$/.test(d)) falha(400, 'Chave PIX: telefone inválido. Informe com DDD.');
    return `+${d}`;
  }
  if (tipo === 'email') { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) || v.length > 77) falha(400, 'Chave PIX: e-mail inválido.'); return v.toLowerCase(); }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) falha(400, 'Chave PIX aleatória inválida: são 32 letras e números separados por hífens.');
  return v.toLowerCase();
}

/** Lê do corpo só os campos de repasse que vieram. `atual` é o cadastro de hoje (para conferir a chave PIX com o tipo). */
export function lerRepasse(c, atual = {}) {
  const out = {};
  for (const [k, max] of [['banco', 80], ['agencia', 12], ['conta_bancaria', 24], ['titular_nome', 200]]) {
    if (c[k] !== undefined) out[k] = texto(c[k], { campo: k === 'conta_bancaria' ? 'a conta' : k === 'titular_nome' ? 'o titular' : k, max });
  }
  if (c.titular_documento !== undefined) {
    const d = soDigitos(c.titular_documento);
    if (d && !cpfValido(d) && !cnpjValido(d)) falha(400, 'CPF ou CNPJ do titular inválido.');
    out.titular_documento = d || null;
  }
  if (c.conta_tipo !== undefined) out.conta_tipo = c.conta_tipo ? opcao(c.conta_tipo, ['corrente', 'poupanca', 'pagamento'], { campo: 'tipo de conta' }) : null;
  if (c.pix_tipo !== undefined || c.pix_chave !== undefined) {
    const chave = c.pix_chave !== undefined ? c.pix_chave : atual.pix_chave;
    if (!chave) { out.pix_tipo = null; out.pix_chave = null; }
    else {
      const tipo = opcao(c.pix_tipo !== undefined ? c.pix_tipo : atual.pix_tipo, ['cpf', 'cnpj', 'telefone', 'email', 'aleatoria'], { campo: 'tipo da chave PIX' });
      if (!tipo) falha(400, 'Informe o tipo da chave PIX.');
      out.pix_tipo = tipo;
      out.pix_chave = chavePix(tipo, chave);
    }
  }
  return out;
}

// Palavras comuns, curtas e fáceis de dizer ao telefone. Três palavras + dois algarismos: cerca de 26 bits, o bastante
// para um golpista não acertar no chute numa ligação (a chave não abre nada no sistema).
const PALAVRAS = ['ambar', 'ponte', 'farol', 'jardim', 'pedra', 'vento', 'mar', 'serra', 'trilha', 'janela', 'porto', 'cais', 'rio', 'lago', 'campo',
  'bosque', 'praia', 'ilha', 'vale', 'monte', 'horta', 'feira', 'praca', 'torre', 'sino', 'barco', 'vela', 'ancora', 'mapa', 'bussola', 'livro',
  'caneta', 'papel', 'mesa', 'cadeira', 'lampada', 'relogio', 'chave', 'porta', 'escada', 'telhado', 'quintal', 'varanda', 'cerca', 'poco', 'fonte',
  'nuvem', 'chuva', 'neve', 'sol', 'lua', 'estrela', 'aurora', 'brisa', 'onda', 'areia', 'concha', 'coral', 'folha', 'raiz', 'galho', 'flor',
  'semente', 'fruto', 'manga', 'caju', 'limao', 'laranja', 'uva', 'figo', 'milho', 'trigo', 'cafe', 'mel', 'pao', 'queijo', 'sal', 'canela',
  'violao', 'flauta', 'tambor', 'piano', 'danca', 'festa', 'viagem', 'estrada', 'trem', 'bonde', 'bicicleta', 'canoa', 'ninho', 'pena', 'asa',
  'sabia', 'coruja', 'arara', 'tucano', 'garca', 'peixe', 'tartaruga', 'cavalo', 'ovelha', 'abelha', 'formiga', 'grilo', 'vagalume', 'cristal',
  'prata', 'cobre', 'ferro', 'argila', 'tijolo', 'vidro', 'linho', 'algodao', 'renda', 'tapete', 'cesto', 'jarro', 'copo', 'prato', 'colher'];

export function novaChaveSeguranca() {
  const p = () => PALAVRAS[crypto.randomInt(PALAVRAS.length)];
  let a = p(), b = p(), c = p();
  while (b === a) b = p();
  while (c === a || c === b) c = p();
  return `${a}-${b}-${c}-${String(crypto.randomInt(100)).padStart(2, '0')}`;
}
