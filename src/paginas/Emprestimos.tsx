import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabase'
import type { Socio } from '../App'
import { carregarTaxaPadrao, mensagemResultado, operar } from '../dados'
import { BotaoZap, Receber, SeletorCliente, Vazio, clienteVazio } from '../componentes'
import type { ClienteForm, ClienteLista } from '../componentes'
import { brl, dataBR, diasEntre, hojeISO, msgErro, paraNumero, restante, situacao, somaDias } from '../util'

type Parc = { id: string; numero: number | null; vencimento: string; valor: number; pago_valor: number; pago_em: string | null }
type Emp = {
  investimento_id: string; tipo_juros: 'simples' | 'composto' | 'fixo'; taxa: number; prazo_dias: number | null
  investimentos: { nome: string; status: string; valor_aplicado: number; aplicado_em: string } | null
  clientes: { nome: string; telefone: string | null } | null
  tomador: string
  emprestimo_parcelas: Parc[]
}

const nomeJuros = { simples: 'Juros simples', composto: 'Juros compostos', fixo: 'Juros fixo (uma vez só)' } as const
const dinheiro2 = (n: number) => Math.round(n * 100) / 100

// Mesma conta que o banco faz: prazo em meses de 30 dias, contado até a última parcela
export function calcularEmprestimo(valor: number, taxa: number, tipo: 'simples' | 'composto' | 'fixo', dias: number, parcelas: number) {
  if (!(valor > 0) || !(dias > 0) || taxa < 0) return null
  const juros = dinheiro2(tipo === 'simples' ? valor * taxa * dias / 30 : tipo === 'composto' ? valor * (Math.pow(1 + taxa, dias / 30) - 1) : valor * taxa)
  const total = dinheiro2(valor + juros)
  const base = Math.floor((total / parcelas) * 100) / 100
  return { juros, total, base, ultima: dinheiro2(total - base * (parcelas - 1)) }
}

function FormEmprestimo({ socio, clientes, taxaPadrao, aoSalvar }: {
  socio: Socio; clientes: ClienteLista[]; taxaPadrao: number; aoSalvar: (msg: string) => void
}) {
  const ehTes = socio.papel === 'tesoureiro'
  const [cliente, setCliente] = useState<ClienteForm>(clienteVazio)
  const [valor, setValor] = useState('')
  const [taxa, setTaxa] = useState(String(taxaPadrao * 100).replace('.', ','))
  const [tipo, setTipo] = useState<'simples' | 'composto' | 'fixo'>('simples')
  const [parcelas, setParcelas] = useState('1')
  const [data, setData] = useState(hojeISO())
  const [primeiro, setPrimeiro] = useState(somaDias(hojeISO(), 30))
  const [intervalo, setIntervalo] = useState('30')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => { setTaxa(String(Math.round(taxaPadrao * 10000) / 100).replace('.', ',')) }, [taxaPadrao])

  const v = paraNumero(valor)
  const t = paraNumero(taxa) / 100
  const n = Math.max(1, Math.floor(Number(parcelas) || 1))
  const dias = diasEntre(data, somaDias(primeiro, (n - 1) * (Number(intervalo) || 30)))
  const calc = useMemo(() => calcularEmprestimo(v, t, tipo, dias, n), [v, t, tipo, dias, n])

  async function salvar(e: React.FormEvent) {
    e.preventDefault()
    setErro('')
    try {
      if (!cliente.id || cliente.id === '') throw new Error('Escolha o cliente')
      if (!(v > 0)) throw new Error('Informe o valor emprestado')
      if (!(t >= 0)) throw new Error('Informe a taxa de juros')
      if (dias < 1) throw new Error('O primeiro vencimento precisa ser depois da data do empréstimo')
      setOcupado(true)
      let clienteId = cliente.id
      if (clienteId === '__novo') {
        if (!cliente.nome.trim()) throw new Error('Informe o nome do cliente')
        const r = await supabase.from('clientes').insert({ nome: cliente.nome.trim(), telefone: cliente.telefone.trim() || null }).select('id').single()
        if (r.error) throw r.error
        clienteId = (r.data as { id: string }).id
      }
      const nome = clientes.find(c => c.id === clienteId)?.nome ?? cliente.nome
      const r = await operar('emprestimo', {
        cliente_id: clienteId, valor: dinheiro2(v), taxa: t, tipo_juros: tipo, parcelas: n,
        primeiro_vencimento: primeiro, intervalo_dias: Number(intervalo) || 30, data,
      }, `Empréstimo para ${nome}`)
      aoSalvar(mensagemResultado(r, 'Empréstimo registrado. O valor saiu do caixa.'))
    } catch (err) {
      setErro(msgErro(err))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <form className="bloco coluna" onSubmit={salvar}>
      <h2 style={{ margin: 0 }}>Novo empréstimo</h2>
      <SeletorCliente clientes={clientes} valor={cliente} aoMudar={setCliente} obrigatorio />
      <div className="duas">
        <label>Valor emprestado (R$)<input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} required /></label>
        <label>Juros ao mês (%)<input inputMode="decimal" value={taxa} onChange={e => setTaxa(e.target.value)} required /></label>
      </div>
      <label>Como cobrar os juros
        <select value={tipo} onChange={e => setTipo(e.target.value as typeof tipo)}>
          <option value="simples">Simples: taxa × meses</option>
          <option value="composto">Composto: juros sobre juros</option>
          <option value="fixo">Fixo: taxa cobrada uma vez só</option>
        </select>
      </label>
      <div className="duas">
        <label>Nº de parcelas<input type="number" min={1} max={60} value={parcelas} onChange={e => setParcelas(e.target.value)} required /></label>
        <label>A cada
          <select value={intervalo} onChange={e => setIntervalo(e.target.value)}>
            <option value="7">7 dias</option><option value="15">15 dias</option><option value="30">30 dias</option>
          </select>
        </label>
      </div>
      <div className="duas">
        <label>Data do empréstimo<input type="date" value={data} onChange={e => setData(e.target.value)} required /></label>
        <label>1º vencimento<input type="date" value={primeiro} onChange={e => setPrimeiro(e.target.value)} required /></label>
      </div>
      {calc && dias > 0 && (
        <div className="previa">
          <div className="linha"><span>Prazo até a última parcela</span><strong>{dias} dias</strong></div>
          <div className="linha"><span>Juros</span><strong>{brl(calc.juros)}</strong></div>
          <div className="linha"><span>Total a receber</span><strong>{brl(calc.total)}</strong></div>
          <div className="linha"><span>{n} parcela{n > 1 ? 's' : ''}</span><strong>{brl(calc.base)}{n > 1 && calc.ultima !== calc.base ? ` (última ${brl(calc.ultima)})` : ''}</strong></div>
        </div>
      )}
      {!ehTes && <p className="rotulo">Como o dinheiro está na conta do tesoureiro, ele precisa aprovar este empréstimo antes de valer.</p>}
      {erro && <p className="erro">{erro}</p>}
      <button className="grande" disabled={ocupado}>{ehTes ? 'Registrar empréstimo' : 'Pedir aprovação'}</button>
    </form>
  )
}

function CartaoEmprestimo({ e, ehTes, aoMudar }: { e: Emp; ehTes: boolean; aoMudar: (msg?: string) => void }) {
  const [aberto, setAberto] = useState(false)
  const parcelas = [...e.emprestimo_parcelas].sort((a, b) => (a.numero ?? 0) - (b.numero ?? 0))
  const falta = parcelas.reduce((t, p) => t + restante(p), 0)
  const total = parcelas.reduce((t, p) => t + Number(p.valor), 0)
  const hoje = hojeISO()
  const atrasado = parcelas.some(p => restante(p) > 0.004 && p.vencimento < hoje)
  const nome = e.clientes?.nome ?? e.tomador
  const quitado = falta <= 0.004

  return (
    <div className="bloco">
      <button className="cabeca" onClick={() => setAberto(!aberto)}>
        <div>
          <strong>{nome}</strong>
          <div className="rotulo">{brl(e.investimentos?.valor_aplicado)} em {dataBR(e.investimentos?.aplicado_em)} · {nomeJuros[e.tipo_juros]} {(Number(e.taxa) * 100).toLocaleString('pt-BR')}%</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div><strong>{brl(total)}</strong></div>
          {quitado ? <span className="etiqueta">quitado</span>
            : <span className={`etiqueta ${atrasado ? 'atraso' : 'espera'}`}>{atrasado ? 'atrasado · ' : 'falta '}{brl(falta)}</span>}
        </div>
      </button>
      {aberto && (
        <div className="detalhe">
          {parcelas.map(p => {
            const s = situacao(p)
            const falta1 = restante(p)
            return (
              <div className="linha" key={p.id} style={{ display: 'block' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span>Parcela {p.numero ?? 1} · {dataBR(p.vencimento)}</span>
                  <span>{brl(p.valor)} <span className={`etiqueta ${s.classe}`}>{s.rotulo}</span></span>
                </div>
                {falta1 > 0.004 && (
                  <div className="acoes">
                    <Receber restante={falta1} ehTesoureiro={ehTes}
                      enviar={async (valor, data) => {
                        const m = mensagemResultado(await operar('pagamento_emprestimo', { parcela_id: p.id, valor, data }, `Recebimento de ${nome}: empréstimo`), 'Recebimento registrado.')
                        aoMudar(m)
                        return m
                      }} />
                    <BotaoZap fone={e.clientes?.telefone} texto="Cobrar no WhatsApp"
                      mensagem={`Olá ${nome}, tudo bem? Passando para lembrar da parcela do empréstimo no valor de ${brl(falta1)}, com vencimento em ${dataBR(p.vencimento)}. Qualquer dúvida é só falar. Obrigado!`} />
                  </div>
                )}
              </div>
            )
          })}
          <p className="rotulo">Principal {brl(e.investimentos?.valor_aplicado)} · juros previstos {brl(total - Number(e.investimentos?.valor_aplicado ?? 0))}</p>
        </div>
      )}
    </div>
  )
}

export default function Emprestimos({ socio, aoMudar }: { socio: Socio; aoMudar: () => void }) {
  const [lista, setLista] = useState<Emp[]>([])
  const [clientes, setClientes] = useState<ClienteLista[]>([])
  const [taxa, setTaxa] = useState(0.3)
  const [novo, setNovo] = useState(false)
  const [aviso, setAviso] = useState('')
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    try {
      const [e, c, t] = await Promise.all([
        supabase.from('emprestimos').select('investimento_id,tipo_juros,taxa,prazo_dias,tomador,investimentos(nome,status,valor_aplicado,aplicado_em),clientes(nome,telefone),emprestimo_parcelas(*)'),
        supabase.from('clientes').select('id,nome,telefone').order('nome'),
        carregarTaxaPadrao(),
      ])
      if (e.error) throw e.error
      if (c.error) throw c.error
      setLista(((e.data ?? []) as unknown as Emp[]).sort((a, b) => (b.investimentos?.aplicado_em ?? '').localeCompare(a.investimentos?.aplicado_em ?? '')))
      setClientes((c.data ?? []) as ClienteLista[])
      setTaxa(t)
    } catch (err) {
      setErro(msgErro(err))
    }
  }, [])

  useEffect(() => { carregar() }, [carregar])
  const mudou = (msg?: string) => { if (msg) setAviso(msg); carregar(); aoMudar() }

  const abertos = lista.filter(e => e.emprestimo_parcelas.some(p => restante(p) > 0.004))
  const encerrados = lista.filter(e => !abertos.includes(e))
  const emAberto = abertos.reduce((t, e) => t + e.emprestimo_parcelas.reduce((s, p) => s + restante(p), 0), 0)

  return (
    <div className="coluna">
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="ok">{aviso}</p>}
      <div className="bloco resumo">
        <div>
          <div className="rotulo">Falta receber de empréstimos</div>
          <div className="numero" style={{ fontSize: '1.3rem' }}>{brl(emAberto)}</div>
        </div>
        <div className="rotulo" style={{ textAlign: 'right' }}>{abertos.length} em andamento</div>
      </div>

      {!novo && <button className="grande" onClick={() => { setNovo(true); setAviso('') }}>+ Novo empréstimo</button>}
      {novo && (
        <>
          <FormEmprestimo socio={socio} clientes={clientes} taxaPadrao={taxa} aoSalvar={msg => { setNovo(false); mudou(msg) }} />
          <button className="link" onClick={() => setNovo(false)}>Fechar</button>
        </>
      )}

      <h2>Em andamento</h2>
      {abertos.length === 0 && <Vazio>Nenhum empréstimo em aberto.</Vazio>}
      {abertos.map(e => <CartaoEmprestimo key={e.investimento_id} e={e} ehTes={socio.papel === 'tesoureiro'} aoMudar={mudou} />)}

      <h2>Quitados</h2>
      {encerrados.length === 0 && <Vazio>Nada por aqui ainda.</Vazio>}
      {encerrados.map(e => <CartaoEmprestimo key={e.investimento_id} e={e} ehTes={socio.papel === 'tesoureiro'} aoMudar={mudou} />)}
    </div>
  )
}
