// Configurações → Documentos: como o escritório e os advogados aparecem nos documentos (variáveis escritorio_* e
// outorgados_*). O perfil é do responsável; os outorgados, de quem é advogado(a).
import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ErroApi, type SessaoRito } from '../lib/api';
import { docApi, ESTADO_CIVIL, UFS, type EstadoCivil, type Outorgado, type PerfilEscritorio, type Sexo } from '../lib/api-doc';
import { Campo } from '../ui/kit';

const msg = (e: unknown) => (e instanceof ErroApi ? e.message : 'Não foi possível salvar.');
const t = (v: string) => v.trim() || null;

export function EscritorioNosDocumentos({ sessao }: { sessao: SessaoRito }) {
  const ehDono = sessao.usuario.papel === 'dono';
  const podeOutorgado = sessao.permissoes.advogado;
  const [perfil, setPerfil] = useState<Record<keyof PerfilEscritorio, string> | null>(null);
  const [outorgados, setOutorgados] = useState<Outorgado[]>([]);
  const [novo, setNovo] = useState({ nome: '', oab: '', sexo: '', nacionalidade: '', estado_civil: '', endereco_profissional: '' });
  const [aviso, setAviso] = useState<{ tom: 'ok' | 'erro'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    void docApi.perfil().then((p) => setPerfil(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? ''])) as Record<keyof PerfilEscritorio, string>)).catch(() => setPerfil(null));
    void docApi.outorgados().then(setOutorgados).catch(() => setOutorgados([]));
  }, []);

  async function salvarPerfil(e: FormEvent) {
    e.preventDefault();
    if (!perfil) return;
    setOcupado(true); setAviso(null);
    try { await docApi.salvarPerfil(Object.fromEntries(Object.entries(perfil).map(([k, v]) => [k, t(v)]))); setAviso({ tom: 'ok', texto: 'Dados do escritório salvos.' }); }
    catch (err) { setAviso({ tom: 'erro', texto: msg(err) }); } finally { setOcupado(false); }
  }
  async function incluir(e: FormEvent) {
    e.preventDefault();
    setOcupado(true); setAviso(null);
    try {
      const o = await docApi.criarOutorgado({ nome: novo.nome.trim(), oab: novo.oab.trim(), sexo: (novo.sexo || null) as Sexo | null, nacionalidade: t(novo.nacionalidade),
        estado_civil: (novo.estado_civil || null) as EstadoCivil | null, endereco_profissional: t(novo.endereco_profissional) });
      setOutorgados((l) => [...l, o]); setNovo({ nome: '', oab: '', sexo: '', nacionalidade: '', estado_civil: '', endereco_profissional: '' });
    } catch (err) { setAviso({ tom: 'erro', texto: msg(err) }); } finally { setOcupado(false); }
  }
  async function alternar(o: Outorgado) {
    try { const n = await docApi.salvarOutorgado(o.id, { padrao: !o.padrao }); setOutorgados((l) => l.map((x) => (x.id === o.id ? n : x))); } catch (err) { setAviso({ tom: 'erro', texto: msg(err) }); }
  }
  async function apagar(o: Outorgado) {
    try { await docApi.apagarOutorgado(o.id); setOutorgados((l) => l.filter((x) => x.id !== o.id)); } catch (err) { setAviso({ tom: 'erro', texto: msg(err) }); }
  }
  const p = (k: keyof PerfilEscritorio) => ({ value: perfil?.[k] ?? '', disabled: !ehDono, onChange: (e: { target: { value: string } }) => setPerfil((a) => (a ? { ...a, [k]: e.target.value } : a)) });
  const n = (k: keyof typeof novo) => ({ value: novo[k], onChange: (e: { target: { value: string } }) => setNovo((a) => ({ ...a, [k]: e.target.value })) });

  return (
    <div className="space-y-6">
      {aviso && <div className="k-aviso" data-tom={aviso.tom === 'ok' ? 'ok' : 'urgente'} role="status">{aviso.texto}</div>}
      <form onSubmit={salvarPerfil} className="k-form">
        <h3 className="text-[15px] font-medium text-[var(--sl-tinta)]">Dados do escritório</h3>
        <p className="text-[13px] k-suave">Aparecem na procuração, no contrato e onde o modelo usar o nome, o endereço ou o e-mail do escritório.{!ehDono && ' Só o responsável pelo escritório altera.'}</p>
        <div className="k-form k-form-2">
          <Campo rotulo="Nome nos documentos"><input className="k-input" {...p('nome_exibicao')} placeholder={sessao.conta.nome} maxLength={160} /></Campo>
          <Campo rotulo="CNPJ (ou CPF, advogado individual)"><input className="k-input k-mono" {...p('documento')} maxLength={20} /></Campo>
          <Campo rotulo="OAB da sociedade"><input className="k-input" {...p('oab_sociedade')} maxLength={40} /></Campo>
          <Campo rotulo="E-mail"><input className="k-input" {...p('email')} maxLength={200} /></Campo>
          <Campo rotulo="Telefone"><input className="k-input" {...p('telefone')} maxLength={30} /></Campo>
          <Campo rotulo="Site"><input className="k-input" {...p('site')} maxLength={200} /></Campo>
          <Campo rotulo="CEP"><input className="k-input k-mono" {...p('cep')} placeholder="00000-000" maxLength={9} /></Campo>
          <Campo rotulo="Rua, avenida"><input className="k-input" {...p('logradouro')} maxLength={160} /></Campo>
          <Campo rotulo="Número"><input className="k-input" {...p('numero')} maxLength={20} /></Campo>
          <Campo rotulo="Complemento"><input className="k-input" {...p('complemento')} maxLength={80} /></Campo>
          <Campo rotulo="Bairro"><input className="k-input" {...p('bairro')} maxLength={80} /></Campo>
          <Campo rotulo="Cidade (sai em 'Recife, 14 de dezembro de 2026')"><input className="k-input" {...p('cidade')} maxLength={80} /></Campo>
          <Campo rotulo="UF"><select {...p('uf')}><option value="">—</option>{UFS.map((u) => <option key={u} value={u}>{u}</option>)}</select></Campo>
        </div>
        {ehDono && <div className="flex justify-end"><button type="submit" className="sl-btn-escuro" disabled={ocupado || !perfil}>Salvar</button></div>}
      </form>

      <div className="k-form">
        <h3 className="text-[15px] font-medium text-[var(--sl-tinta)]">Advogados nos documentos</h3>
        <p className="text-[13px] k-suave">Quem entra como outorgado na procuração e contratado no contrato. Sem ninguém aqui, entra quem está criando o documento.</p>
        {outorgados.length > 0 && (
          <ul className="oj-lista">
            {outorgados.map((o) => (
              <li key={o.id} className="oj-linha">
                <span className="min-w-0"><b>{o.nome}</b><small>OAB {o.oab}{o.nacionalidade ? ` · ${o.nacionalidade}` : ''}{o.estado_civil ? ` · ${ESTADO_CIVIL[o.estado_civil].toLowerCase()}` : ''}{o.endereco_profissional ? ` · ${o.endereco_profissional}` : ''}</small></span>
                {podeOutorgado && (<>
                  <label className="flex items-center gap-2 text-[12.5px] k-suave whitespace-nowrap"><input type="checkbox" checked={o.padrao} onChange={() => void alternar(o)} /> entra por padrão</label>
                  <button type="button" className="sl-icone-btn" onClick={() => void apagar(o)} aria-label={`Tirar ${o.nome}`}><Trash2 className="w-4 h-4" /></button>
                </>)}
              </li>
            ))}
          </ul>
        )}
        {podeOutorgado && (
          <form onSubmit={incluir} className="k-form">
            <div className="k-form k-form-2">
              <Campo rotulo="Nome completo"><input className="k-input" {...n('nome')} maxLength={160} required /></Campo>
              <Campo rotulo="OAB (número/UF)"><input className="k-input" {...n('oab')} placeholder="00.000/PE" maxLength={30} required /></Campo>
              <Campo rotulo="Sexo (advogado/advogada)"><select {...n('sexo')}><option value="">Não informado</option><option value="F">Feminino</option><option value="M">Masculino</option></select></Campo>
              <Campo rotulo="Estado civil"><select {...n('estado_civil')}><option value="">Não informado</option>{Object.entries(ESTADO_CIVIL).map(([id, r]) => <option key={id} value={id}>{r}</option>)}</select></Campo>
              <Campo rotulo="Nacionalidade"><input className="k-input" {...n('nacionalidade')} placeholder="brasileiro(a)" maxLength={60} /></Campo>
              <Campo rotulo="Endereço profissional (se diferente do escritório)"><input className="k-input" {...n('endereco_profissional')} maxLength={300} /></Campo>
            </div>
            <div className="flex justify-end"><button type="submit" className="sl-btn-claro border border-[var(--sl-linha)]" disabled={ocupado}><Plus className="w-3.5 h-3.5" /> Incluir advogado</button></div>
          </form>
        )}
      </div>
    </div>
  );
}
