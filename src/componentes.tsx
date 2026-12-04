import { useState } from 'react'
import { brl, hojeISO, linkZap, msgErro, paraNumero } from './util'

export function BotaoZap({ fone, mensagem, texto = 'WhatsApp' }: { fone?: string | null; mensagem: string; texto?: string }) {
  const link = linkZap(fone, mensagem)
  if (!link) return null
  return <a className="botao-link" href={link} target="_blank" rel="noopener noreferrer">{texto}</a>
}

// Botão "Receber" que abre um mini formulário (valor + data).
// O tesoureiro lança na hora; o outro sócio avisa e o tesoureiro confirma.
export function Receber({ restante, ehTesoureiro, enviar }: {
  restante: number
  ehTesoureiro: boolean
  enviar: (valor: number, data: string) => Promise<string>
}) {
  const [aberto, setAberto] = useState(false)
  const [valor, setValor] = useState(String(restante).replace('.', ','))
  const [data, setData] = useState(hojeISO())
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function enviarForm(e: React.FormEvent) {
    e.preventDefault()
    setErro(''); setMsg('')
    const v = paraNumero(valor)
    if (!(v > 0)) { setErro('Informe um valor maior que zero'); return }
    setOcupado(true)
    try {
      setMsg(await enviar(v, data))
      setAberto(false)
    } catch (err) {
      setErro(msgErro(err))
    } finally {
      setOcupado(false)
    }
  }

  if (!aberto) {
    return (
      <div>
        <button className="sec pequeno" onClick={() => { setValor(String(restante).replace('.', ',')); setAberto(true) }}>
          {ehTesoureiro ? 'Receber' : 'Cliente pagou'}
        </button>
        {msg && <div className="ok rotulo">{msg}</div>}
      </div>
    )
  }
  return (
    <form className="coluna sub" onSubmit={enviarForm}>
      <div className="duas">
        <label>Valor recebido (R$)<input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} required /></label>
        <label>Data<input type="date" value={data} onChange={e => setData(e.target.value)} required /></label>
      </div>
      <p className="rotulo">Falta receber {brl(restante)}.{!ehTesoureiro && ' O tesoureiro vai confirmar que o dinheiro entrou.'}</p>
      {erro && <p className="erro">{erro}</p>}
      <div className="duas">
        <button disabled={ocupado}>{ehTesoureiro ? 'Confirmar recebimento' : 'Enviar para confirmação'}</button>
        <button type="button" className="sec" onClick={() => setAberto(false)}>Cancelar</button>
      </div>
    </form>
  )
}

// Escolha de cliente existente ou cadastro rápido de um novo
export type ClienteLista = { id: string; nome: string; telefone: string | null }
export type ClienteForm = { id: string; nome: string; telefone: string }

export function SeletorCliente({ clientes, valor, aoMudar, obrigatorio, rotuloVazio = 'Sem cliente (balcão)' }: {
  clientes: ClienteLista[]
  valor: ClienteForm
  aoMudar: (v: ClienteForm) => void
  obrigatorio: boolean
  rotuloVazio?: string
}) {
  const novo = valor.id === '__novo'
  return (
    <div className="coluna">
      <label>Cliente
        <select value={valor.id} onChange={e => aoMudar({ id: e.target.value, nome: '', telefone: '' })} required={obrigatorio}>
          {!obrigatorio && <option value="">{rotuloVazio}</option>}
          {obrigatorio && <option value="" disabled>Escolha…</option>}
          {clientes.map(c => <option key={c.id} value={c.id}>{c.nome}{c.telefone ? ` · ${c.telefone}` : ''}</option>)}
          <option value="__novo">+ Cadastrar novo cliente</option>
        </select>
      </label>
      {novo && (
        <div className="duas">
          <label>Nome<input value={valor.nome} onChange={e => aoMudar({ ...valor, nome: e.target.value })} required /></label>
          <label>Telefone (WhatsApp)<input inputMode="tel" value={valor.telefone} onChange={e => aoMudar({ ...valor, telefone: e.target.value })} placeholder="21 99999-9999" /></label>
        </div>
      )}
    </div>
  )
}

export const clienteVazio: ClienteForm = { id: '', nome: '', telefone: '' }

// Devolve o id do cliente (criando se for novo) para usar em empréstimos
export function dadosCliente(c: ClienteForm) {
  return c.id === '__novo'
    ? { cliente_id: null as string | null, cliente_nome: c.nome, cliente_telefone: c.telefone }
    : { cliente_id: c.id || null, cliente_nome: '', cliente_telefone: '' }
}

export function Vazio({ children }: { children: React.ReactNode }) {
  return <p className="suave vazio">{children}</p>
}
