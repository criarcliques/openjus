// Gerador de documentos (kit do cliente): textos sem variável pendente, concordância, opções de honorários, o que
// falta no cadastro, kit tudo ou nada, envelopes de assinatura e permissões. Dados fictícios.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
let pglite, socket, servidor, base, db;

async function req(metodo, caminho, { corpo, cookie } = {}) {
  const res = await fetch(`${base}${caminho}`, { method: metodo, headers: { ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
  const setCookie = res.headers.get('set-cookie');
  const dados = (res.headers.get('content-type') || '').includes('application/json') ? await res.json().catch(() => null) : null;
  return { status: res.status, dados, cookie: setCookie ? setCookie.split(';')[0] : cookie };
}
const textoDe = (blocos) => blocos.map((b) => (b.c || []).map((t) => t.x).join('')).join('\n');
const previa = async (cookie, clienteId, tipo, opcoes) => { const r = await req('POST', '/api/gerador/previa', { cookie, corpo: { cliente_id: clienteId, tipo, opcoes } }); assert.equal(r.status, 200, JSON.stringify(r.dados)); return { texto: textoDe(r.dados.blocos), pendentes: r.dados.pendentes }; };

before(async () => {
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE rito_app NOLOGIN');
  socket = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await socket.start();
  const porta = socket.server?.address?.().port ?? Number(socket.getServerConn().split(':').pop());
  Object.assign(process.env, {
    CADASTRO_ABERTO: '1', DATABASE_URL: `postgres://postgres@127.0.0.1:${porta}/postgres?sslmode=disable`, DB_PAPEL: 'rito_app', PG_MAX_CONEXOES: '1', MONITOR: '0',
    WHATSAPP_PROVEDOR: 'simulador', IA_PROVEDOR: 'nenhum', RITO_CHAVE_SEGREDOS: 'chave-de-teste-com-mais-de-dezesseis-caracteres', RITO_URL_PUBLICA: 'https://openjus.exemplo.test',
    DOCS_PASTA: path.join('/tmp', `openjus-kit-${process.pid}`),
  });
  db = await import('../src/db.js');
  db.abrirBanco();
  const { migrar } = await import('../src/migrar.js');
  await migrar(path.join(AQUI, '..', 'migracoes'));
  await migrar(path.join(AQUI, '..', 'migracoes'));
  const { criarServidor } = await import('../server.js');
  servidor = criarServidor();
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(async () => {
  await new Promise((ok) => servidor.close(ok));
  await db.fecharBanco();
  await socket.stop();
  await pglite.close();
});

test('marcação vira blocos válidos; honorários por extenso concordam e fecham a conta', async () => {
  const { TEXTOS, paraBlocos } = await import('../src/doc/gerador-textos.js');
  const { validarDoc } = await import('../src/pecas-doc.js');
  const { honorariosPorExtenso, lerOpcoes } = await import('../src/doc/gerador.js');
  for (const t of Object.values(TEXTOS)) assert.ok(validarDoc(paraBlocos(t)).blocos.length >= 4);
  const d = paraBlocos('# T\n\n**Negrito** e *itálico* juntos.\n::centro meio\n::direita fim');
  assert.deepEqual(d.blocos.map((b) => [b.t, b.alinhar || null]), [['p', 'centro'], ['p', null], ['p', 'centro'], ['p', 'direita']]);
  assert.deepEqual(d.blocos[0].c, [{ x: 'T', n: true }], 'título é parágrafo em negrito: não entra na numeração automática de títulos');
  assert.ok(Object.values(TEXTOS).every((t) => paraBlocos(t).blocos.every((b) => b.t === 'p')));
  assert.deepEqual(d.blocos[1].c, [{ x: 'Negrito', n: true }, { x: ' e ' }, { x: 'itálico', i: true }, { x: ' juntos.' }]);
  // traço e nome da assinatura ficam no MESMO parágrafo (a quebra de página não os separa); linha em branco separa as assinaturas
  const ass = paraBlocos('::centro ____\n::centro NOME\n::centro CPF 1\n\n::centro ____\n::centro OUTRO');
  assert.deepEqual(ass.blocos.map((b) => b.c.map((t) => t.x).join('')), ['____\nNOME\nCPF 1', '____\nOUTRO']);
  const h = (e, area = 'previdenciario') => honorariosPorExtenso(lerOpcoes({ honorarios: e }).honorarios, area);
  assert.match(h({}), /^30% \(trinta por cento\) sobre o proveito econômico obtido, assim entendido o total das parcelas vencidas/);
  assert.match(h({ parcelas_beneficio: 2 }), /acrescidos do valor de 2 \(duas\) parcelas mensais do benefício/);
  assert.match(h({ parcelas_beneficio: 1 }), /de 1 \(uma\) parcela mensal do benefício/);
  assert.ok(!h({ parcelas_beneficio: 2 }, 'geral').includes('benefício'), 'fora do previdenciário não fala em benefício');
  assert.equal(h({ modalidade: 'fixo', valor_centavos: 500000, parcelas: 3 }), 'R$ 5.000,00 (cinco mil reais), em 3 (três) parcelas mensais e sucessivas de R$ 1.666,66, sendo a última de R$ 1.666,68, devidos independentemente do resultado');
  assert.match(h({ modalidade: 'fixo', valor_centavos: 300000, parcelas: 1 }), /em parcela única/);
  assert.match(h({ modalidade: 'entrada_exito', entrada_centavos: 150000, percentual: 20 }), /^R\$ 1\.500,00 \(mil e quinhentos reais\) na assinatura deste contrato.* e 20% \(vinte por cento\)/);
});

test('opções: valores fora da faixa voltam ao padrão, chave estranha some e chaves não viram variável', async () => {
  const { lerOpcoes } = await import('../src/doc/gerador.js');
  const o = lerOpcoes({ area: 'x', objeto: 'cobrar {{ cliente_cpf }} da ré', honorarios: { percentual: 80, parcelas_beneficio: 99, parcelas: 0, modalidade: 'gratis', valor_centavos: -5 }, outro_regime: { recebe: 'sim', inicio: '31/12/2020', orgao: 'x'.repeat(500) }, injetado: true });
  assert.equal(o.area, 'previdenciario');
  assert.equal(o.objeto, 'cobrar  cliente_cpf  da ré');
  assert.deepEqual(o.honorarios, { modalidade: 'exito', percentual: 30, parcelas_beneficio: 0, valor_centavos: 0, parcelas: 1, entrada_centavos: 0 });
  assert.equal(o.outro_regime.recebe, false);
  assert.equal(o.outro_regime.inicio, null);
  assert.equal(o.outro_regime.orgao.length, 160);
  assert.equal(o.injetado, undefined);
  assert.equal(lerOpcoes(null).area, 'previdenciario');
});

let dono, secretaria, completa, incompleta, empresa;
test('preparo: escritório com perfil e OAB, e três clientes', async () => {
  const c = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Fictício do Kit', nome: 'Helena Fictícia Advogada', email: 'dona-kit@exemplo.test', senha: 'SenhaForte2026!' } });
  assert.equal(c.status, 201, JSON.stringify(c.dados));
  dono = c.cookie;
  const perfil = await req('PUT', '/api/doc/escritorio-perfil', { cookie: dono, corpo: { nome_exibicao: 'Fictícia Advocacia', cidade: 'Recife', uf: 'PE', email: 'contato@exemplo.test', logradouro: 'Rua das Flores', numero: '100', bairro: 'Centro', cep: '50000-000' } });
  assert.equal(perfil.status, 200, JSON.stringify(perfil.dados));
  const o = await req('POST', '/api/doc/outorgados', { cookie: dono, corpo: { nome: 'Helena Fictícia Advogada', oab: '00.001/PE', sexo: 'F', nacionalidade: 'brasileira', estado_civil: 'casado' } });
  assert.equal(o.status, 201, JSON.stringify(o.dados));
  const s = await req('POST', '/api/equipe', { cookie: dono, corpo: { nome: 'Pessoa Secretaria', email: 'sec-kit@exemplo.test', papel: 'secretaria' } });
  secretaria = (await req('POST', '/api/auth/entrar', { corpo: { email: 'sec-kit@exemplo.test', senha: s.dados.senha_provisoria } })).cookie;
  const novo = async (corpo, dados) => {
    const r = await req('POST', '/api/clientes', { cookie: dono, corpo });
    assert.equal(r.status, 201, JSON.stringify(r.dados));
    const id = r.dados.cliente?.id ?? r.dados.id;
    if (dados) assert.equal((await req('PUT', `/api/clientes/${id}/dados`, { cookie: dono, corpo: dados })).status, 200);
    return id;
  };
  completa = await novo({ nome: 'Maria Exemplo da Silva', cpf_cnpj: '529.982.247-25', telefone: '(81) 99999-0000', email: 'maria@exemplo.test' },
    { sexo: 'F', nacionalidade: 'brasileira', estado_civil: 'viuvo', profissao: 'costureira', nit: '123.45678.90-1', logradouro: 'Rua do Sol', numero: '10', bairro: 'Boa Vista', cidade: 'Recife', uf: 'PE', cep: '50050-000' });
  incompleta = await novo({ nome: 'João Sem Cadastro' });
  empresa = await novo({ nome: 'Empresa Fictícia Ltda', tipo_pessoa: 'PJ', cpf_cnpj: '11.222.333/0001-81', endereco: 'Av. Central, 500, Recife/PE' });
});

test('itens: o que se aplica a cada cliente e o que falta, em linguagem de tela', async () => {
  const a = await req('GET', `/api/gerador/itens?cliente_id=${completa}`, { cookie: dono });
  assert.equal(a.status, 200, JSON.stringify(a.dados));
  assert.deepEqual(a.dados.itens.map((i) => [i.tipo, i.padrao, i.faltando.length]), [['procuracao', true, 0], ['contrato_honorarios', true, 0], ['declaracao_hipossuficiencia', true, 0], ['declaracao_outro_regime', false, 0], ['termo_renuncia', false, 0]]);
  assert.deepEqual(a.dados.advogados, ['Helena Fictícia Advogada']);
  assert.deepEqual(a.dados.avisos, []);
  assert.equal(a.dados.padrao.honorarios.percentual, 30);
  const b = await req('GET', `/api/gerador/itens?cliente_id=${incompleta}`, { cookie: dono });
  assert.deepEqual(b.dados.itens[0].faltando.map((f) => f.campo), ['documento', 'endereco']);
  assert.deepEqual(b.dados.itens[2].faltando.map((f) => f.rotulo), ['CPF do cliente', 'Endereço do cliente']);
  assert.match(b.dados.avisos[0], /o\(a\)/);
  const e = await req('GET', `/api/gerador/itens?cliente_id=${empresa}`, { cookie: dono });
  assert.deepEqual(e.dados.itens.map((i) => i.tipo), ['procuracao', 'contrato_honorarios'], 'pessoa jurídica não tem declarações de pessoa física');
  assert.equal((await req('GET', '/api/gerador/itens?cliente_id=999999', { cookie: dono })).status, 404);
  assert.equal((await req('GET', '/api/gerador/itens', { cookie: dono })).status, 400);
});

test('procuração: cadastro completo sai sem variável pendente, com concordância e os poderes do art. 105', async () => {
  const p = await previa(dono, completa, 'procuracao');
  assert.deepEqual(p.pendentes, []);
  assert.ok(!/\{\{|\}\}/.test(p.texto), 'nenhuma variável impressa');
  assert.ok(!/o\(a\)|\(a\)|\(as\)/.test(p.texto), `sem forma dupla quando o sexo é conhecido: ${p.texto.match(/.{20}\(a\).{20}/)?.[0]}`);
  assert.match(p.texto, /OUTORGANTE: MARIA EXEMPLO DA SILVA, brasileira, viúva, costureira/);
  assert.match(p.texto, /inscrita no CPF sob o nº 529\.982\.247-25/);
  assert.match(p.texto, /OUTORGADA: HELENA FICTÍCIA ADVOGADA, brasileira, casada, advogada, inscrita na OAB sob o nº 00\.001\/PE/);
  assert.match(p.texto, /integrante do escritório Fictícia Advocacia, endereço eletrônico contato@exemplo\.test\./);
  assert.match(p.texto, /a outorgante nomeia e constitui a outorgada sua bastante procuradora/);
  for (const poder of ['receber citação', 'confessar', 'reconhecer a procedência do pedido', 'transigir', 'desistir', 'renunciar ao direito sobre o qual se funda a ação', 'receber e dar quitação', 'firmar compromisso', 'assinar declaração de hipossuficiência econômica']) assert.ok(p.texto.includes(poder), poder);
  assert.match(p.texto, /levantar requisições de pequeno valor, precatórios e alvarás, nos termos do art\. 105 do Código de Processo Civil\./);
  assert.match(p.texto, /Recife, \d{1,2}º? de \p{L}+ de \d{4}\./u);
  const geral = await previa(dono, completa, 'procuracao', { area: 'geral', substabelecer: 'vedado' });
  assert.ok(!geral.texto.includes('INSS') && !geral.texto.includes('Juizado'));
  assert.match(geral.texto, /representar a outorgante em juízo e fora dele/);
  assert.match(geral.texto, /É vedado o substabelecimento\./);
});

test('sem sexo no cadastro: formas "o(a)"; sem cidade nem escritório as frases opcionais somem sem deixar vírgula solta', async () => {
  await pglite.exec('RESET ROLE');
  await pglite.query(`UPDATE clientes SET cpf_cnpj = '11144477735', endereco = 'Rua Um, 1, Olinda/PE' WHERE id = $1`, [incompleta]);
  await pglite.exec('SET ROLE rito_app');
  const p = await previa(dono, incompleta, 'procuracao');
  assert.deepEqual(p.pendentes, []);
  assert.match(p.texto, /o\(a\) outorgante nomeia/);
  assert.ok(!/, ,|,\.| \./.test(p.texto), 'sem pontuação quebrada');
});

test('contrato: cláusulas, honorários das opções, foro do escritório e objeto com o processo', async () => {
  const c = await previa(dono, completa, 'contrato_honorarios', { honorarios: { percentual: 25, parcelas_beneficio: 3 }, despesas: 'escritorio' });
  assert.deepEqual(c.pendentes, []);
  assert.match(c.texto, /CONTRATADA: HELENA FICTÍCIA ADVOGADA/);
  assert.match(c.texto, /25% \(vinte e cinco por cento\) sobre o proveito econômico obtido.*acrescidos do valor de 3 \(três\) parcelas mensais do benefício/);
  assert.match(c.texto, /art\. 22, § 4º, da Lei nº 8\.906\/1994/);
  assert.match(c.texto, /art\. 48, § 2º, do Código de Ética e Disciplina da OAB/);
  assert.match(c.texto, /art\. 50 do Código de Ética e Disciplina da OAB/);
  assert.match(c.texto, /serão adiantadas pela parte CONTRATADA e reembolsadas ao final/);
  assert.match(c.texto, /foro da comarca de Recife\/PE/);
  assert.equal((c.texto.match(/CLÁUSULA \dª/g) || []).length, 8);
  const livre = await previa(dono, completa, 'contrato_honorarios', { area: 'geral', objeto: 'a cobrança judicial de aluguéis em atraso', honorarios: { modalidade: 'fixo', valor_centavos: 300000, parcelas: 2 } });
  assert.match(livre.texto, /para a cobrança judicial de aluguéis em atraso, compreendendo/);
  assert.match(livre.texto, /R\$ 3\.000,00 \(três mil reais\), em 2 \(duas\) parcelas mensais e sucessivas de R\$ 1\.500,00, devidos independentemente do resultado\./);
});

test('declarações e termo: fundamentos certos, variante recebe / não recebe e NIT', async () => {
  const h = await previa(dono, completa, 'declaracao_hipossuficiencia');
  assert.deepEqual(h.pendentes, []);
  assert.match(h.texto, /arts\. 98 e 99, § 3º, do Código de Processo Civil e da Lei nº 7\.115\/1983/);
  assert.match(h.texto, /art\. 100, parágrafo único, do Código de Processo Civil/);
  assert.match(h.texto, /CPF 529\.982\.247-25$/);
  const nao = await previa(dono, completa, 'declaracao_outro_regime');
  assert.match(nao.texto, /^DECLARAÇÃO DE RECEBIMENTO DE PENSÃO OU APOSENTADORIA EM OUTRO REGIME DE PREVIDÊNCIA/);
  assert.match(nao.texto, /, inscrita no NIT sob o nº 123\.45678\.90-1, declaro/);
  assert.match(nao.texto, /NÃO RECEBO aposentadoria nem pensão de outro regime de previdência\./);
  const sim = await previa(dono, completa, 'declaracao_outro_regime', { outro_regime: { recebe: true, beneficio: 'pensao', ente: 'municipal', servidor: 'civil', inicio: '2018-03-05', orgao: 'Instituto de Previdência Fictício' } });
  assert.deepEqual(sim.pendentes, []);
  assert.match(sim.texto, /RECEBO pensão de outro regime de previdência/);
  assert.match(sim.texto, /Ente de origem: municipal\.\nTipo de servidor: civil\.\nData de início do benefício no outro regime: 05\/03\/2018\.\nÓrgão responsável pelo pagamento: Instituto de Previdência Fictício\./);
  const incompleto = await previa(dono, completa, 'declaracao_outro_regime', { outro_regime: { recebe: true } });
  assert.deepEqual(incompleto.pendentes.map((x) => x.chave).sort(), ['kit_beneficio_inicio', 'kit_beneficio_orgao']);
  const t = await previa(dono, completa, 'termo_renuncia');
  assert.deepEqual(t.pendentes, []);
  assert.match(t.texto, /parte autora da ação a ser ajuizada/);
  assert.match(t.texto, /Tema Repetitivo nº 1\.030\./);
  assert.match(t.texto, /Súmula nº 17 da Turma Nacional de Uniformização/);
  assert.match(t.texto, /recebeu da advogada os esclarecimentos/);
  assert.match(t.texto, /HELENA FICTÍCIA ADVOGADA – OAB nº 00\.001\/PE$/);
});

let kit;
test('gerar o kit padrão: três peças editáveis, três PDFs nos documentos do cliente e o registro do kit', async () => {
  const r = await req('POST', '/api/gerador/gerar', { cookie: dono, corpo: { cliente_id: completa, itens: ['procuracao', 'contrato_honorarios', 'declaracao_hipossuficiencia'] } });
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  kit = r.dados;
  assert.equal(kit.modo, 'pdf');
  assert.deepEqual(kit.itens.map((i) => i.tipo), ['procuracao', 'contrato_honorarios', 'declaracao_hipossuficiencia']);
  assert.equal(kit.itens[0].nome_arquivo, 'Procuração - Maria Exemplo da Silva.pdf');
  const peca = await req('GET', `/api/pecas/${kit.itens[0].peca_id}`, { cookie: dono });
  assert.equal(peca.status, 200);
  assert.equal(peca.dados.peca.tipo, 'procuracao');
  assert.deepEqual(peca.dados.pendentes, []);
  const { lerArquivo } = await import('../src/arquivos.js');
  const conta = (await req('GET', '/api/eu', { cookie: dono })).dados;
  const contaId = conta.conta?.id ?? conta.usuario.conta_id;
  for (const i of kit.itens) {
    const a = await db.comConta(contaId, () => lerArquivo(i.documento_id));
    assert.equal(a.buf.subarray(0, 5).toString('ascii'), '%PDF-');
    assert.ok(a.buf.length > 1500);
    assert.equal(a.doc.cliente_id, completa);
  }
  await pglite.exec('RESET ROLE');
  const reg = (await pglite.query('SELECT modo, itens FROM doc_kits WHERE id = $1', [kit.kit_id])).rows[0];
  const aud = (await pglite.query(`SELECT depois FROM auditoria WHERE acao = 'gerador.kit'`)).rows;
  await pglite.exec('SET ROLE rito_app');
  assert.equal(reg.itens.length, 3);
  assert.ok(!JSON.stringify([reg, aud]).includes('Maria'), 'registro e auditoria sem dado pessoal');
});

test('falta de cadastro ou de opção: 409 com a lista, e NADA é criado (tudo ou nada)', async () => {
  await pglite.exec('RESET ROLE');
  await pglite.query('UPDATE clientes SET cpf_cnpj = NULL WHERE id = $1', [incompleta]);
  const antes = (await pglite.query('SELECT (SELECT count(*) FROM pecas)::int AS p, (SELECT count(*) FROM documentos_arquivos)::int AS d, (SELECT count(*) FROM doc_kits)::int AS k')).rows[0];
  await pglite.exec('SET ROLE rito_app');
  const r = await req('POST', '/api/gerador/gerar', { cookie: dono, corpo: { cliente_id: incompleta, itens: ['procuracao', 'declaracao_hipossuficiencia'] } });
  assert.equal(r.status, 409);
  assert.deepEqual(r.dados.faltando.map((f) => [f.tipo, f.faltando]), [['procuracao', ['CPF ou CNPJ do cliente']], ['declaracao_hipossuficiencia', ['CPF do cliente']]]);
  // a procuração da cliente completa estaria ok, mas a declaração "recebe" sem os dados segura o kit inteiro
  const meio = await req('POST', '/api/gerador/gerar', { cookie: dono, corpo: { cliente_id: completa, itens: ['procuracao', 'declaracao_outro_regime'], opcoes: { outro_regime: { recebe: true } } } });
  assert.equal(meio.status, 409);
  assert.deepEqual(meio.dados.faltando[0].faltando, ['Dados do benefício recebido no outro regime', 'Dados do benefício recebido no outro regime']);
  const fixo = await req('POST', '/api/gerador/gerar', { cookie: dono, corpo: { cliente_id: completa, itens: ['contrato_honorarios'], opcoes: { honorarios: { modalidade: 'fixo' } } } });
  assert.deepEqual(fixo.dados.faltando[0].faltando, ['Valor dos honorários']);
  assert.equal((await req('POST', '/api/gerador/gerar', { cookie: dono, corpo: { cliente_id: completa, itens: [] } })).status, 400);
  assert.equal((await req('POST', '/api/gerador/gerar', { cookie: dono, corpo: { cliente_id: completa, itens: ['apagar_tudo'] } })).status, 400);
  assert.equal((await req('POST', '/api/gerador/gerar', { cookie: dono, corpo: { cliente_id: empresa, itens: ['declaracao_hipossuficiencia'] } })).status, 409);
  await pglite.exec('RESET ROLE');
  const depois = (await pglite.query('SELECT (SELECT count(*) FROM pecas)::int AS p, (SELECT count(*) FROM documentos_arquivos)::int AS d, (SELECT count(*) FROM doc_kits)::int AS k')).rows[0];
  await pglite.exec('SET ROLE rito_app');
  assert.deepEqual(depois, antes);
});

test('modo assinatura: um envelope por documento, com o cliente como signatário e o link para enviar', async () => {
  const r = await req('POST', '/api/gerador/gerar', { cookie: dono, corpo: { cliente_id: completa, itens: ['procuracao', 'declaracao_hipossuficiencia'], modo: 'assinatura' } });
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  assert.equal(r.dados.itens.length, 2);
  for (const i of r.dados.itens) { assert.ok(i.envelope_id, JSON.stringify(i)); assert.match(i.link_assinatura, /^https:\/\/openjus\.exemplo\.test\/assinar\//); }
  const env = await req('GET', '/api/assinaturas?situacao=aguardando', { cookie: dono });
  assert.equal(env.dados.envelopes.length, 2);
  assert.ok(env.dados.envelopes.every((e) => e.cliente_id === completa && e.total === 1));
});

test('lembrar como padrão do escritório: vale para o próximo kit e não guarda nada do cliente', async () => {
  const r = await req('POST', '/api/gerador/gerar', { cookie: dono, corpo: { cliente_id: completa, itens: ['contrato_honorarios'], lembrar: true, opcoes: { honorarios: { percentual: 20 }, outro_regime: { recebe: true, orgao: 'Órgão Fictício' }, objeto: 'coisa deste cliente' } } });
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  const p = (await req('GET', '/api/gerador/padrao', { cookie: dono })).dados.padrao;
  assert.equal(p.honorarios.percentual, 20);
  assert.equal(p.outro_regime.recebe, false);
  assert.equal(p.objeto, '');
  assert.match((await previa(dono, completa, 'contrato_honorarios')).texto, /20% \(vinte por cento\)/);
  assert.equal((await req('PUT', '/api/gerador/padrao', { cookie: dono, corpo: { honorarios: { percentual: 30 } } })).dados.padrao.honorarios.percentual, 30);
  const alto = await req('POST', '/api/gerador/gerar', { cookie: dono, corpo: { cliente_id: completa, itens: ['contrato_honorarios'], opcoes: { honorarios: { percentual: 40 } } } });
  assert.match(alto.dados.avisos[0], /acima de 30%/);
});

test('sem outorgado cadastrado: entra o advogado logado com OAB; sem OAB nenhuma, o kit avisa o que falta', async () => {
  const b = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Sem OAB', nome: 'Dono Sem OAB', email: 'dono-kit-b@exemplo.test', senha: 'SenhaForte2026!' } });
  const cl = await req('POST', '/api/clientes', { cookie: b.cookie, corpo: { nome: 'Cliente do Outro Escritório', cpf_cnpj: '111.444.777-35', endereco: 'Rua Dois, 2, Olinda/PE' } });
  const id = cl.dados.cliente?.id ?? cl.dados.id;
  const itens = await req('GET', `/api/gerador/itens?cliente_id=${id}`, { cookie: b.cookie });
  assert.deepEqual(itens.dados.itens[0].faltando.map((f) => f.campo), ['advogado']);
  assert.deepEqual(itens.dados.advogados, []);
  assert.equal((await req('POST', '/api/gerador/gerar', { cookie: b.cookie, corpo: { cliente_id: id, itens: ['procuracao'] } })).status, 409);
  await pglite.exec('RESET ROLE');
  await pglite.query(`UPDATE usuarios SET oab = '00.002/PE' WHERE email = 'dono-kit-b@exemplo.test'`);
  await pglite.exec('SET ROLE rito_app');
  const p = await previa(b.cookie, id, 'procuracao');
  assert.match(p.texto, /OUTORGADO\(A\): DONO SEM OAB, advogado\(a\), inscrito\(a\) na OAB sob o nº 00\.002\/PE, integrante do escritório Escritório Sem OAB\./);
  assert.match(p.texto, /^\d{1,2}º? de \p{L}+ de \d{4}\.$/mu, 'sem cidade, só a data');
  // isolamento: o outro escritório não gera para cliente alheio
  assert.equal((await req('GET', `/api/gerador/itens?cliente_id=${completa}`, { cookie: b.cookie })).status, 404);
  assert.equal((await req('POST', '/api/gerador/gerar', { cookie: b.cookie, corpo: { cliente_id: completa, itens: ['procuracao'] } })).status, 404);
});

test('permissões: secretaria não gera documento jurídico; sem login, 401; só advogado muda o padrão', async () => {
  assert.equal((await req('GET', `/api/gerador/itens?cliente_id=${completa}`, { cookie: secretaria })).status, 403);
  assert.equal((await req('POST', '/api/gerador/gerar', { cookie: secretaria, corpo: { cliente_id: completa, itens: ['procuracao'] } })).status, 403);
  assert.equal((await req('GET', `/api/gerador/itens?cliente_id=${completa}`)).status, 401);
  const e = await req('POST', '/api/equipe', { cookie: dono, corpo: { nome: 'Pessoa Estagiária', email: 'est-kit@exemplo.test', papel: 'estagiario' } });
  const est = (await req('POST', '/api/auth/entrar', { corpo: { email: 'est-kit@exemplo.test', senha: e.dados.senha_provisoria } })).cookie;
  assert.equal((await req('PUT', '/api/gerador/padrao', { cookie: est, corpo: { honorarios: { percentual: 10 } } })).status, 403);
  const g = await req('POST', '/api/gerador/gerar', { cookie: est, corpo: { cliente_id: completa, itens: ['procuracao'], lembrar: true, opcoes: { honorarios: { percentual: 10 } } } });
  assert.equal(g.status, 201, 'estagiário gera');
  assert.equal((await req('GET', '/api/gerador/padrao', { cookie: dono })).dados.padrao.honorarios.percentual, 30, 'mas não muda o padrão do escritório');
});
