// OpenJus: funil de leads em quadro. Usa as etapas que o assistente de atendimento do Rito já grava em leads.funil
// (migracoes/056) e acrescenta ordem dentro da coluna, motivo da perda e valor estimado.
import { linha, linhas, transacao } from './db.js';
import { falha, inteiro, opcao, texto } from './http.js';
import { ehJuridico } from './auth.js';

export const ETAPAS_FUNIL = [
  { id: 'novo', nome: 'Novo' },
  { id: 'triagem', nome: 'Em triagem' },
  { id: 'qualificado', nome: 'Qualificado' },
  { id: 'reuniao', nome: 'Reunião' },
  { id: 'equipe', nome: 'Proposta' },
  { id: 'cliente', nome: 'Fechou' },
  { id: 'perdido', nome: 'Perdido' },
];
const IDS = ETAPAS_FUNIL.map((e) => e.id);
const FINAIS_DIAS = 30; // "Fechou" e "Perdido" mostram só o mês
export const MOTIVOS_PERDA = ['Sem resposta', 'Preço', 'Fechou com outro escritório', 'Fora da área de atuação', 'Sem viabilidade jurídica', 'Desistiu', 'Outro'];

export async function rotasFunil(req, caminho, corpo, u, params) {
  const m = req.method;
  let r;

  if (caminho === '/api/funil' && m === 'GET') {
    const vals = [];
    const f = [`(l.funil NOT IN ('cliente', 'perdido') OR l.funil_em > now() - interval '${FINAIS_DIAS} days')`];
    if (params.get('de') === 'eu' || !ehJuridico(u)) { vals.push(u.id); f.push(`(l.responsavel_id = $${vals.length} OR l.responsavel_id IS NULL)`); }
    const leads = await linhas(`SELECT l.id, l.nome, l.telefone, l.email, l.origem, l.funil, l.funil_ordem, l.funil_em, l.situacao, l.area, l.resumo, l.urgente,
        l.temperatura, l.motivo_perda, l.valor_estimado_centavos, l.campanha_nome, l.cliente_id, l.responsavel_id, r.nome AS responsavel_nome,
        l.ultima_entrada_em, l.ultima_resposta_em, l.criado_em
      FROM leads l LEFT JOIN usuarios r ON r.id = l.responsavel_id WHERE ${f.join(' AND ')}
      ORDER BY l.funil_ordem, l.ultima_entrada_em DESC LIMIT 1000`, vals);
    // números do mês: quantos entraram, quantos fecharam e por que se perdeu
    const mes = await linha(`SELECT count(*) FILTER (WHERE criado_em > now() - interval '30 days')::int AS entraram,
        count(*) FILTER (WHERE funil = 'cliente' AND funil_em > now() - interval '30 days')::int AS fecharam,
        count(*) FILTER (WHERE funil = 'perdido' AND funil_em > now() - interval '30 days')::int AS perdidos FROM leads`);
    const motivos = await linhas(`SELECT COALESCE(motivo_perda, 'Sem motivo informado') AS motivo, count(*)::int AS n FROM leads
      WHERE funil = 'perdido' AND funil_em > now() - interval '90 days' GROUP BY 1 ORDER BY n DESC LIMIT 8`);
    const decididos = mes.fecharam + mes.perdidos;
    return [200, {
      colunas: ETAPAS_FUNIL.map((e) => ({ ...e, leads: leads.filter((l) => l.funil === e.id) })),
      resumo: { ...mes, conversao_pct: decididos ? Math.round((mes.fecharam / decididos) * 100) : null },
      motivos_perda: motivos, motivos_sugeridos: MOTIVOS_PERDA,
    }];
  }

  // mover no quadro: { etapa, antes_de?, motivo_perda? }. O formato antigo do Rito ({ funil }, usado pela tela do
  // Assistente) segue para a rota original, em rotas-triagem.js.
  if ((r = caminho.match(/^\/api\/leads\/(\d+)\/funil$/)) && m === 'POST' && corpo.etapa !== undefined) {
    const id = Number(r[1]);
    const etapa = opcao(corpo.etapa, IDS, { campo: 'a etapa' });
    if (!etapa) falha(400, 'Informe a etapa de destino.');
    const antesDe = inteiro(corpo.antes_de, { campo: 'antes_de' });
    const motivo = texto(corpo.motivo_perda, { campo: 'o motivo', max: 200 });
    const lead = await transacao(async () => {
      const l = await linha('SELECT id, funil, cliente_id, responsavel_id FROM leads WHERE id = $1 FOR UPDATE', [id]);
      if (!l) falha(404, 'Lead não encontrado.');
      if (!ehJuridico(u) && l.responsavel_id && l.responsavel_id !== u.id) falha(403, 'Este contato está com outra pessoa da equipe.');
      if (etapa === 'perdido' && l.funil !== 'perdido' && !motivo) falha(400, 'Diga por que este contato foi perdido.');
      // "Fechou" de verdade cria o cliente: isso é feito pela rota que já existia (POST /api/leads/:id/cliente)
      if (etapa === 'cliente' && !l.cliente_id) falha(409, 'Para fechar, transforme o contato em cliente.', { acao: 'cliente' });
      let ordem;
      const alvo = antesDe && antesDe !== id ? await linha('SELECT funil_ordem FROM leads WHERE id = $1 AND funil = $2', [antesDe, etapa]) : null;
      if (alvo) {
        const acima = await linha('SELECT max(funil_ordem) AS o FROM leads WHERE funil = $1 AND funil_ordem < $2 AND id <> $3', [etapa, alvo.funil_ordem, id]);
        ordem = acima?.o === null || acima?.o === undefined ? Number(alvo.funil_ordem) - 1 : (Number(acima.o) + Number(alvo.funil_ordem)) / 2;
      } else {
        const fim = await linha('SELECT max(funil_ordem) AS o FROM leads WHERE funil = $1 AND id <> $2', [etapa, id]);
        ordem = (fim?.o === null || fim?.o === undefined ? 0 : Number(fim.o)) + 1;
      }
      // a situação antiga acompanha a etapa (é ela que tira o lead do Radar)
      const situacao = etapa === 'perdido' ? 'arquivado' : etapa === 'cliente' ? 'virou_cliente' : etapa === 'novo' ? 'novo' : 'em_atendimento';
      const novo = await linha(`UPDATE leads SET funil = $2, funil_ordem = $3, situacao = $4,
          responsavel_id = CASE WHEN $2 <> 'novo' THEN COALESCE(responsavel_id, $5) ELSE responsavel_id END WHERE id = $1 RETURNING *`, [id, etapa, ordem, situacao, u.id]);
      // o gatilho limpa o motivo quando a etapa muda; por isso ele é gravado depois
      return etapa === 'perdido' && motivo ? linha('UPDATE leads SET motivo_perda = $2 WHERE id = $1 RETURNING *', [id, motivo]) : novo;
    });
    return [200, { lead }];
  }

  // valor estimado do caso (aparece no cartão e soma na coluna)
  if ((r = caminho.match(/^\/api\/leads\/(\d+)\/valor$/)) && m === 'PUT') {
    const centavos = corpo.valor_estimado_centavos === null || corpo.valor_estimado_centavos === '' ? null
      : inteiro(corpo.valor_estimado_centavos, { campo: 'o valor', min: 0, max: 2000000000 });
    const l = await linha('UPDATE leads SET valor_estimado_centavos = $2 WHERE id = $1 RETURNING *', [Number(r[1]), centavos]);
    if (!l) falha(404, 'Lead não encontrado.');
    return [200, { lead: l }];
  }
  return null;
}
