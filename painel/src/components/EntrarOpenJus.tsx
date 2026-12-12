// Tela de entrada do OpenJus (/login), com recuperação de senha por e-mail (/redefinir-senha#token).
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { CircleHelp, Eye, EyeOff, Infinity as Infinito, LockKeyhole, Mail, MailCheck, X } from 'lucide-react';
import { authApi, ErroApi, type SessaoRito } from '../lib/api';
import './entrar-openjus.css';

interface IEntrarOpenJusProps {
  onAutenticado: (sessao: SessaoRito) => void;
  hasRecuperacaoPorEmail: boolean;
}

type TFolha = 'login' | 'recuperar' | 'confirmacao' | 'redefinir' | 'redefinida';

const EMAIL_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TITULOS: Record<TFolha, string> = {
  login: 'Entrar', recuperar: 'Recuperar acesso', confirmacao: 'Recuperação', redefinir: 'Nova senha', redefinida: 'Senha alterada',
};

function problemaDoEmail(valor: string): string | null {
  const limpo = valor.trim();
  if (!limpo) return 'Informe seu e-mail.';
  return EMAIL_VALIDO.test(limpo) ? null : 'Confira o endereço de e-mail.';
}

function problemaDaSenhaNova(senha: string, repetida: string): string | null {
  if (senha.length < 8) return 'A senha precisa ter pelo menos 8 caracteres.';
  if (!/[a-zA-Z]/.test(senha) || !/\d/.test(senha)) return 'Use letras e números na senha.';
  return senha === repetida ? null : 'As senhas não são iguais.';
}

function mensagemDeErro(erro: unknown, padrao: string): string {
  return erro instanceof ErroApi ? erro.message : padrao;
}

function tokenDaUrl(): string | null {
  if (window.location.pathname !== '/redefinir-senha') return null;
  const token = window.location.hash.slice(1);
  return /^[A-Za-z0-9_-]{20,100}$/.test(token) ? token : '';
}

export function EntrarOpenJus({ onAutenticado, hasRecuperacaoPorEmail }: IEntrarOpenJusProps) {
  const [tokenRedefinicao] = useState(tokenDaUrl);
  const [folha, setFolha] = useState<TFolha>(tokenRedefinicao === null ? 'login' : 'redefinir');
  const [email, setEmail] = useState('');
  const [isCarregando, setIsCarregando] = useState(false);
  const ajudaRef = useRef<HTMLDialogElement>(null);

  useEffect(() => { document.title = `${TITULOS[folha]} · OpenJus`; }, [folha]);
  useEffect(() => {
    if (document.getElementById('oj-fontes')) return;
    const fontes = document.createElement('link');
    fontes.id = 'oj-fontes';
    fontes.rel = 'stylesheet';
    fontes.href = 'https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&family=DM+Mono&display=swap';
    document.head.append(fontes);
  }, []);

  function irPara(proxima: TFolha) {
    if (proxima === 'login' && window.location.pathname !== '/login') window.history.replaceState(null, '', '/login');
    setFolha(proxima);
    window.scrollTo(0, 0);
  }

  function abrirRecuperacao() {
    if (hasRecuperacaoPorEmail) irPara('recuperar');
    else ajudaRef.current?.showModal();
  }

  return (
    <div className="oj-login">
      <main className="oj-pagina">
        <section className="oj-acesso" aria-label="Acesso ao OpenJus">
          <header>
            <img className="oj-marca" alt="OpenJus" src="/oj-entrar/marca.webp" width={724} height={179} />
            <button type="button" className="oj-ajuda oj-texto" onClick={() => ajudaRef.current?.showModal()}>
              <CircleHelp aria-hidden="true" /> Ajuda
            </button>
          </header>

          <div className="oj-centro">
            {folha === 'login' && (
              <FolhaLogin email={email} onEmail={setEmail} isCarregando={isCarregando} onCarregando={setIsCarregando}
                onAutenticado={onAutenticado} onEsqueci={abrirRecuperacao} />
            )}
            {folha === 'recuperar' && (
              <FolhaRecuperar email={email} onEmail={setEmail} isCarregando={isCarregando} onCarregando={setIsCarregando}
                onEnviado={() => irPara('confirmacao')} onVoltar={() => irPara('login')} />
            )}
            {folha === 'confirmacao' && (
              <Folha titulo="Confira seu e-mail" icone={<MailCheck aria-hidden="true" />}
                intro="Se houver uma conta com esse e-mail, você receberá um link para criar uma senha nova. Ele vale por 1 hora. Confira também a pasta de spam.">
                <button type="button" className="oj-acao oj-principal" onClick={() => irPara('login')}>Voltar ao login</button>
              </Folha>
            )}
            {folha === 'redefinir' && (
              <FolhaRedefinir token={tokenRedefinicao || ''} isCarregando={isCarregando} onCarregando={setIsCarregando}
                onRedefinida={() => irPara('redefinida')} onPedirNovo={() => irPara(hasRecuperacaoPorEmail ? 'recuperar' : 'login')} />
            )}
            {folha === 'redefinida' && (
              <Folha titulo="Senha alterada" icone={<LockKeyhole aria-hidden="true" />}
                intro="Pronto. Por segurança, encerramos as sessões abertas em outros aparelhos. Entre com a senha nova.">
                <button type="button" className="oj-acao oj-principal" onClick={() => irPara('login')}>Ir para o login</button>
              </Folha>
            )}
          </div>

          <footer>
            <span><Infinito aria-hidden="true" /> Grátis para sempre</span>
            <span className="oj-cidade">Recife, PE</span>
          </footer>
        </section>

        <aside className="oj-gravura" aria-label="Menos gestão. Mais advocacia.">
          <img className="oj-arcada" width={1536} height={1536} src="/oj-entrar/arcada.webp" fetchPriority="high"
            alt="Advogada diante do rio Capibaribe, sob o arco de uma varanda no Recife." />
          <div className="oj-lema" aria-hidden="true"><div>Menos gestão.</div><div>Mais advocacia<span>.</span></div></div>
        </aside>
      </main>

      <DialogoAjuda ajudaRef={ajudaRef} hasRecuperacaoPorEmail={hasRecuperacaoPorEmail}
        onRecuperar={() => { ajudaRef.current?.close(); irPara('recuperar'); }} />
    </div>
  );
}

// ---------- folhas ----------
interface IFolhaProps {
  titulo: string;
  intro: string;
  icone?: ReactNode;
  onVoltar?: () => void;
  children: ReactNode;
}

function Folha({ titulo, intro, icone, onVoltar, children }: IFolhaProps) {
  const tituloRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { tituloRef.current?.focus({ preventScroll: true }); }, []);
  return (
    <section className="oj-folha" aria-labelledby="oj-titulo">
      {onVoltar && <button type="button" className="oj-retorno oj-texto" onClick={onVoltar}>Voltar ao login</button>}
      {icone && <div className="oj-selo">{icone}</div>}
      <h1 id="oj-titulo" ref={tituloRef} tabIndex={-1}>{titulo}<span>.</span></h1>
      <p className="oj-intro">{intro}</p>
      {children}
    </section>
  );
}

interface IFolhaLoginProps {
  email: string;
  onEmail: (valor: string) => void;
  isCarregando: boolean;
  onCarregando: (valor: boolean) => void;
  onAutenticado: (sessao: SessaoRito) => void;
  onEsqueci: () => void;
}

function FolhaLogin({ email, onEmail, isCarregando, onCarregando, onAutenticado, onEsqueci }: IFolhaLoginProps) {
  const [senha, setSenha] = useState('');
  const [erroEmail, setErroEmail] = useState<string | null>(null);
  const [erroSenha, setErroSenha] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const senhaRef = useRef<HTMLInputElement>(null);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (isCarregando) return;
    setAviso(null);
    const problemaEmail = problemaDoEmail(email);
    const problemaSenha = senha ? null : 'Informe sua senha.';
    setErroEmail(problemaEmail);
    setErroSenha(problemaSenha);
    if (problemaEmail) { emailRef.current?.focus(); return; }
    if (problemaSenha) { senhaRef.current?.focus(); return; }

    onCarregando(true);
    try {
      const sessao = await authApi.entrar(email.trim(), senha);
      setSenha('');
      if (window.location.pathname !== '/') window.history.replaceState(null, '', '/');
      onAutenticado(sessao);
    } catch (erro) {
      setSenha('');
      setAviso(mensagemDeErro(erro, 'Não foi possível acessar o sistema agora. Tente novamente em instantes.'));
    } finally {
      onCarregando(false);
    }
  }

  return (
    <Folha titulo="Boas-vindas de volta" intro="Entre para acessar seu escritório.">
      <form onSubmit={enviar} noValidate aria-busy={isCarregando}>
        <CampoEmail id="oj-email" campoRef={emailRef} valor={email} erro={erroEmail} isDesabilitado={isCarregando} isAutoFoco
          onChange={(valor) => { onEmail(valor); setErroEmail(null); setAviso(null); }} />
        <CampoSenha id="oj-senha" campoRef={senhaRef} rotulo="Senha" valor={senha} erro={erroSenha} isDesabilitado={isCarregando}
          autoComplete="current-password" placeholder="Digite sua senha"
          acaoRotulo={<button type="button" className="oj-texto oj-esqueceu" onClick={onEsqueci}>Esqueci minha senha</button>}
          onChange={(valor) => { setSenha(valor); setErroSenha(null); setAviso(null); }} />
        {aviso && <div className="oj-aviso" role="alert">{aviso}</div>}
        <BotaoPrincipal isCarregando={isCarregando} rotulo="Entrar" rotuloCarregando="Entrando…" />
      </form>
    </Folha>
  );
}

interface IFolhaRecuperarProps {
  email: string;
  onEmail: (valor: string) => void;
  isCarregando: boolean;
  onCarregando: (valor: boolean) => void;
  onEnviado: () => void;
  onVoltar: () => void;
}

function FolhaRecuperar({ email, onEmail, isCarregando, onCarregando, onEnviado, onVoltar }: IFolhaRecuperarProps) {
  const [erroEmail, setErroEmail] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (isCarregando) return;
    setAviso(null);
    const problema = problemaDoEmail(email);
    setErroEmail(problema);
    if (problema) { emailRef.current?.focus(); return; }
    onCarregando(true);
    try {
      await authApi.recuperar(email.trim());
      onEnviado();
    } catch (erro) {
      setAviso(mensagemDeErro(erro, 'Não foi possível concluir a solicitação. Tente novamente em instantes.'));
    } finally {
      onCarregando(false);
    }
  }

  return (
    <Folha titulo="Recuperar acesso" intro="Informe o e-mail da sua conta. Vamos enviar um link para criar uma senha nova." onVoltar={onVoltar}>
      <form onSubmit={enviar} noValidate aria-busy={isCarregando}>
        <CampoEmail id="oj-endereco" campoRef={emailRef} valor={email} erro={erroEmail} isDesabilitado={isCarregando} isAutoFoco
          onChange={(valor) => { onEmail(valor); setErroEmail(null); setAviso(null); }} />
        {aviso && <div className="oj-aviso" role="alert">{aviso}</div>}
        <BotaoPrincipal isCarregando={isCarregando} rotulo="Enviar link de recuperação" rotuloCarregando="Enviando…" />
      </form>
    </Folha>
  );
}

interface IFolhaRedefinirProps {
  token: string;
  isCarregando: boolean;
  onCarregando: (valor: boolean) => void;
  onRedefinida: () => void;
  onPedirNovo: () => void;
}

function FolhaRedefinir({ token, isCarregando, onCarregando, onRedefinida, onPedirNovo }: IFolhaRedefinirProps) {
  const [senha, setSenha] = useState('');
  const [repetida, setRepetida] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(token ? null : 'Este link de recuperação é inválido ou está incompleto. Peça um novo.');
  const senhaRef = useRef<HTMLInputElement>(null);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (isCarregando || !token) return;
    setAviso(null);
    const problema = problemaDaSenhaNova(senha, repetida);
    setErro(problema);
    if (problema) { senhaRef.current?.focus(); return; }
    onCarregando(true);
    try {
      await authApi.redefinir(token, senha);
      setSenha(''); setRepetida('');
      onRedefinida();
    } catch (falha) {
      setAviso(mensagemDeErro(falha, 'Não foi possível salvar a senha agora. Tente novamente em instantes.'));
    } finally {
      onCarregando(false);
    }
  }

  return (
    <Folha titulo="Crie uma senha nova" intro="Use pelo menos 8 caracteres, com letras e números.">
      <form onSubmit={enviar} noValidate aria-busy={isCarregando}>
        <CampoSenha id="oj-nova" campoRef={senhaRef} rotulo="Senha nova" valor={senha} erro={erro} isDesabilitado={isCarregando || !token}
          autoComplete="new-password" placeholder="Digite a senha nova" isAutoFoco
          onChange={(valor) => { setSenha(valor); setErro(null); }} />
        <CampoSenha id="oj-repetida" rotulo="Repita a senha" valor={repetida} erro={null} isDesabilitado={isCarregando || !token}
          autoComplete="new-password" placeholder="Digite de novo"
          onChange={(valor) => { setRepetida(valor); setErro(null); }} />
        {aviso && (
          <div className="oj-aviso" role="alert">
            {aviso} <button type="button" className="oj-link-aviso" onClick={onPedirNovo}>Pedir novo link</button>
          </div>
        )}
        <BotaoPrincipal isCarregando={isCarregando} isDesabilitado={!token} rotulo="Salvar senha nova" rotuloCarregando="Salvando…" />
      </form>
    </Folha>
  );
}

// ---------- campos ----------
interface ICampoEmailProps {
  id: string;
  campoRef: RefObject<HTMLInputElement | null>;
  valor: string;
  erro: string | null;
  isDesabilitado: boolean;
  isAutoFoco?: boolean;
  onChange: (valor: string) => void;
}

function CampoEmail({ id, campoRef, valor, erro, isDesabilitado, isAutoFoco, onChange }: ICampoEmailProps) {
  return (
    <div className="oj-campo">
      <label htmlFor={id}>E-mail</label>
      <div className="oj-caixa">
        <Mail aria-hidden="true" />
        <input ref={campoRef} id={id} type="email" inputMode="email" autoComplete="username" autoCapitalize="none" spellCheck={false}
          maxLength={254} placeholder="seu@email.com" autoFocus={isAutoFoco} disabled={isDesabilitado}
          aria-invalid={!!erro} aria-describedby={`${id}-erro`} value={valor} onChange={(e) => onChange(e.target.value)} />
      </div>
      {erro && <small className="oj-erro" id={`${id}-erro`}>{erro}</small>}
    </div>
  );
}

interface ICampoSenhaProps {
  id: string;
  campoRef?: RefObject<HTMLInputElement | null>;
  rotulo: string;
  valor: string;
  erro: string | null;
  isDesabilitado: boolean;
  isAutoFoco?: boolean;
  autoComplete: 'current-password' | 'new-password';
  placeholder: string;
  acaoRotulo?: ReactNode;
  onChange: (valor: string) => void;
}

function CampoSenha({ id, campoRef, rotulo, valor, erro, isDesabilitado, isAutoFoco, autoComplete, placeholder, acaoRotulo, onChange }: ICampoSenhaProps) {
  const [isVisivel, setIsVisivel] = useState(false);
  const [isCapsLock, setIsCapsLock] = useState(false);
  const verificarCapsLock = (evento: KeyboardEvent<HTMLInputElement>) => setIsCapsLock(evento.getModifierState('CapsLock'));

  useEffect(() => { if (isDesabilitado) setIsVisivel(false); }, [isDesabilitado]);

  return (
    <div className="oj-campo">
      <div className="oj-rotulo"><label htmlFor={id}>{rotulo}</label>{acaoRotulo}</div>
      <div className="oj-caixa">
        <LockKeyhole aria-hidden="true" />
        <input ref={campoRef} id={id} type={isVisivel ? 'text' : 'password'} autoComplete={autoComplete} placeholder={placeholder}
          maxLength={200} autoFocus={isAutoFoco} disabled={isDesabilitado} aria-invalid={!!erro} aria-describedby={`${id}-erro`}
          value={valor} onChange={(e) => onChange(e.target.value)}
          onKeyDown={verificarCapsLock} onKeyUp={verificarCapsLock} onBlur={() => setIsCapsLock(false)} />
        <button type="button" className="oj-olho" aria-pressed={isVisivel} aria-label={isVisivel ? 'Ocultar senha' : 'Mostrar senha'}
          onClick={() => setIsVisivel(!isVisivel)}>
          {isVisivel ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </button>
      </div>
      {erro && <small className="oj-erro" id={`${id}-erro`}>{erro}</small>}
      {isCapsLock && <small className="oj-caps">Caps Lock ativado</small>}
    </div>
  );
}

interface IBotaoPrincipalProps {
  isCarregando: boolean;
  isDesabilitado?: boolean;
  rotulo: string;
  rotuloCarregando: string;
}

function BotaoPrincipal({ isCarregando, isDesabilitado, rotulo, rotuloCarregando }: IBotaoPrincipalProps) {
  return (
    <button type="submit" className="oj-acao oj-principal" disabled={isCarregando || isDesabilitado}>
      {isCarregando && <span className="oj-carregando" aria-hidden="true" />}
      {isCarregando ? rotuloCarregando : rotulo}
    </button>
  );
}

interface IDialogoAjudaProps {
  ajudaRef: RefObject<HTMLDialogElement | null>;
  hasRecuperacaoPorEmail: boolean;
  onRecuperar: () => void;
}

function DialogoAjuda({ ajudaRef, hasRecuperacaoPorEmail, onRecuperar }: IDialogoAjudaProps) {
  return (
    <dialog ref={ajudaRef} className="oj-dialogo" aria-labelledby="oj-titulo-ajuda"
      onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <button type="button" className="oj-fechar" aria-label="Fechar ajuda" onClick={() => ajudaRef.current?.close()}><X aria-hidden="true" /></button>
      <h2 id="oj-titulo-ajuda">Ajuda para entrar<span>.</span></h2>
      <p>Use o e-mail associado à sua conta no escritório. Confira se o Caps Lock está desligado.</p>
      {hasRecuperacaoPorEmail ? (
        <>
          <p>Se você ainda não tem acesso, fale com o responsável pelo escritório.</p>
          <button type="button" className="oj-acao oj-principal" onClick={onRecuperar}>Recuperar minha senha</button>
        </>
      ) : (
        <>
          <p>Esqueceu a senha ou ainda não tem acesso? Fale com o responsável pelo escritório: ele redefine o seu acesso em Equipe.</p>
          <button type="button" className="oj-acao oj-principal" onClick={() => ajudaRef.current?.close()}>Entendi</button>
        </>
      )}
    </dialog>
  );
}
