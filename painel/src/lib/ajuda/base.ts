// BASE DE AJUDA — as perguntas frequentes do OpenJus e as respostas que o suporte automático usa.
// É a única fonte: a tela Ajuda lista, e o respondedor (./responder.ts) procura aqui. Para corrigir ou acrescentar
// uma resposta, edite só este arquivo. Regras do texto: frase curta, caminho do menu com "›", sem promessa que o
// sistema não cumpre. `tela` é o id da tela que o botão "Abrir" leva (os mesmos do menu, em App.tsx).

export type CategoriaAjuda =
  | 'comecar' | 'conta' | 'processos' | 'atendimento' | 'documentos' | 'calculos' | 'financeiro' | 'ia' | 'raiox' | 'equipe' | 'dados';

export interface ItemAjuda {
  id: string;
  categoria: CategoriaAjuda;
  pergunta: string;
  /** parágrafos separados por linha em branco */
  resposta: string;
  /** passo a passo, quando houver */
  passos?: string[];
  /** tela que resolve a dúvida */
  tela?: string;
  /** em vez de tela: abre a aba Sugerir melhoria da própria Ajuda */
  acao?: 'sugerir';
  /** nome do botão que abre a tela */
  rotuloTela?: string;
  /** outros jeitos de perguntar a mesma coisa (palavras soltas, sem acento obrigatório) */
  chaves: string;
}

export const CATEGORIAS: Array<{ id: CategoriaAjuda; rotulo: string }> = [
  { id: 'comecar', rotulo: 'Primeiros passos' },
  { id: 'conta', rotulo: 'Conta e acesso' },
  { id: 'processos', rotulo: 'Processos e prazos' },
  { id: 'atendimento', rotulo: 'Clientes e WhatsApp' },
  { id: 'documentos', rotulo: 'Documentos e assinatura' },
  { id: 'calculos', rotulo: 'Cálculos' },
  { id: 'financeiro', rotulo: 'Financeiro' },
  { id: 'ia', rotulo: 'OpenJus IA' },
  { id: 'raiox', rotulo: 'Raio-X da carteira' },
  { id: 'equipe', rotulo: 'Equipe e segurança' },
  { id: 'dados', rotulo: 'Dados e suporte' },
];

export const BASE: ItemAjuda[] = [
  // ---------- Primeiros passos ----------
  {
    id: 'o-que-e', categoria: 'comecar',
    pergunta: 'O que é o OpenJus?',
    resposta: 'É o sistema de gestão do escritório de advocacia: prazos, processos, clientes, WhatsApp, assinatura eletrônica, cálculos e financeiro no mesmo lugar, com um login só.\n\nEle é aberto (licença MIT) e foi feito sobre o Rito.',
    chaves: 'o que e para que serve sistema software crm gestao escritorio funcionalidades',
  },
  {
    id: 'gratuito', categoria: 'comecar',
    pergunta: 'Quanto custa o OpenJus? É gratuito mesmo?',
    resposta: 'Sim. Não há mensalidade nem limite de usuários, processos ou clientes.\n\nO único custo que pode aparecer vem de fora: se o escritório escolher a API oficial do WhatsApp (Meta) ou uma IA em nuvem com chave própria, quem cobra é o fornecedor, direto do escritório.',
    chaves: 'gratis gratuito preco valor quanto custa mensalidade plano pagar cobranca assinatura pago limite usuarios de graca',
  },
  {
    id: 'primeiros-passos', categoria: 'comecar',
    pergunta: 'Acabei de criar a conta. Por onde começo?',
    resposta: 'Quatro passos deixam o escritório funcionando no primeiro dia.',
    passos: [
      'Cadastre a sua OAB em Configurações › Intimações (DJEN): as publicações passam a chegar sozinhas.',
      'Traga clientes e processos em Clientes › Importar planilha.',
      'Conecte o WhatsApp do escritório em Configurações › WhatsApp.',
      'Chame a equipe em Equipe › Pessoas e acessos.',
    ],
    tela: 'configuracoes', rotuloTela: 'Abrir Configurações',
    chaves: 'comecar inicio iniciar configurar primeira vez onboarding novo como usar tutorial passo a passo',
  },
  {
    id: 'importar', categoria: 'comecar',
    pergunta: 'Como trago meus dados de outro sistema ou de uma planilha?',
    resposta: 'Em Clientes › Importar planilha, envie um arquivo CSV ou XLSX com clientes, processos e honorários. O OpenJus reconhece as colunas pelo cabeçalho, mostra o que vai gravar antes de gravar e não duplica o que já existe.\n\nSe você vem de outro sistema, exporte os dados dele em planilha e importe aqui. Se alguma coluna não for reconhecida, renomeie o cabeçalho para um nome comum (Nome, CPF, Número do processo) e envie de novo.',
    tela: 'importar', rotuloTela: 'Abrir Importar planilha',
    chaves: 'importar migrar migracao planilha excel csv xlsx astrea projuris advbox outro sistema trazer dados clientes processos subir base',
  },
  {
    id: 'celular', categoria: 'comecar',
    pergunta: 'Dá para usar no celular?',
    resposta: 'Sim. O OpenJus abre no navegador do celular e pode ser instalado como aplicativo: no menu do navegador, escolha "Adicionar à tela inicial" (iPhone) ou "Instalar app" (Android). Não precisa de loja de aplicativos.',
    chaves: 'celular app aplicativo mobile iphone android instalar baixar telefone tablet',
  },
  {
    id: 'achar-tela', categoria: 'comecar',
    pergunta: 'Como encontro uma tela ou um processo rapidamente?',
    resposta: 'Aperte Ctrl+K (⌘K no Mac) em qualquer tela. A busca procura telas, clientes, processos, prazos, peças e documentos de uma vez.\n\nNo menu lateral, cada pasta abre no clique, e você pode fixar até quatro telas no topo pelo alfinete que aparece ao passar o mouse.',
    chaves: 'buscar busca procurar achar encontrar menu atalho ctrl k fixar alfinete favoritos pasta navegar onde fica',
  },
  {
    id: 'tema', categoria: 'comecar',
    pergunta: 'Tem modo escuro?',
    resposta: 'Tem. O botão de sol e lua, no topo da tela, alterna entre o tema claro e o escuro. A escolha fica guardada no seu navegador.',
    chaves: 'tema escuro claro dark mode noturno cor aparencia',
  },

  // ---------- Conta e acesso ----------
  {
    id: 'senha-esqueci', categoria: 'conta',
    pergunta: 'Esqueci minha senha. E agora?',
    resposta: 'Na tela de entrada, clique em "Esqueci minha senha" e siga as instruções.\n\nSe não conseguir por lá, fale com o responsável pelo escritório: ele redefine o seu acesso em Equipe › Pessoas e acessos.',
    chaves: 'esqueci senha recuperar redefinir resetar nao consigo entrar login acesso bloqueado perdi',
  },
  {
    id: 'senha-trocar', categoria: 'conta',
    pergunta: 'Como troco minha senha, meu nome ou meu e-mail?',
    resposta: 'Em Configurações › Minha conta. A senha precisa de pelo menos 8 caracteres, com letras e números.',
    tela: 'configuracoes', rotuloTela: 'Abrir Configurações',
    chaves: 'trocar mudar alterar senha nome email e-mail cadastro perfil minha conta dados pessoais',
  },
  {
    id: 'duas-etapas', categoria: 'conta',
    pergunta: 'Como ligo a verificação em duas etapas na minha conta?',
    resposta: 'Em Configurações › Minha conta, ative a verificação em duas etapas e leia o QR Code com um aplicativo autenticador (Google Authenticator, Authy ou similar). A partir daí, o OpenJus pede o código de seis dígitos a cada entrada.\n\nNão confunda com o Cofre: o Cofre guarda o segundo fator dos tribunais, não o da sua conta.',
    tela: 'configuracoes', rotuloTela: 'Abrir Configurações',
    chaves: 'duas etapas dois fatores 2fa autenticador codigo seguranca da conta verificacao login authenticator',
  },
  {
    id: 'nao-vejo-tela', categoria: 'conta',
    pergunta: 'Por que não vejo uma tela que meu colega vê?',
    resposta: 'Porque o seu cargo não libera aquele módulo. Cada tela pertence a um módulo (processos, financeiro, WhatsApp...) e o responsável pelo escritório define o que cada cargo vê em Equipe › Cargos.\n\nPeça a ele para ajustar o seu cargo. A tela aparece no menu assim que a permissão for dada.',
    chaves: 'nao aparece nao vejo sumiu tela menu permissao acesso negado sem permissao cargo liberar bloqueado financeiro escondido',
  },

  // ---------- Processos e prazos ----------
  {
    id: 'intimacoes-como', categoria: 'processos',
    pergunta: 'Como o OpenJus encontra as minhas intimações?',
    resposta: 'Ele consulta o Diário de Justiça Eletrônico Nacional (DJEN) pelas OABs e pelos nomes que você cadastra em Configurações › Intimações (DJEN). As publicações novas aparecem em Processos › Intimações e no Radar.\n\nSe uma publicação não apareceu, confira se a OAB e a UF estão certas e se o nome monitorado é o mesmo que sai no diário.',
    tela: 'intimacoes', rotuloTela: 'Abrir Intimações',
    chaves: 'intimacao intimacoes publicacao publicacoes diario djen oab monitorar nao chegou nao apareceu captura recorte',
  },
  {
    id: 'prazo-automatico', categoria: 'processos',
    pergunta: 'Como uma publicação vira prazo e tarefa sozinha?',
    resposta: 'Cada intimação nova é lida de duas formas: por regras (o prazo escrito no texto ou a tabela por tipo de ato) e pela IA do escritório. O prazo é contado pelo calendário do tribunal e nasce como "a conferir"; a tarefa entra no Quadro com responsável. Se as duas leituras divergem, vale o prazo menor.\n\nA intimação continua como não lida até alguém abrir. Nada é dado como certo sem um advogado conferir.',
    tela: 'automacao', rotuloTela: 'Abrir Automação',
    chaves: 'prazo automatico publicacao vira prazo tarefa automacao ia calcula contagem dias uteis calendario tribunal',
  },
  {
    id: 'a-conferir', categoria: 'processos',
    pergunta: 'O que significa "a conferir"?',
    resposta: 'É o selo de tudo o que o sistema calculou sozinho: prazos criados pela automação e cálculos. O item só deixa de estar "a conferir" quando um advogado abre, confere e marca "Conferi".\n\nÉ uma trava de propósito: o OpenJus adianta o trabalho, mas a responsabilidade pelo prazo é de quem advoga.',
    chaves: 'a conferir conferi conferido selo status prazo calculo validar revisar confirmar',
  },
  {
    id: 'desligar-automacao', categoria: 'processos',
    pergunta: 'Como desligo a criação automática de prazos?',
    resposta: 'Em Processos › Automação. Só o responsável pelo escritório liga e desliga. Desligada, as intimações continuam chegando, mas nenhum prazo ou tarefa é criado sozinho.',
    tela: 'automacao', rotuloTela: 'Abrir Automação',
    chaves: 'desligar desativar parar automacao prazo automatico nao quero ligar ativar',
  },
  {
    id: 'link-processo', categoria: 'processos',
    pergunta: 'Como mostro o andamento do processo para o cliente?',
    resposta: 'Pelo link do processo. Na página do processo, crie o link e envie ao cliente: ele abre sem login e vê o andamento em linguagem simples, com os últimos passos.\n\nO link não mostra nomes, CPF, valores nem o texto da publicação. Tem validade e pode ser desativado quando você quiser. Copie na hora: por segurança, o endereço completo aparece uma única vez.',
    tela: 'processos', rotuloTela: 'Abrir Processos',
    chaves: 'link processo cliente acompanhar andamento portal do cliente compartilhar enviar status juridiques area do cliente',
  },
  {
    id: 'link-segredo', categoria: 'processos',
    pergunta: 'Por que não consigo criar o link de um processo?',
    resposta: 'Processo em segredo de justiça não aceita link, por proteção do próprio cliente. Nos demais, confira se você tem permissão no módulo de processos.',
    chaves: 'link nao cria erro segredo de justica sigilo processo bloqueado',
  },
  {
    id: 'precatorio-selo', categoria: 'processos',
    pergunta: 'O que é o selo de Precatórios e RPV?',
    resposta: 'É um selo e um filtro nos processos com requisitório expedido ou em execução contra ente público. O sistema chega a isso lendo o texto das movimentações, então confira nos autos.\n\nÉ só leitura: nada sai do escritório e não há oferta ligada ao selo.',
    tela: 'creditos', rotuloTela: 'Abrir Precatórios e RPV',
    chaves: 'precatorio precatorios rpv requisitorio selo filtro fazenda publica ente publico execucao',
  },
  {
    id: 'workflows', categoria: 'processos',
    pergunta: 'Para que servem os Workflows?',
    resposta: 'Para não montar a mesma rotina toda vez. Em Agenda › Workflows, você descreve uma vez as tarefas, os prazos e os honorários de um tipo de caso; depois aplica a um cliente ou a um processo e tudo nasce com as datas contadas a partir do dia da aplicação.',
    tela: 'workflows', rotuloTela: 'Abrir Workflows',
    chaves: 'workflow workflows fluxo rotina modelo de tarefas padrao checklist esteira automatizar tarefas',
  },
  {
    id: 'quadro', categoria: 'processos',
    pergunta: 'Como funciona o Quadro de tarefas?',
    resposta: 'Em Agenda › Quadro, as tarefas ficam em quatro colunas: A fazer, Fazendo, Aguardando e Feito. Arraste com o mouse ou mova pelo teclado. Soltar em "Feito" conclui a tarefa.',
    tela: 'quadro', rotuloTela: 'Abrir Quadro',
    chaves: 'quadro kanban tarefas colunas arrastar a fazer fazendo aguardando feito concluir tarefa',
  },
  {
    id: 'agenda-sincronizar', categoria: 'processos',
    pergunta: 'Consigo ver a agenda do OpenJus no Google Agenda ou no iPhone?',
    resposta: 'Sim. Na Agenda, abra "Sincronizar a agenda" e copie o endereço para o Google Agenda, o iPhone ou o Mac. Compromissos, prazos e tarefas com data passam a aparecer lá.\n\nA sincronização é de leitura: o que você criar no Google não volta para o OpenJus.',
    tela: 'agenda', rotuloTela: 'Abrir Agenda',
    chaves: 'agenda google calendar calendario iphone mac sincronizar sincronismo ics outlook compromisso',
  },
  {
    id: 'tribunais', categoria: 'processos',
    pergunta: 'Onde configuro o acesso aos tribunais?',
    resposta: 'Em Configurações › Tribunais (PJe). É o acesso usado para intimações e protocolo. O segundo fator e o certificado A1 ficam no Cofre.',
    tela: 'configuracoes', rotuloTela: 'Abrir Configurações',
    chaves: 'tribunal tribunais pje eproc acesso protocolo peticionar peticionamento configurar login tribunal',
  },

  // ---------- Clientes e WhatsApp ----------
  {
    id: 'whatsapp-conectar', categoria: 'atendimento',
    pergunta: 'Como conecto o WhatsApp do escritório?',
    resposta: 'Em Configurações › WhatsApp, escolha a forma de conexão. A mais simples é o QR Code: gere o código e leia com o WhatsApp do celular do escritório, como no WhatsApp Web. Também há a API oficial da Meta e gateways (Evolution, WAHA, Z-API).\n\nAntes de ligar o número de verdade, use o Simulador para testar o atendimento sem enviar nada a ninguém.',
    tela: 'configuracoes', rotuloTela: 'Abrir Configurações',
    chaves: 'whatsapp zap wpp conectar conexao qr code numero celular meta evolution waha z-api ligar vincular desconectou caiu',
  },
  {
    id: 'whatsapp-custo', categoria: 'atendimento',
    pergunta: 'Usar o WhatsApp no OpenJus é cobrado?',
    resposta: 'Pelo QR Code, não. Pela API oficial da Meta, as mensagens iniciadas pelo escritório são cobradas pela própria Meta, e avisos como o Bom dia exigem modelo de mensagem aprovado por ela.',
    chaves: 'whatsapp custo preco pago cobrado meta api oficial tarifa mensagem template modelo',
  },
  {
    id: 'audio-transcrever', categoria: 'atendimento',
    pergunta: 'Como transcrevo um áudio que o cliente mandou?',
    resposta: 'Na conversa, clique em "Transcrever" no áudio. Depois, "Ver análise do áudio" traz o resumo, o pedido do cliente e uma resposta sugerida.\n\nPor padrão a transcrição roda no próprio servidor: o áudio não sai dele e não há custo por uso. Nome de pessoa é o ponto fraco de toda transcrição, então confira.',
    tela: 'whatsapp', rotuloTela: 'Abrir WhatsApp',
    chaves: 'audio transcrever transcricao voz mensagem de voz ouvir whisper resumo analise do audio',
  },
  {
    id: 'resposta-sugerida', categoria: 'atendimento',
    pergunta: 'A resposta sugerida é enviada sozinha ao cliente?',
    resposta: 'Não. "Usar resposta" só preenche a caixa de mensagem. Você lê, ajusta e envia. A sugestão é descartada pelo próprio sistema quando traz número, data ou promessa que não estava na conversa.',
    chaves: 'resposta sugerida automatica envia sozinho ia responde cliente sugestao enviar mensagem robo',
  },
  {
    id: 'bom-dia', categoria: 'atendimento',
    pergunta: 'O que é o Bom dia do escritório?',
    resposta: 'É um resumo que cada pessoa da equipe recebe no próprio WhatsApp, no horário escolhido (7h por padrão): prazos de hoje, atrasados, agenda, tarefas e quantas intimações há para ler. Um envio por pessoa por dia.\n\nVem desligado. Para ligar, vá em Equipe › Bom dia e escolha quem recebe.',
    tela: 'bomdia', rotuloTela: 'Abrir Bom dia',
    chaves: 'bom dia resumo diario manha 7h whatsapp equipe prazos de hoje aviso lembrete ligar',
  },
  {
    id: 'funil', categoria: 'atendimento',
    pergunta: 'Como acompanho os contatos que ainda não fecharam contrato?',
    resposta: 'No Funil, em Clientes › Funil. Os contatos ficam em colunas (novo, em triagem, qualificado, reunião, proposta, fechou, perdido). Arraste entre as colunas, registre o valor estimado e, quando perder, o motivo. O quadro mostra há quantos dias cada contato está parado.',
    tela: 'funil', rotuloTela: 'Abrir Funil',
    chaves: 'funil leads lead contatos prospeccao comercial vendas captacao oportunidade perdido motivo de perda kanban',
  },
  {
    id: 'kit-documentos', categoria: 'atendimento',
    pergunta: 'Como gero procuração e contrato de um cliente novo?',
    resposta: 'Logo depois de cadastrar o cliente, o OpenJus oferece o kit de documentos: os três do início já vêm marcados e saem preenchidos com o cadastro. Confira e gere.\n\nOs arquivos ficam guardados nos documentos do cliente e podem ser editados antes de ir para assinatura. Os dados do escritório que entram neles são os de Configurações › Documentos.',
    tela: 'clientes', rotuloTela: 'Abrir Clientes',
    chaves: 'procuracao contrato de honorarios declaracao kit documentos gerar modelo cliente novo hipossuficiencia preencher',
  },

  // ---------- Documentos e assinatura ----------
  {
    id: 'assinatura-como', categoria: 'documentos',
    pergunta: 'Como envio um documento para assinatura?',
    resposta: 'Em Clientes › Assinaturas, clique em enviar, suba o PDF e informe quem assina. Cada pessoa recebe um link só dela: informa nome e CPF, desenha ou digita a assinatura e aceita.\n\nA via final sai com a página "Registro de assinaturas" e vai para os documentos como imutável. Se você cadastrar o CPF do signatário, só aquele CPF consegue assinar.',
    passos: ['Abra Clientes › Assinaturas.', 'Envie o PDF e cadastre os signatários.', 'Mande a cada um o link dele (WhatsApp ou e-mail).', 'Acompanhe quem já assinou na mesma tela.'],
    tela: 'assinaturas', rotuloTela: 'Abrir Assinaturas',
    chaves: 'assinar assinatura eletronica digital enviar documento pdf contrato procuracao docusign clicksign link signatario',
  },
  {
    id: 'assinatura-validade', categoria: 'documentos',
    pergunta: 'A assinatura eletrônica do OpenJus tem validade jurídica?',
    resposta: 'É assinatura eletrônica nos termos da MP 2.200-2/2001, art. 10, § 2º, e da Lei 14.063/2020. Cada assinatura guarda nome e CPF informados, data e hora, IP, navegador, o código de integridade do documento (SHA-256) e, se a pessoa permitir, a localização.\n\nNão é assinatura com certificado ICP-Brasil e não faz prova de vida por selfie. Para atos que exigem certificado digital, use o certificado.',
    chaves: 'assinatura validade juridica vale legal icp brasil certificado digital mp 2200 lei 14063 evidencias prova selfie',
  },
  {
    id: 'pdf-ferramentas', categoria: 'documentos',
    pergunta: 'Como junto, divido ou comprimo um PDF?',
    resposta: 'Em Ferramentas de PDF há oito ferramentas: gerar capa, comprimir, dividir, converter imagens, juntar, remover senha, proteger com senha e dividir por tipo de documento com IA.\n\nElas rodam no seu navegador. O arquivo não precisa ser enviado a lugar nenhum para ser juntado, dividido ou comprimido.',
    tela: 'pdf', rotuloTela: 'Abrir Ferramentas de PDF',
    chaves: 'pdf juntar unir mesclar dividir separar comprimir reduzir tamanho converter imagem jpg senha proteger capa ilovepdf limite tribunal mb',
  },
  {
    id: 'documentos-limite', categoria: 'documentos',
    pergunta: 'Que arquivos posso guardar em Documentos?',
    resposta: 'PDF, imagem, DOCX ou TXT, com até 5 MB cada. Se o arquivo passar disso, comprima antes em Ferramentas de PDF › Comprimir.',
    tela: 'documentos', rotuloTela: 'Abrir Documentos',
    chaves: 'documentos arquivo upload subir anexar tamanho maximo limite 5 mb formato tipo docx imagem erro ao enviar',
  },
  {
    id: 'cofre', categoria: 'documentos',
    pergunta: 'O que é o Cofre?',
    resposta: 'É onde o escritório guarda os certificados A1 e as chaves do autenticador (2FA) dos tribunais, cifrados no servidor. Com ele, a equipe gera o código de seis dígitos do PJe ou do eproc sem depender do celular de um sócio.\n\nSó o responsável cadastra, apaga e define quem pode usar cada item. Cada código gerado fica registrado, com quem pediu e quando. A chave do autenticador nunca sai do servidor: só o código, que vale 30 segundos.',
    tela: 'cofre', rotuloTela: 'Abrir Cofre',
    chaves: 'cofre certificado a1 pfx 2fa autenticador token tribunal pje eproc codigo seis digitos celular do socio segundo fator vencimento',
  },
  {
    id: 'cofre-extensao', categoria: 'documentos',
    pergunta: 'Para que serve a extensão do navegador?',
    resposta: 'A extensão para Chrome e Edge coloca o botão "Código do OpenJus" na tela do tribunal, para preencher o segundo fator direto do Cofre.\n\nEla ainda está em validação nas telas reais do PJe e do eproc. Se o botão não aparecer em algum tribunal, gere o código pela tela do Cofre e digite.',
    tela: 'cofre', rotuloTela: 'Abrir Cofre',
    chaves: 'extensao chrome edge navegador plugin botao codigo tribunal preencher 2fa',
  },

  // ---------- Cálculos ----------
  {
    id: 'calculos-quais', categoria: 'calculos',
    pergunta: 'Quais cálculos o OpenJus faz?',
    resposta: 'No menu Cálculos: atualização de valor com correção e juros (cível, Fazenda Pública, trabalhista e indébito tributário), tempo e regras de aposentadoria, rescisão trabalhista, pensão alimentícia em atraso e revisional bancária.\n\nCada cálculo pode ser vinculado a um cliente e a um processo e fica no histórico.',
    tela: 'calculos', rotuloTela: 'Abrir Cálculos',
    chaves: 'calculo calculos calculadora atualizacao monetaria correcao juros selic ipca trabalhista rescisao pensao alimenticia revisional bancaria previdenciario aposentadoria liquidacao',
  },
  {
    id: 'calculo-memoria', categoria: 'calculos',
    pergunta: 'Posso juntar o cálculo do OpenJus no processo?',
    resposta: 'Pode, depois de conferir. Todo cálculo nasce "a conferir" e só advogado marca "Conferi". A memória de cálculo mostra cada período com o índice, o fator, a taxa e o fundamento legal, e sai em planilha (CSV) ou em versão para imprimir e salvar em PDF.',
    tela: 'calculos', rotuloTela: 'Abrir Cálculos',
    chaves: 'memoria de calculo exportar imprimir pdf csv planilha juntar aos autos confiavel conferir fundamento legal',
  },
  {
    id: 'cnis', categoria: 'calculos',
    pergunta: 'Como importo o CNIS no cálculo de aposentadoria?',
    resposta: 'No cálculo de aposentadoria, envie o extrato do CNIS: o PDF baixado do Meu INSS ou, se for foto ou PDF escaneado, o OpenJus lê por OCR no próprio navegador. Ele conta tempo, carência e pontos, verifica cada regra da EC 103/2019 e diz quando cada uma será cumprida.\n\nDois limites de hoje: ainda não calcula a média dos salários, e a leitura por OCR precisa de conferência vínculo a vínculo.',
    tela: 'calculos', rotuloTela: 'Abrir Cálculos',
    chaves: 'cnis inss meu inss extrato aposentadoria tempo de contribuicao carencia pontos regra de transicao ec 103 ocr previdenciario rmi',
  },
  {
    id: 'indices', categoria: 'calculos',
    pergunta: 'De onde vêm os índices dos cálculos?',
    resposta: 'Da API pública do Banco Central: Selic, IPCA, INPC, IPCA-E, IGP-M, TR e taxa legal. Você vê a série usada em Cálculos › Índices.',
    tela: 'calculos', rotuloTela: 'Abrir Cálculos',
    chaves: 'indice indices selic ipca inpc ipca-e igpm tr taxa legal banco central fonte atualizado desatualizado',
  },

  // ---------- Financeiro ----------
  {
    id: 'financeiro-geral', categoria: 'financeiro',
    pergunta: 'Como controlo honorários, horas e despesas?',
    resposta: 'No Financeiro. "Contratos e recebimentos" guarda os honorários combinados e as parcelas; "Horas" e "Despesas" registram o trabalho e os gastos de cada caso; "Faturas" reúne tudo para cobrar o cliente.\n\nO valor-hora e as tabelas de honorários ficam em Configurações › Cobrança e valor-hora.',
    tela: 'financeiro', rotuloTela: 'Abrir Financeiro',
    chaves: 'financeiro honorarios contrato recebimento parcela horas timesheet despesas custas fatura faturamento cobrar cliente valor hora',
  },
  {
    id: 'previsao-caixa', categoria: 'financeiro',
    pergunta: 'O que a Previsão de caixa mostra?',
    resposta: 'O que está contratado para entrar, mês a mês: honorários a receber, o êxito esperado por contrato e um alerta nos meses em que o contratado não cobre o custo fixo do escritório. Informe o custo fixo mensal na própria tela.',
    tela: 'caixa', rotuloTela: 'Abrir Previsão de caixa',
    chaves: 'previsao de caixa fluxo de caixa entradas a receber custo fixo exito esperado projecao mes',
  },
  {
    id: 'pix-boleto', categoria: 'financeiro',
    pergunta: 'O OpenJus emite boleto ou cobra por Pix?',
    resposta: 'Ainda não. O OpenJus registra contratos, parcelas e faturas, mas a cobrança por Pix e boleto não faz parte desta versão.',
    chaves: 'boleto pix cobranca automatica emitir pagamento gateway cartao receber online',
  },

  // ---------- OpenJus IA ----------
  {
    id: 'ia-o-que-faz', categoria: 'ia',
    pergunta: 'O que posso perguntar ao OpenJus IA?',
    resposta: 'Perguntas sobre o seu escritório, em português comum: "quais prazos vencem esta semana?", "o que saiu de publicação hoje?", "como está o processo da Maria?". Ele consulta agenda, prazos, publicações, processos, clientes, assinaturas e honorários, sempre dentro do que você tem permissão de ver.\n\nPara dúvidas sobre como usar o sistema, use esta Ajuda.',
    tela: 'ia', rotuloTela: 'Abrir OpenJus IA',
    chaves: 'openjus ia inteligencia artificial chat assistente perguntar o que faz chatgpt robo consulta',
  },
  {
    id: 'ia-cria-sozinha', categoria: 'ia',
    pergunta: 'A IA cria tarefa ou manda mensagem por conta própria?',
    resposta: 'Não. Quando você pede uma tarefa, um compromisso ou um prazo, a IA monta a proposta e você confirma antes de qualquer coisa ser gravada. Ela não envia mensagem a ninguém.',
    chaves: 'ia cria sozinha automatico tarefa compromisso prazo confirma proposta manda mensagem seguro controle',
  },
  {
    id: 'ia-dados', categoria: 'ia',
    pergunta: 'Os dados dos meus clientes vão para alguma IA de fora?',
    resposta: 'Por padrão, não: a IA do escritório roda no próprio servidor (Ollama). Se o responsável escolher uma IA em nuvem com chave própria, os dados pessoais (CPF, telefone e outros) são trocados por marcadores antes do envio.\n\nÁudio de contato com processo em segredo de justiça é sempre transcrito no servidor.',
    chaves: 'ia dados privacidade sigilo chatgpt gemini nuvem ollama local cliente vazamento lgpd treinamento segredo',
  },
  {
    id: 'habilidades', categoria: 'ia',
    pergunta: 'Como ensino a IA a escrever do jeito do meu escritório?',
    resposta: 'Em Configurações › Habilidades da IA. Escreva uma vez como o escritório faz cada tarefa (o tom com o cliente, como resumir um processo, o padrão das petições) e a IA segue essas instruções para toda a equipe.\n\nAs habilidades mudam o jeito de escrever, não os fatos: a IA continua usando só o que está no processo.',
    tela: 'habilidades', rotuloTela: 'Abrir Habilidades da IA',
    chaves: 'habilidades ia ensinar treinar instrucoes tom padrao estilo personalizar prompt jeito do escritorio',
  },
  {
    id: 'voz', categoria: 'ia',
    pergunta: 'Como uso o comando de voz?',
    resposta: 'Toque na bolinha dourada, no canto da tela, e fale o que quer: "abrir prazos", "ir para o financeiro". Uma pergunta falada vai para o OpenJus IA.\n\nO reconhecimento de voz é o do próprio navegador, então funciona melhor no Chrome e no Edge e pede permissão de microfone na primeira vez. Sem microfone, dá para digitar o comando na mesma bolinha.',
    chaves: 'voz falar microfone comando de voz bolinha dourada ditar nao escuta nao funciona permissao',
  },

  // ---------- Raio-X da carteira ----------
  {
    id: 'raiox-o-que-e', categoria: 'raiox',
    pergunta: 'O que é o Raio-X da carteira?',
    resposta: 'É uma leitura da carteira de processos do escritório, em Relatórios › Raio-X da carteira. Ele junta os processos cadastrados com os que aparecem no DJEN para a sua OAB e as dos sócios, lê a fase, o réu e o ritmo de novas ações, e mostra um score e o potencial de limite: quanto os honorários desses processos sustentariam de crédito.',
    tela: 'raiox', rotuloTela: 'Abrir Raio-X da carteira',
    chaves: 'raio-x raiox raio x carteira score limite credito potencial analise processos honorarios',
  },
  {
    id: 'raiox-oferta', categoria: 'raiox',
    pergunta: 'O potencial de limite é uma oferta de crédito?',
    resposta: 'Não. É uma simulação sem compromisso: não há taxa, parcela, contrato nem pedido. Rodar o Raio-X não gera consulta ao seu CPF nem obrigação nenhuma.',
    chaves: 'limite oferta credito emprestimo aprovado pre-aprovado contratar taxa juros parcela compromisso simulacao pedir',
  },
  {
    id: 'raiox-socio', categoria: 'raiox',
    pergunta: 'Como incluo a OAB de um sócio no Raio-X?',
    resposta: 'Na tela do Raio-X, use "Incluir OAB de sócio". As OABs entram juntas na mesma leitura, e o resultado reflete a carteira do escritório inteiro. Não é preciso informar o CNPJ.',
    tela: 'raiox', rotuloTela: 'Abrir Raio-X da carteira',
    chaves: 'raio-x oab socio socios incluir adicionar outra oab mais de uma cnpj',
  },
  {
    id: 'raiox-oab-vinculada', categoria: 'raiox',
    pergunta: 'O Raio-X diz que minha OAB já está vinculada a outro escritório. O que faço?',
    resposta: 'Cada OAB fica ligada ao Raio-X de um único escritório, para que ninguém consulte a carteira de outro advogado. Se a OAB é sua e você não a cadastrou em outra conta, fale com o suporte para liberarmos.',
    chaves: 'raio-x oab ja vinculada outro escritorio erro 409 em uso duplicada liberar',
  },
  {
    id: 'raiox-valor', categoria: 'raiox',
    pergunta: 'O valor estimado de um processo no Raio-X está errado. Como corrijo?',
    resposta: 'O valor é uma estimativa. Para deixar a conta mais precisa, abra o processo no Raio-X e envie a sentença ou o cumprimento de sentença em PDF: o sistema lê o valor, você confirma, e o arquivo não fica guardado.',
    tela: 'raiox', rotuloTela: 'Abrir Raio-X da carteira',
    chaves: 'raio-x valor errado estimado estimativa corrigir sentenca cumprimento de sentenca enviar pdf autos valor da causa',
  },

  // ---------- Equipe e segurança ----------
  {
    id: 'equipe-convidar', categoria: 'equipe',
    pergunta: 'Como adiciono uma pessoa da equipe?',
    resposta: 'Em Equipe › Pessoas e acessos. Só o responsável pelo escritório cria, bloqueia e redefine acessos. Na criação você escolhe o cargo, que define o que a pessoa vê.',
    tela: 'equipe', rotuloTela: 'Abrir Pessoas e acessos',
    chaves: 'adicionar convidar usuario pessoa colaborador advogado estagiario secretaria equipe novo acesso criar login remover excluir bloquear',
  },
  {
    id: 'cargos', categoria: 'equipe',
    pergunta: 'Como limito o que o estagiário ou a recepção vê?',
    resposta: 'Em Equipe › Cargos. Cada cargo (Recepcionista, Estagiário, Advogado...) libera ou esconde módulos inteiros: processos, financeiro, WhatsApp, relatórios. Sem a permissão de ver, a tela some do menu e da busca, e o servidor recusa o acesso de qualquer jeito.',
    tela: 'cargos', rotuloTela: 'Abrir Cargos',
    chaves: 'cargo cargos permissao permissoes limitar restringir esconder estagiario recepcao secretaria financeiro perfil nivel de acesso',
  },
  {
    id: 'auditoria', categoria: 'equipe',
    pergunta: 'Consigo saber quem fez o quê no sistema?',
    resposta: 'Sim. Equipe › Auditoria registra as ações da equipe, e só o responsável pelo escritório acessa. O Cofre tem histórico próprio: cada código de tribunal gerado fica com nome e horário.',
    tela: 'auditoria', rotuloTela: 'Abrir Auditoria',
    chaves: 'auditoria log historico quem fez quem apagou quem alterou registro rastrear acao',
  },

  // ---------- Dados e suporte ----------
  {
    id: 'dados-isolados', categoria: 'dados',
    pergunta: 'Outro escritório consegue ver os meus dados?',
    resposta: 'Não. Cada escritório é isolado no próprio banco de dados: toda consulta roda dentro da conta do escritório, e essa trava fica no banco, não só na tela. Certificados e chaves do Cofre são guardados cifrados.',
    chaves: 'seguranca dados isolados outro escritorio ver meus dados privacidade sigilo banco criptografia lgpd confidencial',
  },
  {
    id: 'erro-tela', categoria: 'dados',
    pergunta: 'Uma tela não carrega ou deu erro. O que faço?',
    resposta: 'Na ordem: recarregue a página (F5); saia e entre de novo; teste em outro navegador atualizado (Chrome ou Edge). Se continuar, mande ao suporte o nome da tela, o que você clicou e a mensagem de erro, de preferência com um print sem dados de cliente.',
    chaves: 'erro bug travou nao carrega nao abre tela branca lento problema falha nao funciona quebrou carregando',
  },
  {
    id: 'sugestao', categoria: 'dados',
    pergunta: 'Como sugiro uma melhoria ou aviso de um erro?',
    resposta: 'Na aba "Sugerir melhoria", aqui na Ajuda. Escolha se é uma ideia, algo que não funciona ou um elogio, diga em que parte do sistema e descreva. Conte o problema do escritório que a ideia resolve, antes da solução: é isso que ajuda a priorizar.\n\nA sugestão fica na sua lista com a situação (recebida, em análise, planejada, entregue ou não agora) e a resposta da equipe. Enquanto estiver como "recebida", você pode retirar.',
    acao: 'sugerir',
    chaves: 'sugestao sugerir ideia melhoria pedir funcionalidade feature feedback reclamacao reportar bug elogio opiniao falta recurso roadmap',
  },
  {
    id: 'falar-suporte', categoria: 'dados',
    pergunta: 'Como falo com uma pessoa do suporte?',
    resposta: 'Use os canais de contato no fim desta página. Para agilizar, diga o nome do escritório, a tela em que estava e o que esperava que acontecesse.',
    chaves: 'falar suporte atendente humano pessoa contato ajuda telefone email whatsapp do suporte atendimento chamado ticket',
  },
];

// ---------- respostas de conversa (não são dúvidas do sistema) ----------
export const SUGESTOES_INICIAIS = ['senha-esqueci', 'whatsapp-conectar', 'intimacoes-como', 'assinatura-como', 'importar', 'gratuito'];
