// OpenJus: landing page. Sem dependências.
(() => {
  // ---------- menu e topo ----------
  const botao = document.getElementById('menu-botao');
  const menu = document.getElementById('menu');
  botao.addEventListener('click', () => {
    const aberto = menu.classList.toggle('aberto');
    botao.setAttribute('aria-expanded', String(aberto));
  });
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) { menu.classList.remove('aberto'); botao.setAttribute('aria-expanded', 'false'); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.classList.contains('aberto')) { menu.classList.remove('aberto'); botao.setAttribute('aria-expanded', 'false'); botao.focus(); } });
  const topo = document.getElementById('topo');
  const aoRolar = () => topo.classList.toggle('rolou', window.scrollY > 8);
  window.addEventListener('scroll', aoRolar, { passive: true }); aoRolar();

  // ---------- catálogo ----------
  // estado: pronto = implementado nesta versão do código; andamento = parte pronta; previsto = ainda não começou
  const P = 'pronto', A = 'andamento', V = 'previsto';
  const CATALOGO = [
    ['Processos', 'Captura de intimações do DJEN pela OAB, com leitura e prazo', P],
    ['Processos', 'Monitoramento de processos pelo número CNJ (DataJud)', P],
    ['Processos', 'Calculadora e agenda de prazos, com feriados e recesso', P],
    ['Processos', 'Peticionamento a partir do prazo', A],
    ['Gestão', 'Clientes e casos, com CPF/CNPJ validados e importação em lote', P],
    ['Gestão', 'Agenda de audiências, perícias e atendimentos, com lembrete', P],
    ['Gestão', 'Quadro de tarefas (kanban) com responsável', P],
    ['Gestão', 'Controle de horas com cronômetro', P],
    ['Gestão', 'App instalável no celular; notificações push', A],
    ['Gestão', 'Sincronização da agenda com Google e Outlook', V],
    ['Gestão', 'Cadastro do cliente por foto do documento', V],
    ['Financeiro', 'Honorários, parcelas, êxito, despesas e contas a receber', P],
    ['Financeiro', 'Cobrança por Pix e boleto, com lembrete e baixa', V],
    ['Financeiro', 'Previsão de caixa', V],
    ['Documentos', 'Cofre de documentos por cliente e processo, com modelos', P],
    ['Documentos', 'Assinatura eletrônica com registro de evidências', P],
    ['Atendimento', 'WhatsApp integrado, caixa compartilhada e respostas rápidas', P],
    ['Atendimento', 'Assistente de triagem no WhatsApp', P],
    ['Atendimento', 'Link de acompanhamento do processo, sem juridiquês', P],
    ['Atendimento', 'Atualização automática ao cliente', A],
    ['Atendimento', 'Funil de captação', A],
    ['Atendimento', 'Áudio do cliente transcrito', V],
    ['IA e automação', 'Publicação vira prazo e tarefa automaticamente', P],
    ['IA e automação', 'Editor de peças com IA e citações conferidas', P],
    ['IA e automação', 'Perguntar aos autos', P],
    ['IA e automação', 'Tradução do juridiquês', P],
    ['IA e automação', 'Fluxos automáticos configuráveis', V],
    ['IA e automação', 'Assistente de voz', V],
    ['Segurança', 'Permissões por cargo e trilha de auditoria', P],
    ['Segurança', 'Cofre de certificado digital e códigos de acesso (2FA)', P],
    ['Segurança', 'Extensão do navegador que preenche o 2FA do tribunal', A],
    ['Jurídico', 'Jurimetria da carteira', P],
    ['Jurídico', 'Cálculos judiciais', V],
    ['Marketing', 'Site do escritório pronto, dentro das regras da OAB', P],
    ['Marketing', 'Gerador de posts, com revisão ética', V],
    ['Marketing', 'Cartão de visita digital', V],
    ['Experiência', 'Bom dia do escritório: o resumo do dia no WhatsApp', V],
    ['Experiência', 'Retrospectiva do ano', V],
    ['Crédito', 'Diagnóstico gratuito de potencial de limite pela carteira', V],
  ];
  const ROTULO = { pronto: 'Nesta versão', andamento: 'Em desenvolvimento', previsto: 'Previsto' };
  const lista = document.getElementById('cat');
  const chips = document.getElementById('cat-chips');
  const busca = document.getElementById('cat-busca');
  const contagem = document.getElementById('cat-contagem');
  let modulo = 'Todos';
  const semAcento = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  for (const m of ['Todos', ...new Set(CATALOGO.map((c) => c[0]))]) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip'; b.textContent = m; b.setAttribute('aria-pressed', String(m === modulo));
    b.addEventListener('click', () => { modulo = m; chips.querySelectorAll('.chip').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); desenhar(); });
    chips.append(b);
  }
  function desenhar() {
    const termo = semAcento(busca.value.trim());
    const itens = CATALOGO.filter(([m, n]) => (modulo === 'Todos' || m === modulo) && (!termo || semAcento(`${m} ${n}`).includes(termo)));
    lista.replaceChildren(...itens.map(([m, n, e]) => {
      const li = document.createElement('li');
      const a = Object.assign(document.createElement('span'), { className: 'modulo', textContent: m });
      const b = Object.assign(document.createElement('span'), { className: 'nome', textContent: n });
      const c = Object.assign(document.createElement('span'), { className: 'estado', textContent: ROTULO[e] });
      c.dataset.e = e; li.append(a, b, c); return li;
    }));
    if (!itens.length) lista.append(Object.assign(document.createElement('li'), { className: 'cat-vazio', textContent: 'Nenhuma funcionalidade com esse termo.' }));
    const prontos = itens.filter((i) => i[2] === P).length;
    contagem.textContent = `${itens.length} de ${CATALOGO.length} funcionalidades · ${prontos} nesta versão`;
  }
  busca.addEventListener('input', desenhar);
  desenhar();

  // ---------- simulador educativo ----------
  const valor = document.getElementById('sim-valor');
  const saida = document.getElementById('sim-saida');
  const reais = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
  function simular() {
    const n = Math.min(Number(valor.value.replace(/\D/g, '')) || 0, 999999999);
    const fase = Number(document.querySelector('input[name="fase"]:checked').value);
    saida.textContent = `até ${reais(Math.round(n * fase))}`;
  }
  valor.addEventListener('input', () => {
    const n = valor.value.replace(/\D/g, '').slice(0, 9);
    valor.value = n ? Number(n).toLocaleString('pt-BR') : '';
    simular();
  });
  document.querySelectorAll('input[name="fase"]').forEach((r) => r.addEventListener('change', simular));
  simular();

  // ---------- formulário de interesse ----------
  // Só envia quando a landing está ligada a um OpenJus (config.js). Sem isso, diz a verdade: o cadastro não está aberto.
  const cfg = window.OPENJUS_CONFIG || {};
  const ligado = !!(cfg.api && cfg.conta && cfg.politica);
  const form = document.getElementById('form-acesso');
  const estado = document.getElementById('f-estado');
  const enviar = document.getElementById('f-enviar');
  const dizer = (t, tom) => { estado.textContent = t; if (tom) estado.dataset.tom = tom; else delete estado.dataset.tom; };
  if (!ligado) dizer('O cadastro ainda não está aberto. Este formulário não envia nem guarda os seus dados.');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form));
    const nome = String(d.nome || '').trim();
    const email = String(d.email || '').trim();
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
    document.getElementById('f-nome').setAttribute('aria-invalid', String(!nome));
    document.getElementById('f-email').setAttribute('aria-invalid', String(!emailOk));
    if (!nome) { dizer('Informe o seu nome.', 'erro'); document.getElementById('f-nome').focus(); return; }
    if (!emailOk) { dizer('Informe um e-mail válido, como nome@escritorio.com.br.', 'erro'); document.getElementById('f-email').focus(); return; }
    if (!document.getElementById('f-aceite').checked) { dizer('Marque a concordância para podermos entrar em contato.', 'erro'); return; }
    if (!ligado) { dizer('O cadastro ainda não está aberto. Nada foi enviado nem guardado.', 'erro'); return; }
    enviar.disabled = true; dizer('Enviando…');
    try {
      const r = await fetch(`${cfg.api}/api/publico/contato/${cfg.conta}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nome, email, mensagem: `Interesse em acesso ao OpenJus. OAB: ${d.oab || 'não informada'}. Porte: ${d.porte}.`, consentimento: true, politica_versao: cfg.politica, site: d.site || '' }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error(j?.erro || 'Não foi possível enviar agora. Tente de novo em instantes.');
      form.reset(); dizer('Recebemos o seu interesse. Avisaremos pelo e-mail informado.', 'ok');
    } catch (err) { dizer(err.message || 'Não foi possível enviar agora. Tente de novo em instantes.', 'erro'); }
    finally { enviar.disabled = false; }
  });

  // ---------- entrada editorial ----------
  const alvos = document.querySelectorAll('.cena, .fluxo, .simulador, .form, .faq');
  alvos.forEach((el) => { if (!el.classList.contains('fluxo')) el.classList.add('revela'); });
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('visto'); io.unobserve(x.target); } }), { threshold: 0.15 });
    alvos.forEach((el) => io.observe(el));
  } else alvos.forEach((el) => el.classList.add('visto'));
  // rede de segurança: se o observador não disparar (página embutida, impressão), nada fica escondido
  setTimeout(() => alvos.forEach((el) => el.classList.add('visto')), 4000);
  window.addEventListener('beforeprint', () => alvos.forEach((el) => el.classList.add('visto')));
})();
