// OpenJus: cofre de certificados digitais (A1) e de códigos de acesso (2FA/TOTP) dos tribunais.
//
// A dor: o PJe e o eproc pedem o segundo fator, e o escritório inteiro depende do celular do sócio. Aqui o responsável
// guarda a semente do autenticador (e, se quiser, o .pfx do certificado A1) cifrada no servidor, escolhe quem da
// equipe pode usar, e cada pessoa gera o código de 6 dígitos na hora, com registro de quem gerou, quando e de onde.
//
// - Tudo cifrado com a chave do servidor (src/segredos.js, AES-256-GCM, amarrado ao escritório). A semente nunca sai
//   do servidor: só o código de 6 dígitos, que vale 30 segundos.
// - Só o responsável (dono) cadastra, apaga, define permissões e baixa o .pfx. Token de API não entra aqui (server.js).
// - cofre_usos é somente inclusão (migracoes/058).
// O titular do certificado continua responsável pelos atos praticados com ele: o escritório deve ter o consentimento
// do titular para guardar a semente e registrar esse consentimento.
import crypto from 'node:crypto';
import { linha, linhas, query, transacao } from './db.js';
import { falha, texto, inteiro } from './http.js';
import { exigirDono, excedeu, ipDe } from './auth.js';
import { cifrar, decifrar, podeGuardarSegredos } from './segredos.js';

const ctxSegredo = (contaId, tipo) => `cofre:${tipo}:conta:${contaId}`;
const LIMITE_PFX = 64 * 1024;

// ---------- TOTP (RFC 6238, SHA-1, 6 dígitos, 30 s: o padrão dos autenticadores dos tribunais) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32ParaBytes(s) {
  const limpo = String(s || '').toUpperCase().replace(/[\s=-]/g, '');
  if (!limpo || /[^A-Z2-7]/.test(limpo)) return null;
  let bits = 0; let valor = 0; const out = [];
  for (const c of limpo) {
    valor = (valor << 5) | B32.indexOf(c); bits += 5;
    if (bits >= 8) { out.push((valor >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(out);
}

export function totp(sementeB32, { agora = Date.now(), passo = 30, digitos = 6, algoritmo = 'sha1' } = {}) {
  const chave = base32ParaBytes(sementeB32);
  if (!chave || chave.length < 10) return null;
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(Math.floor(agora / 1000 / passo)));
  const h = crypto.createHmac(algoritmo, chave).update(contador).digest();
  const o = h[h.length - 1] & 0x0f;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return { codigo: String(n % 10 ** digitos).padStart(digitos, '0'), expira_em_s: passo - (Math.floor(agora / 1000) % passo) };
}

/** Aceita a semente em base32 ou o endereço otpauth:// (o que o QR code do tribunal carrega). */
export function lerSemente(entrada) {
  const s = String(entrada || '').trim();
  if (/^otpauth:\/\//i.test(s)) {
    let u;
    try { u = new URL(s); } catch { return null; }
    if (u.hostname.toLowerCase() !== 'totp') return null;
    const semente = u.searchParams.get('secret');
    const algoritmo = (u.searchParams.get('algorithm') || 'SHA1').toLowerCase();
    const digitos = Number(u.searchParams.get('digits') || 6);
    const passo = Number(u.searchParams.get('period') || 30);
    if (!base32ParaBytes(semente) || !['sha1', 'sha256', 'sha512'].includes(algoritmo) || ![6, 8].includes(digitos) || ![30, 60].includes(passo)) return null;
    return { semente: semente.toUpperCase().replace(/[\s=-]/g, ''), algoritmo, digitos, passo, emissor: u.searchParams.get('issuer') || null };
  }
  const b = base32ParaBytes(s);
  if (!b || b.length < 10) return null;
  return { semente: s.toUpperCase().replace(/[\s=-]/g, ''), algoritmo: 'sha1', digitos: 6, passo: 30, emissor: null };
}

// ---------- certificado A1 ----------
async function lerPfx(buf, senha) {
  let forge;
  try { forge = (await import('node-forge')).default; } catch { falha(503, 'Falta o componente de certificados no servidor (node-forge). Rode npm install na pasta api.'); }
  let p12;
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(buf.toString('binary'))), false, senha);
  } catch { falha(400, 'Não foi possível abrir o certificado. Confira o arquivo .pfx e a senha.'); }
  const bolsas = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
  // o certificado do titular é o que não é autoridade certificadora
  const certs = bolsas.map((b) => b.cert).filter(Boolean);
  const cert = certs.find((c) => !c.getExtension('basicConstraints')?.cA) || certs[0];
  if (!cert) falha(400, 'O arquivo não traz um certificado.');
  const cn = cert.subject.getField('CN')?.value || '';
  const doc = /:(\d{11}|\d{14})$/.exec(cn)?.[1] || null; // ICP-Brasil: "NOME:CPF"
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  return {
    titular: cn.replace(/:\d{11,14}$/, '').slice(0, 200) || null,
    documento: doc,
    emissor: (cert.issuer.getField('CN')?.value || '').slice(0, 200) || null,
    valido_de: cert.validity.notBefore.toISOString().slice(0, 10),
    valido_ate: cert.validity.notAfter.toISOString().slice(0, 10),
    impressao: crypto.createHash('sha1').update(Buffer.from(der, 'binary')).digest('hex').toUpperCase(),
  };
}

const uso = (itemId, u, acao, req, sistema = null) => query(`INSERT INTO cofre_usos (item_id, usuario_id, acao, sistema, ip, agente) VALUES ($1, $2, $3, $4, $5, $6)`,
  [itemId, u.id, acao, sistema, ipDe(req).slice(0, 60), String(req.headers['user-agent'] || '').slice(0, 300)]);

const apresentar = (i) => ({
  id: i.id, tipo: i.tipo, nome: i.nome, sistema: i.sistema, titular: i.titular, documento: i.documento ? `•••${String(i.documento).slice(-4)}` : null,
  emissor: i.emissor, valido_de: i.valido_de, valido_ate: i.valido_ate, impressao: i.impressao, ativo: i.ativo, criado_em: i.criado_em,
  dias_para_vencer: i.valido_ate ? Math.round((new Date(i.valido_ate) - Date.now()) / 86400000) : null,
  ultimo_uso_em: i.ultimo_uso_em ?? null, usos_30d: i.usos_30d ?? 0,
});

async function itemPermitido(id, u) {
  const i = await linha('SELECT * FROM cofre_itens WHERE id = $1 AND ativo', [id]);
  if (!i) falha(404, 'Item não encontrado no cofre.');
  if (u.papel !== 'dono' && !(await linha('SELECT 1 FROM cofre_permissoes WHERE item_id = $1 AND usuario_id = $2', [id, u.id]))) {
    falha(404, 'Item não encontrado no cofre.'); // 404: não confirma que existe
  }
  return i;
}

export async function rotasCofre(req, caminho, corpo, u) {
  const m = req.method;
  let r;
  if (!caminho.startsWith('/api/cofre')) return null;
  const dono = u.papel === 'dono';

  if (caminho === '/api/cofre' && m === 'GET') {
    const itens = await linhas(`SELECT i.*, (SELECT max(criado_em) FROM cofre_usos x WHERE x.item_id = i.id AND x.acao = 'codigo') AS ultimo_uso_em,
        (SELECT count(*) FROM cofre_usos x WHERE x.item_id = i.id AND x.acao = 'codigo' AND x.criado_em > now() - interval '30 days')::int AS usos_30d
      FROM cofre_itens i WHERE i.ativo ${dono ? '' : 'AND EXISTS (SELECT 1 FROM cofre_permissoes p WHERE p.item_id = i.id AND p.usuario_id = $1)'}
      ORDER BY i.tipo, lower(i.nome)`, dono ? [] : [u.id]);
    const perms = dono ? await linhas(`SELECT p.item_id, p.usuario_id, us.nome FROM cofre_permissoes p JOIN usuarios us ON us.id = p.usuario_id`) : [];
    return [200, { pode_administrar: dono, cofre_pronto: podeGuardarSegredos(),
      itens: itens.map((i) => ({ ...apresentar(i), ...(dono ? { pessoas: perms.filter((p) => p.item_id === i.id).map((p) => ({ id: p.usuario_id, nome: p.nome })) } : {}) })) }];
  }

  if (caminho === '/api/cofre/totp' && m === 'POST') {
    exigirDono(u);
    const nome = texto(corpo.nome, { campo: 'o nome', max: 120, obrigatorio: true });
    const sistema = texto(corpo.sistema, { campo: 'o sistema', max: 60 });
    const lido = lerSemente(corpo.semente);
    if (!lido) falha(400, 'Chave do autenticador inválida. Cole a chave secreta (letras e números) ou o endereço otpauth:// que o tribunal mostra.');
    if (corpo.consentimento !== true) falha(400, 'Confirme que o titular autorizou guardar a chave do autenticador no cofre do escritório.');
    const item = await transacao(async () => {
      const i = await linha(`INSERT INTO cofre_itens (tipo, nome, sistema, titular, emissor, segredo, criado_por) VALUES ('totp', $1, $2, $3, $4, $5, $6) RETURNING *`,
        [nome, sistema, texto(corpo.titular, { campo: 'o titular', max: 200 }), lido.emissor, cifrar(JSON.stringify(lido), ctxSegredo(u.conta_id, 'totp')), u.id]);
      await uso(i.id, u, 'cadastrar', req, sistema);
      return i;
    });
    // devolve um código agora para o responsável conferir com o celular antes de confiar no cadastro
    return [201, { item: apresentar(item), conferir: totp(lido.semente, { passo: lido.passo, digitos: lido.digitos, algoritmo: lido.algoritmo }) }];
  }

  if (caminho === '/api/cofre/certificados' && m === 'POST') {
    exigirDono(u);
    const nome = texto(corpo.nome, { campo: 'o nome', max: 120, obrigatorio: true });
    const senha = String(corpo.senha ?? '');
    const buf = Buffer.from(String(corpo.arquivo_base64 || '').replace(/^data:[^;]+;base64,/, ''), 'base64');
    if (!buf.length || buf.length > LIMITE_PFX) falha(400, 'Envie o arquivo .pfx ou .p12 do certificado A1 (até 64 KB).');
    if (corpo.consentimento !== true) falha(400, 'Confirme que o titular autorizou guardar o certificado no cofre do escritório.');
    const meta = await lerPfx(buf, senha);
    if (await linha('SELECT 1 FROM cofre_itens WHERE impressao = $1 AND ativo', [meta.impressao])) falha(409, 'Este certificado já está no cofre.');
    const item = await transacao(async () => {
      const i = await linha(`INSERT INTO cofre_itens (tipo, nome, sistema, titular, documento, emissor, valido_de, valido_ate, impressao, segredo, senha, criado_por)
        VALUES ('certificado', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
      [nome, texto(corpo.sistema, { campo: 'o sistema', max: 60 }), meta.titular, meta.documento, meta.emissor, meta.valido_de, meta.valido_ate, meta.impressao,
        cifrar(buf.toString('base64'), ctxSegredo(u.conta_id, 'certificado')), cifrar(senha, ctxSegredo(u.conta_id, 'senha')), u.id]);
      await uso(i.id, u, 'cadastrar', req);
      return i;
    });
    return [201, { item: apresentar(item) }];
  }

  if ((r = caminho.match(/^\/api\/cofre\/(\d+)(?:\/(codigo|permissoes|usos|baixar))?$/))) {
    const id = Number(r[1]);

    if (r[2] === 'codigo' && m === 'POST') {
      if (excedeu(`cofre:codigo:${u.conta_id}:${u.id}`, 20, 5)) falha(429, 'Muitos códigos gerados em sequência. Aguarde alguns minutos.');
      const i = await itemPermitido(id, u);
      if (i.tipo !== 'totp') falha(400, 'Este item não gera código.');
      const cfg = JSON.parse(decifrar(i.segredo, ctxSegredo(u.conta_id, 'totp')) || 'null');
      if (!cfg) falha(503, 'Não foi possível abrir a chave guardada. Confira a RITO_CHAVE_SEGREDOS do servidor.');
      const c = totp(cfg.semente, { passo: cfg.passo, digitos: cfg.digitos, algoritmo: cfg.algoritmo });
      await uso(id, u, 'codigo', req, texto(corpo?.sistema, { campo: 'o sistema', max: 60 }) || i.sistema);
      return [200, { ...c, item: { id: i.id, nome: i.nome, sistema: i.sistema } }];
    }

    if (r[2] === 'permissoes' && m === 'PUT') {
      exigirDono(u);
      if (!(await linha('SELECT 1 FROM cofre_itens WHERE id = $1 AND ativo', [id]))) falha(404, 'Item não encontrado no cofre.');
      const ids = [...new Set((Array.isArray(corpo.usuarios) ? corpo.usuarios : []).map((x) => inteiro(x, { campo: 'usuário' })).filter(Boolean))];
      if (ids.length > 200) falha(400, 'Muitas pessoas.');
      const validos = ids.length ? (await linhas(`SELECT id FROM usuarios WHERE conta_id = conta_atual() AND id = ANY($1) AND ativo AND papel <> 'dono'`, [ids])).map((x) => x.id) : [];
      await transacao(async () => {
        await query('DELETE FROM cofre_permissoes WHERE item_id = $1', [id]);
        for (const uid of validos) await query('INSERT INTO cofre_permissoes (item_id, usuario_id) VALUES ($1, $2)', [id, uid]);
        await uso(id, u, 'permissao', req);
      });
      return [200, { usuarios: validos }];
    }

    if (r[2] === 'usos' && m === 'GET') {
      exigirDono(u);
      return [200, { usos: await linhas(`SELECT x.id, x.acao, x.sistema, x.ip, x.criado_em, x.usuario_id, us.nome AS usuario_nome
        FROM cofre_usos x LEFT JOIN usuarios us ON us.id = x.usuario_id WHERE x.item_id = $1 ORDER BY x.id DESC LIMIT 200`, [id]) }];
    }

    // baixar o .pfx (para instalar no computador): só o responsável, e fica registrado
    if (r[2] === 'baixar' && m === 'POST') {
      exigirDono(u);
      const i = await linha(`SELECT * FROM cofre_itens WHERE id = $1 AND ativo AND tipo = 'certificado'`, [id]);
      if (!i) falha(404, 'Certificado não encontrado no cofre.');
      const b64 = decifrar(i.segredo, ctxSegredo(u.conta_id, 'certificado'));
      if (!b64) falha(503, 'Não foi possível abrir o certificado guardado. Confira a RITO_CHAVE_SEGREDOS do servidor.');
      await uso(id, u, 'baixar', req);
      return [200, { nome_arquivo: `${String(i.nome).replace(/[^\w.-]+/g, '_')}.pfx`, arquivo_base64: b64, senha: decifrar(i.senha, ctxSegredo(u.conta_id, 'senha')) ?? '' }];
    }

    if (!r[2] && m === 'DELETE') {
      exigirDono(u);
      // desativa e apaga o segredo: o histórico de uso continua
      const i = await linha(`UPDATE cofre_itens SET ativo = false, segredo = '', senha = NULL WHERE id = $1 AND ativo RETURNING id`, [id]);
      if (!i) falha(404, 'Item não encontrado no cofre.');
      await uso(id, u, 'desativar', req);
      return [200, { ok: true }];
    }
  }
  return null;
}
