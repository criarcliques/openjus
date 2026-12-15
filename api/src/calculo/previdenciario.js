// Motor de cálculo do OpenJus: tempo de contribuição e regras de aposentadoria do RGPS (EC 103/2019).
//
// Nesta versão: os vínculos vêm do extrato do CNIS (src/calculo/cnis.js) ou são digitados, e o motor conta o tempo, a carência e a
// idade, verifica cada regra na data de referência e projeta quando cada uma será cumprida. Se a média dos salários
// de contribuição (salário de benefício) for informada, estima a renda pelas regras de coeficiente.
// Com os salários de contribuição (do CNIS ou digitados), calcula a média de verdade (src/calculo/prev-media.js):
// correção mês a mês, teto de cada competência, descarte do art. 26, § 6º, divisor mínimo e, no pedágio de 50%, o fator
// previdenciário (com a expectativa de sobrevida informada).
// Ficam para a etapa seguinte: renda do direito adquirido (80% maiores com fator), aposentadoria especial, da pessoa
// com deficiência, rural e híbrida.
//
// Convenções:
//   - tempo contado dia a dia, cada dia uma vez só (vínculos concomitantes não somam);
//   - ano de 365 dias e mês de 30 na conversão do total (padrão das contagens do INSS);
//   - tempo especial convertido em comum só até 13/11/2019 (EC 103/2019, art. 25, § 2º); a conversão não aumenta a
//     carência;
//   - carência: cada mês com pelo menos um dia de vínculo que conta para carência;
//   - projeção: se marcado, considera contribuição contínua da data de referência em diante.
import { ErroCalculo, mesDe, proximoMes } from './numeros.js';
import { RGPS, salarioMinimoEm, tetoRgpsEm } from './tabelas.js';
import { corrigirSalarios, media, divisorMinimoDe, fatorPrevidenciario, aplicarFracao } from './prev-media.js';
import { VERSAO_QUADRO, brData, proporcao, c, exigirData, exigirCentavos, exigirOpcao, diaN, isoDeDia, somarMeses } from './quadro.js';

const REFORMA = '2019-11-13';
const FATORES = { // conversão de tempo especial em comum (Decreto 3.048/1999, art. 70, redação anterior), em centésimos
  comum: { M: 100, F: 100 }, especial_25: { M: 140, F: 120 }, especial_20: { M: 175, F: 150 }, especial_15: { M: 233, F: 200 },
};
const ANO = 365;

function normalizar(e) {
  if (!e || typeof e !== 'object') throw new ErroCalculo('Entrada do cálculo inválida.');
  const sexo = exigirOpcao(e.sexo, ['M', 'F'], 'Sexo', undefined);
  const nasc = exigirData(e.data_nascimento, 'a data de nascimento');
  const der = exigirData(e.der, 'a data de referência');
  if (!(nasc < der)) throw new ErroCalculo('A data de referência precisa ser posterior ao nascimento.');
  const brutos = (Array.isArray(e.vinculos) ? e.vinculos : []).filter((v) => v && (v.inicio || v.fim || v.descricao));
  if (!brutos.length) throw new ErroCalculo('Informe ao menos um vínculo ou período de contribuição.');
  if (brutos.length > 200) throw new ErroCalculo('No máximo 200 vínculos por cálculo.');
  const vinculos = brutos.map((v, i) => {
    const ini = exigirData(v.inicio, `o início do vínculo ${i + 1}`);
    const fim = v.fim ? exigirData(v.fim, `o fim do vínculo ${i + 1}`) : null;
    if (ini > der) throw new ErroCalculo(`Vínculo ${i + 1}: começa depois da data de referência.`);
    if (fim && fim < ini) throw new ErroCalculo(`Vínculo ${i + 1}: o fim vem antes do início.`);
    if (ini < nasc) throw new ErroCalculo(`Vínculo ${i + 1}: começa antes do nascimento.`);
    // fator personalizado (Decreto 3.048/1999, art. 66): vem da análise previdenciária, já validado e justificado lá
    const tipo = exigirOpcao(v.tipo, [...Object.keys(FATORES), 'personalizado'], `Tipo do vínculo ${i + 1}`, 'comum');
    let fator;
    if (tipo === 'personalizado') {
      const f = String(v.fator_personalizado ?? '').replace(',', '.');
      if (!/^[0-9]\.[0-9]{1,2}$/.test(f) || Number(f) <= 0) throw new ErroCalculo(`Vínculo ${i + 1}: fator personalizado inválido.`);
      fator = Math.round(Number(f) * 100);
    }
    return { inicio: ini, fim, tipo, fator,
      carencia: v.carencia !== false, descricao: v.descricao ? String(v.descricao).slice(0, 80) : null };
  }).sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
  const salBrutos = (Array.isArray(e.salarios) ? e.salarios : []).filter((x) => x && (x.competencia || x.valor_centavos));
  if (salBrutos.length > 720) throw new ErroCalculo('No máximo 720 salários de contribuição por cálculo.');
  const salarios = salBrutos.map((x, i) => {
    const comp = String(x.competencia || '').slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(comp)) throw new ErroCalculo(`Salário ${i + 1}: informe a competência (mês e ano).`);
    return { competencia: comp, valor_centavos: exigirCentavos(x.valor_centavos, `o valor do salário ${i + 1}`, { zero: true }) };
  }).filter((x) => x.valor_centavos > 0).sort((a, b) => (a.competencia < b.competencia ? -1 : 1));
  const es = e.expectativa_sobrevida === undefined || e.expectativa_sobrevida === null || String(e.expectativa_sobrevida).trim() === '' ? null : String(e.expectativa_sobrevida).trim().replace(',', '.');
  if (es !== null && (!/^\d{1,2}(\.\d{1,4})?$/.test(es) || Number(es) <= 0)) throw new ErroCalculo('Expectativa de sobrevida inválida. Informe como na tábua do IBGE (por exemplo, 22,5).');
  return {
    sexo, data_nascimento: nasc, der, professor: e.professor === true, projetar: e.projetar !== false, vinculos, salarios, expectativa_sobrevida: es,
    salario_beneficio_centavos: e.salario_beneficio_centavos ? exigirCentavos(e.salario_beneficio_centavos, 'a média dos salários') : null,
  };
}

/** Linha do tempo: trechos de dias sem sobreposição, cada um com o maior fator dos vínculos ativos. */
function linhaDoTempo(e) {
  const derN = diaN(e.der);
  const corteN = diaN(REFORMA) + 1; // a partir deste dia não há conversão
  const itens = e.vinculos.map((v) => ({ a: diaN(v.inicio), b: Math.min(v.fim ? diaN(v.fim) : derN, derN) + 1, fator: v.fator ?? FATORES[v.tipo][e.sexo], car: v.carencia }));
  const pontos = [...new Set([corteN, ...itens.flatMap((i) => [i.a, i.b])])].sort((x, y) => x - y);
  const trechos = [];
  for (let i = 0; i < pontos.length - 1; i += 1) {
    const a = pontos[i];
    const b = pontos[i + 1];
    const ativos = itens.filter((it) => it.a <= a && it.b >= b);
    if (!ativos.length) continue;
    const fator = a < corteN ? Math.max(...ativos.map((it) => it.fator)) : 100;
    trechos.push({ a, b, fator });
  }
  // meses de carência
  const meses = new Set();
  for (const v of e.vinculos) {
    if (!v.carencia) continue;
    const fim = v.fim && v.fim < e.der ? v.fim : e.der;
    for (let m = mesDe(v.inicio); m <= mesDe(fim); m = proximoMes(m)) meses.add(m);
  }
  return { trechos, meses, derN };
}

export function calcularPrevidenciario(entradaBruta, indices = {}) {
  const e = normalizar(entradaBruta);
  const { trechos, meses, derN } = linhaDoTempo(e);
  const nascN = diaN(e.data_nascimento);
  const H = e.sexo === 'M';
  const avisos = [];

  /** tempo em centésimos de dia até o dia T (inclusive); depois da DER, soma a projeção */
  const centesimosAte = (T) => {
    let s = 0;
    const lim = Math.min(T, derN) + 1;
    for (const t of trechos) { const b = Math.min(t.b, lim); if (b > t.a) s += (b - t.a) * t.fator; }
    if (e.projetar && T > derN) s += (T - derN) * 100;
    return s;
  };
  // descarte de contribuições (art. 26, § 6º): cada competência descartada tira 30 dias do tempo e um mês da carência
  let descarteMeses = 0;
  const diasAte = (T) => Math.floor(centesimosAte(T) / 100) - descarteMeses * 30;
  const semConversaoAte = (T) => { let s = 0; const lim = Math.min(T, derN) + 1; for (const t of trechos) { const b = Math.min(t.b, lim); if (b > t.a) s += b - t.a; } return s + (e.projetar && T > derN ? T - derN : 0); };
  const carenciaNaDer = meses.size;
  const mesesAte = (iso) => { let n = 0; for (const m of meses) if (m <= mesDe(iso)) n += 1; return n; };
  const carenciaAte = (T) => carenciaBrutaAte(T) - descarteMeses;
  const carenciaBrutaAte = (T) => {
    const iso = isoDeDia(T);
    if (T <= derN) return mesesAte(iso);
    if (!e.projetar) return carenciaNaDer;
    const [a1, m1] = [Number(e.der.slice(0, 4)), Number(e.der.slice(5, 7))];
    return carenciaNaDer + (Number(iso.slice(0, 4)) - a1) * 12 + (Number(iso.slice(5, 7)) - m1) + (meses.has(mesDe(e.der)) ? 0 : 1);
  };
  const idadeOk = (T, mesesIdade) => isoDeDia(T) >= somarMeses(e.data_nascimento, mesesIdade);
  const reformaN = diaN(REFORMA);
  const tc2019 = diasAte(reformaN);
  const filiadoAntes = e.vinculos[0].inicio <= REFORMA;

  const reqTc = (e.professor ? (H ? 30 : 25) : (H ? 35 : 30)) * ANO;
  const faltava2019 = Math.max(0, reqTc - tc2019);
  const anoDe = (T) => Number(isoDeDia(T).slice(0, 4));
  const pontosExigidos = (T) => {
    const k = anoDe(T) - 2019;
    if (e.professor) return H ? Math.min(100, 91 + k) : Math.min(92, 81 + k);
    return H ? Math.min(105, 96 + k) : Math.min(100, 86 + k);
  };
  const idadeProgressiva = (T) => { // em meses
    const k = (anoDe(T) - 2019) * 6;
    if (e.professor) return H ? Math.min(60 * 12, 56 * 12 + k) : Math.min(57 * 12, 51 * 12 + k);
    return H ? Math.min(65 * 12, 61 * 12 + k) : Math.min(62 * 12, 56 * 12 + k);
  };
  const idadeArt18 = (T) => (H ? 65 * 12 : Math.min(62 * 12, 60 * 12 + (anoDe(T) - 2019) * 6));

  // cada regra devolve o que falta (lista vazia = cumpre)
  const regras = [];
  const add = (id, nome, artigo, aplica, testar, coef) => { if (aplica) regras.push({ id, nome, artigo, testar, coef }); };
  const faltaTc = (T, req) => (diasAte(T) >= req ? null : `tempo de contribuição (faltam ${fmtDias(req - diasAte(T))})`);
  const faltaCar = (T) => (carenciaAte(T) >= 180 ? null : `carência (faltam ${180 - carenciaAte(T)} meses)`);
  const faltaIdade = (T, m) => (idadeOk(T, m) ? null : `idade mínima de ${fmtIdade(m)}`);
  const coefPadrao = (T) => 60 + 2 * Math.max(0, Math.floor(diasAte(T) / ANO) - (H ? 20 : 15));

  add('pontos', 'Transição por pontos', 'EC 103/2019, art. 15', filiadoAntes, (T) => {
    const pts = (T - nascN + diasAte(T)) / ANO;
    return [faltaTc(T, reqTc), faltaCar(T), pts >= pontosExigidos(T) ? null : `pontos (tem ${pts.toFixed(1).replace('.', ',')}, precisa de ${pontosExigidos(T)} em ${anoDe(T)})`];
  }, coefPadrao);
  add('idade_progressiva', 'Transição por idade progressiva', 'EC 103/2019, art. 16', filiadoAntes,
    (T) => [faltaTc(T, reqTc), faltaCar(T), faltaIdade(T, idadeProgressiva(T))], coefPadrao);
  add('pedagio_50', 'Transição com pedágio de 50%', 'EC 103/2019, art. 17', filiadoAntes && !e.professor && tc2019 > reqTc - 2 * ANO,
    (T) => [faltaTc(T, reqTc + Math.ceil(faltava2019 / 2)), faltaCar(T)], null);
  add('pedagio_100', 'Transição com pedágio de 100%', 'EC 103/2019, art. 20', filiadoAntes,
    (T) => [faltaTc(T, reqTc + faltava2019), faltaCar(T), faltaIdade(T, (e.professor ? (H ? 55 : 52) : (H ? 60 : 57)) * 12)], () => 100);
  add('idade', 'Aposentadoria por idade (transição)', 'EC 103/2019, art. 18', filiadoAntes && !e.professor,
    (T) => [faltaTc(T, 15 * ANO), faltaCar(T), faltaIdade(T, idadeArt18(T))], coefPadrao);
  add('permanente', 'Regra permanente', 'Constituição, art. 201, § 7º, I, e EC 103/2019, art. 19', !filiadoAntes && !e.professor,
    (T) => [faltaTc(T, (H ? 20 : 15) * ANO), faltaCar(T), faltaIdade(T, (H ? 65 : 62) * 12)], coefPadrao);

  const HORIZONTE = derN + 60 * 366;
  const piso = salarioMinimoEm(e.der) ?? RGPS.piso_centavos;
  const teto = tetoRgpsEm(e.der) ?? RGPS.teto_centavos;
  const limitar = (v) => Math.max(piso, Math.min(teto, v));
  // com salários de contribuição, a média é calculada; sem eles, vale a média informada (se houver)
  let pbc = null;
  if (e.salarios.length) {
    if (e.der < '2010-01-01') throw new ErroCalculo('A média com os salários de contribuição é calculada para datas de referência a partir de 2010. Para datas anteriores, informe a média à mão.');
    const corr = corrigirSalarios(e.salarios, e.der, indices);
    if (!corr.linhas.length) throw new ErroCalculo('Nenhum salário de contribuição entre 07/1994 e o mês anterior à data de referência. Confira as competências.');
    pbc = { ...corr, divisorMinimo: divisorMinimoDe(e.vinculos[0].inicio, e.der) };
  }
  const sb = pbc ? null : e.salario_beneficio_centavos ? Math.min(e.salario_beneficio_centavos, teto) : null;
  const avaliadas = regras.map((r) => {
    const faltas = r.testar(derN).filter(Boolean);
    let quando = faltas.length ? null : derN;
    if (quando === null) {
      // procura o primeiro dia em que a regra fecha: passo de 30 dias e depois dia a dia
      let T = derN;
      while (T <= HORIZONTE && r.testar(T).some(Boolean)) T += 30;
      if (T <= HORIZONTE) { let ini = Math.max(derN + 1, T - 30); while (r.testar(ini).some(Boolean)) ini += 1; quando = ini; }
    }
    let coef = quando !== null && r.coef ? r.coef(quando) : null;
    let rmi = sb && coef ? limitar(proporcao(sb, coef, 100)) : null;
    let calc = null;
    if (pbc && quando !== null) {
      if (r.coef) {
        // procura o descarte que dá a maior renda sem deixar de cumprir a regra na mesma data
        let melhor = null;
        for (let k = 0; k < pbc.linhas.length; k += 1) {
          descarteMeses = k;
          if (r.testar(quando).some(Boolean)) break;
          const m = media(pbc.linhas, { descartar: k, divisorMinimo: pbc.divisorMinimo });
          const cf = r.coef(quando);
          const renda = limitar(proporcao(Math.min(m.media_centavos, teto), cf, 100));
          if (!melhor || renda > melhor.rmi) melhor = { rmi: renda, coef: cf, descartados: k, ...m };
          if (pbc.divisorMinimo && pbc.linhas.length - k <= pbc.divisorMinimo) break; // abaixo do divisor mínimo descartar só reduz
        }
        descarteMeses = 0;
        if (melhor) { calc = melhor; coef = melhor.coef; rmi = melhor.rmi; }
      } else if (r.id === 'pedagio_50') {
        const m = media(pbc.linhas, { divisorMinimo: pbc.divisorMinimo });
        calc = { ...m, descartados: 0 };
        if (e.expectativa_sobrevida && quando === derN) {
          const f = fatorPrevidenciario({ tcDias: diasAte(derN), idadeDias: derN - nascN, es: e.expectativa_sobrevida, sexo: e.sexo });
          calc.fator = f;
          rmi = limitar(aplicarFracao(Math.min(m.media_centavos, teto), f.fator));
          calc.rmi = rmi;
        }
      }
    }
    return { ...r, faltas, quando, coef, rmi, calc };
  });

  // direito adquirido em 13/11/2019 (regras anteriores à reforma)
  const adquirido = [];
  if (filiadoAntes) {
    if (tc2019 >= reqTc) adquirido.push(`tempo de contribuição (${fmtDias(tc2019)} em 13/11/2019)`);
    if (!e.professor && idadeOk(reformaN, (H ? 65 : 60) * 12) && mesesAte(REFORMA) >= 180) adquirido.push('idade, com 180 meses de carência em 13/11/2019');
  }

  const cumpridas = avaliadas.filter((r) => r.quando === derN);
  const futuras = avaliadas.filter((r) => r.quando !== null && r.quando > derN).sort((a, b) => a.quando - b.quando);
  const tcDer = diasAte(derN);
  const idadeDias = derN - nascN;
  // a renda em destaque é a da melhor regra já cumprida; sem nenhuma cumprida, a da melhor regra futura
  const maior = (lista) => lista.filter((r) => r.rmi).sort((a, b) => b.rmi - a.rmi)[0];
  const melhorRmi = maior(cumpridas) || maior(futuras);

  if (adquirido.length) avisos.push(`Há direito adquirido pelas regras anteriores à reforma: ${adquirido.join('; ')}. A renda dessas regras usa a média dos 80% maiores salários até 11/2019 e o fator previdenciário, que esta versão ainda não calcula.`);
  const ped50 = avaliadas.find((r) => r.id === 'pedagio_50');
  if (ped50 && !ped50.calc?.fator) {
    avisos.push(!pbc ? 'O pedágio de 50% usa a média multiplicada pelo fator previdenciário. Informe os salários de contribuição e a expectativa de sobrevida para ver a renda dessa regra.'
      : ped50.quando !== derN ? 'A renda do pedágio de 50% (média × fator previdenciário) só é calculada quando a regra já está cumprida na data de referência, porque o fator depende da idade, do tempo e da tábua do IBGE daquela data.'
        : 'Para a renda do pedágio de 50%, informe a expectativa de sobrevida: é a da tábua do IBGE em vigor na data de referência, para a idade do segurado.');
  }
  if (pbc) {
    const n = pbc.linhas.length;
    avisos.push(`A média usa ${n} ${n === 1 ? 'salário' : 'salários'} de ${brMesTxt(pbc.linhas[0].competencia)} a ${brMesTxt(pbc.linhas[n - 1].competencia)}, corrigidos até ${brData(e.der)}. Confira com a carta de concessão ou com a simulação do Meu INSS antes de usar: este cálculo ainda não foi validado com casos reais.`);
    if (pbc.linhas.some((l) => l.competencia <= '2004-01')) avisos.push('Há salários anteriores a 02/2004. A correção desse período usa IPC-r, INPC e IGP-DI, na sequência da legislação; compare os fatores com a portaria mensal do Ministério da Previdência.');
    if (pbc.semIndice.length) avisos.push(`O INPC de ${pbc.semIndice.map(brMesTxt).join(', ')} ainda não foi divulgado: ${pbc.semIndice.length === 1 ? 'esse mês ficou' : 'esses meses ficaram'} sem correção.`);
    if (pbc.linhas.some((l) => l.limitado)) avisos.push(`${pbc.linhas.filter((l) => l.limitado).length} competência(s) passavam do teto da época e foram limitadas a ele.`);
    if (pbc.linhas.some((l) => l.concomitante)) avisos.push('Salários do mesmo mês em vínculos diferentes foram somados, até o teto (Lei 8.213/1991, art. 32; STJ, Tema 1.070).');
    if (pbc.antesDoReal) avisos.push(`${pbc.antesDoReal} salário(s) anteriores a 07/1994 ficaram de fora: o período de cálculo começa em 07/1994.`);
    if (pbc.depois) avisos.push(`${pbc.depois} salário(s) do mês da data de referência em diante ficaram de fora.`);
    if (pbc.divisorMinimo) avisos.push('Primeira filiação até 07/1994: a soma dos salários é dividida por no mínimo 108 (Lei 8.213/1991, art. 135-A).');
    if (avaliadas.some((r) => r.calc?.descartados)) avisos.push('Descarte de contribuições (EC 103/2019, art. 26, § 6º): cada competência descartada foi tratada como 30 dias a menos de tempo e um mês a menos de carência, e o tempo descartado não conta para mais nada. Confira se o descarte compensa no caso concreto.');
    if (futuras.some((r) => r.rmi)) avisos.push('Para as regras ainda não cumpridas, a renda usa a média de hoje e o coeficiente da data em que a regra fecha. Salários futuros mudam a média.');
  }
  if (e.vinculos.some((v) => v.tipo !== 'comum')) avisos.push('O tempo especial foi convertido em comum até 13/11/2019. A aposentadoria especial em si (15, 20 ou 25 anos) não é avaliada nesta versão.');
  if (e.vinculos.some((v) => !v.fim)) avisos.push('Vínculo sem data de fim foi contado até a data de referência.');
  if (!e.projetar) avisos.push('Projeção desligada: as datas futuras consideram só o passar da idade, sem novas contribuições.');
  if (sb) avisos.push('A renda estimada aplica o coeficiente à média que você informou, com o piso e o teto da data de referência. Não substitui o cálculo da média com os salários do CNIS.');
  else if (!pbc) avisos.push('Informe os salários de contribuição (ou a média, se já tiver) para ver a renda de cada regra.');
  avisos.push('Confira os vínculos com o CNIS e a carteira. Recolhimento abaixo do mínimo, contribuição de MEI ou a 11% e períodos com pendência podem não contar.');

  const situacao = (r) => (r.quando === derN ? 'Cumpre hoje' : r.quando ? `Em ${brData(isoDeDia(r.quando))}` : 'Não alcança no horizonte de 60 anos');
  const total = melhorRmi?.rmi || 0;
  return {
    versao_motor: VERSAO_QUADRO, tipo: 'previdenciario', subtipo: e.professor ? 'professor' : 'geral', entrada: e, data_final: e.der, total_centavos: total,
    destaque: cumpridas.length
      ? { rotulo: `Já cumpre ${cumpridas.length === 1 ? '1 regra' : `${cumpridas.length} regras`} em ${brData(e.der)}`, texto: cumpridas[0].nome }
      : futuras.length ? { rotulo: 'Primeira regra a ser cumprida', texto: `${brData(isoDeDia(futuras[0].quando))}: ${futuras[0].nome}` }
        : { rotulo: 'Situação', texto: 'Nenhuma regra alcançada com os dados informados' },
    resumo: [
      { rotulo: 'Tempo de contribuição', texto: fmtDias(tcDer) },
      { rotulo: 'Tempo em 13/11/2019', texto: fmtDias(tc2019) },
      { rotulo: 'Carência', texto: `${carenciaNaDer} meses` },
      { rotulo: 'Idade', texto: fmtDias(idadeDias) },
      { rotulo: 'Pontos (idade + tempo)', texto: ((idadeDias + tcDer) / ANO).toFixed(1).replace('.', ',') },
      ...(melhorRmi ? [{ rotulo: `Maior renda estimada ${melhorRmi.quando === derN ? 'hoje' : 'no futuro'} (${melhorRmi.nome.toLowerCase()})`, centavos: melhorRmi.rmi }] : []),
    ],
    tabelas: [
      { titulo: 'Regras de aposentadoria', colunas: ['Regra', 'Situação', 'Coeficiente', 'Renda estimada', 'O que falta hoje'],
        linhas: avaliadas.map((r) => [`${r.nome} (${r.artigo})`, situacao(r), r.coef ? `${r.coef}%` : r.calc?.fator ? `Fator ${r.calc.fator.texto.replace('.', ',')}` : r.id === 'pedagio_50' ? 'Fator previdenciário' : '—', r.rmi ? c(r.rmi) : '—', r.faltas.join('; ') || 'Nada']) },
      ...(pbc ? [
        { titulo: 'Média por regra', colunas: ['Regra', 'Salários usados', 'Descartados', 'Divisor', 'Média (salário de benefício)', 'Renda'],
          linhas: avaliadas.filter((r) => r.calc).map((r) => [r.nome, String(r.calc.quantidade), String(r.calc.descartados || 0), String(r.calc.divisor), c(Math.min(r.calc.media_centavos, teto)), r.rmi ? c(r.rmi) : '—']) },
        ...(ped50?.calc?.fator ? [{ titulo: 'Fator previdenciário (pedágio de 50%)', colunas: ['', 'Valor'], linhas: [
          ['Tempo de contribuição (Tc), em anos' + (ped50.calc.fator.bonus_anos ? `, com o acréscimo de ${ped50.calc.fator.bonus_anos} anos` : ''), ped50.calc.fator.tc_anos.replace('.', ',')],
          ['Idade (Id), em anos', ped50.calc.fator.idade_anos.replace('.', ',')],
          ['Expectativa de sobrevida (Es), informada', ped50.calc.fator.es.replace('.', ',')],
          ['Alíquota (a)', '0,31'],
          ['Fator = (Tc × a / Es) × [1 + (Id + Tc × a) / 100]', ped50.calc.fator.texto.replace('.', ',')],
        ] }] : []),
      ] : []),
      { titulo: 'Vínculos considerados', colunas: ['Período', 'Tipo', 'Dias no calendário', 'Conta para carência'],
        linhas: e.vinculos.map((v) => {
          const fim = v.fim && v.fim < e.der ? v.fim : e.der;
          return [`${brData(v.inicio)} a ${brData(fim)}${v.descricao ? ` · ${v.descricao}` : ''}`, NOME_TIPO[v.tipo], String(diaN(fim) - diaN(v.inicio) + 1), v.carencia ? 'Sim' : 'Não'];
        }) },
      { titulo: 'Contagem', colunas: ['', 'Valor'], linhas: [
        ['Dias contados, sem sobreposição e sem conversão', String(semConversaoAte(derN))],
        ['Acréscimo da conversão de tempo especial (até 13/11/2019)', `${tcDer - semConversaoAte(derN)} dias`],
        ['Tempo de contribuição total', `${tcDer} dias = ${fmtDias(tcDer)}`],
        ['O que faltava em 13/11/2019 para o tempo mínimo', faltava2019 ? fmtDias(faltava2019) : 'Nada'],
      ] },
      ...(pbc ? [{ titulo: 'Salários de contribuição corrigidos', colunas: ['Competência', 'Salário', 'Considerado (até o teto)', 'Índices', 'Fator', 'Corrigido'],
        linhas: pbc.linhas.map((l) => [brMesTxt(l.competencia), c(l.bruto_centavos), c(l.considerado_centavos), l.indice, l.fator.replace('.', ','), c(l.corrigido_centavos)]) }] : []),
    ],
    avisos,
    fundamentos: [
      { rotulo: 'Regras de transição', texto: 'EC 103/2019, arts. 15 (pontos), 16 (idade progressiva), 17 (pedágio de 50%), 18 (idade) e 20 (pedágio de 100%). Pontos e idades sobem a cada ano até o limite de cada regra.' },
      { rotulo: 'Renda', texto: 'EC 103/2019, art. 26: 60% da média de todos os salários desde 07/1994, mais 2% por ano de contribuição acima de 20 (homem) ou 15 (mulher). No pedágio de 100%, a renda é 100% da média (art. 26, § 3º).' },
      ...(pbc ? [
        { rotulo: 'Média', texto: 'EC 103/2019, art. 26: média de todos os salários de contribuição desde 07/1994, corrigidos mês a mês até o mês anterior ao início do benefício (Lei 8.213/1991, art. 29-B), cada um limitado ao teto da competência. Descarte do § 6º. Divisor mínimo de 108 meses para filiados até 07/1994 (Lei 8.213/1991, art. 135-A).' },
        { rotulo: 'Índices de correção', texto: 'IPC-r de 07/1994 a 06/1995, INPC de 07/1995 a 04/1996, IGP-DI de 05/1996 a 01/2004 e INPC de 02/2004 em diante (Lei 10.887/2004).' },
        { rotulo: 'Pedágio de 50%', texto: 'EC 103/2019, art. 17, parágrafo único: média multiplicada pelo fator previdenciário (Lei 8.213/1991, art. 29, §§ 7º a 9º).' },
      ] : []),
      { rotulo: 'Tempo especial', texto: 'Conversão em tempo comum só para o período até 13/11/2019 (EC 103/2019, art. 25, § 2º), pelos fatores do art. 70 do Decreto 3.048/1999 na redação anterior.' },
    ],
  };
}

const NOME_TIPO = { comum: 'Comum', especial_25: 'Especial (25 anos)', especial_20: 'Especial (20 anos)', especial_15: 'Especial (15 anos)', personalizado: 'Fator personalizado' };
/** dias → "X anos, Y meses e Z dias" (ano de 365 e mês de 30) */
export function fmtDias(d) {
  const a = Math.floor(d / ANO);
  const m = Math.min(11, Math.floor((d % ANO) / 30));
  const dd = d - a * ANO - m * 30;
  return `${a} ano${a === 1 ? '' : 's'}, ${m} ${m === 1 ? 'mês' : 'meses'} e ${dd} dia${dd === 1 ? '' : 's'}`;
}
const brMesTxt = (mes) => `${mes.slice(5, 7)}/${mes.slice(0, 4)}`;
const fmtIdade = (meses) => `${Math.floor(meses / 12)} anos${meses % 12 ? ` e ${meses % 12} meses` : ''}`;
