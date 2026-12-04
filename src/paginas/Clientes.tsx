import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import { BotaoZap, Vazio } from '../componentes'
import { brl, msgErro } from '../util'

type Cliente = { id: string; nome: string; telefone: string | null; observacao: string | null }
type Devendo = { cliente_id: string | null; restante: number }

export default function Clientes() {
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [devendo, setDevendo] = useState<Record<string, number>>({})
  const [nome, setNome] = useState('')
  const [telefone, setTelefone] = useState('')
  const [obs, setObs] = useState('')
  const [editando, setEditando] = useState<string | null>(null)
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    try {
      const [c, d] = await Promise.all([
        supabase.from('clientes').select('id,nome,telefone,observacao').order('nome'),
        supabase.from('v_a_receber').select('cliente_id,restante'),
      ])
      if (c.error) throw c.error
      if (d.error) throw d.error
      setClientes((c.data ?? []) as Cliente[])
      const soma: Record<string, number> = {}
      for (const x of (d.data ?? []) as Devendo[]) if (x.cliente_id) soma[x.cliente_id] = (soma[x.cliente_id] ?? 0) + Number(x.restante)
      setDevendo(soma)
    } catch (e) {
      setErro(msgErro(e))
    }
  }, [])

  useEffect(() => { carregar() }, [carregar])

  function limpar() { setNome(''); setTelefone(''); setObs(''); setEditando(null) }

  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    try {
      const dados = { nome: nome.trim(), telefone: telefone.trim() || null, observacao: obs.trim() || null }
      const r = editando
        ? await supabase.from('clientes').update(dados).eq('id', editando)
        : await supabase.from('clientes').insert(dados)
      if (r.error) throw r.error
      limpar()
      carregar()
    } catch (err) {
      setErro(msgErro(err))
    }
  }

  return (
    <div className="coluna">
      {erro && <p className="erro">{erro}</p>}
      <form className="bloco coluna" onSubmit={salvar}>
        <h2 style={{ margin: 0 }}>{editando ? 'Editar cliente' : 'Novo cliente'}</h2>
        <div className="duas">
          <label>Nome<input value={nome} onChange={e => setNome(e.target.value)} required /></label>
          <label>Telefone (WhatsApp)<input inputMode="tel" value={telefone} onChange={e => setTelefone(e.target.value)} placeholder="21 99999-9999" /></label>
        </div>
        <label>Observação (opcional)<input value={obs} onChange={e => setObs(e.target.value)} /></label>
        <div className="duas">
          <button>{editando ? 'Salvar' : 'Cadastrar'}</button>
          {editando && <button type="button" className="sec" onClick={limpar}>Cancelar</button>}
        </div>
      </form>

      <h2>Clientes</h2>
      {clientes.length === 0 && <Vazio>Nenhum cliente cadastrado ainda.</Vazio>}
      {clientes.map(c => (
        <div className="bloco" key={c.id}>
          <div className="linha" style={{ borderBottom: 0, padding: 0 }}>
            <div>
              <strong>{c.nome}</strong>
              <div className="rotulo">{c.telefone ?? 'sem telefone'}{c.observacao ? ` · ${c.observacao}` : ''}</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              {devendo[c.id] > 0 ? <span className="etiqueta espera">deve {brl(devendo[c.id])}</span> : <span className="etiqueta">em dia</span>}
            </div>
          </div>
          <div className="acoes">
            <button className="sec pequeno" onClick={() => { setEditando(c.id); setNome(c.nome); setTelefone(c.telefone ?? ''); setObs(c.observacao ?? ''); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Editar</button>
            <BotaoZap fone={c.telefone} texto="WhatsApp" mensagem={`Olá ${c.nome}, tudo bem?`} />
          </div>
        </div>
      ))}
    </div>
  )
}
