// OpenJus: assinatura eletrônica integrada. O escritório envia um PDF (contrato de honorários, procuração, acordo),
// cada signatário recebe um link único, confere o documento, informa nome e CPF, desenha ou digita a assinatura e
// aceita. Quando o último assina, o sistema gera o PDF final com a página "Registro de assinaturas" e o guarda no
// cofre de documentos como assinado (imutável, migracoes/026).
//
// Evidências guardadas de cada assinatura: nome e CPF informados, data e hora, IP, navegador, hash SHA-256 do
// documento apresentado, imagem da assinatura e, se o signatário permitir, a localização. A trilha de eventos é
// somente inclusão (migracoes/058). É assinatura eletrônica nos termos da MP 2.200-2/2001, art. 10, § 2º, e da Lei
// 14.063/2020: vale entre as partes que a aceitam. Não é assinatura com certificado ICP-Brasil.
import { comConta, banco, linha, linhas, query, transacao } from './db.js';
import { falha, texto, inteiro, booleano } from './http.js';
import { exigirJuridico, excedeu, ipDe } from './auth.js';
import { cpfValido } from './sigilo.js';
import { registrarAuditoria } from './auditoria.js';
import { novoToken, lerToken, urlPublica } from './openjus-comum.js';
import { guardarArquivo, lerArquivo, ehPdf, sha256 } from './arquivos.js';

const LIMITE_PDF = 5 * 1024 * 1024;
const MAX_SIGNATARIOS = 12;
const soDigitos = (s) => String(s || '').replace(/\D/g, '');
const agenteDe = (req) => String(req.headers['user-agent'] || '').slice(0, 300);

async function evento(envelopeId, tipo, { signatarioId = null, req = null, detalhe = {} } = {}) {
  await query(`INSERT INTO assinatura_eventos (envelope_id, signatario_id, tipo, ip, agente, detalhe) VALUES ($1, $2, $3, $4, $5, $6)`,
    [envelopeId, signatarioId, tipo, req ? ipDe(req).slice(0, 60) : null, req ? agenteDe(req) : null, JSON.stringify(detalhe)]);
}

const apresentarSignatario = (s) => ({
  id: s.id, nome: s.nome, email: s.email, telefone: s.telefone, cpf: s.cpf, papel: s.papel, ordem: s.ordem, situacao: s.situacao,
  visualizado_em: s.visualizado_em, assinado_em: s.assinado_em, recusa_motivo: s.recusa_motivo,
});

async function detalhe(id) {
  const e = await linha(`SELECT e.*, d.nome_arquivo, c.nome AS cliente_nome, p.numero_cnj, us.nome AS criado_por_nome
    FROM assinatura_envelopes e JOIN documentos_arquivos d ON d.id = e.documento_id
    LEFT JOIN clientes c ON c.id = e.cliente_id LEFT JOIN processos p ON p.id = e.processo_id LEFT JOIN usuarios us ON us.id = e.criado_por
    WHERE e.id = $1`, [id]);
  if (!e) return null;
  const signatarios = (await linhas('SELECT * FROM assinatura_signatarios WHERE envelope_id = $1 ORDER BY ordem, id', [id])).map(apresentarSignatario);
  return { ...e, signatarios };
}

function lerSignatarios(lista) {
  if (!Array.isArray(lista) || !lista.length) falha(400, 'Informe ao menos uma pessoa para assinar.');
  if (lista.length > MAX_SIGNATARIOS) falha(400, `No máximo ${MAX_SIGNATARIOS} signatários por documento.`);
  return lista.map((s, i) => {
    const cpf = soDigitos(s?.cpf);
    if (cpf && !cpfValido(cpf)) falha(400, `CPF inválido para ${s?.nome || `o signatário ${i + 1}`}.`);
    return {
      nome: texto(s?.nome, { campo: 'o nome do signatário', max: 160, obrigatorio: true }),
      email: texto(s?.email, { campo: 'o e-mail', max: 200 }),
      telefone: texto(s?.telefone, { campo: 'o telefone', max: 30 }),
      cpf: cpf || null,
      papel: texto(s?.papel, { campo: 'o papel', max: 60 }) || 'Signatário',
      ordem: i + 1,
    };
  });
}

export async function rotasAssinaturas(req, caminho, corpo, u, params) {
  const m = req.method;
  let r;
  if (!caminho.startsWith('/api/assinaturas')) return null;
  exigirJuridico(u);

  if (caminho === '/api/assinaturas' && m === 'GET') {
    const sit = params.get('situacao');
    const vals = [];
    let onde = '';
    if (['aguardando', 'concluido', 'cancelado', 'recusado'].includes(sit)) { vals.push(sit); onde = 'WHERE e.situacao = $1'; }
    const envelopes = await linhas(`SELECT e.id, e.titulo, e.situacao, e.criado_em, e.concluido_em, e.cliente_id, c.nome AS cliente_nome, e.processo_id,
        p.numero_cnj, e.documento_id, e.documento_final_id,
        (SELECT count(*) FROM assinatura_signatarios s WHERE s.envelope_id = e.id)::int AS total,
        (SELECT count(*) FROM assinatura_signatarios s WHERE s.envelope_id = e.id AND s.situacao = 'assinado')::int AS assinaram
      FROM assinatura_envelopes e LEFT JOIN clientes c ON c.id = e.cliente_id LEFT JOIN processos p ON p.id = e.processo_id
      ${onde} ORDER BY e.criado_em DESC LIMIT 200`, vals);
    return [200, { envelopes }];
  }

  if (caminho === '/api/assinaturas' && m === 'POST') {
    const titulo = texto(corpo.titulo, { campo: 'o título', max: 200, obrigatorio: true });
    const mensagem = texto(corpo.mensagem, { campo: 'a mensagem', max: 1000 });
    const clienteId = inteiro(corpo.cliente_id, { campo: 'cliente' });
    const processoId = inteiro(corpo.processo_id, { campo: 'processo' });
    if (clienteId && !(await linha('SELECT 1 FROM clientes WHERE id = $1', [clienteId]))) falha(400, 'Cliente não encontrado.');
    if (processoId && !(await linha('SELECT 1 FROM processos WHERE id = $1', [processoId]))) falha(400, 'Processo não encontrado.');
    const signatarios = lerSignatarios(corpo.signatarios);

    // documento: um que já está no cofre, ou um PDF enviado agora
    let doc;
    let buf;
    const docId = inteiro(corpo.documento_id, { campo: 'documento' });
    if (docId) {
      const a = await lerArquivo(docId);
      if (!a) falha(404, 'Documento não encontrado.');
      ({ doc, buf } = a);
    } else {
      const b64 = String(corpo.arquivo?.base64 || '').replace(/^data:[^;]+;base64,/, '');
      if (!b64) falha(400, 'Envie o PDF ou escolha um documento do cofre.');
      buf = Buffer.from(b64, 'base64');
      if (!buf.length || buf.length > LIMITE_PDF) falha(400, 'O PDF precisa ter até 5 MB.');
    }
    if (!ehPdf(buf)) falha(400, 'Só é possível assinar arquivos PDF.');

    const criado = await transacao(async () => {
      if (!doc) {
        doc = await guardarArquivo({ buf, titulo, nomeArquivo: corpo.arquivo?.nome || `${titulo}.pdf`, mime: 'application/pdf', clienteId, processoId, criadoPor: u.id,
          observacoes: 'Enviado para assinatura eletrônica.' });
      }
      const e = await linha(`INSERT INTO assinatura_envelopes (titulo, mensagem, documento_id, sha256, cliente_id, processo_id, em_ordem, criado_por)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`, [titulo, mensagem, doc.id, sha256(buf), clienteId ?? doc.cliente_id ?? null, processoId ?? doc.processo_id ?? null, booleano(corpo.em_ordem, false), u.id]);
      const links = [];
      for (const s of signatarios) {
        const { token, hash } = novoToken(u.conta_id);
        const g = await linha(`INSERT INTO assinatura_signatarios (envelope_id, nome, email, telefone, cpf, papel, ordem, token_hash)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`, [e.id, s.nome, s.email, s.telefone, s.cpf, s.papel, s.ordem, hash]);
        links.push({ signatario_id: g.id, nome: s.nome, telefone: s.telefone, url: urlPublica(`/assinar/${token}`), token });
      }
      await evento(e.id, 'criado', { req, detalhe: { por: u.id, sha256: e.sha256, signatarios: signatarios.length } });
      return { e, links };
    });
    await registrarAuditoria({ usuario: u, acao: 'assinatura.criar', entidade: 'assinatura', entidadeId: criado.e.id, depois: { documento_id: doc.id, sha256: criado.e.sha256, signatarios: signatarios.length }, req });
    // os links completos só aparecem agora (no banco fica o SHA-256 de cada um)
    return [201, { envelope: await detalhe(criado.e.id), links: criado.links }];
  }

  if ((r = caminho.match(/^\/api\/assinaturas\/(\d+)(?:\/(cancelar)|\/signatarios\/(\d+)\/novo-link)?$/))) {
    const id = Number(r[1]);
    const e = await detalhe(id);
    if (!e) falha(404, 'Envelope não encontrado.');
    if (!r[2] && !r[3] && m === 'GET') {
      const eventos = await linhas(`SELECT ev.id, ev.tipo, ev.criado_em, ev.ip, ev.signatario_id, s.nome AS signatario_nome
        FROM assinatura_eventos ev LEFT JOIN assinatura_signatarios s ON s.id = ev.signatario_id WHERE ev.envelope_id = $1 ORDER BY ev.id`, [id]);
      return [200, { envelope: e, eventos }];
    }
    if (r[2] === 'cancelar' && m === 'POST') {
      if (e.situacao !== 'aguardando') falha(409, 'Só dá para cancelar um envelope que ainda aguarda assinaturas.');
      await query(`UPDATE assinatura_envelopes SET situacao = 'cancelado' WHERE id = $1`, [id]);
      await evento(id, 'cancelado', { req, detalhe: { por: u.id } });
      return [200, { envelope: await detalhe(id) }];
    }
    if (r[3] && m === 'POST') {
      if (e.situacao !== 'aguardando') falha(409, 'Este envelope não aguarda mais assinaturas.');
      const s = await linha('SELECT id, nome, telefone, situacao FROM assinatura_signatarios WHERE id = $1 AND envelope_id = $2', [Number(r[3]), id]);
      if (!s) falha(404, 'Signatário não encontrado.');
      if (s.situacao !== 'pendente') falha(409, 'Esta pessoa já respondeu.');
      const { token, hash } = novoToken(u.conta_id);
      await query('UPDATE assinatura_signatarios SET token_hash = $2 WHERE id = $1', [s.id, hash]);
      await evento(id, 'link_renovado', { signatarioId: s.id, req, detalhe: { por: u.id } });
      return [200, { link: { signatario_id: s.id, nome: s.nome, telefone: s.telefone, url: urlPublica(`/assinar/${token}`), token } }];
    }
  }
  return null;
}

// ---------- PDF final ----------
const latin = (s) => String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
  .replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
const dataHora = (d) => `${new Date(d).toLocaleString('pt-BR', { timeZone: process.env.APP_TIMEZONE || 'America/Sao_Paulo' })} (horário de Brasília) · ${new Date(d).toISOString()}`;
const cpfFmt = (c) => (soDigitos(c).length === 11 ? soDigitos(c).replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : c || '-');

export async function montarPdfAssinado(original, envelope, signatarios) {
  let lib;
  try { lib = await import('pdf-lib'); } catch { throw Object.assign(new Error('Falta o componente de PDF no servidor (pdf-lib). Rode npm install na pasta api.'), { status: 503 }); }
  const { PDFDocument, StandardFonts, rgb } = lib;
  const pdf = await PDFDocument.load(original, { ignoreEncryption: true });
  const fonte = await pdf.embedFont(StandardFonts.Helvetica);
  const negrito = await pdf.embedFont(StandardFonts.HelveticaBold);
  const cinza = rgb(0.38, 0.41, 0.45);
  const tinta = rgb(0.09, 0.11, 0.14);
  // rodapé discreto em cada página do documento
  const marca = latin(`Assinado eletronicamente · envelope ${envelope.id} · SHA-256 ${envelope.sha256.slice(0, 16)}...`);
  for (const pg of pdf.getPages()) pg.drawText(marca, { x: 24, y: 12, size: 6.5, font: fonte, color: cinza });

  const L = 595.28; const A = 841.89; const M = 48;
  let pg = pdf.addPage([L, A]);
  let y = A - M;
  const linhaTxt = (t, { f = fonte, s = 9.5, cor = tinta, salto = 14 } = {}) => {
    if (y < M + 30) { pg = pdf.addPage([L, A]); y = A - M; }
    pg.drawText(latin(t).slice(0, 118), { x: M, y, size: s, font: f, color: cor });
    y -= salto;
  };
  linhaTxt('Registro de assinaturas', { f: negrito, s: 16, salto: 22 });
  linhaTxt(envelope.titulo, { f: negrito, s: 11, salto: 16 });
  linhaTxt(`Envelope ${envelope.id} · criado em ${dataHora(envelope.criado_em)}`, { cor: cinza });
  linhaTxt(`SHA-256 do documento original: ${envelope.sha256}`, { cor: cinza, s: 8.5 });
  linhaTxt(`Concluído em ${dataHora(new Date())}`, { cor: cinza, salto: 22 });
  for (const s of signatarios) {
    if (y < M + 130) { pg = pdf.addPage([L, A]); y = A - M; }
    pg.drawLine({ start: { x: M, y: y + 6 }, end: { x: L - M, y: y + 6 }, thickness: 0.6, color: rgb(0.85, 0.85, 0.84) });
    y -= 8;
    linhaTxt(`${s.nome_informado || s.nome} · ${s.papel}`, { f: negrito, s: 11, salto: 15 });
    linhaTxt(`CPF informado: ${cpfFmt(s.cpf_informado)}${s.email ? ` · ${s.email}` : ''}${s.telefone ? ` · ${s.telefone}` : ''}`);
    linhaTxt(`Assinou em ${dataHora(s.assinado_em)}`);
    linhaTxt(`IP ${s.ip || '-'} · ${String(s.agente || '-').slice(0, 90)}`, { cor: cinza, s: 8.5 });
    if (s.geo?.lat != null) linhaTxt(`Localização informada pelo navegador: ${Number(s.geo.lat).toFixed(5)}, ${Number(s.geo.lon).toFixed(5)}`, { cor: cinza, s: 8.5 });
    let desenhou = false;
    if (s.assinatura_tipo === 'desenho' && /^data:image\/png;base64,/.test(s.assinatura_img || '')) {
      try {
        const img = await pdf.embedPng(Buffer.from(s.assinatura_img.split(',')[1], 'base64'));
        const esc = Math.min(180 / img.width, 56 / img.height);
        pg.drawImage(img, { x: M, y: y - img.height * esc + 8, width: img.width * esc, height: img.height * esc });
        y -= img.height * esc + 4;
        desenhou = true;
      } catch { /* imagem inválida: cai no nome digitado */ }
    }
    if (!desenhou) {
      const obl = await pdf.embedFont(StandardFonts.HelveticaOblique);
      pg.drawText(latin(s.nome_informado || s.nome).slice(0, 60), { x: M, y: y - 14, size: 18, font: obl, color: tinta });
      y -= 30;
    }
    y -= 12;
  }
  linhaTxt('Assinatura eletrônica nos termos da MP 2.200-2/2001, art. 10, § 2º, e da Lei 14.063/2020.', { cor: cinza, s: 8 });
  linhaTxt('A integridade pode ser conferida comparando o SHA-256 acima com o do documento original guardado pelo escritório.', { cor: cinza, s: 8 });
  return Buffer.from(await pdf.save());
}

async function concluirSeTodosAssinaram(envelopeId, req) {
  const pend = await linha(`SELECT count(*)::int AS n FROM assinatura_signatarios WHERE envelope_id = $1 AND situacao <> 'assinado'`, [envelopeId]);
  if (pend.n > 0) return false;
  const e = await linha('SELECT * FROM assinatura_envelopes WHERE id = $1', [envelopeId]);
  if (e.situacao !== 'aguardando') return false;
  const a = await lerArquivo(e.documento_id);
  if (!a) throw new Error('Documento original não encontrado no armazenamento.');
  const signatarios = await linhas('SELECT * FROM assinatura_signatarios WHERE envelope_id = $1 ORDER BY ordem, id', [envelopeId]);
  const final = await montarPdfAssinado(a.buf, e, signatarios);
  const doc = await guardarArquivo({ buf: final, titulo: `${e.titulo} (assinado)`, nomeArquivo: `${e.titulo} - assinado.pdf`, mime: 'application/pdf',
    clienteId: e.cliente_id, processoId: e.processo_id, assinado: true, observacoes: `Assinado eletronicamente. Envelope ${e.id}. SHA-256 do original: ${e.sha256}.`, criadoPor: e.criado_por });
  await query(`UPDATE assinatura_envelopes SET situacao = 'concluido', concluido_em = now(), documento_final_id = $2 WHERE id = $1`, [envelopeId, doc.id]);
  await evento(envelopeId, 'concluido', { req, detalhe: { documento_final_id: doc.id, sha256_final: doc.sha256 } });
  return true;
}

// ---------- página pública de assinatura (sem login) ----------
const NAO_ACHOU = 'Este link de assinatura não é válido. Peça um novo a quem enviou o documento.';

export async function rotaAssinaturaPublica(req, caminho, corpo) {
  const r = caminho.match(/^\/api\/publico\/assinar\/([^/]{1,120})(?:\/(documento|recusar))?$/);
  if (!r) return null;
  const m = req.method;
  if (excedeu(`assinar:${ipDe(req)}`, 90, 10)) falha(429, 'Muitos acessos em sequência. Tente de novo em alguns minutos.');
  const t = lerToken(r[1]);
  if (!t) falha(404, NAO_ACHOU);
  const conta = (await banco().query('SELECT id, nome FROM contas WHERE id = $1 AND ativo', [t.contaId])).rows[0];
  if (!conta) falha(404, NAO_ACHOU);

  return comConta(conta.id, async () => {
    const s = await linha('SELECT * FROM assinatura_signatarios WHERE token_hash = $1', [t.hash]);
    if (!s) falha(404, NAO_ACHOU);
    const e = await linha('SELECT * FROM assinatura_envelopes WHERE id = $1', [s.envelope_id]);
    const todos = await linhas('SELECT id, nome, papel, ordem, situacao FROM assinatura_signatarios WHERE envelope_id = $1 ORDER BY ordem, id', [e.id]);
    const antesPendente = e.em_ordem && todos.some((o) => o.ordem < s.ordem && o.situacao !== 'assinado');
    const podeAssinar = e.situacao === 'aguardando' && s.situacao === 'pendente' && !antesPendente;

    if (!r[2] && m === 'GET') {
      if (!s.visualizado_em) {
        await query('UPDATE assinatura_signatarios SET visualizado_em = now() WHERE id = $1', [s.id]);
        await evento(e.id, 'visualizado', { signatarioId: s.id, req });
      }
      return [200, {
        escritorio: conta.nome, titulo: e.titulo, mensagem: e.mensagem, situacao: e.situacao, sha256: e.sha256,
        signatario: { nome: s.nome, papel: s.papel, situacao: s.situacao, assinado_em: s.assinado_em, exige_cpf: true },
        pode_assinar: podeAssinar,
        aguardando_outros: antesPendente,
        pessoas: todos.map((o) => ({ nome: o.nome, papel: o.papel, situacao: o.situacao, voce: o.id === s.id })),
      }];
    }

    if (r[2] === 'documento' && m === 'GET') {
      if (e.situacao === 'cancelado') falha(410, 'Este envio foi cancelado.');
      // depois de concluído, o signatário baixa a via assinada
      const a = await lerArquivo(e.situacao === 'concluido' && e.documento_final_id ? e.documento_final_id : e.documento_id);
      if (!a) falha(404, 'Documento não encontrado.');
      return [200, { nome: a.doc.nome_arquivo, mime: 'application/pdf', base64: a.buf.toString('base64'), assinado: e.situacao === 'concluido' }];
    }

    if (r[2] === 'recusar' && m === 'POST') {
      if (!podeAssinar) falha(409, 'Este documento não aguarda mais a sua resposta.');
      const motivo = texto(corpo.motivo, { campo: 'o motivo', max: 500 });
      await transacao(async () => {
        await query(`UPDATE assinatura_signatarios SET situacao = 'recusado', recusa_motivo = $2, ip = $3, agente = $4 WHERE id = $1`, [s.id, motivo, ipDe(req).slice(0, 60), agenteDe(req)]);
        await query(`UPDATE assinatura_envelopes SET situacao = 'recusado' WHERE id = $1`, [e.id]);
        await evento(e.id, 'recusado', { signatarioId: s.id, req, detalhe: { motivo } });
      });
      return [200, { ok: true, situacao: 'recusado' }];
    }

    if (!r[2] && m === 'POST') {
      if (!podeAssinar) falha(409, antesPendente ? 'Ainda falta outra pessoa assinar antes de você.' : 'Este documento não aguarda mais a sua assinatura.');
      if (corpo.aceite !== true) falha(400, 'Marque que leu e concorda com o documento para assinar.');
      const nome = texto(corpo.nome, { campo: 'seu nome completo', max: 160, obrigatorio: true });
      if (nome.trim().split(/\s+/).length < 2) falha(400, 'Informe seu nome completo.');
      const cpf = soDigitos(corpo.cpf);
      if (!cpfValido(cpf)) falha(400, 'CPF inválido.');
      // quando o escritório informou o CPF de quem deve assinar, tem de ser o mesmo
      if (s.cpf && soDigitos(s.cpf) !== cpf) {
        await evento(e.id, 'cpf_divergente', { signatarioId: s.id, req });
        falha(403, 'O CPF informado não confere com o da pessoa indicada para assinar.');
      }
      const tipo = corpo.assinatura?.tipo === 'desenho' ? 'desenho' : 'digitada';
      let img = null;
      if (tipo === 'desenho') {
        img = String(corpo.assinatura?.imagem || '');
        if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(img) || img.length > 180000) falha(400, 'A imagem da assinatura não é válida. Desenhe de novo.');
        const b = Buffer.from(img.split(',')[1], 'base64');
        if (b.length < 200 || b[0] !== 0x89 || b[1] !== 0x50) falha(400, 'A imagem da assinatura não é válida. Desenhe de novo.');
      }
      const g = corpo.geo;
      const geo = g && Number.isFinite(Number(g.lat)) && Number.isFinite(Number(g.lon)) && Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180
        ? { lat: Number(g.lat), lon: Number(g.lon), precisao_m: Number.isFinite(Number(g.precisao_m)) ? Math.round(Number(g.precisao_m)) : null } : null;
      // o hash que o signatário viu precisa ser o do documento guardado (o documento não mudou no meio)
      if (corpo.sha256 && corpo.sha256 !== e.sha256) falha(409, 'O documento mudou. Recarregue a página.');
      const concluiu = await transacao(async () => {
        const ok = await linha(`UPDATE assinatura_signatarios SET situacao = 'assinado', assinado_em = now(), nome_informado = $2, cpf_informado = $3,
            assinatura_tipo = $4, assinatura_img = $5, ip = $6, agente = $7, geo = $8
          WHERE id = $1 AND situacao = 'pendente' RETURNING id`, [s.id, nome, cpf, tipo, img, ipDe(req).slice(0, 60), agenteDe(req), geo ? JSON.stringify(geo) : null]);
        if (!ok) falha(409, 'Esta assinatura já foi registrada.');
        await evento(e.id, 'assinado', { signatarioId: s.id, req, detalhe: { tipo, sha256: e.sha256, geo: !!geo } });
        return concluirSeTodosAssinaram(e.id, req);
      });
      return [200, { ok: true, situacao: 'assinado', concluido: concluiu }];
    }
    return null;
  });
}
