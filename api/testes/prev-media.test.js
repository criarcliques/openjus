// Testes da média dos salários de contribuição, do descarte e do fator previdenciário (src/calculo/prev-media.js) e da
// renda calculada na calculadora de aposentadoria. Os valores esperados foram calculados à mão; as contas estão nos
// comentários. Ainda não há caso real (carta de concessão) neste arquivo: ver docs/previdenciario.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { corrigirSalarios, media, fatorPrevidenciario, indiceDoMes, divisorMinimoDe, fatoresDeCorrecao } from '../src/calculo/prev-media.js';
import { calcularPrevidenciario } from '../src/calculo/previdenciario.js';
import { IPC_R, TETO_RGPS, TETO_RGPS_ULTIMO_ANO, tetoRgpsEm, SALARIO_MINIMO_ULTIMO_ANO } from '../src/calculo/tabelas.js';
import { ErroCalculo } from '../src/calculo/numeros.js';
import { TIPOS } from '../src/calculo/tipos.js';

const reais = (c) => (c / 100).toFixed(2);
const INPC = { '2026-03': '1.00', '2026-04': '0.50', '2026-05': '2.00' };
const SAL = [{ competencia: '2026-03', valor_centavos: 300000 }, { competencia: '2026-04', valor_centavos: 400000 }, { competencia: '2026-05', valor_centavos: 900000 }];

test('Tabelas: teto do RGPS em ordem, com norma, e IPC-r fechando com o acumulado do IBGE', () => {
  for (let i = 1; i < TETO_RGPS.length; i += 1) {
    assert.ok(TETO_RGPS[i][0] > TETO_RGPS[i - 1][0], `teto fora de ordem em ${TETO_RGPS[i][0]}`);
    assert.ok(TETO_RGPS[i][1] > TETO_RGPS[i - 1][1], `teto que não sobe em ${TETO_RGPS[i][0]}`);
    assert.ok(TETO_RGPS[i][2].length > 5, 'toda linha do teto cita a norma');
  }
  assert.equal(tetoRgpsEm('1994-07-01'), 58286);
  assert.equal(tetoRgpsEm('1998-12-15'), 120000);   // EC 20/1998
  assert.equal(tetoRgpsEm('2004-01-01'), 240000);   // EC 41/2003
  assert.equal(tetoRgpsEm('2026-06-10'), 847555);
  // o teto acompanha o salário mínimo: se entrou o mínimo do ano e faltou o teto, o teste avisa
  assert.equal(TETO_RGPS_ULTIMO_ANO, SALARIO_MINIMO_ULTIMO_ANO);
  // IPC-r: 12 meses; números-índice do IBGE em 10/1994 (115,67) e acumulado de 35,30% em 06/1995 (tolerância do arredondamento mensal)
  assert.equal(Object.keys(IPC_R).length, 12);
  const ac = (ate) => Object.entries(IPC_R).filter(([m]) => m <= ate).reduce((p, [, v]) => p * (1 + Number(v) / 100), 100);
  assert.ok(Math.abs(ac('1994-10') - 115.67) < 0.01);
  assert.ok(Math.abs(ac('1995-06') - 135.30) < 0.02);
});

test('Índice de cada mês: IPC-r, INPC, IGP-DI e INPC de novo', () => {
  assert.equal(indiceDoMes('1994-06'), null);
  assert.equal(indiceDoMes('1994-07').serie, 'ipc_r');
  assert.equal(indiceDoMes('1995-06').serie, 'ipc_r');
  assert.equal(indiceDoMes('1995-07').serie, 'inpc');
  assert.equal(indiceDoMes('1996-04').serie, 'inpc');
  assert.equal(indiceDoMes('1996-05').serie, 'igpdi');
  assert.equal(indiceDoMes('2004-01').serie, 'igpdi');
  assert.equal(indiceDoMes('2004-02').serie, 'inpc');
  // atravessando as três séries: 06/1995 (IPC-r 1,82), 07/1995 (INPC 2,00) → benefício em 08/1995
  const { fatores } = fatoresDeCorrecao('1995-06', '1995-08', { inpc: { '1995-07': '2.00' } });
  assert.equal((Number(fatores.get('1995-06')) / 1e18).toFixed(6), (1.0182 * 1.02).toFixed(6));
});

test('Correção dos salários: fator acumulado até o mês anterior ao benefício, teto e soma de concomitantes', () => {
  const r = corrigirSalarios(SAL, '2026-06-10', { inpc: INPC });
  // fatores: 05 = 1,02; 04 = 1,005 × 1,02 = 1,0251; 03 = 1,01 × 1,0251 = 1,035351
  assert.deepEqual(r.linhas.map((l) => l.fator), ['1.035351', '1.025100', '1.020000']);
  // 3.000 × 1,035351 = 3.106,05; 4.000 × 1,0251 = 4.100,40; 9.000 limitado ao teto de 8.475,55 × 1,02 = 8.645,06
  assert.deepEqual(r.linhas.map((l) => reais(l.corrigido_centavos)), ['3106.05', '4100.40', '8645.06']);
  assert.equal(r.linhas[2].limitado, true);
  assert.equal(r.linhas[2].considerado_centavos, 847555);
  // dois vínculos no mesmo mês somam antes do teto
  const c = corrigirSalarios([...SAL, { competencia: '2026-03', valor_centavos: 100000 }], '2026-06-10', { inpc: INPC });
  assert.equal(c.linhas[0].bruto_centavos, 400000);
  assert.equal(c.linhas[0].concomitante, true);
  // fora do período: antes de 07/1994 e do mês do benefício em diante
  const f = corrigirSalarios([...SAL, { competencia: '1994-06', valor_centavos: 10000 }, { competencia: '2026-06', valor_centavos: 10000 }], '2026-06-10', { inpc: INPC });
  assert.equal(f.antesDoReal, 1);
  assert.equal(f.depois, 1);
  assert.equal(f.linhas.length, 3);
  // último mês ainda não divulgado: aviso, sem correção naquele mês
  const s = corrigirSalarios(SAL, '2026-06-10', { inpc: { '2026-03': '1.00', '2026-04': '0.50' } });
  assert.deepEqual(s.semIndice, ['2026-05']);
  assert.equal(s.linhas[2].fator, '1.000000');
  assert.equal(s.linhas[1].fator, '1.005000');
  // buraco no meio da série é erro
  assert.throws(() => corrigirSalarios(SAL, '2026-06-10', { inpc: { '2026-03': '1.00', '2026-05': '2.00' } }), ErroCalculo);
});

test('Média: 100%, 80% maiores, descarte e divisor mínimo', () => {
  const { linhas } = corrigirSalarios(SAL, '2026-06-10', { inpc: INPC });
  // (3.106,053 + 4.100,40 + 8.645,061) / 3 = 5.283,838
  assert.equal(reais(media(linhas).media_centavos), '5283.84');
  // 80% de 3 = 2,4 → 2 maiores: (8.645,061 + 4.100,40) / 2 = 6.372,7305
  const m80 = media(linhas, { modo: '80' });
  assert.equal(reais(m80.media_centavos), '6372.73');
  assert.deepEqual(m80.fora, ['2026-03']);
  // descartar o menor dá o mesmo conjunto
  assert.equal(reais(media(linhas, { descartar: 1 }).media_centavos), '6372.73');
  // divisor mínimo de 108: 15.851,514 / 108 = 146,7733
  const md = media(linhas, { divisorMinimo: 108 });
  assert.equal(reais(md.media_centavos), '146.77');
  assert.equal(md.divisor, 108);
  assert.equal(divisorMinimoDe('1990-03-01', '2026-06-10'), 108);
  assert.equal(divisorMinimoDe('1990-03-01', '2022-05-04'), 0);   // antes da Lei 14.331/2022
  assert.equal(divisorMinimoDe('1994-08-01', '2026-06-10'), 0);   // filiado depois de 07/1994
});

test('Fator previdenciário: fórmula da Lei 9.876/1999 e acréscimos ao tempo', () => {
  // homem, 60 anos, 35 de contribuição, Es 22,5: (35 × 0,31 / 22,5) × [1 + (60 + 10,85) / 100] = 0,482222 × 1,7085 = 0,8239
  assert.equal(fatorPrevidenciario({ tcDias: 35 * 365, idadeDias: 60 * 365, es: '22.5', sexo: 'M' }).texto, '0.8239');
  // mulher, 60 anos, 30 de contribuição (+5): (35 × 0,31 / 22,5) × ... = mesmo fator do homem com 35
  assert.equal(fatorPrevidenciario({ tcDias: 30 * 365, idadeDias: 60 * 365, es: '22,5', sexo: 'F' }).texto, '0.8239');
  // professora: +10. Tc 25 + 10 = 35
  assert.equal(fatorPrevidenciario({ tcDias: 25 * 365, idadeDias: 60 * 365, es: '22.5', sexo: 'F', professor: true }).texto, '0.8239');
  // mulher com 35 de contribuição (+5 = 40): (12,4 / 22,5) × 1,724 = 0,9501
  assert.equal(fatorPrevidenciario({ tcDias: 35 * 365, idadeDias: 60 * 365, es: '22.5', sexo: 'F' }).texto, '0.9501');
  assert.throws(() => fatorPrevidenciario({ tcDias: 1, idadeDias: 1, es: '0', sexo: 'M' }), ErroCalculo);
  assert.throws(() => fatorPrevidenciario({ tcDias: 1, idadeDias: 1, es: 'abc', sexo: 'M' }), ErroCalculo);
});

// mulher nascida em 15/03/1960, um vínculo de 01/01/2000 a 31/05/2026: 9.648 dias = 26 anos e 158 dias
const BASE = { sexo: 'F', data_nascimento: '1960-03-15', der: '2026-06-10', projetar: false, vinculos: [{ inicio: '2000-01-01', fim: '2026-05-31', tipo: 'comum' }] };
const meses24 = () => { const out = []; for (let a = 2024, m = 6; out.length < 24; m += 1) { if (m === 13) { m = 1; a += 1; } out.push(`${a}-${String(m).padStart(2, '0')}`); } return out; };
const ZERO = { inpc: Object.fromEntries(meses24().map((m) => [m, '0.00'])), igpdi: {} };
const regra = (r, id) => r.tabelas[0].linhas.find((l) => l[0].startsWith(id));
const mediaDa = (r, nome) => r.tabelas.find((t) => t.titulo === 'Média por regra').linhas.find((l) => l[0] === nome);

test('Aposentadoria com salários: média calculada, coeficiente e renda da regra por idade', () => {
  const salarios = meses24().map((competencia) => ({ competencia, valor_centavos: 500000 }));
  const r = calcularPrevidenciario({ ...BASE, salarios }, ZERO);
  // 24 salários de 5.000 sem inflação: média 5.000. Idade (art. 18): 26 anos → 60% + 2% × (26 − 15) = 82% → 4.100,00
  const idade = regra(r, 'Aposentadoria por idade');
  assert.equal(idade[1], 'Cumpre hoje');
  assert.equal(idade[2], '82%');
  assert.equal(reais(idade[3].c), '4100.00');
  const linha = mediaDa(r, 'Aposentadoria por idade (transição)');
  assert.deepEqual([linha[1], linha[2], linha[3]], ['24', '0', '24']);
  assert.equal(reais(linha[4].c), '5000.00');
  assert.equal(reais(r.total_centavos), '4100.00');
  assert.equal(r.tabelas.find((t) => t.titulo === 'Salários de contribuição corrigidos').linhas.length, 24);
  // a média informada à mão é ignorada quando há salários
  const comMedia = calcularPrevidenciario({ ...BASE, salarios, salario_beneficio_centavos: 100000 }, ZERO);
  assert.equal(reais(regra(comMedia, 'Aposentadoria por idade')[3].c), '4100.00');
  // sem salários, continua valendo a média informada
  const soMedia = calcularPrevidenciario({ ...BASE, salario_beneficio_centavos: 500000 }, ZERO);
  assert.equal(reais(regra(soMedia, 'Aposentadoria por idade')[3].c), '4100.00');
  // renda nunca abaixo do salário mínimo da data
  const baixo = calcularPrevidenciario({ ...BASE, salarios: salarios.map((s) => ({ ...s, valor_centavos: 100000 })) }, ZERO);
  assert.equal(reais(regra(baixo, 'Aposentadoria por idade')[3].c), '1621.00');
  // competência inválida
  assert.throws(() => calcularPrevidenciario({ ...BASE, salarios: [{ competencia: '2026-13', valor_centavos: 1 }] }, ZERO), ErroCalculo);
  // o catálogo pede as séries de correção
  assert.deepEqual(TIPOS.previdenciario.series, ['inpc', 'igpdi']);
});

test('Aposentadoria com salários: descarte do art. 26, § 6º, escolhe a maior renda sem descumprir a regra', () => {
  // 12 meses a 1.000 e 12 a 5.000. Sem descarte: média 3.000 × 82% = 2.460.
  // Descartando os 12 menores: tempo cai 360 dias (9.288 dias = 25 anos) → 80% de 5.000 = 4.000. É o melhor.
  const salarios = meses24().map((competencia, i) => ({ competencia, valor_centavos: i < 12 ? 100000 : 500000 }));
  const r = calcularPrevidenciario({ ...BASE, salarios }, ZERO);
  const idade = regra(r, 'Aposentadoria por idade');
  assert.equal(idade[2], '80%');
  assert.equal(reais(idade[3].c), '4000.00');
  const linha = mediaDa(r, 'Aposentadoria por idade (transição)');
  assert.deepEqual([linha[1], linha[2]], ['12', '12']);
  assert.ok(r.avisos.some((a) => a.includes('Descarte')));
  // filiada até 07/1994: o divisor mínimo de 108 torna o descarte inútil e derruba a média (72.000 / 108 = 666,67 → piso)
  const antiga = calcularPrevidenciario({ ...BASE, vinculos: [{ inicio: '1990-01-01', fim: '2026-05-31', tipo: 'comum' }], salarios }, ZERO);
  const l2 = mediaDa(antiga, 'Aposentadoria por idade (transição)');
  assert.deepEqual([l2[2], l2[3]], ['0', '108']);
  assert.equal(reais(l2[4].c), '666.67');
  assert.ok(antiga.avisos.some((a) => a.includes('108')));
});
