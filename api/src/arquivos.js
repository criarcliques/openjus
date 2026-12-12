// OpenJus: guardar e ler arquivos do cofre de documentos (a mesma pasta privada e a mesma tabela de
// src/rotas-documentos.js), para os módulos que criam documentos sem passar pela rota de upload (assinatura).
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { linha, ctx } from './db.js';

const PASTA_API = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const pastaDocs = () => path.resolve(process.env.DOCS_PASTA || path.join(PASTA_API, '.documentos-privados'));
export const ehPdf = (buf) => buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export const nomeSeguro = (nome) => String(nome || 'documento').replace(/[/\\?%*:|"<>]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 140) || 'documento';

/** Grava o arquivo em disco e a linha em documentos_arquivos (dentro do escritório). */
export async function guardarArquivo({ buf, titulo, nomeArquivo, mime, clienteId = null, processoId = null, assinado = false, observacoes = null, criadoPor = null }) {
  const contaId = ctx()?.contaId;
  if (!contaId) throw new Error('Sem escritório no contexto.');
  const dir = path.join(pastaDocs(), `conta-${contaId}`);
  await fs.mkdir(dir, { recursive: true });
  const rel = path.join(`conta-${contaId}`, `${crypto.randomUUID()}.bin`);
  await fs.writeFile(path.join(pastaDocs(), rel), buf, { mode: 0o600 });
  return linha(`INSERT INTO documentos_arquivos (cliente_id, processo_id, titulo, nome_arquivo, mime, tamanho_bytes, sha256, caminho_disco, assinado, observacoes, criado_por)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    RETURNING id, cliente_id, processo_id, titulo, nome_arquivo, mime, tamanho_bytes, sha256, assinado, criado_em`,
  [clienteId, processoId, String(titulo).slice(0, 200), nomeSeguro(nomeArquivo), mime, buf.length, sha256(buf), rel, assinado, observacoes, criadoPor]);
}

/** Lê os bytes de um documento do escritório atual (a RLS já limitou a consulta). */
export async function lerArquivo(documentoId) {
  const doc = await linha('SELECT * FROM documentos_arquivos WHERE id = $1', [documentoId]);
  if (!doc) return null;
  const raiz = pastaDocs();
  const abs = path.resolve(raiz, doc.caminho_disco);
  if (!abs.startsWith(raiz + path.sep)) return null;
  try { return { doc, buf: await fs.readFile(abs) }; } catch { return null; }
}
