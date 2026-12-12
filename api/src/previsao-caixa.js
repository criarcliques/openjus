// OpenJus: previsão de caixa. Quanto o escritório tem a receber em cada mês, a partir dos contratos de honorários:
//   - fixo: o saldo (total menos o que já foi pago) no vencimento;
//   - parcelado: parcelas mensais iguais a partir do vencimento da primeira; o que já foi pago quita as mais antigas;
//   - êxito: aparece à parte, como expectativa, na data que o escritório prevê (previsao_exito). O valor é o percentual
//     sobre o valor da causa (ou o valor total do contrato, quando informado), pesado pela chance, se houver.
// Com o custo fixo mensal informado pelo escritório, a tela avisa os meses em que o que está contratado não cobre o custo.
// É uma projeção do que está cadastrado, não uma promessa de recebimento.
import { linha, linhas, query } from './db.js';
import { falha, inteiro, data } from './http.js';
import { hoje } from './datas.js';
import { lerConfig, gravarConfig } from './openjus-comum.js';

const mesDe = (iso) => String(iso).slice(0, 7);
function somarMeses(iso, n) {
  const [a, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  return `${alvo.getUTCFullYear()}-${String(alvo.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}
const isoDe = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);

/** As parcelas que ainda faltam de um contrato. Pura: usada nos testes. */
export function parcelasAbertas(h, pagoCentavos) {
  const total = Number(h.valor_total_centavos) || 0;
  const n = h.modalidade === 'parcelado' ? Math.max(1, Number(h.parcelas) || 1) : 1;
  const base = Math.floor(total / n);
  const venc = isoDe(h.vencimento);
  let resto = Math.max(0, Number(pagoCentavos) || 0);
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const valor = i === n - 1 ? total - base * (n - 1) : base; // a última leva os centavos da divisão
    const quita = Math.min(resto, valor);
    resto -= quita;
    if (valor - quita > 0) out.push({ parcela: i + 1, de: n, vencimento: venc ? somarMeses(venc, i) : null, valor_centavos: valor - quita });
  }
  return out;
}

export async function montarPrevisao({ meses = 6, agora = new Date() } = {}) {
  const cfg = await lerConfig();
  const custo = Number(cfg.custo_fixo_mensal_centavos) || 0;
  const dia = hoje(agora);
  const primeiro = `${mesDe(dia)}-01`;
  const lista = Array.from({ length: meses }, (_, i) => mesDe(somarMeses(primeiro, i)));
  const porMes = new Map(lista.map((m) => [m, { mes: m, firme_centavos: 0, exito_centavos: 0, itens: [] }]));
  const atrasado = { total_centavos: 0, itens: [] };
  const semData = { total_centavos: 0, itens: [] };
  const depois = { firme_centavos: 0, exito_centavos: 0 };

  const hs = await linhas(`SELECT h.*, c.nome AS cliente_nome, p.numero_cnj, p.valor_causa,
      COALESCE((SELECT sum(g.valor_centavos) FROM honorarios_pagamentos g WHERE g.honorario_id = h.id), 0)::bigint AS pago_centavos
    FROM honorarios h JOIN clientes c ON c.id = h.cliente_id LEFT JOIN processos p ON p.id = h.processo_id
    WHERE h.situacao = 'aberto' ORDER BY h.id LIMIT 5000`);

  for (const h of hs) {
    const rotulo = { honorario_id: h.id, cliente_id: h.cliente_id, cliente_nome: h.cliente_nome, descricao: h.descricao, numero_cnj: h.numero_cnj, modalidade: h.modalidade };
    if (h.modalidade === 'exito') {
      const bruto = Number(h.valor_total_centavos) > 0 ? Number(h.valor_total_centavos)
        : h.percentual_exito && h.valor_causa ? Math.round(Number(h.valor_causa) * 100 * (Number(h.percentual_exito) / 100)) : 0;
      const liquido = Math.max(0, bruto - Number(h.pago_centavos));
      if (!liquido) continue;
      const esperado = h.chance_exito === null || h.chance_exito === undefined ? liquido : Math.round(liquido * (h.chance_exito / 100));
      const item = { ...rotulo, tipo: 'exito', valor_centavos: esperado, valor_cheio_centavos: liquido, chance_exito: h.chance_exito, vencimento: isoDe(h.previsao_exito) };
      const quando = isoDe(h.previsao_exito);
      if (!quando) { semData.itens.push(item); continue; } // êxito sem previsão não soma em mês nenhum
      const alvo = porMes.get(mesDe(quando < dia ? dia : quando));
      if (alvo) { alvo.exito_centavos += esperado; alvo.itens.push(item); } else depois.exito_centavos += esperado;
      continue;
    }
    for (const pc of parcelasAbertas(h, h.pago_centavos)) {
      const item = { ...rotulo, tipo: 'firme', valor_centavos: pc.valor_centavos, vencimento: pc.vencimento, parcela: h.modalidade === 'parcelado' ? `${pc.parcela}/${pc.de}` : null };
      if (!pc.vencimento) { semData.total_centavos += pc.valor_centavos; semData.itens.push(item); continue; }
      if (pc.vencimento < dia) { atrasado.total_centavos += pc.valor_centavos; atrasado.itens.push(item); continue; }
      const alvo = porMes.get(mesDe(pc.vencimento));
      if (alvo) { alvo.firme_centavos += pc.valor_centavos; alvo.itens.push(item); } else depois.firme_centavos += pc.valor_centavos;
    }
  }
  const mesesOut = lista.map((m) => {
    const x = porMes.get(m);
    x.itens.sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento)));
    const saldo = custo ? x.firme_centavos - custo : null;
    return { ...x, custo_fixo_centavos: custo || null, saldo_centavos: saldo, alerta: custo > 0 && saldo < 0 };
  });
  return {
    hoje: dia, meses: mesesOut, atrasado, sem_data: semData, depois,
    custo_fixo_mensal_centavos: custo || null,
    totais: { firme_centavos: mesesOut.reduce((s, x) => s + x.firme_centavos, 0), exito_centavos: mesesOut.reduce((s, x) => s + x.exito_centavos, 0),
      meses_em_alerta: mesesOut.filter((x) => x.alerta).length },
    aviso: 'Projeção do que está contratado e cadastrado. O êxito é uma expectativa e não entra no saldo.',
  };
}

export async function rotasPrevisaoCaixa(req, caminho, corpo, u, params) {
  const m = req.method;
  let r;
  if (caminho === '/api/previsao-caixa' && m === 'GET') {
    const meses = Math.min(Math.max(Number(params.get('meses')) || 6, 3), 24);
    return [200, await montarPrevisao({ meses })];
  }
  if (caminho === '/api/previsao-caixa/config' && m === 'PUT') {
    if (u.papel !== 'dono') falha(403, 'Só o responsável pelo escritório informa o custo fixo.');
    const v = corpo.custo_fixo_mensal_centavos === null || corpo.custo_fixo_mensal_centavos === '' ? 0
      : inteiro(corpo.custo_fixo_mensal_centavos, { campo: 'o custo fixo', min: 0, max: 2000000000 }) || 0;
    await gravarConfig({ custo_fixo_mensal_centavos: v });
    return [200, { custo_fixo_mensal_centavos: v || null }];
  }
  // quando o escritório espera receber o êxito, e com que chance
  if ((r = caminho.match(/^\/api\/honorarios\/(\d+)\/previsao$/)) && m === 'PUT') {
    const quando = corpo.previsao_exito ? data(corpo.previsao_exito, { campo: 'a previsão' }) : null;
    const chance = corpo.chance_exito === null || corpo.chance_exito === undefined || corpo.chance_exito === '' ? null
      : inteiro(corpo.chance_exito, { campo: 'a chance', min: 0, max: 100 });
    const h = await linha('SELECT id FROM honorarios WHERE id = $1', [Number(r[1])]);
    if (!h) falha(404, 'Contrato não encontrado.');
    await query('UPDATE honorarios SET previsao_exito = $2, chance_exito = $3, atualizado_em = now() WHERE id = $1', [h.id, quando, chance]);
    return [200, { ok: true, previsao_exito: quando, chance_exito: chance }];
  }
  return null;
}
