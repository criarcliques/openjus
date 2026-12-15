// Testes do interpretador de comandos de voz (src/lib/voz/comandos.ts). Rodar: npm run test:voz  (Node 22.18+)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpretar, normalizar } from '../src/lib/voz/comandos.ts';

const TELAS = [
  ['inicio', 'Área de trabalho'], ['ia', 'OpenJus IA'], ['radar', 'Radar'], ['whatsapp', 'WhatsApp'], ['agenda', 'Agenda'], ['quadro', 'Quadro'], ['clientes', 'Clientes'],
  ['documentos', 'Documentos'], ['processos', 'Processos'], ['prazos', 'Pra fazer'], ['intimacoes', 'Intimações'], ['pecas', 'Peças'], ['peticoes', 'Petições'],
  ['creditos', 'Precatórios e RPV'], ['calculos', 'Cálculos'], ['pdf', 'Ferramentas de PDF'], ['pdf-juntar', 'Juntar PDFs'], ['pdf-dividir', 'Dividir PDF'], ['pdf-tipos', 'Dividir PDF por tipo (IA)'],
  ['pdf-comprimir', 'Comprimir PDF'], ['financeiro', 'Financeiro'], ['honorarios', 'Contratos e recebimentos'], ['relatorios', 'Relatórios'], ['equipes', 'Equipe'], ['chat', 'Chat da equipe'],
  ['configuracoes', 'Configurações'], ['habilidades', 'Habilidades da IA'],
].map(([id, rotulo]) => ({ id, rotulo }));
const abre = (frase, id) => assert.deepEqual({ tipo: interpretar(frase, TELAS).tipo, id: interpretar(frase, TELAS).id }, { tipo: 'abrir', id }, frase);
const pergunta = (frase) => assert.equal(interpretar(frase, TELAS).tipo, 'perguntar', frase);

test('normalizar tira acento, pontuação e caixa', () => assert.equal(normalizar('  Abrir as Intimações, por favor! '), 'abrir as intimacoes por favor'));

test('pedidos de abrir tela, com os jeitos comuns de falar', () => {
  abre('Abrir prazos', 'prazos');
  abre('abra a agenda', 'agenda');
  abre('Vá para o financeiro', 'financeiro');
  abre('ir para a tela de clientes', 'clientes');
  abre('me mostra as intimações', 'intimacoes');
  abre('quero ver os precatórios', 'creditos');
  abre('abre o WhatsApp', 'whatsapp');
  abre('abrir conversas', 'whatsapp');
  abre('Abrir ferramentas de PDF.', 'pdf');
  abre('abrir juntar PDF', 'pdf-juntar');
  abre('abra as configurações por favor', 'configuracoes');
  abre('openjus abra os relatórios', 'relatorios');
  abre('abrir a OpenJus IA', 'ia');
  abre('voltar para o início', 'inicio');
  abre('abrir pra fazer', 'prazos');
  abre('abrir o chat da equipe', 'chat');
  abre('abrir habilidades', 'habilidades');
});

test('só o nome da tela também abre; nome mais específico ganha do genérico', () => {
  abre('Prazos', 'prazos');
  abre('financeiro', 'financeiro');
  abre('abrir dividir pdf por tipo', 'pdf-tipos');
  abre('abrir dividir pdf', 'pdf-dividir');
});

test('pergunta ou pedido de trabalho vai para a IA, mesmo citando uma tela', () => {
  pergunta('Quais prazos vencem esta semana?');
  pergunta('Como está minha agenda amanhã?');
  pergunta('Crie uma tarefa para ligar para o perito');
  pergunta('abra o processo do João da Silva');
  pergunta('mostre os clientes que fazem aniversário este mês');
  pergunta('abrir uma coisa que não existe');
  pergunta('abra');
});

test('tela que a pessoa não pode ver não abre: vira pergunta', () => {
  const semFinanceiro = TELAS.filter((t) => t.id !== 'financeiro');
  assert.equal(interpretar('abrir financeiro', semFinanceiro).tipo, 'perguntar');
});

test('empate entre telas: pede para escolher; frase vazia não faz nada', () => {
  const duas = [{ id: 'a', rotulo: 'Relatório mensal' }, { id: 'b', rotulo: 'Relatório semanal' }];
  const r = interpretar('abrir relatório', duas);
  assert.equal(r.tipo, 'escolher');
  assert.equal(r.opcoes.length, 2);
  assert.deepEqual(interpretar('   ', TELAS), { tipo: 'vazio' });
  assert.deepEqual(interpretar('...', TELAS), { tipo: 'vazio' });
});
