// Testes do suporte automático (src/lib/ajuda/responder.ts). Rodar: npm run test:ajuda  (Node 22.18+)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASE, CATEGORIAS, SUGESTOES_INICIAIS } from '../src/lib/ajuda/base.ts';
import { buscar, responder, normalizar } from '../src/lib/ajuda/responder.ts';

const TELAS = new Set(['inicio', 'ia', 'radar', 'whatsapp', 'assistente', 'agenda', 'quadro', 'atividades', 'workflows', 'funil', 'clientes', 'importar', 'contatos',
  'documentos', 'campanhas', 'assinaturas', 'processos', 'prazos', 'intimacoes', 'pecas', 'peticoes', 'jurisprudencia', 'automacao', 'creditos', 'calculos',
  'previdenciario', 'pdf', 'jurimetria', 'financeiro', 'raiox', 'caixa', 'honorarios', 'horas', 'despesas', 'faturamento', 'relatorios', 'equipes', 'equipe',
  'cargos', 'auditoria', 'bomdia', 'cofre', 'habilidades', 'chat', 'configuracoes']);
const acha = (frase, id) => {
  const r = responder(frase);
  assert.equal(r.tipo, 'resposta', `${frase} → ${r.tipo}${r.tipo === 'opcoes' ? ` (${r.opcoes.map((o) => o.id).join(', ')})` : ''}`);
  assert.equal(r.item.id, id, frase);
};

test('a base está íntegra: ids únicos, categoria válida, tela que existe, texto preenchido', () => {
  const cats = new Set(CATEGORIAS.map((c) => c.id));
  const ids = new Set();
  for (const i of BASE) {
    assert.ok(!ids.has(i.id), `id repetido: ${i.id}`); ids.add(i.id);
    assert.ok(cats.has(i.categoria), `categoria de ${i.id}`);
    assert.ok(i.pergunta.trim().endsWith('?') || i.pergunta.includes('.'), `pergunta de ${i.id}`);
    assert.ok(i.resposta.trim().length > 40, `resposta de ${i.id}`);
    if (i.tela) assert.ok(TELAS.has(i.tela), `tela de ${i.id}: ${i.tela}`);
    assert.ok(!(i.tela && i.acao), `${i.id}: tela ou ação, não as duas`);
    assert.equal(!!i.tela, !!i.rotuloTela, `botão de ${i.id}`);
  }
  for (const c of cats) assert.ok(BASE.some((i) => i.categoria === c), `categoria vazia: ${c}`);
  for (const s of SUGESTOES_INICIAIS) assert.ok(ids.has(s), `sugestão: ${s}`);
});

test('cada pergunta da base, escrita como está, leva à própria resposta', () => {
  for (const i of BASE) acha(i.pergunta, i.id);
});

test('normalizar tira acento, pontuação e caixa', () => assert.equal(normalizar('  Intimações, por favor! '), 'intimacoes por favor'));

test('dúvidas com as palavras de quem pergunta', () => {
  acha('esqueci a senha', 'senha-esqueci');
  acha('não consigo entrar no sistema', 'senha-esqueci');
  acha('quanto custa?', 'gratuito');
  acha('é de graça?', 'gratuito');
  acha('tem mensalidade', 'gratuito');
  acha('como conecto o zap', 'whatsapp-conectar');
  acha('bom dia, como ligo o whatsapp do escritório?', 'whatsapp-conectar');
  acha('meu whatsapp desconectou', 'whatsapp-conectar');
  acha('como transcrever audio do cliente', 'audio-transcrever');
  acha('minhas publicações não estão chegando', 'intimacoes-como');
  acha('como importar minha planilha do excel', 'importar');
  acha('quero migrar do astrea', 'importar');
  acha('como juntar dois pdfs', 'pdf-ferramentas');
  acha('pdf passou do limite do tribunal, como reduzir', 'pdf-ferramentas');
  acha('assinatura eletrônica vale juridicamente?', 'assinatura-validade');
  acha('mandar contrato para o cliente assinar', 'assinatura-como');
  acha('o estagiário não pode ver o financeiro', 'cargos');
  acha('como adiciono um advogado novo na equipe', 'equipe-convidar');
  acha('o limite do raio-x é um empréstimo aprovado?', 'raiox-oferta');
  acha('como importar o cnis', 'cnis');
  acha('de onde vem a selic', 'indices');
  acha('tem boleto?', 'pix-boleto');
  acha('o que é o bom dia', 'bom-dia');
  acha('modo escuro', 'tema');
  acha('ativar dois fatores na minha conta', 'duas-etapas');
  acha('sincronizar com google agenda', 'agenda-sincronizar');
  acha('a tela travou e não carrega', 'erro-tela');
  acha('os dados dos clientes vão para o chatgpt?', 'ia-dados');
  acha('comando de voz não escuta', 'voz');
});

test('erro de digitação e plural não atrapalham', () => {
  acha('como conecto o whatsap', 'whatsapp-conectar');
  acha('esqueci minha sennha', 'senha-esqueci');
  acha('intimaçoes nao aparecem', 'intimacoes-como');
  acha('assinaturra de documento', 'assinatura-como');
});

test('conversa: cumprimento, agradecimento e pedido de atendente', () => {
  assert.equal(responder('Bom dia!').tipo, 'conversa');
  assert.equal(responder('obrigado').tipo, 'conversa');
  assert.equal(responder('quero falar com um atendente').tipo, 'humano');
  assert.equal(responder('   ').tipo, 'nada');
});

test('fora do assunto não inventa resposta', () => {
  for (const f of ['qual a previsão do tempo amanhã', 'receita de bolo de cenoura', 'xyzzy plugh', 'quem ganhou o jogo ontem'])
    assert.notEqual(responder(f).tipo, 'resposta', f);
});

test('a busca da tela devolve em ordem e aceita uma palavra só', () => {
  assert.equal(buscar('cofre')[0].item.id, 'cofre');
  assert.equal(buscar('funil')[0].item.id, 'funil');
  assert.deepEqual(buscar('de para com'), []);
});
