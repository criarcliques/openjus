// OpenJus: configuração da landing. Preencha para ligar o formulário de interesse ao OpenJus da própria equipe.
// Com os dois campos vazios, o formulário avisa que o cadastro ainda não está aberto e não envia nada.
window.OPENJUS_CONFIG = {
  // endereço do OpenJus que recebe os interessados (sem barra no fim), ex.: 'https://app.openjus.com.br'
  api: '',
  // número do escritório (conta) da equipe OpenJus nesse servidor: os cadastros entram lá como contatos, origem "site"
  conta: 0,
  // versão da política de privacidade publicada (obrigatória para ligar o formulário)
  politica: '',
};
