// Cadastro que alimenta as variáveis dos documentos: dados pessoais do cliente, perfil do escritório, advogados
// outorgados e o catálogo de variáveis. O motor está em src/doc/variaveis.js.
import { linha, linhas, query } from './db.js';
import { falha, texto, inteiro, opcao, data, booleano } from './http.js';
import { exigirDono, exigirAdvogado } from './auth.js';
import { registrarAuditoria } from './auditoria.js';
import { cpfValido } from './sigilo.js';
import { CATALOGO, aliasesDe } from './doc/variaveis.js';
import { ESTADOS_CIVIS } from './doc/genero.js';

const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const QUALIDADES = ['mae', 'pai', 'tutor', 'curador', 'outro'];
const so = (s) => String(s || '').replace(/\D/g, '');

function cep(v) {
  if (v === undefined || v === null || v === '') return null;
  const d = so(v);
  if (d.length !== 8) falha(400, 'CEP inválido (são 8 números).');
  return `${d.slice(0, 5)}-${d.slice(5)}`;
}
function cpf(v, campo) {
  if (v === undefined || v === null || v === '') return null;
  if (!cpfValido(v)) falha(400, `${campo} inválido.`);
  return so(v);
}
// endereço por partes: igual no cliente e no escritório
const ENDERECO = {
  cep: (v) => cep(v), logradouro: (v) => texto(v, { campo: 'o logradouro', max: 160 }), numero: (v) => texto(v, { campo: 'o número', max: 20 }),
  complemento: (v) => texto(v, { campo: 'o complemento', max: 80 }), bairro: (v) => texto(v, { campo: 'o bairro', max: 80 }),
  cidade: (v) => texto(v, { campo: 'a cidade', max: 80 }), uf: (v) => opcao(typeof v === 'string' ? v.toUpperCase() : v, UFS, { campo: 'UF' }),
};
function representante(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'object' || Array.isArray(v)) falha(400, 'Representante inválido.');
  const nome = texto(v.nome, { campo: 'o nome do representante', max: 160 });
  if (!nome) return null;
  return { nome, cpf: cpf(v.cpf, 'CPF do representante'), qualidade: opcao(v.qualidade, QUALIDADES, { campo: 'qualidade do representante', padrao: 'outro' }) };
}
const DADOS_CLIENTE = {
  sexo: (v) => opcao(v, ['M', 'F'], { campo: 'sexo' }),
  nacionalidade: (v) => texto(v, { campo: 'a nacionalidade', max: 60 }),
  estado_civil: (v) => opcao(v, ESTADOS_CIVIS, { campo: 'estado civil' }),
  profissao: (v) => texto(v, { campo: 'a profissão', max: 100 }),
  data_nascimento: (v) => { const d = data(v, { campo: 'data de nascimento' }); if (d && d > new Date().toISOString().slice(0, 10)) falha(400, 'A data de nascimento está no futuro.'); return d; },
  nome_mae: (v) => texto(v, { campo: 'o nome da mãe', max: 160 }), nome_pai: (v) => texto(v, { campo: 'o nome do pai', max: 160 }),
  rg: (v) => texto(v, { campo: 'o RG', max: 30 }), rg_orgao: (v) => texto(v, { campo: 'o órgão emissor', max: 30 }),
  rg_emissao: (v) => data(v, { campo: 'data de emissão do RG' }),
  nit: (v) => { const t = texto(v, { campo: 'o NIT', max: 20 }); if (t && !/^[0-9.-]+$/.test(t)) falha(400, 'NIT inválido (só números, ponto e traço).'); return t; },
  ...ENDERECO, representante,
};
const PERFIL = {
  nome_exibicao: (v) => texto(v, { campo: 'o nome do escritório', max: 160 }),
  documento: (v) => { const t = texto(v, { campo: 'o CNPJ', max: 20 }); if (t && ![11, 14].includes(t.replace(/[^0-9A-Za-z]/g, '').length)) falha(400, 'CNPJ (ou CPF) do escritório inválido.'); return t; },
  oab_sociedade: (v) => texto(v, { campo: 'a OAB da sociedade', max: 40 }),
  ...ENDERECO,
  email: (v) => texto(v, { campo: 'o e-mail', max: 200 }), telefone: (v) => texto(v, { campo: 'o telefone', max: 30 }), site: (v) => texto(v, { campo: 'o site', max: 200 }),
};
const OUTORGADO = {
  nome: (v) => texto(v, { campo: 'o nome', max: 160 }), oab: (v) => texto(v, { campo: 'a OAB', max: 30 }),
  sexo: (v) => opcao(v, ['M', 'F'], { campo: 'sexo' }), cpf: (v) => cpf(v, 'CPF'),
  nacionalidade: (v) => texto(v, { campo: 'a nacionalidade', max: 60 }), estado_civil: (v) => opcao(v, ESTADOS_CIVIS, { campo: 'estado civil' }),
  email: (v) => texto(v, { campo: 'o e-mail', max: 200 }), telefone: (v) => texto(v, { campo: 'o telefone', max: 30 }),
  endereco_profissional: (v) => texto(v, { campo: 'o endereço profissional', max: 300 }),
  padrao: (v) => booleano(v, true), ativo: (v) => booleano(v, true), ordem: (v) => inteiro(v, { campo: 'ordem', min: 0, max: 9999 }) ?? 0,
};

/** valida só os campos que vieram no corpo (envio parcial); null apaga o campo */
function lerCampos(corpo, esquema) {
  const saida = {};
  for (const [campo, validar] of Object.entries(esquema)) if (corpo[campo] !== undefined) saida[campo] = validar(corpo[campo]);
  return saida;
}
const valorSql = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v);
const VAZIO_CLIENTE = Object.fromEntries(Object.keys(DADOS_CLIENTE).map((k) => [k, null]));
const VAZIO_PERFIL = Object.fromEntries(Object.keys(PERFIL).map((k) => [k, null]));

export async function rotasDoc(req, caminho, corpo, u) {
  const m = req.method;
  let r;

  // ---------- dados pessoais do cliente (a permissão é a do módulo "clientes", conferida pelo cargo) ----------
  if ((r = caminho.match(/^\/api\/clientes\/(\d+)\/dados$/))) {
    const id = Number(r[1]);
    if (!(await linha('SELECT 1 FROM clientes WHERE id = $1', [id]))) falha(404, 'Cliente não encontrado.');
    const ler = async () => {
      const d = await linha('SELECT * FROM clientes_dados WHERE cliente_id = $1', [id]);
      return { cliente_id: id, ...VAZIO_CLIENTE, ...Object.fromEntries(Object.keys(DADOS_CLIENTE).map((k) => [k, d?.[k] ?? null])), atualizado_em: d?.atualizado_em || null };
    };
    if (m === 'GET') return [200, { dados: await ler() }];
    if (m === 'PUT') {
      const novos = lerCampos(corpo, DADOS_CLIENTE);
      const campos = Object.keys(novos);
      if (!campos.length) falha(400, 'Nenhum campo para gravar.');
      const antes = await ler();
      const colunas = campos.join(', ');
      await query(`INSERT INTO clientes_dados (cliente_id, ${colunas}, atualizado_por) VALUES ($1, ${campos.map((_, i) => `$${i + 3}`).join(', ')}, $2)
        ON CONFLICT (conta_id, cliente_id) DO UPDATE SET ${campos.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}, atualizado_por = $2, atualizado_em = now()`,
      [id, u.id, ...campos.map((c) => valorSql(novos[c]))]);
      const mudou = campos.filter((c) => JSON.stringify(antes[c] ?? null) !== JSON.stringify(novos[c] ?? null));
      // na auditoria vão só os NOMES dos campos alterados, nunca os valores (é dado pessoal)
      if (mudou.length) await registrarAuditoria({ usuario: u, acao: 'cliente.dados_editar', entidade: 'cliente', entidadeId: id, depois: { campos: mudou }, req });
      return [200, { dados: await ler() }];
    }
    return null;
  }

  if (!caminho.startsWith('/api/doc/')) return null;

  // ---------- catálogo de variáveis (sem valores: é o que o editor oferece em "inserir variável") ----------
  if (caminho === '/api/doc/variaveis' && m === 'GET') {
    return [200, { variaveis: CATALOGO.map((v) => ({ chave: v.chave, grupo: v.grupo, grupo_rotulo: v.grupo_rotulo, rotulo: v.rotulo, requer: v.requer, exemplo: v.exemplo || null,
      concordancia: !!v.concordancia, aliases: aliasesDe(v.chave) })) }];
  }

  // ---------- perfil do escritório ----------
  if (caminho === '/api/doc/escritorio-perfil') {
    const ler = async () => { const p = await linha('SELECT * FROM escritorio_perfil'); return { ...VAZIO_PERFIL, ...Object.fromEntries(Object.keys(PERFIL).map((k) => [k, p?.[k] ?? null])) }; };
    if (m === 'GET') return [200, { perfil: await ler() }];
    if (m === 'PUT') {
      exigirDono(u);
      const novos = lerCampos(corpo, PERFIL);
      const campos = Object.keys(novos);
      if (!campos.length) falha(400, 'Nenhum campo para gravar.');
      await query(`INSERT INTO escritorio_perfil (${campos.join(', ')}, atualizado_por) VALUES (${campos.map((_, i) => `$${i + 2}`).join(', ')}, $1)
        ON CONFLICT (conta_id) DO UPDATE SET ${campos.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}, atualizado_por = $1, atualizado_em = now()`,
      [u.id, ...campos.map((c) => novos[c])]);
      await registrarAuditoria({ usuario: u, acao: 'escritorio.perfil_editar', entidade: 'escritorio', depois: { campos }, req });
      return [200, { perfil: await ler() }];
    }
    return null;
  }

  // ---------- advogados outorgados ----------
  if (caminho === '/api/doc/outorgados' && m === 'GET') return [200, { outorgados: await linhas('SELECT * FROM doc_outorgados ORDER BY ativo DESC, ordem, id') }];
  if (caminho === '/api/doc/outorgados' && m === 'POST') {
    exigirAdvogado(u);
    const o = lerCampos({ padrao: true, ativo: true, ordem: 0, ...corpo }, OUTORGADO);
    if (!o.nome) falha(400, 'Preencha o nome.');
    if (!o.oab) falha(400, 'Preencha a OAB.');
    const usuarioId = inteiro(corpo.usuario_id, { campo: 'usuário' });
    if (usuarioId && !(await linha('SELECT 1 FROM usuarios WHERE id = $1', [usuarioId]))) falha(400, 'Usuário não encontrado.');
    const campos = Object.keys(o);
    const novo = await linha(`INSERT INTO doc_outorgados (usuario_id, ${campos.join(', ')}) VALUES ($1, ${campos.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING *`, [usuarioId, ...campos.map((c) => o[c])]);
    return [201, { outorgado: novo }];
  }
  if ((r = caminho.match(/^\/api\/doc\/outorgados\/(\d+)$/))) {
    exigirAdvogado(u);
    const id = Number(r[1]);
    if (!(await linha('SELECT 1 FROM doc_outorgados WHERE id = $1', [id]))) falha(404, 'Advogado não encontrado.');
    if (m === 'PUT') {
      const o = lerCampos(corpo, OUTORGADO);
      if ('nome' in o && !o.nome) falha(400, 'Preencha o nome.');
      if ('oab' in o && !o.oab) falha(400, 'Preencha a OAB.');
      const campos = Object.keys(o);
      if (!campos.length) falha(400, 'Nenhum campo para gravar.');
      return [200, { outorgado: await linha(`UPDATE doc_outorgados SET ${campos.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING *`, [id, ...campos.map((c) => o[c])]) }];
    }
    if (m === 'DELETE') { await query('DELETE FROM doc_outorgados WHERE id = $1', [id]); return [200, { ok: true }]; }
  }
  return null;
}
