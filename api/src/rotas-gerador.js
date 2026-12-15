// Rotas do gerador de documentos (kit do cliente). A lógica está em src/doc/gerador.js.
//   GET  /api/gerador/itens?cliente_id=&processo_id=   o que se aplica ao cliente, o que falta e o padrão do escritório
//   POST /api/gerador/previa                           um documento montado, sem gravar
//   POST /api/gerador/gerar                            cria as peças e os PDFs; com modo "assinatura", um envelope por documento
//   PUT  /api/gerador/padrao                           como o escritório costuma contratar (advogado)
import { falha, inteiro, opcao, booleano } from './http.js';
import { exigirJuridico, exigirAdvogado, excedeu } from './auth.js';
import { registrarAuditoria } from './auditoria.js';
import { rotasAssinaturas } from './assinaturas.js';
import { gerarKit, itensParaCliente, lerOpcoes, lerPadraoDoEscritorio, previa, salvarPadraoDoEscritorio } from './doc/gerador.js';

const idObrigatorio = (v, campo) => inteiro(v, { campo, min: 1, obrigatorio: true });

/** Um envelope de assinatura por documento, pela mesma rota de quem envia à mão (mesmas regras e trilha de eventos). */
async function enviarParaAssinatura(req, u, kit, { clienteId, processoId }) {
  const pedido = Object.create(req, { method: { value: 'POST' } });
  const signatario = { nome: kit.cliente.nome, email: kit.cliente.email || undefined, telefone: kit.cliente.telefone || undefined, cpf: kit.cliente.cpf || undefined, papel: 'Cliente' };
  for (const item of kit.itens) {
    try {
      const r = await rotasAssinaturas(pedido, '/api/assinaturas', { titulo: `${item.titulo} - ${kit.cliente.nome}`.slice(0, 200), documento_id: item.documento_id, cliente_id: clienteId, processo_id: processoId || undefined, signatarios: [signatario] }, u, new URLSearchParams());
      item.envelope_id = r[1].envelope.id;
      item.link_assinatura = r[1].links[0]?.url || null;
    } catch (e) {
      // o PDF já está nos documentos do cliente: o envelope pode ser criado depois, pela tela de assinaturas
      item.erro_assinatura = e.status && e.status < 500 ? e.message : 'Não foi possível criar o envelope de assinatura.';
    }
  }
}

export async function rotasGerador(req, caminho, corpo, u, params) {
  if (!caminho.startsWith('/api/gerador')) return null;
  const m = req.method;
  exigirJuridico(u);

  if (caminho === '/api/gerador/itens' && m === 'GET') {
    return [200, await itensParaCliente(u, { clienteId: idObrigatorio(params.get('cliente_id'), 'cliente'), processoId: inteiro(params.get('processo_id'), { campo: 'processo', min: 1 }) })];
  }

  if (caminho === '/api/gerador/previa' && m === 'POST') {
    const r = await previa(u, { clienteId: idObrigatorio(corpo.cliente_id, 'cliente'), processoId: inteiro(corpo.processo_id, { campo: 'processo', min: 1 }), tipo: String(corpo.tipo || ''), opcoes: corpo.opcoes });
    return [200, { blocos: r.doc.blocos, pendentes: r.pendentes }];
  }

  if (caminho === '/api/gerador/gerar' && m === 'POST') {
    if (excedeu(`kit:${u.conta_id}:${u.id}`, 12, 1)) falha(429, 'Muitos kits em sequência. Espere um minuto.');
    const clienteId = idObrigatorio(corpo.cliente_id, 'cliente');
    const processoId = inteiro(corpo.processo_id, { campo: 'processo', min: 1 });
    const modo = opcao(corpo.modo, ['pdf', 'assinatura'], { campo: 'modo', padrao: 'pdf' });
    // só advogado define o padrão do escritório; para os outros, a opção de lembrar é ignorada
    const lembrar = booleano(corpo.lembrar, false) && u.permissoes?.advogado === true;
    const kit = await gerarKit(u, { clienteId, processoId, tipos: corpo.itens, opcoes: corpo.opcoes, lembrar });
    if (modo === 'assinatura') await enviarParaAssinatura(req, u, kit, { clienteId, processoId });
    await registrarAuditoria({ usuario: u, acao: 'gerador.kit', entidade: 'cliente', entidadeId: clienteId, depois: { kit_id: kit.kit_id, modo, itens: kit.itens.map((i) => i.tipo), envelopes: kit.itens.filter((i) => i.envelope_id).length }, req });
    return [201, { kit_id: kit.kit_id, modo, itens: kit.itens, avisos: kit.avisos }];
  }

  if (caminho === '/api/gerador/padrao' && m === 'GET') return [200, { padrao: await lerPadraoDoEscritorio() }];
  if (caminho === '/api/gerador/padrao' && m === 'PUT') {
    exigirAdvogado(u);
    const opcoes = lerOpcoes(corpo, await lerPadraoDoEscritorio());
    await salvarPadraoDoEscritorio(u, opcoes);
    return [200, { padrao: await lerPadraoDoEscritorio() }];
  }
  return null;
}
