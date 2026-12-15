// Chave de variável dos documentos. Forma canônica: grupo_campo ({{ cliente_nome }}). A forma antiga com ponto
// ({{cliente.nome}}) continua valendo para sempre nos modelos já gravados: é normalizada na leitura, nunca reescrita.
// Arquivo sem dependências, para pecas-doc.js poder usar sem criar ciclo.

// nomes que mudaram além do ponto (os demais só trocam "." por "_")
const EXCECOES = {
  'cliente.documento': 'cliente_cpf_cnpj', 'cliente.pix': 'cliente_chave_pix', 'cliente.conta': 'cliente_conta_bancaria',
  'cliente.titular': 'cliente_titular_conta', 'processo.vara': 'processo_orgao',
  data: 'data_hoje', data_extenso: 'data_hoje_extenso', parte_contraria: 'parte_contraria_nome', valor_causa: 'processo_valor_causa',
};
export const LEGADAS = Object.keys(EXCECOES);
export const CHAVE = /^[a-z][a-z0-9_]{1,59}$/;
export const normalizarChave = (k) => EXCECOES[k] || String(k).replace('.', '_');
export const grupoDe = (chave) => normalizarChave(chave).split('_')[0];
// grupos que o sistema resolve; qualquer outro grupo é campo livre de um modelo (ex.: beneficio_der)
export const GRUPOS_RESERVADOS = ['cliente', 'advogado', 'outorgados', 'escritorio', 'processo', 'parte', 'data', 'honorarios', 'calculo', 'prev'];
