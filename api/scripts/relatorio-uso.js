// Medição de uso do piloto: o relatório (docs/medicao.md).
//
//   npm run uso -- --piloto-desde 2027-01-04              duas semanas antes e quatro de piloto
//   npm run uso -- --piloto-desde 2027-01-04 --antes 2 --semanas 6
//   npm run uso -- --piloto-desde 2027-01-04 --json       o mesmo, para planilha ou outro programa
//   npm run uso -- --apagar                               apaga tudo o que foi medido
//
// Sai sempre agregado por grupo (piloto e controle). Nenhuma linha por pessoa ou por escritório é impressa.
import { abrirBanco, fecharBanco } from '../src/db.js';
import { relatorioDeUso, apagarUso, RETENCAO_DIAS } from '../src/uso.js';

const args = process.argv.slice(2);
const tem = (nome) => args.includes(nome);
const valor = (nome) => { const i = args.indexOf(nome); return i === -1 ? null : args[i + 1] || ''; };
const sair = (msg) => { console.error(msg); process.exit(1); };
const inteiro = (nome, padrao, max) => {
  const v = valor(nome);
  if (v === null) return padrao;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) sair(`${nome}: informe um número inteiro de 0 a ${max}.`);
  return n;
};
const n = (v, sufixo = '') => (v === null || v === undefined ? '-' : `${String(v).replace('.', ',')}${sufixo}`);
const col = (texto, largura) => String(texto).padStart(largura);

function imprimir(r) {
  console.log(`Piloto desde ${r.piloto_desde}`);
  console.log(`Piloto:   ${r.grupos.piloto.escritorios} escritório(s), ${r.grupos.piloto.pessoas} advogado(s)`);
  console.log(`Controle: ${r.grupos.controle.escritorios} escritório(s), ${r.grupos.controle.pessoas} advogado(s)\n`);
  console.log('Dias ativos por advogado na semana (quem não voltou conta zero)');
  console.log(`${'semana'.padEnd(26)}${col('piloto', 9)}${col('antigos', 9)}${col('novos', 8)}${col('controle', 11)}${col('antigos', 9)}${col('novos', 8)}`);
  for (const s of r.semanas) {
    const rotulo = `${s.fase === 'antes' ? 'antes ' : 'piloto'} ${s.de} a ${s.ate.slice(5)}${s.completa ? '' : '*'}`;
    console.log(`${rotulo.padEnd(26)}${col(n(s.piloto.dias_ativos_media), 9)}${col(n(s.piloto.antigos.dias_ativos_media), 9)}${col(n(s.piloto.novos.dias_ativos_media), 8)}${col(n(s.controle.dias_ativos_media), 11)}${col(n(s.controle.antigos.dias_ativos_media), 9)}${col(n(s.controle.novos.dias_ativos_media), 8)}`);
  }
  const v = r.variacao_dias_ativos;
  console.log(`\nVariação (piloto menos antes): piloto ${n(v.piloto)}, controle ${n(v.controle)}, diferença ${n(v.diferenca)} dia(s) por semana\n`);
  console.log('Bloco de notícias (grupo piloto)');
  console.log(`${'semana'.padEnd(26)}${col('expostas', 9)}${col('abriram', 9)}${col('repetiram', 10)}${col('cliques', 8)}${col('listas', 7)}${col('filtros', 8)}${col('coberturas', 11)}`);
  for (const s of r.semanas.filter((x) => x.fase === 'piloto')) {
    const b = s.piloto.bloco;
    console.log(`${`${s.de} a ${s.ate.slice(5)}${s.completa ? '' : '*'}`.padEnd(26)}${col(b.expostas, 9)}${col(n(b.abriram_fonte_pct, '%'), 9)}${col(n(b.repetiram_pct, '%'), 10)}${col(b.cliques, 8)}${col(b.listas, 7)}${col(b.filtros, 8)}${col(b.coberturas, 11)}`);
  }
  console.log('  abriram: pessoas expostas que abriram ao menos uma fonte na semana; repetiram: em dois dias ou mais\n');
  console.log('Operação (mediana do primeiro acesso do dia)');
  console.log(`${'semana'.padEnd(26)}${col('carga P', 9)}${col('carga C', 9)}${col('1ª tela P', 11)}${col('1ª tela C', 11)}${col('prazos P', 10)}${col('prazos C', 10)}`);
  const seg = (ms) => (ms === null ? '-' : `${(ms / 1000).toFixed(1).replace('.', ',')} s`);
  for (const s of r.semanas) {
    console.log(`${`${s.fase === 'antes' ? 'antes ' : 'piloto'} ${s.de} a ${s.ate.slice(5)}${s.completa ? '' : '*'}`.padEnd(26)}${col(seg(s.piloto.operacao.carga_ms_mediana), 9)}${col(seg(s.controle.operacao.carga_ms_mediana), 9)}${col(seg(s.piloto.operacao.trabalho_ms_mediana), 11)}${col(seg(s.controle.operacao.trabalho_ms_mediana), 11)}${col(n(s.piloto.operacao.dias_com_prazos_pct, '%'), 10)}${col(n(s.controle.operacao.dias_com_prazos_pct, '%'), 10)}`);
  }
  console.log('  carga: até a Área de trabalho aparecer; 1ª tela: da Área de trabalho até abrir a primeira tela; prazos: dias ativos em que a tela de prazos foi aberta');
  console.log('  P = piloto, C = controle; * = semana em andamento\n');
  for (const a of r.avisos) console.log(`Atenção: ${a}`);
  console.log(`As linhas com mais de ${RETENCAO_DIAS} dias são apagadas sozinhas.`);
}

abrirBanco();
try {
  if (tem('--apagar')) {
    console.log(`${await apagarUso()} linha(s) de medição apagada(s).`);
  } else {
    const desde = valor('--piloto-desde');
    if (!desde) sair('Informe o início do piloto: npm run uso -- --piloto-desde AAAA-MM-DD');
    const r = await relatorioDeUso({ pilotoDesde: desde, semanasAntes: inteiro('--antes', 2, 12), semanas: inteiro('--semanas', 4, 26) });
    if (tem('--json')) console.log(JSON.stringify(r, null, 2)); else imprimir(r);
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await fecharBanco();
}
