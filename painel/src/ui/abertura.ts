// Abertura do escritório: o sol vira o símbolo, a marca se escreve e o Recife sobe no rodapé (1,5 s).
// Aparece quando a pessoa entra no painel. Desenhada num canvas por cima de tudo, sem dependências:
// o painel monta por baixo e a camada some sozinha. Com "reduzir movimento" ligado, mostra o quadro final e sai.
const PAPEL = '#f7f4ee';
const DURACAO = 1500;
const MARCA = '/oj-entrar/marca.webp'; // a mesma marca da tela de entrar (724 × 179)
const CIDADE = '/oj-entrar/abertura-cidade.webp';
const CHAVE_VISTA = 'openjus-abertura';

const limitar = (x: number) => Math.min(1, Math.max(0, x));
const suave = (x: number) => ((x = limitar(x)), x * x * (3 - 2 * x));
const saida = (x: number) => 1 - Math.pow(1 - limitar(x), 3);
const mistura = (a: number, b: number, u: number) => a + (b - a) * u;

function cena(t: number, w: number, h: number) {
  const tamanho = Math.min(w * 0.58, Math.max(264, w * 0.24), h * 0.96, 432);
  const k = tamanho / 724;
  const cy = h * mistura(0.414, 0.36, limitar((w / h - 1.25) * 0.72));
  const abre = suave((t - 336) / 472);
  const x = w / 2 - k * mistura(96, 362, abre);
  const y = cy - 89.5 * k;
  const a = saida(t / 890);
  const largura = Math.max(w, 1.12 * h);
  const cidadeW = largura * (1 + 0.032 * (1 - a));
  const cidadeH = cidadeW / 3;
  const cidadeX = -(cidadeW - w) * 0.77;
  const cidadeY = h - Math.min(cidadeH, h * 0.59) + (1 - a) * h * 0.044;
  const cidadeAlfa = 0.24 + 0.76 * saida(t / 790);
  const sol = (9 + 77 * saida(t / 245)) * (1 - suave((t - 149) / 176));
  const mascara = 140 * saida((t - 94) / 322);
  const faixa = saida((t - 250) / 324);
  const palavra = saida((t - 367) / 469);
  const revela = suave((t - 345) / 463);
  const pulso = suave((t - 1490) / 390);
  const espera = pulso * (0.5 + 0.5 * Math.cos(((t - 1830) * Math.PI) / 680));
  return { k, x, y, cidadeW, cidadeH, cidadeX, cidadeY, cidadeAlfa, sol, mascara, faixa, palavra, revela, espera };
}

function pintar(c: CanvasRenderingContext2D, marca: HTMLImageElement, cidade: HTMLImageElement, w: number, h: number, t: number) {
  const f = cena(t, w, h);
  const { x, y, k, sol, mascara, faixa, palavra, revela, espera } = f;
  c.fillStyle = PAPEL;
  c.fillRect(0, 0, w, h);
  if (cidade.naturalWidth) {
    c.save();
    c.globalAlpha = f.cidadeAlfa;
    c.drawImage(cidade, f.cidadeX, f.cidadeY, f.cidadeW, f.cidadeH);
    const rampa = c.createLinearGradient(0, f.cidadeY, 0, f.cidadeY + f.cidadeH * 0.46);
    rampa.addColorStop(0, PAPEL);
    rampa.addColorStop(0.42, 'rgba(247,244,238,0.34)');
    rampa.addColorStop(1, 'rgba(247,244,238,0)');
    c.globalAlpha = 1;
    c.fillStyle = rampa;
    c.fillRect(0, Math.floor(f.cidadeY) - 1, w, f.cidadeH * 0.46 + 2);
    c.restore();
  }
  if (!marca.naturalWidth) return;
  c.save();
  c.translate(x, y);
  c.scale(k, k);
  const circulo = (a: number, b: number, r: number) => {
    c.beginPath();
    c.arc(a, b, r, 0, Math.PI * 2);
  };
  if (sol > mascara) {
    c.fillStyle = '#f5ad28';
    circulo(96, 89.5, sol);
    c.moveTo(96 + mascara, 89.5);
    c.arc(96, 89.5, mascara, 0, Math.PI * 2);
    c.fill('evenodd');
  }
  c.globalCompositeOperation = 'multiply';
  if (mascara > 0) {
    c.save();
    if (mascara < 138) {
      circulo(96, 89.5, mascara);
      c.clip();
    }
    // a faixa do símbolo fica no seu próprio recorte, sem alterar o desenho
    c.beginPath();
    c.moveTo(0, 0); c.lineTo(196, 0); c.lineTo(196, 179);
    c.lineTo(87, 179); c.lineTo(125, 133); c.lineTo(125, 109);
    c.lineTo(0, 156); c.closePath(); c.clip();
    c.drawImage(marca, 0, 0);
    c.restore();
  }
  if (faixa > 0) {
    c.save();
    c.beginPath();
    c.moveTo(0, 156); c.lineTo(125, 109);
    c.lineTo(125, 133); c.lineTo(87, 179); c.lineTo(0, 179); c.closePath(); c.clip();
    c.beginPath(); c.rect(0, 119, 125, 61 * faixa); c.clip();
    c.globalAlpha = 1 - espera * 0.48;
    c.drawImage(marca, 0, 0);
    c.restore();
  }
  if (palavra > 0) {
    c.save();
    c.beginPath(); c.rect(197, 0, 529 * revela, 179); c.clip();
    c.globalAlpha = Math.min(1, palavra * 1.3);
    c.drawImage(marca, 197, 0, 527, 179, 197 + 44 * (1 - palavra), 0, 527, 179);
    c.restore();
  }
  c.restore();
}

let imagens: { marca: HTMLImageElement; cidade: HTMLImageElement; prontas: Promise<unknown> } | undefined;
function carregar() {
  if (imagens) return imagens;
  const marca = new Image();
  const cidade = new Image();
  marca.src = MARCA;
  cidade.src = CIDADE;
  // sem a cidade a abertura ainda roda; sem a marca, não
  const prontas = Promise.all([marca.decode(), cidade.decode().catch(() => {})]);
  prontas.catch(() => {});
  return (imagens = { marca, cidade, prontas });
}

/** Adianta o download das imagens (a tela de entrar chama, para a abertura começar sem espera). */
export function prepararAbertura() {
  carregar();
}

let ativa: { cancelar: () => void } | undefined;

/** Roda a abertura por cima da tela e some sozinha. Qualquer falha só a remove: nunca trava a entrada. */
export function mostrarAbertura() {
  try { window.sessionStorage.setItem(CHAVE_VISTA, '1'); } catch { /* sem armazenamento: segue */ }
  ativa?.cancelar();
  const camada = document.createElement('div');
  const tela = document.createElement('canvas');
  camada.setAttribute('role', 'status');
  camada.setAttribute('aria-label', 'Abrindo o OpenJus');
  camada.style.cssText = `position:fixed;inset:0;z-index:2147483645;overflow:hidden;pointer-events:auto;background:${PAPEL}`;
  tela.style.cssText = 'width:100%;height:100%;display:block';
  camada.append(tela);
  document.body.append(camada);
  const c = tela.getContext('2d', { alpha: false });
  const reduzido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let inicio: number | undefined;
  let quadro = 0;
  let fim = false;
  let saindo = false;
  let passado = 0;
  let assentou = false;
  let w = 0;
  let h = 0;
  let tempoSair: ReturnType<typeof setTimeout> | undefined;

  function cancelar() {
    if (fim) return;
    fim = true;
    clearTimeout(limite);
    clearTimeout(tempoSair);
    cancelAnimationFrame(quadro);
    window.removeEventListener('resize', ajustar);
    camada.remove();
    if (ativa === esta) ativa = undefined;
  }
  function sair() {
    if (saindo || fim) return;
    saindo = true;
    cancelAnimationFrame(quadro);
    if (reduzido) return cancelar();
    camada.style.transition = 'opacity 200ms ease-in';
    camada.style.opacity = '0';
    tempoSair = setTimeout(cancelar, 210);
  }
  function ajustar() {
    if (!c) return;
    w = camada.clientWidth;
    h = camada.clientHeight;
    const d = Math.min(window.devicePixelRatio || 1, 2, 2560 / Math.max(w, h, 1));
    tela.width = Math.round(w * d);
    tela.height = Math.round(h * d);
    c.setTransform(d, 0, 0, d, 0, 0);
    c.imageSmoothingQuality = 'high';
    pintar(c, marca, cidade, w, h, passado);
  }
  function passo(agora: number) {
    if (fim || saindo || !c) return;
    if (inicio === undefined) inicio = agora;
    passado = reduzido ? 1150 : Math.max(0, agora - inicio);
    if (!assentou || passado > 1470) pintar(c, marca, cidade, w, h, passado);
    assentou = passado >= 920;
    // com movimento reduzido, o quadro final fica meio segundo e sai sem transição
    if (passado >= DURACAO - 200 || (reduzido && agora - inicio >= 500)) return sair();
    quadro = requestAnimationFrame(passo);
  }

  const esta = { cancelar };
  ativa = esta;
  // rede lenta, aba em segundo plano ou imagem que não veio: a camada nunca passa de 4 s na frente do painel
  const limite = setTimeout(cancelar, 4000);
  const { marca, cidade, prontas } = carregar();
  if (!c) { cancelar(); return; }
  prontas.then(() => {
    if (fim || saindo) return;
    window.addEventListener('resize', ajustar);
    passado = reduzido ? 1150 : 0;
    ajustar();
    quadro = requestAnimationFrame(passo);
  }).catch(cancelar);
}

/** Quem já chega com a sessão aberta vê a abertura uma vez por aba: recarregar a página não repete. */
export function mostrarAberturaUmaVez() {
  try {
    if (window.sessionStorage.getItem(CHAVE_VISTA)) return;
  } catch { /* sem armazenamento: mostra */ }
  mostrarAbertura();
}
