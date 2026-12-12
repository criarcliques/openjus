// OpenJus: utilidades comuns aos módulos novos (links públicos e preferências do escritório).
import crypto from 'node:crypto';
import { linha, query } from './db.js';

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// Link público: "<escritório>.<segredo>". O escritório vai no link porque as tabelas têm RLS (sem saber o escritório,
// o servidor não enxerga nenhuma linha); o segredo tem 192 bits e no banco fica só o SHA-256 dele.
export function novoToken(contaId) {
  const token = `${contaId}.${crypto.randomBytes(24).toString('base64url')}`;
  return { token, hash: sha256(token) };
}

export function lerToken(token) {
  const m = /^(\d{1,9})\.([A-Za-z0-9_-]{32})$/.exec(String(token || ''));
  if (!m) return null;
  return { contaId: Number(m[1]), hash: sha256(token) };
}

export const urlPublica = (caminho) => `${String(process.env.RITO_URL_PUBLICA || '').replace(/\/+$/, '')}${caminho}`;

// ---------- preferências ----------
export const CONFIG_PADRAO = {
  // publicação nova vira prazo e tarefa sozinha (o prazo nasce marcado "a conferir")
  automacao_publicacoes: true,
  // usa a IA configurada no escritório para ler a publicação; sem IA, valem as regras
  automacao_com_ia: true,
};

export async function lerConfig() {
  const r = await linha('SELECT dados FROM openjus_config');
  return { ...CONFIG_PADRAO, ...(r?.dados || {}) };
}

export async function gravarConfig(mudancas) {
  const dados = { ...(await lerConfig()), ...mudancas };
  await query(`INSERT INTO openjus_config (dados) VALUES ($1)
    ON CONFLICT (conta_id) DO UPDATE SET dados = EXCLUDED.dados, atualizado_em = now()`, [JSON.stringify(dados)]);
  return dados;
}
