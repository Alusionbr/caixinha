import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import type { Socio } from '../App'
import { carregarPrecos, chamar, mensagemResultado, operar, precosPadrao } from '../dados'
import type { PrecosPerfume } from '../dados'
import { BotaoZap, Receber, SeletorCliente, Vazio, clienteVazio, dadosCliente } from '../componentes'
import type { ClienteForm, ClienteLista } from '../componentes'
import { brl, caixasEFrascos, dataBR, hojeISO, msgErro, paraNumero, restante, situacao, somaDias } from '../util'

type Parc = { id: string; numero: number; vencimento: string | null; valor: number; pago_valor: number; pago_em: string | null }
type Venda = {
  id: string; data: string; descricao: string | null; valor_total: number; forma: 'avista' | 'prazo'
  cancelada: boolean; origem: string
  clientes: { nome: string; telefone: string | null } | null
  venda_parcelas: Parc[]
}
type Estoque = { frascos_disponiveis: number; frascos_em_transito: number; valor_custo: number }

const dinheiro2 = (n: number) => Math.round(n * 100) / 100

function FormVenda({ socio, clientes, preco, estoque, aoSalvar }: {
  socio: Socio; clientes: ClienteLista[]; preco: PrecosPerfume; estoque: Estoque; aoSalvar: (msg: string) => void
}) {
  const ehTes = socio.papel === 'tesoureiro'
  const [produto, setProduto] = useState<'caixa' | 'frasco'>('caixa')
  const [qtd, setQtd] = useState('1')
  const [total, setTotal] = useState('')
  const [totalEditado, setTotalEditado] = useState(false)
  const [cliente, setCliente] = useState<ClienteForm>(clienteVazio)
  const [forma, setForma] = useState<'avista' | 'prazo'>('avista')
  const [recebido, setRecebido] = useState(false)
  const [entrada, setEntrada] = useState('')
  const [parcelas, setParcelas] = useState('1')
  const [primeiro, setPrimeiro] = useState(somaDias(hojeISO(), 30))
  const [intervalo, setIntervalo] = useState('30')
  const [data, setData] = useState(hojeISO())
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const q = Math.max(1, Math.floor(Number(qtd) || 1))
  const frascos = produto === 'caixa' ? q * preco.frascos_por_caixa : q
  const sugerido = produto === 'caixa' ? q * preco.preco_caixa : q * preco.preco_frasco
  const totalNum = totalEditado ? paraNumero(total) : sugerido
  const totalFrascosEstoque = estoque.frascos_disponiveis + estoque.frascos_em_transito
  const custoMedio = totalFrascosEstoque > 0 ? Number(estoque.valor_custo) / totalFrascosEstoque : preco.custo_caixa / preco.frascos_por_caixa
  const lucro = (Number.isFinite(totalNum) ? totalNum : 0) - frascos * custoMedio

  const entradaNum = forma === 'prazo' ? (paraNumero(entrada) || 0) : 0
  const nParc = Math.max(1, Math.floor(Number(parcelas) || 1))
  const lista = useMemo(() => {
    if (forma !== 'prazo' || !(totalNum > 0)) return []
    const resto = dinheiro2(totalNum - entradaNum)
    if (resto <= 0) return []
    const base = Math.floor((resto / nParc) * 100) / 100
    const out: { n: number; venc: string; valor: number }[] = []
    if (entradaNum > 0) out.push({ n: 0, venc: data, valor: entradaNum })
    for (let i = 1; i <= nParc; i++) {
      out.push({ n: i, venc: somaDias(primeiro, (i - 1) * (Number(intervalo) || 30)), valor: i === nParc ? dinheiro2(resto - base * (nParc - 1)) : base })
    }
    return out
  }, [forma, totalNum, entradaNum, nParc, primeiro, intervalo, data])

  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    try {
      if (!(totalNum > 0)) throw new Error('Informe o valor da venda')
      if (frascos > estoque.frascos_disponiveis) {
        throw new Error(`Só há ${caixasEFrascos(estoque.frascos_disponiveis, preco.frascos_por_caixa)} disponível. Confira se a compra foi marcada como recebida.`)
      }
      if (forma === 'prazo' && cliente.id === '') throw new Error('Escolha o cliente para vender a prazo')
      setOcupado(true)
      const desc = produto === 'caixa' ? `${q} caixa${q > 1 ? 's' : ''} fechada${q > 1 ? 's' : ''}` : `${q} frasco${q > 1 ? 's' : ''}`
      const r = await chamar<{ ok: boolean; venda_id: string }>('registrar_venda', {
        p_dados: {
          ...dadosCliente(cliente), frascos, valor_total: dinheiro2(totalNum), forma, data, descricao: desc,
          recebido_agora: forma === 'avista' ? recebido : entradaNum > 0 ? recebido : false,
          entrada: entradaNum, parcelas: nParc, primeiro_vencimento: primeiro, intervalo_dias: Number(intervalo) || 30,
        },
      })
      aoSalvar(r.ok ? (recebido && !ehTes ? 'Venda registrada. O tesoureiro vai confirmar o recebimento.' : 'Venda registrada.') : '')
    } catch (err) {
      setErro(msgErro(err))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <form className="bloco coluna" onSubmit={salvar}>
      <h2 style={{ margin: 0 }}>Nova venda</h2>

      <div className="segmento">
        <button type="button" className={produto === 'caixa' ? 'ativo' : ''} onClick={() => { setProduto('caixa'); setTotalEditado(false) }}>Caixa fechada</button>
        <button type="button" className={produto === 'frasco' ? 'ativo' : ''} onClick={() => { setProduto('frasco'); setTotalEditado(false) }}>Frascos avulsos</button>
      </div>

      <div className="duas">
        <label>{produto === 'caixa' ? 'Quantas caixas' : 'Quantos frascos'}
          <input type="number" min={1} value={qtd} onChange={e => { setQtd(e.target.value); setTotalEditado(false) }} required />
        </label>
        <label>Valor total (R$)
          <input inputMode="decimal" value={totalEditado ? total : String(sugerido).replace('.', ',')}
            onChange={e => { setTotal(e.target.value); setTotalEditado(true) }} required />
        </label>
      </div>
      <p className="rotulo">
        {frascos} frasco{frascos > 1 ? 's' : ''} · preço de tabela {brl(sugerido)}
        {Number.isFinite(totalNum) && totalNum > 0 && <> · lucro estimado <strong className={lucro >= 0 ? 'ok' : 'erro'}>{brl(lucro)}</strong></>}
      </p>

      <SeletorCliente clientes={clientes} valor={cliente} aoMudar={setCliente} obrigatorio={forma === 'prazo'} />

      <div className="segmento">
        <button type="button" className={forma === 'avista' ? 'ativo' : ''} onClick={() => setForma('avista')}>À vista</button>
        <button type="button" className={forma === 'prazo' ? 'ativo' : ''} onClick={() => setForma('prazo')}>A prazo (fiado)</button>
      </div>

      {forma === 'avista' && (
        <label className="marcar">
          <input type="checkbox" checked={recebido} onChange={e => setRecebido(e.target.checked)} />
          {ehTes ? 'O dinheiro já caiu na minha conta' : 'O cliente já pagou (o tesoureiro confirma)'}
        </label>
      )}

      {forma === 'prazo' && (
        <div className="coluna">
          <div className="duas">
            <label>Entrada agora (opcional)<input inputMode="decimal" value={entrada} onChange={e => setEntrada(e.target.value)} placeholder="0,00" /></label>
            <label>Nº de parcelas<input type="number" min={1} max={60} value={parcelas} onChange={e => setParcelas(e.target.value)} required /></label>
          </div>
          <div className="duas">
            <label>1º vencimento<input type="date" value={primeiro} onChange={e => setPrimeiro(e.target.value)} required /></label>
            <label>A cada
              <select value={intervalo} onChange={e => setIntervalo(e.target.value)}>
                <option value="7">7 dias</option><option value="15">15 dias</option><option value="30">30 dias</option>
              </select>
            </label>
          </div>
          {entradaNum > 0 && (
            <label className="marcar">
              <input type="checkbox" checked={recebido} onChange={e => setRecebido(e.target.checked)} />
              {ehTes ? 'A entrada já caiu na minha conta' : 'O cliente já pagou a entrada (o tesoureiro confirma)'}
            </label>
          )}
          {lista.length > 0 && (
            <div className="previa">
              {lista.map(p => (
                <div className="linha" key={p.n}><span>{p.n === 0 ? 'Entrada' : `Parcela ${p.n}`} · {dataBR(p.venc)}</span><strong>{brl(p.valor)}</strong></div>
              ))}
            </div>
          )}
        </div>
      )}

      <label>Data da venda<input type="date" value={data} onChange={e => setData(e.target.value)} required /></label>
      {erro && <p className="erro">{erro}</p>}
      <button className="grande" disabled={ocupado}>Registrar venda</button>
    </form>
  )
}

function CartaoVenda({ v, ehTes, aoMudar }: { v: Venda; ehTes: boolean; aoMudar: (msg?: string) => void }) {
  const [aberto, setAberto] = useState(false)
  const [erro, setErro] = useState('')
  const pago = v.venda_parcelas.reduce((t, p) => t + Number(p.pago_valor), 0)
  const falta = v.venda_parcelas.reduce((t, p) => t + restante(p), 0)
  const hoje = hojeISO()
  const atrasada = v.venda_parcelas.some(p => restante(p) > 0.004 && p.vencimento && p.vencimento < hoje)
  const nome = v.clientes?.nome ?? 'Balcão'

  async function cancelar() {
    if (!confirm('Cancelar esta venda? Os frascos voltam para o estoque.')) return
    try {
      await chamar('cancelar_venda', { p_venda: v.id, p_motivo: null })
      aoMudar()
    } catch (e) {
      setErro(msgErro(e))
    }
  }

  return (
    <div className="bloco">
      <button className="cabeca" onClick={() => setAberto(!aberto)}>
        <div>
          <strong>{nome}</strong>
          <div className="rotulo">{v.descricao} · {dataBR(v.data)}{v.origem === 'anterior' ? ' · anterior ao app' : ''}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div><strong>{brl(v.valor_total)}</strong></div>
          {v.cancelada ? <span className="etiqueta atraso">cancelada</span>
            : falta <= 0.004 ? <span className="etiqueta">paga</span>
            : <span className={`etiqueta ${atrasada ? 'atraso' : 'espera'}`}>{atrasada ? 'atrasada · ' : 'falta '}{brl(falta)}</span>}
        </div>
      </button>
      {aberto && !v.cancelada && (
        <div className="detalhe">
          {[...v.venda_parcelas].sort((a, b) => a.numero - b.numero).map(p => {
            const s = situacao(p)
            const falta1 = restante(p)
            return (
              <div className="linha" key={p.id} style={{ display: 'block' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>Parcela {p.numero}{p.vencimento ? ` · ${dataBR(p.vencimento)}` : ''}</span>
                  <span>{brl(p.valor)} <span className={`etiqueta ${s.classe}`}>{s.rotulo}</span></span>
                </div>
                {falta1 > 0.004 && (
                  <div className="acoes">
                    <Receber restante={falta1} ehTesoureiro={ehTes}
                      enviar={async (valor, data) => {
                        const m = mensagemResultado(await operar('pagamento_venda', { parcela_id: p.id, valor, data }, `Recebimento de ${nome}: ${v.descricao ?? 'venda'}`), 'Recebimento registrado.')
                        aoMudar(m)
                        return m
                      }} />
                    <BotaoZap fone={v.clientes?.telefone} texto="Cobrar no WhatsApp"
                      mensagem={`Olá ${nome}, tudo bem? Passando para lembrar do pagamento de ${brl(falta1)} (${v.descricao ?? 'perfumes'})${p.vencimento ? `, com vencimento em ${dataBR(p.vencimento)}` : ''}. Qualquer dúvida é só falar. Obrigado!`} />
                  </div>
                )}
              </div>
            )
          })}
          {erro && <p className="erro">{erro}</p>}
          {pago === 0 && v.origem === 'estoque' && <button className="link pequeno" onClick={cancelar}>Cancelar venda</button>}
        </div>
      )}
    </div>
  )
}

export default function Vendas({ socio, aoMudar }: { socio: Socio; aoMudar: () => void }) {
  const [vendas, setVendas] = useState<Venda[]>([])
  const [clientes, setClientes] = useState<ClienteLista[]>([])
  const [preco, setPreco] = useState<PrecosPerfume>(precosPadrao)
  const [estoque, setEstoque] = useState<Estoque>({ frascos_disponiveis: 0, frascos_em_transito: 0, valor_custo: 0 })
  const [novo, setNovo] = useState(false)
  const [aviso, setAviso] = useState('')
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    try {
      const [v, c, e, p] = await Promise.all([
        supabase.from('vendas').select('id,data,descricao,valor_total,forma,cancelada,origem,clientes(nome,telefone),venda_parcelas(*)')
          .order('data', { ascending: false }).order('criado_em', { ascending: false }).limit(40),
        supabase.from('clientes').select('id,nome,telefone').order('nome'),
        supabase.from('v_estoque').select('*').maybeSingle(),
        carregarPrecos(),
      ])
      if (v.error) throw v.error
      if (c.error) throw c.error
      if (e.error) throw e.error
      setVendas((v.data ?? []) as unknown as Venda[])
      setClientes((c.data ?? []) as ClienteLista[])
      if (e.data) setEstoque(e.data as Estoque)
      setPreco(p)
    } catch (err) {
      setErro(msgErro(err))
    }
  }, [])

  useEffect(() => { carregar() }, [carregar])

  const mudou = (msg?: string) => { if (msg) setAviso(msg); carregar(); aoMudar() }
  const abertas = vendas.filter(v => !v.cancelada && v.venda_parcelas.some(p => restante(p) > 0.004))
  const demais = vendas.filter(v => !abertas.includes(v))

  return (
    <div className="coluna">
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="ok">{aviso}</p>}

      <div className="bloco resumo">
        <div>
          <div className="rotulo">Em estoque para vender</div>
          <div className="numero" style={{ fontSize: '1.3rem' }}>{caixasEFrascos(estoque.frascos_disponiveis, preco.frascos_por_caixa)}</div>
          {estoque.frascos_em_transito > 0 && <div className="rotulo alerta">+ {caixasEFrascos(estoque.frascos_em_transito, preco.frascos_por_caixa)} a caminho</div>}
        </div>
        <div className="rotulo" style={{ textAlign: 'right' }}>
          Caixa fechada {brl(preco.preco_caixa)}<br />Frasco {brl(preco.preco_frasco)}
        </div>
      </div>

      {!novo && <button className="grande" onClick={() => { setNovo(true); setAviso('') }}>+ Nova venda</button>}
      {novo && (
        <>
          <FormVenda socio={socio} clientes={clientes} preco={preco} estoque={estoque}
            aoSalvar={msg => { setNovo(false); mudou(msg) }} />
          <button className="link" onClick={() => setNovo(false)}>Fechar</button>
        </>
      )}

      <h2>A receber</h2>
      {abertas.length === 0 && <Vazio>Nenhuma venda em aberto.</Vazio>}
      {abertas.map(v => <CartaoVenda key={v.id} v={v} ehTes={socio.papel === 'tesoureiro'} aoMudar={mudou} />)}

      <h2>Vendas encerradas</h2>
      {demais.length === 0 && <Vazio>Nada por aqui ainda.</Vazio>}
      {demais.map(v => <CartaoVenda key={v.id} v={v} ehTes={socio.papel === 'tesoureiro'} aoMudar={mudou} />)}
    </div>
  )
}
