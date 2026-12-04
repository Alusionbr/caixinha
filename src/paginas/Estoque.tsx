import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import type { Socio } from '../App'
import { carregarPrecos, chamar, mensagemResultado, operar, precosPadrao } from '../dados'
import type { PrecosPerfume } from '../dados'
import { Vazio } from '../componentes'
import { brl, caixasEFrascos, dataBR, diasEntre, hojeISO, msgErro, paraNumero, somaDias } from '../util'

type Estoque = { frascos_disponiveis: number; frascos_em_transito: number; valor_custo: number }
type Lote = {
  investimento_id: string; fornecedor: string | null; custo: number; frete: number; pago_em: string
  previsao_entrega: string | null; recebido_em: string | null; qtd_fracoes: number
  investimentos: { nome: string } | null
}
type Resultado = { id: string; vendidos: number; receita: number; custo_vendido: number; lucro: number }

function FormCompra({ socio, preco, aoSalvar }: { socio: Socio; preco: PrecosPerfume; aoSalvar: (m: string) => void }) {
  const ehTes = socio.papel === 'tesoureiro'
  const [caixas, setCaixas] = useState('1')
  const [custo, setCusto] = useState(String(preco.custo_caixa))
  const [frete, setFrete] = useState('')
  const [fornecedor, setFornecedor] = useState('')
  const [data, setData] = useState(hojeISO())
  const [previsao, setPrevisao] = useState(somaDias(hojeISO(), 7))
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => { setCusto(String(preco.custo_caixa)) }, [preco.custo_caixa])

  const q = Math.max(1, Math.floor(Number(caixas) || 1))
  const c = paraNumero(custo) || 0
  const f = paraNumero(frete) || 0

  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    try {
      if (!(c > 0)) throw new Error('Informe o custo da caixa')
      setOcupado(true)
      const r = await operar('compra_caixa', {
        caixas: q, custo_caixa: c, frete: f, data, previsao_entrega: previsao || null,
        fornecedor: fornecedor.trim() || null, frascos_por_caixa: preco.frascos_por_caixa,
      }, `Compra de ${q} caixa${q > 1 ? 's' : ''}`)
      aoSalvar(mensagemResultado(r, 'Compra registrada. Marque como recebida quando chegar.'))
    } catch (err) {
      setErro(msgErro(err))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <form className="bloco coluna" onSubmit={salvar}>
      <h2 style={{ margin: 0 }}>Comprar caixas</h2>
      <div className="duas">
        <label>Quantas caixas<input type="number" min={1} max={100} value={caixas} onChange={e => setCaixas(e.target.value)} required /></label>
        <label>Custo por caixa (R$)<input inputMode="decimal" value={custo} onChange={e => setCusto(e.target.value)} required /></label>
      </div>
      <div className="duas">
        <label>Frete (R$, opcional)<input inputMode="decimal" value={frete} onChange={e => setFrete(e.target.value)} placeholder="0,00" /></label>
        <label>Fornecedor (opcional)<input value={fornecedor} onChange={e => setFornecedor(e.target.value)} /></label>
      </div>
      <div className="duas">
        <label>Data do pagamento<input type="date" value={data} onChange={e => setData(e.target.value)} required /></label>
        <label>Previsão de entrega<input type="date" value={previsao} onChange={e => setPrevisao(e.target.value)} /></label>
      </div>
      <p className="rotulo">Total {brl(q * c + f)} · {q * preco.frascos_por_caixa} frascos{!ehTes && ' · o tesoureiro precisa aprovar'}</p>
      {erro && <p className="erro">{erro}</p>}
      <button className="grande" disabled={ocupado}>{ehTes ? 'Registrar compra' : 'Pedir aprovação'}</button>
    </form>
  )
}

export default function EstoquePagina({ socio, aoMudar }: { socio: Socio; aoMudar: () => void }) {
  const [estoque, setEstoque] = useState<Estoque>({ frascos_disponiveis: 0, frascos_em_transito: 0, valor_custo: 0 })
  const [lotes, setLotes] = useState<Lote[]>([])
  const [resultados, setResultados] = useState<Record<string, Resultado>>({})
  const [preco, setPreco] = useState<PrecosPerfume>(precosPadrao)
  const [novo, setNovo] = useState(false)
  const [aviso, setAviso] = useState('')
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    try {
      const [e, l, r, p] = await Promise.all([
        supabase.from('v_estoque').select('*').maybeSingle(),
        supabase.from('mercadoria_lotes').select('investimento_id,fornecedor,custo,frete,pago_em,previsao_entrega,recebido_em,qtd_fracoes,investimentos(nome)').order('pago_em', { ascending: false }),
        supabase.from('v_resultado_lote').select('id,vendidos,receita,custo_vendido,lucro'),
        carregarPrecos(),
      ])
      for (const x of [e, l, r]) if (x.error) throw x.error
      if (e.data) setEstoque(e.data as Estoque)
      setLotes((l.data ?? []) as unknown as Lote[])
      setResultados(Object.fromEntries(((r.data ?? []) as Resultado[]).map(x => [x.id, x])))
      setPreco(p)
    } catch (err) {
      setErro(msgErro(err))
    }
  }, [])

  useEffect(() => { carregar() }, [carregar])
  const mudou = (msg?: string) => { if (msg) setAviso(msg); carregar(); aoMudar() }

  async function receber(l: Lote) {
    setErro('')
    try {
      await chamar('marcar_lote_recebido', { p_lote: l.investimento_id, p_data: hojeISO() })
      mudou('Lote marcado como recebido. Os frascos já podem ser vendidos.')
    } catch (err) {
      setErro(msgErro(err))
    }
  }

  const hoje = hojeISO()
  const porCaixa = preco.frascos_por_caixa

  return (
    <div className="coluna">
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="ok">{aviso}</p>}

      <div className="grade">
        <div className="bloco">
          <div className="rotulo">Pronto para vender</div>
          <div className="numero" style={{ fontSize: '1.2rem' }}>{caixasEFrascos(estoque.frascos_disponiveis, porCaixa)}</div>
        </div>
        <div className="bloco">
          <div className="rotulo">A caminho</div>
          <div className="numero" style={{ fontSize: '1.2rem' }}>{caixasEFrascos(estoque.frascos_em_transito, porCaixa)}</div>
        </div>
        <div className="bloco">
          <div className="rotulo">Valor do estoque (a custo)</div>
          <div className="numero" style={{ fontSize: '1.2rem' }}>{brl(estoque.valor_custo)}</div>
        </div>
      </div>

      {!novo && <button className="grande" onClick={() => { setNovo(true); setAviso('') }}>+ Comprar caixas</button>}
      {novo && (
        <>
          <FormCompra socio={socio} preco={preco} aoSalvar={m => { setNovo(false); mudou(m) }} />
          <button className="link" onClick={() => setNovo(false)}>Fechar</button>
        </>
      )}

      <h2>Compras</h2>
      {lotes.length === 0 && <Vazio>Nenhuma compra registrada.</Vazio>}
      {lotes.map(l => {
        const r = resultados[l.investimento_id]
        const atraso = !l.recebido_em && l.previsao_entrega ? diasEntre(l.previsao_entrega, hoje) : null
        return (
          <div className="bloco" key={l.investimento_id}>
            <div className="linha" style={{ borderBottom: 0, padding: 0 }}>
              <div>
                <strong>{l.investimentos?.nome ?? 'Lote'}</strong>
                <div className="rotulo">
                  {caixasEFrascos(l.qtd_fracoes, porCaixa)} · {brl(Number(l.custo) + Number(l.frete))} · pago em {dataBR(l.pago_em)}
                  {l.fornecedor ? ` · ${l.fornecedor}` : ''}
                </div>
                {r && r.vendidos > 0 && (
                  <div className="rotulo">
                    Vendidos {r.vendidos} de {l.qtd_fracoes} · receita {brl(r.receita)} · lucro <span className={Number(r.lucro) >= 0 ? 'ok' : 'erro'}>{brl(r.lucro)}</span>
                  </div>
                )}
              </div>
              <div style={{ textAlign: 'right' }}>
                {l.recebido_em
                  ? <span className="etiqueta">recebido {dataBR(l.recebido_em).slice(0, 5)}</span>
                  : <span className={`etiqueta ${atraso !== null && atraso > 0 ? 'atraso' : 'espera'}`}>
                      {atraso !== null && atraso > 0 ? `${atraso} dia(s) de atraso` : l.previsao_entrega ? `chega ${dataBR(l.previsao_entrega).slice(0, 5)}` : 'em trânsito'}
                    </span>}
              </div>
            </div>
            {!l.recebido_em && <div className="acoes"><button className="sec pequeno" onClick={() => receber(l)}>Chegou</button></div>}
          </div>
        )
      })}
    </div>
  )
}
