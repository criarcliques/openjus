// OpenJus: assinatura da agenda em outros calendários (Google Agenda, iPhone, Mac, Outlook).
//
// Cada pessoa gera um link secreto. O calendário de fora lê esse link de tempos em tempos e mostra os compromissos,
// os prazos e as tarefas com data. É uma via só: o que for mudado no outro calendário não volta para o OpenJus.
// O arquivo segue o iCalendar (RFC 5545): compromisso com hora (1 h de duração), prazo e tarefa como dia inteiro.
//
// - Segredo de 192 bits no endereço; no banco só o SHA-256. Gerar outro link invalida o anterior.
// - O link vale pelo que a pessoa pode ver HOJE: usuário desativado ou sem acesso jurídico perde o conteúdo na hora.
// - com_nomes = false tira nome de cliente e número de processo dos eventos (o calendário de fora fica em outra empresa).
import { banco, comConta, linha, linhas, query } from './db.js';
import { falha, booleano, cabecalhosSeguranca } from './http.js';
import { contextoProcessos, ehJuridico, excedeu, ipDe, veTodosProcessos } from './auth.js';
import { novoToken, lerToken, urlPublica } from './openjus-comum.js';
import { registrarAuditoria } from './auditoria.js';

const ROTULO_TIPO = { atendimento: 'Atendimento', audiencia: 'Audiência', pericia: 'Perícia', outro: 'Compromisso' };
const caminhoDoFeed = (token) => `/api/publico/agenda/${token}.ics`;

// ---------- iCalendar ----------
const escapar = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const utc = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
const diaIso = (v) => (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10);
const somarDia = (iso) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
// linha com mais de 75 octetos continua na seguinte, começando com um espaço (RFC 5545, 3.1)
export function dobrar(linhaIcs) {
  const partes = [];
  let atual = '';
  let octetos = 0;
  for (const ch of linhaIcs) {
    const n = Buffer.byteLength(ch);
    if (octetos + n > (partes.length ? 74 : 75)) { partes.push(atual); atual = ''; octetos = 0; }
    atual += ch; octetos += n;
  }
  partes.push(atual);
  return partes.join('\r\n ');
}

/** eventos: [{ uid, titulo, descricao?, local?, inicio (Date) | dia ('AAAA-MM-DD'), atualizado? }] */
export function montarIcs(eventos, { nome = 'OpenJus', agora = new Date() } = {}) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OpenJus//Agenda//PT-BR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapar(nome)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const e of eventos) {
    L.push('BEGIN:VEVENT', `UID:${e.uid}@openjus`, `DTSTAMP:${utc(e.atualizado || agora)}`);
    if (e.dia) L.push(`DTSTART;VALUE=DATE:${e.dia.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${somarDia(e.dia).replace(/-/g, '')}`, 'TRANSP:TRANSPARENT');
    else L.push(`DTSTART:${utc(e.inicio)}`, `DTEND:${utc(new Date(new Date(e.inicio).getTime() + 3600000))}`);
    L.push(`SUMMARY:${escapar(e.titulo)}`);
    if (e.descricao) L.push(`DESCRIPTION:${escapar(e.descricao)}`);
    if (e.local) L.push(`LOCATION:${escapar(e.local)}`);
    if (e.cancelado) L.push('STATUS:CANCELLED');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR');
  return L.map(dobrar).join('\r\n') + '\r\n';
}

// ---------- o que entra na agenda de cada pessoa ----------
// Janela: 30 dias para trás e 1 ano para a frente. Roda dentro de comConta já com o recorte de processos da pessoa.
export async function eventosDaAgenda(u, { escopo, comNomes }) {
  const juridico = ehJuridico(u);
  const tudo = escopo === 'escritorio' && veTodosProcessos(u);
  const de = new Date(Date.now() - 30 * 86400000).toISOString();
  const ate = new Date(Date.now() + 366 * 86400000).toISOString();
  const quem = (nomeCliente, cnj) => (comNomes ? [nomeCliente, juridico ? cnj : null].filter(Boolean).join(' · ') : '');
  const eventos = [];

  const comps = await linhas(`SELECT c.id, c.tipo, c.titulo, c.inicio, c.modalidade, c.local, c.situacao, c.atualizado_em,
      COALESCE(cl.nome, ld.nome) AS cliente_nome, p.numero_cnj
    FROM compromissos c LEFT JOIN clientes cl ON cl.id = c.cliente_id LEFT JOIN leads ld ON ld.id = c.lead_id LEFT JOIN processos p ON p.id = c.processo_id
    WHERE c.inicio BETWEEN $1 AND $2 AND c.situacao <> 'cancelado' AND ($3 OR c.responsavel_id = $4 OR c.responsavel_id IS NULL)
    ORDER BY c.inicio LIMIT 1000`, [de, ate, tudo, u.id]);
  for (const c of comps) {
    const rotulo = c.titulo || ROTULO_TIPO[c.tipo] || 'Compromisso';
    const q = quem(c.cliente_nome, c.numero_cnj);
    eventos.push({ uid: `compromisso-${c.id}`, inicio: c.inicio, atualizado: c.atualizado_em,
      titulo: q ? `${rotulo}: ${comNomes ? c.cliente_nome || q : q}` : rotulo,
      descricao: [q, c.modalidade === 'online' ? 'Online' : c.modalidade === 'telefone' ? 'Por telefone' : 'Presencial', c.situacao === 'remarcar' ? 'O cliente pediu para remarcar.' : null].filter(Boolean).join('\n'),
      local: comNomes ? c.local : null });
  }

  if (juridico) {
    const prazos = await linhas(`SELECT z.id, z.descricao, z.vencimento, cl.nome AS cliente_nome, p.numero_cnj
      FROM prazos z LEFT JOIN processos p ON p.id = z.processo_id LEFT JOIN clientes cl ON cl.id = z.cliente_id
      WHERE z.situacao = 'aberto' AND z.vencimento BETWEEN $1::date AND $2::date AND ($3 OR z.responsavel_id = $4 OR z.responsavel_id IS NULL)
      ORDER BY z.vencimento LIMIT 1000`, [de, ate, tudo, u.id]);
    for (const z of prazos) {
      const q = quem(z.cliente_nome, z.numero_cnj);
      eventos.push({ uid: `prazo-${z.id}`, dia: diaIso(z.vencimento), titulo: comNomes ? `Prazo: ${z.descricao}` : 'Prazo processual', descricao: q || null });
    }
  }

  const tarefas = await linhas(`SELECT t.id, t.titulo, t.vencimento, cl.nome AS cliente_nome, p.numero_cnj
    FROM tarefas t LEFT JOIN clientes cl ON cl.id = t.cliente_id LEFT JOIN processos p ON p.id = t.processo_id
    WHERE t.situacao = 'aberta' AND t.vencimento BETWEEN $1::date AND $2::date
      AND ($3 OR t.responsavel_id = $4 OR t.revisor_id = $4 OR EXISTS (SELECT 1 FROM tarefa_interessados i WHERE i.tarefa_id = t.id AND i.usuario_id = $4))
      ${juridico ? '' : 'AND t.processo_id IS NULL'}
    ORDER BY t.vencimento LIMIT 1000`, [de, ate, tudo, u.id]);
  for (const t of tarefas) {
    const q = quem(t.cliente_nome, t.numero_cnj);
    eventos.push({ uid: `tarefa-${t.id}`, dia: diaIso(t.vencimento), titulo: comNomes ? `Tarefa: ${t.titulo}` : 'Tarefa', descricao: q || null });
  }
  return eventos;
}

// ---------- rotas com login ----------
const apresentar = (a, token) => (a ? {
  ativo: true, escopo: a.escopo, com_nomes: a.com_nomes, criado_em: a.criado_em, acessos: a.acessos, ultimo_acesso_em: a.ultimo_acesso_em,
  // o endereço completo só existe na resposta de quem acabou de gerar: o banco guarda o hash
  url: token ? urlPublica(caminhoDoFeed(token)) : null,
} : { ativo: false });

export async function rotasAgendaIcs(req, caminho, corpo, u) {
  if (caminho !== '/api/agenda/assinatura') return null;
  const m = req.method;
  if (m === 'GET') return [200, { assinatura: apresentar(await linha('SELECT * FROM agenda_assinaturas WHERE usuario_id = $1', [u.id])), pode_escritorio: veTodosProcessos(u) }];
  if (m === 'POST') {
    const escopo = corpo.escopo === 'escritorio' ? 'escritorio' : 'minha';
    if (escopo === 'escritorio' && !veTodosProcessos(u)) falha(403, 'Seu acesso mostra só a sua agenda.');
    const comNomes = booleano(corpo.com_nomes, true);
    const { token, hash } = novoToken(u.conta_id);
    const a = await linha(`INSERT INTO agenda_assinaturas (usuario_id, token_hash, escopo, com_nomes) VALUES ($1, $2, $3, $4)
      ON CONFLICT (conta_id, usuario_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, escopo = EXCLUDED.escopo, com_nomes = EXCLUDED.com_nomes,
        criado_em = now(), acessos = 0, ultimo_acesso_em = NULL
      RETURNING *`, [u.id, hash, escopo, comNomes]);
    await registrarAuditoria({ usuario: u, acao: 'agenda.assinatura_gerar', entidade: 'usuario', entidadeId: u.id, depois: { escopo, com_nomes: comNomes }, req });
    return [201, { assinatura: apresentar(a, token) }];
  }
  if (m === 'DELETE') {
    await query('DELETE FROM agenda_assinaturas WHERE usuario_id = $1', [u.id]);
    await registrarAuditoria({ usuario: u, acao: 'agenda.assinatura_revogar', entidade: 'usuario', entidadeId: u.id, req });
    return [200, { assinatura: apresentar(null) }];
  }
  return null;
}

// ---------- endereço público (sem login): o calendário de fora só sabe fazer GET ----------
/** responde direto em res; devolve true se a rota é deste módulo */
export async function rotaAgendaPublica(req, res, caminho) {
  const r = /^\/api\/publico\/agenda\/([^/]{1,120})\.ics$/.exec(caminho);
  if (!r) return false;
  const nao = (status, texto) => { res.writeHead(status, { ...cabecalhosSeguranca(), 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(texto); return true; };
  if (req.method !== 'GET' && req.method !== 'HEAD') return nao(405, 'Método não permitido.');
  if (excedeu(`agenda:${ipDe(req)}`, 120, 10)) return nao(429, 'Muitos acessos em sequência.');
  const t = lerToken(r[1]);
  const conta = t && (await banco().query('SELECT id, nome FROM contas WHERE id = $1 AND ativo', [t.contaId])).rows[0];
  if (!conta) return nao(404, 'Este link de agenda não existe mais.');
  // 1º passo, como rotina do servidor: acha a assinatura e a pessoa
  const achado = await comConta(conta.id, async () => {
    const a = await linha('SELECT * FROM agenda_assinaturas WHERE token_hash = $1', [t.hash]);
    if (!a) return null;
    const u = await linha('SELECT id, conta_id, nome, papel, ativo, acesso_processos FROM usuarios WHERE id = $1', [a.usuario_id]);
    if (!u || !u.ativo) return null;
    await query('UPDATE agenda_assinaturas SET acessos = acessos + 1, ultimo_acesso_em = now() WHERE id = $1', [a.id]);
    return { a, u };
  });
  if (!achado) return nao(404, 'Este link de agenda não existe mais.');
  // 2º passo, com o recorte de processos da pessoa (a RLS esconde o que ela não pode ver)
  const { a, u } = achado;
  const ics = await comConta(conta.id, async () => {
    const eventos = await eventosDaAgenda(u, { escopo: a.escopo, comNomes: a.com_nomes });
    return montarIcs(eventos, { nome: a.escopo === 'escritorio' && veTodosProcessos(u) ? `OpenJus: ${conta.nome}` : `OpenJus: ${u.nome}` });
  }, contextoProcessos(u));
  const buf = Buffer.from(ics, 'utf8');
  res.writeHead(200, { ...cabecalhosSeguranca(), 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="openjus.ics"',
    'Cache-Control': 'private, max-age=300', 'Content-Length': buf.length });
  res.end(req.method === 'HEAD' ? undefined : buf);
  return true;
}
