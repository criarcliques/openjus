// Rotas do OpenJus IA que não são em fluxo: estado da IA, conversas (só as de quem está logado: a RLS garante) e
// avaliação das respostas. A conversa em si é POST /api/ia/chat (rotas-stream.js).
import { linha, linhas, query } from '../db.js';
import { falha, texto, booleano, inteiro } from '../http.js';
import { lerIa, PROVEDORES } from '../ia.js';
import { pendenciaDaIa } from './provedores.js';
import { ferramentasDe } from './ferramentas.js';
import { SUGESTOES } from './prompt.js';
import { rotasPropostas, apresentarProposta } from './propostas.js';

export async function rotasIa(req, caminho, corpo, u) {
  if (!caminho.startsWith('/api/ia')) return null;
  const m = req.method;
  let r;

  if (caminho === '/api/ia/estado' && m === 'GET') {
    const cfg = await lerIa();
    const pendencia = pendenciaDaIa(cfg);
    const p = PROVEDORES[cfg.provedor];
    const minhas = ferramentasDe(u).map((f) => f.nome);
    return [200, {
      pronta: !pendencia, pendencia: pendencia?.message || null, provedor: p?.nome || null, modelo: cfg.provedor === 'nenhum' ? null : cfg.modelo, local: !p?.nuvem,
      consultas: minhas.filter((n) => n !== 'habilidade_carregar' && !n.endsWith('_propor')).length,
      sugestoes: SUGESTOES.filter((s) => !s.ferramenta || minhas.includes(s.ferramenta)).map(({ titulo, texto: t, completar }) => ({ titulo, texto: t, completar: !!completar })),
      habilidades: (await linha(`SELECT count(*)::int AS n FROM habilidades WHERE ativa AND quando_usar <> ''`)).n,
    }];
  }

  if (caminho === '/api/ia/conversas' && m === 'GET') {
    return [200, { conversas: await linhas('SELECT id, titulo, ultima_mensagem_em FROM ia_conversas WHERE NOT arquivada ORDER BY ultima_mensagem_em DESC LIMIT 100') }];
  }
  if ((r = caminho.match(/^\/api\/ia\/conversas\/(\d+)$/))) {
    const id = Number(r[1]);
    const conversa = await linha('SELECT id, titulo, ultima_mensagem_em FROM ia_conversas WHERE id = $1', [id]);
    if (!conversa) falha(404, 'Conversa não encontrada.');
    if (m === 'GET') {
      const mensagens = await linhas(`SELECT ms.id, ms.papel, ms.conteudo, ms.partes, ms.estado, ms.erro, ms.criado_em,
          (SELECT f.nota FROM ia_feedback f WHERE f.mensagem_id = ms.id AND f.usuario_id = $2) AS nota
        FROM ia_mensagens ms WHERE ms.conversa_id = $1 ORDER BY ms.id LIMIT 400`, [id, u.id]);
      const propostas = (await linhas('SELECT id, tipo, cartao, estado, criado_id FROM ia_propostas WHERE conversa_id = $1 ORDER BY id', [id])).map(apresentarProposta);
      return [200, { conversa, mensagens, propostas }];
    }
    if (m === 'PUT') {
      const titulo = texto(corpo.titulo, { campo: 'o título', max: 160 });
      const arquivada = booleano(corpo.arquivada, null);
      await query('UPDATE ia_conversas SET titulo = coalesce($2, titulo), arquivada = coalesce($3, arquivada) WHERE id = $1', [id, titulo || null, arquivada]);
      return [200, { ok: true }];
    }
    if (m === 'DELETE') { await query('DELETE FROM ia_conversas WHERE id = $1', [id]); return [200, { ok: true }]; }
  }

  if ((r = caminho.match(/^\/api\/ia\/mensagens\/(\d+)\/avaliacao$/)) && m === 'POST') {
    const id = Number(r[1]);
    if (!(await linha(`SELECT 1 FROM ia_mensagens WHERE id = $1 AND papel = 'assistente'`, [id]))) falha(404, 'Mensagem não encontrada.');
    const nota = inteiro(corpo.nota, { campo: 'a nota', min: -1, max: 1, obrigatorio: true });
    if (nota === 0) { await query('DELETE FROM ia_feedback WHERE mensagem_id = $1 AND usuario_id = $2', [id, u.id]); return [200, { ok: true }]; }
    const comentario = texto(corpo.comentario, { campo: 'o comentário', max: 1000 });
    await query(`INSERT INTO ia_feedback (mensagem_id, usuario_id, nota, comentario) VALUES ($1, $2, $3, $4)
      ON CONFLICT (mensagem_id, usuario_id) DO UPDATE SET nota = EXCLUDED.nota, comentario = EXCLUDED.comentario, criado_em = now()`, [id, u.id, nota, comentario || null]);
    return [200, { ok: true }];
  }
  return rotasPropostas(req, caminho, corpo, u);
}
