// OpenJus Cofre: popup. Configura o endereço do escritório e gera um código na mão (copia para a área de transferência).
const $ = (id) => document.getElementById(id);
const avisar = (t, erro = false) => { $('aviso').textContent = t; $('aviso').className = erro ? 'erro' : ''; };

async function listar() {
  $('lista').replaceChildren();
  const r = await chrome.runtime.sendMessage({ tipo: 'listar' });
  if (!r?.ok) return avisar(r?.erro || 'Sem resposta.', true);
  if (!r.dados.itens.length) return avisar('Nenhum autenticador liberado para você no cofre.');
  avisar('');
  for (const i of r.dados.itens) {
    const linha = document.createElement('div'); linha.className = 'item';
    const txt = document.createElement('div');
    const b = document.createElement('b'); b.textContent = i.nome;
    const s = document.createElement('small'); s.textContent = i.sistema || 'Autenticador';
    txt.append(b, s);
    const bt = document.createElement('button'); bt.textContent = 'Gerar';
    bt.addEventListener('click', async () => {
      const c = await chrome.runtime.sendMessage({ tipo: 'codigo', id: i.id });
      if (!c?.ok) return avisar(c?.erro || 'Sem resposta.', true);
      bt.replaceWith(Object.assign(document.createElement('span'), { className: 'codigo', textContent: c.dados.codigo }));
      try { await navigator.clipboard.writeText(c.dados.codigo); avisar(`Copiado. Vale mais ${c.dados.expira_em_s} s.`); } catch { avisar(`Vale mais ${c.dados.expira_em_s} s.`); }
    });
    linha.append(txt, bt); $('lista').append(linha);
  }
}

$('salvar').addEventListener('click', async () => {
  let url;
  try { url = new URL($('servidor').value.trim()); } catch { return avisar('Endereço inválido. Use o mesmo endereço do painel, com https://', true); }
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) return avisar('O endereço precisa começar com https://', true);
  // a extensão só fala com o servidor que a pessoa autorizar aqui
  const ok = await chrome.permissions.request({ origins: [`${url.origin}/*`] });
  if (!ok) return avisar('Sem a permissão, a extensão não consegue falar com o OpenJus.', true);
  await chrome.storage.local.set({ servidor: url.origin });
  await listar();
});

chrome.storage.local.get(['servidor']).then(({ servidor }) => { if (servidor) { $('servidor').value = servidor; void listar(); } });
