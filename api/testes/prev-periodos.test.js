// Motor de períodos tipados da análise previdenciária (P1). Casos montados à mão, com a conta feita no comentário.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analisarPeriodos, normalizarPeriodos, vinculosParaRegras, textoDoTempo } from '../src/calculo/prev-periodos.js';
import { calcularPrevidenciario } from '../src/calculo/previdenciario.js';

const base = { sexo: 'M', data_nascimento: '1965-03-10', der: '2025-06-30' };
const P = (inicio, fim, extra = {}) => ({ inicio, fim, categoria: 'empregado', origem: 'cnis', ...extra });

test('conta cada dia uma vez só e separa por categoria', () => {
  // 01/01/2000 a 31/12/2000 = 366 dias (ano bissexto); 01/07/2000 a 30/06/2001 sobrepõe 184 dias e acrescenta 181
  const r = analisarPeriodos({ ...base, periodos: [P('2000-01-01', '2000-12-31'), P('2000-07-01', '2001-06-30', { categoria: 'contribuinte_individual' })] });
  assert.equal(r.totais.dias_simples, 366 + 181);
  assert.equal(r.totais.dias_convertidos, 547);
  assert.equal(r.totais.carencia_meses, 18);
  assert.deepEqual(r.por_categoria.map((c) => [c.categoria, c.dias]), [['empregado', 366], ['contribuinte_individual', 181]]);
  assert.deepEqual(r.periodos.map((p) => [p.dias_brutos, p.dias_contados, p.situacao]), [[366, 366, 'contado'], [365, 181, 'parcial']]);
  assert.ok(r.alertas.some((a) => a.periodo === 1 && /184 dia\(s\) coincidem/.test(a.texto)));
  assert.equal(textoDoTempo(547), '1 ano, 6 meses e 2 dias');
});

test('tempo especial: converte até 13/11/2019 e não depois; mulher tem outro fator', () => {
  // 01/01/2019 a 31/12/2019: 317 dias até 13/11 (convertidos por 1,4) + 48 dias depois (sem conversão)
  const per = [P('2019-01-01', '2019-12-31', { especial: 'especial_25' })];
  const h = analisarPeriodos({ ...base, periodos: per });
  assert.equal(h.totais.dias_simples, 365);
  assert.equal(h.totais.dias_convertidos, Math.floor((317 * 140 + 48 * 100) / 100)); // 491
  assert.equal(h.totais.dias_ate_reforma, Math.floor(317 * 1.4));
  assert.deepEqual(h.por_especial, [{ especial: 'especial_25', rotulo: 'Especial (25 anos)', dias: 365, texto: '1 ano, 0 meses e 0 dias' }]);
  const mul = analisarPeriodos({ ...base, sexo: 'F', periodos: per });
  assert.equal(mul.totais.dias_convertidos, Math.floor((317 * 120 + 48 * 100) / 100));
  assert.ok(h.alertas.some((a) => /depois de 13\/11\/2019 não é convertido/.test(a.texto)));
});

test('fator personalizado pede justificativa e entra na conta; na sobreposição vale o maior fator', () => {
  assert.throws(() => normalizarPeriodos([P('2010-01-01', '2010-12-31', { especial: 'personalizado', fator_personalizado: '1,67' })]), /justificativa/);
  assert.throws(() => normalizarPeriodos([P('2010-01-01', '2010-12-31', { especial: 'personalizado', fator_personalizado: '1.678', justificativa: 'Decreto 3.048, art. 66' })]), /duas casas/);
  const r = analisarPeriodos({ ...base, periodos: [
    P('2010-01-01', '2010-12-31'),
    P('2010-01-01', '2010-12-31', { especial: 'personalizado', fator_personalizado: '1,67', justificativa: 'Decreto 3.048/1999, art. 66' }),
  ] });
  assert.equal(r.totais.dias_simples, 365);
  assert.equal(r.totais.dias_convertidos, Math.floor(365 * 1.67)); // 609
  assert.deepEqual(r.periodos.map((p) => p.dias_contados), [0, 365]);
});

test('benefício por incapacidade só conta se estiver entre períodos de contribuição (Tema 1.125)', () => {
  const trabalho1 = P('2010-01-01', '2012-12-31');
  const auxilio = P('2013-01-01', '2013-12-31', { categoria: 'beneficio_incapacidade', empregador: 'Benefício 31' });
  const trabalho2 = P('2014-01-01', '2014-12-31');
  const inter = analisarPeriodos({ ...base, periodos: [trabalho1, auxilio, trabalho2] });
  assert.equal(inter.totais.dias_simples, 1096 + 365 + 365);
  assert.equal(inter.totais.carencia_meses, 60);
  const solto = analisarPeriodos({ ...base, periodos: [trabalho1, auxilio] });
  assert.equal(solto.totais.dias_simples, 1096);
  assert.equal(solto.totais.carencia_meses, 36);
  assert.equal(solto.periodos[1].situacao, 'nao_contado');
  assert.ok(solto.alertas.some((a) => a.periodo === 1 && a.nivel === 'atencao' && /Tema 1\.125/.test(a.texto)));
  // benefício ainda ativo (sem fim) não está intercalado
  assert.equal(analisarPeriodos({ ...base, periodos: [trabalho1, { ...auxilio, fim: null }, trabalho2] }).periodos[1].situacao, 'nao_contado');
});

test('rural: até 10/1991 conta tempo sem carência; pede justificativa fora do CNIS', () => {
  assert.throws(() => normalizarPeriodos([{ inicio: '1985-01-01', fim: '1990-12-31', categoria: 'segurado_especial', origem: 'manual' }]), /justificativa/);
  const rural = { inicio: '1990-01-01', fim: '1992-12-31', categoria: 'segurado_especial', origem: 'decisao', justificativa: 'Sentença de reconhecimento de atividade rural' };
  const r = analisarPeriodos({ ...base, periodos: [rural] });
  assert.equal(r.totais.dias_simples, 1096);
  assert.equal(r.totais.carencia_meses, 14); // 11/1991 a 12/1992
  assert.ok(r.alertas.some((a) => /não como carência/.test(a.texto)) && r.alertas.some((a) => /recolhimento ou indenização/.test(a.texto)));
  // os vínculos gerados para a calculadora de regras dão a mesma carência
  const v = vinculosParaRegras({ ...base, periodos: [rural] }, r);
  assert.deepEqual(v.map((x) => [x.inicio, x.fim, x.carencia]), [['1990-01-01', '1991-10-31', false], ['1991-11-01', '1992-12-31', true]]);
});

test('desconsiderado, depois da DER, sem fim, facultativo concomitante, deficiência e lacunas', () => {
  const r = analisarPeriodos({ ...base, periodos: [
    P('2001-01-01', '2001-12-31', { deficiencia: 'moderada' }),
    P('2001-06-01', '2001-12-31', { categoria: 'facultativo' }),
    P('2003-01-01', '2003-12-31', { considerar: false }),
    P('2025-01-01', null),
    P('2026-01-01', '2026-12-31'),
    P('2005-01-01', '2005-01-31', { indicadores: ['PEXT', 'iean'] }),
  ] });
  assert.deepEqual(r.periodos.map((p) => p.situacao), ['contado', 'parcial', 'nao_contado', 'contado', 'nao_contado', 'contado']);
  assert.equal(r.totais.dias_simples, 365 + 181 + 31); // 2025: 01/01 a 30/06 = 181 dias
  assert.deepEqual(r.por_deficiencia.map((d) => [d.grau, d.dias]), [['moderada', 365]]);
  assert.deepEqual(r.lacunas.map((l) => [l.inicio, l.fim]), [['2002-01-01', '2004-12-31'], ['2005-02-01', '2024-12-31']]);
  const textos = r.alertas.map((a) => a.texto).join('\n');
  assert.match(textos, /facultativo junto com atividade obrigatória não conta/);
  assert.match(textos, /sem data de fim/);
  assert.match(textos, /PEXT, vínculo com pendência de extemporaneidade/);
  assert.match(textos, /IEAN, exposição a agente nocivo/);
});

test('a contagem da análise bate com a calculadora de regras para os mesmos períodos', () => {
  const entrada = { ...base, periodos: [
    P('1985-02-01', '1994-08-15', { especial: 'especial_25' }),
    P('1994-06-01', '2003-03-31'),
    P('2003-04-01', '2004-03-31', { categoria: 'beneficio_incapacidade' }),
    P('2004-04-01', '2019-12-31', { especial: 'personalizado', fator_personalizado: '1.25', justificativa: 'Laudo e decisão judicial' }),
    P('2020-03-01', null, { categoria: 'contribuinte_individual' }),
  ] };
  const r = analisarPeriodos(entrada);
  const regras = calcularPrevidenciario({ ...base, projetar: false, vinculos: vinculosParaRegras(entrada, r) });
  const linha = (rot) => regras.resumo.find((x) => x.rotulo === rot)?.texto;
  assert.equal(linha('Carência'), `${r.totais.carencia_meses} meses`);
  const tempo = regras.resumo.find((x) => /^Tempo de contribui/.test(x.rotulo));
  assert.ok(tempo, JSON.stringify(regras.resumo.map((x) => x.rotulo)));
  assert.equal(tempo.texto, r.totais.texto);
});
