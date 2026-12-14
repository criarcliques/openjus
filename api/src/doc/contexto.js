// Carrega do banco, de uma vez, tudo o que as variáveis de um documento precisam (src/doc/variaveis.js resolve sem I/O).
// Roda dentro do comConta da requisição: a RLS garante o escritório e o alcance de processos de quem pede.
import { linha, linhas, FUSO } from '../db.js';
import { hojeIso } from './formatos.js';

const COLUNAS_CLIENTE = `c.id, c.nome, c.tipo_pessoa, c.cpf_cnpj, c.endereco, c.telefone, c.email,
  c.banco, c.agencia, c.conta_bancaria, c.conta_tipo, c.pix_chave, c.titular_nome`;

/** `advogadoId`: usuário que assina (padrão: quem está logado). `manuais`: valores digitados só neste documento. */
export async function carregarContexto(u, { clienteId = null, processoId = null, advogadoId = null, manuais = {}, camposLivres = [], agora = new Date() } = {}) {
  const conta = await linha('SELECT nome FROM contas WHERE id = conta_atual()');
  const perfil = await linha('SELECT * FROM escritorio_perfil');
  const cidadeLegada = (await linha('SELECT dados FROM pecas_config'))?.dados?.cidade || null;
  const processo = processoId ? await linha('SELECT id, numero_cnj, orgao_julgador, classe, tribunal, valor_causa FROM processos WHERE id = $1', [processoId]) : null;
  let cliente = clienteId ? await linha(`SELECT ${COLUNAS_CLIENTE} FROM clientes c WHERE c.id = $1`, [clienteId]) : null;
  // sem cliente escolhido, vale o primeiro cliente do processo (como o editor de peças sempre fez)
  if (!cliente && processo) {
    cliente = await linha(`SELECT ${COLUNAS_CLIENTE} FROM clientes c JOIN processo_clientes pc ON pc.cliente_id = c.id
      WHERE pc.processo_id = $1 ORDER BY c.id LIMIT 1`, [processo.id]);
  }
  if (cliente) cliente.dados = await linha('SELECT * FROM clientes_dados WHERE cliente_id = $1', [cliente.id]);
  const outorgados = await linhas('SELECT * FROM doc_outorgados WHERE ativo AND padrao ORDER BY ordem, id');
  const usuario = await linha('SELECT id, nome, oab FROM usuarios WHERE id = $1', [advogadoId || u.id]);
  // quem assina também pode estar cadastrado como outorgado: aí vêm sexo, nacionalidade e endereço profissional
  const comoOutorgado = usuario ? await linha('SELECT * FROM doc_outorgados WHERE usuario_id = $1 AND ativo ORDER BY id LIMIT 1', [usuario.id]) : null;
  const advogado = usuario ? { ...(comoOutorgado || {}), nome: usuario.nome, oab: usuario.oab || comoOutorgado?.oab || null } : null;
  return {
    hoje: hojeIso(FUSO, agora), conta, perfil, cidadeLegada, custom: [], cliente, advogado, outorgados, manuais, camposLivres,
    processo: processo ? { ...processo, valor_causa_centavos: processo.valor_causa === null ? null : Math.round(Number(processo.valor_causa) * 100) } : null,
  };
}
