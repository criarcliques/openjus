// Rotas do editor de peças: peças, versões, modelos, preferências de formatação e .docx.
// Só a equipe jurídica (advogados e estagiários). Peça de processo que a pessoa não vê também some (RLS, migração 020).
import { carregarContexto } from './doc/contexto.js';
import { gerarPdf, ErroPdf } from './doc/pdf.js';
import { guardarArquivo } from './arquivos.js';
import { registrarAuditoria } from './auditoria.js';
import { valoresPorChave } from './doc/variaveis.js';
import { linha, linhas, query } from './db.js';
import { falha, texto, inteiro, opcao } from './http.js';
import { exigirJuridico, exigirDono, excedeu } from './auth.js';
import { validarDoc, camposPendentes, preencherCampos, gerarDocx, mesclarConfig, validarConfig, CONFIG_PADRAO, FONTES } from './pecas-doc.js';
import { MODELOS_PADRAO } from './pecas-modelos.js';
import { importarArquivo } from './pecas-importar.js';

const nomeDeArquivo = (titulo) => titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'peca';

// resposta em arquivo (o servidor envia os bytes em vez de JSON)
export const ARQUIVO = Symbol.for('rito.arquivo');
const arquivo = (nome, tipo, dados) => ({ [ARQUIVO]: true, nome, tipo, dados });

const TIPOS = ['inicial', 'contestacao', 'recurso', 'manifestacao', 'procuracao', 'contrato', 'peticao', 'outro'];
const SITUACOES = ['rascunho', 'revisao', 'pronta', 'protocolada', 'arquivada'];
const INTERVALO_VERSAO_MIN = 5; // guarda uma versão a cada 5 min de edição (ou quando outra pessoa edita)

export const lerConfigPecas = async () => mesclarConfig((await linha('SELECT dados FROM pecas_config'))?.dados || {});

// valores dos campos {{...}} a partir do escritório, de quem está escrevendo, do cliente e do processo. O catálogo e as
// regras (qualificação, concordância de gênero, formatos) estão em src/doc/variaveis.js; daqui saem as chaves novas
// (cliente_nome) e as antigas com ponto (cliente.nome), para os modelos já gravados continuarem valendo.
export async function valoresDosCampos(u, { processoId, clienteId } = {}) {
  return valoresPorChave(await carregarContexto(u, { processoId, clienteId }));
}

async function exigirVinculos(processoId, clienteId) {
  if (processoId && !(await linha('SELECT 1 FROM processos WHERE id = $1', [processoId]))) falha(400, 'Processo não encontrado.');
  if (clienteId && !(await linha('SELECT 1 FROM clientes WHERE id = $1', [clienteId]))) falha(400, 'Cliente não encontrado.');
}

const SELECT_PECA = `SELECT pc.*, p.numero_cnj, c.nome AS cliente_nome, ua.nome AS atualizado_por_nome
  FROM pecas pc LEFT JOIN processos p ON p.id = pc.processo_id LEFT JOIN clientes c ON c.id = pc.cliente_id
  LEFT JOIN usuarios ua ON ua.id = pc.atualizado_por`;
const resumo = ({ conteudo, ...r }) => r;

async function modeloPorId(id) {
  if (String(id).startsWith('padrao:')) {
    const m = MODELOS_PADRAO.find((x) => x.id === id);
    if (!m) falha(400, 'Modelo não encontrado.');
    return { ...m, modelo_id: null };
  }
  const n = inteiro(id, { campo: 'modelo', obrigatorio: true });
  const m = await linha('SELECT * FROM pecas_modelos WHERE id = $1', [n]);
  if (!m) falha(400, 'Modelo não encontrado.');
  return { ...m, modelo_id: m.id };
}

// salva o conteúdo novo; guarda a versão anterior no histórico quando faz sentido
async function salvar(peca, novo, u) {
  const ultima = await linha('SELECT autor_id, criado_em FROM pecas_versoes WHERE peca_id = $1 ORDER BY versao DESC LIMIT 1', [peca.id]);
  const guardar = !ultima || ultima.autor_id !== u.id || Date.now() - new Date(ultima.criado_em).getTime() > INTERVALO_VERSAO_MIN * 60000 || novo.forcarVersao;
  if (guardar) {
    await query(`INSERT INTO pecas_versoes (peca_id, versao, titulo, conteudo, autor_id) VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (peca_id, versao) DO NOTHING`, [peca.id, peca.versao, peca.titulo, JSON.stringify(peca.conteudo), peca.atualizado_por || peca.criado_por]);
  }
  return linha(`UPDATE pecas SET titulo = $2, conteudo = $3, situacao = $4, versao = versao + 1, atualizado_por = $5, atualizado_em = now()
    WHERE id = $1 AND versao = $6 RETURNING *`,
  [peca.id, novo.titulo ?? peca.titulo, JSON.stringify(novo.conteudo ?? peca.conteudo), novo.situacao ?? peca.situacao, u.id, peca.versao]);
}

export async function rotasPecas(req, caminho, corpo, u, params) {
  if (!caminho.startsWith('/api/pecas')) return null;
  exigirJuridico(u);
  const m = req.method;
  let r;

  // ---------- preferências de formatação ----------
  if (caminho === '/api/pecas/config') {
    if (m === 'GET') return [200, { config: await lerConfigPecas(), padrao: CONFIG_PADRAO, fontes: FONTES }];
    if (m === 'PUT') {
      exigirDono(u);
      const novo = validarConfig(corpo, await lerConfigPecas());
      await query(`INSERT INTO pecas_config (dados) VALUES ($1) ON CONFLICT (conta_id) DO UPDATE SET dados = EXCLUDED.dados, atualizado_em = now()`, [JSON.stringify(novo)]);
      return [200, { config: novo }];
    }
  }

  // ---------- modelos ----------
  if (caminho === '/api/pecas/modelos' && m === 'GET') {
    const proprios = await linhas('SELECT id, nome, tipo, descricao, criado_em FROM pecas_modelos ORDER BY nome');
    return [200, { modelos: [...MODELOS_PADRAO.map(({ conteudo, ...x }) => ({ ...x, padrao: true })), ...proprios.map((x) => ({ ...x, padrao: false }))] }];
  }
  if (caminho === '/api/pecas/modelos' && m === 'POST') {
    // modelo do escritório: a partir de uma peça (de_peca) ou de um conteúdo
    const nome = texto(corpo.nome, { campo: 'o nome', max: 120, obrigatorio: true });
    let conteudo;
    if (corpo.de_peca !== undefined) {
      const pc = await linha('SELECT conteudo FROM pecas WHERE id = $1', [inteiro(corpo.de_peca, { campo: 'peça', obrigatorio: true })]);
      if (!pc) falha(404, 'Peça não encontrada.');
      conteudo = pc.conteudo;
    } else conteudo = validarDoc(corpo.conteudo);
    const novo = await linha(`INSERT INTO pecas_modelos (nome, tipo, descricao, conteudo, criado_por) VALUES ($1, $2, $3, $4, $5) RETURNING id, nome, tipo, descricao`,
      [nome, opcao(corpo.tipo, TIPOS, { campo: 'tipo', padrao: 'peticao' }), texto(corpo.descricao, { campo: 'descrição', max: 300 }), JSON.stringify(conteudo), u.id]);
    return [201, { modelo: novo }];
  }
  // subir um modelo do escritório: .docx (Word), .txt ou .md → documento do editor. Com so_previa, só mostra o resultado.
  if (caminho === '/api/pecas/modelos/importar' && m === 'POST') {
    const nomeArquivo = texto(corpo.nome_arquivo, { campo: 'o nome do arquivo', max: 200, obrigatorio: true });
    const b64 = typeof corpo.conteudo_base64 === 'string' ? corpo.conteudo_base64.replace(/^data:[^,]*,/, '').replace(/\s+/g, '') : '';
    if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) falha(400, 'Envie o arquivo em conteudo_base64.');
    const imp = importarArquivo(Buffer.from(b64, 'base64'), nomeArquivo, { converter: corpo.converter_marcadores !== false });
    const previa = { campos: imp.campos, trocas: imp.trocas, avisos: imp.avisos, resumo: imp.resumo };
    if (corpo.so_previa === true) return [200, { ...previa, conteudo: imp.conteudo }];
    const nome = texto(corpo.nome, { campo: 'o nome', max: 120 }) || nomeArquivo.replace(/\.[a-z0-9]+$/i, '').slice(0, 120);
    const novo = await linha(`INSERT INTO pecas_modelos (nome, tipo, descricao, conteudo, criado_por) VALUES ($1, $2, $3, $4, $5) RETURNING id, nome, tipo, descricao, criado_em`,
      [nome, opcao(corpo.tipo, TIPOS, { campo: 'tipo', padrao: 'peticao' }), texto(corpo.descricao, { campo: 'descrição', max: 300 }) || `Importado de ${nomeArquivo}`, JSON.stringify(imp.conteudo), u.id]);
    return [201, { modelo: { ...novo, padrao: false }, ...previa }];
  }
  // ver um modelo (padrão ou do escritório) e trocar nome/descrição/tipo ou o conteúdo (a partir de uma peça)
  if ((r = caminho.match(/^\/api\/pecas\/modelos\/(padrao:[a-z_]+|\d+)$/)) && m === 'GET') {
    const mod = await modeloPorId(r[1]);
    if (!mod) falha(404, 'Modelo não encontrado.');
    return [200, { modelo: { id: r[1], nome: mod.nome, tipo: mod.tipo, descricao: mod.descricao ?? null, padrao: r[1].startsWith('padrao:'), conteudo: mod.conteudo } }];
  }
  if ((r = caminho.match(/^\/api\/pecas\/modelos\/(\d+)$/)) && m === 'PUT') {
    const atual = await linha('SELECT id FROM pecas_modelos WHERE id = $1', [Number(r[1])]);
    if (!atual) falha(404, 'Modelo não encontrado.');
    const sets = [], vals = [];
    if (corpo.nome !== undefined) { sets.push('nome'); vals.push(texto(corpo.nome, { campo: 'o nome', max: 120, obrigatorio: true })); }
    if (corpo.descricao !== undefined) { sets.push('descricao'); vals.push(texto(corpo.descricao, { campo: 'descrição', max: 300 })); }
    if (corpo.tipo !== undefined) { sets.push('tipo'); vals.push(opcao(corpo.tipo, TIPOS, { campo: 'tipo' })); }
    if (corpo.de_peca !== undefined) {
      const pc = await linha('SELECT conteudo FROM pecas WHERE id = $1', [inteiro(corpo.de_peca, { campo: 'peça', obrigatorio: true })]);
      if (!pc) falha(404, 'Peça não encontrada.');
      sets.push('conteudo'); vals.push(JSON.stringify(pc.conteudo));
    }
    if (!sets.length) falha(400, 'Nada para mudar.');
    const mod = await linha(`UPDATE pecas_modelos SET ${sets.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING id, nome, tipo, descricao`, [Number(r[1]), ...vals]);
    return [200, { modelo: { ...mod, padrao: false } }];
  }
  if ((r = caminho.match(/^\/api\/pecas\/modelos\/(\d+)$/)) && m === 'DELETE') {
    const x = await linha('DELETE FROM pecas_modelos WHERE id = $1 RETURNING id', [Number(r[1])]);
    if (!x) falha(404, 'Modelo não encontrado.');
    return [200, { ok: true }];
  }

  // ---------- peças ----------
  if (caminho === '/api/pecas' && m === 'GET') {
    const proc = inteiro(params.get('processo'), { campo: 'processo' });
    const cli = inteiro(params.get('cliente'), { campo: 'cliente' });
    const arquivadas = params.get('arquivadas') === '1';
    const lista = await linhas(`${SELECT_PECA} WHERE ($1::int IS NULL OR pc.processo_id = $1) AND ($2::int IS NULL OR pc.cliente_id = $2)
      AND ($3::boolean OR pc.situacao <> 'arquivada') ORDER BY pc.atualizado_em DESC LIMIT 300`, [proc, cli, arquivadas]);
    return [200, { pecas: lista.map(resumo) }];
  }
  if (caminho === '/api/pecas' && m === 'POST') {
    const processoId = inteiro(corpo.processo_id, { campo: 'processo' });
    const clienteId = inteiro(corpo.cliente_id, { campo: 'cliente' });
    await exigirVinculos(processoId, clienteId);
    const modelo = corpo.modelo ? await modeloPorId(corpo.modelo) : { nome: 'Peça em branco', tipo: 'peticao', conteudo: { versao: 1, blocos: [{ t: 'p', c: [] }] }, modelo_id: null };
    const conteudo = preencherCampos(validarDoc(modelo.conteudo), await valoresDosCampos(u, { processoId, clienteId }));
    const pc = await linha(`INSERT INTO pecas (titulo, tipo, processo_id, cliente_id, modelo_id, conteudo, criado_por, atualizado_por)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
    [texto(corpo.titulo, { campo: 'o título', max: 200 }) || modelo.nome, opcao(corpo.tipo, TIPOS, { campo: 'tipo', padrao: modelo.tipo }),
      processoId, clienteId, modelo.modelo_id, JSON.stringify(conteudo), u.id]);
    const nova = await linha(`${SELECT_PECA} WHERE pc.id = $1`, [pc.id]);
    return [201, { peca: nova, pendentes: camposPendentes(nova.conteudo) }];
  }

  if ((r = caminho.match(/^\/api\/pecas\/(\d+)(?:\/(docx|pdf|pdf-para-documentos|versoes|restaurar|preencher))?(?:\/(\d+))?$/))) {
    const id = Number(r[1]);
    const peca = await linha(`${SELECT_PECA} WHERE pc.id = $1`, [id]);
    if (!peca) falha(404, 'Peça não encontrada.');
    const sub = r[2];

    if (!sub && m === 'GET') return [200, { peca, pendentes: camposPendentes(peca.conteudo), config: await lerConfigPecas() }];

    if (!sub && m === 'PUT') {
      // salvar: exige a versão que a pessoa abriu (se alguém salvou no meio, devolve 409 com a versão atual)
      const versao = inteiro(corpo.versao, { campo: 'versão', obrigatorio: true });
      if (versao !== peca.versao) falha(409, 'Esta peça foi alterada por outra pessoa. Recarregue para ver a versão atual.', { versao_atual: peca.versao, atualizado_por: peca.atualizado_por_nome });
      const novo = {
        titulo: corpo.titulo !== undefined ? texto(corpo.titulo, { campo: 'o título', max: 200, obrigatorio: true }) : undefined,
        conteudo: corpo.conteudo !== undefined ? validarDoc(corpo.conteudo) : undefined,
        situacao: corpo.situacao !== undefined ? opcao(corpo.situacao, SITUACOES, { campo: 'situação' }) : undefined,
      };
      const salva = await salvar(peca, novo, u);
      if (!salva) falha(409, 'Esta peça foi alterada por outra pessoa. Recarregue para ver a versão atual.');
      return [200, { peca: resumo(salva), versao: salva.versao, pendentes: camposPendentes(salva.conteudo) }];
    }
    if (!sub && m === 'DELETE') {
      await query(`UPDATE pecas SET situacao = 'arquivada', atualizado_por = $2, atualizado_em = now() WHERE id = $1`, [id, u.id]);
      return [200, { ok: true, arquivada: true }];
    }

    if (sub === 'docx' && m === 'GET') {
      const buf = gerarDocx(peca.conteudo, await lerConfigPecas(), { titulo: peca.titulo, autor: peca.atualizado_por_nome || 'Rito' });
      const nome = `${nomeDeArquivo(peca.titulo)}.docx`;
      return [200, arquivo(nome, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buf)];
    }

    // PDF gerado no servidor, do mesmo conteúdo do .docx (src/doc/pdf.js). Campo {{...}} sem valor segura o PDF: sairia
    // impresso como se fosse dado. A pessoa pode mandar gerar assim mesmo (?forcar=1), e isso fica na auditoria.
    if ((sub === 'pdf' && m === 'GET') || (sub === 'pdf-para-documentos' && m === 'POST')) {
      const pendentes = camposPendentes(peca.conteudo);
      const forcar = params?.get('forcar') === '1' || corpo?.forcar === true;
      // gerar PDF ocupa o processador do servidor e a versão GET não passa pelo limite geral de escrita
      if (excedeu(`pdf:${u.conta_id}:${u.id}`, 30, 1)) falha(429, 'Muitos PDFs em sequência. Espere um minuto.');
      if (pendentes.length && !forcar) falha(409, `Faltam ${pendentes.length === 1 ? 'um campo' : `${pendentes.length} campos`} para preencher antes do PDF.`, { pendentes });
      let pdf;
      try {
        pdf = await gerarPdf(peca.conteudo, { config: await lerConfigPecas(), titulo: peca.titulo, autor: (await linha('SELECT nome FROM contas WHERE id = conta_atual()'))?.nome || 'OpenJus' });
      } catch (e) { if (e instanceof ErroPdf) falha(e.status, e.message); throw e; }
      if (pendentes.length) await registrarAuditoria({ usuario: u, acao: 'documento.pdf_com_pendencias', entidade: 'peca', entidadeId: id, depois: { campos: pendentes.length }, req });
      const nome = `${nomeDeArquivo(peca.titulo)}.pdf`;
      if (sub === 'pdf') return [200, arquivo(nome, 'application/pdf', Buffer.from(pdf.bytes))];
      // guarda o PDF nos documentos do cliente (é dele que sai o envelope de assinatura)
      const guardado = await guardarArquivo({ buf: Buffer.from(pdf.bytes), titulo: peca.titulo, nomeArquivo: nome, mime: 'application/pdf', clienteId: peca.cliente_id, processoId: peca.processo_id, criadoPor: u.id });
      await registrarAuditoria({ usuario: u, acao: 'documento.pdf_guardar', entidade: 'peca', entidadeId: id, depois: { documento_id: guardado.id, paginas: pdf.paginas }, req });
      return [201, { documento_id: guardado.id, paginas: pdf.paginas, avisos: pdf.avisos }];
    }

    if (sub === 'versoes' && m === 'GET') {
      if (r[3]) {
        const v = await linha('SELECT versao, titulo, conteudo, criado_em FROM pecas_versoes WHERE peca_id = $1 AND versao = $2', [id, Number(r[3])]);
        if (!v) falha(404, 'Versão não encontrada.');
        return [200, { versao: v }];
      }
      return [200, { atual: peca.versao, versoes: await linhas(`SELECT v.versao, v.titulo, v.criado_em, u2.nome AS autor FROM pecas_versoes v
        LEFT JOIN usuarios u2 ON u2.id = v.autor_id WHERE v.peca_id = $1 ORDER BY v.versao DESC LIMIT 200`, [id]) }];
    }
    if (sub === 'restaurar' && m === 'POST') {
      const alvo = await linha('SELECT titulo, conteudo FROM pecas_versoes WHERE peca_id = $1 AND versao = $2', [id, inteiro(corpo.versao, { campo: 'versão', obrigatorio: true })]);
      if (!alvo) falha(404, 'Versão não encontrada.');
      if (inteiro(corpo.versao_atual, { campo: 'versão atual', obrigatorio: true }) !== peca.versao) falha(409, 'Esta peça mudou. Recarregue antes de restaurar.', { versao_atual: peca.versao });
      const salva = await salvar(peca, { titulo: alvo.titulo, conteudo: alvo.conteudo, forcarVersao: true }, u);
      // salvar() devolve null quando outra pessoa salvou entre a leitura e a gravação
      if (!salva) falha(409, 'Esta peça mudou. Recarregue antes de restaurar.');
      return [200, { peca: salva, versao: salva.versao }];
    }
    // preencher de novo os campos {{...}} com os dados atuais (ex.: o processo foi sincronizado e agora tem a vara)
    if (sub === 'preencher' && m === 'POST') {
      if (inteiro(corpo.versao, { campo: 'versão', obrigatorio: true }) !== peca.versao) falha(409, 'Esta peça mudou. Recarregue antes de preencher.', { versao_atual: peca.versao });
      const conteudo = preencherCampos(peca.conteudo, await valoresDosCampos(u, { processoId: peca.processo_id, clienteId: peca.cliente_id }));
      const salva = await salvar(peca, { conteudo }, u);
      if (!salva) falha(409, 'Esta peça mudou. Recarregue antes de preencher.');
      return [200, { peca: salva, versao: salva.versao, pendentes: camposPendentes(salva.conteudo) }];
    }
  }
  return null;
}
