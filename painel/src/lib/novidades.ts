// Novidades do OpenJus mostradas na Área de trabalho. A mais recente em cima.
// Entrou algo que o escritório precisa saber? Acrescente uma linha aqui no mesmo PR (título curto, uma frase de resumo).
import type { SecaoDestino } from '../components/RadarInicio';

export interface Novidade {
  data: string; // AAAA-MM-DD
  titulo: string;
  resumo: string;
  /** tela que o título abre, se houver */
  tela?: SecaoDestino;
}

export const NOVIDADES: Novidade[] = [
  {
    data: '2026-12-15',
    titulo: 'Kit de documentos logo depois do cadastro',
    resumo: 'Cadastrou o cliente, o OpenJus já oferece procuração, contrato de honorários e declaração de hipossuficiência preenchidos. Um clique gera os PDFs; outro cria os links de assinatura. O que faltar no cadastro é pedido ali mesmo.',
    tela: 'clientes',
  },
  {
    data: '2026-12-14',
    titulo: 'Fale com o OpenJus',
    resumo: 'A bolinha dourada no canto da tela ouve você: diga "abrir prazos" para ir à tela, ou faça uma pergunta e ela vai para o OpenJus IA. O reconhecimento de voz é o do navegador (Chrome, Edge e Safari).',
    tela: 'ia',
  },
  {
    data: '2026-12-14',
    titulo: 'OpenJus IA cria tarefa, compromisso e prazo, com a sua confirmação',
    resumo: 'Peça no chat e a IA monta a proposta na tela. Nada é criado antes de você clicar em Confirmar; no prazo, o sistema calcula o vencimento.',
    tela: 'ia',
  },
  {
    data: '2026-12-14',
    titulo: 'Etiquetas no Quadro, no Financeiro e na lista de processos',
    resumo: 'Filtre por etiqueta nas três telas. A Agenda ganhou menu lateral com o mês, os tipos e o que vem a seguir, e a página do processo junta notas, assistente e campos em abas.',
    tela: 'quadro',
  },
  {
    data: '2026-12-14',
    titulo: 'OpenJus IA: pergunte ao seu escritório',
    resumo: 'Um chat que consulta agenda, prazos, publicações, processos, clientes, assinaturas e honorários e responde em português. Só consulta, respeita o que cada pessoa pode ver e segue as Habilidades do escritório.',
    tela: 'ia',
  },
  {
    data: '2026-12-14',
    titulo: 'Análise previdenciária com períodos tipados',
    resumo: 'Importe o CNIS do cliente, classifique cada período (rural, especial, benefício, deficiência) e veja tempo, carência, alertas e regras.',
    tela: 'previdenciario',
  },
  {
    data: '2026-12-14',
    titulo: 'PDF com a formatação do escritório',
    resumo: 'O botão PDF da peça agora gera o arquivo pronto, com logotipo, cabeçalho, margens e numeração, sem passar pela impressão do navegador.',
    tela: 'pecas',
  },
  {
    data: '2026-12-14',
    titulo: 'Qualificação completa nos documentos',
    resumo: 'Estado civil, profissão, RG e endereço do cliente entram sozinhos na procuração e nas petições, já com nascido ou nascida.',
    tela: 'clientes',
  },
  {
    data: '2026-12-14',
    titulo: 'Agenda no Google Agenda, no iPhone e no Mac',
    resumo: 'Gere um link e assine a agenda do OpenJus no seu calendário: compromissos, prazos e tarefas com data.',
    tela: 'agenda',
  },
  {
    data: '2026-12-14',
    titulo: 'Anexos nas tarefas e versões dos arquivos',
    resumo: 'Anexe arquivos na tarefa (eles também vão para a pasta do cliente) e envie novas versões sem perder as anteriores.',
    tela: 'documentos',
  },
  {
    data: '2026-12-14',
    titulo: 'Assistente do processo e Habilidades',
    resumo: 'Na página do processo, a IA resume, lista os próximos passos, escreve ao cliente e rascunha a petição, do jeito que o escritório ensinou.',
    tela: 'habilidades',
  },
  {
    data: '2026-12-14',
    titulo: 'Notas com @',
    resumo: 'Anote no cliente, no processo ou na tarefa e chame um colega com @. O aviso chega no sino dele em segundos.',
  },
  {
    data: '2026-12-14',
    titulo: 'Ferramentas de PDF',
    resumo: 'Juntar, dividir, comprimir, proteger, gerar capa e separar por tipo de documento, sem o arquivo sair do seu computador.',
    tela: 'pdf',
  },
  {
    data: '2026-12-14',
    titulo: 'Painel de atividades',
    resumo: 'Uma barra de filtros só, visões salvas, pauta da semana, aba de concluídas e os papéis de executor, revisor e interessado.',
    tela: 'atividades',
  },
  {
    data: '2026-12-14',
    titulo: 'Etiquetas e campos do escritório',
    resumo: 'Etiquete clientes e processos, filtre a lista por cor e crie os campos que o seu escritório controla.',
    tela: 'clientes',
  },
  {
    data: '2026-12-14',
    titulo: 'Documentos do cliente em um clique',
    resumo: 'Contrato, procuração, declarações e recibo saem preenchidos com o cadastro. E o logotipo do escritório vai para as peças.',
    tela: 'clientes',
  },
  {
    data: '2026-12-14',
    titulo: 'Workflows',
    resumo: 'Monte as tarefas de cada rotina uma vez e aplique ao cliente ou ao processo, com os prazos contados.',
    tela: 'workflows',
  },
  {
    data: '2026-12-14',
    titulo: 'Aposentadoria: média e renda',
    resumo: 'Os salários do CNIS entram na média, com correção, teto, descarte e fator previdenciário.',
    tela: 'calculos',
  },
  {
    data: '2026-12-14',
    titulo: 'Área de trabalho',
    resumo: 'A primeira tela agora reúne todos os atalhos do painel, com busca e o que pede atenção.',
  },
  {
    data: '2026-12-12',
    titulo: 'Cálculos',
    resumo: 'Atualização monetária e juros, com o cálculo guardado no processo.',
    tela: 'calculos',
  },
  {
    data: '2026-12-12',
    titulo: 'Áudio do WhatsApp transcrito',
    resumo: 'Clique no áudio do cliente para ler a transcrição e receber uma sugestão de resposta.',
    tela: 'whatsapp',
  },
  {
    data: '2026-12-12',
    titulo: 'Raio-X da carteira',
    resumo: 'Sua carteira de processos em números, por OAB.',
    tela: 'raiox',
  },
  {
    data: '2026-12-12',
    titulo: 'Bom dia do escritório',
    resumo: 'O resumo do dia chega às 7h no WhatsApp.',
    tela: 'bomdia',
  },
];
