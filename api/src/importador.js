// OpenJus: importador de planilha. Traz clientes, processos e honorários de um arquivo CSV ou XLSX, exportado de
// outro sistema (Astrea, Projuris, ADVBOX, CPJ...) ou montado à mão. Dois passos:
//   1. analisar: lê o arquivo, reconhece as colunas pelo nome do cabeçalho e mostra o que vai acontecer;
//   2. executar: grava. Cliente com o mesmo CPF/CNPJ é atualizado (só campos vazios); processo repetido é ignorado.
// Os nomes de coluna reconhecidos são sinônimos comuns ("Nome", "Cliente", "CPF/CNPJ", "Nº do processo"...). Nenhum
// formato de exportação de concorrente foi testado com arquivo real: por isso o mapeamento aparece na análise e pode
// ser corrigido antes de gravar.
import { inflateRawSync } from 'node:zlib';
import { linha, linhas, query, transacao } from './db.js';
import { falha, opcao } from './http.js';
import { exigirJuridico } from './auth.js';
import { cpfValido, cnpjValido } from './sigilo.js';
import { lerNumeroCnj } from './cnj.js';
import { cadastrar, vincularClientes } from './rotas-processos.js';

const MAX_LINHAS = 5000;
const semAcento = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// ---------- leitura de CSV ----------
export function lerCsv(textoBruto) {
  const txt = String(textoBruto).replace(/^﻿/, '');
  const primeira = txt.split(/\r?\n/, 1)[0] || '';
  const sep = [';', '\t', ','].map((s) => [s, primeira.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const out = [];
  let campo = '', lin = [], aspas = false;
  for (let i = 0; i < txt.length; i += 1) {
    const c = txt[i];
    if (aspas) {
      if (c === '"' && txt[i + 1] === '"') { campo += '"'; i += 1; } else if (c === '"') aspas = false; else campo += c;
    } else if (c === '"' && campo === '') aspas = true;
    else if (c === sep) { lin.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && txt[i + 1] === '\n') i += 1;
      lin.push(campo); campo = '';
      if (lin.some((x) => x.trim() !== '')) out.push(lin);
      lin = [];
    } else campo += c;
  }
  lin.push(campo);
  if (lin.some((x) => x.trim() !== '')) out.push(lin);
  return out;
}

// ---------- leitura de XLSX (zip + XML), só a primeira aba, sem dependência ----------
function entradasZip(buf) {
  let fim = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i -= 1) if (buf.readUInt32LE(i) === 0x06054b50) { fim = i; break; }
  if (fim < 0) falha(400, 'O arquivo não é uma planilha .xlsx válida.');
  const total = buf.readUInt16LE(fim + 10);
  let p = buf.readUInt32LE(fim + 16);
  const arqs = new Map();
  for (let n = 0; n < total && p + 46 <= buf.length; n += 1) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const metodo = buf.readUInt16LE(p + 10), comp = buf.readUInt32LE(p + 20), real = buf.readUInt32LE(p + 24);
    const nNome = buf.readUInt16LE(p + 28), nExtra = buf.readUInt16LE(p + 30), nCom = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    arqs.set(buf.toString('utf8', p + 46, p + 46 + nNome), { metodo, comp, real, local });
    p += 46 + nNome + nExtra + nCom;
  }
  return (nome) => {
    const a = arqs.get(nome);
    if (!a) return null;
    if (a.real > 40 * 1024 * 1024) falha(413, 'Planilha grande demais.');
    const ini = a.local + 30 + buf.readUInt16LE(a.local + 26) + buf.readUInt16LE(a.local + 28);
    const dados = buf.subarray(ini, ini + a.comp);
    return (a.metodo === 0 ? dados : inflateRawSync(dados, { maxOutputLength: 40 * 1024 * 1024 })).toString('utf8');
  };
}
const desXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');
const colDe = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
// número de série do Excel → AAAA-MM-DD
const serieParaData = (n) => new Date(Date.UTC(1899, 11, 30) + Math.round(Number(n)) * 86400000).toISOString().slice(0, 10);

export function lerXlsx(buf) {
  const ler = entradasZip(buf);
  const textos = [];
  const ss = ler('xl/sharedStrings.xml');
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) textos.push(desXml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('')));
  // estilos de data: para devolver a data, e não o número de série
  const datas = new Set();
  const st = ler('xl/styles.xml');
  if (st) {
    const custom = new Map([...st.matchAll(/<numFmt [^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)].map((m) => [Number(m[1]), m[2]]));
    const xfs = st.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] || '';
    [...xfs.matchAll(/<xf [^>]*numFmtId="(\d+)"/g)].forEach((m, i) => {
      const id = Number(m[1]);
      if ((id >= 14 && id <= 22) || /[dy]/i.test((custom.get(id) || '').replace(/\[[^\]]*\]|"[^"]*"/g, ''))) datas.add(i);
    });
  }
  const wb = ler('xl/workbook.xml') || '';
  const rels = ler('xl/_rels/workbook.xml.rels') || '';
  const rid = wb.match(/<sheet [^>]*r:id="([^"]+)"/)?.[1];
  const alvo = rid ? rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`))?.[1] || rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`))?.[1] : null;
  const aba = ler(alvo ? `xl/${alvo.replace(/^\/?xl\//, '').replace(/^\//, '')}` : 'xl/worksheets/sheet1.xml') || ler('xl/worksheets/sheet1.xml');
  if (!aba) falha(400, 'Não encontrei a primeira aba da planilha.');
  const out = [];
  for (const r of aba.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const lin = [];
    for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = c[1].match(/r="([A-Z]+)\d+"/)?.[1];
      const tipo = c[1].match(/t="(\w+)"/)?.[1];
      const estilo = Number(c[1].match(/s="(\d+)"/)?.[1] ?? -1);
      const v = c[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let val = '';
      if (tipo === 's') val = textos[Number(v)] ?? '';
      else if (tipo === 'inlineStr') val = desXml([...(c[2] || '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join(''));
      else if (v !== undefined) val = datas.has(estilo) && /^\d+(\.\d+)?$/.test(v) ? serieParaData(v) : desXml(v);
      lin[ref ? colDe(ref) : lin.length] = val;
    }
    const cheia = Array.from(lin, (x) => x ?? '');
    if (cheia.some((x) => String(x).trim() !== '')) out.push(cheia);
  }
  return out;
}

// ---------- reconhecimento de colunas ----------
export const CAMPOS = {
  clientes: {
    nome: ['nome', 'cliente', 'nome do cliente', 'nome completo', 'razao social', 'nome razao social', 'contato', 'parte'],
    cpf_cnpj: ['cpf cnpj', 'cpf', 'cnpj', 'documento', 'cpf ou cnpj', 'numero do documento', 'cnpj cpf'],
    telefone: ['telefone', 'celular', 'whatsapp', 'fone', 'telefone celular', 'telefone 1', 'telefone principal'],
    email: ['email', 'e mail', 'correio eletronico', 'email principal'],
    endereco: ['endereco', 'endereco completo', 'logradouro'],
    observacoes: ['observacoes', 'observacao', 'obs', 'anotacoes', 'notas'],
  },
  processos: {
    numero: ['numero', 'numero do processo', 'processo', 'numero cnj', 'cnj', 'n do processo', 'no do processo', 'n processo', 'numero processo', 'num processo'],
    cliente: ['cliente', 'nome do cliente', 'nome', 'parte', 'contratante'],
    cpf_cnpj: ['cpf cnpj', 'cpf', 'cnpj', 'documento', 'cpf cnpj do cliente', 'documento do cliente'],
    polo: ['polo', 'posicao', 'posicao do cliente', 'parte do cliente', 'tipo de parte'],
    anotacoes: ['anotacoes', 'observacoes', 'observacao', 'obs', 'titulo', 'pasta', 'descricao'],
  },
  honorarios: {
    cliente: ['cliente', 'nome do cliente', 'nome', 'contratante', 'devedor'],
    cpf_cnpj: ['cpf cnpj', 'cpf', 'cnpj', 'documento'],
    numero: ['numero do processo', 'processo', 'numero cnj', 'cnj', 'numero'],
    descricao: ['descricao', 'contrato', 'titulo', 'historico', 'servico', 'referente'],
    modalidade: ['modalidade', 'tipo', 'forma', 'tipo de honorario'],
    valor: ['valor', 'valor total', 'valor do contrato', 'valor r', 'honorarios', 'valor dos honorarios'],
    parcelas: ['parcelas', 'numero de parcelas', 'n de parcelas', 'qtd parcelas', 'quantidade de parcelas'],
    percentual: ['percentual', 'percentual de exito', 'exito', 'percentual exito', 'porcentagem'],
    vencimento: ['vencimento', 'data de vencimento', 'primeiro vencimento', 'vencimento da primeira', 'data'],
  },
};
const OBRIGATORIOS = { clientes: ['nome'], processos: ['numero'], honorarios: ['cliente', 'valor'] };

/** Liga cada campo à coluna cujo cabeçalho melhor combina. */
export function mapear(cabecalho, tipo) {
  const cab = cabecalho.map(semAcento);
  const mapa = {};
  const usadas = new Set();
  for (const [campo, sinonimos] of Object.entries(CAMPOS[tipo])) {
    let i = -1;
    for (const s of sinonimos) { i = cab.findIndex((c, k) => c === s && !usadas.has(k)); if (i >= 0) break; }
    if (i >= 0) { mapa[campo] = i; usadas.add(i); }
  }
  return mapa;
}

// ---------- normalização ----------
const digitos = (v) => String(v ?? '').replace(/\D/g, '');
export function lerDocumento(v) {
  let d = digitos(v);
  if (!d) return null;
  if (d.length < 11) d = d.padStart(11, '0'); // a planilha come os zeros à esquerda do CPF
  else if (d.length > 11 && d.length < 14) d = d.padStart(14, '0');
  if (d.length === 11) return cpfValido(d) ? { doc: d, tipo: 'PF' } : { erro: 'CPF inválido' };
  if (d.length === 14) return cnpjValido(d) ? { doc: d, tipo: 'PJ' } : { erro: 'CNPJ inválido' };
  return { erro: 'CPF/CNPJ com tamanho errado' };
}
/** "1.234,56", "R$ 1234.56", "1234" → centavos */
export function lerValor(v) {
  let s = String(v ?? '').replace(/[^\d.,-]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}
export function lerData(v) {
  const s = String(v ?? '').trim();
  let m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) {
    const a = m[3].length === 2 ? `20${m[3]}` : m[3];
    const iso = `${a}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return Number.isNaN(Date.parse(iso)) ? null : iso;
  }
  if (/^\d{5}$/.test(s)) return serieParaData(s);
  return null;
}
const lerPolo = (v) => (/^(re|reu|passiv|requerid|executad|reclamad)/.test(semAcento(v)) ? 'passivo' : 'ativo');
function lerModalidade(v, temPercentual, parcelas) {
  const s = semAcento(v);
  if (/exito|sucesso|ad exitum/.test(s)) return 'exito';
  if (/parcel|mensal/.test(s)) return 'parcelado';
  if (/fixo|unic|vista/.test(s)) return 'fixo';
  return temPercentual ? 'exito' : parcelas > 1 ? 'parcelado' : 'fixo';
}

function lerArquivo(corpo) {
  const nome = String(corpo.arquivo?.nome || '').slice(0, 200);
  const b64 = String(corpo.arquivo?.base64 || '').replace(/^data:[^;]*;base64,/, '');
  if (!b64) falha(400, 'Envie o arquivo da planilha (CSV ou XLSX).');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > 5 * 1024 * 1024) falha(413, 'A planilha passa de 5 MB. Divida o arquivo em partes.');
  let tabela;
  if (buf.subarray(0, 2).toString('latin1') === 'PK') tabela = lerXlsx(buf);
  else if (/\.xls$/i.test(nome)) falha(400, 'O formato .xls antigo não é lido. Salve como .xlsx ou .csv e envie de novo.');
  else {
    // exportações brasileiras antigas vêm em Windows-1252: se o UTF-8 quebrar, lê como latin1
    const utf = buf.toString('utf8');
    tabela = lerCsv(utf.includes('�') ? buf.toString('latin1') : utf);
  }
  if (tabela.length < 2) falha(400, 'A planilha precisa de uma linha de cabeçalho e pelo menos uma linha de dados.');
  if (tabela.length - 1 > MAX_LINHAS) falha(413, `A planilha tem mais de ${MAX_LINHAS} linhas. Divida o arquivo em partes.`);
  return { nome, cabecalho: tabela[0].map((c) => String(c).trim()), linhas: tabela.slice(1) };
}

/** Transforma as linhas em registros conferidos. Cada um: { linha, dados } ou { linha, erro }. */
export function preparar(tipo, arq, mapa) {
  const pega = (l, campo) => (mapa[campo] === undefined || mapa[campo] === null ? '' : String(l[mapa[campo]] ?? '').trim());
  return arq.linhas.map((l, i) => {
    const n = i + 2; // linha da planilha (1 = cabeçalho)
    if (tipo === 'clientes') {
      const nome = pega(l, 'nome');
      if (!nome) return { linha: n, erro: 'Sem nome' };
      const d = lerDocumento(pega(l, 'cpf_cnpj'));
      if (d?.erro) return { linha: n, erro: `${d.erro} (${nome})` };
      return { linha: n, dados: { nome: nome.slice(0, 200), cpf_cnpj: d?.doc ?? null, tipo_pessoa: d?.tipo ?? 'PF', telefone: digitos(pega(l, 'telefone')).slice(0, 15) || null,
        email: pega(l, 'email').toLowerCase().slice(0, 200) || null, endereco: pega(l, 'endereco').slice(0, 400) || null, observacoes: pega(l, 'observacoes').slice(0, 2000) || null } };
    }
    if (tipo === 'processos') {
      const cnj = lerNumeroCnj(pega(l, 'numero'));
      if (cnj.erro) return { linha: n, erro: `${pega(l, 'numero') || 'Sem número'}: ${cnj.erro}` };
      const d = lerDocumento(pega(l, 'cpf_cnpj'));
      return { linha: n, dados: { numero: cnj.formatado, limpo: cnj.limpo, cliente: pega(l, 'cliente').slice(0, 200) || null, cpf_cnpj: d?.doc ?? null, tipo_pessoa: d?.tipo ?? 'PF',
        polo: lerPolo(pega(l, 'polo')), anotacoes: pega(l, 'anotacoes').slice(0, 2000) || null } };
    }
    const cliente = pega(l, 'cliente');
    const d = lerDocumento(pega(l, 'cpf_cnpj'));
    if (!cliente && !d?.doc) return { linha: n, erro: 'Sem cliente' };
    const percentual = Number(String(pega(l, 'percentual')).replace('%', '').replace(',', '.')) || null;
    const parcelas = Math.min(Math.max(parseInt(pega(l, 'parcelas'), 10) || 1, 1), 120);
    const modalidade = lerModalidade(pega(l, 'modalidade'), !!percentual, parcelas);
    const valor = lerValor(pega(l, 'valor'));
    if (modalidade !== 'exito' && !valor) return { linha: n, erro: `Sem valor (${cliente})` };
    if (modalidade === 'exito' && !percentual && !valor) return { linha: n, erro: `Êxito sem percentual nem valor (${cliente})` };
    if (percentual !== null && (percentual <= 0 || percentual > 100)) return { linha: n, erro: `Percentual fora de 0 a 100 (${cliente})` };
    const cnj = pega(l, 'numero') ? lerNumeroCnj(pega(l, 'numero')) : null;
    return { linha: n, dados: { cliente: cliente.slice(0, 200) || null, cpf_cnpj: d?.doc ?? null, tipo_pessoa: d?.tipo ?? 'PF', limpo: cnj && !cnj.erro ? cnj.limpo : null,
      descricao: (pega(l, 'descricao') || 'Honorários (importado)').slice(0, 200), modalidade, valor_centavos: valor ?? 0,
      parcelas: modalidade === 'parcelado' ? Math.max(parcelas, 2) : 1, percentual: modalidade === 'exito' ? percentual : null, vencimento: lerData(pega(l, 'vencimento')) } };
  });
}

// acha o cliente pelo documento ou, sem documento, pelo nome exato; cria se não houver
async function acharOuCriarCliente({ cliente, cpf_cnpj, tipo_pessoa }, u, cont) {
  let c = cpf_cnpj ? await linha('SELECT id FROM clientes WHERE cpf_cnpj = $1', [cpf_cnpj]) : null;
  if (!c && cliente) c = await linha('SELECT id FROM clientes WHERE lower(nome) = lower($1) ORDER BY id LIMIT 1', [cliente]);
  if (c) return c.id;
  if (!cliente) return null;
  const novo = await linha('INSERT INTO clientes (nome, tipo_pessoa, cpf_cnpj, responsavel_id) VALUES ($1, $2, $3, $4) RETURNING id', [cliente, tipo_pessoa, cpf_cnpj, u.id]);
  if (cont) cont.clientes_criados = (cont.clientes_criados || 0) + 1;
  return novo.id;
}

async function gravar(tipo, registros, u) {
  const r = { total: registros.length, criados: 0, atualizados: 0, ignorados: 0, erros: [] };
  for (const reg of registros) {
    if (reg.erro) { r.erros.push({ linha: reg.linha, erro: reg.erro }); continue; }
    const d = reg.dados;
    try {
      // cada linha é uma transação: uma linha ruim não derruba as outras
      await transacao(async () => {
        if (tipo === 'clientes') {
          const ja = d.cpf_cnpj ? await linha('SELECT id FROM clientes WHERE cpf_cnpj = $1', [d.cpf_cnpj])
            : await linha('SELECT id FROM clientes WHERE lower(nome) = lower($1) AND cpf_cnpj IS NULL ORDER BY id LIMIT 1', [d.nome]);
          if (ja) {
            // só completa o que está vazio: nunca apaga o que o escritório já digitou
            const up = await query(`UPDATE clientes SET telefone = COALESCE(NULLIF(telefone, ''), $2), email = COALESCE(NULLIF(email, ''), $3),
              endereco = COALESCE(NULLIF(endereco, ''), $4), observacoes = COALESCE(NULLIF(observacoes, ''), $5)
              WHERE id = $1 AND ((COALESCE(telefone, '') = '' AND $2::text IS NOT NULL) OR (COALESCE(email, '') = '' AND $3::text IS NOT NULL)
                OR (COALESCE(endereco, '') = '' AND $4::text IS NOT NULL) OR (COALESCE(observacoes, '') = '' AND $5::text IS NOT NULL))`,
            [ja.id, d.telefone, d.email, d.endereco, d.observacoes]);
            if (up.rowCount) r.atualizados += 1; else r.ignorados += 1;
            return;
          }
          await query('INSERT INTO clientes (nome, tipo_pessoa, cpf_cnpj, telefone, email, endereco, observacoes, responsavel_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
            [d.nome, d.tipo_pessoa, d.cpf_cnpj, d.telefone, d.email, d.endereco, d.observacoes, u.id]);
          r.criados += 1;
        } else if (tipo === 'processos') {
          const clienteId = d.cliente || d.cpf_cnpj ? await acharOuCriarCliente(d, u, r) : null;
          // sem disparar a consulta ao tribunal a cada linha: milhares de processos de uma vez derrubariam a cota do DataJud.
          // O monitor do escritório consulta os processos novos na rotina dele.
          const ja = await linha('SELECT id FROM processos WHERE numero_limpo = $1', [d.limpo]);
          const p = ja || await cadastrar(d.numero, u, { anotacoes: d.anotacoes });
          if (clienteId) await vincularClientes(p.id, [{ cliente_id: clienteId, polo: d.polo }]);
          if (!ja) {
            r.criados += 1;
          } else r.ignorados += 1;
        } else {
          const clienteId = await acharOuCriarCliente(d, u, r);
          if (!clienteId) falha(400, 'Cliente não encontrado');
          const proc = d.limpo ? await linha('SELECT id FROM processos WHERE numero_limpo = $1', [d.limpo]) : null;
          // mesma descrição, valor e vencimento para o mesmo cliente: é a mesma linha importada de novo
          const ja = await linha(`SELECT id FROM honorarios WHERE cliente_id = $1 AND descricao = $2 AND valor_total_centavos = $3 AND vencimento IS NOT DISTINCT FROM $4::date
            AND situacao <> 'cancelado' LIMIT 1`, [clienteId, d.descricao, d.valor_centavos, d.vencimento]);
          if (ja) { r.ignorados += 1; return; }
          await query(`INSERT INTO honorarios (cliente_id, processo_id, descricao, modalidade, valor_total_centavos, parcelas, percentual_exito, vencimento, observacoes, criado_por)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Importado de planilha', $9)`,
          [clienteId, proc?.id ?? null, d.descricao, d.modalidade, d.valor_centavos, d.parcelas, d.percentual, d.vencimento, u.id]);
          r.criados += 1;
        }
      });
    } catch (e) {
      r.erros.push({ linha: reg.linha, erro: e.status ? e.message : 'Não foi possível gravar esta linha' });
      if (!e.status) console.error('Importador, linha', reg.linha, e.message);
    }
  }
  return r;
}

export async function rotasImportador(req, caminho, corpo, u) {
  if (!caminho.startsWith('/api/importar')) return null;
  exigirJuridico(u);
  const m = req.method;

  if (caminho === '/api/importar' && m === 'GET') {
    return [200, {
      campos: Object.fromEntries(Object.entries(CAMPOS).map(([t, c]) => [t, Object.keys(c)])), obrigatorios: OBRIGATORIOS,
      historico: await linhas(`SELECT i.id, i.tipo, i.arquivo_nome, i.total, i.criados, i.atualizados, i.ignorados, jsonb_array_length(i.erros) AS erros, i.criado_em, us.nome AS por
        FROM importacoes i LEFT JOIN usuarios us ON us.id = i.criado_por ORDER BY i.id DESC LIMIT 20`),
    }];
  }

  if ((caminho === '/api/importar/analisar' || caminho === '/api/importar/executar') && m === 'POST') {
    const tipo = opcao(corpo.tipo, Object.keys(CAMPOS), { campo: 'o tipo' });
    if (!tipo) falha(400, 'Diga o que a planilha traz: clientes, processos ou honorários.');
    const arq = lerArquivo(corpo);
    // o mapeamento vem da análise (corrigido pela pessoa) ou é deduzido do cabeçalho
    const auto = mapear(arq.cabecalho, tipo);
    const mapa = {};
    for (const campo of Object.keys(CAMPOS[tipo])) {
      const v = corpo.mapa && Object.hasOwn(corpo.mapa, campo) ? corpo.mapa[campo] : auto[campo];
      if (Number.isInteger(v) && v >= 0 && v < arq.cabecalho.length) mapa[campo] = v;
    }
    const faltam = OBRIGATORIOS[tipo].filter((c) => mapa[c] === undefined);
    const registros = faltam.length ? [] : preparar(tipo, arq, mapa);
    const validos = registros.filter((x) => !x.erro);

    if (caminho === '/api/importar/analisar') {
      return [200, {
        tipo, arquivo: arq.nome, cabecalho: arq.cabecalho, mapa, faltam, linhas: arq.linhas.length, validas: validos.length,
        erros: registros.filter((x) => x.erro).slice(0, 50).map((x) => ({ linha: x.linha, erro: x.erro })),
        total_erros: registros.filter((x) => x.erro).length,
        amostra: validos.slice(0, 5).map((x) => x.dados),
      }];
    }
    if (faltam.length) falha(400, `Falta indicar a coluna de: ${faltam.join(', ')}.`);
    const r = await gravar(tipo, registros, u);
    const reg = await linha(`INSERT INTO importacoes (tipo, arquivo_nome, total, criados, atualizados, ignorados, erros, criado_por) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [tipo, arq.nome || null, r.total, r.criados, r.atualizados, r.ignorados, JSON.stringify(r.erros.slice(0, 200)), u.id]);
    return [200, { id: reg.id, ...r, erros: r.erros.slice(0, 50), total_erros: r.erros.length }];
  }
  return null;
}
