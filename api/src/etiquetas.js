// OpenJus: etiquetas e campos personalizados. As etiquetas valem para clientes, processos, tarefas e contratos de
// honorários; os campos personalizados, para clientes e processos. Tudo por escritório (RLS).
import { linha, linhas, query, transacao } from './db.js';
import { falha, texto, inteiro, opcao, booleano, data } from './http.js';
import { exigirAdvogado, exigirDono, ehJuridico } from './auth.js';
import { exigirFaturar } from './rotas-cobranca.js';

export const CORES = ['grafite', 'ambar', 'verde', 'azul', 'vermelho', 'areia'];
const ENTIDADES = { cliente: 'clientes', processo: 'processos', tarefa: 'tarefas', honorario: 'honorarios' };
const COM_CAMPOS = ['cliente', 'processo'];
const TIPOS = ['texto', 'numero', 'data', 'opcao'];

async function exigirItem(entidade, id, u) {
  const tabela = ENTIDADES[entidade];
  if (!tabela) falha(400, 'Tipo de item inválido.');
  // processo e contrato são conteúdo do jurídico/financeiro: a RLS já esconde o que a pessoa não vê
  if (entidade === 'processo' && !ehJuridico(u)) falha(403, 'Sem acesso aos processos.');
  if (entidade === 'honorario') await exigirFaturar(u);
  if (!(await linha(`SELECT 1 FROM ${tabela} WHERE id = $1`, [id]))) falha(404, 'Item não encontrado.');
}

function valorDoCampo(campo, bruto) {
  const v = bruto === null || bruto === undefined ? '' : String(bruto).trim();
  if (!v) return null;
  if (campo.tipo === 'numero') { const n = v.replace(',', '.'); if (!/^-?\d{1,15}(\.\d{1,6})?$/.test(n)) falha(400, `${campo.nome}: informe um número.`); return n; }
  if (campo.tipo === 'data') return data(v, { campo: campo.nome });
  if (campo.tipo === 'opcao') { if (!campo.opcoes.includes(v)) falha(400, `${campo.nome}: opção inválida.`); return v; }
  return texto(v, { campo: campo.nome, max: 500 });
}

export async function rotasEtiquetas(req, caminho, corpo, u, params) {
  const m = req.method;
  let r;

  // ======================= ETIQUETAS =======================
  if (caminho === '/api/etiquetas' && m === 'GET') {
    return [200, { cores: CORES, etiquetas: await linhas(`SELECT e.id, e.nome, e.cor,
        (SELECT count(*) FROM etiquetas_itens i WHERE i.etiqueta_id = e.id)::int AS usos FROM etiquetas e ORDER BY lower(e.nome)`) }];
  }
  if (caminho === '/api/etiquetas' && m === 'POST') {
    const nome = texto(corpo.nome, { campo: 'o nome', max: 40, obrigatorio: true });
    const cor = opcao(corpo.cor, CORES, { campo: 'cor', padrao: 'grafite' });
    const igual = await linha('SELECT id, nome, cor FROM etiquetas WHERE lower(nome) = lower($1)', [nome]);
    if (igual) return [200, { etiqueta: igual }]; // já existe com esse nome: devolve a mesma
    if ((await linha('SELECT count(*)::int AS n FROM etiquetas')).n >= 200) falha(400, 'O escritório já tem 200 etiquetas. Apague as que não usa.');
    return [201, { etiqueta: await linha('INSERT INTO etiquetas (nome, cor, criado_por) VALUES ($1, $2, $3) RETURNING id, nome, cor', [nome, cor, u.id]) }];
  }
  if ((r = caminho.match(/^\/api\/etiquetas\/(\d+)$/)) && (m === 'PATCH' || m === 'DELETE')) {
    exigirAdvogado(u); // renomear ou apagar muda a organização de todo o escritório
    const id = Number(r[1]);
    if (!(await linha('SELECT 1 FROM etiquetas WHERE id = $1', [id]))) falha(404, 'Etiqueta não encontrada.');
    if (m === 'DELETE') { await query('DELETE FROM etiquetas WHERE id = $1', [id]); return [200, { ok: true }]; }
    const nome = corpo.nome !== undefined ? texto(corpo.nome, { campo: 'o nome', max: 40, obrigatorio: true }) : null;
    const cor = corpo.cor !== undefined ? opcao(corpo.cor, CORES, { campo: 'cor' }) : null;
    if (nome && (await linha('SELECT 1 FROM etiquetas WHERE lower(nome) = lower($1) AND id <> $2', [nome, id]))) falha(409, 'Já existe uma etiqueta com esse nome.');
    return [200, { etiqueta: await linha('UPDATE etiquetas SET nome = COALESCE($2, nome), cor = COALESCE($3, cor) WHERE id = $1 RETURNING id, nome, cor', [id, nome, cor]) }];
  }
  // etiquetas de todos os itens de um tipo (para a lista filtrar): { item_id: [etiqueta_id, ...] }
  if ((r = caminho.match(/^\/api\/etiquetas\/de\/(cliente|processo|tarefa|honorario)$/)) && m === 'GET') {
    if (r[1] === 'processo' && !ehJuridico(u)) falha(403, 'Sem acesso aos processos.');
    if (r[1] === 'honorario') await exigirFaturar(u);
    const tabela = ENTIDADES[r[1]];
    // o JOIN com a tabela do item aplica a RLS dele: não vaza etiqueta de processo que a pessoa não vê
    const pares = await linhas(`SELECT i.entidade_id, i.etiqueta_id FROM etiquetas_itens i JOIN ${tabela} x ON x.id = i.entidade_id WHERE i.entidade = $1`, [r[1]]);
    const mapa = {};
    for (const p of pares) (mapa[p.entidade_id] ||= []).push(p.etiqueta_id);
    return [200, { itens: mapa }];
  }
  if ((r = caminho.match(/^\/api\/etiquetas\/de\/(cliente|processo|tarefa|honorario)\/(\d+)$/))) {
    const [entidade, id] = [r[1], Number(r[2])];
    await exigirItem(entidade, id, u);
    if (m === 'GET') {
      return [200, { etiquetas: await linhas(`SELECT e.id, e.nome, e.cor FROM etiquetas_itens i JOIN etiquetas e ON e.id = i.etiqueta_id
        WHERE i.entidade = $1 AND i.entidade_id = $2 ORDER BY lower(e.nome)`, [entidade, id]) }];
    }
    if (m === 'PUT') {
      const ids = [...new Set((Array.isArray(corpo.ids) ? corpo.ids : []).map((x) => inteiro(x, { campo: 'etiqueta' })).filter(Boolean))];
      if (ids.length > 20) falha(400, 'No máximo 20 etiquetas por item.');
      const validas = ids.length ? (await linhas('SELECT id FROM etiquetas WHERE id = ANY($1::int[])', [ids])).map((x) => x.id) : [];
      if (validas.length !== ids.length) falha(400, 'Etiqueta não encontrada.');
      await transacao(async () => {
        await query('DELETE FROM etiquetas_itens WHERE entidade = $1 AND entidade_id = $2', [entidade, id]);
        for (const e of validas) await query('INSERT INTO etiquetas_itens (etiqueta_id, entidade, entidade_id) VALUES ($1, $2, $3)', [e, entidade, id]);
      });
      return [200, { ids: validas }];
    }
  }

  // ======================= CAMPOS PERSONALIZADOS =======================
  if (caminho === '/api/campos' && m === 'GET') {
    const entidade = opcao(params.get('entidade'), COM_CAMPOS, { campo: 'tipo' });
    return [200, { campos: await linhas(`SELECT id, entidade, nome, tipo, opcoes, ordem FROM campos_personalizados
      WHERE ativo AND ($1::text IS NULL OR entidade = $1) ORDER BY entidade, ordem, id`, [entidade]) }];
  }
  if (caminho === '/api/campos' && m === 'POST') {
    exigirDono(u);
    const entidade = opcao(corpo.entidade, COM_CAMPOS, { campo: 'tipo de cadastro' });
    if (!entidade) falha(400, 'Diga se o campo é de cliente ou de processo.');
    const nome = texto(corpo.nome, { campo: 'o nome do campo', max: 60, obrigatorio: true });
    const tipo = opcao(corpo.tipo, TIPOS, { campo: 'tipo', padrao: 'texto' });
    const opcoes = tipo === 'opcao' ? [...new Set((Array.isArray(corpo.opcoes) ? corpo.opcoes : []).map((o) => String(o ?? '').trim().slice(0, 80)).filter(Boolean))] : [];
    if (tipo === 'opcao' && opcoes.length < 2) falha(400, 'Um campo de opções precisa de pelo menos duas opções.');
    if (opcoes.length > 40) falha(400, 'No máximo 40 opções.');
    if (await linha('SELECT 1 FROM campos_personalizados WHERE ativo AND entidade = $1 AND lower(nome) = lower($2)', [entidade, nome])) falha(409, 'Já existe um campo com esse nome.');
    const n = (await linha('SELECT count(*)::int AS n FROM campos_personalizados WHERE ativo AND entidade = $1', [entidade])).n;
    if (n >= 30) falha(400, 'No máximo 30 campos por tipo de cadastro.');
    return [201, { campo: await linha(`INSERT INTO campos_personalizados (entidade, nome, tipo, opcoes, ordem) VALUES ($1, $2, $3, $4, $5)
      RETURNING id, entidade, nome, tipo, opcoes, ordem`, [entidade, nome, tipo, JSON.stringify(opcoes), n + 1]) }];
  }
  if ((r = caminho.match(/^\/api\/campos\/(\d+)$/)) && m === 'DELETE') {
    exigirDono(u);
    // some do cadastro; os valores ficam guardados caso o campo volte
    const c = await linha('UPDATE campos_personalizados SET ativo = false WHERE id = $1 RETURNING id', [Number(r[1])]);
    if (!c) falha(404, 'Campo não encontrado.');
    return [200, { ok: true }];
  }
  if ((r = caminho.match(/^\/api\/campos\/valores\/(cliente|processo)\/(\d+)$/))) {
    const [entidade, id] = [r[1], Number(r[2])];
    await exigirItem(entidade, id, u);
    const campos = await linhas('SELECT id, nome, tipo, opcoes, ordem FROM campos_personalizados WHERE ativo AND entidade = $1 ORDER BY ordem, id', [entidade]);
    if (m === 'GET') {
      const vals = await linhas('SELECT campo_id, valor FROM campos_valores WHERE entidade_id = $1 AND campo_id = ANY($2::int[])', [id, campos.map((c) => c.id)]);
      const porCampo = new Map(vals.map((v) => [v.campo_id, v.valor]));
      return [200, { campos: campos.map((c) => ({ ...c, valor: porCampo.get(c.id) ?? null })) }];
    }
    if (m === 'PUT') {
      const entrada = corpo.valores && typeof corpo.valores === 'object' ? corpo.valores : {};
      await transacao(async () => {
        for (const c of campos) {
          if (!(String(c.id) in entrada)) continue;
          const v = valorDoCampo(c, entrada[c.id]);
          if (v === null) await query('DELETE FROM campos_valores WHERE campo_id = $1 AND entidade_id = $2', [c.id, id]);
          else await query(`INSERT INTO campos_valores (campo_id, entidade_id, valor) VALUES ($1, $2, $3)
            ON CONFLICT (conta_id, campo_id, entidade_id) DO UPDATE SET valor = EXCLUDED.valor, atualizado_em = now()`, [c.id, id, v]);
        }
      });
      return [200, { ok: true }];
    }
  }
  return null;
}
