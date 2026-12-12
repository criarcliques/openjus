// OpenJus Cofre: roda nas páginas dos tribunais (*.jus.br). Quando encontra o campo do código de verificação, põe ao
// lado um botão "Código do OpenJus". Nada é preenchido sozinho e nada é enviado sem o clique da pessoa.
(() => {
  const MARCA = 'data-openjus-cofre';
  const PARECE_2FA = /(c[oó]digo|token|otp|totp|2fa|autentica|verifica|segundo\s*fator|two.?factor)/i;

  function ehCampoDeCodigo(el) {
    if (!(el instanceof HTMLInputElement) || el.hasAttribute(MARCA)) return false;
    if (!['text', 'tel', 'number', 'password', ''].includes(el.type)) return false;
    if (el.disabled || el.readOnly || el.offsetParent === null) return false;
    if (el.autocomplete === 'one-time-code') return true;
    const max = Number(el.maxLength);
    const pistas = [el.name, el.id, el.placeholder, el.getAttribute('aria-label'), el.labels?.[0]?.textContent].filter(Boolean).join(' ');
    // precisa parecer campo de código E a página falar de verificação: evita mexer em campo de CPF, senha ou busca
    return PARECE_2FA.test(pistas) && (max === 6 || max === 8 || /otp|totp|2fa|token/i.test(pistas)) && PARECE_2FA.test(document.body.innerText.slice(0, 4000));
  }

  function preencher(campo, codigo) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(campo, codigo);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.dispatchEvent(new Event('change', { bubbles: true }));
    campo.focus();
  }

  function escolher(itens) {
    if (itens.length === 1) return itens[0];
    const lista = itens.map((i, n) => `${n + 1}. ${i.nome}${i.sistema ? ` (${i.sistema})` : ''}`).join('\n');
    const n = Number(window.prompt(`Qual autenticador usar?\n${lista}`, '1'));
    return itens[n - 1] || null;
  }

  function anexar(campo) {
    campo.setAttribute(MARCA, '1');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = 'Código do OpenJus';
    b.setAttribute('aria-label', 'Preencher o código de verificação com o cofre do OpenJus');
    b.style.cssText = 'margin:6px 0 0 0;padding:8px 12px;border:0;border-radius:8px;background:#F5AD28;color:#171C23;font:600 13px/1.2 system-ui,sans-serif;cursor:pointer;display:block';
    const aviso = document.createElement('span');
    aviso.setAttribute('role', 'status');
    aviso.style.cssText = 'display:block;margin-top:4px;font:12px/1.4 system-ui,sans-serif;color:#606974';
    b.addEventListener('click', async () => {
      b.disabled = true; aviso.textContent = 'Pedindo o código…';
      try {
        const l = await chrome.runtime.sendMessage({ tipo: 'listar' });
        if (!l?.ok) throw new Error(l?.erro || 'Sem resposta da extensão.');
        if (!l.dados.itens.length) throw new Error('Nenhum autenticador liberado para você no cofre.');
        const item = escolher(l.dados.itens);
        if (!item) { aviso.textContent = ''; return; }
        const r = await chrome.runtime.sendMessage({ tipo: 'codigo', id: item.id, pagina: location.href });
        if (!r?.ok) throw new Error(r?.erro || 'Sem resposta da extensão.');
        preencher(campo, r.dados.codigo);
        aviso.textContent = `Código de "${item.nome}" preenchido. Vale mais ${r.dados.expira_em_s} s. Confira e confirme você mesmo.`;
      } catch (e) { aviso.textContent = e.message; }
      finally { b.disabled = false; }
    });
    campo.insertAdjacentElement('afterend', aviso);
    campo.insertAdjacentElement('afterend', b);
  }

  const varrer = () => document.querySelectorAll('input').forEach((el) => { if (ehCampoDeCodigo(el)) anexar(el); });
  varrer();
  new MutationObserver(() => varrer()).observe(document.documentElement, { childList: true, subtree: true });
})();
