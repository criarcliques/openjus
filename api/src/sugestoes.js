// OpenJus: sugestões de melhoria (Ajuda › Sugerir melhoria).
//
// Qualquer pessoa do escritório conta o que falta, o que atrapalha ou o que gostou. A sugestão fica guardada no
// escritório (RLS) com a situação e a resposta da equipe do produto. Quem enviou acompanha as próprias; o responsável
// pelo escritório vê as de toda a equipe.
//
// Aviso à equipe do produto: se SUGESTOES_EMAIL estiver definido e o SMTP configurado, cada sugestão nova segue por
// e-mail, com o nome do escritório e de quem enviou. O envio é depois da resposta e nunca derruba o registro.
import { linha, linhas, query } from './db.js';
import { falha, texto, opcao, inteiro } from './http.js';
import { excedeu } from './auth.js';
import { emailConfigurado, enviarEmail } from './email.js';

export const TIPOS = ['melhoria', 'problema', 'elogio'];
export const IMPACTOS = ['todo_dia', 'toda_semana', 'as_vezes'];
const ROTULO_TIPO = { melhoria: 'Melhoria', problema: 'Problema', elogio: 'Elogio' };
const ROTULO_IMPACTO = { todo_dia: 'todo dia', toda_semana: 'toda semana', as_vezes: 'às vezes' };
const CAMPOS = 's.id, s.tipo, s.area, s.titulo, s.descricao, s.impacto, s.situacao, s.resposta, s.respondido_em, s.criado_em, s.usuario_id, u.nome AS usuario_nome';
const destinoEmail = () => String(process.env.SUGESTOES_EMAIL || '').trim();

/** Texto do aviso que vai à equipe do produto. Puro, para teste. */
export function montarAviso(s, u) {
  const assunto = `[OpenJus] ${ROTULO_TIPO[s.tipo]}: ${s.titulo}`.replace(/[\r\n]+/g, ' ').slice(0, 160);
  const corpo = [
    `${ROTULO_TIPO[s.tipo]} enviada pelo painel (Ajuda › Sugerir melhoria).`, '',
    `Escritório: ${u.conta_nome || '—'} (conta ${u.conta_id})`,
    `Quem enviou: ${u.nome} <${u.email}>`,
    `Área: ${s.area || 'não informada'}`,
    `Pesa no dia a dia: ${ROTULO_IMPACTO[s.impacto]}`, '',
    s.titulo, '', s.descricao, '',
    `Sugestão nº ${s.id}.`,
  ].join('\n');
  return { assunto, texto: corpo };
}

export async function rotasSugestoes(req, caminho, corpo, u, _params, { enviarEmailFn = enviarEmail } = {}) {
  const m = req.method;
  let r;
  const dono = u.papel === 'dono';

  if (caminho === '/api/sugestoes' && m === 'GET') {
    // o responsável vê as do escritório inteiro; os demais, só as próprias
    const sugestoes = await linhas(
      `SELECT ${CAMPOS} FROM sugestoes s LEFT JOIN usuarios u ON u.id = s.usuario_id AND u.conta_id = s.conta_id
       WHERE ($1 OR s.usuario_id = $2) ORDER BY s.criado_em DESC, s.id DESC LIMIT 200`, [dono, u.id]);
    return [200, { sugestoes: sugestoes.map((s) => ({ ...s, minha: s.usuario_id === u.id })), ve_todas: dono }];
  }

  if (caminho === '/api/sugestoes' && m === 'POST') {
    const s = {
      tipo: opcao(corpo.tipo, TIPOS, { campo: 'o tipo', padrao: 'melhoria' }),
      area: texto(corpo.area, { campo: 'a área', max: 40 }),
      titulo: texto(corpo.titulo, { campo: 'o título', max: 120, obrigatorio: true }),
      descricao: texto(corpo.descricao, { campo: 'a descrição', max: 4000, obrigatorio: true }),
      impacto: opcao(corpo.impacto, IMPACTOS, { campo: 'a frequência', padrao: 'as_vezes' }),
    };
    if (s.titulo.length < 4) falha(400, 'Escreva um título com pelo menos 4 letras.');
    if (s.descricao.length < 10) falha(400, 'Conte um pouco mais: a descrição precisa de pelo menos 10 letras.');
    if (s.area && !/^[a-z0-9-]+$/.test(s.area)) falha(400, 'a área inválida.');
    if (excedeu(`sugestao:${u.id}`, 10, 60)) falha(429, 'Muitas sugestões em pouco tempo. Tente de novo daqui a uma hora.');
    const nova = await linha(
      'INSERT INTO sugestoes (usuario_id, tipo, area, titulo, descricao, impacto) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, tipo, area, titulo, descricao, impacto, situacao, resposta, respondido_em, criado_em, usuario_id',
      [u.id, s.tipo, s.area, s.titulo, s.descricao, s.impacto]);
    const para = destinoEmail();
    if (para && emailConfigurado()) {
      // sem esperar: a pessoa já tem a confirmação; se o e-mail falhar, a sugestão continua guardada
      const aviso = montarAviso(nova, u);
      Promise.resolve().then(() => enviarEmailFn({ para, assunto: aviso.assunto, texto: aviso.texto })).catch((e) => console.error('Sugestão: aviso por e-mail falhou:', e?.message || e));
    }
    return [201, { sugestao: { ...nova, usuario_nome: u.nome, minha: true } }];
  }

  // quem enviou pode retirar enquanto ninguém começou a olhar
  if ((r = caminho.match(/^\/api\/sugestoes\/(\d+)$/)) && m === 'DELETE') {
    const id = inteiro(r[1], { campo: 'a sugestão' });
    const s = await linha('SELECT usuario_id, situacao FROM sugestoes WHERE id = $1', [id]);
    if (!s || (s.usuario_id !== u.id && !dono)) falha(404, 'Sugestão não encontrada.');
    if (s.usuario_id !== u.id) falha(403, 'Só quem enviou pode retirar a sugestão.');
    if (s.situacao !== 'recebida') falha(409, 'Esta sugestão já está em análise e não pode mais ser retirada.');
    await query('DELETE FROM sugestoes WHERE id = $1', [id]);
    return [200, { ok: true }];
  }
  return null;
}
