// Ficha do cliente: gerar procuração, contrato de honorários, declarações e recibo já preenchidos com o cadastro.
// O documento abre no editor de peças, com o que faltou preencher destacado.
import { useEffect, useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { ErroApi, pecasApi, type ModeloPeca } from '../lib/api';
import { Grupo } from '../ui/kit';

// os documentos do cliente, na ordem em que costumam ser pedidos; os modelos do escritório desses tipos entram depois
const PADRAO = ['padrao:procuracao', 'padrao:contrato-honorarios', 'padrao:declaracao-hipossuficiencia', 'padrao:declaracao-residencia', 'padrao:recibo-repasse', 'padrao:substabelecimento'];
const TIPOS_DE_DOCUMENTO = ['procuracao', 'contrato', 'outro'];

export function GerarDocumento({ clienteId }: { clienteId: number }) {
  const [modelos, setModelos] = useState<ModeloPeca[]>([]);
  const [gerando, setGerando] = useState<string | number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    pecasApi.modelos().then((r) => {
      const padrao = PADRAO.map((id) => r.modelos.find((m) => m.id === id)).filter((m): m is ModeloPeca => !!m);
      const doEscritorio = r.modelos.filter((m) => !m.padrao && TIPOS_DE_DOCUMENTO.includes(m.tipo || ''));
      setModelos([...doEscritorio, ...padrao]);
    }).catch(() => setModelos([]));
  }, []);

  async function gerar(m: ModeloPeca) {
    setGerando(m.id); setErro(null);
    try {
      const r = await pecasApi.criar({ modelo: m.id, cliente_id: clienteId, titulo: m.nome });
      window.dispatchEvent(new CustomEvent('rito:abrir-peca', { detail: r.peca.id }));
    } catch (e) { setErro(e instanceof ErroApi ? e.message : 'Não foi possível gerar o documento.'); setGerando(null); }
  }
  if (!modelos.length) return null;
  return (
    <Grupo icone={FilePlus2} titulo="Gerar documento">
      <div className="k-lista py-3">
        <div className="oj-gerar-doc">
          {modelos.map((m) => (
            <button key={String(m.id)} type="button" disabled={gerando !== null} onClick={() => void gerar(m)} title={m.descricao || m.nome}>
              {gerando === m.id ? 'Abrindo…' : m.nome}{!m.padrao && <span className="oj-tag">do escritório</span>}
            </button>
          ))}
        </div>
        <p className="mt-3 text-[12.5px] k-suave">Sai preenchido com o cadastro deste cliente e abre no editor. O que faltar fica destacado.</p>
        {erro && <div className="k-modal-erro mt-3">{erro}</div>}
      </div>
    </Grupo>
  );
}
