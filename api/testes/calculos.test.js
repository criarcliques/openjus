// Testes dos cálculos jurídicos (etapa 1): motor de atualização, sincronização dos índices com o Banco Central
// (servidor falso) e rotas (simular, guardar, conferir, isolamento entre escritórios).
//
// Os valores esperados do motor foram calculados à parte, com aritmética decimal exata, e as contas estão nos
// comentários de cada teste. Onde diz "dados reais", os índices são os que o Banco Central publicava em 12/12/2026.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { atualizar } from '../src/calculo/atualizacao.js';
import { ErroCalculo, lerDecimal, dividir, diasPorMes, mesesEntre } from '../src/calculo/numeros.js';
import { jurosPoupancaDoMes } from '../src/indices.js';

const reais = (centavos) => (centavos / 100).toFixed(2);
const conv = (extra) => ({ regime: 'civel', criterio: 'convencionado', ...extra });

// ---------------------------------------------------------------- motor ----------------------------------------------------------------

test('Números: leitura decimal sem float, arredondamento e pro rata por dias corridos', () => {
  assert.equal(lerDecimal('0.97', 4), 9700n);
  assert.equal(lerDecimal('-0,02', 4), -200n);
  assert.equal(lerDecimal('1.23456', 4), 12346n); // arredonda na última casa guardada
  assert.throws(() => lerDecimal('1e3', 2), ErroCalculo);
  assert.equal(dividir(5n, 2n), 3n);
  assert.equal(dividir(-5n, 2n), -3n);
  assert.equal(dividir(4n, 3n), 1n);
  assert.deepEqual(mesesEntre('2023-11', '2024-02'), ['2023-11', '2023-12', '2024-01']);
  // de 16/01 a 11/03/2020: 16 dias de janeiro, fevereiro inteiro (29, bissexto) e 10 dias de março
  assert.deepEqual(diasPorMes('2020-01-16', '2020-03-11'), [
    { mes: '2020-01', dias: 16, noMes: 31 }, { mes: '2020-02', dias: 29, noMes: 29 }, { mes: '2020-03', dias: 10, noMes: 31 }]);
  assert.deepEqual(diasPorMes('2020-01-16', '2020-01-16'), []);
});

test('Correção por competência cheia e juros fixos pro rata', () => {
  const idx = { inpc: { '2020-01': '1', '2020-02': '2', '2020-03': '3' } };
  // de 15/01 a 10/03: entram os índices de janeiro e fevereiro → 1000 × 1,01 × 1,02 = 1.030,20
  const a = atualizar(conv({ indice: 'inpc', juros_am: '0', valor_centavos: 100000, data_inicial: '2020-01-15', data_final: '2020-03-10' }), idx);
  assert.equal(reais(a.totais.principal_centavos), '1030.20');
  assert.equal(a.totais.juros_centavos, 0);
  // mesmo mês: sem correção
  const mesmo = atualizar(conv({ indice: 'inpc', juros_am: '0', valor_centavos: 100000, data_inicial: '2020-01-02', data_final: '2020-01-30' }), idx);
  assert.equal(mesmo.totais.total_centavos, 100000);
  // juros de 1% a.m. de 16/01 a 11/03/2020: 1% × (16/31 + 1 + 10/31) = 1,838709…% → R$ 18,39
  const b = atualizar(conv({ indice: 'nenhum', juros_am: '1', valor_centavos: 100000, data_inicial: '2020-01-16', data_final: '2020-03-11' }), {});
  assert.equal(reais(b.totais.juros_centavos), '18.39');
  assert.equal(b.parcelas[0].linhas[0].juros.taxa_pct, '1.838710');
  // juros só a partir da citação
  const c = atualizar(conv({ indice: 'nenhum', juros_am: '1', valor_centavos: 100000, data_inicial: '2020-01-01', data_juros: '2020-03-01', data_final: '2020-04-01' }), {});
  assert.equal(reais(c.totais.juros_centavos), '10.00');
  assert.equal(c.parcelas[0].linhas.length, 2);
  assert.equal(c.parcelas[0].linhas[0].juros, null);
});

test('Cível com dados reais: IPCA + taxa legal de 30/08/2024 a 01/01/2025', () => {
  const idx = {
    ipca: { '2024-08': '-0.02', '2024-09': '0.44', '2024-10': '0.56', '2024-11': '0.39', '2024-12': '0.52' },
    taxa_legal: { '2024-08': '0.605306', '2024-09': '0.676227', '2024-10': '0.704241', '2024-11': '0.385874', '2024-12': '0.171924' },
  };
  // correção: 0,9998 × 1,0044 × 1,0056 × 1,0039 × 1,0052 = 1,01903250 → R$ 10.190,33
  // taxa legal: 0,605306 × 2/31 + 0,676227 + 0,704241 + 0,385874 + 0,171924 = 1,977318% → R$ 201,50
  const r = atualizar({ regime: 'civel', valor_centavos: 1000000, data_inicial: '2024-08-30', data_final: '2025-01-01' }, idx);
  assert.equal(r.parcelas[0].linhas.length, 1);
  assert.equal(r.parcelas[0].linhas[0].correcao.fator, '1.01903250');
  assert.equal(r.parcelas[0].linhas[0].juros.taxa_pct, '1.977318');
  assert.equal(reais(r.totais.principal_centavos), '10190.33');
  assert.equal(reais(r.totais.juros_centavos), '201.50');
  assert.equal(r.totais.total_centavos, r.totais.principal_centavos + r.totais.juros_centavos);
  assert.ok(r.fundamentos[0].texto.includes('14.905/2024'));
  // dois dias de taxa legal (30 e 31/08/2024): 0,605306% × 2/31 sobre R$ 9.998,00 (IPCA de agosto, −0,02%) → R$ 3,90
  const k = atualizar({ regime: 'civel', valor_centavos: 1000000, data_inicial: '2024-08-30', data_final: '2024-09-01' }, idx);
  assert.equal(reais(k.totais.principal_centavos), '9998.00');
  assert.equal(reais(k.totais.juros_centavos), '3.90');
});

test('Cível antes da Lei 14.905/2024: Selic do Tema 1.368 e critério do título', () => {
  const idx = {
    ipca: { '2023-01': '0.5', '2023-02': '0.8', '2023-03': '0.7', '2023-04': '0.6', '2023-05': '0.2' },
    selic: { '2023-03': '1.0', '2023-04': '0.9', '2023-05': '1.1' },
  };
  const base = { regime: 'civel', valor_centavos: 1000000, data_inicial: '2023-01-10', data_juros: '2023-03-01', data_final: '2023-06-01' };
  // Selic: até a mora só IPCA (jan e fev): 10.000 × 1,005 × 1,008 = 10.130,40; depois Selic simples de 3,0% → 303,91
  const s = atualizar({ ...base, criterio: 'selic' }, idx);
  assert.equal(reais(s.totais.principal_centavos), '10130.40');
  assert.equal(reais(s.totais.juros_centavos), '303.91');
  assert.equal(s.parcelas[0].linhas[1].correcao, null);
  assert.equal(s.parcelas[0].linhas[1].juros.nome, 'Selic');
  // título com IPCA + 1% a.m.: 10.000 × 1,005 × 1,008 × 1,007 × 1,006 × 1,002 = 10.283,05; juros de 3% → 308,49
  const t = atualizar({ ...base, criterio: 'indice_juros', indice: 'ipca', juros_am: '1' }, idx);
  assert.equal(reais(t.totais.principal_centavos), '10283.05');
  assert.equal(reais(t.totais.juros_centavos), '308.49');
  assert.ok(t.avisos.some((a) => a.includes('1.368')));
});

test('Fazenda Pública: INPC + poupança até 11/2021, Selic da EC 113/2021 e as duas bases', () => {
  const idx = {
    inpc: { '2021-09': '1.2', '2021-10': '1.16', '2021-11': '0.84' },
    juros_poupanca: { '2021-09': '0.3012', '2021-10': '0.3575', '2021-11': '0.4412' },
    selic: { '2021-12': '0.77', '2022-01': '0.73', '2022-02': '0.76' },
  };
  const base = { regime: 'fazenda', natureza: 'previdenciaria', valor_centavos: 500000, data_inicial: '2021-09-01', data_final: '2022-03-01' };
  // principal: 5.000 × 1,012 × 1,0116 × 1,0084 = 5.161,69
  // juros: poupança 1,0999% + Selic 2,26% sobre o principal = 173,43
  const r = atualizar(base, idx);
  assert.equal(reais(r.totais.principal_centavos), '5161.69');
  assert.equal(reais(r.totais.juros_centavos), '173.43');
  assert.deepEqual(r.parcelas[0].linhas.map((l) => l.fase), ['faz_poupanca', 'faz_selic']);
  // Selic sobre o consolidado (principal + juros até 11/2021): 174,71
  const c = atualizar({ ...base, selic_base: 'consolidado' }, idx);
  assert.equal(reais(c.totais.juros_centavos), '174.71');
  // convenção da Receita: meses cheios de dez a fev (2,26%) + 1% no mês final → 225,04
  const rec = atualizar({ ...base, selic_convencao: 'receita' }, idx);
  assert.equal(reais(rec.totais.juros_centavos), '225.04');
  assert.ok(r.avisos.some((a) => a.includes('1.484')));
  // antes de 09/2006 a natureza previdenciária não é calculada nesta versão
  assert.throws(() => atualizar({ ...base, data_inicial: '2005-01-01' }, idx), /09\/2006/);
});

test('Fazenda Pública depois da EC 136/2025: Selic mantida ou IPCA + 2% a.a. com teto na Selic', () => {
  const selic = { '2025-08': '1.16', '2025-09': '1.22', '2025-10': '1.28', '2025-11': '1.05' };
  const base = { regime: 'fazenda', natureza: 'servidor', pos_ec136: 'ipca_2', valor_centavos: 10000000, data_inicial: '2025-08-01', data_final: '2025-12-01' };
  // até 09/09: Selic de agosto + 9/30 de setembro = 1,526% → 1.526,00
  // de 10/09: IPCA de set, out e nov (1,0048 × 1,0009 × 1,0018) → principal 100.751,46; juros anteriores também corrigidos
  //           juros de 2% a.a. por 21/30 + 2 meses = 0,45% → total de juros 1.990,85
  const a = atualizar(base, { selic, ipca: { '2025-09': '0.48', '2025-10': '0.09', '2025-11': '0.18' } });
  assert.equal(reais(a.totais.principal_centavos), '100751.46');
  assert.equal(reais(a.totais.juros_centavos), '1990.85');
  assert.equal(a.parcelas[0].linhas[1].fase, 'faz_ec136');
  assert.equal(a.parcelas[0].linhas[1].teto_selic, undefined);
  // IPCA alto em setembro: IPCA + 2% passaria da Selic do trecho (3,184%) → vale a Selic: juros 1.526 + 3.184 = 4.710,00
  const t = atualizar(base, { selic, ipca: { '2025-09': '3.0', '2025-10': '0.09', '2025-11': '0.18' } });
  assert.equal(t.parcelas[0].linhas[1].teto_selic, true);
  assert.equal(reais(t.totais.principal_centavos), '100000.00');
  assert.equal(reais(t.totais.juros_centavos), '4710.00');
  // padrão: mantém a Selic depois de 10/09/2025 e avisa da controvérsia
  const p = atualizar({ ...base, pos_ec136: 'selic' }, { selic });
  assert.equal(reais(p.totais.juros_centavos), '4710.00');
  assert.equal(p.parcelas[0].linhas.length, 1);
});

test('Trabalhista (ADC 58): IPCA-E + TR, Selic no ajuizamento e IPCA + taxa legal depois de 30/08/2024', () => {
  const idx = {
    ipca_e: { '2024-05': '0.44', '2024-06': '0.39' }, tr: { '2024-05': '0.0870', '2024-06': '0.0365' },
    selic: { '2024-07': '0.91', '2024-08': '0.87' }, ipca: { '2024-08': '-0.02', '2024-09': '0.44' },
    taxa_legal: { '2024-08': '0.605306', '2024-09': '0.676227' },
  };
  // pré-judicial (10/05 a 30/06): 2.000 × 1,0044 × 1,0039; juros TR composta de 22/31 de maio e junho inteiro
  // judicial até 29/08: Selic de julho + 29/31 de agosto; depois: IPCA de ago e set sobre principal e juros, e taxa legal
  const r = atualizar({ regime: 'trabalhista', valor_centavos: 200000, data_inicial: '2024-05-10', data_ajuizamento: '2024-07-01', data_final: '2024-10-01' }, idx);
  assert.deepEqual(r.parcelas[0].linhas.map((l) => l.fase), ['trab_pre', 'trab_selic', 'trab_14905']);
  assert.equal(reais(r.totais.principal_centavos), '2025.10');
  assert.equal(reais(r.totais.juros_centavos), '51.39');
  assert.equal(reais(r.totais.total_centavos), '2076.49');
  assert.throws(() => atualizar({ regime: 'trabalhista', valor_centavos: 1, data_inicial: '2024-05-10', data_final: '2024-10-01' }, idx), /ajuizamento/);
  // ajuizada depois da Lei 14.905: sem fase de Selic
  const d = atualizar({ regime: 'trabalhista', valor_centavos: 200000, data_inicial: '2024-09-02', data_ajuizamento: '2024-09-10', data_final: '2024-09-20' },
    { ...idx, ipca_e: { ...idx.ipca_e, '2024-09': '0.13' }, tr: { ...idx.tr, '2024-09': '0.07' } });
  assert.deepEqual(d.parcelas[0].linhas.map((l) => l.fase), ['trab_pre', 'trab_14905']);
});

test('Indébito tributário: Selic do mês seguinte ao pagamento até o anterior à restituição, mais 1%', () => {
  const idx = { selic: { '2023-03': '1.17', '2023-04': '0.92', '2023-05': '1.12', '2023-06': '1.07' } };
  // pago em 15/03, restituído em 20/07: abril + maio + junho (3,11%) + 1% = 4,11% → R$ 41,10 (março não entra)
  const r = atualizar({ regime: 'tributario', valor_centavos: 100000, data_inicial: '2023-03-15', data_final: '2023-07-20' }, idx);
  assert.equal(reais(r.totais.juros_centavos), '41.10');
  assert.equal(r.totais.principal_centavos, 100000);
  // pago no dia 1º: o mês do pagamento continua de fora
  const dia1 = atualizar({ regime: 'tributario', valor_centavos: 100000, data_inicial: '2023-03-01', data_final: '2023-07-20' }, idx);
  assert.equal(reais(dia1.totais.juros_centavos), '41.10');
  // mesmo mês: nada
  const mesmo = atualizar({ regime: 'tributario', valor_centavos: 100000, data_inicial: '2023-03-02', data_final: '2023-03-30' }, idx);
  assert.equal(mesmo.totais.juros_centavos, 0);
  assert.throws(() => atualizar({ regime: 'tributario', valor_centavos: 100000, data_inicial: '2023-03-15', data_final: '2023-07-20', pagamentos: [{ data: '2023-05-01', valor_centavos: 100 }] }, idx), /pagamentos parciais/);
  assert.throws(() => atualizar({ regime: 'tributario', valor_centavos: 100000, data_inicial: '1995-06-01', data_final: '2023-07-20' }, idx), /1996/);
});

test('Pagamento parcial quita juros antes do principal; multa e honorários do art. 523', () => {
  const base = conv({ indice: 'nenhum', juros_am: '1', valor_centavos: 100000, data_inicial: '2020-01-01', data_final: '2020-04-01' });
  // em 01/03 deve 1.000 + 20 de juros; paga 100: 20 de juros e 80 de principal → 920; março: 1% de 920 = 9,20
  const r = atualizar({ ...base, pagamentos: [{ data: '2020-03-01', valor_centavos: 10000 }] }, {});
  assert.equal(reais(r.totais.total_centavos), '929.20');
  assert.deepEqual([r.eventos[0].abatido_juros_centavos, r.eventos[0].abatido_principal_centavos, r.eventos[0].saldo_depois_centavos], [2000, 8000, 92000]);
  // honorários de 10% (92,92); base do 523 = 1.022,12 → multa 102,21 e honorários 102,21 → 1.226,54
  const c = atualizar({ ...base, pagamentos: [{ data: '2020-03-01', valor_centavos: 10000 }], honorarios_pct: '10', multa_523: true, honorarios_523: true }, {});
  assert.deepEqual([c.totais.honorarios_centavos, c.totais.multa_523_centavos, c.totais.honorarios_523_centavos], [9292, 10221, 10221]);
  assert.equal(reais(c.totais.total_centavos), '1226.54');
  // duas parcelas (jan e fev), pagamento de 600 em 01/03: juros de 10 + 5, depois 500 da mais antiga e 85 da segunda
  const duas = atualizar(conv({ indice: 'nenhum', juros_am: '1', data_final: '2020-04-01',
    parcelas: [{ data: '2020-02-01', valor_centavos: 50000 }, { data: '2020-01-01', valor_centavos: 50000 }], pagamentos: [{ data: '2020-03-01', valor_centavos: 60000 }] }), {});
  assert.deepEqual(duas.parcelas.map((p) => p.total_centavos), [0, 41915]);
  assert.equal(reais(duas.totais.total_centavos), '419.15');
  // pagou mais do que devia: o excedente abate o total e vira aviso
  const sobra = atualizar({ ...base, pagamentos: [{ data: '2020-03-01', valor_centavos: 200000 }], multa_523: true }, {});
  assert.equal(sobra.totais.excedente_centavos, 98000);
  assert.equal(sobra.totais.total_centavos, -98000);
  assert.equal(sobra.totais.multa_523_centavos, 0);
  assert.ok(sobra.avisos.some((a) => a.includes('passaram do devido')));
});

test('Índice que falta: mês ainda não divulgado vira aviso; buraco no meio é erro', () => {
  const idx = { inpc: { '2020-01': '1', '2020-03': '3' } };
  assert.throws(() => atualizar(conv({ indice: 'inpc', juros_am: '0', valor_centavos: 100000, data_inicial: '2020-01-15', data_final: '2020-04-10' }), idx), /INPC de 02\/2020/);
  const r = atualizar(conv({ indice: 'inpc', juros_am: '0', valor_centavos: 100000, data_inicial: '2020-03-15', data_final: '2020-06-10' }), idx);
  assert.equal(reais(r.totais.principal_centavos), '1030.00');
  assert.ok(r.avisos.some((a) => a.includes('03/2020')));
  assert.throws(() => atualizar(conv({ indice: 'inpc', juros_am: '0', valor_centavos: 100000, data_inicial: '2020-01-15', data_final: '2020-04-10' }), {}), /Sincronize/);
  // entrada inválida
  assert.throws(() => atualizar({ regime: 'civel', valor_centavos: 0, data_inicial: '2020-01-01', data_final: '2020-02-01' }, {}), ErroCalculo);
  assert.throws(() => atualizar({ regime: 'civel', valor_centavos: 100, data_inicial: '2020-02-30', data_final: '2020-03-01' }, {}), ErroCalculo);
  assert.throws(() => atualizar({ regime: 'civel', valor_centavos: 100, data_inicial: '2020-03-01', data_final: '2020-03-01' }, {}), /anterior à data final/);
  assert.throws(() => atualizar({ regime: 'outro', valor_centavos: 100, data_inicial: '2020-01-01', data_final: '2020-03-01' }, {}), ErroCalculo);
  assert.throws(() => atualizar({ regime: 'civel', valor_centavos: 100, data_inicial: '1990-01-01', data_final: '2020-03-01' }, { ipca: { '2020-01': '1' } }), /Plano Real/);
});

test('Juros da poupança pela meta da Selic', () => {
  assert.equal(jurosPoupancaDoMes('2010-03', '10.75'), '0.5');   // antes de 05/2012: 0,5% fixo
  assert.equal(jurosPoupancaDoMes('2013-01', '7.25'), '0.4134'); // 70% de 7,25% a.a., mensalizado
  assert.equal(jurosPoupancaDoMes('2021-09', '5.25'), '0.3012');
  assert.equal(jurosPoupancaDoMes('2022-02', '10.75'), '0.5');   // meta acima de 8,5%: 0,5%
  assert.equal(jurosPoupancaDoMes('2017-09', '8.5'), '0.4828');  // exatamente 8,5%: ainda 70% da meta
  assert.equal(jurosPoupancaDoMes('2020-01', 'x'), null);
});

// ---------------------------------------------------------------- banco, Banco Central falso e rotas ----------------------------------------------------------------

const AQUI = path.dirname(fileURLToPath(import.meta.url));
let pglite, socket, servidor, base, docsDir, db, bcb, pedidosBcb = [];
// o que o "Banco Central" de teste responde, por código SGS
const SERIES_BCB = {
  4390: [['01/08/2024', '0.87'], ['01/09/2024', '0.84'], ['01/10/2024', '0.93'], ['01/11/2024', '0.79'], ['01/12/2024', '0.93'], ['01/12/2026', '0.46']],
  433: [['01/08/2024', '-0.02'], ['01/09/2024', '0.44'], ['01/10/2024', '0.56'], ['01/11/2024', '0.39'], ['01/12/2024', '0.52']],
  188: [['01/08/2024', '-0.14'], ['01/09/2024', '0.48'], ['xx/09/2024', '9'], ['01/10/2024', 'abc']],
  10764: [['01/08/2024', '0.19']],
  7478: [['01/08/2024', '0.19']],
  189: 'erro',
  7811: [['01/08/2024', '0.0707']],
  29543: [['01/08/2024', '0.605306'], ['01/09/2024', '0.676227'], ['01/10/2024', '0.704241'], ['01/11/2024', '0.385874'], ['01/12/2024', '0.171924']],
  25471: [['01/04/2023', '2.01'], ['01/05/2023', '1.60']],
  432: [['01/05/2012', '9.00'], ['02/05/2012', '9.00'], ['01/06/2012', '8.50'], ['01/01/2013', '7.25'], ['01/02/2022', '10.75']],
};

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
  docsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'openjus-calculos-test-'));
  bcb = http.createServer((rq, rs) => {
    pedidosBcb.push(rq.url);
    const m = /bcdata\.sgs\.(\d+)\/dados/.exec(rq.url);
    const dados = SERIES_BCB[m?.[1]];
    if (dados === 'erro') { rs.writeHead(500); return rs.end('fora do ar'); }
    if (!dados) { rs.writeHead(404); return rs.end('{}'); }
    rs.writeHead(200, { 'Content-Type': 'application/json' });
    rs.end(JSON.stringify(dados.map(([data, valor]) => ({ data, valor }))));
  });
  await new Promise((ok) => bcb.listen(0, '127.0.0.1', ok));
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
    BCB_URL: `http://127.0.0.1:${bcb.address().port}`,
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
  await new Promise((ok) => bcb?.close(ok));
  await db?.fecharBanco?.();
  await socket?.stop();
  await pglite?.close();
  if (docsDir) await fs.rm(docsDir, { recursive: true, force: true });
});

let A, B;
async function escritorios() {
  if (A) return;
  const a = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Alfa', nome: 'Marina Alfa', email: 'marina@alfa.test', senha: 'SenhaForte123', oab: '000001/SP' } });
  assert.equal(a.status, 201);
  A = a.cookie;
  const b = await req('POST', '/api/auth/cadastro', { corpo: { escritorio: 'Escritório Beta', nome: 'Carlos Beta', email: 'carlos@beta.test', senha: 'SenhaForte123' } });
  assert.equal(b.status, 201);
  B = b.cookie;
}

test('Índices: sincroniza com o Banco Central, ignora linha fora do formato e registra a série que falhou', async () => {
  const { sincronizarIndices, carregarIndices, estadoIndices } = await import('../src/indices.js');
  const r = await sincronizarIndices({ agora: new Date('2026-12-12T15:00:00Z') });
  assert.deepEqual(r.erros.map((e) => e.serie), ['igpm']);
  const idx = await carregarIndices();
  assert.equal(idx.taxa_legal['2024-08'], '0.605306'); // o texto da fonte, sem passar por float
  assert.equal(idx.ipca['2024-08'], '-0.02');
  assert.deepEqual(Object.keys(idx.inpc).sort(), ['2024-08', '2024-09']); // data e valor inválidos não entram
  assert.equal(idx.selic['2026-12'], undefined); // Selic do mês em curso ainda é parcial
  assert.equal(idx.selic['2024-12'], '0.93');
  // poupança: 0,5% fixo de 07/2009 a 04/2012; depois, pela meta do dia 1º
  assert.equal(idx.juros_poupanca['2009-07'], '0.5');
  assert.equal(idx.juros_poupanca['2012-04'], '0.5');
  assert.equal(idx.juros_poupanca['2012-05'], '0.5');     // meta de 9%
  assert.equal(idx.juros_poupanca['2012-06'], '0.4828');  // meta de 8,5%
  assert.equal(idx.juros_poupanca['2013-01'], '0.4134');
  assert.equal(idx.juros_poupanca['2009-06'], undefined);
  // a meta diária é pedida em janelas de até 10 anos
  const janelas = pedidosBcb.filter((u) => u.includes('sgs.432/'));
  assert.equal(janelas.length, 2);
  assert.ok(decodeURIComponent(janelas[0]).includes('dataInicial=01/05/2012') && decodeURIComponent(janelas[0]).includes('dataFinal=31/12/2021'));
  const { series } = await estadoIndices();
  const igpm = series.find((s) => s.serie === 'igpm');
  assert.ok(igpm.erro.includes('500') && igpm.meses === 0);
  const ipca = series.find((s) => s.serie === 'ipca');
  assert.deepEqual([ipca.primeiro, ipca.ultimo, ipca.meses, ipca.erro], ['2024-08', '2024-12', 5, null]);
  // segunda rodada: nada muda, e pede só a partir de 3 meses antes do último
  pedidosBcb = [];
  const r2 = await sincronizarIndices({ agora: new Date('2026-12-12T15:00:00Z') });
  assert.equal(r2.alteradas, 0);
  assert.ok(decodeURIComponent(pedidosBcb.find((u) => u.includes('sgs.433/'))).includes('dataInicial=01/09/2024'));
});

test('Rotas: simular, guardar, listar, editar, conferir e apagar', async () => {
  await escritorios();
  const entrada = { regime: 'civel', valor_centavos: 1000000, data_inicial: '2024-08-30', data_final: '2025-01-01' };
  const sim = await req('POST', '/api/calculos/atualizacao/simular', { cookie: A, corpo: { entrada } });
  assert.equal(sim.status, 200);
  assert.equal(sim.dados.resultado.totais.total_centavos, 1039183); // mesmos números do teste com dados reais
  assert.ok(sim.dados.resultado.aviso.includes('confira'));
  // erro do motor vira 400 com a mensagem
  const ruim = await req('POST', '/api/calculos/atualizacao/simular', { cookie: A, corpo: { entrada: { ...entrada, data_final: '2024-01-01' } } });
  assert.equal(ruim.status, 400);
  assert.ok(ruim.dados.erro.includes('anterior à data final'));
  const semIgpm = await req('POST', '/api/calculos/atualizacao/simular', { cookie: A, corpo: { entrada: { ...entrada, criterio: 'convencionado', indice: 'igpm' } } });
  assert.equal(semIgpm.status, 400);
  assert.ok(semIgpm.dados.erro.includes('IGP-M'));
  assert.equal((await req('POST', '/api/calculos/atualizacao/simular', { corpo: { entrada } })).status, 401);

  const cli = await req('POST', '/api/clientes', { cookie: A, corpo: { nome: 'Joana Credora', tipo_pessoa: 'PF' } });
  assert.equal(cli.status, 201);
  const novo = await req('POST', '/api/calculos', { cookie: A, corpo: { titulo: 'Cumprimento de sentença: Joana', cliente_id: cli.dados.cliente.id, entrada: { ...entrada, multa_523: true, honorarios_523: true } } });
  assert.equal(novo.status, 201);
  const c = novo.dados.calculo;
  assert.equal(c.estado, 'a_conferir');
  assert.equal(c.cliente_nome, 'Joana Credora');
  assert.equal(c.total_centavos, 1039183 + 103918 + 103918);
  assert.equal(c.resultado.versao_motor, '1.0.0');
  assert.equal(c.entrada.multa_523, true);
  assert.equal((await req('POST', '/api/calculos', { cookie: A, corpo: { entrada } })).status, 400); // sem título
  assert.equal((await req('POST', '/api/calculos', { cookie: A, corpo: { titulo: 'x', cliente_id: 999999, entrada } })).status, 404);

  const lista = await req('GET', '/api/calculos', { cookie: A });
  assert.equal(lista.dados.calculos.length, 1);
  assert.equal(lista.dados.calculos[0].resultado, undefined); // a lista não carrega a memória
  assert.equal((await req('GET', `/api/calculos?cliente_id=${cli.dados.cliente.id}`, { cookie: A })).dados.calculos.length, 1);

  const conf = await req('POST', `/api/calculos/${c.id}/conferir`, { cookie: A, corpo: {} });
  assert.equal(conf.dados.calculo.estado, 'conferido');
  assert.equal(conf.dados.calculo.conferido_por_nome, 'Marina Alfa');
  // mudou a conta: volta a "a conferir"
  const ed = await req('PUT', `/api/calculos/${c.id}`, { cookie: A, corpo: { titulo: 'Cumprimento de sentença: Joana (sem multa)', cliente_id: cli.dados.cliente.id, entrada } });
  assert.equal(ed.status, 200);
  assert.deepEqual([ed.dados.calculo.estado, ed.dados.calculo.total_centavos, ed.dados.calculo.conferido_em], ['a_conferir', 1039183, null]);

  // outro escritório não vê, não edita, não confere e não apaga
  assert.equal((await req('GET', '/api/calculos', { cookie: B })).dados.calculos.length, 0);
  assert.equal((await req('GET', `/api/calculos/${c.id}`, { cookie: B })).status, 404);
  assert.equal((await req('PUT', `/api/calculos/${c.id}`, { cookie: B, corpo: { titulo: 'x', entrada } })).status, 404);
  assert.equal((await req('POST', `/api/calculos/${c.id}/conferir`, { cookie: B, corpo: {} })).status, 404);
  assert.equal((await req('DELETE', `/api/calculos/${c.id}`, { cookie: B, corpo: {} })).status, 404);
  assert.equal((await req('POST', '/api/calculos', { cookie: B, corpo: { titulo: 'x', cliente_id: cli.dados.cliente.id, entrada } })).status, 404);

  // os índices são os mesmos para todos, e a tela mostra a situação de cada série
  const ind = await req('GET', '/api/calculos/indices', { cookie: B });
  assert.equal(ind.status, 200);
  assert.equal(ind.dados.series.find((s) => s.serie === 'taxa_legal').ultimo, '2024-12');

  assert.equal((await req('DELETE', `/api/calculos/${c.id}`, { cookie: A, corpo: {} })).status, 200);
  assert.equal((await req('GET', '/api/calculos', { cookie: A })).dados.calculos.length, 0);
});

test('Rotas: secretaria não acessa cálculos; só o responsável pede sincronização', async () => {
  await escritorios();
  const sec = await req('POST', '/api/equipe', { cookie: A, corpo: { nome: 'Sofia Secretária', email: 'sofia@alfa.test', papel: 'secretaria' } });
  assert.equal(sec.status, 201, JSON.stringify(sec.dados));
  const adv = await req('POST', '/api/equipe', { cookie: A, corpo: { nome: 'Ana Advogada', email: 'ana@alfa.test', papel: 'advogado', oab: '000002/SP' } });
  assert.equal(adv.status, 201, JSON.stringify(adv.dados));
  const s = await req('POST', '/api/auth/entrar', { corpo: { email: 'sofia@alfa.test', senha: sec.dados.senha_provisoria } });
  assert.equal((await req('GET', '/api/calculos', { cookie: s.cookie })).status, 403);
  assert.equal((await req('POST', '/api/calculos/atualizacao/simular', { cookie: s.cookie, corpo: { entrada: {} } })).status, 403);
  const a = await req('POST', '/api/auth/entrar', { corpo: { email: 'ana@alfa.test', senha: adv.dados.senha_provisoria } });
  assert.equal((await req('GET', '/api/calculos', { cookie: a.cookie })).status, 200);
  assert.equal((await req('POST', '/api/calculos/indices/sincronizar', { cookie: a.cookie, corpo: {} })).status, 403);
  const d = await req('POST', '/api/calculos/indices/sincronizar', { cookie: A, corpo: {} });
  assert.equal(d.status, 202);
  assert.equal(d.dados.iniciada, true);
  // espera a rodada em segundo plano terminar antes de fechar o banco
  const { sincronizarIndices } = await import('../src/indices.js');
  await sincronizarIndices();
});

test('Rotas: catálogo, simulação e histórico das novas calculadoras, com vínculo a processo', async () => {
  await escritorios();
  const cat = await req('GET', '/api/calculos/tipos', { cookie: A });
  assert.deepEqual(cat.dados.tipos.map((t) => t.id), ['previdenciario', 'rescisao', 'alimentos', 'bancario']);
  assert.equal(cat.dados.tipos[0].campos[0].calcular, undefined);

  const resc = { motivo: 'sem_justa_causa', aviso: 'indenizado', salario_centavos: 300000, data_admissao: '2022-03-10', data_desligamento: '2026-06-18', ferias_vencidas: 1, saldo_fgts_centavos: 1200000 };
  const sim = await req('POST', '/api/calculos/rescisao/simular', { cookie: A, corpo: { entrada: resc } });
  assert.equal(sim.status, 200);
  assert.equal(sim.dados.resultado.total_centavos, 1908467);
  assert.equal((await req('POST', '/api/calculos/rescisao/simular', { cookie: A, corpo: { entrada: { ...resc, salario_centavos: 0 } } })).status, 400);
  assert.equal((await req('POST', '/api/calculos/inexistente/simular', { cookie: A, corpo: { entrada: {} } })).status, 400);

  // revisional com a taxa média sincronizada do "Banco Central" de teste (SGS 25471, 05/2023 = 1,60% a.m.)
  const banc = await req('POST', '/api/calculos/bancario/simular', { cookie: A, corpo: { entrada: { valor_financiado_centavos: 5000000, taxa_am: '2.5', parcelas: 48, parcelas_pagas: 12, data_contrato: '2023-05-20', taxa_revisada: 'media', modalidade: 'tm_veiculos_pf' } } });
  assert.equal(banc.status, 200, JSON.stringify(banc.dados));
  assert.ok(banc.dados.resultado.resumo.some((x) => x.texto === '1,60% a.m.'));
  // alimentos usa os índices da base (taxa legal e IPCA de 2024)
  const ali = await req('POST', '/api/calculos/alimentos/simular', { cookie: A, corpo: { entrada: { base: 'fixo', valor_centavos: 100000, dia_vencimento: 5, mes_inicial: '2024-09', mes_final: '2024-11', data_final: '2024-12-31', criterio: 'legal' } } });
  assert.equal(ali.status, 200, JSON.stringify(ali.dados));
  assert.equal(ali.dados.resultado.tabelas[0].linhas.length, 3);

  // guardar ligado a um processo e achar pelo processo e pelo tipo
  const pr = await req('POST', '/api/processos', { cookie: A, corpo: { numero_cnj: '0000832-35.2018.4.01.3202' } });
  assert.equal(pr.status, 201, JSON.stringify(pr.dados));
  const prev = { sexo: 'F', data_nascimento: '1968-05-20', der: '2026-12-12', vinculos: [{ inicio: '1990-03-01', fim: '2005-02-28' }, { inicio: '2006-01-01' }] };
  const novo = await req('POST', '/api/calculos', { cookie: A, corpo: { tipo: 'previdenciario', titulo: 'Aposentadoria: Joana', processo_id: pr.dados.processo.id, entrada: prev } });
  assert.equal(novo.status, 201, JSON.stringify(novo.dados));
  assert.deepEqual([novo.dados.calculo.tipo, novo.dados.calculo.regime, novo.dados.calculo.estado], ['previdenciario', 'geral', 'a_conferir']);
  assert.ok(novo.dados.calculo.numero_cnj);
  assert.equal(novo.dados.calculo.resultado.destaque.rotulo, 'Já cumpre 3 regras em 12/12/2026');
  await req('POST', '/api/calculos', { cookie: A, corpo: { tipo: 'rescisao', titulo: 'Rescisão: João', entrada: resc } });
  assert.equal((await req('GET', `/api/calculos?processo_id=${pr.dados.processo.id}`, { cookie: A })).dados.calculos.length, 1);
  assert.deepEqual((await req('GET', '/api/calculos?tipo=rescisao', { cookie: A })).dados.calculos.map((c) => c.titulo), ['Rescisão: João']);
  assert.equal((await req('GET', '/api/calculos', { cookie: A })).dados.calculos.length, 2);
  // editar mantém o tipo e recalcula; tipo inválido e processo de outro escritório são recusados
  const ed = await req('PUT', `/api/calculos/${novo.dados.calculo.id}`, { cookie: A, corpo: { titulo: 'Aposentadoria: Joana', processo_id: pr.dados.processo.id, entrada: { ...prev, der: '2020-01-01' } } });
  assert.equal(ed.status, 200);
  assert.equal(ed.dados.calculo.tipo, 'previdenciario');
  assert.notEqual(ed.dados.calculo.resultado.destaque.rotulo, 'Já cumpre 3 regras em 12/12/2026');
  assert.equal((await req('POST', '/api/calculos', { cookie: A, corpo: { tipo: 'outro', titulo: 'x', entrada: {} } })).status, 400);
  assert.equal((await req('POST', '/api/calculos', { cookie: B, corpo: { tipo: 'rescisao', titulo: 'x', processo_id: pr.dados.processo.id, entrada: resc } })).status, 404);
  assert.equal((await req('GET', '/api/calculos', { cookie: B })).dados.calculos.length, 0);
});

test('Rotas: lê o extrato do CNIS em PDF (camada de texto) e pede OCR quando o PDF não tem texto', async () => {
  await escritorios();
  const { PDFDocument, StandardFonts } = await import('pdf-lib');
  const linhas = [
    'CNIS - Cadastro Nacional de Informacoes Sociais', 'Extrato Previdenciario',
    'NIT: 123.45678.90-1 CPF: 111.222.333-44 Nome: MARIA DA SILVA SOUZA Data de nascimento: 20/05/1968',
    'Relacoes Previdenciarias',
    '1 123.45678.90-1 12.345.678/0001-90 TECELAGEM BOA VISTA LTDA Empregado ou Agente Publico 01/03/1990 28/02/2005 02/2005',
    'Remuneracoes', '01/2005 1.250,00 02/2005 1.250,00',
    '2 123.45678.90-1 98.765.432/0001-10 METALURGICA SAO JORGE Empregado ou Agente Publico 02/01/2006 03/2019 PEXT',
    '02/2019 3.100,00 03/2019 3.200,50',
  ];
  const fazerPdf = async (textos) => {
    const doc = await PDFDocument.create();
    const fonte = await doc.embedFont(StandardFonts.Helvetica);
    const pagina = doc.addPage([842, 595]);
    textos.forEach((t, i) => pagina.drawText(t, { x: 30, y: 560 - i * 16, size: 8, font: fonte }));
    return Buffer.from(await doc.save()).toString('base64');
  };
  const r = await req('POST', '/api/calculos/cnis/ler', { cookie: A, corpo: { pdf_base64: await fazerPdf(linhas) } });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.equal(r.dados.origem, 'pdf');
  assert.deepEqual([r.dados.segurado.nome, r.dados.segurado.data_nascimento], ['MARIA DA SILVA SOUZA', '1968-05-20']);
  assert.deepEqual(r.dados.periodos.map((p) => [p.inicio, p.fim, p.descricao]), [['1990-03-01', '2005-02-28', 'TECELAGEM BOA VISTA LTDA'], ['2006-01-02', '2019-03-31', 'METALURGICA SAO JORGE']]);
  assert.ok(r.dados.alertas.some((a) => a.texto.includes('PEXT')));
  assert.equal(r.dados.vinculos[0].remuneracoes, undefined); // os salários não voltam para a tela nesta versão
  // PDF sem texto (escaneado): o painel faz o OCR e manda o texto
  const vazio = await req('POST', '/api/calculos/cnis/ler', { cookie: A, corpo: { pdf_base64: await fazerPdf([]) } });
  assert.deepEqual(vazio.dados, { sem_texto: true });
  const ocr = await req('POST', '/api/calculos/cnis/ler', { cookie: A, corpo: { texto: linhas.join('\n') } });
  assert.equal(ocr.dados.origem, 'ocr');
  assert.equal(ocr.dados.periodos.length, 2);
  assert.ok(ocr.dados.aviso.includes('OCR'));
  // o que não é extrato, o que não é PDF e quem não entrou
  assert.equal((await req('POST', '/api/calculos/cnis/ler', { cookie: A, corpo: { pdf_base64: await fazerPdf(['Contrato de locacao de imovel residencial entre as partes abaixo qualificadas neste instrumento particular.', 'Clausula primeira: do objeto. Clausula segunda: do prazo. Clausula terceira: do valor do aluguel mensal.', 'Clausula quarta: das obrigacoes do locatario. Clausula quinta: da rescisao e da multa contratual aplicavel.']) } })).status, 400);
  assert.equal((await req('POST', '/api/calculos/cnis/ler', { cookie: A, corpo: { pdf_base64: Buffer.from('isto nao e pdf').toString('base64') } })).status, 400);
  assert.equal((await req('POST', '/api/calculos/cnis/ler', { cookie: A, corpo: {} })).status, 400);
  assert.equal((await req('POST', '/api/calculos/cnis/ler', { corpo: { texto: linhas.join('\n') } })).status, 401);
});
