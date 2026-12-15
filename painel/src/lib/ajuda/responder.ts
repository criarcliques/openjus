// SUPORTE AUTOMÁTICO — acha, na base de ajuda, a resposta para a dúvida que a pessoa escreveu.
// Sem IA e sem servidor: é uma busca por palavras com peso (palavra rara vale mais), tolerante a acento, plural e
// erro de digitação. A dúvida não sai do navegador. Quando não tem certeza, não inventa: devolve as mais próximas
// ou encaminha para o suporte humano. Testes: npm run test:ajuda
import { BASE, type ItemAjuda } from './base.ts';

export type Resposta =
  | { tipo: 'resposta'; item: ItemAjuda; relacionadas: ItemAjuda[] }
  | { tipo: 'opcoes'; opcoes: ItemAjuda[] }
  | { tipo: 'conversa'; texto: string }
  | { tipo: 'humano' }
  | { tipo: 'nada' };

export const normalizar = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const VAZIAS = new Set(('a o e as os um uma uns umas de do da dos das em no na nos nas por para pra pro com sem que se ao aos ou mas eu me meu minha meus minhas '
  + 'seu sua voce voces ele ela isso isto esse essa este esta aqui la ja nao sim e ser estar esta estou tem tenho ter foi vai vou posso pode da dar fazer faco faz '
  + 'como onde quando qual quais quanto porque por que quero queria gostaria preciso consigo consegue tipo sobre mais muito so tambem ai entao oi ola boa '
  + 'tarde noite dois duas tres varios alguns favor obrigado obrigada openjus sistema').split(' '));

// jeitos diferentes de dizer a mesma coisa viram a mesma palavra
const SINONIMOS: Record<string, string> = {
  zap: 'whatsapp', zapzap: 'whatsapp', wpp: 'whatsapp', whats: 'whatsapp', wats: 'whatsapp', watsapp: 'whatsapp',
  password: 'senha', logar: 'login', entrar: 'login', acessar: 'acesso',
  gratis: 'gratuito', free: 'gratuito', custa: 'custo', preco: 'custo', pagar: 'custo', pago: 'custo',
  usuario: 'pessoa', colaborador: 'pessoa', funcionario: 'pessoa', membro: 'pessoa',
  publicacao: 'intimacao', recorte: 'intimacao', diario: 'djen',
  excel: 'planilha', csv: 'planilha', xlsx: 'planilha', migrar: 'importar', migracao: 'importar',
  unir: 'juntar', mesclar: 'juntar', separar: 'dividir', reduzir: 'comprimir', compactar: 'comprimir',
  assinar: 'assinatura', assinado: 'assinatura', transcricao: 'transcrever',
  calculadora: 'calculo', calcular: 'calculo', emprestimo: 'credito', financiamento: 'credito',
  bug: 'erro', falha: 'erro', problema: 'erro', travou: 'erro', travando: 'erro',
  atendente: 'humano', telefone: 'celular', app: 'aplicativo',
  permissoes: 'permissao', dark: 'escuro', kanban: 'quadro', lead: 'leads', honorario: 'honorarios',
};

// plural e terminações mais comuns: suficiente para casar "prazos" com "prazo", "intimações" com "intimacao" e
// "ligo" com "ligar". Não é gramática: os dois lados (pergunta e base) passam pelo mesmo corte.
const TERMINACOES = ['ando', 'endo', 'indo', 'ado', 'ada', 'ido', 'ida', 'ar', 'er', 'ir', 'ou', 'ei'];
function raiz(p: string): string {
  let r = SINONIMOS[p] || p;
  if (r.length > 4 && r.endsWith('oes')) r = `${r.slice(0, -3)}ao`;
  else if (r.length > 4 && r.endsWith('ais')) r = `${r.slice(0, -2)}l`;
  else if (r.length > 4 && r.endsWith('es') && !r.endsWith('ses')) r = r.slice(0, -2);
  else if (r.length > 3 && r.endsWith('s')) r = r.slice(0, -1);
  r = SINONIMOS[r] || r;
  if (/\d/.test(r)) return r;
  const fim = r.length >= 5 ? TERMINACOES.find((t) => r.endsWith(t) && r.length - t.length >= 3) : undefined;
  if (fim) return r.slice(0, -fim.length);
  return r.length >= 4 && /[aeo]$/.test(r) ? r.slice(0, -1) : r;
}

export function palavras(texto: string): string[] {
  return normalizar(texto).split(' ').filter((p) => p && !VAZIAS.has(p)).map(raiz).filter((p) => p.length > 1 && !VAZIAS.has(p));
}

// distância de edição até 1 (ou 2 em palavra longa): "intimaçao", "whatsap", "assinatuar"
function parecida(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 5 || b.length < 5) return false;
  const limite = Math.min(a.length, b.length) >= 8 ? 2 : 1;
  if (Math.abs(a.length - b.length) > limite) return false;
  let anterior = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const atual = [i];
    let menor = i;
    for (let j = 1; j <= b.length; j += 1) {
      const v = Math.min(anterior[j] + 1, atual[j - 1] + 1, anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      atual.push(v);
      if (v < menor) menor = v;
    }
    if (menor > limite) return false;
    anterior = atual;
  }
  return anterior[b.length] <= limite;
}

interface Indexado { item: ItemAjuda; titulo: Set<string>; forte: Set<string>; fraco: Set<string> }
interface Indice { itens: Indexado[]; peso: Map<string, number>; vocabulario: string[] }

function indexar(base: ItemAjuda[]): Indice {
  const itens = base.map((item) => ({
    item,
    titulo: new Set(palavras(item.pergunta)),
    forte: new Set(palavras(`${item.pergunta} ${item.chaves}`)),
    fraco: new Set(palavras(`${item.resposta} ${(item.passos || []).join(' ')}`)),
  }));
  // palavra que aparece em poucas perguntas diz mais sobre o assunto (idf)
  const conta = new Map<string, number>();
  for (const x of itens) for (const p of new Set([...x.forte, ...x.fraco])) conta.set(p, (conta.get(p) || 0) + 1);
  const peso = new Map<string, number>();
  for (const [p, n] of conta) peso.set(p, Math.log(1 + itens.length / n));
  return { itens, peso, vocabulario: [...conta.keys()] };
}

let indicePadrao: Indice | null = null;

export interface Achado { item: ItemAjuda; pontos: number; cobertura: number }

/** As perguntas da base mais próximas do texto, da melhor para a pior. Serve à busca da tela e ao respondedor. */
export function buscar(texto: string, base: ItemAjuda[] = BASE): Achado[] {
  const indice = base === BASE ? (indicePadrao ||= indexar(BASE)) : indexar(base);
  const termos = [...new Set(palavras(texto))];
  if (!termos.length) return [];
  // corrige erro de digitação contra o vocabulário da base
  const corrigidos = termos.map((t) => (indice.peso.has(t) ? t : indice.vocabulario.find((v) => parecida(t, v)) || t));
  // palavra que a base não conhece pesa como a mais rara: é sinal de assunto de fora
  const desconhecida = Math.log(1 + indice.itens.length);
  const pesoTotal = corrigidos.reduce((s, t) => s + (indice.peso.get(t) || desconhecida), 0);
  const achados: Achado[] = [];
  for (const x of indice.itens) {
    let pontos = 0;
    let coberto = 0;
    for (const t of corrigidos) {
      const p = indice.peso.get(t) || 0;
      if (x.titulo.has(t)) { pontos += p * 4; coberto += p; } else if (x.forte.has(t)) { pontos += p * 3; coberto += p; } else if (x.fraco.has(t)) { pontos += p; coberto += p * 0.5; }
    }
    if (pontos > 0) achados.push({ item: x.item, pontos, cobertura: coberto / pesoTotal });
  }
  return achados.sort((a, b) => b.pontos * b.cobertura - a.pontos * a.cobertura);
}

const SAUDACAO = /^(oi+|ola|opa|e ai|bom dia|boa tarde|boa noite|hello|hey|tudo bem|ajuda|me ajuda|preciso de ajuda)$/;
const AGRADECIMENTO = /^(obrigad[oa]|valeu|vlw|brigad[oa]|muito obrigad[oa]|show|perfeito|otimo|resolveu|deu certo|ok obrigad[oa]|era isso)$/;
const QUER_HUMANO = /\b(falar com (um |uma |o |a )?(atendente|pessoa|humano|suporte|alguem)|atendimento humano|quero (um )?atendente|suporte humano)\b/;

const O_QUE_E = /^(o que e|que e|para que serve|pra que serve|o que faz)( o| a| esse| este)?( openjus| sistema| open jus)$/;

/** A resposta automática para uma dúvida escrita em português comum. */
export function responder(texto: string, base: ItemAjuda[] = BASE): Resposta {
  const limpo = normalizar(texto);
  if (!limpo) return { tipo: 'nada' };
  if (SAUDACAO.test(limpo)) return { tipo: 'conversa', texto: 'Olá! Escreva a sua dúvida com as suas palavras, por exemplo: "como conecto o WhatsApp?" ou "esqueci minha senha".' };
  if (AGRADECIMENTO.test(limpo)) return { tipo: 'conversa', texto: 'Por nada! Se aparecer outra dúvida, é só escrever.' };
  if (QUER_HUMANO.test(limpo)) return { tipo: 'humano' };
  const apresentacao = base.find((i) => i.id === 'o-que-e');
  if (apresentacao && O_QUE_E.test(limpo)) return { tipo: 'resposta', item: apresentacao, relacionadas: [] };

  // "bom dia, como conecto o WhatsApp?": o cumprimento sai antes da busca (senão cairia no Bom dia do escritório)
  const semCumprimento = limpo.replace(/^(oi+|ola|opa|bom dia|boa tarde|boa noite)\s+(?=\S)/, '');
  const achados = buscar(semCumprimento, base);
  if (!achados.length) return { tipo: 'nada' };
  const nota = (a: Achado) => a.pontos * a.cobertura;
  const [primeiro, segundo] = achados;
  // pouca coisa da pergunta bateu: melhor oferecer opções do que responder errado
  if (primeiro.cobertura < 0.5) return primeiro.cobertura >= 0.3 ? { tipo: 'opcoes', opcoes: achados.slice(0, 3).map((a) => a.item) } : { tipo: 'nada' };
  const empate = segundo && nota(segundo) >= nota(primeiro) * 0.86;
  if (empate && primeiro.cobertura < 0.75) return { tipo: 'opcoes', opcoes: achados.slice(0, 3).map((a) => a.item) };
  const relacionadas = achados.slice(1).filter((a) => nota(a) >= nota(primeiro) * 0.35).slice(0, 2).map((a) => a.item);
  return { tipo: 'resposta', item: primeiro.item, relacionadas };
}
