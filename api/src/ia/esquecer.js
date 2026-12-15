// LGPD: quando um cliente é anonimizado, o que as conversas do OpenJus IA guardam sobre ele também sai. As conversas
// são privadas por pessoa (RLS por app.usuario_id), então a limpeza suspende essa trava DENTRO da transação de quem
// anonimiza (só o responsável chega aqui) para alcançar as conversas de toda a equipe; o escritório continua isolado.
import { linha, linhas, query } from '../db.js';

export const MARCA_LGPD = '[anonimizado LGPD]';
const paraRegex = (s) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
const soDigitos = (s) => String(s || '').replace(/\D/g, '');

/**
 * Uma expressão que casa com os dados do cliente como podem ter sido escritos: nome (sem diferenciar maiúsculas),
 * e-mail, e CPF/CNPJ e telefone com ou sem pontuação. Mesma sintaxe no Postgres (~*) e no JavaScript. → null se não
 * há nada identificável (nome curto demais sozinho não entra: "Ana" apagaria texto que não é dela).
 */
export function padraoDoTitular({ nome, cpf_cnpj: documento, telefone, email }) {
  const partes = [];
  const nomeLimpo = String(nome || '').trim().replace(/\s+/g, ' ');
  if (nomeLimpo.length >= 6 && nomeLimpo.includes(' ')) partes.push(nomeLimpo.split(' ').map(paraRegex).join(' +'));
  if (email && String(email).includes('@')) partes.push(paraRegex(String(email).trim()));
  const comPontuacao = (digitos) => digitos.split('').join('[^0-9a-zA-Z]{0,2}');
  const doc = soDigitos(documento);
  if (doc.length === 11 || doc.length === 14) partes.push(comPontuacao(doc));
  const fone = soDigitos(telefone).replace(/^55(?=\d{10,11}$)/, '');
  if (fone.length >= 10) partes.push(comPontuacao(fone));
  return partes.length ? `(?:${partes.join('|')})` : null;
}

/** Chamar DENTRO de uma transação. → { mensagens, conversas, propostas } alteradas */
export async function esquecerNasConversasDaIa({ clienteId, titular }) {
  const feito = { mensagens: 0, conversas: 0, propostas: 0 };
  const anterior = (await linha(`SELECT current_setting('app.usuario_id', true) AS v`)).v || '';
  await query(`SELECT set_config('app.usuario_id', '', true)`);
  try {
    // propostas que apontam para o cliente: a pendente é descartada, e o cartão (que mostra o nome) é esvaziado
    feito.propostas = (await query(`UPDATE ia_propostas SET estado = CASE WHEN estado = 'pendente' THEN 'descartada' ELSE estado END,
        decidido_em = coalesce(decidido_em, now()), dados = '{}'::jsonb, cartao = jsonb_build_object('titulo', $2::text, 'linhas', '[]'::jsonb)
      WHERE dados->>'cliente_id' = $1::text`, [clienteId, MARCA_LGPD])).rowCount || 0;
    const padrao = padraoDoTitular(titular);
    if (!padrao) return feito;
    const re = new RegExp(padrao, 'giu');
    const limpar = (texto) => String(texto || '').replace(re, MARCA_LGPD);
    for (const m of await linhas('SELECT id, conteudo FROM ia_mensagens WHERE conteudo ~* $1', [padrao])) {
      await query('UPDATE ia_mensagens SET conteudo = $2 WHERE id = $1', [m.id, limpar(m.conteudo)]);
      feito.mensagens += 1;
    }
    // título (vem da primeira pergunta) e a lista de nomes que a máscara guarda para os próximos turnos
    for (const c of await linhas('SELECT id, titulo, nomes_conhecidos FROM ia_conversas WHERE titulo ~* $1 OR nomes_conhecidos::text ~* $1', [padrao])) {
      const nomes = (c.nomes_conhecidos || []).filter((n) => typeof n === 'string' && limpar(n) === n);
      await query('UPDATE ia_conversas SET titulo = $2, nomes_conhecidos = $3 WHERE id = $1', [c.id, limpar(c.titulo).slice(0, 160) || MARCA_LGPD, JSON.stringify(nomes)]);
      feito.conversas += 1;
    }
    return feito;
  } finally {
    await query(`SELECT set_config('app.usuario_id', $1, true)`, [anterior]);
  }
}
