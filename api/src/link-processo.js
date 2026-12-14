// OpenJus: link único e compartilhável do processo. Quem abre o link (cliente, familiar, outro advogado) lê um
// relatório sem juridiquês com o que está acontecendo e os últimos passos. Não há portal nem login.
//
// - O relatório nasce do resumo que o Rito já fazia para o WhatsApp (src/resumo.js): fatos tirados das movimentações
//   e das publicações, e a IA do escritório (Ollama por padrão) só reescreve em linguagem simples. Sem IA, sai o
//   texto-modelo. Processo em segredo de justiça nunca tem conteúdo no link.
// - O link leva um segredo de 192 bits; no banco fica só o SHA-256. Dá para revogar e pôr validade.
// - A página pública não mostra nome de parte, CPF, valor nem texto de publicação: só o número do processo, o
//   tribunal, a classe e os fatos traduzidos.
import { comConta, banco, linha, linhas, query } from './db.js';
import { falha, inteiro, booleano } from './http.js';
import { exigirAdvogado, exigirJuridico, excedeu, ipDe } from './auth.js';
import { fatosDoProcesso, resumoParaCliente } from './resumo.js';
import { registrarAuditoria } from './auditoria.js';
import { novoToken, lerToken, urlPublica } from './openjus-comum.js';

const VALIDADE_PADRAO_DIAS = 90;
const RELATORIO_VALE_H = 6; // o relatório é refeito quando alguém abre o link e ele tem mais que isto

const apresentar = (l) => ({
  id: l.id, processo_id: l.processo_id, cliente_id: l.cliente_id, cliente_nome: l.cliente_nome ?? null,
  criado_em: l.criado_em, criado_por_nome: l.criado_por_nome ?? null, expira_em: l.expira_em, revogado_em: l.revogado_em,
  acessos: l.acessos, ultimo_acesso_em: l.ultimo_acesso_em, relatorio_em: l.relatorio_em, relatorio_fonte: l.relatorio_fonte,
  ativo: !l.revogado_em && (!l.expira_em || new Date(l.expira_em) > new Date()),
});

async function gerarRelatorio(linkId, processoId, clienteId, { fetchFn } = {}) {
  const cliente = clienteId ? await linha('SELECT nome FROM clientes WHERE id = $1', [clienteId]) : null;
  const primeiroNome = cliente?.nome ? String(cliente.nome).trim().split(/\s+/)[0] : undefined;
  const r = await resumoParaCliente(processoId, { primeiroNome, fetchFn });
  if (!r) return null;
  await query('UPDATE links_processo SET relatorio = $2, relatorio_fonte = $3, relatorio_em = now() WHERE id = $1', [linkId, r.texto, r.fonte]);
  return r;
}

export async function rotasLinkProcesso(req, caminho, corpo, u) {
  const m = req.method;
  let r;
  if (!(r = caminho.match(/^\/api\/processos\/(\d+)\/links(?:\/(\d+)(?:\/(atualizar))?)?$/))) return null;
  exigirJuridico(u);
  const processoId = Number(r[1]);
  const p = await linha('SELECT id, numero_cnj, nivel_sigilo FROM processos WHERE id = $1', [processoId]);
  if (!p) falha(404, 'Processo não encontrado.');

  if (!r[2] && m === 'GET') {
    const links = await linhas(`SELECT l.*, c.nome AS cliente_nome, us.nome AS criado_por_nome FROM links_processo l
      LEFT JOIN clientes c ON c.id = l.cliente_id LEFT JOIN usuarios us ON us.id = l.criado_por
      WHERE l.processo_id = $1 ORDER BY l.criado_em DESC LIMIT 50`, [processoId]);
    return [200, { links: links.map(apresentar) }];
  }

  if (!r[2] && m === 'POST') {
    exigirAdvogado(u);
    if (Number(p.nivel_sigilo) > 0) falha(400, 'Processo em segredo de justiça não pode ter link compartilhável.');
    const clienteId = inteiro(corpo.cliente_id, { campo: 'cliente' });
    if (clienteId && !(await linha('SELECT 1 FROM processo_clientes WHERE processo_id = $1 AND cliente_id = $2', [processoId, clienteId]))) {
      falha(400, 'Este cliente não está ligado ao processo.');
    }
    const semValidade = booleano(corpo.sem_validade, false);
    const dias = semValidade ? null : (inteiro(corpo.validade_dias, { campo: 'a validade', max: 3650 }) ?? VALIDADE_PADRAO_DIAS);
    const { token, hash } = novoToken(u.conta_id);
    const l = await linha(`INSERT INTO links_processo (processo_id, cliente_id, token_hash, expira_em, criado_por)
      VALUES ($1, $2, $3, CASE WHEN $4::int IS NULL THEN NULL ELSE now() + make_interval(days => $4::int) END, $5) RETURNING *`,
    [processoId, clienteId, hash, dias, u.id]);
    const rel = await gerarRelatorio(l.id, processoId, clienteId);
    await registrarAuditoria({ usuario: u, acao: 'processo.link_criar', entidade: 'processo', entidadeId: processoId, depois: { link_id: l.id, expira_em: l.expira_em }, req });
    const atual = await linha('SELECT * FROM links_processo WHERE id = $1', [l.id]);
    // o endereço completo só aparece agora (no banco fica o SHA-256): quem criou copia e manda
    return [201, { link: apresentar(atual), url: urlPublica(`/acompanhar/${token}`), token, relatorio: rel?.texto ?? null, relatorio_fonte: rel?.fonte ?? null }];
  }

  const linkId = Number(r[2]);
  const l = await linha('SELECT * FROM links_processo WHERE id = $1 AND processo_id = $2', [linkId, processoId]);
  if (!l) falha(404, 'Link não encontrado.');

  if (r[3] === 'atualizar' && m === 'POST') {
    const rel = await gerarRelatorio(l.id, processoId, l.cliente_id);
    return [200, { relatorio: rel?.texto ?? null, relatorio_fonte: rel?.fonte ?? null }];
  }
  if (!r[3] && m === 'DELETE') {
    exigirAdvogado(u);
    await query('UPDATE links_processo SET revogado_em = COALESCE(revogado_em, now()) WHERE id = $1', [linkId]);
    await registrarAuditoria({ usuario: u, acao: 'processo.link_revogar', entidade: 'processo', entidadeId: processoId, depois: { link_id: linkId }, req });
    return [200, { ok: true }];
  }
  return null;
}

// ---------- página pública (sem login) ----------
const NAO_ACHOU = 'Este link não existe mais. Peça um novo ao escritório.';

export async function rotaLinkPublico(req, caminho, { fetchFn } = {}) {
  const r = caminho.match(/^\/api\/publico\/processo\/([^/]{1,120})$/);
  if (!r || req.method !== 'GET') return null;
  if (excedeu(`link:${ipDe(req)}`, 60, 10)) falha(429, 'Muitos acessos em sequência. Tente de novo em alguns minutos.');
  const t = lerToken(r[1]);
  if (!t) falha(404, NAO_ACHOU);
  const conta = (await banco().query('SELECT id, nome FROM contas WHERE id = $1 AND ativo', [t.contaId])).rows[0];
  if (!conta) falha(404, NAO_ACHOU);
  const dados = await comConta(conta.id, async () => {
    const l = await linha('SELECT * FROM links_processo WHERE token_hash = $1', [t.hash]);
    if (!l || l.revogado_em || (l.expira_em && new Date(l.expira_em) <= new Date())) return null;
    const fatos = await fatosDoProcesso(l.processo_id);
    if (!fatos) return null;
    let texto = l.relatorio;
    let fonte = l.relatorio_fonte;
    let quando = l.relatorio_em;
    const velho = !quando || Date.now() - new Date(quando).getTime() > RELATORIO_VALE_H * 3600000;
    if (!texto || velho) {
      const rel = await gerarRelatorio(l.id, l.processo_id, l.cliente_id, { fetchFn }).catch(() => null);
      if (rel) { texto = rel.texto; fonte = rel.fonte; quando = new Date().toISOString(); }
    }
    await query('UPDATE links_processo SET acessos = acessos + 1, ultimo_acesso_em = now() WHERE id = $1', [l.id]);
    const pr = fatos.processo;
    // chave de segurança: só quando o link foi criado para um cliente e ele tem chave (golpe do falso advogado)
    const chave = l.cliente_id ? (await linha('SELECT chave_seguranca FROM clientes WHERE id = $1', [l.cliente_id]))?.chave_seguranca || null : null;
    return {
      escritorio: conta.nome,
      chave_seguranca: chave,
      processo: { numero_cnj: pr.numero_cnj, tribunal: String(pr.tribunal || '').toUpperCase() || null, classe: fatos.sigilo ? null : pr.classe, encerrado: !!pr.arquivado_em },
      relatorio: texto,
      relatorio_fonte: fonte,
      atualizado_em: quando,
      // últimos passos, já em linguagem simples (nunca o texto da publicação)
      ultimos_passos: fatos.sigilo ? [] : fatos.eventos.map((e) => ({ data: e.data, texto: e.texto })),
      expira_em: l.expira_em,
      aviso: 'Resumo informativo preparado pelo escritório. Não substitui a orientação do seu advogado.',
    };
  });
  if (!dados) falha(404, NAO_ACHOU);
  return [200, dados];
}
