// Envio de e-mail por SMTP, sem dependências (node:net / node:tls).
// Configuração no .env de cada instalação (nunca no Git):
//   SMTP_HOST, SMTP_PORTA (465 padrão), SMTP_SEGURO (1 = TLS direto, porta 465; 0 = STARTTLS, porta 587),
//   SMTP_USUARIO, SMTP_SENHA, SMTP_REMETENTE ("Nome <endereco@dominio>").
// Sem SMTP_HOST o envio fica desligado e quem chama decide o que mostrar.
import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import os from 'node:os';

const TEMPO_LIMITE_MS = 20000;

export function emailConfigurado() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USUARIO && process.env.SMTP_SENHA);
}

function configuracao() {
  const seguro = process.env.SMTP_SEGURO !== '0';
  return {
    host: process.env.SMTP_HOST,
    porta: Number(process.env.SMTP_PORTA) || (seguro ? 465 : 587),
    seguro,
    usuario: process.env.SMTP_USUARIO,
    senha: process.env.SMTP_SENHA,
    remetente: process.env.SMTP_REMETENTE || process.env.SMTP_USUARIO,
  };
}

const enderecoDe = (valor) => (String(valor).match(/<([^>]+)>/)?.[1] || String(valor)).trim();
const semQuebra = (valor) => String(valor).replace(/[\r\n]+/g, ' ');
const cabecalhoUtf8 = (valor) => (/^[\x20-\x7e]*$/.test(valor) ? valor : `=?UTF-8?B?${Buffer.from(valor, 'utf8').toString('base64')}?=`);
function remetenteFormatado(valor) {
  const m = String(valor).match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m && m[1] ? `${cabecalhoUtf8(m[1])} <${m[2]}>` : enderecoDe(valor);
}
const base64Linhas = (texto) => Buffer.from(texto, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n');

function montarMensagem({ de, para, assunto, texto, html }) {
  const fronteira = `oj-${crypto.randomBytes(12).toString('hex')}`;
  const dominio = enderecoDe(de).split('@')[1] || 'localhost';
  return [
    `From: ${remetenteFormatado(semQuebra(de))}`,
    `To: <${semQuebra(para)}>`,
    `Subject: ${cabecalhoUtf8(semQuebra(assunto))}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${dominio}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${fronteira}"`,
    '',
    `--${fronteira}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Linhas(texto),
    `--${fronteira}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    base64Linhas(html),
    `--${fronteira}--`,
    '',
  ].join('\r\n');
}

// Conversa SMTP: lê respostas de várias linhas ("250-..." até "250 ...").
function conversa(socketInicial) {
  let socket = socketInicial;
  let acumulado = '';
  let esperando = null;
  const aoReceber = (dados) => {
    acumulado += dados.toString('utf8');
    const linhas = acumulado.split('\r\n');
    const ultima = linhas.length >= 2 ? linhas[linhas.length - 2] : '';
    if (esperando && /^\d{3} /.test(ultima)) {
      const resposta = acumulado;
      acumulado = '';
      const { ok } = esperando;
      esperando = null;
      ok({ codigo: Number(ultima.slice(0, 3)), texto: resposta.trim() });
    }
  };
  const aoErrar = (erro) => { if (esperando) { const { falhou } = esperando; esperando = null; falhou(erro); } };
  const ligar = (s) => { s.on('data', aoReceber); s.on('error', aoErrar); };
  ligar(socket);
  const ler = () => new Promise((ok, falhou) => { esperando = { ok, falhou }; aoReceber(Buffer.alloc(0)); });
  return {
    ler,
    async comando(linha, esperado) {
      socket.write(`${linha}\r\n`);
      const r = await ler();
      if (!esperado.includes(r.codigo)) throw new Error(`SMTP recusou (${r.codigo}): ${r.texto.split('\r\n').pop()}`);
      return r;
    },
    trocar(novo) { socket.removeAllListeners('data'); socket = novo; ligar(novo); },
    get socket() { return socket; },
  };
}

function conectar({ host, porta, seguro }) {
  return new Promise((ok, falhou) => {
    const opcoes = { host, port: porta, servername: host, timeout: TEMPO_LIMITE_MS };
    const socket = seguro ? tls.connect(opcoes, () => ok(socket)) : net.connect(opcoes, () => ok(socket));
    socket.once('error', falhou);
    socket.setTimeout(TEMPO_LIMITE_MS, () => socket.destroy(new Error('SMTP: tempo esgotado.')));
  });
}

/** Envia um e-mail. Lança erro se o SMTP não estiver configurado ou recusar. */
export async function enviarEmail({ para, assunto, texto, html }) {
  if (!emailConfigurado()) throw new Error('SMTP não configurado.');
  const cfg = configuracao();
  const socket = await conectar(cfg);
  const smtp = conversa(socket);
  const nomeLocal = os.hostname() || 'openjus';
  try {
    let r = await smtp.ler();
    if (r.codigo !== 220) throw new Error(`SMTP: saudação inesperada (${r.codigo}).`);
    r = await smtp.comando(`EHLO ${nomeLocal}`, [250]);
    if (!cfg.seguro) {
      if (!/STARTTLS/i.test(r.texto)) throw new Error('SMTP: o servidor não oferece STARTTLS.');
      await smtp.comando('STARTTLS', [220]);
      const seguro = await new Promise((ok, falhou) => {
        const s = tls.connect({ socket: smtp.socket, servername: cfg.host }, () => ok(s));
        s.once('error', falhou);
      });
      smtp.trocar(seguro);
      await smtp.comando(`EHLO ${nomeLocal}`, [250]);
    }
    await smtp.comando('AUTH LOGIN', [334]);
    await smtp.comando(Buffer.from(cfg.usuario).toString('base64'), [334]);
    await smtp.comando(Buffer.from(cfg.senha).toString('base64'), [235]);
    await smtp.comando(`MAIL FROM:<${enderecoDe(cfg.remetente)}>`, [250]);
    await smtp.comando(`RCPT TO:<${semQuebra(para)}>`, [250, 251]);
    await smtp.comando('DATA', [354]);
    const corpo = montarMensagem({ de: cfg.remetente, para, assunto, texto, html }).replace(/^\./gm, '..');
    await smtp.comando(`${corpo}\r\n.`, [250]);
    await smtp.comando('QUIT', [221]).catch(() => {});
  } finally {
    smtp.socket.destroy();
  }
}
