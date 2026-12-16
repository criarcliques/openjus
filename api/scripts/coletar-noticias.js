// Notícias jurídicas: coleta pela linha de comando (agendador do sistema, homologação de canal e manutenção).
//
//   npm run noticias                          uma rodada: os canais ligados que estão na hora
//   npm run noticias -- --canal stj           só este canal, agora (ignora o intervalo; respeita reserva e suspensão)
//   npm run noticias -- --canal stj --ensaio  homologação: consulta e confere, SEM gravar nada (não precisa de banco)
//   npm run noticias -- --situacao            como está cada canal
//   npm run noticias -- --retirar <id|url>    tira uma matéria do ar e impede que volte
//   npm run noticias -- --reativar <canal>    volta a coletar um canal suspenso (401/403)
//
// O resumo traz só contagens, motivos e datas. O ensaio mostra também até dez endereços de amostra, para conferir os
// links à mão. Nenhum título de matéria é impresso.
import { abrirBanco, fecharBanco } from '../src/db.js';
import { CANAIS, canalPorId, canaisLigados } from '../src/noticias/canais.js';
import { buscarCanal, decodificar } from '../src/noticias/rede.js';
import { lerFeed } from '../src/noticias/feed.js';
import { normalizarItem } from '../src/noticias/normalizar.js';
import { coletar, retirarArtigo, reativarCanal, situacaoDosCanais } from '../src/noticias/coleta.js';

const args = process.argv.slice(2);
const tem = (nome) => args.includes(nome);
const valor = (nome) => { const i = args.indexOf(nome); return i === -1 ? null : args[i + 1] || ''; };
const sair = (msg) => { console.error(msg); process.exit(1); };

async function ensaio(canal) {
  const r = await buscarCanal(canal);
  const out = { canal: canal.id, status: r.status, tipo: r.tipo, bytes: r.corpo?.length ?? 0, etag: !!r.etag, last_modified: !!r.modificado };
  if (r.status !== 200) return out;
  const feed = lerFeed(decodificar(r.corpo, r.tipo));
  const validos = [];
  const descartados = {};
  for (const item of feed.itens) {
    const x = normalizarItem(item, canal);
    if (x.ok) validos.push(x.artigo); else descartados[x.motivo] = (descartados[x.motivo] || 0) + 1;
  }
  const datas = validos.map((a) => a.publicadoEm.getTime());
  return {
    ...out, formato: feed.formato, itens: feed.itens.length, validos: validos.length, descartados,
    com_id_externo: validos.filter((a) => a.idExterno).length,
    com_categorias: validos.filter((a) => a.categorias.length).length,
    enderecos_distintos: new Set(validos.map((a) => a.url)).size,
    mais_antiga: datas.length ? new Date(Math.min(...datas)).toISOString() : null,
    mais_recente: datas.length ? new Date(Math.max(...datas)).toISOString() : null,
    amostra_de_links: validos.slice(0, 10).map((a) => a.url),
  };
}

const idCanal = valor('--canal');
const canal = idCanal === null ? null : canalPorId(idCanal);
if (idCanal !== null && !canal) sair(`Canal desconhecido: "${idCanal}". Canais: ${CANAIS.map((c) => c.id).join(', ')}.`);

if (tem('--ensaio')) {
  if (!canal) sair('O ensaio é de um canal por vez: --canal <id> --ensaio');
  console.log(JSON.stringify(await ensaio(canal), null, 2));
  process.exit(0);
}

abrirBanco();
try {
  if (tem('--situacao')) {
    console.log(JSON.stringify(await situacaoDosCanais(), null, 2));
  } else if (tem('--retirar')) {
    const ok = await retirarArtigo(valor('--retirar'));
    console.log(ok ? 'Matéria retirada. Ela não volta nas próximas coletas.' : 'Nada retirado: informe o id do artigo ou o endereço completo da matéria (de um veículo do cadastro).');
    if (!ok) process.exitCode = 1;
  } else if (tem('--reativar')) {
    const ok = await reativarCanal(valor('--reativar'));
    console.log(ok ? 'Canal reativado.' : 'Esse canal não está suspenso.');
    if (!ok) process.exitCode = 1;
  } else {
    const ligados = canaisLigados();
    // canal que depende de autorização do veículo só grava se estiver em NOTICIAS_CANAIS; para testar antes, use --ensaio
    if (canal && !ligados.some((c) => c.id === canal.id)) {
      sair(`O canal "${canal.id}" não está ligado nesta instalação (NOTICIAS_CANAIS).${canal.autorizacao ? ` ${canal.autorizacao}` : ''}\nPara testar sem gravar: --canal ${canal.id} --ensaio`);
    }
    const res = await coletar({ canais: ligados, so: canal?.id || null, forcar: !!canal });
    console.log(JSON.stringify(res, null, 2));
    if (res.canais.some((c) => c.resultado === 'falha' || c.resultado === 'suspenso')) process.exitCode = 1;
  }
} finally {
  await fecharBanco();
}
