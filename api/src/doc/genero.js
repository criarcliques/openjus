// Concordância de gênero nos documentos. Entrada: sexo do cadastro ('M', 'F' ou vazio). Sem sexo informado, NUNCA se
// adivinha pelo nome: sai a forma "(a)" inteira ("nascido(a)"), jamais a palavra partida ("nascid o/a").
const forma = (m, f, neutro) => (sexo) => (sexo === 'M' ? m : sexo === 'F' ? f : neutro);
const par = (m, f) => forma(m, f, `${m}(a)`);

// lista fechada e testada (api/testes/doc-variaveis.test.js); novo auxiliar entra aqui com teste
export const FLEXOES = {
  o_a: forma('o', 'a', 'o(a)'), artigo: forma('o', 'a', 'o(a)'), o_a_sufixo: forma('o', 'a', 'o(a)'),
  autor: forma('autor', 'autora', 'autor(a)'), segurado: par('segurado', 'segurada'), inscrito: par('inscrito', 'inscrita'),
  portador: forma('portador', 'portadora', 'portador(a)'), domiciliado: par('domiciliado', 'domiciliada'), nascido: par('nascido', 'nascida'),
  brasileiro: par('brasileiro', 'brasileira'), filho: par('filho', 'filha'), representado: par('representado', 'representada'),
  // iguais nos dois gêneros: existem para o modelo não precisar saber disso
  requerente: () => 'requerente', outorgante: () => 'outorgante', contratante: () => 'contratante', declarante: () => 'declarante', pobre: () => 'hipossuficiente',
};
export const flexao = (nome, sexo) => FLEXOES[nome](sexo);

const ESTADO_CIVIL = {
  solteiro: par('solteiro', 'solteira'), casado: par('casado', 'casada'), separado: par('separado', 'separada'),
  divorciado: par('divorciado', 'divorciada'), viuvo: par('viúvo', 'viúva'), uniao_estavel: () => 'em união estável',
};
export const ESTADOS_CIVIS = Object.keys(ESTADO_CIVIL);
export const estadoCivil = (codigo, sexo) => (ESTADO_CIVIL[codigo] ? ESTADO_CIVIL[codigo](sexo) : null);

/** nacionalidade como cadastrada, flexionada só no caso seguro: termina em "o" ou "o(a)" ("brasileiro" + F → "brasileira").
 *  Terminada em "a" fica como a pessoa escreveu: "belga" e "israelita" não têm masculino em "o". */
export function nacionalidade(texto, sexo) {
  const t = String(texto || '').trim().toLowerCase();
  if (!t) return null;
  const m = /^([a-zà-ú]+)(o\(a\)|o)$/.exec(t);
  if (!m) return t;
  return m[1] + (sexo === 'F' ? 'a' : sexo === 'M' || m[2] === 'o' ? 'o' : 'o(a)');
}
