// Conversa com o OpenJus IA: POST /api/ia/chat devolve a resposta em fluxo (Server-Sent Events). EventSource não serve
// (só faz GET), então lemos o corpo com fetch. Parar = abortar o pedido: o servidor interrompe a IA e grava o que saiu.
export interface CartaoIa { tipo: 'lista'; titulo: string; destino: string | null; itens: Array<{ principal: string; detalhe?: string; marca?: string | null }> }
export interface PropostaIa { id: number; tipo: 'tarefa' | 'compromisso' | 'prazo'; estado: 'pendente' | 'confirmada' | 'descartada' | 'expirada'; titulo: string;
  linhas: Array<{ rotulo: string; valor: string }>; aviso?: string; criado_id?: number | null; destino?: string | null }
export type EventoIa =
  | { evento: 'inicio'; dados: { conversa_id: number; mensagem_usuario_id: number; provedor: string; modelo: string; local: boolean } }
  | { evento: 'titulo'; dados: { conversa_id: number; titulo: string } }
  | { evento: 'ferramenta_inicio'; dados: { id: string; nome: string; chip: string } }
  | { evento: 'ferramenta_fim'; dados: { id: string; nome: string; estado: 'ok' | 'erro'; resumo: string; cartao: CartaoIa | null } }
  | { evento: 'habilidade'; dados: { id: number; titulo: string } }
  | { evento: 'proposta'; dados: PropostaIa }
  | { evento: 'texto'; dados: { delta: string } }
  | { evento: 'uso'; dados: { tokens_entrada: number; tokens_saida: number } }
  | { evento: 'fim'; dados: { conversa_id: number; mensagem_id: number | null; estado: 'ok' | 'cancelada' | 'erro' } }
  | { evento: 'erro'; dados: { codigo: string; mensagem: string } };

export async function transmitir(corpo: { texto: string; conversa_id?: number | null }, aoEvento: (e: EventoIa) => void, sinal: AbortSignal): Promise<void> {
  let resposta: Response;
  try {
    resposta = await fetch('/api/ia/chat', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: sinal });
  } catch (e) {
    if (sinal.aborted) return;
    throw new Error('Sem conexão com o servidor.');
  }
  if (!resposta.ok || !resposta.body || !(resposta.headers.get('content-type') || '').includes('text/event-stream')) {
    const j = await resposta.json().catch(() => null) as { erro?: string } | null;
    throw new Error(j?.erro || 'Não foi possível falar com a IA agora.');
  }
  const leitor = resposta.body.getReader();
  const dec = new TextDecoder('utf-8');
  let resto = '';
  try {
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      resto += dec.decode(value, { stream: true });
      let i: number;
      while ((i = resto.indexOf('\n\n')) >= 0) {
        const bloco = resto.slice(0, i);
        resto = resto.slice(i + 2);
        const evento = /^event: (.+)$/m.exec(bloco)?.[1];
        const dados = /^data: (.+)$/m.exec(bloco)?.[1];
        if (!evento || !dados) continue; // ": ping"
        try { aoEvento({ evento, dados: JSON.parse(dados) } as EventoIa); } catch { /* bloco quebrado: ignora */ }
      }
    }
  } catch (e) {
    if (!sinal.aborted) throw new Error('A conexão caiu no meio da resposta.');
  }
}
