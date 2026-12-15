// OpenJus: notas em cliente, processo e tarefa, com menção a colegas. A nota guarda o texto e quem foi mencionado
// (a tela manda os ids escolhidos no "@"); o mencionado recebe o aviso no sino, com o trecho e o caminho até o item.
import { linha, linhas, query, transacao } from './db.js';
import { falha, texto, inteiro } from './http.js';
import { ehJuridico, ehAdvogado, exigirMembro } from './auth.js';

const TABELA = { cliente: 'clientes', processo: 'processos', tarefa: 'tarefas' };
const DIAS_NO_SINO = 14;

async function exigirItem(entidade, id, u) {
  if (entidade === 'processo' && !ehJuridico(u)) falha(403, 'Sem acesso aos processos.');
  if (!(await linha(`SELECT 1 FROM ${TABELA[entidade]} WHERE id = $1`, [id]))) falha(404, 'Item não encontrado.');
}

/** Avisos de menção para o sino (formato dos itens do Radar). Marca como vistos os que ainda não tinham chegado. */
export async function mencoesParaOSino(u) {
  const itens = await linhas(`SELECT n.id, n.entidade, n.entidade_id, n.autor_nome, n.texto, m.criado_em,
      c.nome AS cliente_nome, p.numero_cnj, t.titulo AS tarefa_titulo
    FROM notas_mencoes m JOIN notas n ON n.id = m.nota_id
    LEFT JOIN clientes c ON n.entidade = 'cliente' AND c.id = n.entidade_id
    LEFT JOIN processos p ON n.entidade = 'processo' AND p.id = n.entidade_id
    LEFT JOIN tarefas t ON n.entidade = 'tarefa' AND t.id = n.entidade_id
    WHERE m.usuario_id = $1 AND m.criado_em >= now() - make_interval(days => ${DIAS_NO_SINO})
    ORDER BY m.criado_em DESC LIMIT 30`, [u.id]);
  if (itens.length) await query('UPDATE notas_mencoes SET vista_em = now() WHERE usuario_id = $1 AND vista_em IS NULL', [u.id]);
  return itens.map((i) => ({
    id: `mencao:${i.id}`, tipo: 'mencao', urgencia: 'alta', quando: new Date(i.criado_em).toISOString(),
    titulo: `${i.autor_nome.split(' ')[0]} mencionou você`,
    resumo: `${i.entidade === 'cliente' ? (i.cliente_nome || 'Cliente') : i.entidade === 'processo' ? (i.numero_cnj || 'Processo') : (i.tarefa_titulo || 'Tarefa')}: ${i.texto.replace(/\s+/g, ' ').slice(0, 140)}`,
    cliente: i.entidade === 'cliente' ? { id: i.entidade_id, nome: i.cliente_nome || '' } : null,
    processo: i.entidade === 'processo' && i.numero_cnj ? { id: i.entidade_id, numero_cnj: i.numero_cnj } : null,
    destino: i.entidade === 'tarefa' ? 'atividades' : undefined,
  }));
}

export async function rotasNotas(req, caminho, corpo, u) {
  const m = req.method;
  let r;
  // quantas menções novas (ainda não chegaram ao sino): a tela pergunta a cada poucos segundos, é uma consulta leve
  if (caminho === '/api/mencoes/novas' && m === 'GET') {
    return [200, { novas: (await linha('SELECT count(*)::int AS n FROM notas_mencoes WHERE usuario_id = $1 AND vista_em IS NULL', [u.id])).n }];
  }
  if ((r = caminho.match(/^\/api\/notas\/(cliente|processo|tarefa)\/(\d+)$/))) {
    const [entidade, id] = [r[1], Number(r[2])];
    await exigirItem(entidade, id, u);
    if (m === 'GET') {
      const notas = await linhas(`SELECT n.id, n.autor_id, n.autor_nome, n.texto, n.criado_em,
          COALESCE((SELECT json_agg(json_build_object('id', us.id, 'nome', us.nome) ORDER BY us.nome) FROM notas_mencoes mm JOIN usuarios us ON us.id = mm.usuario_id WHERE mm.nota_id = n.id), '[]') AS mencoes
        FROM notas n WHERE n.entidade = $1 AND n.entidade_id = $2 ORDER BY n.criado_em DESC LIMIT 200`, [entidade, id]);
      return [200, { notas }];
    }
    if (m === 'POST') {
      const txt = texto(corpo.texto, { campo: 'o texto da nota', max: 4000, obrigatorio: true });
      const ids = [...new Set((Array.isArray(corpo.mencoes) ? corpo.mencoes : []).map((x) => inteiro(x, { campo: 'menção' })).filter((x) => x && x !== u.id))];
      if (ids.length > 15) falha(400, 'No máximo 15 pessoas mencionadas por nota.');
      const mencionados = [];
      for (const pessoa of ids) mencionados.push(await exigirMembro(pessoa, u.conta_id));
      const nota = await transacao(async () => {
        const n = await linha('INSERT INTO notas (entidade, entidade_id, autor_id, autor_nome, texto) VALUES ($1, $2, $3, $4, $5) RETURNING id, autor_id, autor_nome, texto, criado_em',
          [entidade, id, u.id, u.nome, txt]);
        for (const pessoa of mencionados) await query('INSERT INTO notas_mencoes (nota_id, usuario_id) VALUES ($1, $2)', [n.id, pessoa]);
        return n;
      });
      return [201, { nota: { ...nota, mencoes: mencionados.map((x) => ({ id: x })) }, mencionados: mencionados.length }];
    }
  }
  if ((r = caminho.match(/^\/api\/notas\/(\d+)$/)) && m === 'DELETE') {
    const n = await linha('SELECT id, autor_id FROM notas WHERE id = $1', [Number(r[1])]);
    if (!n) falha(404, 'Nota não encontrada.');
    if (n.autor_id !== u.id && !ehAdvogado(u)) falha(403, 'Só quem escreveu a nota (ou um advogado) pode apagar.');
    await query('DELETE FROM notas WHERE id = $1', [n.id]);
    return [200, { ok: true }];
  }
  return null;
}
