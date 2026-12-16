// Notícias jurídicas, etapa 2: classificação, destaques, lista e rotas.
//   - área e tipo saem do título, do veículo e das categorias; na dúvida, "geral" e "notícia"
//   - a pontuação reproduz o exemplo da especificação (86,7 e 39,4)
//   - a mesma decisão em três veículos ocupa uma vaga; resultado oposto e fase diferente ficam separados
//   - "hoje" é o dia de quem lê: 23h59 e 00h01, fim de semana e lista vazia
//   - as rotas respondem igual para todo mundo, só com login; token de API e chave de integração não entram
//   - matéria retirada e fonte desligada somem de destaques, grupos e lista
// Títulos e matérias são inventados. Os endereços usam os domínios do cadastro porque a API só emite link de lá;
// nenhum teste consulta os portais.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
let pglite, socket, servidor, base, fecharBanco, banco;
let cls, sel, col, canais;

before(async () => {
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE rito_app NOLOGIN');
  socket = new PGLiteSocketServer({ db: pglite, port: 0, host: '127.0.0.1' });
  await socket.start();
  const porta = socket.server?.address?.().port ?? Number(socket.getServerConn().split(':').pop());
  Object.assign(process.env, {
    CADASTRO_ABERTO: '1',
    DATABASE_URL: `postgres://postgres@127.0.0.1:${porta}/postgres?sslmode=disable`,
    DB_PAPEL: 'rito_app',
    PG_MAX_CONEXOES: '1',
    MONITOR: '0',
    WHATSAPP_PROVEDOR: 'simulador',
    IA_PROVEDOR: 'nenhum',
    RITO_CHAVE_SEGREDOS: 'chave-de-teste-das-noticias-0123456789',
    NOTICIAS_CANAIS: 'stj,camara-direito-justica,conjur',
    NOTICIAS_PAINEL: 'todos',
  });
  delete process.env.NOTICIAS_COLETAR;
  delete process.env.DATAJUD_API_KEY;
  const db = await import('../src/db.js');
  fecharBanco = db.fecharBanco;
  banco = db.banco;
  db.abrirBanco();
  const { migrar } = await import('../src/migrar.js');
  await migrar(path.join(AQUI, '..', 'migracoes'));
  cls = await import('../src/noticias/classificar.js');
  sel = await import('../src/noticias/selecao.js');
  col = await import('../src/noticias/coleta.js');
  canais = await import('../src/noticias/canais.js');
  const { criarServidor } = await import('../server.js');
  servidor = criarServidor();
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${servidor.address().port}`;
});

after(async () => {
  await new Promise((ok) => servidor?.close(ok));
  await fecharBanco?.();
  await socket?.stop();
  await pglite?.close();
});

// ---------- ajudas ----------
const HORA = 3600 * 1000;
const AGORA = new Date('2026-12-16T18:00:00Z'); // quarta-feira, 15h em Brasília
let proximoId = 1;
/** matéria classificada, como a rota entrega para a seleção */
function materia(veiculo, titulo, horasAtras, extra = {}) {
  const id = extra.id ?? proximoId++;
  const hosts = { stj: 'www.stj.jus.br', camara: 'www.camara.leg.br', migalhas: 'www.migalhas.com.br', conjur: 'conjur.com.br' };
  const a = {
    id, veiculo, titulo, categorias: extra.categorias || [],
    url: extra.url || `https://${hosts[veiculo]}/sintetico/${id}`,
    publicadoEm: new Date((extra.agora || AGORA).getTime() - horasAtras * HORA),
    coletadoEm: extra.coletadoEm || new Date((extra.agora || AGORA).getTime() - horasAtras * HORA),
  };
  return Object.assign(a, cls.classificar(a));
}
const tipoDe = (veiculo, titulo, extra) => materia(veiculo, titulo, 1, extra).tipo;

// ---------- classificação ----------
test('área: sai do título e das categorias, pode ser mais de uma, e sem evidência é "geral"', () => {
  const areas = (veiculo, titulo, categorias) => materia(veiculo, titulo, 1, { categorias }).areas;
  assert.deepEqual(areas('stj', 'Turma discute quais documentos podem comprovar atividade rural'), ['previdenciario']);
  assert.deepEqual(areas('conjur', 'Empresa não deve ICMS sobre transferência entre filiais'), ['tributario']);
  assert.deepEqual(areas('conjur', 'Juíza reconhece vínculo de emprego de entregador e manda recolher FGTS'), ['trabalhista']);
  assert.deepEqual(areas('stj', 'Plano de saúde deve indenizar por danos morais após negar cirurgia'), ['civel', 'consumidor']);
  assert.deepEqual(areas('conjur', 'Decisão inédita sobre o caso', ['Família', 'Notícias']), ['familia-sucessoes']);
  assert.deepEqual(areas('conjur', 'Entidade divulga balanço do ano'), ['geral']);
  // palavra parecida não basta: "pena" é penal, "penalidade contratual" não deveria ser decidido por pedaço de palavra
  assert.ok(!areas('conjur', 'Câmara debate regras para aplicativos de entrega').includes('penal'));
});

test('tipo: votação em comissão é atividade legislativa; proposta não vira lei e pauta não vira julgamento concluído', () => {
  const comissao = materia('camara', 'Comissão aprova proposta sobre comunicação eletrônica de atos processuais', 2);
  assert.equal(comissao.tipo, 'legislativo');
  assert.equal(comissao.qualificado, false, 'aprovação em comissão não é votação concluída');
  assert.equal(comissao.titulo, 'Comissão aprova proposta sobre comunicação eletrônica de atos processuais', 'o título não é reescrito');
  const plenario = materia('camara', 'Câmara aprova projeto que muda regras de custas judiciais', 2);
  assert.deepEqual([plenario.tipo, plenario.qualificado], ['legislativo', true]);
  const projeto = materia('camara', 'Projeto prevê prazo em dobro para advogado que atua sozinho', 2);
  assert.deepEqual([projeto.tipo, projeto.qualificado], ['legislativo', false]);
  const sancionada = materia('conjur', 'Lei que cria cadastro nacional de peritos é sancionada', 2);
  assert.equal(sancionada.qualificado, true, 'norma publicada, dita com todas as letras');

  const pauta = materia('stj', 'Primeira Seção vai julgar em fevereiro recurso sobre prova de atividade rural', 2);
  assert.deepEqual([pauta.tipo, pauta.fase, pauta.qualificado], ['julgamento', 'previsto', false]);
  const suspenso = materia('stj', 'Pedido de vista suspende julgamento sobre prova de atividade rural', 2);
  assert.deepEqual([suspenso.fase, suspenso.qualificado], ['andamento', false]);
  const tese = materia('stj', 'Primeira Seção fixa tese sobre prova de atividade rural', 2);
  assert.deepEqual([tese.tipo, tese.fase, tese.qualificado], ['julgamento', 'concluido', true]);
  const terceiro = materia('conjur', 'STF valida lei que limita honorários em causas contra a Fazenda', 2);
  assert.deepEqual([terceiro.tipo, terceiro.qualificado, terceiro.orgao], ['julgamento', true, 'stf']);
});

test('tipo: opinião, agenda, institucional e publicidade ficam marcados; o resto é notícia', () => {
  assert.equal(tipoDe('migalhas', 'Advogada alerta para erros no cálculo do 13º salário'), 'opiniao');
  assert.equal(tipoDe('migalhas', 'Nova regra pode ser aprimorada pelo Senado, diz advogada'), 'opiniao');
  assert.equal(tipoDe('migalhas', 'Prova digital exige cadeia de custódia', { url: 'https://www.migalhas.com.br/depeso/1/prova-digital' }), 'opiniao');
  assert.equal(tipoDe('conjur', 'Quem responde pela recomendação da máquina?'), 'opiniao');
  assert.equal(tipoDe('conjur', 'Limites da prova emprestada', { categorias: ['Opinião'] }), 'opiniao');
  assert.equal(tipoDe('stj', 'Tribunal realiza seminário internacional sobre crédito público'), 'agenda');
  assert.equal(tipoDe('stj', 'Sessão da Terceira Turma no dia 1º terá início às 13h'), 'agenda');
  assert.equal(tipoDe('stj', 'Presidente do tribunal recebe medalha do mérito legislativo'), 'institucional');
  assert.equal(tipoDe('stj', 'Podcast do tribunal aborda recuperação judicial'), 'institucional');
  assert.equal(tipoDe('conjur', 'Novo escritório abre as portas. Conteúdo patrocinado'), 'publicidade');
  assert.equal(tipoDe('conjur', 'Certidão criminal vai separar condenações definitivas'), 'noticia');
  // "institucional" é só o tribunal falando de si: em outro veículo, a mesma palavra não tira a matéria dos destaques
  assert.equal(tipoDe('conjur', 'Juiz visita presídio e determina interdição de ala'), 'julgamento');
  // calendário do tribunal não é julgamento
  assert.equal(tipoDe('stj', 'Tribunal suspende prazos processuais a partir de 20 de dezembro'), 'noticia');
});

test('evento: só com órgão e número explícitos; título sem identificador não tem evento', () => {
  const evento = (veiculo, titulo) => materia(veiculo, titulo, 1).evento;
  assert.equal(evento('stj', 'Primeira Seção fixa tese no Tema 1.234 sobre prova de atividade rural'), 'stj:tema:1234');
  assert.equal(evento('conjur', 'STJ fixa tese no Tema 1234 sobre prova de atividade rural'), 'stj:tema:1234');
  assert.equal(evento('conjur', 'Tema 1234: o que muda na prova de atividade rural'), null, 'sem o órgão, Tema 1234 pode ser do STF ou do STJ');
  assert.equal(evento('conjur', 'Relator vota no REsp 2.123.456 por manter a multa'), 'stj:resp:2123456');
  assert.equal(evento('conjur', 'Supremo julga ADI 7.222 e mantém piso da enfermagem'), 'stf:adi:7222');
  assert.equal(evento('camara', 'Comissão aprova PL 1234/2025, que muda o Código Civil'), 'congresso:pl:1234/2025');
  assert.equal(evento('conjur', 'Câmara aprova Projeto de Lei 1.234/25 sobre o Código Civil'), 'congresso:pl:1234/2025');
  assert.equal(evento('conjur', 'Turma mantém multa por litigância de má-fé'), null);
});

// ---------- destaques ----------
test('pontuação: reproduz o exemplo. Decisão de 6 h, do tribunal e com mais um veículo, 86,7; reportagem isolada de 1 h, 39,4', () => {
  const decisao = [
    materia('stj', 'Primeira Seção fixa tese no Tema 1234 sobre prova de atividade rural', 6),
    materia('conjur', 'STJ fixa tese no Tema 1234 sobre prova de atividade rural', 5.5),
  ];
  const reportagem = materia('conjur', 'Certidão criminal vai separar condenações definitivas', 1);
  const grupos = sel.agrupar([...decisao, reportagem]);
  assert.equal(grupos.length, 2, 'as duas coberturas da decisão são um grupo só');
  const doGrupo = (a) => grupos.find((g) => g.membros.includes(a));
  const p1 = sel.pontuar(doGrupo(decisao[0]), AGORA);
  assert.equal(p1.principal, decisao[0], 'a notícia do tribunal responsável representa o grupo, mesmo sendo a mais antiga');
  assert.deepEqual({ ...p1.parcelas, recencia: p1.parcelas.recencia.toFixed(2) }, { recencia: '36.67', qualificado: 30, cobertura: 10, orgao: 10 });
  assert.equal(p1.pontos.toFixed(1), '86.7');
  const p2 = sel.pontuar(doGrupo(reportagem), AGORA);
  assert.equal(p2.pontos.toFixed(1), '39.4');

  // no cartão, a decisão vem primeiro; em "Últimas", a reportagem (mais recente) vem primeiro
  const cartao = sel.destaques([...decisao, reportagem], { agora: AGORA });
  assert.deepEqual(cartao.map((d) => d.principal.id), [decisao[0].id, reportagem.id]);
  const ultimas = sel.listar([...decisao, reportagem], { agora: AGORA });
  assert.deepEqual(ultimas.itens.map((x) => x.principal.id), [reportagem.id, decisao[0].id]);
});

test('a mesma decisão em três veículos ocupa uma vaga, com as outras duas fontes; o bônus de cobertura para em +20', () => {
  const tres = [
    materia('stj', 'Primeira Seção fixa tese no Tema 1234 sobre prova de atividade rural', 6),
    materia('conjur', 'STJ fixa tese no Tema 1234 sobre prova de atividade rural', 5),
    materia('migalhas', 'STJ fixa tese no Tema 1234 sobre a prova de atividade rural', 4),
  ];
  const cartao = sel.destaques(tres, { agora: AGORA });
  assert.equal(cartao.length, 1);
  assert.equal(cartao[0].principal.veiculo, 'stj');
  assert.deepEqual(cartao[0].grupo.membros.filter((a) => a !== cartao[0].principal).map((a) => a.veiculo).sort(), ['conjur', 'migalhas']);
  assert.equal(cartao[0].parcelas.cobertura, 20);
  // um quarto veículo não passa do teto (veículo inventado só para a conta)
  const quatro = { id: 9001, membros: [...tres, { ...tres[1], id: 9002, veiculo: 'outro-portal' }] };
  assert.equal(sel.pontuar(quatro, AGORA).parcelas.cobertura, 20);
  // sem a notícia do órgão no grupo, vale a reportagem mais recente
  assert.equal(sel.principalDe({ id: 1, membros: tres.slice(1) }).veiculo, 'migalhas');
  // com filtro de fonte, a matéria daquele veículo vira o link principal
  assert.equal(sel.principalDe({ id: 1, membros: tres }, 'conjur').veiculo, 'conjur');
});

test('resultado oposto, fase diferente, mais de 48 h ou falta de identificador: cada matéria fica no seu grupo', () => {
  const grupos = (lista) => sel.agrupar(lista).length;
  // resultado oposto sobre o mesmo recurso
  assert.equal(grupos([
    materia('stj', 'Turma nega pedido no REsp 2.123.456 sobre multa contratual', 5),
    materia('conjur', 'STJ concede pedido no REsp 2.123.456 sobre multa contratual', 4),
  ]), 2);
  // negação muda o fato
  assert.equal(grupos([
    materia('stj', 'Primeira Seção reconhece direito no Tema 1234 sobre atividade rural', 5),
    materia('conjur', 'STJ não reconhece direito no Tema 1234 sobre atividade rural', 4),
  ]), 2);
  // três fases do mesmo tema
  assert.equal(grupos([
    materia('conjur', 'STJ vai julgar o Tema 1234 sobre prova de atividade rural', 30),
    materia('migalhas', 'STJ suspende julgamento do Tema 1234 sobre prova de atividade rural', 20),
    materia('stj', 'Primeira Seção fixa tese no Tema 1234 sobre prova de atividade rural', 5),
  ]), 3);
  // mesmo fato, mas a três dias de distância
  assert.equal(grupos([
    materia('stj', 'Primeira Seção fixa tese no Tema 1234 sobre prova de atividade rural', 60),
    materia('conjur', 'STJ fixa tese no Tema 1234 sobre prova de atividade rural', 5),
  ]), 2);
  // títulos iguais sem identificador público: semelhança sozinha não agrupa
  assert.equal(grupos([
    materia('conjur', 'Tribunal mantém multa por litigância de má-fé', 5),
    materia('migalhas', 'Tribunal mantém multa por litigância de má-fé', 4),
  ]), 2);
  // números diferentes no título (valores, percentuais) também separam
  assert.equal(grupos([
    materia('stj', 'Turma fixa em 10% a multa no REsp 2.123.456', 5),
    materia('conjur', 'STJ fixa em 20% a multa no REsp 2.123.456', 4),
  ]), 2);
  // duas matérias do mesmo veículo nunca viram "outra fonte" uma da outra
  assert.equal(grupos([
    materia('conjur', 'STJ fixa tese no Tema 1234 sobre prova de atividade rural', 5),
    materia('conjur', 'STJ fixa tese no Tema 1234 sobre a prova de atividade rural', 4),
  ]), 2);
});

test('"hoje" é o dia de quem lê: 23h59 e 00h01, outro fuso, segunda sem novidade, fim de semana e lista vazia', () => {
  // matéria das 23h50 de terça (16/12) no Recife = 02h50 UTC de quarta
  const publicada = new Date('2026-12-16T02:50:00Z');
  const a = materia('stj', 'Primeira Seção fixa tese sobre prova de atividade rural', 0, { agora: publicada });
  const em = (iso, fuso) => sel.destaques([a], { agora: new Date(iso), fuso });
  assert.equal(em('2026-12-16T02:59:00Z', 'America/Recife')[0].periodo, 'hoje'); // 23h59 de terça
  assert.equal(em('2026-12-16T03:01:00Z', 'America/Recife')[0].periodo, 'anteriores'); // 00h01 de quarta
  assert.equal(em('2026-12-16T03:01:00Z', 'America/Rio_Branco')[0].periodo, 'hoje', 'no Acre ainda é terça, 22h01');
  assert.equal(sel.diaLocal(new Date('2026-12-16T03:01:00Z'), 'America/Recife'), '2026-12-16');
  assert.equal(sel.diaLocal(new Date('2026-12-16T03:01:00Z'), 'America/Rio_Branco'), '2026-12-15');
  assert.equal(sel.diaLocal(new Date('2026-12-16T03:01:00Z'), 'Fuso/Inventado'), '2026-12-16', 'fuso inválido cai no de Brasília');

  // segunda-feira, 9h em Brasília, sem nada novo: sexta 18h (63 h) entra como dia anterior; sexta 8h (73 h) não entra
  const segunda = new Date('2026-12-14T12:00:00Z');
  const sexta18 = materia('stj', 'Turma mantém multa por litigância de má-fé', 63, { agora: segunda });
  const sexta8 = materia('stj', 'Turma afasta prescrição em ação de cobrança', 73, { agora: segunda });
  const cartao = sel.destaques([sexta18, sexta8], { agora: segunda });
  assert.deepEqual(cartao.map((d) => [d.principal.id, d.periodo]), [[sexta18.id, 'anteriores']]);
  // domingo à noite: a matéria de sábado aparece, mas nunca como "hoje"
  const domingo = new Date('2026-12-13T23:00:00Z');
  const sabado = materia('conjur', 'Certidão criminal vai separar condenações definitivas', 30, { agora: domingo });
  assert.deepEqual(sel.destaques([sabado], { agora: domingo }).map((d) => d.periodo), ['anteriores']);
  // nada recente
  assert.deepEqual(sel.destaques([], { agora: segunda }), []);
  assert.deepEqual(sel.destaques([sexta8], { agora: segunda }), []);
  // os de hoje vêm antes dos anteriores, mesmo com menos pontos
  const hojeFraco = materia('conjur', 'Certidão criminal vai separar condenações definitivas', 14.5);
  const ontemForte = materia('stj', 'Primeira Seção fixa tese sobre prova de atividade rural', 15.5);
  assert.equal(sel.diaLocal(ontemForte.publicadoEm), '2026-12-15');
  assert.deepEqual(sel.destaques([ontemForte, hojeFraco], { agora: AGORA }).map((d) => d.periodo), ['hoje', 'anteriores']);
});

test('destaques: no máximo dois por veículo quando há alternativa; opinião, agenda e institucional não entram', () => {
  const stj = [1, 2, 3, 4].map((h) => materia('stj', `Turma mantém condenação no caso ${h}`, h));
  const camara = materia('camara', 'Comissão aprova proposta sobre comunicação eletrônica de atos processuais', 5);
  const conjur = materia('conjur', 'Certidão criminal vai separar condenações definitivas', 6);
  const fora = [
    materia('migalhas', 'Advogado avalia efeitos da decisão sobre milhas', 0.5),
    materia('stj', 'Tribunal realiza seminário internacional sobre crédito público', 0.5),
    materia('stj', 'Presidente do tribunal recebe medalha do mérito legislativo', 0.5),
    materia('conjur', 'Novo escritório abre as portas. Conteúdo patrocinado', 0.5),
  ];
  const cartao = sel.destaques([...stj, camara, conjur, ...fora], { agora: AGORA });
  assert.equal(cartao.length, 4);
  assert.deepEqual(cartao.map((d) => d.principal.veiculo).sort(), ['camara', 'conjur', 'stj', 'stj']);
  assert.ok(cartao.every((d) => !fora.includes(d.principal)));
  // sem alternativa no período, o limite cede para preencher as vagas
  const soStj = sel.destaques([...stj, ...fora], { agora: AGORA });
  assert.deepEqual(soStj.map((d) => d.principal.veiculo), ['stj', 'stj', 'stj', 'stj']);
  // os dois canais da Câmara são um veículo só
  const camaras = [1, 2, 3].map((h) => materia('camara', `Câmara aprova projeto sobre o tema ${h}`, h));
  const comCamara = sel.destaques([...camaras, stj[0], conjur], { agora: AGORA });
  assert.equal(comCamara.filter((d) => d.principal.veiculo === 'camara').length, 2);
});

test('lista: cronológica, com filtros, cursor que fixa o instante e contagem do que chegou depois', () => {
  const todas = [];
  for (let i = 1; i <= 7; i++) todas.push(materia('conjur', `Juíza reconhece vínculo de emprego no caso ${i}`, i));
  todas.push(materia('stj', 'Não incide ICMS no fornecimento de cartões às instituições financeiras', 2.5));
  todas.push(materia('conjur', 'Novo escritório abre as portas. Conteúdo patrocinado', 0.2));
  todas.push(materia('migalhas', 'Advogado avalia efeitos da decisão sobre milhas', 0.3));
  todas.push(materia('stj', 'Turma mantém multa por litigância de má-fé', 8 * 24)); // fora dos sete dias

  const p1 = sel.listar(todas, { agora: AGORA, limite: 4 });
  assert.deepEqual(p1.itens.map((x) => x.principal.titulo.slice(0, 22)), ['Advogado avalia efeito', 'Juíza reconhece víncul', 'Juíza reconhece víncul', 'Não incide ICMS no for']);
  assert.ok(p1.proximoCursor);
  // chega matéria nova entre uma página e outra: a leitura não se mexe, e a novidade é só contada
  const depois = new Date(AGORA.getTime() + 5 * 60000);
  const nova = materia('conjur', 'Tribunal afasta multa aplicada a advogado', 0, { agora: depois });
  const p2 = sel.listar([...todas, nova], { agora: depois, limite: 4, cursor: sel.lerCursor(p1.proximoCursor) });
  assert.equal(p2.novas, 1);
  assert.ok(!p2.itens.some((x) => x.principal === nova));
  const p3 = sel.listar([...todas, nova], { agora: depois, limite: 4, cursor: sel.lerCursor(p2.proximoCursor) });
  assert.equal(p3.proximoCursor, null);
  const vistos = [...p1.itens, ...p2.itens, ...p3.itens].map((x) => x.grupo.id);
  assert.equal(new Set(vistos).size, vistos.length, 'nenhum grupo se repete entre as páginas');
  assert.equal(vistos.length, 9, 'opinião entra na lista; publicidade e o que passou de sete dias, não');

  // filtros
  assert.equal(sel.listar(todas, { agora: AGORA, area: 'tributario' }).itens.length, 1);
  assert.equal(sel.listar(todas, { agora: AGORA, area: 'trabalhista', fonte: 'conjur' }).itens.length, 7);
  assert.equal(sel.listar(todas, { agora: AGORA, area: 'tributario', fonte: 'conjur' }).itens.length, 0);
  // cursor de outra consulta não serve
  assert.throws(() => sel.lerCursor(p1.proximoCursor, { area: 'penal' }), sel.ErroCursor);
  assert.throws(() => sel.lerCursor('nao-e-cursor'), sel.ErroCursor);
  assert.throws(() => sel.lerCursor(Buffer.from('{"v":1,"t":-1,"d":0,"g":0}').toString('base64url')), sel.ErroCursor);

  // filtro por fonte: a matéria do veículo escolhido vira o link principal do grupo
  const grupo = [
    materia('stj', 'Primeira Seção fixa tese no Tema 1234 sobre prova de atividade rural', 6),
    materia('conjur', 'STJ fixa tese no Tema 1234 sobre prova de atividade rural', 5),
  ];
  assert.equal(sel.listar(grupo, { agora: AGORA }).itens[0].principal.veiculo, 'stj');
  assert.equal(sel.listar(grupo, { agora: AGORA, fonte: 'conjur' }).itens[0].principal.veiculo, 'conjur');
  // o grupo fica na posição da matéria que aparece: a hora mostrada, o separador de dia e a ordem dizem a mesma coisa
  const comIsolada = [...grupo, materia('camara', 'Comissão aprova projeto sobre guarda compartilhada', 5.5)];
  const ordem = (r) => r.itens.map((x) => `${x.principal.veiculo}@${(AGORA.getTime() - x.em) / HORA}`);
  assert.deepEqual(ordem(sel.listar(comIsolada, { agora: AGORA })), ['camara@5.5', 'stj@6']);
  assert.deepEqual(ordem(sel.listar(comIsolada, { agora: AGORA, fonte: 'conjur' })), ['conjur@5']);
  for (const x of sel.listar(comIsolada, { agora: AGORA }).itens) assert.equal(x.em, x.principal.publicadoEm.getTime());
});

// ---------- rotas ----------
function sessao() {
  let cookie = null;
  return async (metodo, caminho, corpo) => {
    const res = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { ...(corpo !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, corpo: await res.json().catch(() => null), cache: res.headers.get('cache-control') };
  };
}
const comToken = (token) => async (metodo, caminho) => {
  const res = await fetch(`${base}${caminho}`, { method: metodo, headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status };
};
const ANA = sessao();
const BRUNO = sessao();   // advogado do mesmo escritório
const REC = sessao();     // recepcionista: cargo personalizado
const OUTRA = sessao();   // dona de outro escritório
const ids = {};

/** grava uma matéria como a coleta gravaria: artigo + origem no canal */
async function semear(canalId, titulo, horasAtras, extra = {}) {
  const canal = canais.canalPorId(canalId);
  const hosts = { stj: 'www.stj.jus.br', camara: 'www.camara.leg.br', conjur: 'conjur.com.br' };
  const { rows } = await banco().query(`INSERT INTO noticias_artigos (veiculo, url, titulo, publicado_em)
    VALUES ($1, $2, $3, now() - make_interval(secs => $4)) RETURNING id`,
  [canal.veiculo, extra.url || `https://${hosts[canal.veiculo]}/sintetico/${Math.random().toString(36).slice(2)}`, titulo, Math.round(horasAtras * 3600)]);
  await banco().query('INSERT INTO noticias_origens (canal_id, artigo_id) VALUES ($1, $2)', [canalId, rows[0].id]);
  return rows[0].id;
}
const todosOsLinks = (corpo) => corpo.itens.flatMap((i) => [i.url, ...i.outras_fontes.map((o) => o.url)]);

test('rotas: destaques e lista com o contrato combinado; a resposta é igual para todo mundo e não fica em cache', async () => {
  assert.equal((await ANA('POST', '/api/auth/cadastro', { escritorio: 'Alfa', nome: 'Ana Dona', email: 'ana@nt.test', senha: 'SenhaForte123' })).status, 201);
  assert.equal((await OUTRA('POST', '/api/auth/cadastro', { escritorio: 'Beta', nome: 'Bia Dona', email: 'bia@nt.test', senha: 'SenhaForte123' })).status, 201);
  for (const [chave, s] of [['bruno', BRUNO], ['rec', REC]]) {
    const r = await ANA('POST', '/api/equipe', { nome: `Pessoa ${chave}`, email: `${chave}@nt.test`, papel: 'advogado' });
    assert.equal(r.status, 201, JSON.stringify(r.corpo));
    ids[chave] = r.corpo.usuario.id;
    assert.equal((await s('POST', '/api/auth/entrar', { email: `${chave}@nt.test`, senha: r.corpo.senha_provisoria })).status, 200);
  }
  // catálogo vazio e coleta nunca feita: nada para mostrar, sem erro
  let r = await ANA('GET', '/api/noticias/destaques');
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  assert.deepEqual([r.corpo.itens, r.corpo.estado, r.corpo.verificado_em], [[], 'atrasado', null]);
  assert.equal(r.corpo.fontes_atrasadas.length, 3);

  await col.registrarCanais(canais.canaisLigados());
  await banco().query('UPDATE noticias_canais SET verificado_em = now()');
  ids.stj = await semear('stj', 'Primeira Seção fixa tese no Tema 1234 sobre prova de atividade rural', 3);
  ids.conjur = await semear('conjur', 'STJ fixa tese no Tema 1234 sobre prova de atividade rural', 2);
  ids.camara = await semear('camara-direito-justica', 'Comissão aprova proposta sobre comunicação eletrônica de atos processuais', 1);
  await semear('conjur', 'Limites da prova emprestada no processo civil', 0.5, { url: 'https://conjur.com.br/2026-dez-16/limites-da-prova-emprestada/' });
  await banco().query(`UPDATE noticias_artigos SET categorias = '{Opinião}' WHERE titulo LIKE 'Limites da prova%'`);
  // link de host que não está no cadastro do veículo nunca sai, mesmo que chegue ao banco
  await semear('stj', 'Turma mantém multa por litigância de má-fé', 0.2, { url: 'https://exemplo.invalid/materia' });

  r = await ANA('GET', '/api/noticias/destaques?fuso=America%2FRecife');
  assert.equal(r.status, 200);
  assert.match(r.cache, /no-store/);
  assert.deepEqual([r.corpo.estado, r.corpo.fontes_atrasadas, r.corpo.fuso], ['ok', [], 'America/Recife']);
  assert.match(r.corpo.data_local, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(r.corpo.verificado_em);
  assert.equal(r.corpo.itens.length, 2, 'a decisão (dois veículos, uma vaga) e a votação na comissão; a opinião fica fora');
  const [decisao, comissao] = r.corpo.itens;
  assert.deepEqual(Object.keys(decisao).sort(), ['areas', 'artigo_id', 'dia_local', 'fonte', 'grupo_id', 'outras_fontes', 'periodo', 'publicado_em', 'tipo', 'titulo', 'url', 'veiculo']);
  assert.deepEqual([decisao.artigo_id, decisao.grupo_id, decisao.fonte, decisao.tipo, decisao.areas], [`a_${ids.stj}`, `g_${ids.stj}`, 'STJ', 'julgamento', ['previdenciario']]);
  assert.deepEqual(decisao.outras_fontes.map((o) => [o.artigo_id, o.fonte, o.veiculo]), [[`a_${ids.conjur}`, 'ConJur', 'conjur']]);
  assert.deepEqual(Object.keys(decisao.outras_fontes[0]).sort(), ['artigo_id', 'fonte', 'publicado_em', 'titulo', 'url', 'veiculo']);
  assert.deepEqual([comissao.fonte, comissao.tipo], ['Agência Câmara', 'legislativo']);
  assert.ok(todosOsLinks(r.corpo).every((u) => /^https:\/\/(www\.stj\.jus\.br|www\.camara\.leg\.br|conjur\.com\.br)\//.test(u)));

  // nada pessoal na resposta: Bruno, a recepcionista e a dona de outro escritório recebem exatamente o mesmo
  const deBruno = await BRUNO('GET', '/api/noticias/destaques?fuso=America%2FRecife');
  const daOutra = await OUTRA('GET', '/api/noticias/destaques?fuso=America%2FRecife');
  assert.deepEqual(deBruno.corpo.itens, r.corpo.itens);
  assert.deepEqual(daOutra.corpo.itens, r.corpo.itens);
  assert.ok(!JSON.stringify(r.corpo).includes('aberta'), 'a marca de "link já aberto" não passa pelo servidor');

  // lista: a opinião aparece, na ordem cronológica; filtros e catálogos
  r = await ANA('GET', '/api/noticias');
  assert.equal(r.status, 200);
  assert.deepEqual(r.corpo.itens.map((i) => i.tipo), ['opiniao', 'legislativo', 'julgamento']);
  assert.equal(r.corpo.proximo_cursor, null);
  assert.deepEqual(r.corpo.filtros.fontes, [{ id: 'stj', nome: 'STJ' }, { id: 'camara', nome: 'Agência Câmara' }, { id: 'conjur', nome: 'ConJur' }]);
  assert.ok(r.corpo.filtros.areas.some((a) => a.id === 'geral') && r.corpo.filtros.areas.length === 11);
  assert.deepEqual(r.corpo.portais, [{ nome: 'Migalhas', url: 'https://www.migalhas.com.br/' }], 'veículo não integrado: só o atalho para o portal');
  r = await ANA('GET', '/api/noticias?area=previdenciario&fonte=conjur&limite=1');
  assert.equal(r.corpo.itens.length, 1);
  assert.deepEqual([r.corpo.itens[0].veiculo, r.corpo.itens[0].outras_fontes[0].veiculo], ['conjur', 'stj'], 'com filtro de fonte, a matéria dela é o link principal');
  // paginação pela rota
  r = await ANA('GET', '/api/noticias?limite=2');
  assert.equal(r.corpo.itens.length, 2);
  const p2 = await ANA('GET', `/api/noticias?limite=2&cursor=${encodeURIComponent(r.corpo.proximo_cursor)}`);
  assert.deepEqual([p2.corpo.itens.length, p2.corpo.proximo_cursor, p2.corpo.novas], [1, null, 0]);
  assert.equal((await ANA('GET', `/api/noticias?area=penal&cursor=${encodeURIComponent(r.corpo.proximo_cursor)}`)).status, 400, 'cursor de outra consulta');
});

test('rotas: parâmetro inválido dá 400; sem sessão, 401; token de API e chave de integração não entram; cargo personalizado lê', async () => {
  for (const q of ['/api/noticias/destaques?fuso=Marte%2FOlimpo', '/api/noticias?area=inventada', '/api/noticias?fonte=migalhas', '/api/noticias?fonte=desconhecida',
    '/api/noticias?limite=0', '/api/noticias?limite=51', '/api/noticias?limite=abc', '/api/noticias?cursor=xyz']) {
    assert.equal((await ANA('GET', q)).status, 400, q);
  }
  assert.equal((await ANA('GET', '/api/noticias?limite=50')).status, 200);
  // só leitura: não existe rota de escrita aqui
  assert.equal((await ANA('POST', '/api/noticias', {})).status, 404);
  assert.equal((await ANA('PUT', '/api/noticias/1/aberta', {})).status, 404);

  // cargo personalizado (recepcionista): lê as notícias; rota sem regra continuaria recusada
  const modelos = (await ANA('GET', '/api/cargos')).corpo.modelos;
  const cargo = await ANA('POST', '/api/cargos', modelos.find((m) => m.nome === 'Recepcionista'));
  assert.equal(cargo.status, 201, JSON.stringify(cargo.corpo));
  assert.equal((await ANA('POST', '/api/cargos/atribuir', { usuario_id: ids.rec, cargo_id: cargo.corpo.cargo.id })).status, 200);
  assert.equal((await REC('GET', '/api/noticias/destaques')).status, 200);
  assert.equal((await REC('GET', '/api/noticias')).status, 200);
  assert.equal((await REC('POST', '/api/noticias', {})).status, 403);

  // sem sessão e com a sessão encerrada
  assert.equal((await sessao()('GET', '/api/noticias/destaques')).status, 401);
  assert.equal((await sessao()('GET', '/api/noticias')).status, 401);
  const temporaria = sessao();
  assert.equal((await temporaria('POST', '/api/auth/entrar', { email: 'ana@nt.test', senha: 'SenhaForte123' })).status, 200);
  assert.equal((await temporaria('GET', '/api/noticias/destaques')).status, 200);
  await temporaria('POST', '/api/auth/sair', {});
  assert.equal((await temporaria('GET', '/api/noticias/destaques')).status, 401);

  // token pessoal de API (leitura e escrita) e chave de integração: as notícias são só do painel
  const leitura = (await ANA('POST', '/api/tokens', { nome: 'Leitura' })).corpo.token;
  const escrita = (await ANA('POST', '/api/tokens', { nome: 'Escrita', escopo: 'escrita', dias: 7 })).corpo.token;
  assert.match(leitura, /^ritopat_/);
  assert.equal((await comToken(leitura)('GET', '/api/eu')).status, 200, 'o token vale em outras rotas');
  for (const t of [leitura, escrita]) {
    assert.equal((await comToken(t)('GET', '/api/noticias/destaques')).status, 403);
    assert.equal((await comToken(t)('GET', '/api/noticias')).status, 403);
  }
  const chave = (await ANA('POST', '/api/integracoes', { nome: 'Painel do escritório' })).corpo.chave;
  assert.match(chave, /^rito_\d+_/);
  assert.equal((await comToken(chave)('GET', '/api/noticias/destaques')).status, 401);
  assert.equal((await comToken(chave)('GET', '/api/noticias')).status, 401);
});

test('estado da coleta: canal atrasado deixa a resposta "parcial" e é nomeado; canal sem novidade não é atraso', async () => {
  // a Câmara foi conferida há 20 min e não trouxe nada novo: continua em dia, e é a conferência mais antiga
  await banco().query(`UPDATE noticias_canais SET verificado_em = now() - interval '20 minutes' WHERE id = 'camara-direito-justica'`);
  let r = await ANA('GET', '/api/noticias/destaques');
  assert.equal(r.corpo.estado, 'ok');
  const haMinutos = (Date.now() - new Date(r.corpo.verificado_em).getTime()) / 60000;
  assert.ok(haMinutos > 19 && haMinutos < 22, `verificado_em é a conferência mais antiga entre os canais em dia (${haMinutos})`);
  // o STJ parou há duas horas
  await banco().query(`UPDATE noticias_canais SET verificado_em = now() - interval '2 hours', falhas = 4, erro = 'tempo' WHERE id = 'stj'`);
  r = await ANA('GET', '/api/noticias');
  assert.equal(r.corpo.estado, 'parcial');
  assert.deepEqual(r.corpo.fontes_atrasadas, [{ id: 'stj', nome: 'STJ · Notícias', veiculo: 'stj' }]);
  assert.ok(r.corpo.itens.some((i) => i.veiculo === 'stj'), 'as matérias que já estavam continuam');
  // todos parados
  await banco().query(`UPDATE noticias_canais SET verificado_em = now() - interval '2 hours'`);
  r = await ANA('GET', '/api/noticias/destaques');
  assert.deepEqual([r.corpo.estado, r.corpo.fontes_atrasadas.length], ['atrasado', 3]);
  const haHoras = (Date.now() - new Date(r.corpo.verificado_em).getTime()) / HORA;
  assert.ok(haHoras > 1.9 && haHoras < 2.1, 'com tudo parado, vale a hora real da última conferência');
  assert.ok(r.corpo.itens.length > 0);
  await banco().query('UPDATE noticias_canais SET verificado_em = now(), falhas = 0, erro = NULL');
});

test('retirada: o link some dos destaques, dos grupos e da lista na resposta seguinte, e não volta na coleta', async () => {
  const antes = await ANA('GET', '/api/noticias/destaques');
  const urlConjur = antes.corpo.itens[0].outras_fontes[0].url;
  assert.ok(todosOsLinks(antes.corpo).includes(urlConjur));
  // retirada feita por fora das rotas (é o que o comando `npm run noticias -- --retirar` faz, em outro processo)
  assert.equal(await col.retirarArtigo(String(ids.conjur)), true);
  for (const rota of ['/api/noticias/destaques', '/api/noticias', '/api/noticias?fonte=conjur', '/api/noticias?area=previdenciario']) {
    const r = await ANA('GET', rota);
    assert.equal(r.status, 200);
    assert.ok(!todosOsLinks(r.corpo).includes(urlConjur), rota);
    assert.ok(!JSON.stringify(r.corpo).includes(`a_${ids.conjur}"`), rota);
  }
  const depois = await ANA('GET', '/api/noticias/destaques');
  assert.deepEqual([depois.corpo.itens[0].artigo_id, depois.corpo.itens[0].outras_fontes], [`a_${ids.stj}`, []], 'a decisão continua, agora só com a fonte que ficou');

  // o canal ainda traz a matéria: a coleta seguinte não a devolve
  const rss = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Canal</title><item>
    <title>STJ fixa tese no Tema 1234 sobre prova de atividade rural</title><link>${urlConjur}</link>
    <pubDate>${new Date(Date.now() - 2 * HORA).toUTCString()}</pubDate></item></channel></rss>`;
  await banco().query(`UPDATE noticias_canais SET proxima_em = now() - interval '1 second' WHERE id = 'conjur'`);
  const coleta = await col.coletar({ canais: [canais.canalPorId('conjur')], buscar: async () => ({ status: 200, etag: null, modificado: null, tipo: 'application/rss+xml', corpo: Buffer.from(rss) }) });
  assert.deepEqual([coleta.canais[0].resultado, coleta.canais[0].retirados, coleta.canais[0].novos], ['coletado', 1, 0]);
  assert.ok(!todosOsLinks((await ANA('GET', '/api/noticias')).corpo).includes(urlConjur));
});

test('fonte desligada: os links dela saem de todas as respostas, inclusive de dentro dos grupos', async () => {
  const idNovo = await semear('conjur', 'STJ fixa tese no Tema 1234 sobre a prova de atividade rural', 2.5);
  let r = await ANA('GET', '/api/noticias/destaques');
  assert.deepEqual(r.corpo.itens[0].outras_fontes.map((o) => o.artigo_id), [`a_${idNovo}`], 'a nova cobertura entrou no grupo da decisão');
  assert.ok(todosOsLinks((await ANA('GET', '/api/noticias')).corpo).some((u) => u.startsWith('https://conjur.com.br/')));

  const antes = process.env.NOTICIAS_CANAIS;
  process.env.NOTICIAS_CANAIS = 'stj,camara-direito-justica';
  try {
    for (const rota of ['/api/noticias/destaques', '/api/noticias']) {
      r = await ANA('GET', rota);
      assert.equal(r.status, 200);
      assert.ok(!todosOsLinks(r.corpo).some((u) => u.includes('conjur.com.br')), rota);
      assert.ok(r.corpo.itens.every((i) => i.veiculo !== 'conjur'));
    }
    assert.equal((await ANA('GET', '/api/noticias?fonte=conjur')).status, 400, 'fonte desligada deixa de ser filtro');
    r = await ANA('GET', '/api/noticias');
    assert.deepEqual(r.corpo.filtros.fontes.map((f) => f.id), ['stj', 'camara']);
    assert.deepEqual(r.corpo.portais.map((p) => p.nome), ['Migalhas', 'ConJur']);
    assert.equal(r.corpo.fontes_atrasadas.length, 0, 'canal desligado não conta como atrasado');
  } finally {
    process.env.NOTICIAS_CANAIS = antes;
  }
  assert.ok(todosOsLinks((await ANA('GET', '/api/noticias')).corpo).some((u) => u.startsWith('https://conjur.com.br/')), 'religada, volta');
});

test('piloto: NOTICIAS_PAINEL liga o bloco para todos, para alguns escritórios ou para ninguém, sem mexer na coleta', async () => {
  assert.equal(canais.noticiasNoPainel(7, {}), false, 'sem a variável, ninguém vê');
  assert.equal(canais.noticiasNoPainel(7, { NOTICIAS_PAINEL: '' }), false);
  assert.equal(canais.noticiasNoPainel(7, { NOTICIAS_PAINEL: 'todos' }), true);
  assert.equal(canais.noticiasNoPainel(7, { NOTICIAS_PAINEL: '3, 7' }), true);
  assert.equal(canais.noticiasNoPainel(17, { NOTICIAS_PAINEL: '3, 7' }), false, '17 não é 7');
  assert.equal(canais.noticiasNoPainel(2, { NOTICIAS_PAINEL: '1' }), false, '"1" é a conta 1, não "ligado para todos"');

  const contaAna = (await ANA('GET', '/api/eu')).corpo.conta.id;
  assert.equal((await ANA('GET', '/api/eu')).corpo.recursos.noticias, true);
  const antes = process.env.NOTICIAS_PAINEL;
  try {
    // só o escritório da Ana está no piloto
    process.env.NOTICIAS_PAINEL = String(contaAna);
    assert.equal((await ANA('GET', '/api/eu')).corpo.recursos.noticias, true);
    assert.equal((await BRUNO('GET', '/api/noticias/destaques')).status, 200, 'o piloto é do escritório inteiro');
    assert.equal((await OUTRA('GET', '/api/eu')).corpo.recursos.noticias, false);
    assert.equal((await OUTRA('GET', '/api/noticias/destaques')).status, 403);
    assert.equal((await OUTRA('GET', '/api/noticias')).status, 403);
    // bloco desligado: o painel recebe o aviso em /api/eu e para de chamar; a rota recusa quem insistir
    process.env.NOTICIAS_PAINEL = '';
    assert.equal((await ANA('GET', '/api/eu')).corpo.recursos.noticias, false);
    assert.equal((await ANA('GET', '/api/noticias/destaques')).status, 403);
    // desligar o bloco não apaga nem pausa nada: o catálogo continua lá
    assert.ok((await banco().query(`SELECT count(*)::int AS n FROM noticias_artigos WHERE situacao = 'publicado'`)).rows[0].n > 0);
  } finally {
    process.env.NOTICIAS_PAINEL = antes;
  }
  assert.equal((await OUTRA('GET', '/api/noticias/destaques')).status, 200);
});
