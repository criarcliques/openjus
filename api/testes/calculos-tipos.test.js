// Testes dos motores das calculadoras em quadro: rescisão trabalhista, pensão alimentícia em atraso, revisional
// bancária e aposentadoria (tempo e regras). Os valores esperados foram calculados à parte (aritmética decimal exata
// e, no previdenciário, uma contagem independente dia a dia); as contas estão nos comentários.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularRescisao, avosDecimo, avosFerias } from '../src/calculo/rescisao.js';
import { calcularAlimentos } from '../src/calculo/alimentos.js';
import { calcularBancario, tabela } from '../src/calculo/bancario.js';
import { calcularPrevidenciario, fmtDias } from '../src/calculo/previdenciario.js';
import { salarioMinimoEm } from '../src/calculo/tabelas.js';
import { ErroCalculo, percentual } from '../src/calculo/numeros.js';
import { TIPOS, catalogo } from '../src/calculo/tipos.js';

const reais = (c) => (c / 100).toFixed(2);
const valor = (r, rotulo) => r.tabelas[0].linhas.find((l) => l[0].startsWith(rotulo))?.[2]?.c;
const resumo = (r, rotulo) => r.resumo.find((x) => x.rotulo.startsWith(rotulo));

test('Rescisão sem justa causa: aviso proporcional, projeção, 13º, férias, FGTS e multas', () => {
  const base = { motivo: 'sem_justa_causa', aviso: 'indenizado', salario_centavos: 300000, data_admissao: '2022-03-10', data_desligamento: '2026-06-18', ferias_vencidas: 1, saldo_fgts_centavos: 1200000 };
  const r = calcularRescisao(base);
  // 4 anos completos → aviso de 30 + 12 = 42 dias = 4.200,00; contrato projetado até 30/07/2026
  assert.equal(reais(valor(r, 'Saldo de salário')), '1800.00');           // 18 dias
  assert.equal(reais(valor(r, 'Aviso prévio indenizado')), '4200.00');
  assert.equal(reais(valor(r, '13º')), '1750.00');                        // 7/12 (julho entra pela projeção)
  assert.equal(reais(valor(r, 'Férias vencidas')), '3000.00');
  assert.equal(reais(valor(r, '1/3 sobre férias vencidas')), '1000.00');
  assert.equal(reais(valor(r, 'Férias proporcionais')), '1250.00');       // 5/12 desde 10/03/2026
  assert.equal(reais(valor(r, '1/3 sobre férias proporcionais')), '416.67');
  assert.equal(reais(valor(r, 'FGTS sobre')), '620.00');                  // 8% de 1.800 + 4.200 + 1.750
  assert.equal(reais(valor(r, 'Multa de 40%')), '5048.00');               // 40% de 12.000 + 620
  assert.equal(reais(r.total_centavos), '19084.67');
  assert.equal(resumo(r, 'Fim do contrato').texto, '30/07/2026');
  // multas: 477 = um salário; 467 = metade das verbas (13.416,67 / 2 = 6.708,34)
  const m = calcularRescisao({ ...base, multa_477: true, multa_467: true });
  assert.equal(reais(m.total_centavos), (19084.67 + 3000 + 6708.34).toFixed(2));
  // sem saldo do FGTS: estima e avisa
  const semSaldo = calcularRescisao({ ...base, saldo_fgts_centavos: null });
  assert.ok(semSaldo.avisos.some((a) => a.includes('estimativa')));
  // aviso limitado a 90 dias (25 anos de casa dariam 105)
  const antigo = calcularRescisao({ ...base, data_admissao: '2000-01-03', saldo_fgts_centavos: 0 });
  assert.equal(reais(valor(antigo, 'Aviso prévio indenizado')), '9000.00');
});

test('Rescisão: pedido de demissão, justa causa e acordo do art. 484-A', () => {
  // pedido de demissão sem cumprir o aviso: 30 dias de saldo, 9/12 de 13º e de férias, desconto de um salário
  const p = calcularRescisao({ motivo: 'pedido_demissao', aviso: 'nao_cumprido', salario_centavos: 200000, data_admissao: '2025-01-02', data_desligamento: '2025-09-30' });
  assert.equal(reais(valor(p, 'Saldo de salário')), '2000.00');
  assert.equal(reais(valor(p, '13º')), '1500.00');
  assert.equal(reais(valor(p, 'Férias proporcionais')), '1500.00');
  assert.equal(reais(valor(p, 'Desconto do aviso')), '-2000.00');
  assert.equal(valor(p, 'Multa de'), undefined);
  assert.equal(reais(p.total_centavos), '3780.00'); // 5.500 − 2.000 + FGTS de 280
  // justa causa: só saldo (e férias vencidas, se houver) e o FGTS do mês
  const j = calcularRescisao({ motivo: 'justa_causa', salario_centavos: 200000, data_admissao: '2025-01-02', data_desligamento: '2025-09-15' });
  assert.equal(reais(j.total_centavos), '1080.00');
  assert.equal(j.tabelas[0].linhas.length, 2);
  // acordo: metade do aviso (21 de 42 dias), multa de 20%
  const a = calcularRescisao({ motivo: 'acordo', aviso: 'indenizado', salario_centavos: 300000, data_admissao: '2022-03-10', data_desligamento: '2026-06-18', saldo_fgts_centavos: 1200000 });
  assert.equal(reais(valor(a, 'Aviso prévio indenizado')), '2100.00');
  assert.equal(reais(valor(a, '13º')), '1500.00');                  // projeção até 09/07: julho não alcança 15 dias
  assert.equal(reais(valor(a, 'Férias proporcionais')), '1000.00'); // 4/12
  assert.equal(reais(valor(a, 'Multa de 20%')), '2486.40');
  assert.equal(reais(a.total_centavos), '9651.73');
  assert.equal(avosDecimo('2025-06-20', '2025-12-31'), 6);          // junho tem só 11 dias de contrato
  assert.equal(avosFerias('2024-01-10', '2025-01-09').avos, 12);
  assert.throws(() => calcularRescisao({ salario_centavos: 100, data_admissao: '2025-02-01', data_desligamento: '2025-01-01' }), ErroCalculo);
  assert.throws(() => calcularRescisao({ salario_centavos: 100000, data_admissao: '2024-02-01', data_desligamento: '2025-01-01', ferias_vencidas: 0, ferias_dobro: 1 }), /em dobro/);
});

test('Alimentos: parcelas atualizadas, ritos da prisão e da penhora, pagamentos e prescrição', () => {
  const inpc = Object.fromEntries(['01', '02', '03', '04', '05', '06', '07'].map((m) => [`2025-${m}`, '1']));
  const base = { base: 'fixo', valor_centavos: 100000, dia_vencimento: 10, mes_inicial: '2025-01', mes_final: '2025-06', data_ajuizamento: '2025-07-01', data_final: '2025-08-01', criterio: 'indice_juros', indice: 'inpc', juros_am: '1' };
  const r = calcularAlimentos(base, { inpc });
  // janeiro: 1.000 × 1,01^7 = 1.072,14; juros de 1% × (22/31 + 6) = 71,94 → 1.144,08. E assim por diante.
  assert.deepEqual(r.tabelas[0].linhas.map((l) => reais(l[5].c)), ['1144.08', '1121.80', '1100.51', '1079.10', '1058.22', '1037.44']);
  assert.deepEqual(r.tabelas[0].linhas.map((l) => l[6]), ['Penhora', 'Penhora', 'Penhora', 'Prisão', 'Prisão', 'Prisão']);
  assert.equal(reais(resumo(r, 'Rito da penhora').centavos), '3366.39');
  assert.equal(reais(resumo(r, 'Rito da prisão').centavos), '3174.76');
  assert.equal(reais(r.total_centavos), '6541.15');
  // multa e honorários do 523 só sobre a penhora
  const m = calcularAlimentos({ ...base, multa_523: true, honorarios_523: true }, { inpc });
  assert.equal(reais(m.total_centavos), (6541.15 + 336.64 * 2).toFixed(2));
  // parcela que vence depois do ajuizamento entra na prisão
  const curso = calcularAlimentos({ ...base, mes_final: '2025-07' }, { inpc });
  assert.equal(curso.tabelas[0].linhas[6][6], 'Prisão (venceu no curso)');
  assert.equal(curso.tabelas[0].linhas[2][6], 'Penhora');
  // pagamento quita as mais antigas primeiro
  const pg = calcularAlimentos({ ...base, pagamentos: [{ data: '2025-07-15', valor_centavos: 250000 }] }, { inpc });
  assert.deepEqual(pg.tabelas[0].linhas.slice(0, 3).map((l) => l[6]), ['Quitada', 'Quitada', 'Penhora']);
  assert.ok(pg.total_centavos < r.total_centavos - 250000 + 2000);
  // percentual do salário mínimo: 30% de 1.518,00 em 2025 = 455,40; 30% de 1.412,00 em 2024 = 423,60
  const sm = calcularAlimentos({ ...base, base: 'salario_minimo', percentual_sm: '30', mes_inicial: '2024-12', criterio: 'indice_juros' }, { inpc: { ...inpc, '2024-12': '1' } });
  assert.deepEqual(sm.tabelas[0].linhas.slice(0, 2).map((l) => reais(l[2].c)), ['423.60', '455.40']);
  assert.equal(salarioMinimoEm('2023-04-30'), 130200);
  assert.equal(salarioMinimoEm('2023-05-01'), 132000);
  // prescrição de dois anos contados do ajuizamento
  const idx = { inpc: Object.fromEntries(Array.from({ length: 36 }, (_, i) => [`${2023 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`, '0.5'])) };
  const pr = calcularAlimentos({ ...base, mes_inicial: '2023-01', mes_final: '2023-12', prescricao: true }, idx);
  assert.equal(pr.tabelas[0].linhas.length, 6); // de 07/2023 em diante (ajuizou em 01/07/2025)
  assert.ok(pr.avisos.some((a) => a.includes('206')));
  assert.throws(() => calcularAlimentos({ ...base, mes_inicial: '2025-09', mes_final: '2025-10' }, { inpc }), /Nenhuma parcela vencida/);
});

test('Bancário: Price, SAC e Gauss conferidos, taxa média, tarifas e restituição', () => {
  const i = percentual('2.5');
  // Price: 50.000 a 2,5% a.m. em 48 vezes → PMT 1.800,30; saldo depois da 12ª: 42.408,31
  const price = tabela('price', 5000000, i, 48);
  assert.equal(reais(price[0].parcela), '1800.30');
  assert.equal(reais(price[11].saldo), '42408.31');
  assert.equal(price[47].saldo, 0);
  // SAC: primeira 1.041,67 + 1.250,00 = 2.291,67; última 1.067,71
  const sac = tabela('sac', 5000000, i, 48);
  assert.equal(reais(sac[0].parcela), '2291.67');
  assert.equal(reais(sac[47].parcela), '1067.71');
  // Gauss: 48.500 a 1,8% a.m. → 1.323,55; os juros somados fecham com o total
  const gauss = tabela('gauss', 4850000, percentual('1.8'), 48);
  assert.equal(reais(gauss[0].parcela), '1323.55');
  assert.ok(Math.abs(gauss.reduce((s, p) => s + p.amortizacao, 0) - 4850000) <= 48);

  const base = { valor_financiado_centavos: 5000000, taxa_am: '2,5', parcelas: 48, parcelas_pagas: 12, data_contrato: '2023-05-20', sistema: 'price',
    taxa_revisada: 'informada', taxa_revisada_am: '1.8', tarifas: [{ descricao: 'Seguro prestamista', valor_centavos: 150000 }] };
  const r = calcularBancario(base, {});
  // revisado: 48.500 a 1,8% → 1.517,53; diferença por parcela 282,77 → 12 pagas = 3.393,24
  assert.equal(reais(resumo(r, 'Parcela revisada').centavos), '1517.53');
  assert.equal(reais(resumo(r, 'Pago a maior').centavos), '3393.24');
  assert.equal(reais(resumo(r, 'Redução nas 36').centavos), (282.77 * 36).toFixed(2));
  assert.equal(reais(calcularBancario({ ...base, restituicao: 'dobro' }, {}).resumo[0].centavos), '6786.48');
  // taxa média do mês do contrato, vinda dos índices
  const idx = { tm_veiculos_pf: { '2023-04': '2.01', '2023-05': '1.60' } };
  const m = calcularBancario({ ...base, taxa_revisada: 'media', modalidade: 'tm_veiculos_pf', tarifas: [] }, idx);
  assert.equal(resumo(m, 'Taxa média do Banco Central em 05/2023').texto, '1,60% a.m.');
  assert.ok(m.avisos.some((a) => a.includes('1,56 vezes')));
  assert.throws(() => calcularBancario({ ...base, taxa_revisada: 'media', data_contrato: '2020-01-10' }, idx), /Não há taxa média de 01\/2020/);
  assert.throws(() => calcularBancario({ ...base, taxa_revisada: 'media' }, {}), /Sincronize/);
  assert.throws(() => calcularBancario({ ...base, tarifas: [{ descricao: 'x', valor_centavos: 5000000 }] }, {}), /tarifas/);
  assert.ok(calcularBancario({ ...base, metodo: 'gauss' }, {}).avisos.some((a) => a.includes('Gauss')));
});

test('Previdenciário: contagem sem sobreposição, regras da reforma e datas projetadas', () => {
  const base = { sexo: 'F', data_nascimento: '1968-05-20', der: '2026-12-12',
    vinculos: [{ inicio: '2006-01-01' }, { inicio: '1990-03-01', fim: '2005-02-28' }] };
  const r = calcularPrevidenciario(base);
  // contagem independente, dia a dia: 13.130 dias na DER e 10.544 em 13/11/2019 (faltavam 406 para 30 anos)
  assert.equal(resumo(r, 'Tempo de contribuição').texto, fmtDias(13130));
  assert.equal(resumo(r, 'Tempo em 13/11/2019').texto, fmtDias(10544));
  assert.equal(fmtDias(13130), '35 anos, 11 meses e 25 dias');
  const regra = (nome) => r.tabelas[0].linhas.find((l) => l[0].startsWith(nome));
  assert.equal(regra('Transição por pontos')[1], 'Cumpre hoje');           // 58,6 de idade + 36,0 de tempo = 94,5 ≥ 93
  assert.equal(regra('Transição por idade progressiva')[1], 'Em 20/11/2028'); // 60 anos e 6 meses em 2028
  assert.equal(regra('Transição com pedágio de 50%')[1], 'Cumpre hoje');
  assert.equal(regra('Transição com pedágio de 100%')[1], 'Cumpre hoje');
  assert.equal(regra('Aposentadoria por idade')[1], 'Em 20/05/2030');      // 62 anos
  assert.equal(regra('Regra permanente'), undefined);                      // filiada antes da reforma
  assert.equal(regra('Transição por pontos')[2], '100%');                  // 60% + 2% × (35 − 15)
  assert.equal(r.destaque.rotulo, 'Já cumpre 3 regras em 12/12/2026');
  // com a média informada: coeficiente sobre a média, limitado ao teto
  const rmi = calcularPrevidenciario({ ...base, salario_beneficio_centavos: 400000 });
  assert.equal(rmi.tabelas[0].linhas.find((l) => l[0].startsWith('Transição por pontos'))[3].c, 400000);
  assert.equal(rmi.total_centavos, 400000);
  assert.equal(calcularPrevidenciario({ ...base, salario_beneficio_centavos: 2000000 }).total_centavos, 847555);

  // sobreposição conta uma vez; especial de 25 anos (homem, 1,4) só converte até 13/11/2019
  const h = calcularPrevidenciario({ sexo: 'M', data_nascimento: '1970-01-01', der: '2020-12-31', projetar: false, vinculos: [
    { inicio: '2010-01-01', fim: '2010-12-31', tipo: 'comum' }, { inicio: '2010-07-01', fim: '2011-06-30', tipo: 'comum' },
    { inicio: '2019-01-01', fim: '2020-12-31', tipo: 'especial_25' }] });
  // 2010-01-01 a 2011-06-30 = 546 dias; especial: 317 dias até 13/11/2019 × 1,4 = 443,8 e mais 414 dias sem conversão
  assert.equal(h.tabelas[2].linhas[0][1], String(546 + 731));
  assert.equal(h.tabelas[2].linhas[2][1].startsWith(`${546 + 414 + 443} dias`), true);
  assert.equal(resumo(h, 'Carência').texto, '42 meses');
  assert.ok(h.avisos.some((a) => a.includes('especial')));

  // filiado depois da reforma: só a regra permanente; homem precisa de 65 anos e 20 de contribuição
  const novo = calcularPrevidenciario({ sexo: 'M', data_nascimento: '1990-06-15', der: '2026-12-12', vinculos: [{ inicio: '2021-02-01' }] });
  assert.equal(novo.tabelas[0].linhas.length, 1);
  assert.equal(novo.tabelas[0].linhas[0][1], 'Em 15/06/2055');
  // professora: pontos reduzidos e 25 anos de tempo
  const prof = calcularPrevidenciario({ sexo: 'F', data_nascimento: '1972-03-01', der: '2026-12-12', professor: true, vinculos: [{ inicio: '1998-02-01' }] });
  assert.ok(prof.tabelas[0].linhas.every((l) => !l[0].startsWith('Aposentadoria por idade')));
  assert.equal(prof.tabelas[0].linhas.find((l) => l[0].startsWith('Transição com pedágio de 100%'))[1], 'Cumpre hoje');
  assert.throws(() => calcularPrevidenciario({ sexo: 'F', data_nascimento: '1970-01-01', der: '2026-01-01', vinculos: [] }), /ao menos um vínculo/);
  assert.throws(() => calcularPrevidenciario({ sexo: 'F', data_nascimento: '1970-01-01', der: '2026-01-01', vinculos: [{ inicio: '2027-01-01' }] }), /depois da data de referência/);
});

test('Catálogo: cada calculadora tem formulário coerente', () => {
  const cat = catalogo();
  assert.deepEqual(cat.map((t) => t.id), ['previdenciario', 'rescisao', 'alimentos', 'bancario']);
  for (const t of cat) {
    assert.ok(t.nome && t.resumo && t.campos.length);
    for (const cp of t.campos) {
      assert.ok(cp.grupo && cp.id && cp.tipo, `${t.id}.${cp.id}`);
      if (cp.tipo === 'opcao') assert.ok(cp.opcoes.some((o) => o.id === cp.padrao), `${t.id}.${cp.id} sem padrão válido`);
      if (cp.se) assert.ok(t.campos.some((x) => x.id === cp.se.campo), `${t.id}.${cp.id}: condição aponta para campo inexistente`);
      if (cp.tipo === 'lista') assert.ok(cp.colunas.length);
    }
    assert.equal(typeof TIPOS[t.id].calcular, 'function');
  }
});
