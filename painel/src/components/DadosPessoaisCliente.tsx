// Ficha do cliente: dados pessoais que entram na qualificação dos documentos (estado civil, profissão, RG, nascimento,
// filiação, endereço por partes, representante legal). Quem pode editar o cliente pode editar aqui.
import { useEffect, useState, type FormEvent } from 'react';
import { IdCard, Pencil } from 'lucide-react';
import { ErroApi } from '../lib/api';
import { docApi, ESTADO_CIVIL, UFS, type DadosCliente, type EstadoCivil, type Sexo } from '../lib/api-doc';
import { formatarCpfCnpj } from '../lib/format';
import { Campo, dataBr, Grupo, Modal } from '../ui/kit';

const QUALIDADE: Record<string, string> = { mae: 'Mãe', pai: 'Pai', tutor: 'Tutor(a)', curador: 'Curador(a)', outro: 'Outro representante' };
const enderecoDe = (d: DadosCliente) => [d.logradouro, d.numero && `nº ${d.numero}`, d.complemento, d.bairro, [d.cidade, d.uf].filter(Boolean).join('/'), d.cep && `CEP ${d.cep}`].filter(Boolean).join(', ');

export function DadosPessoaisCliente({ clienteId, pessoaJuridica, podeEditar }: { clienteId: number; pessoaJuridica: boolean; podeEditar: boolean }) {
  const [dados, setDados] = useState<DadosCliente | null>(null);
  const [editando, setEditando] = useState(false);
  useEffect(() => { setDados(null); void docApi.dadosCliente(clienteId).then(setDados).catch(() => setDados(null)); }, [clienteId]);
  if (!dados) return null;
  const linhas: Array<[string, string | null]> = pessoaJuridica ? [['Endereço da sede', enderecoDe(dados) || null]] : [
    ['Nascimento', dados.data_nascimento ? dataBr(dados.data_nascimento) : null],
    ['Sexo', dados.sexo === 'F' ? 'Feminino' : dados.sexo === 'M' ? 'Masculino' : null],
    ['Nacionalidade', dados.nacionalidade], ['Estado civil', dados.estado_civil ? ESTADO_CIVIL[dados.estado_civil] : null], ['Profissão', dados.profissao],
    ['RG', dados.rg ? [dados.rg, dados.rg_orgao].filter(Boolean).join(' ') : null], ['NIT / PIS', dados.nit],
    ['Mãe', dados.nome_mae], ['Pai', dados.nome_pai], ['Endereço', enderecoDe(dados) || null],
  ];
  if (dados.representante) linhas.push([`Representante (${QUALIDADE[dados.representante.qualidade]?.toLowerCase() || 'legal'})`, [dados.representante.nome, dados.representante.cpf && formatarCpfCnpj(dados.representante.cpf)].filter(Boolean).join(' · ')]);
  const preenchidas = linhas.filter(([, v]) => v);
  return (
    <Grupo icone={IdCard} titulo="Dados pessoais"
      extra={podeEditar ? <button type="button" className="sl-btn-claro" onClick={() => setEditando(true)}><Pencil className="w-3.5 h-3.5" /> {preenchidas.length ? 'Editar' : 'Preencher'}</button> : undefined}>
      <div className="k-lista py-4">
        {preenchidas.length ? (
          <>
            <dl className="k-dados">{preenchidas.map(([rotulo, valor]) => (<span key={rotulo} className="contents"><dt>{rotulo}</dt><dd>{valor}</dd></span>))}</dl>
            {!pessoaJuridica && !dados.sexo && <p className="mt-3 text-[12.5px] k-suave">Sem o sexo informado, os documentos saem com "inscrito(a)", "domiciliado(a)".</p>}
          </>
        ) : (
          <p className="text-[13px] k-suave">Estado civil, profissão, RG e endereço entram sozinhos na qualificação da procuração, do contrato e das petições. Preencha uma vez e os documentos deste cliente já saem prontos.</p>
        )}
      </div>
      {editando && <FormDados dados={dados} pessoaJuridica={pessoaJuridica} onFechar={() => setEditando(false)} onSalvo={(d) => { setDados(d); setEditando(false); }} />}
    </Grupo>
  );
}

function FormDados({ dados, pessoaJuridica, onFechar, onSalvo }: { dados: DadosCliente; pessoaJuridica: boolean; onFechar: () => void; onSalvo: (d: DadosCliente) => void }) {
  const [f, setF] = useState(() => ({
    sexo: dados.sexo || '', nacionalidade: dados.nacionalidade || '', estado_civil: dados.estado_civil || '', profissao: dados.profissao || '', data_nascimento: dados.data_nascimento || '',
    nome_mae: dados.nome_mae || '', nome_pai: dados.nome_pai || '', rg: dados.rg || '', rg_orgao: dados.rg_orgao || '', rg_emissao: dados.rg_emissao || '', nit: dados.nit || '',
    cep: dados.cep || '', logradouro: dados.logradouro || '', numero: dados.numero || '', complemento: dados.complemento || '', bairro: dados.bairro || '', cidade: dados.cidade || '', uf: dados.uf || '',
    rep_nome: dados.representante?.nome || '', rep_cpf: dados.representante?.cpf ? formatarCpfCnpj(dados.representante.cpf) : '', rep_qualidade: dados.representante?.qualidade || 'mae',
  }));
  const [comRep, setComRep] = useState(!!dados.representante);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const campo = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF((a) => ({ ...a, [k]: e.target.value })) });
  const t = (v: string) => v.trim() || null;

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro(null);
    if (comRep && !f.rep_nome.trim()) return setErro('Informe o nome do representante.');
    setSalvando(true);
    try {
      const endereco = { cep: t(f.cep), logradouro: t(f.logradouro), numero: t(f.numero), complemento: t(f.complemento), bairro: t(f.bairro), cidade: t(f.cidade), uf: t(f.uf) };
      onSalvo(await docApi.salvarDadosCliente(dados.cliente_id, pessoaJuridica ? endereco : {
        sexo: (f.sexo || null) as Sexo | null, nacionalidade: t(f.nacionalidade), estado_civil: (f.estado_civil || null) as EstadoCivil | null, profissao: t(f.profissao),
        data_nascimento: f.data_nascimento || null, nome_mae: t(f.nome_mae), nome_pai: t(f.nome_pai), rg: t(f.rg), rg_orgao: t(f.rg_orgao), rg_emissao: f.rg_emissao || null, nit: t(f.nit), ...endereco,
        representante: comRep ? { nome: f.rep_nome.trim(), cpf: t(f.rep_cpf), qualidade: f.rep_qualidade as 'mae' } : null,
      }));
    } catch (err) { setErro(err instanceof ErroApi ? err.message : 'Não foi possível salvar.'); } finally { setSalvando(false); }
  }

  return (
    <Modal titulo="Dados pessoais" sub="Entram na qualificação dos documentos deste cliente." onFechar={onFechar} largura={680}>
      <form onSubmit={salvar} className="k-form">
        {!pessoaJuridica && (<>
          <div className="k-form k-form-2">
            <Campo rotulo="Data de nascimento"><input className="k-input" type="date" {...campo('data_nascimento')} autoFocus /></Campo>
            <Campo rotulo="Sexo (para a concordância: nascido/nascida)"><select {...campo('sexo')}><option value="">Não informado</option><option value="F">Feminino</option><option value="M">Masculino</option></select></Campo>
            <Campo rotulo="Nacionalidade"><input className="k-input" {...campo('nacionalidade')} placeholder="brasileiro(a)" maxLength={60} /></Campo>
            <Campo rotulo="Estado civil"><select {...campo('estado_civil')}><option value="">Não informado</option>{Object.entries(ESTADO_CIVIL).map(([id, r]) => <option key={id} value={id}>{r}</option>)}</select></Campo>
            <Campo rotulo="Profissão"><input className="k-input" {...campo('profissao')} maxLength={100} /></Campo>
            <Campo rotulo="NIT / PIS / PASEP"><input className="k-input k-mono" {...campo('nit')} maxLength={20} /></Campo>
            <Campo rotulo="RG"><input className="k-input k-mono" {...campo('rg')} maxLength={30} /></Campo>
            <Campo rotulo="Órgão emissor"><input className="k-input" {...campo('rg_orgao')} placeholder="SSP/PE" maxLength={30} /></Campo>
            <Campo rotulo="Nome da mãe"><input className="k-input" {...campo('nome_mae')} maxLength={160} /></Campo>
            <Campo rotulo="Nome do pai"><input className="k-input" {...campo('nome_pai')} maxLength={160} /></Campo>
          </div>
        </>)}
        <div className="k-form k-form-2">
          <Campo rotulo="CEP"><input className="k-input k-mono" {...campo('cep')} placeholder="00000-000" maxLength={9} /></Campo>
          <Campo rotulo="Rua, avenida"><input className="k-input" {...campo('logradouro')} maxLength={160} /></Campo>
          <Campo rotulo="Número"><input className="k-input" {...campo('numero')} maxLength={20} /></Campo>
          <Campo rotulo="Complemento"><input className="k-input" {...campo('complemento')} maxLength={80} /></Campo>
          <Campo rotulo="Bairro"><input className="k-input" {...campo('bairro')} maxLength={80} /></Campo>
          <Campo rotulo="Cidade"><input className="k-input" {...campo('cidade')} maxLength={80} /></Campo>
          <Campo rotulo="UF"><select {...campo('uf')}><option value="">—</option>{UFS.map((u) => <option key={u} value={u}>{u}</option>)}</select></Campo>
        </div>
        {!pessoaJuridica && (<>
          <label className="flex items-center gap-2 text-[13.5px]"><input type="checkbox" checked={comRep} onChange={(e) => setComRep(e.target.checked)} /> Tem representante legal (menor, incapaz ou curatelado)</label>
          {comRep && (
            <div className="k-form k-form-2">
              <Campo rotulo="Nome do representante"><input className="k-input" {...campo('rep_nome')} maxLength={160} /></Campo>
              <Campo rotulo="CPF do representante"><input className="k-input k-mono" {...campo('rep_cpf')} /></Campo>
              <Campo rotulo="É"><select {...campo('rep_qualidade')}>{Object.entries(QUALIDADE).map(([id, r]) => <option key={id} value={id}>{r}</option>)}</select></Campo>
            </div>
          )}
        </>)}
        {erro && <div className="k-modal-erro">{erro}</div>}
        <div className="k-modal-rodape">
          <button type="button" className="sl-btn-claro border border-[var(--sl-linha)]" onClick={onFechar}>Cancelar</button>
          <button type="submit" className="sl-btn-escuro" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
      </form>
    </Modal>
  );
}
