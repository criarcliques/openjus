// OpenJus Cofre: o service worker é o único que fala com o servidor do escritório.
// A extensão não guarda senha, semente nem certificado: usa a sessão já aberta no painel do OpenJus (cookie) e pede
// ao servidor só o código de 6 dígitos, que vale 30 segundos. Cada pedido fica registrado no cofre (quem, quando, de onde).
const pegar = (chaves) => chrome.storage.local.get(chaves);

async function chamar(caminho, corpo) {
  const { servidor } = await pegar(['servidor']);
  if (!servidor) throw new Error('Informe o endereço do OpenJus do escritório na extensão.');
  let r;
  try {
    r = await fetch(`${servidor}${caminho}`, {
      method: corpo === undefined ? 'GET' : 'POST',
      credentials: 'include',
      headers: corpo === undefined ? {} : { 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
  } catch { throw new Error('Não foi possível falar com o OpenJus. Confira o endereço e a internet.'); }
  const d = await r.json().catch(() => null);
  if (r.status === 401) throw new Error('Entre no painel do OpenJus neste navegador e tente de novo.');
  if (!r.ok) throw new Error(d?.erro || `O OpenJus respondeu ${r.status}.`);
  return d;
}

chrome.runtime.onMessage.addListener((msg, remetente, responder) => {
  (async () => {
    if (msg?.tipo === 'listar') return { itens: (await chamar('/api/cofre')).itens.filter((i) => i.tipo === 'totp') };
    if (msg?.tipo === 'codigo') {
      // o sistema registrado é o site onde o código vai ser usado (só o host, nunca o endereço completo)
      let sistema = 'extensão';
      try { sistema = new URL(remetente.tab?.url || msg.pagina || '').host || sistema; } catch { /* sem aba */ }
      return chamar(`/api/cofre/${Number(msg.id)}/codigo`, { sistema });
    }
    throw new Error('Pedido desconhecido.');
  })().then((dados) => responder({ ok: true, dados }), (e) => responder({ ok: false, erro: e.message }));
  return true; // resposta assíncrona
});
