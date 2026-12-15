// Testes de ouro das variáveis dos documentos (src/doc): formatos, concordância de gênero, qualificação, resolução e
// compatibilidade com as chaves antigas (com ponto). Tudo puro, sem banco. Dados fictícios.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { numeroPorExtenso, moeda, moedaExtenso, valorPorExtenso, percentualExtenso, inteiroExtenso, dataBR, dataPorExtenso, idade, telefoneBR, enderecoEmLinha, listaComE, hojeIso } from '../src/doc/formatos.js';
import { flexao, estadoCivil, nacionalidade, FLEXOES } from '../src/doc/genero.js';
import { normalizarChave, grupoDe } from '../src/doc/chaves.js';
import { resolver, resolverDoc, qualificacao, valoresPorChave, CATALOGO, aliasesDe, chaveLivreValida } from '../src/doc/variaveis.js';
import { validarDoc, camposPendentes } from '../src/pecas-doc.js';
import { MODELOS_PADRAO } from '../src/pecas-modelos.js';

const MARIA = { id: 1, nome: 'Maria Exemplo da Silva', tipo_pessoa: 'PF', cpf_cnpj: '52998224725', telefone: '5581900000000', email: 'maria@exemplo.test',
  endereco: 'Rua Antiga, 5, Recife/PE', banco: 'Banco Exemplo', agencia: '0001', conta_bancaria: '12345-6', conta_tipo: 'corrente', pix_chave: 'maria@exemplo.test', titular_nome: null,
  dados: { sexo: 'F', nacionalidade: 'brasileiro', estado_civil: 'viuvo', profissao: 'Costureira', data_nascimento: '1960-03-15', nome_mae: 'Ana Exemplo', rg: '1234567', rg_orgao: 'SSP/PE',
    nit: '123.45678.90-1', cep: '50000000', logradouro: 'Rua Exemplo', numero: '100', complemento: 'apto 2', bairro: 'Bairro Exemplo', cidade: 'Recife', uf: 'PE' } };
const ctx = (extra = {}) => ({ hoje: '2026-12-14', conta: { nome: 'Exemplo Advocacia' }, perfil: { cidade: 'Recife', uf: 'PE', logradouro: 'Av. Exemplo', numero: '1', email: 'contato@exemplo.test' }, cidadeLegada: null, custom: [],
  cliente: MARIA, processo: { numero_cnj: '0000000-00.2026.4.05.8300', orgao_julgador: '12ª Vara Federal do Recife', classe: 'Procedimento Comum', tribunal: 'trf5', valor_causa_centavos: 1000000 },
  advogado: { nome: 'João Exemplo Pereira', oab: '00.000/PE' }, outorgados: [], manuais: {}, ...extra });
const doc = (...textos) => validarDoc({ versao: 1, blocos: textos.map((x) => ({ t: 'p', c: [{ x }] })) });
const textoDe = (d) => d.blocos.map((b) => (b.c || []).map((t) => t.x).join('')).join('\n');

test('T-FMT: número, dinheiro, percentual e data por extenso', () => {
  for (const [n, esperado] of [[0, 'zero'], [1, 'um'], [16, 'dezesseis'], [21, 'vinte e um'], [100, 'cem'], [101, 'cento e um'], [999, 'novecentos e noventa e nove'],
    [1000, 'mil'], [1001, 'mil e um'], [1100, 'mil e cem'], [1200, 'mil e duzentos'], [1234, 'mil, duzentos e trinta e quatro'], [2000, 'dois mil'], [10000, 'dez mil'],
    [100000, 'cem mil'], [1000000, 'um milhão'], [1000200, 'um milhão e duzentos'], [1234567, 'um milhão, duzentos e trinta e quatro mil, quinhentos e sessenta e sete'],
    [2000000000, 'dois bilhões'], [1000000000000, 'um trilhão']]) assert.equal(numeroPorExtenso(n), esperado, String(n));
  assert.throws(() => numeroPorExtenso(-1), RangeError);
  assert.throws(() => numeroPorExtenso(1.5), RangeError);
  // os casos da especificação (Apêndice D), em centavos
  assert.equal(moedaExtenso(0), 'R$ 0,00 (zero real)');
  assert.equal(moedaExtenso(1), 'R$ 0,01 (um centavo)');
  assert.equal(moedaExtenso(100), 'R$ 1,00 (um real)');
  assert.equal(moedaExtenso(10000), 'R$ 100,00 (cem reais)');
  assert.equal(moedaExtenso(10100), 'R$ 101,00 (cento e um reais)');
  assert.equal(moedaExtenso(123456), 'R$ 1.234,56 (mil, duzentos e trinta e quatro reais e cinquenta e seis centavos)');
  assert.equal(moedaExtenso(100000000), 'R$ 1.000.000,00 (um milhão de reais)');
  assert.equal(moedaExtenso(200000000), 'R$ 2.000.000,00 (dois milhões de reais)');
  assert.equal(valorPorExtenso(120000000), 'um milhão e duzentos mil reais'); // "de" só depois de milhão cheio
  assert.equal(valorPorExtenso(300000), 'três mil reais');
  assert.equal(moeda(-1050), '-R$ 10,50');
  assert.ok(!moeda(123456).includes(' '), 'espaço comum, não o inseparável');
  assert.equal(percentualExtenso(30), '30% (trinta por cento)');
  assert.equal(percentualExtenso(12.5), '12,5% (doze vírgula cinco por cento)');
  assert.equal(inteiroExtenso(3), '3 (três)');
  assert.equal(dataBR('2026-03-10'), '10/03/2026');
  assert.equal(dataPorExtenso('2026-12-14'), '14 de dezembro de 2026');
  assert.equal(dataPorExtenso('2026-03-01'), '1º de março de 2026');
  assert.equal(dataBR(null), '');
  // idade: no dia do aniversário já conta; na véspera, não
  assert.equal(idade('1960-03-15', '2026-03-15'), 66);
  assert.equal(idade('1960-03-15', '2026-03-14'), 65);
  assert.equal(idade('2030-01-01', '2026-03-14'), null);
  assert.equal(hojeIso('America/Sao_Paulo', new Date('2026-12-15T01:30:00Z')), '2026-12-14'); // ainda é dia 14 no Brasil
  assert.equal(telefoneBR('5581900000000'), '(81) 90000-0000');
  assert.equal(telefoneBR('8130000000'), '(81) 3000-0000');
  assert.equal(enderecoEmLinha(MARIA.dados), 'Rua Exemplo, nº 100, apto 2, Bairro Exemplo, Recife/PE, CEP 50000-000');
  assert.equal(enderecoEmLinha({ logradouro: 'Rua Só', cidade: 'Olinda' }), 'Rua Só, Olinda');
  assert.equal(enderecoEmLinha({ cidade: 'Olinda' }), null);
  assert.equal(listaComE(['A', 'B', 'C']), 'A, B e C');
  assert.equal(listaComE(['A']), 'A');
});

test('T-GEN: concordância de gênero sem partir palavra', () => {
  assert.deepEqual(['nascido', 'inscrito', 'segurado', 'autor', 'portador'].map((n) => flexao(n, 'F')), ['nascida', 'inscrita', 'segurada', 'autora', 'portadora']);
  assert.deepEqual(['nascido', 'inscrito', 'segurado', 'autor'].map((n) => flexao(n, 'M')), ['nascido', 'inscrito', 'segurado', 'autor']);
  assert.deepEqual(['nascido', 'inscrito', 'segurado', 'autor', 'o_a'].map((n) => flexao(n, null)), ['nascido(a)', 'inscrito(a)', 'segurado(a)', 'autor(a)', 'o(a)']);
  // nenhuma forma sai partida ("nascid o/a") nem com barra
  for (const nome of Object.keys(FLEXOES)) for (const s of ['M', 'F', null]) assert.doesNotMatch(flexao(nome, s), /\s|\//, `${nome}/${s}`);
  assert.equal(estadoCivil('viuvo', 'F'), 'viúva');
  assert.equal(estadoCivil('casado', null), 'casado(a)');
  assert.equal(estadoCivil('uniao_estavel', 'F'), 'em união estável');
  assert.equal(estadoCivil('inexistente', 'F'), null);
  assert.equal(nacionalidade('Brasileiro', 'F'), 'brasileira');
  assert.equal(nacionalidade('brasileiro(a)', null), 'brasileiro(a)');
  assert.equal(nacionalidade('brasileiro(a)', 'M'), 'brasileiro');
  assert.equal(nacionalidade('belga', 'M'), 'belga'); // terminada em "a" não tem masculino em "o": fica como veio
  assert.equal(nacionalidade('norte-americana', 'M'), 'norte-americana');
  assert.equal(nacionalidade('', 'F'), null);
});

test('T-QUAL: qualificação completa, parcial, pessoa jurídica e incapaz', () => {
  assert.equal(qualificacao(MARIA), 'MARIA EXEMPLO DA SILVA, brasileira, viúva, costureira, nascida em 15/03/1960, portadora do RG nº 1234567 SSP/PE e inscrita no CPF sob o nº 529.982.247-25, '
    + 'filha de ANA EXEMPLO, residente e domiciliada em Rua Exemplo, nº 100, apto 2, Bairro Exemplo, Recife/PE, CEP 50000-000, endereço eletrônico maria@exemplo.test');
  assert.equal(qualificacao(MARIA, { curta: true }), 'MARIA EXEMPLO DA SILVA, brasileira, viúva, costureira, inscrita no CPF sob o nº 529.982.247-25');
  // só o nome: resolve só com o nome, sem vírgula sobrando
  assert.equal(qualificacao({ nome: 'José Só', tipo_pessoa: 'PF', dados: null }), 'JOSÉ SÓ');
  // sem cadastro estruturado: igual ao que o editor já gerava antes (formas "(a)" e o endereço em linha)
  assert.equal(qualificacao({ nome: 'Maria Exemplo', tipo_pessoa: 'PF', cpf_cnpj: '52998224725', endereco: 'Rua Exemplo, 10, São Paulo/SP', dados: null }),
    'MARIA EXEMPLO, inscrito(a) no CPF sob o nº 529.982.247-25, residente e domiciliado(a) em Rua Exemplo, 10, São Paulo/SP');
  // sem profissão e sem estado civil: nada de ", ,"
  const semMeio = qualificacao({ ...MARIA, dados: { ...MARIA.dados, profissao: null, estado_civil: null } });
  assert.match(semMeio, /^MARIA EXEMPLO DA SILVA, brasileira, nascida em/);
  assert.doesNotMatch(semMeio, /, ,|,,|  /);
  // RG sem CPF e CPF sem RG
  assert.match(qualificacao({ ...MARIA, cpf_cnpj: null }), /portadora do RG nº 1234567 SSP\/PE, filha de/);
  assert.match(qualificacao({ ...MARIA, dados: { ...MARIA.dados, rg: null } }), /nascida em 15\/03\/1960, inscrita no CPF sob/);
  // pessoa jurídica: forma neutra, sede, sem "residente e domiciliado"
  const pj = qualificacao({ nome: 'Empresa Exemplo Ltda', tipo_pessoa: 'PJ', cpf_cnpj: '11222333000181', endereco: 'Av. Exemplo, 1, Recife/PE', dados: { sexo: 'M' } });
  assert.equal(pj, 'EMPRESA EXEMPLO LTDA, pessoa jurídica de direito privado, inscrita no CNPJ sob o nº 11.222.333/0001-81, com sede em Av. Exemplo, 1, Recife/PE');
  // incapaz com representante
  const menor = qualificacao({ nome: 'Pedro Exemplo', tipo_pessoa: 'PF', dados: { sexo: 'M', data_nascimento: '2015-01-10', representante: { nome: 'Ana Exemplo', cpf: '52998224725', qualidade: 'mae' } } });
  assert.equal(menor, 'PEDRO EXEMPLO, nascido em 10/01/2015, neste ato representado por sua mãe, ANA EXEMPLO, inscrito(a) no CPF sob o nº 529.982.247-25');
});

test('T-VAR-1: chave antiga (com ponto) e nova dão o mesmo texto; campo vazio fica literal', () => {
  const c = ctx();
  for (const [antiga, nova] of [['cliente.nome', 'cliente_nome'], ['cliente.documento', 'cliente_cpf_cnpj'], ['processo.vara', 'processo_orgao'], ['data', 'data_hoje'],
    ['data_extenso', 'data_hoje_extenso'], ['escritorio.cidade', 'escritorio_cidade'], ['advogado.oab', 'advogado_oab'], ['cliente.pix', 'cliente_chave_pix'],
    ['cliente.conta', 'cliente_conta_bancaria'], ['cliente.titular', 'cliente_titular_conta'], ['cliente.qualificacao', 'cliente_qualificacao'], ['processo.tribunal', 'processo_tribunal']]) {
    assert.equal(normalizarChave(antiga), nova);
    const r = resolverDoc(doc(`A {{${antiga}}} B {{ ${nova} }} C`), c);
    const [, a, b] = /^A (.+) B (.+) C$/s.exec(textoDe(r.doc));
    assert.equal(a, b, antiga);
    assert.ok(a && !a.includes('{{'), antiga);
  }
  assert.equal(resolver('cliente_nome', c).valor, 'MARIA EXEMPLO DA SILVA');
  assert.equal(resolver('processo_orgao', c).valor, '12ª VARA FEDERAL DO RECIFE');
  assert.equal(resolver('processo_tribunal', c).valor, 'TRF5');
  assert.equal(resolver('processo_valor_causa_extenso', c).valor, 'R$ 10.000,00 (dez mil reais)');
  assert.equal(resolver('data_local_extenso', c).valor, 'Recife, 14 de dezembro de 2026');
  assert.equal(resolver('cliente_idade', c).valor, '66');
  assert.equal(resolver('cliente_titular_conta', c).valor, 'Maria Exemplo da Silva'); // sem titular diferente, é o próprio cliente
  assert.equal(resolver('cliente_dados_bancarios', c).valor, 'Banco Exemplo, agência 0001, conta corrente nº 12345-6');
  assert.equal(resolver('cliente_nit_frase', c).valor, 'inscrita no NIT sob o nº 123.45678.90-1');
  assert.equal(resolver('advogado_oab_uf', c).valor, 'PE');
  assert.equal(resolver('outorgados_nomes', c).valor, 'JOÃO EXEMPLO PEREIRA'); // sem outorgados cadastrados, é quem assina
  assert.match(resolver('advogado_qualificacao', c).valor, /^JOÃO EXEMPLO PEREIRA, advogado\(a\), inscrito\(a\) na OAB sob o nº 00\.000\/PE, com escritório em Av\. Exemplo, nº 1, Recife\/PE$/);
  // cliente sem CPF: a variável permanece no texto e entra em pendentes com o motivo
  const semCpf = resolverDoc(doc('CPF: {{ cliente_cpf }}.'), ctx({ cliente: { ...MARIA, cpf_cnpj: null } }));
  assert.equal(textoDe(semCpf.doc), 'CPF: {{ cliente_cpf }}.');
  assert.deepEqual(semCpf.pendentes, [{ chave: 'cliente_cpf', rotulo: 'CPF', motivo: 'campo_vazio' }]);
  // sem cliente, sem processo
  assert.equal(resolver('cliente_nome', ctx({ cliente: null })).motivo, 'sem_cliente');
  assert.equal(resolver('processo_numero', ctx({ processo: null })).motivo, 'sem_processo');
  // concordância sempre resolve quando há cliente, mesmo sem sexo no cadastro
  assert.equal(resolver('cliente_nascido', ctx({ cliente: { ...MARIA, dados: null } })).valor, 'nascido(a)');
  assert.equal(resolver('cliente_o_a_sufixo', c).valor, 'a');
});

test('T-VAR-2, 3 e 4: idempotência, valor digitado vence o cadastro e variável desconhecida fica', () => {
  const c = ctx();
  const d0 = doc('{{ cliente_nome }}, vara {{ processo_orgao }}, {{ foo_bar }} e {{ cliente_rg_emissao }}.');
  const r1 = resolverDoc(d0, c);
  const r2 = resolverDoc(r1.doc, c);
  assert.deepEqual(r2.doc, r1.doc);
  assert.deepEqual(r2.pendentes, r1.pendentes);
  assert.deepEqual(r1.pendentes.map((p) => [p.chave, p.motivo]), [['foo_bar', 'desconhecida'], ['cliente_rg_emissao', 'campo_vazio']]);
  assert.match(textoDe(r1.doc), /\{\{ foo_bar \}\}/);
  // o trecho resolvido guarda de que variável veio (f), para poder atualizar depois
  assert.ok(r1.doc.blocos[0].c.some((t) => t.f === 'cliente_nome' && t.x === 'MARIA EXEMPLO DA SILVA'));
  // trecho com f não muda sozinho quando o cadastro muda; só com "atualizar"
  const mudou = ctx({ cliente: { ...MARIA, nome: 'Maria Nova' } });
  assert.deepEqual(resolverDoc(r1.doc, mudou).doc, r1.doc);
  assert.match(textoDe(resolverDoc(r1.doc, mudou, { atualizar: true }).doc), /^MARIA NOVA, vara/);
  // T-VAR-3: o que a pessoa digitou neste documento vence o banco
  const manual = ctx({ manuais: { processo_orgao: '3ª Vara do JEF de Olinda', foo_bar: 'valor livre' } });
  assert.equal(resolver('processo.vara', manual).valor, '3ª Vara do JEF de Olinda');
  assert.equal(resolver('processo_orgao', manual).origem, 'manual');
  assert.match(textoDe(resolverDoc(d0, manual).doc), /vara 3ª Vara do JEF de Olinda, valor livre e/);
  // campo livre declarado pelo modelo é conhecido (só falta preencher)
  assert.equal(resolver('beneficio_der', ctx({ camposLivres: ['beneficio_der'] })).motivo, 'campo_vazio');
  assert.equal(resolver('beneficio_der', c).motivo, 'desconhecida');
  // dado estranho no cadastro não derruba o documento
  assert.equal(resolver('cliente_qualificacao', ctx({ cliente: { nome: null, tipo_pessoa: 'PF', dados: null } })).motivo, 'campo_vazio');
});

test('Catálogo: chaves únicas no formato novo, aliases e chaves aceitas pelo documento', () => {
  const chaves = CATALOGO.map((v) => v.chave);
  assert.equal(new Set(chaves).size, chaves.length);
  for (const v of CATALOGO) { assert.match(v.chave, /^[a-z][a-z0-9_]{1,59}$/); assert.ok(v.rotulo); assert.ok(!('valor' in v), 'o catálogo não leva valores'); }
  assert.deepEqual(aliasesDe('cliente_cpf_cnpj').sort(), ['cliente.cpf_cnpj', 'cliente.documento']);
  assert.equal(grupoDe('processo.vara'), 'processo');
  assert.equal(chaveLivreValida('beneficio_der'), true);
  assert.equal(chaveLivreValida('cliente_apelido'), false); // grupo do sistema
  assert.equal(chaveLivreValida('semgrupo'), false);
  // o documento aceita chave com dígito e mantém a marca f nas duas formas
  assert.deepEqual(camposPendentes(doc('{{ beneficio_der2 }} {{cliente.nome}} {{ 9x }}')), ['beneficio_der2', 'cliente.nome']);
  const comF = validarDoc({ versao: 1, blocos: [{ t: 'p', c: [{ x: 'A', f: 'cliente_nome' }, { x: 'B', f: 'cliente.nome' }, { x: 'C', f: 'Inválida!' }] }] });
  assert.deepEqual(comF.blocos[0].c.map((t) => t.f), ['cliente_nome', 'cliente.nome', undefined]);
  // todo campo usado nos modelos que já vêm com o sistema é resolvido pelo catálogo (nenhum modelo ficou órfão)
  const completo = ctx({ outorgados: [{ nome: 'Ana Outorgada', oab: '11.111/PE', sexo: 'F' }], manuais: {} });
  const valores = valoresPorChave(completo);
  const conhecidas = new Set([...Object.keys(valores), ...chaves, ...chaves.flatMap(aliasesDe)]);
  for (const m of MODELOS_PADRAO) for (const campo of camposPendentes(validarDoc(m.conteudo))) {
    // só os grupos que o sistema preenche; o resto o advogado digita no documento (parte contrária, valor do repasse, honorários)
    if (!['cliente', 'advogado', 'outorgados', 'escritorio', 'processo', 'data'].includes(grupoDe(campo)) || !campo.includes('_') && !campo.includes('.') && !['data'].includes(campo)) continue;
    assert.ok(conhecidas.has(campo), `modelo "${m.nome}" usa {{${campo}}}, que o catálogo não conhece`);
  }
  assert.equal(valores['cliente.nome'], valores.cliente_nome);
  assert.equal(valores.data, '14/12/2026');
  assert.equal(valores.outorgados_qualificacao, 'ANA OUTORGADA, advogada, inscrita na OAB sob o nº 11.111/PE, com escritório em Av. Exemplo, nº 1, Recife/PE');
});
