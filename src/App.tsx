import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configurado, supabase } from './supabase'
import { msgErro } from './util'
import Painel from './paginas/Painel'
import Aportes from './paginas/Aportes'
import Vendas from './paginas/Vendas'
import Emprestimos from './paginas/Emprestimos'
import Pedidos from './paginas/Pedidos'
import Estoque from './paginas/Estoque'
import Clientes from './paginas/Clientes'
import LivroCaixa from './paginas/LivroCaixa'

export type Socio = { id: string; nome: string; user_id: string; papel: 'tesoureiro' | 'socio' }

type Aba = 'painel' | 'vendas' | 'emprestimos' | 'pedidos' | 'aportes' | 'estoque' | 'clientes' | 'livro'
// As quatro primeiras ficam na barra de baixo no celular; as demais entram em "Mais"
const principais: { id: Aba; nome: string; icone: string }[] = [
  { id: 'painel', nome: 'Início', icone: '🏠' },
  { id: 'vendas', nome: 'Vendas', icone: '🧴' },
  { id: 'emprestimos', nome: 'Empréstimos', icone: '🤝' },
  { id: 'pedidos', nome: 'Pedidos', icone: '📨' },
]
const secundarias: { id: Aba; nome: string; icone: string }[] = [
  { id: 'aportes', nome: 'Aportes', icone: '💵' },
  { id: 'estoque', nome: 'Estoque', icone: '📦' },
  { id: 'clientes', nome: 'Clientes', icone: '👥' },
  { id: 'livro', nome: 'Livro-caixa', icone: '📒' },
]

function Acesso() {
  const [modo, setModo] = useState<'entrar' | 'criar'>('entrar')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [carregando, setCarregando] = useState(false)

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    setErro(''); setAviso(''); setCarregando(true)
    try {
      if (modo === 'entrar') {
        const { error } = await supabase.auth.signInWithPassword({ email, password: senha })
        if (error) throw error
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password: senha })
        if (error) throw error
        if (!data.session) setAviso('Conta criada. Confirme o e-mail que você recebeu e depois entre.')
      }
    } catch (err) {
      setErro(msgErro(err))
    } finally {
      setCarregando(false)
    }
  }

  return (
    <main className="centro">
      <form className="cartao" onSubmit={enviar}>
        <h1>Caixinha</h1>
        <p className="suave">{modo === 'entrar' ? 'Entre com seu e-mail e senha.' : 'Crie seu acesso de sócio.'}</p>
        <label>E-mail<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label>Senha<input type="password" value={senha} onChange={e => setSenha(e.target.value)} required minLength={6} autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'} /></label>
        {erro && <p className="erro">{erro}</p>}
        {aviso && <p className="ok">{aviso}</p>}
        <button disabled={carregando}>{modo === 'entrar' ? 'Entrar' : 'Criar conta'}</button>
        <button type="button" className="link" onClick={() => { setModo(modo === 'entrar' ? 'criar' : 'entrar'); setErro(''); setAviso('') }}>
          {modo === 'entrar' ? 'Primeiro acesso? Criar conta' : 'Já tenho conta'}
        </button>
      </form>
    </main>
  )
}

function EntrarComoSocio({ aoEntrar }: { aoEntrar: () => void }) {
  const [nome, setNome] = useState('')
  const [codigo, setCodigo] = useState('')
  const [erro, setErro] = useState('')

  async function enviar(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    const { data, error } = await supabase.rpc('entrar_como_socio', { p_nome: nome, p_codigo: codigo.trim() })
    // A função devolve { ok, erro }; erros inesperados vêm em "error"
    const resposta = data as { ok?: boolean; erro?: string } | null
    if (error) setErro(error.message)
    else if (resposta && resposta.ok === false) setErro(resposta.erro ?? 'Não foi possível entrar')
    else aoEntrar()
  }

  return (
    <main className="centro">
      <form className="cartao" onSubmit={enviar}>
        <h1>Quase lá</h1>
        <p className="suave">Informe seu nome e o código de convite da caixinha. Só os dois sócios têm acesso.</p>
        <label>Seu nome<input value={nome} onChange={e => setNome(e.target.value)} required /></label>
        <label>Código de convite<input value={codigo} onChange={e => setCodigo(e.target.value)} required /></label>
        {erro && <p className="erro">{erro}</p>}
        <button>Confirmar</button>
        <button type="button" className="link" onClick={() => supabase.auth.signOut()}>Sair</button>
      </form>
    </main>
  )
}

function AlterarSenha({ aoFechar }: { aoFechar: () => void }) {
  const [nova, setNova] = useState('')
  const [repetir, setRepetir] = useState('')
  const [erro, setErro] = useState('')
  const [feito, setFeito] = useState(false)
  const [ocupado, setOcupado] = useState(false)

  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    if (nova.length < 8) { setErro('Use pelo menos 8 caracteres'); return }
    if (nova !== repetir) { setErro('As duas senhas não são iguais'); return }
    setOcupado(true)
    const { error } = await supabase.auth.updateUser({ password: nova })
    setOcupado(false)
    if (error) setErro(msgErro(error))
    else setFeito(true)
  }

  return (
    <div className="sobreposicao" onClick={aoFechar}>
      <form className="cartao coluna" style={{ margin: 'auto 16px', maxWidth: 380, width: '100%' }} onClick={e => e.stopPropagation()} onSubmit={salvar}>
        <h2 style={{ margin: 0 }}>Alterar senha</h2>
        {feito ? (
          <>
            <p className="ok">Senha alterada.</p>
            <button type="button" onClick={aoFechar}>Fechar</button>
          </>
        ) : (
          <>
            <label>Nova senha<input type="password" value={nova} onChange={e => setNova(e.target.value)} autoComplete="new-password" required minLength={8} /></label>
            <label>Repita a nova senha<input type="password" value={repetir} onChange={e => setRepetir(e.target.value)} autoComplete="new-password" required minLength={8} /></label>
            {erro && <p className="erro">{erro}</p>}
            <div className="duas">
              <button disabled={ocupado}>Salvar</button>
              <button type="button" className="sec" onClick={aoFechar}>Cancelar</button>
            </div>
          </>
        )}
      </form>
    </div>
  )
}

export default function App() {
  const [sessao, setSessao] = useState<Session | null | undefined>(undefined)
  const [socio, setSocio] = useState<Socio | null | undefined>(undefined)
  const [aba, setAba] = useState<Aba>('painel')
  const [maisAberto, setMaisAberto] = useState(false)
  const [trocandoSenha, setTrocandoSenha] = useState(false)
  const [pendentes, setPendentes] = useState(0)
  const [versao, setVersao] = useState(0)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSessao(data.session))
    const { data } = supabase.auth.onAuthStateChange((_ev, s) => setSessao(s))
    return () => data.subscription.unsubscribe()
  }, [])

  const carregarSocio = useCallback(async () => {
    const uid = (await supabase.auth.getUser()).data.user?.id
    if (!uid) { setSocio(null); return }
    // Filtra pelo próprio usuário: com os dois sócios cadastrados, a leitura devolve as duas linhas
    const { data } = await supabase.from('socios').select('id,nome,user_id,papel').eq('user_id', uid).maybeSingle()
    setSocio((data as Socio | null) ?? null)
  }, [])

  useEffect(() => {
    if (sessao) carregarSocio()
    else setSocio(undefined)
  }, [sessao, carregarSocio])

  // Contador de pedidos aguardando (aparece na aba Pedidos)
  useEffect(() => {
    if (!socio) return
    supabase.from('pedidos').select('id', { count: 'exact', head: true }).eq('status', 'pendente')
      .then(r => setPendentes(r.count ?? 0))
  }, [socio, versao, aba])

  if (!configurado) {
    return (
      <main className="centro">
        <div className="cartao">
          <h1>Configuração pendente</h1>
          <p>Crie o arquivo <code>.env</code> com <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code>. Veja o README.</p>
        </div>
      </main>
    )
  }

  if (sessao === undefined) return <main className="centro"><p className="suave">Carregando…</p></main>
  if (!sessao) return <Acesso />
  if (socio === undefined) return <main className="centro"><p className="suave">Carregando…</p></main>
  if (!socio) return <EntrarComoSocio aoEntrar={carregarSocio} />

  const mudou = () => setVersao(v => v + 1)
  const ir = (a: Aba) => { setAba(a); setMaisAberto(false); window.scrollTo({ top: 0 }) }
  const naMais = secundarias.some(a => a.id === aba)
  const rotuloPapel = socio.papel === 'tesoureiro' ? 'tesoureiro' : 'sócio'
  const botao = (a: { id: Aba; nome: string; icone: string }) => (
    <button key={a.id} className={aba === a.id ? 'ativa' : ''} onClick={() => ir(a.id)}>
      <span className="icone">{a.icone}</span>
      <span>{a.nome}</span>
      {a.id === 'pedidos' && pendentes > 0 && <span className="selo">{pendentes}</span>}
    </button>
  )

  return (
    <div className="app">
      <header className="topo">
        <strong>Caixinha</strong>
        <span className="suave">Olá, {socio.nome} · {rotuloPapel}</span>
        <button className="link" onClick={() => setTrocandoSenha(true)}>Senha</button>
        <button className="link" onClick={() => supabase.auth.signOut()}>Sair</button>
      </header>
      {trocandoSenha && <AlterarSenha aoFechar={() => setTrocandoSenha(false)} />}
      <div className="corpo">
        <nav className="lateral">
          {[...principais, ...secundarias].map(botao)}
        </nav>
        <main className="conteudo">
          {aba === 'painel' && <Painel socio={socio} irPara={ir} />}
          {aba === 'vendas' && <Vendas socio={socio} aoMudar={mudou} />}
          {aba === 'emprestimos' && <Emprestimos socio={socio} aoMudar={mudou} />}
          {aba === 'pedidos' && <Pedidos socio={socio} aoMudar={mudou} />}
          {aba === 'aportes' && <Aportes socio={socio} aoMudar={mudou} />}
          {aba === 'estoque' && <Estoque socio={socio} aoMudar={mudou} />}
          {aba === 'clientes' && <Clientes />}
          {aba === 'livro' && <LivroCaixa socio={socio} />}
        </main>
      </div>
      {maisAberto && (
        <div className="mais" onClick={() => setMaisAberto(false)}>
          <div className="mais-caixa" onClick={e => e.stopPropagation()}>
            {secundarias.map(botao)}
          </div>
        </div>
      )}
      <nav className="abas">
        {principais.map(botao)}
        <button className={naMais ? 'ativa' : ''} onClick={() => setMaisAberto(!maisAberto)}>
          <span className="icone">⋯</span><span>Mais</span>
        </button>
      </nav>
    </div>
  )
}
