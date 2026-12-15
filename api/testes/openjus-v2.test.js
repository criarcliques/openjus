// Testes do OpenJus v2: Bom dia do escritório, funil de leads em quadro, importador de planilha, detector de
// precatório/RPV e previsão de caixa. Inclui isolamento entre escritórios.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
let pglite, socket, servidor, base, docsDir, db;

async function req(metodo, caminho, { corpo, cookie } = {}) {
  const res = await fetch(`${base}${caminho}`, {
    method: metodo,
    headers: { ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
  });
  const setCookie = res.headers.get('set-cookie');
  const dados = (res.headers.get('content-type') || '').includes('application/json') ? await res.json().catch(() => null) : null;
  return { status: res.status, dados, cookie: setCookie ? setCookie.split(';')[0] : cookie };
}

before(async () => {
  docsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openjus-v2-test-'));
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE rito_app NOLOGIN');
  socket = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await socket.start();
  const porta = socket.server?.address?.().port ?? Number(socket.getServerConn().split(':').pop());
  Object.assign(process.env, {
    CADASTRO_ABERTO: '1',
    DATABASE_URL: `postgres://postgres@127.0.0.1:${porta}/postgres?sslmode=disable`,
    DB_PAPEL: 'rito_app', PG_MAX_CONEXOES: '1', DOCS_PASTA: docsDir, MONITOR: '0', WHATSAPP_PROVEDOR: 'simulador', IA_PROVEDOR: 'nenhum',
    RITO_CHAVE_SEGREDOS: 'chave-de-teste-com-mais-de-dezesseis-caracteres', RITO_URL_PUBLICA: 'https://openjus.exemplo.test',
  });
  db = await import('../src/db.js');
  db.abrirBanco();
  const { migrar } = await import('../src/migrar.js');
  await migrar(path.join(AQUI, '..', 'migracoes'));
  const { criarServidor } = await import('../server.js');
  servidor = criarServidor();
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((ok) => servidor?.close(ok));
  await db?.fecharBanco?.();
  await socket?.stop();
  await pglite?.close();
  if (docsDir) await fs.rm(docsDir, { recursive: true, force: true });
});

let A, B, contaA, donoA;
async function escritorios() {
  if (A) return;
  const a = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Alfa', nome: 'Marina Alfa', email: 'marina@alfa.test', senha: 'SenhaForte123', oab: '000001/SP' } });
  assert.equal(a.status, 201);
  A = a.cookie; contaA = a.dados.conta.id; donoA = a.dados.usuario.id;
  const b = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Beta', nome: 'Carlos Beta', email: 'carlos@beta.test', senha: 'SenhaForte123' } });
  assert.equal(b.status, 201);
  B = b.cookie;
}


const b64 = (s) => Buffer.from(s).toString('base64');

test('Funil de leads: colunas, mover, motivo de perda e fechamento', async () => {
  await escritorios();
  const l1 = (await req('POST', '/api/leads', { cookie: A, corpo: { nome: 'Lead Um', telefone: '11999990001' } })).dados.lead;
  const l2 = (await req('POST', '/api/leads', { cookie: A, corpo: { nome: 'Lead Dois', email: 'dois@exemplo.test' } })).dados.lead;
  let f = await req('GET', '/api/funil', { cookie: A });
  assert.equal(f.status, 200);
  assert.deepEqual(f.dados.colunas.map((c) => c.id), ['novo', 'triagem', 'qualificado', 'reuniao', 'equipe', 'cliente', 'perdido']);
  assert.equal(f.dados.colunas[0].leads.length, 2);

  let m = await req('POST', `/api/leads/${l1.id}/funil`, { cookie: A, corpo: { etapa: 'reuniao' } });
  assert.equal(m.status, 200);
  assert.equal(m.dados.lead.funil, 'reuniao');
  assert.equal(m.dados.lead.situacao, 'em_atendimento');
  // perder exige motivo
  m = await req('POST', `/api/leads/${l2.id}/funil`, { cookie: A, corpo: { etapa: 'perdido' } });
  assert.equal(m.status, 400);
  m = await req('POST', `/api/leads/${l2.id}/funil`, { cookie: A, corpo: { etapa: 'perdido', motivo_perda: 'Preço' } });
  assert.equal(m.dados.lead.motivo_perda, 'Preço');
  assert.equal(m.dados.lead.situacao, 'arquivado');
  // fechar sem cliente pede a conversão (que cria o cliente)
  m = await req('POST', `/api/leads/${l1.id}/funil`, { cookie: A, corpo: { etapa: 'cliente' } });
  assert.equal(m.status, 409);
  f = await req('GET', '/api/funil', { cookie: A });
  assert.equal(f.dados.resumo.perdidos, 1);
  assert.equal(f.dados.motivos_perda[0].motivo, 'Preço');
  // voltar do perdido limpa o motivo
  m = await req('POST', `/api/leads/${l2.id}/funil`, { cookie: A, corpo: { etapa: 'triagem' } });
  assert.equal(m.dados.lead.motivo_perda, null);
  // ordem dentro da coluna
  await req('POST', `/api/leads/${l1.id}/funil`, { cookie: A, corpo: { etapa: 'triagem', antes_de: l2.id } });
  f = await req('GET', '/api/funil', { cookie: A });
  assert.deepEqual(f.dados.colunas[1].leads.map((x) => x.id), [l1.id, l2.id]);
  await req('PUT', `/api/leads/${l1.id}/valor`, { cookie: A, corpo: { valor_estimado_centavos: 500000 } });
  // outro escritório não vê nem move
  assert.equal((await req('GET', '/api/funil', { cookie: B })).dados.colunas.flatMap((c) => c.leads).length, 0);
  assert.equal((await req('POST', `/api/leads/${l1.id}/funil`, { cookie: B, corpo: { etapa: 'reuniao' } })).status, 404);
});

test('Importador: CSV e XLSX de clientes, processos e honorários', async () => {
  await escritorios();
  const { lerCsv, lerValor, lerData, lerDocumento, mapear, lerXlsx } = await import('../src/importador.js');
  assert.deepEqual(lerCsv('a;b\n"x;1";"diz ""oi"""\n\n'), [['a', 'b'], ['x;1', 'diz "oi"']]);
  assert.equal(lerValor('R$ 1.234,56'), 123456);
  assert.equal(lerValor('1234.5'), 123450);
  assert.equal(lerValor('2.000'), 200000);
  assert.equal(lerData('05/03/2027'), '2027-03-05');
  assert.deepEqual(lerDocumento('529.982.247-25'), { doc: '52998224725', tipo: 'PF' });
  assert.equal(lerDocumento('111.111.111-11').erro, 'CPF inválido');
  assert.deepEqual(mapear(['Nome do Cliente', 'CPF/CNPJ', 'Celular', 'E-mail'], 'clientes'), { nome: 0, cpf_cnpj: 1, telefone: 2, email: 3 });

  const csv = 'Nome;CPF/CNPJ;Celular;E-mail\nJoana Importada;529.982.247-25;(11) 98888-0001;joana@exemplo.test\nSem Documento;;;\n;;;\nCPF Ruim;123.456.789-00;;\n';
  const an = await req('POST', '/api/importar/analisar', { cookie: A, corpo: { tipo: 'clientes', arquivo: { nome: 'clientes.csv', base64: b64(csv) } } });
  assert.equal(an.status, 200, JSON.stringify(an.dados));
  assert.equal(an.dados.validas, 2);
  assert.equal(an.dados.total_erros, 1);
  const ex = await req('POST', '/api/importar/executar', { cookie: A, corpo: { tipo: 'clientes', arquivo: { nome: 'clientes.csv', base64: b64(csv) } } });
  assert.equal(ex.dados.criados, 2);
  // de novo: nada duplica
  const ex2 = await req('POST', '/api/importar/executar', { cookie: A, corpo: { tipo: 'clientes', arquivo: { nome: 'clientes.csv', base64: b64(csv) } } });
  assert.equal(ex2.dados.criados, 0);
  assert.equal(ex2.dados.ignorados, 2);

  // processos: liga ao cliente pelo CPF e cria o que não existe; número inválido vira erro da linha
  const procs = 'Número do processo,Cliente,CPF,Polo\n0000832-35.2018.4.01.3202,Joana Importada,52998224725,Autor\n0000000-00.0000.0.00.0000,Fulano,,Réu\n';
  const ep = await req('POST', '/api/importar/executar', { cookie: A, corpo: { tipo: 'processos', arquivo: { nome: 'p.csv', base64: b64(procs) } } });
  assert.equal(ep.status, 200, JSON.stringify(ep.dados));
  assert.equal(ep.dados.criados, 1);
  assert.equal(ep.dados.total_erros, 1);
  const vinc = await db.comConta(contaA, () => db.linha(`SELECT c.nome, pc.polo FROM processo_clientes pc JOIN clientes c ON c.id = pc.cliente_id JOIN processos p ON p.id = pc.processo_id WHERE p.numero_limpo = '00008323520184013202'`));
  assert.deepEqual(vinc, { nome: 'Joana Importada', polo: 'ativo' });

  // honorários
  const hon = 'Cliente;Processo;Descrição;Tipo;Valor;Parcelas;Êxito;Vencimento\nJoana Importada;0000832-35.2018.4.01.3202;Contrato inicial;Parcelado;R$ 6.000,00;3;;10/01/2030\nJoana Importada;;Êxito previdenciário;Êxito;;;30%;\nCliente Novo;;Consulta;;;;;\n';
  const eh = await req('POST', '/api/importar/executar', { cookie: A, corpo: { tipo: 'honorarios', arquivo: { nome: 'h.csv', base64: b64(hon) } } });
  assert.equal(eh.status, 200, JSON.stringify(eh.dados));
  assert.equal(eh.dados.criados, 2);
  assert.equal(eh.dados.total_erros, 1);
  const hs = await db.comConta(contaA, () => db.linhas('SELECT modalidade, valor_total_centavos::int AS v, parcelas, percentual_exito::float AS pe, processo_id FROM honorarios ORDER BY id'));
  assert.equal(hs[0].modalidade, 'parcelado'); assert.equal(hs[0].v, 600000); assert.equal(hs[0].parcelas, 3); assert.ok(hs[0].processo_id);
  assert.equal(hs[1].modalidade, 'exito'); assert.equal(hs[1].pe, 30);

  // XLSX montado na hora (zip sem compressão), com texto compartilhado
  const xlsx = zipSimples({
    'xl/workbook.xml': '<workbook><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Nome</t></si><si><t>CNPJ</t></si><si><t>Empresa &amp; Filhos Ltda</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>11222333000181</v></c></row></sheetData></worksheet>',
  });
  assert.deepEqual(lerXlsx(xlsx), [['Nome', 'CNPJ'], ['Empresa & Filhos Ltda', '11222333000181']]);
  const ex3 = await req('POST', '/api/importar/executar', { cookie: A, corpo: { tipo: 'clientes', arquivo: { nome: 'c.xlsx', base64: xlsx.toString('base64') } } });
  assert.equal(ex3.dados.criados, 1);
  assert.equal((await db.comConta(contaA, () => db.linha(`SELECT tipo_pessoa FROM clientes WHERE cpf_cnpj = '11222333000181'`))).tipo_pessoa, 'PJ');
  const hist = await req('GET', '/api/importar', { cookie: A });
  assert.ok(hist.dados.historico.length >= 5);
  assert.equal((await req('GET', '/api/importar', { cookie: B })).dados.historico.length, 0);
});

// zip mínimo (método 0, sem compressão) para montar um .xlsx no teste
function zipSimples(arquivos) {
  const partes = [], central = [];
  let pos = 0;
  for (const [nome, txt] of Object.entries(arquivos)) {
    const n = Buffer.from(nome), d = Buffer.from(txt);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(pos, 42);
    partes.push(h, n, d); central.push(c, n); pos += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(central);
  const fim = Buffer.alloc(22); fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(central.length / 2, 8); fim.writeUInt16LE(central.length / 2, 10); fim.writeUInt32LE(cd.length, 12); fim.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, cd, fim]);
}

test('Detector de precatório e RPV: selo pelas movimentações, classe e partes', async () => {
  await escritorios();
  const { lerRequisitorio, ehEntePublico, avaliarProcesso } = await import('../src/credito-judicial.js');
  assert.equal(lerRequisitorio([{ nome: 'Expedição de precatório', data_hora: '2026-03-01T12:00:00Z' }]).tipo, 'precatorio');
  assert.equal(lerRequisitorio([{ nome: 'Expedida Requisição de Pequeno Valor', data_hora: '2026-03-01T12:00:00Z' }]).tipo, 'rpv');
  assert.equal(lerRequisitorio([{ nome: 'Expedição de documento', complementos: [{ nome: 'tipo_de_documento', descricao: 'Ofício Requisitório' }], data_hora: '2026-03-01T12:00:00Z' }]).tipo, 'rpv');
  assert.equal(lerRequisitorio([{ nome: 'Expedição de carta precatória', data_hora: '2026-03-01T12:00:00Z' }]), null);
  assert.equal(lerRequisitorio([{ nome: 'Cancelamento de precatório', data_hora: '2026-04-01T12:00:00Z' }, { nome: 'Expedição de precatório', data_hora: '2026-03-01T12:00:00Z' }]), null);
  assert.equal(lerRequisitorio([{ nome: 'Juntada de petição', data_hora: '2026-03-01T12:00:00Z' }]), null);
  assert.ok(ehEntePublico('INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS'));
  assert.ok(ehEntePublico('Município de Recife'));
  assert.ok(!ehEntePublico('Banco Exemplo S.A.'));

  const novo = async (numero) => (await db.comConta(contaA, () => db.linha(`INSERT INTO processos (numero_cnj, numero_limpo, tribunal, segmento, monitorar) VALUES ($1, $2, 'TRF1', 4, false) RETURNING id`, [numero, numero.replace(/\D/g, '')]))).id;
  const mov = (pid, nome, quando) => db.comConta(contaA, () => db.query(`INSERT INTO movimentacoes (processo_id, data_hora, nome, impressao) VALUES ($1, $2, $3, md5(random()::text))`, [pid, quando, nome]));
  const p1 = await novo('1000001-11.2020.4.01.3400');
  await mov(p1, 'Trânsito em julgado', '2025-01-10T12:00:00Z');
  await mov(p1, 'Expedição de precatório', '2026-02-10T12:00:00Z');
  const p2 = await novo('1000002-93.2020.4.01.3400');
  await db.comConta(contaA, () => db.query(`UPDATE processos SET classe = 'Cumprimento de Sentença contra a Fazenda Pública' WHERE id = $1`, [p2]));
  const p3 = await novo('1000003-78.2020.4.01.3400');
  await mov(p3, 'Conclusos para despacho', '2026-02-10T12:00:00Z');
  await db.comConta(contaA, () => db.query(`INSERT INTO processo_partes (processo_id, polo, nome, tipo_pessoa) VALUES ($1, 'PA', 'Banco Exemplo S.A.', 'juridica')`, [p3]));

  const r = await req('GET', '/api/credito-judicial', { cookie: A });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  const por = Object.fromEntries(r.dados.processos.map((p) => [p.id, p]));
  assert.equal(por[p1].requisitorio, 'precatorio');
  assert.equal(String(por[p1].requisitorio_em).slice(0, 10), '2026-02-10');
  assert.match(por[p1].credito_base, /Expedição de precatório/);
  assert.equal(por[p2].requisitorio, null);
  assert.ok(por[p2].fase_execucao && por[p2].ente_publico);
  assert.equal(por[p3], undefined);
  assert.equal(r.dados.totais.precatorios, 1);
  assert.equal(r.dados.totais.em_execucao, 1);
  assert.equal((await req('GET', '/api/credito-judicial?tipo=rpv', { cookie: A })).dados.processos.length, 0);
  // requisitório cancelado depois: o selo sai
  await mov(p1, 'Cancelamento de precatório', '2026-05-01T12:00:00Z');
  assert.equal((await db.comConta(contaA, () => avaliarProcesso(p1))).requisitorio, null);
  assert.equal((await req('GET', '/api/credito-judicial', { cookie: B })).dados.processos.length, 0);
});

test('Previsão de caixa: parcelas por mês, êxito esperado e alerta de mês negativo', async () => {
  await escritorios();
  const { parcelasAbertas, montarPrevisao } = await import('../src/previsao-caixa.js');
  assert.deepEqual(parcelasAbertas({ modalidade: 'parcelado', valor_total_centavos: 100000, parcelas: 3, vencimento: '2027-01-31' }, 40000),
    [{ parcela: 2, de: 3, vencimento: '2027-02-28', valor_centavos: 26666 }, { parcela: 3, de: 3, vencimento: '2027-03-31', valor_centavos: 33334 }]);

  const cli = await db.comConta(contaA, () => db.linha(`INSERT INTO clientes (nome) VALUES ('Cliente Caixa') RETURNING id`));
  const proc = await db.comConta(contaA, () => db.linha(`INSERT INTO processos (numero_cnj, numero_limpo, tribunal, segmento, monitorar, valor_causa) VALUES ('2000001-10.2021.4.01.3400', '20000011020214013400', 'TRF1', 4, false, 100000) RETURNING id`));
  await db.comConta(contaA, () => db.query(`UPDATE honorarios SET situacao = 'cancelado'`)); // limpa o que o teste do importador deixou
  const agora = new Date('2027-01-15T15:00:00Z');
  const h = (corpo) => req('POST', '/api/honorarios', { cookie: A, corpo: { cliente_id: cli.id, ...corpo } });
  let x = await h({ descricao: 'Parcelado', modalidade: 'parcelado', valor_total_centavos: 300000, parcelas: 3, vencimento: '2027-01-20' });
  assert.equal(x.status, 201, JSON.stringify(x.dados));
  await h({ descricao: 'Atrasado', modalidade: 'fixo', valor_total_centavos: 50000, vencimento: '2026-12-01' });
  x = await h({ descricao: 'Êxito', modalidade: 'exito', valor_total_centavos: 0, percentual_exito: 30, processo_id: proc.id });
  const exitoId = x.dados.honorario.id;

  let p = await db.comConta(contaA, () => montarPrevisao({ meses: 3, agora }));
  assert.deepEqual(p.meses.map((m) => m.mes), ['2027-01', '2027-02', '2027-03']);
  assert.deepEqual(p.meses.map((m) => m.firme_centavos), [100000, 100000, 100000]);
  assert.equal(p.atrasado.total_centavos, 50000);
  assert.equal(p.sem_data.itens.length, 1); // êxito sem previsão não entra em mês nenhum
  assert.equal(p.sem_data.itens[0].valor_centavos, 3000000); // 30% de R$ 100.000,00
  assert.equal(p.totais.meses_em_alerta, 0); // sem custo fixo informado não há alerta

  const pr = await req('PUT', `/api/honorarios/${exitoId}/previsao`, { cookie: A, corpo: { previsao_exito: '2027-03-10', chance_exito: 50 } });
  assert.equal(pr.status, 200, JSON.stringify(pr.dados));
  const cf = await req('PUT', '/api/previsao-caixa/config', { cookie: A, corpo: { custo_fixo_mensal_centavos: 150000 } });
  assert.equal(cf.status, 200);
  p = await db.comConta(contaA, () => montarPrevisao({ meses: 3, agora }));
  assert.equal(p.meses[2].exito_centavos, 1500000);
  assert.equal(p.meses[0].saldo_centavos, -50000);
  assert.ok(p.meses.every((m) => m.alerta)); // o êxito é expectativa: não cobre o custo fixo
  const api = await req('GET', '/api/previsao-caixa?meses=6', { cookie: A });
  assert.equal(api.status, 200);
  assert.equal(api.dados.meses.length, 6);
  assert.equal((await req('GET', '/api/previsao-caixa', { cookie: B })).dados.totais.firme_centavos, 0);
});

test('Bom dia do escritório: texto, janela de envio e um envio por dia', async () => {
  await escritorios();
  const { montarBomDia, naJanela, rodadaBomDia } = await import('../src/bom-dia.js');
  // segunda-feira, 7h30 em São Paulo
  const agora = new Date('2027-01-18T10:30:00Z');
  assert.equal(naJanela({ ligado: true, hora: 7, dias_uteis: true }, agora, 'America/Sao_Paulo'), true);
  assert.equal(naJanela({ ligado: false, hora: 7, dias_uteis: true }, agora, 'America/Sao_Paulo'), false);
  assert.equal(naJanela({ ligado: true, hora: 7, dias_uteis: true }, new Date('2027-01-18T08:30:00Z'), 'America/Sao_Paulo'), false); // 5h30
  assert.equal(naJanela({ ligado: true, hora: 7, dias_uteis: true }, new Date('2027-01-17T10:30:00Z'), 'America/Sao_Paulo'), false); // domingo
  assert.equal(naJanela({ ligado: true, hora: 7, dias_uteis: false }, new Date('2027-01-17T10:30:00Z'), 'America/Sao_Paulo'), true);

  await db.comConta(contaA, async () => {
    await db.query(`UPDATE tarefas SET situacao = 'concluida'`);
    await db.query(`UPDATE prazos SET situacao = 'cumprido' WHERE situacao = 'aberto'`).catch(() => {});
    await db.query(`INSERT INTO prazos (descricao, vencimento, responsavel_id) VALUES ('Contestação', '2027-01-18', $1), ('Réplica', '2027-01-12', $1)`, [donoA]);
    await db.query(`INSERT INTO tarefas (titulo, vencimento, responsavel_id) VALUES ('Protocolar procuração', '2027-01-15', $1)`, [donoA]);
    await db.query(`INSERT INTO compromissos (tipo, titulo, inicio, responsavel_id) VALUES ('audiencia', 'Instrução', '2027-01-18T17:00:00Z', $1)`, [donoA]);
  });
  const u = { id: donoA, conta_id: contaA, papel: 'dono', nome: 'Marina Alfa' };
  const r = await db.comConta(contaA, () => montarBomDia(u, { agora }));
  assert.match(r.texto, /^Bom dia, Marina\./);
  assert.match(r.texto, /Vencem hoje \(1\):\n- Contestação/);
  assert.match(r.texto, /Prazos atrasados \(1\):\n- Réplica \(venceu em 12\/01\)/);
  assert.match(r.texto, /14:00 Audiência: Instrução/);
  assert.match(r.texto, /Tarefas para hoje ou atrasadas \(1\)/);
  assert.equal(r.resumo.vencem_hoje, 1);
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(r.texto));

  // desligado: a rodada não manda nada
  const enviados = [];
  const enviarFn = async (conta, jid, texto) => { enviados.push({ conta, jid, texto }); };
  assert.equal(await db.foraDoContexto(() => rodadaBomDia({ agora, enviarFn })), 0);
  // sem telefone no cadastro: liga, mas não há para quem mandar
  let c = await req('PUT', '/api/bom-dia/config', { cookie: A, corpo: { ligado: true, hora: 7 } });
  assert.equal(c.status, 200, JSON.stringify(c.dados));
  assert.equal(await db.foraDoContexto(() => rodadaBomDia({ agora, enviarFn })), 0);
  await db.comConta(contaA, () => db.query(`UPDATE usuarios SET telefone = '11988887777' WHERE id = $1`, [donoA]));
  assert.equal(await db.foraDoContexto(() => rodadaBomDia({ agora, enviarFn })), 1);
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].conta, contaA);
  assert.match(enviados[0].jid, /5511988887777/);
  // segunda rodada no mesmo dia: não repete
  assert.equal(await db.foraDoContexto(() => rodadaBomDia({ agora: new Date('2027-01-18T10:40:00Z'), enviarFn })), 0);
  assert.equal(enviados.length, 1);
  // no dia seguinte, manda de novo; quem saiu da lista não recebe
  await req('PUT', '/api/bom-dia/eu', { cookie: A, corpo: { receber: false } });
  assert.equal(await db.foraDoContexto(() => rodadaBomDia({ agora: new Date('2027-01-19T10:30:00Z'), enviarFn })), 0);
  const tela = await req('GET', '/api/bom-dia', { cookie: A });
  assert.equal(tela.status, 200, JSON.stringify(tela.dados));
  assert.equal(tela.dados.config.ligado, true);
  assert.equal(tela.dados.eu.receber, false);
  assert.equal(tela.dados.ultimos.length, 1);
  assert.equal(typeof tela.dados.previa, 'string');
  // só o dono liga para o escritório; o outro escritório segue desligado
  const telaB = await req('GET', '/api/bom-dia', { cookie: B });
  assert.equal(telaB.dados.config.ligado, false);
  // a equipe listada é só a do próprio escritório (a tabela de usuários não tem RLS: a consulta precisa filtrar)
  assert.deepEqual(telaB.dados.equipe.map((p) => p.nome), ['Carlos Beta']);
  assert.deepEqual(tela.dados.equipe.map((p) => p.nome), ['Marina Alfa']);
  // com o escritório B desligado e o A ligado, ninguém de B recebe o resumo de A, mesmo com celular cadastrado
  await db.foraDoContexto(() => db.banco().query(`UPDATE usuarios SET telefone = '21977776666', bom_dia = true`));
  enviados.length = 0;
  assert.equal(await db.foraDoContexto(() => rodadaBomDia({ agora: new Date('2027-01-20T10:30:00Z'), enviarFn })), 1);
  assert.deepEqual(enviados.map((e) => e.conta), [contaA]);
  assert.match(enviados[0].texto, /^Bom dia, Marina\./);
});

// ---------- cadastro do cliente: dados de repasse (banco e PIX) e chave de segurança ----------
test('Cliente: dados de repasse só advogado altera, PIX é conferido e a troca vai para a auditoria', async () => {
  await escritorios();
  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Helena Repasse' } })).dados.cliente;
  let r = await req('PATCH', `/api/clientes/${cli.id}`, { cookie: A, corpo: { banco: 'Banco do Brasil', agencia: '1234-5', conta_bancaria: '98765-0', conta_tipo: 'corrente', pix_tipo: 'telefone', pix_chave: '(81) 99999-0000' } });
  assert.equal(r.status, 200);
  assert.equal(r.dados.cliente.pix_chave, '+5581999990000');
  assert.equal(r.dados.cliente.repasse_atualizado_por > 0, true);
  // chave PIX que não bate com o tipo
  assert.equal((await req('PATCH', `/api/clientes/${cli.id}`, { cookie: A, corpo: { pix_tipo: 'cpf', pix_chave: '111.111.111-11' } })).status, 400);
  assert.equal((await req('PATCH', `/api/clientes/${cli.id}`, { cookie: A, corpo: { pix_tipo: 'aleatoria', pix_chave: 'abc' } })).status, 400);
  assert.equal((await req('PATCH', `/api/clientes/${cli.id}`, { cookie: A, corpo: { conta_tipo: 'investimento' } })).status, 400);
  // apagar a chave PIX
  r = await req('PATCH', `/api/clientes/${cli.id}`, { cookie: A, corpo: { pix_chave: null } });
  assert.equal(r.dados.cliente.pix_chave, null);
  assert.equal(r.dados.cliente.pix_tipo, null);

  // secretaria edita o cadastro, mas não troca a conta de repasse
  const sec = await req('POST', '/api/equipe', { cookie: A, corpo: { nome: 'Sara Secretaria', email: 'sara.repasse@alfa.test', papel: 'secretaria' } });
  assert.equal(sec.status, 201, JSON.stringify(sec.dados));
  const S = (await req('POST', '/api/auth/entrar', { corpo: { email: 'sara.repasse@alfa.test', senha: sec.dados.senha_provisoria } })).cookie;
  assert.equal((await req('PATCH', `/api/clientes/${cli.id}`, { cookie: S, corpo: { telefone: '(81) 3333-0000' } })).status, 200);
  assert.equal((await req('PATCH', `/api/clientes/${cli.id}`, { cookie: S, corpo: { banco: 'Banco do Golpista', conta_bancaria: '1-1' } })).status, 403);
  // mandar de volta o mesmo valor não é troca: a secretaria salva o formulário inteiro sem erro
  assert.equal((await req('PATCH', `/api/clientes/${cli.id}`, { cookie: S, corpo: { nome: 'Helena Repasse', banco: 'Banco do Brasil' } })).status, 200);
  assert.equal((await req('POST', `/api/clientes/${cli.id}/chave-seguranca`, { cookie: S, corpo: {} })).status, 403);

  // a auditoria registra quais campos mudaram, sem os números
  const aud = await req('GET', '/api/auditoria?entidade=cliente&limite=100', { cookie: A });
  assert.equal(aud.status, 200);
  const linhaAud = JSON.stringify(aud.dados);
  assert.match(linhaAud, /cliente\.repasse_alterar/);
  assert.doesNotMatch(linhaAud, /98765-0/);

  // outro escritório não enxerga nem altera
  assert.equal((await req('PATCH', `/api/clientes/${cli.id}`, { cookie: B, corpo: { banco: 'X' } })).status, 404);
  assert.equal((await req('POST', `/api/clientes/${cli.id}/chave-seguranca`, { cookie: B, corpo: {} })).status, 404);
});

test('Cliente: chave de segurança é gerada, trocada, apagada e aparece no link do processo', async () => {
  await escritorios();
  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Otávio Chave' } })).dados.cliente;
  assert.equal(cli.chave_seguranca, null);
  const g1 = await req('POST', `/api/clientes/${cli.id}/chave-seguranca`, { cookie: A, corpo: {} });
  assert.equal(g1.status, 200);
  assert.match(g1.dados.cliente.chave_seguranca, /^[a-z]+-[a-z]+-[a-z]+-\d{2}$/);
  const g2 = await req('POST', `/api/clientes/${cli.id}/chave-seguranca`, { cookie: A, corpo: {} });
  assert.notEqual(g2.dados.cliente.chave_seguranca, g1.dados.cliente.chave_seguranca);

  const proc = await req('POST', '/api/processos', { cookie: A, corpo: { numero_cnj: '0000404-34.2022.8.17.0001', cliente_ids: [cli.id] } });
  assert.equal(proc.status, 201, JSON.stringify(proc.dados));
  const pid = proc.dados.processo.id;
  const comCliente = await req('POST', `/api/processos/${pid}/links`, { cookie: A, corpo: { cliente_id: cli.id } });
  const semCliente = await req('POST', `/api/processos/${pid}/links`, { cookie: A, corpo: {} });
  assert.equal((await req('GET', `/api/publico/processo/${comCliente.dados.token}`)).dados.chave_seguranca, g2.dados.cliente.chave_seguranca);
  // link sem cliente definido não mostra a chave de ninguém
  assert.equal((await req('GET', `/api/publico/processo/${semCliente.dados.token}`)).dados.chave_seguranca, null);

  assert.equal((await req('DELETE', `/api/clientes/${cli.id}/chave-seguranca`, { cookie: A, corpo: {} })).dados.cliente.chave_seguranca, null);
  assert.equal((await req('GET', `/api/publico/processo/${comCliente.dados.token}`)).dados.chave_seguranca, null);
});

// ---------- workflows: modelo de tarefas da rotina, com prazos contados e honorários ----------
test('Workflows: criar, editar, prévia das datas, aplicar ao cliente e isolamento', async () => {
  await escritorios();
  const corpo = {
    nome: 'Contratação de cliente', descricao: 'Do contrato ao protocolo',
    honorario_centavos: 300000, honorario_descricao: 'Honorários iniciais', honorario_parcelas: 3,
    etapas: [
      { titulo: 'Assinar contrato e procuração', dias: 0 },
      { titulo: 'Pedir documentos', dias: 2, dias_uteis: true },
      { titulo: 'Protocolar', dias: 10, dias_uteis: false },
    ],
  };
  const criado = await req('POST', '/api/workflows', { cookie: A, corpo });
  assert.equal(criado.status, 201, JSON.stringify(criado.dados));
  const w = criado.dados.workflow;
  assert.deepEqual(w.etapas.map((e) => [e.ordem, e.titulo, e.dias, e.dias_uteis]), [[1, 'Assinar contrato e procuração', 0, true], [2, 'Pedir documentos', 2, true], [3, 'Protocolar', 10, false]]);
  assert.equal(w.honorario_centavos, 300000);
  // validação
  assert.equal((await req('POST', '/api/workflows', { cookie: A, corpo: { nome: 'Vazio', etapas: [] } })).status, 400);
  assert.equal((await req('POST', '/api/workflows', { cookie: A, corpo: { etapas: [{ titulo: 'x' }] } })).status, 400);

  // prévia: início na sexta 05/06/2026. 0 dias = o próprio dia; 2 dias úteis = terça 09/06; 10 corridos = 15/06
  const previa = await req('POST', `/api/workflows/${w.id}/previa`, { cookie: A, corpo: { inicio: '2026-06-05' } });
  assert.deepEqual(previa.dados.etapas.map((e) => e.vencimento), ['2026-06-05', '2026-06-09', '2026-06-15']);

  // aplicar a um cliente: três tarefas com as datas e o contrato de honorários
  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Wanda Workflow' } })).dados.cliente;
  const ap = await req('POST', `/api/workflows/${w.id}/aplicar`, { cookie: A, corpo: { inicio: '2026-06-05', cliente_id: cli.id } });
  assert.equal(ap.status, 201, JSON.stringify(ap.dados));
  assert.deepEqual(ap.dados.tarefas.map((t) => String(t.vencimento).slice(0, 10)), ['2026-06-05', '2026-06-09', '2026-06-15']);
  assert.ok(ap.dados.honorario_id > 0);
  assert.equal(ap.dados.aviso, null);
  const ficha = await req('GET', `/api/clientes/${cli.id}`, { cookie: A });
  assert.equal(ficha.dados.tarefas.length, 3);
  const hon = await req('GET', `/api/honorarios?cliente=${cli.id}`, { cookie: A });
  assert.equal(hon.status, 200);
  assert.ok(JSON.stringify(hon.dados).includes('Honorários iniciais'));
  // sem cliente: tarefas saem, honorários não, e a resposta avisa
  const solto = await req('POST', `/api/workflows/${w.id}/aplicar`, { cookie: A, corpo: { inicio: '2026-06-05' } });
  assert.equal(solto.dados.honorario_id, null);
  assert.match(solto.dados.aviso, /escolha um cliente/);
  // cliente de outro escritório não serve
  const cliB = (await req('POST', '/api/clientes', { cookie: B, corpo: { nome: 'Cliente do Beta' } })).dados.cliente;
  assert.equal((await req('POST', `/api/workflows/${w.id}/aplicar`, { cookie: A, corpo: { cliente_id: cliB.id } })).status, 400);

  // editar troca as tarefas; a lista conta tarefas e aplicações
  const ed = await req('PUT', `/api/workflows/${w.id}`, { cookie: A, corpo: { nome: 'Contratação', etapas: [{ titulo: 'Só uma', dias: 1 }] } });
  assert.equal(ed.dados.workflow.etapas.length, 1);
  assert.equal(ed.dados.workflow.honorario_centavos, null);
  const lista = await req('GET', '/api/workflows', { cookie: A });
  assert.deepEqual([lista.dados.workflows[0].nome, lista.dados.workflows[0].tarefas, lista.dados.workflows[0].aplicacoes], ['Contratação', 1, 2]);

  // outro escritório não vê, não edita e não aplica
  assert.equal((await req('GET', '/api/workflows', { cookie: B })).dados.workflows.length, 0);
  assert.equal((await req('GET', `/api/workflows/${w.id}`, { cookie: B })).status, 404);
  assert.equal((await req('PUT', `/api/workflows/${w.id}`, { cookie: B, corpo })).status, 404);
  assert.equal((await req('POST', `/api/workflows/${w.id}/aplicar`, { cookie: B, corpo: {} })).status, 404);
  // apagar tira da lista e mantém as tarefas já criadas
  assert.equal((await req('DELETE', `/api/workflows/${w.id}`, { cookie: A, corpo: {} })).status, 200);
  assert.equal((await req('GET', '/api/workflows', { cookie: A })).dados.workflows.length, 0);
  assert.equal((await req('GET', `/api/clientes/${cli.id}`, { cookie: A })).dados.tarefas.length, 3);
});

// ---------- documentos do cliente: modelos com variáveis e logotipo ----------
test('Documentos: modelos do cliente saem preenchidos com o cadastro, e o logotipo vai para o Word', async () => {
  await escritorios();
  const modelos = (await req('GET', '/api/pecas/modelos', { cookie: A })).dados.modelos.map((m) => m.id);
  for (const id of ['padrao:procuracao', 'padrao:contrato-honorarios', 'padrao:declaracao-hipossuficiencia', 'padrao:declaracao-residencia', 'padrao:recibo-repasse']) assert.ok(modelos.includes(id), `falta o modelo ${id}`);

  const cli0 = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Dora Documento', cpf_cnpj: '935.411.347-80', endereco: 'Rua das Flores, 10, Recife/PE', telefone: '(81) 3333-1111',
    banco: 'Caixa', agencia: '0001', conta_bancaria: '12345-6', pix_tipo: 'email', pix_chave: 'Dora@Exemplo.test' } }));
  assert.equal(cli0.status, 201, JSON.stringify(cli0.dados));
  const cli = cli0.dados.cliente;
  const recibo = await req('POST', '/api/pecas', { cookie: A, corpo: { modelo: 'padrao:recibo-repasse', cliente_id: cli.id } });
  assert.equal(recibo.status, 201, JSON.stringify(recibo.dados));
  const texto = JSON.stringify(recibo.dados.peca.conteudo);
  assert.ok(texto.includes('DORA DOCUMENTO') && texto.includes('935.411.347-80') && texto.includes('Rua das Flores'));
  assert.ok(texto.includes('dora@exemplo.test') && texto.includes('Caixa') && texto.includes('12345-6'));
  // o que o cadastro não sabe fica pendente para a pessoa preencher
  assert.ok(recibo.dados.pendentes.includes('valor_repasse'));
  assert.ok(!recibo.dados.pendentes.includes('cliente.pix'));
  const contrato = await req('POST', '/api/pecas', { cookie: A, corpo: { modelo: 'padrao:contrato-honorarios', cliente_id: cli.id } });
  assert.equal(contrato.dados.peca.tipo, 'contrato');
  assert.ok(contrato.dados.pendentes.includes('honorarios.valor'));
  // cliente sem dados bancários: os campos do repasse ficam pendentes, não somem
  const semBanco = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Sem Banco' } })).dados.cliente;
  const r2 = await req('POST', '/api/pecas', { cookie: A, corpo: { modelo: 'padrao:recibo-repasse', cliente_id: semBanco.id } });
  assert.ok(r2.dados.pendentes.includes('cliente.pix') && r2.dados.pendentes.includes('cliente.banco'));

  // logotipo: só PNG ou JPEG de verdade, até 300 KB; entra no cabeçalho do .docx
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  assert.equal((await req('PUT', '/api/pecas/config', { cookie: A, corpo: { logo: 'data:image/png;base64,QUJD' } })).status, 400);
  assert.equal((await req('PUT', '/api/pecas/config', { cookie: A, corpo: { logo: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' } })).status, 400);
  const salvo = await req('PUT', '/api/pecas/config', { cookie: A, corpo: { logo: `data:image/png;base64,${png}`, logo_largura_cm: 5 } });
  assert.equal(salvo.status, 200, JSON.stringify(salvo.dados));
  assert.equal(salvo.dados.config.logo_largura_cm, 5);
  const docx = await fetch(`${base}/api/pecas/${recibo.dados.peca.id}/docx`, { headers: { Cookie: A } });
  assert.equal(docx.status, 200);
  const { lerZip } = await import('../src/pecas-doc.js');
  const arquivos = lerZip(Buffer.from(await docx.arrayBuffer()));
  const nomes = Array.isArray(arquivos) ? arquivos.map((a) => a[0] ?? a.nome) : Object.keys(arquivos);
  assert.ok(nomes.includes('word/media/logo.png') && nomes.includes('word/_rels/header1.xml.rels'));
  // tirar o logotipo
  assert.equal((await req('PUT', '/api/pecas/config', { cookie: A, corpo: { logo: '' } })).dados.config.logo, '');
  // o outro escritório não ganha o logotipo de ninguém
  assert.equal((await req('GET', '/api/pecas/config', { cookie: B })).dados.config.logo, '');
});

// ---------- etiquetas e campos personalizados ----------
test('Etiquetas: criar, pôr em cliente, processo e tarefa, mapa para filtro, permissões e isolamento', async () => {
  await escritorios();
  const e1 = await req('POST', '/api/etiquetas', { cookie: A, corpo: { nome: 'Urgente', cor: 'vermelho' } });
  assert.equal(e1.status, 201);
  // mesmo nome (sem diferenciar maiúsculas) devolve a mesma etiqueta
  assert.equal((await req('POST', '/api/etiquetas', { cookie: A, corpo: { nome: 'urgente' } })).dados.etiqueta.id, e1.dados.etiqueta.id);
  const e2 = (await req('POST', '/api/etiquetas', { cookie: A, corpo: { nome: 'INSS' } })).dados.etiqueta;
  assert.equal(e2.cor, 'grafite');
  assert.equal((await req('POST', '/api/etiquetas', { cookie: A, corpo: { nome: 'X', cor: 'roxo' } })).status, 400);

  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Eva Etiqueta' } })).dados.cliente;
  const t = (await req('POST', '/api/tarefas', { cookie: A, corpo: { titulo: 'Tarefa etiquetada' } })).dados.tarefa;
  assert.equal((await req('PUT', `/api/etiquetas/de/cliente/${cli.id}`, { cookie: A, corpo: { ids: [e1.dados.etiqueta.id, e2.id] } })).status, 200);
  assert.equal((await req('PUT', `/api/etiquetas/de/tarefa/${t.id}`, { cookie: A, corpo: { ids: [e2.id] } })).status, 200);
  assert.deepEqual((await req('GET', `/api/etiquetas/de/cliente/${cli.id}`, { cookie: A })).dados.etiquetas.map((e) => e.nome), ['INSS', 'Urgente']);
  assert.deepEqual((await req('GET', '/api/etiquetas/de/cliente', { cookie: A })).dados.itens[cli.id].sort(), [e1.dados.etiqueta.id, e2.id].sort());
  assert.equal((await req('GET', '/api/etiquetas', { cookie: A })).dados.etiquetas.find((e) => e.nome === 'INSS').usos, 2);
  // trocar o conjunto tira as que saíram
  await req('PUT', `/api/etiquetas/de/cliente/${cli.id}`, { cookie: A, corpo: { ids: [e2.id] } });
  assert.deepEqual((await req('GET', `/api/etiquetas/de/cliente/${cli.id}`, { cookie: A })).dados.etiquetas.map((e) => e.nome), ['INSS']);
  // etiqueta ou item que não existe
  assert.equal((await req('PUT', `/api/etiquetas/de/cliente/${cli.id}`, { cookie: A, corpo: { ids: [999999] } })).status, 400);
  assert.equal((await req('PUT', '/api/etiquetas/de/cliente/999999', { cookie: A, corpo: { ids: [] } })).status, 404);

  // o outro escritório não vê as etiquetas, não usa as daqui e não etiqueta cliente daqui
  assert.equal((await req('GET', '/api/etiquetas', { cookie: B })).dados.etiquetas.length, 0);
  const cliB = (await req('POST', '/api/clientes', { cookie: B, corpo: { nome: 'Do Beta' } })).dados.cliente;
  assert.equal((await req('PUT', `/api/etiquetas/de/cliente/${cliB.id}`, { cookie: B, corpo: { ids: [e2.id] } })).status, 400);
  assert.equal((await req('PUT', `/api/etiquetas/de/cliente/${cli.id}`, { cookie: B, corpo: { ids: [] } })).status, 404);
  assert.deepEqual((await req('GET', '/api/etiquetas/de/cliente', { cookie: B })).dados.itens, {});

  // renomear, trocar a cor e apagar (some dos itens)
  assert.equal((await req('PATCH', `/api/etiquetas/${e2.id}`, { cookie: A, corpo: { nome: 'Previdenciário', cor: 'azul' } })).dados.etiqueta.cor, 'azul');
  assert.equal((await req('PATCH', `/api/etiquetas/${e2.id}`, { cookie: A, corpo: { nome: 'Urgente' } })).status, 409);
  assert.equal((await req('DELETE', `/api/etiquetas/${e2.id}`, { cookie: A, corpo: {} })).status, 200);
  assert.deepEqual((await req('GET', `/api/etiquetas/de/cliente/${cli.id}`, { cookie: A })).dados.etiquetas, []);
});

test('Campos personalizados: definir, preencher com validação, buscar o cliente pelo valor e anonimizar', async () => {
  await escritorios();
  const nb = (await req('POST', '/api/campos', { cookie: A, corpo: { entidade: 'cliente', nome: 'Número do benefício' } })).dados.campo;
  const pericia = (await req('POST', '/api/campos', { cookie: A, corpo: { entidade: 'cliente', nome: 'Data da perícia', tipo: 'data' } })).dados.campo;
  const fase = (await req('POST', '/api/campos', { cookie: A, corpo: { entidade: 'cliente', nome: 'Fase interna', tipo: 'opcao', opcoes: ['Triagem', 'Em análise', 'Protocolado'] } })).dados.campo;
  assert.equal((await req('POST', '/api/campos', { cookie: A, corpo: { entidade: 'cliente', nome: 'Ruim', tipo: 'opcao', opcoes: ['só uma'] } })).status, 400);
  assert.equal((await req('POST', '/api/campos', { cookie: A, corpo: { entidade: 'tarefa', nome: 'X' } })).status, 400);
  assert.equal((await req('POST', '/api/campos', { cookie: A, corpo: { entidade: 'cliente', nome: 'número do benefício' } })).status, 409);

  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Caio Campo' } })).dados.cliente;
  const url = `/api/campos/valores/cliente/${cli.id}`;
  assert.equal((await req('PUT', url, { cookie: A, corpo: { valores: { [nb.id]: '187.654.321-0', [pericia.id]: '2027-02-10', [fase.id]: 'Em análise' } } })).status, 200);
  const lidos = (await req('GET', url, { cookie: A })).dados.campos;
  assert.deepEqual(lidos.map((c) => c.valor), ['187.654.321-0', '2027-02-10', 'Em análise']);
  assert.equal((await req('PUT', url, { cookie: A, corpo: { valores: { [pericia.id]: 'amanhã' } } })).status, 400);
  assert.equal((await req('PUT', url, { cookie: A, corpo: { valores: { [fase.id]: 'Outra' } } })).status, 400);
  // vazio apaga o valor; campo que não veio fica como está
  await req('PUT', url, { cookie: A, corpo: { valores: { [pericia.id]: '' } } });
  assert.deepEqual((await req('GET', url, { cookie: A })).dados.campos.map((c) => c.valor), ['187.654.321-0', null, 'Em análise']);

  // a busca de clientes acha pelo valor do campo
  const achou = await req('GET', '/api/clientes?busca=187.654', { cookie: A });
  assert.deepEqual(achou.dados.clientes.map((c) => c.nome), ['Caio Campo']);
  // o outro escritório não vê campo nem valor, e a busca dele não acha
  assert.equal((await req('GET', '/api/campos?entidade=cliente', { cookie: B })).dados.campos.length, 0);
  assert.equal((await req('GET', url, { cookie: B })).status, 404);
  assert.equal((await req('GET', '/api/clientes?busca=187.654', { cookie: B })).dados.clientes.length, 0);

  // anonimizar o cliente apaga os valores (podem ser dado pessoal)
  assert.equal((await req('POST', `/api/clientes/${cli.id}/anonimizar`, { cookie: A, corpo: { confirmar: true } })).status, 200);
  assert.deepEqual((await req('GET', url, { cookie: A })).dados.campos.map((c) => c.valor), [null, null, null]);
  // tirar um campo
  assert.equal((await req('DELETE', `/api/campos/${nb.id}`, { cookie: A, corpo: {} })).status, 200);
  assert.equal((await req('GET', '/api/campos?entidade=cliente', { cookie: A })).dados.campos.length, 2);
});

// ---------- painel de atividades: papéis e visões salvas ----------
test('Atividades: executor, revisor e interessado; quem não é do jurídico só vê as suas; visões salvas por pessoa', async () => {
  await escritorios();
  const sec = await req('POST', '/api/equipe', { cookie: A, corpo: { nome: 'Rita Recepção', email: 'rita.atividades@alfa.test', papel: 'secretaria' } });
  assert.equal(sec.status, 201, JSON.stringify(sec.dados));
  const ritaId = sec.dados.usuario?.id ?? sec.dados.membro?.id ?? sec.dados.id;
  assert.ok(ritaId, JSON.stringify(sec.dados));
  const R = (await req('POST', '/api/auth/entrar', { corpo: { email: 'rita.atividades@alfa.test', senha: sec.dados.senha_provisoria } })).cookie;

  const t1 = (await req('POST', '/api/tarefas', { cookie: A, corpo: { titulo: 'Atividade da dona', vencimento: '2026-06-01' } })).dados.tarefa;
  const t2 = (await req('POST', '/api/tarefas', { cookie: A, corpo: { titulo: 'Atividade com revisão', vencimento: '2026-06-02' } })).dados.tarefa;
  const t3 = (await req('POST', '/api/tarefas', { cookie: A, corpo: { titulo: 'Atividade acompanhada' } })).dados.tarefa;
  // revisor e interessados
  const p2 = await req('PUT', `/api/tarefas/${t2.id}/papeis`, { cookie: A, corpo: { revisor_id: ritaId } });
  assert.equal(p2.status, 200, JSON.stringify(p2.dados));
  assert.equal(p2.dados.revisor_id, ritaId);
  assert.deepEqual((await req('PUT', `/api/tarefas/${t3.id}/papeis`, { cookie: A, corpo: { interessados: [ritaId, ritaId] } })).dados.interessados, [ritaId]);
  // pessoa de fora do escritório não entra
  assert.equal((await req('PUT', `/api/tarefas/${t3.id}/papeis`, { cookie: A, corpo: { revisor_id: 999999 } })).status >= 400, true);

  const todas = (await req('GET', '/api/atividades', { cookie: A })).dados;
  assert.equal(todas.ve_todas, true);
  const minha = (id) => todas.tarefas.find((t) => t.id === id);
  assert.equal(minha(t2.id).revisor_nome, 'Rita Recepção');
  assert.deepEqual(minha(t3.id).interessados, [ritaId]);
  assert.ok(minha(t1.id));

  // a secretária vê a que revisa e a que acompanha, não a que é só da dona
  const dela = (await req('GET', '/api/atividades', { cookie: R })).dados;
  assert.equal(dela.ve_todas, false);
  const idsDela = dela.tarefas.map((t) => t.id);
  assert.ok(idsDela.includes(t2.id) && idsDela.includes(t3.id) && !idsDela.includes(t1.id));
  // e não mexe nos papéis de tarefa em que não tem papel de executor ou revisor
  assert.equal((await req('PUT', `/api/tarefas/${t1.id}/papeis`, { cookie: R, corpo: { interessados: [ritaId] } })).status, 403);

  // concluída continua na lista (aba Concluídas), com a data
  await req('POST', `/api/tarefas/${t1.id}/concluir`, { cookie: A, corpo: {} });
  const depois = (await req('GET', '/api/atividades', { cookie: A })).dados.tarefas.find((t) => t.id === t1.id);
  assert.equal(depois.situacao, 'concluida');
  assert.ok(depois.concluida_em);

  // visões salvas: de cada pessoa
  const v = await req('POST', '/api/atividades/visoes', { cookie: A, corpo: { nome: 'Minhas revisões', filtros: { papel: 'revisor', pessoa: 'eu' } } });
  assert.equal(v.status, 201);
  assert.deepEqual((await req('GET', '/api/atividades/visoes', { cookie: A })).dados.visoes.map((x) => [x.nome, x.filtros.papel]), [['Minhas revisões', 'revisor']]);
  assert.equal((await req('GET', '/api/atividades/visoes', { cookie: R })).dados.visoes.length, 0);
  assert.equal((await req('DELETE', `/api/atividades/visoes/${v.dados.visao.id}`, { cookie: R, corpo: {} })).status, 404);
  assert.equal((await req('DELETE', `/api/atividades/visoes/${v.dados.visao.id}`, { cookie: A, corpo: {} })).status, 200);
  // o outro escritório não vê nada disso
  assert.equal((await req('GET', '/api/atividades', { cookie: B })).dados.tarefas.some((t) => [t1.id, t2.id, t3.id].includes(t.id) && t.titulo.startsWith('Atividade')), false);
  assert.equal((await req('PUT', `/api/tarefas/${t2.id}/papeis`, { cookie: B, corpo: { revisor_id: null } })).status, 404);
});

// ---------- notas com menção (@) ----------
test('Notas: escrever em cliente e tarefa, mencionar colega, aviso no sino e isolamento', async () => {
  await escritorios();
  const col = await req('POST', '/api/equipe', { cookie: A, corpo: { nome: 'Nina Mencionada', email: 'nina.notas@alfa.test', papel: 'advogado' } });
  assert.equal(col.status, 201, JSON.stringify(col.dados));
  const ninaId = col.dados.usuario?.id ?? col.dados.membro?.id ?? col.dados.id;
  const N = (await req('POST', '/api/auth/entrar', { corpo: { email: 'nina.notas@alfa.test', senha: col.dados.senha_provisoria } })).cookie;
  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Noé das Notas' } })).dados.cliente;

  assert.equal((await req('GET', '/api/mencoes/novas', { cookie: N })).dados.novas, 0);
  const nota = await req('POST', `/api/notas/cliente/${cli.id}`, { cookie: A, corpo: { texto: '@Nina confere a procuração dele antes de sexta?', mencoes: [ninaId, donoA] } });
  assert.equal(nota.status, 201, JSON.stringify(nota.dados));
  assert.equal(nota.dados.mencionados, 1); // mencionar a si mesma não gera aviso
  assert.equal((await req('POST', `/api/notas/cliente/${cli.id}`, { cookie: A, corpo: { texto: '' } })).status, 400);
  assert.equal((await req('POST', `/api/notas/cliente/${cli.id}`, { cookie: A, corpo: { texto: 'x', mencoes: [999999] } })).status >= 400, true);

  // a mencionada: contador de novas, aviso no sino com o caminho até o cliente, e o contador zera depois de chegar
  assert.equal((await req('GET', '/api/mencoes/novas', { cookie: N })).dados.novas, 1);
  const sino = await req('GET', '/api/notificacoes', { cookie: N });
  const aviso = sino.dados.itens.find((i) => i.tipo === 'mencao');
  assert.ok(aviso, 'a menção aparece no sino');
  assert.equal(aviso.titulo, 'Marina mencionou você');
  assert.match(aviso.resumo, /Noé das Notas: @Nina confere/);
  assert.equal(aviso.cliente.id, cli.id);
  assert.equal(aviso.lida, false);
  assert.equal((await req('GET', '/api/mencoes/novas', { cookie: N })).dados.novas, 0);
  // quem escreveu não recebe aviso da própria nota
  assert.equal((await req('GET', '/api/notificacoes', { cookie: A })).dados.itens.some((i) => i.tipo === 'mencao'), false);
  // marcar como lida usa o mesmo mecanismo do sino
  await req('POST', '/api/notificacoes/lidas', { cookie: N, corpo: { chaves: [aviso.chave] } });
  assert.equal((await req('GET', '/api/notificacoes', { cookie: N })).dados.itens.find((i) => i.tipo === 'mencao').lida, true);

  // lista das notas do cliente, com quem foi mencionado
  const lista = await req('GET', `/api/notas/cliente/${cli.id}`, { cookie: N });
  assert.equal(lista.dados.notas.length, 1);
  assert.deepEqual(lista.dados.notas[0].mencoes.map((x) => x.nome), ['Nina Mencionada']);
  // nota em tarefa leva o aviso para Atividades
  const t = (await req('POST', '/api/tarefas', { cookie: A, corpo: { titulo: 'Tarefa com nota' } })).dados.tarefa;
  await req('POST', `/api/notas/tarefa/${t.id}`, { cookie: A, corpo: { texto: 'Olha isto', mencoes: [ninaId] } });
  assert.equal((await req('GET', '/api/notificacoes', { cookie: N })).dados.itens.find((i) => i.id === `mencao:${lista.dados.notas[0].id + 1}`)?.destino, 'atividades');

  // apagar: só quem escreveu ou advogado; outro escritório não vê nem apaga
  assert.equal((await req('GET', `/api/notas/cliente/${cli.id}`, { cookie: B })).status, 404);
  assert.equal((await req('DELETE', `/api/notas/${nota.dados.nota.id}`, { cookie: B, corpo: {} })).status, 404);
  assert.equal((await req('DELETE', `/api/notas/${nota.dados.nota.id}`, { cookie: A, corpo: {} })).status, 200);
  assert.equal((await req('GET', `/api/notas/cliente/${cli.id}`, { cookie: A })).dados.notas.length, 0);
});

// ---------- habilidades do escritório e assistente do processo ----------
test('Habilidades e assistente do processo: instruções entram no pedido, fatos do processo e limites', async () => {
  await escritorios();
  const h1 = await req('POST', '/api/habilidades', { cookie: A, corpo: { nome: 'Tom com o cliente', quando: 'mensagem_cliente', instrucoes: 'Trate o cliente por senhor ou senhora e assine como Equipe Alfa.' } });
  assert.equal(h1.status, 201, JSON.stringify(h1.dados));
  await req('POST', '/api/habilidades', { cookie: A, corpo: { nome: 'Sempre', instrucoes: 'Escreva frases curtas.' } });
  const desligada = (await req('POST', '/api/habilidades', { cookie: A, corpo: { nome: 'Desligada', instrucoes: 'Não usar.', ativa: false } })).dados.habilidade;
  assert.equal(desligada.ativa, false);
  assert.equal((await req('POST', '/api/habilidades', { cookie: A, corpo: { nome: 'Ruim', quando: 'qualquer', instrucoes: 'x' } })).status, 400);
  assert.equal((await req('GET', '/api/habilidades', { cookie: A })).dados.habilidades.length, 3);
  assert.equal((await req('GET', '/api/habilidades', { cookie: B })).dados.habilidades.length, 0);
  assert.equal((await req('PUT', `/api/habilidades/${h1.dados.habilidade.id}`, { cookie: B, corpo: { nome: 'x', instrucoes: 'y' } })).status, 404);

  const { montarPedido, fatosParaAssistente, PEDIDOS } = await import('../src/assistente-processo.js');
  const habs = [{ nome: 'Tom com o cliente', quando: 'mensagem_cliente', instrucoes: 'Trate por senhor.' }, { nome: 'Sempre', quando: 'sempre', instrucoes: 'Frases curtas.' }];
  // a habilidade de "mensagem ao cliente" não entra no resumo; a de "sempre" entra em tudo
  const resumo = montarPedido({ fatos: 'Processo X.', pedido: 'resumir', habilidades: habs, hoje: '14/12/2026' });
  assert.deepEqual(resumo.usadas, ['Sempre']);
  assert.ok(!resumo.sistema.includes('Trate por senhor') && resumo.sistema.includes('Frases curtas'));
  const msg = montarPedido({ fatos: 'Processo X.', pedido: 'mensagem_cliente', habilidades: habs, hoje: '14/12/2026' });
  assert.deepEqual(msg.usadas, ['Tom com o cliente', 'Sempre']);
  assert.ok(msg.usuario.includes('FATOS DO PROCESSO\nProcesso X.') && msg.usuario.includes(PEDIDOS.mensagem_cliente.instrucao));
  assert.ok(msg.sistema.includes('Não invente'));

  // fatos do processo: clientes, prazos e notas entram no texto
  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Ária Assistida' } })).dados.cliente;
  const proc = await req('POST', '/api/processos', { cookie: A, corpo: { numero_cnj: '0000833-20.2018.4.01.3202', cliente_ids: [cli.id] } });
  assert.equal(proc.status, 201, JSON.stringify(proc.dados));
  const pid = proc.dados.processo.id;
  await req('POST', `/api/notas/processo/${pid}`, { cookie: A, corpo: { texto: 'Cliente pediu urgência na perícia.' } });
  const fatos = await db.comConta(contaA, () => fatosParaAssistente(pid));
  assert.ok(fatos.texto.includes('0000833-20.2018.4.01.3202') && fatos.texto.includes('Ária Assistida') && fatos.texto.includes('Cliente pediu urgência'));
  assert.deepEqual(fatos.nomes, ['Ária Assistida']);

  // sem IA configurada: a rota explica onde ligar, em vez de devolver texto inventado
  const semIa = await req('POST', `/api/processos/${pid}/assistente`, { cookie: A, corpo: { pedido: 'resumir' } });
  assert.equal(semIa.status, 409);
  assert.match(semIa.dados.erro, /Configurações/);
  assert.equal((await req('POST', `/api/processos/${pid}/assistente`, { cookie: A, corpo: { pedido: 'livre' } })).status, 400);
  assert.equal((await req('POST', `/api/processos/${pid}/assistente`, { cookie: B, corpo: { pedido: 'resumir' } })).status, 404);
  assert.equal((await req('DELETE', `/api/habilidades/${desligada.id}`, { cookie: A, corpo: {} })).status, 200);

  // de ponta a ponta com uma IA de mentira (Ollama): o pedido leva os fatos e as habilidades, e a resposta volta como rascunho
  const { rotasAssistenteProcesso } = await import('../src/assistente-processo.js');
  const antes = process.env.IA_PROVEDOR;
  process.env.IA_PROVEDOR = 'ollama';
  let enviado = null;
  const fetchFn = async (_url, opcoes) => { enviado = JSON.parse(opcoes.body); return new Response(JSON.stringify({ message: { content: 'Senhora Ária, o processo segue em andamento.' } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); };
  try {
    const dona = { id: donoA, conta_id: contaA, papel: 'dono', nome: 'Marina Alfa' };
    // a rota lê os fatos com a conexão e deixa a espera pela IA para depois de devolvê-la (src/http.js, depoisDaConexao)
    const { concluirResposta } = await import('../src/http.js');
    const resp = await concluirResposta(await db.comConta(contaA, () => rotasAssistenteProcesso({ method: 'POST', headers: {} }, `/api/processos/${pid}/assistente`, { pedido: 'mensagem_cliente' }, dona, null, { fetchFn })));
    assert.equal(resp[0], 200);
    assert.equal(resp[1].texto, 'Senhora Ária, o processo segue em andamento.');
    assert.equal(resp[1].na_nuvem, false);
    assert.deepEqual(resp[1].habilidades, ['Tom com o cliente', 'Sempre']);
    assert.match(resp[1].aviso, /Rascunho/);
    const [sis, usu] = enviado.messages.map((x) => x.content);
    assert.ok(sis.includes('Trate o cliente por senhor ou senhora') && sis.includes('Escreva frases curtas'));
    assert.ok(usu.includes('Ária Assistida') && usu.includes('Cliente pediu urgência') && usu.includes('Não prometa resultado'));
  } finally { if (antes === undefined) delete process.env.IA_PROVEDOR; else process.env.IA_PROVEDOR = antes; }
});

// ---------- arquivos: anexo em tarefa e histórico de versões ----------
test('Arquivos: anexo de tarefa aparece na pasta do cliente; nova versão guarda o histórico; assinado não tem versão', async () => {
  await escritorios();
  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Vera Versões' } })).dados.cliente;
  const t = (await req('POST', '/api/tarefas', { cookie: A, corpo: { titulo: 'Juntar comprovante', cliente_id: cli.id } })).dados.tarefa;
  const txt = (s) => Buffer.from(s, 'utf8').toString('base64');
  const enviar = (corpo, cookie = A) => req('POST', '/api/documentos', { cookie, corpo: { titulo: 'Comprovante', nome_arquivo: 'comprovante.txt', ...corpo } });

  // anexo na tarefa: herda o cliente da tarefa
  const v1 = await enviar({ tarefa_id: t.id, conteudo_base64: txt('versão um') });
  assert.equal(v1.status, 201, JSON.stringify(v1.dados));
  assert.deepEqual([v1.dados.documento.tarefa_id, v1.dados.documento.cliente_id, v1.dados.documento.versao], [t.id, cli.id, 1]);
  assert.equal((await req('GET', `/api/documentos?tarefa=${t.id}`, { cookie: A })).dados.documentos.length, 1);
  assert.equal((await req('GET', `/api/documentos?cliente=${cli.id}`, { cookie: A })).dados.documentos[0].tarefa_titulo, 'Juntar comprovante');
  // sem vínculo nenhum
  assert.equal((await enviar({ conteudo_base64: txt('solto') })).status, 400);
  assert.equal((await enviar({ tarefa_id: 999999, conteudo_base64: txt('x') })).status, 404);

  // nova versão: a lista mostra só a atual, o histórico mostra as duas, da mais nova para a mais antiga
  const v2 = await enviar({ versao_de_id: v1.dados.documento.id, conteudo_base64: txt('versão dois') });
  assert.equal(v2.status, 201, JSON.stringify(v2.dados));
  assert.deepEqual([v2.dados.documento.versao, v2.dados.documento.raiz_id, v2.dados.documento.tarefa_id], [2, v1.dados.documento.id, t.id]);
  const atuais = (await req('GET', `/api/documentos?cliente=${cli.id}`, { cookie: A })).dados.documentos;
  assert.deepEqual(atuais.map((d) => [d.id, d.versao]), [[v2.dados.documento.id, 2]]);
  const hist = (await req('GET', `/api/documentos?historico=${v2.dados.documento.id}`, { cookie: A })).dados.documentos;
  assert.deepEqual(hist.map((d) => [d.versao, d.atual]), [[2, true], [1, false]]);
  // a versão antiga continua baixando, com o conteúdo dela
  const antigo = await fetch(`${base}/api/documentos/${v1.dados.documento.id}/download`, { headers: { Cookie: A } });
  assert.equal(await antigo.text(), 'versão um');
  // não dá para versionar a partir de uma versão antiga
  assert.equal((await enviar({ versao_de_id: v1.dados.documento.id, conteudo_base64: txt('atrasada') })).status, 409);

  // assinado não ganha versão: corrige-se por adendo
  const assinado = await enviar({ cliente_id: cli.id, assinado: true, conteudo_base64: txt('contrato assinado') });
  assert.equal((await enviar({ versao_de_id: assinado.dados.documento.id, conteudo_base64: txt('troca') })).status, 400);
  // outro escritório não lista, não baixa e não versiona
  assert.equal((await req('GET', `/api/documentos?historico=${v2.dados.documento.id}`, { cookie: B })).dados.documentos.length, 0);
  assert.equal((await enviar({ versao_de_id: v2.dados.documento.id, conteudo_base64: txt('x') }, B)).status, 404);
  assert.equal((await fetch(`${base}/api/documentos/${v2.dados.documento.id}/download`, { headers: { Cookie: B } })).status, 404);
});

// ---------- agenda em outros calendários (iCalendar) ----------
test('Agenda por link: gera o .ics com compromisso, prazo e tarefa; trocar o link invalida o antigo; sem nomes não vaza cliente', async () => {
  await escritorios();
  const { montarIcs, dobrar } = await import('../src/agenda-ics.js');
  // formato: linha longa dobrada em 75 octetos, vírgula e quebra de linha escapadas, dia inteiro termina no dia seguinte
  const ics0 = montarIcs([{ uid: 'x-1', dia: '2026-12-31', titulo: 'Prazo: contestação, réplica; e mais', descricao: 'linha 1\nlinha 2' }], { agora: new Date('2026-12-14T12:00:00Z') });
  assert.ok(ics0.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n') && ics0.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics0.includes('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101'));
  assert.ok(ics0.includes('SUMMARY:Prazo: contestação\\, réplica\\; e mais') && ics0.includes('DESCRIPTION:linha 1\\nlinha 2'));
  assert.ok(dobrar('SUMMARY:' + 'ção'.repeat(60)).split('\r\n').every((l) => Buffer.byteLength(l) <= 75));

  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Íris Calendário', telefone: '81999990000' } })).dados.cliente;
  const amanha = new Date(Date.now() + 86400000);
  const diaAmanha = amanha.toISOString().slice(0, 10);
  const comp = await req('POST', '/api/compromissos', { cookie: A, corpo: { tipo: 'audiencia', cliente_id: cli.id, inicio: amanha.toISOString(), modalidade: 'presencial', local: 'Fórum, sala 3' } });
  assert.equal(comp.status, 201, JSON.stringify(comp.dados));
  await req('POST', '/api/tarefas', { cookie: A, corpo: { titulo: 'Protocolar petição da Íris', cliente_id: cli.id, vencimento: diaAmanha } });
  await req('POST', '/api/prazos', { cookie: A, corpo: { descricao: 'Contestação da Íris', vencimento: diaAmanha, cliente_id: cli.id } });

  assert.equal((await req('GET', '/api/agenda/assinatura', { cookie: A })).dados.assinatura.ativo, false);
  const g1 = await req('POST', '/api/agenda/assinatura', { cookie: A, corpo: { escopo: 'escritorio' } });
  assert.equal(g1.status, 201, JSON.stringify(g1.dados));
  const url1 = new URL(g1.dados.assinatura.url, base);
  assert.match(url1.pathname, /^\/api\/publico\/agenda\/\d+\.[A-Za-z0-9_-]{32}\.ics$/);
  const r1 = await fetch(`${base}${url1.pathname}`);
  assert.equal(r1.status, 200);
  assert.match(r1.headers.get('content-type'), /^text\/calendar/);
  const ics = await r1.text();
  assert.ok(ics.includes('SUMMARY:Audiência: Íris Calendário') && ics.includes('LOCATION:Fórum\\, sala 3'), ics);
  assert.ok(ics.includes('SUMMARY:Tarefa: Protocolar petição da Íris'));
  assert.ok(ics.includes('SUMMARY:Prazo: Contestação da Íris') && ics.includes(`DTSTART;VALUE=DATE:${diaAmanha.replace(/-/g, '')}`));
  // o GET com login não devolve o endereço (o banco só tem o hash) e conta o acesso
  const lido = (await req('GET', '/api/agenda/assinatura', { cookie: A })).dados.assinatura;
  assert.deepEqual([lido.ativo, lido.url, lido.acessos, lido.escopo], [true, null, 1, 'escritorio']);

  // gerar de novo, sem nomes: o link antigo morre e o novo não traz cliente nem local
  const g2 = await req('POST', '/api/agenda/assinatura', { cookie: A, corpo: { escopo: 'minha', com_nomes: false } });
  assert.equal((await fetch(`${base}${url1.pathname}`)).status, 404);
  const ics2 = await (await fetch(`${base}${new URL(g2.dados.assinatura.url, base).pathname}`)).text();
  assert.ok(!ics2.includes('Íris') && !ics2.includes('Fórum') && ics2.includes('SUMMARY:Audiência') && ics2.includes('SUMMARY:Prazo processual'), ics2);

  // outro escritório não lê nada disto pelo próprio link; link inventado e link revogado dão 404
  const gB = await req('POST', '/api/agenda/assinatura', { cookie: B, corpo: { escopo: 'escritorio' } });
  assert.ok(!(await (await fetch(`${base}${new URL(gB.dados.assinatura.url, base).pathname}`)).text()).includes('Íris'));
  assert.equal((await fetch(`${base}/api/publico/agenda/${contaA}.${'a'.repeat(32)}.ics`)).status, 404);
  assert.equal((await req('DELETE', '/api/agenda/assinatura', { cookie: A, corpo: {} })).status, 200);
  assert.equal((await fetch(`${base}${new URL(g2.dados.assinatura.url, base).pathname}`)).status, 404);
});

// ---------- previdenciário: análise com períodos tipados (P1) ----------
test('Previdenciário: análise a partir do CNIS, edição de períodos com histórico, conferência e isolamento', async () => {
  await escritorios();
  const cli = (await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Sebastião Segurado' } })).dados.cliente;
  const cnis = {
    periodos: [
      { inicio: '1990-03-01', fim: '2005-12-31', tipo: 'comum', descricao: 'METALURGICA ALFA', seq: 1 },
      { inicio: '2007-01-01', fim: '2020-12-31', tipo: 'comum', descricao: 'Contribuinte individual (recolhimentos)', seq: 3 },
    ],
    vinculos: [
      { seq: 1, tipo: 'empregado', origem: 'METALURGICA ALFA', cnpj: '11.222.333/0001-81', indicadores: ['IEAN'] },
      { seq: 3, tipo: 'contribuinte_individual', origem: null, indicadores: [] },
    ],
    beneficios: [{ seq: 2, especie: '31', nb: '1234567890', inicio: '2006-01-01', fim: '2006-12-31' }, { seq: 4, especie: '42', inicio: '2021-01-01', fim: null }],
    salarios: [{ competencia: '2019-01', valor_centavos: 300000 }, { competencia: '2019-02', valor_centavos: 310000 }, { competencia: 'lixo', valor_centavos: 1 }],
    alertas: [{ seq: 1, nivel: 'atencao', texto: 'Seq. 1 (METALURGICA ALFA): vínculo sem data de fim. Usei a última remuneração.' }, { seq: 1, nivel: 'info', texto: 'Seq. 1 (METALURGICA ALFA): IEAN, exposição a agente nocivo.' }, { seq: 2, nivel: 'info', texto: 'Benefício 31 de 01/01/2006 a 31/12/2006: não entrou na contagem.' }],
  };
  // validações de entrada
  assert.equal((await req('POST', '/api/previdenciario/analises', { cookie: A, corpo: { cliente_id: cli.id, data_nascimento: '1970-05-20', der: '2025-06-30' } })).status, 400);
  assert.equal((await req('POST', '/api/previdenciario/analises', { cookie: A, corpo: { cliente_id: 999999, sexo: 'M', data_nascimento: '1970-05-20' } })).status, 404);

  const criada = await req('POST', '/api/previdenciario/analises', { cookie: A, corpo: { cliente_id: cli.id, sexo: 'M', data_nascimento: '1970-05-20', der: '2025-06-30', cnis } });
  assert.equal(criada.status, 201, JSON.stringify(criada.dados));
  const { analise, periodos, salarios } = criada.dados;
  assert.equal(analise.titulo, 'Análise de Sebastião Segurado');
  // CNIS vira períodos tipados: empregado, auxílio-doença (espécie 31) e contribuinte individual; a espécie 42 não entra
  assert.deepEqual(periodos.map((p) => [p.categoria, p.origem, p.cnis_seq]), [['empregado', 'cnis', 1], ['beneficio_incapacidade', 'cnis', 2], ['contribuinte_individual', 'cnis', 3]]);
  assert.deepEqual([periodos[0].empregador, periodos[0].cnpj, periodos[0].indicadores], ['METALURGICA ALFA', '11.222.333/0001-81', ['IEAN']]);
  assert.deepEqual(salarios, { quantidade: 2, de: '2019-01', ate: '2019-02' });
  // 01/03/1990 a 31/12/2020 sem buraco (o benefício está intercalado): 11.264 dias
  const dias = Math.round((Date.UTC(2020, 11, 31) - Date.UTC(1990, 2, 1)) / 86400000) + 1;
  assert.equal(analise.resultado.contagem.totais.dias_simples, dias);
  assert.equal(analise.resultado.contagem.totais.carencia_meses, 370);
  assert.ok(analise.resultado.regras.tabelas.find((x) => x.titulo === 'Regras de aposentadoria').linhas.length >= 3);
  assert.equal(analise.premissas.cnis_alertas.length, 1);

  // marcar o primeiro período como especial (25 anos) e incluir um período de carteira: exige justificativa
  const lista = periodos.map((p) => ({ ...p }));
  lista[0].especial = 'especial_25';
  const semJust = await req('PUT', `/api/previdenciario/analises/${analise.id}/periodos`, { cookie: A, corpo: { periodos: [...lista, { inicio: '1988-01-01', fim: '1989-12-31', categoria: 'empregado', origem: 'ctps' }] } });
  assert.equal(semJust.status, 400);
  assert.match(semJust.dados.erro, /justificativa/);
  const salvo = await req('PUT', `/api/previdenciario/analises/${analise.id}/periodos`, { cookie: A, corpo: { periodos: [...lista, { inicio: '1988-01-01', fim: '1989-12-31', categoria: 'empregado', origem: 'ctps', justificativa: 'CTPS nº 12345, fls. 12' }] } });
  assert.equal(salvo.status, 200, JSON.stringify(salvo.dados));
  assert.equal(salvo.dados.periodos.length, 4);
  const t = salvo.dados.analise.resultado.contagem.totais;
  assert.equal(t.dias_simples, dias + 731);
  assert.equal(t.acrescimo_conversao, Math.floor((5785 * 140) / 100) - 5785); // 01/03/1990 a 31/12/2005 = 5.785 dias × 1,4
  // histórico: 3 criações na importação + 1 alteração + 1 criação, com quem e o antes/depois
  const h = (await req('GET', `/api/previdenciario/analises/${analise.id}/historico`, { cookie: A })).dados.historico;
  assert.deepEqual(h.map((x) => x.acao).sort(), ['alterar', 'criar', 'criar', 'criar', 'criar']);
  const alt = h.find((x) => x.acao === 'alterar');
  assert.deepEqual([alt.antes.especial, alt.depois.especial, !!alt.usuario_nome], ['comum', 'especial_25', true]);
  // gravar a mesma lista de novo não cria histórico
  await req('PUT', `/api/previdenciario/analises/${analise.id}/periodos`, { cookie: A, corpo: { periodos: salvo.dados.periodos } });
  assert.equal((await req('GET', `/api/previdenciario/analises/${analise.id}/historico`, { cookie: A })).dados.historico.length, 5);

  // conferir, e mexer de novo volta para "a conferir"
  assert.equal((await req('POST', `/api/previdenciario/analises/${analise.id}/conferir`, { cookie: A, corpo: {} })).dados.analise.estado, 'conferido');
  const mudouDer = await req('PATCH', `/api/previdenciario/analises/${analise.id}`, { cookie: A, corpo: { der: '2015-12-31', premissas: { professor: true } } });
  assert.deepEqual([mudouDer.dados.analise.estado, mudouDer.dados.analise.der, mudouDer.dados.analise.premissas.professor], ['a_conferir', '2015-12-31', true]);
  assert.ok(mudouDer.dados.analise.resultado.contagem.totais.dias_simples < t.dias_simples);

  // nova leitura do CNIS troca só os períodos de origem CNIS: o da carteira fica
  const reimp = await req('POST', `/api/previdenciario/analises/${analise.id}/cnis`, { cookie: A, corpo: { cnis: { ...cnis, periodos: [cnis.periodos[0]], beneficios: [] } } });
  assert.deepEqual(reimp.dados.periodos.map((p) => p.origem).sort(), ['cnis', 'ctps']);

  // duplicar, listar por cliente, isolamento entre escritórios e exclusão
  const copia = await req('POST', `/api/previdenciario/analises/${analise.id}/duplicar`, { cookie: A, corpo: {} });
  assert.deepEqual([copia.status, copia.dados.analise.origem_id, copia.dados.periodos.length, copia.dados.salarios.quantidade], [201, analise.id, 2, 2]);
  assert.equal((await req('GET', `/api/previdenciario/analises?cliente_id=${cli.id}`, { cookie: A })).dados.analises.length, 2);
  assert.equal((await req('GET', '/api/previdenciario/analises', { cookie: B })).dados.analises.length, 0);
  assert.equal((await req('GET', `/api/previdenciario/analises/${analise.id}`, { cookie: B })).status, 404);
  assert.equal((await req('PUT', `/api/previdenciario/analises/${analise.id}/periodos`, { cookie: B, corpo: { periodos: [] } })).status, 404);
  assert.equal((await req('DELETE', `/api/previdenciario/analises/${copia.dados.analise.id}`, { cookie: A, corpo: {} })).status, 200);
  assert.equal((await req('GET', `/api/previdenciario/analises?cliente_id=${cli.id}`, { cookie: A })).dados.analises.length, 1);
});
