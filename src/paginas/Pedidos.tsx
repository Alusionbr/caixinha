import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import type { Socio } from '../App'
import { chamar, mensagemResultado, operar } from '../dados'
import { Vazio } from '../componentes'
import { brl, dataBR, hojeISO, msgErro, paraNumero, rotuloPedido } from '../util'

type Pedido = {
  id: string; tipo: string; valor: number; descricao: string | null; status: 'pendente' | 'aprovado' | 'recusado' | 'cancelado'
  resposta: string | null; socio_id: string | null; decidido_em: string | null; criado_em: string
}
type SocioLista = { id: string; nome: string }

const nomeStatus = { pendente: 'aguardando', aprovado: 'aprovado', recusado: 'recusado', cancelado: 'cancelado' } as const

function CartaoPedido({ p, quem, ehTes, ehMeu, aoMudar }: {
  p: Pedido; quem: string; ehTes: boolean; ehMeu: boolean; aoMudar: (msg?: string) => void
}) {
  const [resposta, setResposta] = useState('')
  const [data, setData] = useState(hojeISO())
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function decidir(aprovar: boolean) {
    setErro(''); setOcupado(true)
    try {
      await chamar('decidir_pedido', { p_pedido: p.id, p_aprovar: aprovar, p_resposta: resposta.trim() || null, p_data: data })
      aoMudar(aprovar ? 'Pedido aprovado e lançado no caixa.' : 'Pedido recusado.')
    } catch (e) {
      setErro(msgErro(e))
    } finally {
      setOcupado(false)
    }
  }

  async function cancelar() {
    setErro('')
    try {
      await chamar('cancelar_pedido', { p_pedido: p.id })
      aoMudar('Pedido cancelado.')
    } catch (e) {
      setErro(msgErro(e))
    }
  }

  return (
    <div className="bloco">
      <div className="linha" style={{ borderBottom: 0, padding: 0 }}>
        <div>
          <strong>{rotuloPedido[p.tipo] ?? p.tipo}</strong>
          <div className="rotulo">{quem} · {dataBR(p.criado_em.slice(0, 10))}</div>
          {p.descricao && <div className="rotulo">{p.descricao}</div>}
        </div>
        <div style={{ textAlign: 'right' }}>
          <strong>{brl(p.valor)}</strong>
          <div><span className={`etiqueta ${p.status === 'pendente' ? 'espera' : p.status === 'aprovado' ? '' : 'atraso'}`}>{nomeStatus[p.status]}</span></div>
        </div>
      </div>
      {p.resposta && <p className="rotulo">Resposta: {p.resposta}</p>}
      {p.status === 'pendente' && ehTes && (
        <div className="coluna sub">
          <div className="duas">
            <label>Data do movimento<input type="date" value={data} onChange={e => setData(e.target.value)} /></label>
            <label>Recado (opcional)<input value={resposta} onChange={e => setResposta(e.target.value)} /></label>
          </div>
          <div className="duas">
            <button disabled={ocupado} onClick={() => decidir(true)}>Aprovar e lançar</button>
            <button disabled={ocupado} className="sec" onClick={() => decidir(false)}>Recusar</button>
          </div>
        </div>
      )}
      {p.status === 'pendente' && !ehTes && ehMeu && <button className="link pequeno" onClick={cancelar}>Cancelar pedido</button>}
      {erro && <p className="erro">{erro}</p>}
    </div>
  )
}

export default function Pedidos({ socio, aoMudar }: { socio: Socio; aoMudar: () => void }) {
  const ehTes = socio.papel === 'tesoureiro'
  const [pedidos, setPedidos] = useState<Pedido[]>([])
  const [socios, setSocios] = useState<SocioLista[]>([])
  const [alvo, setAlvo] = useState(socio.id)
  const [valor, setValor] = useState('')
  const [data, setData] = useState(hojeISO())
  const [motivo, setMotivo] = useState('')
  const [aviso, setAviso] = useState('')
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([
        supabase.from('pedidos').select('id,tipo,valor,descricao,status,resposta,socio_id,decidido_em,criado_em').order('criado_em', { ascending: false }).limit(60),
        supabase.from('socios').select('id,nome').order('criado_em'),
      ])
      if (p.error) throw p.error
      if (s.error) throw s.error
      setPedidos((p.data ?? []) as Pedido[])
      setSocios((s.data ?? []) as SocioLista[])
    } catch (e) {
      setErro(msgErro(e))
    }
  }, [])

  useEffect(() => { carregar() }, [carregar])

  const mudou = (msg?: string) => { if (msg) setAviso(msg); carregar(); aoMudar() }

  async function pedirRetirada(e: React.FormEvent) {
    e.preventDefault()
    setErro(''); setAviso('')
    try {
      const v = paraNumero(valor)
      if (!(v > 0)) throw new Error('Informe um valor maior que zero')
      const r = await operar('retirada', { socio_id: ehTes ? alvo : socio.id, valor: v, data, descricao: motivo.trim() || undefined },
        motivo.trim() || 'Retirada de sócio')
      setValor(''); setMotivo('')
      mudou(mensagemResultado(r, 'Retirada registrada no caixa.'))
    } catch (err) {
      setErro(msgErro(err))
    }
  }

  const nomeDe = (id: string | null) => socios.find(s => s.id === id)?.nome ?? '—'
  const pendentes = pedidos.filter(p => p.status === 'pendente')
  const historico = pedidos.filter(p => p.status !== 'pendente')

  return (
    <div className="coluna">
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="ok">{aviso}</p>}

      <form className="bloco coluna" onSubmit={pedirRetirada}>
        <h2 style={{ margin: 0 }}>{ehTes ? 'Retirada de sócio' : 'Pedir dinheiro da caixinha'}</h2>
        {!ehTes && <p className="rotulo">O dinheiro está na conta do tesoureiro. Seu pedido fica aguardando até ele aprovar e fazer a transferência.</p>}
        {ehTes && (
          <label>Sócio
            <select value={alvo} onChange={e => setAlvo(e.target.value)}>
              {socios.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </select>
          </label>
        )}
        <div className="duas">
          <label>Valor (R$)<input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} required /></label>
          <label>Data<input type="date" value={data} onChange={e => setData(e.target.value)} required /></label>
        </div>
        <label>Para quê (opcional)<input value={motivo} onChange={e => setMotivo(e.target.value)} /></label>
        <button>{ehTes ? 'Lançar retirada' : 'Enviar pedido'}</button>
      </form>

      <h2>Aguardando {ehTes ? 'sua decisão' : 'o tesoureiro'}</h2>
      {pendentes.length === 0 && <Vazio>Nenhum pedido pendente.</Vazio>}
      {pendentes.map(p => <CartaoPedido key={p.id} p={p} quem={nomeDe(p.socio_id)} ehTes={ehTes} ehMeu={p.socio_id === socio.id} aoMudar={mudou} />)}

      <h2>Histórico</h2>
      {historico.length === 0 && <Vazio>Ainda não há pedidos decididos.</Vazio>}
      {historico.map(p => <CartaoPedido key={p.id} p={p} quem={nomeDe(p.socio_id)} ehTes={ehTes} ehMeu={p.socio_id === socio.id} aoMudar={mudou} />)}
    </div>
  )
}
