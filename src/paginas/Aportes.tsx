import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../supabase'
import type { Socio } from '../App'
import { chamar, mensagemResultado, operar } from '../dados'
import { brl, dataBR, hojeISO, inicioSemana, msgErro, paraNumero } from '../util'

type SocioLista = { id: string; nome: string }
type Aporte = { id: string; socio_id: string; valor: number; pago_em: string; extra: boolean; semana_id: string | null; anterior: boolean }
type Semana = { id: string; inicio: string; fim: string; valor_esperado: number }

export default function Aportes({ socio, aoMudar }: { socio: Socio; aoMudar: () => void }) {
  const ehTes = socio.papel === 'tesoureiro'
  const [socios, setSocios] = useState<SocioLista[]>([])
  const [aportes, setAportes] = useState<Aporte[]>([])
  const [semanas, setSemanas] = useState<Semana[]>([])
  const [valorPadrao, setValorPadrao] = useState(200)
  const [socioForm, setSocioForm] = useState(socio.id)
  const [valor, setValor] = useState('200')
  const [data, setData] = useState(hojeISO())
  const [extra, setExtra] = useState(false)
  const [aviso, setAviso] = useState('')
  const [erro, setErro] = useState('')
  const hoje = hojeISO()

  const carregar = useCallback(async () => {
    try {
      await chamar('garantir_semanas', { p_hoje: hojeISO() })
      const [r, s, a, w] = await Promise.all([
        supabase.from('regras').select('parametros').eq('chave', 'aporte_semanal').is('vigente_ate', null).maybeSingle(),
        supabase.from('socios').select('id,nome').order('criado_em'),
        supabase.from('aportes').select('*').order('pago_em', { ascending: false }),
        supabase.from('semanas').select('*').order('inicio', { ascending: false }),
      ])
      for (const x of [s, a, w]) if (x.error) throw x.error
      setValorPadrao(Number((r.data as { parametros: { valor_por_socio?: number } } | null)?.parametros?.valor_por_socio ?? 200))
      setSocios((s.data ?? []) as SocioLista[])
      setAportes((a.data ?? []) as Aporte[])
      setSemanas((w.data ?? []) as Semana[])
    } catch (e) {
      setErro(msgErro(e))
    }
  }, [])

  useEffect(() => { carregar() }, [carregar])
  useEffect(() => { setValor(String(valorPadrao)) }, [valorPadrao])

  async function registrar(e: React.FormEvent) {
    e.preventDefault()
    setErro(''); setAviso('')
    try {
      const v = paraNumero(valor)
      if (!(v > 0)) throw new Error('Informe um valor maior que zero')
      const r = await operar('aporte', { socio_id: ehTes ? socioForm : socio.id, valor: v, data, extra },
        extra ? 'Aporte extra' : 'Aporte semanal')
      setAviso(mensagemResultado(r, 'Aporte registrado.'))
      await carregar()
      aoMudar()
    } catch (err) {
      setErro(msgErro(err))
    }
  }

  // Situação de cada sócio: aportes regulares recebidos x total devido até a semana atual
  const situacao = socios.map(s => {
    const regulares = aportes.filter(a => a.socio_id === s.id && !a.extra)
    const pago = regulares.reduce((t, a) => t + Number(a.valor), 0)
    const devido = semanas.reduce((t, w) => t + Number(w.valor_esperado), 0)
    const atual = semanas.find(w => w.inicio === inicioSemana(hoje))
    const pagoAtual = atual ? regulares.filter(a => inicioSemana(a.pago_em) === atual.inicio).reduce((t, a) => t + Number(a.valor), 0) : 0
    const prazoPassou = atual ? hoje > atual.fim : false
    const emAberto = Math.max(0, devido - pago - (prazoPassou ? 0 : Number(atual?.valor_esperado ?? 0) - pagoAtual))
    return { s, pago, devido, pagoAtual, esperadoAtual: Number(atual?.valor_esperado ?? valorPadrao), prazoPassou, emAberto }
  })
  const atual = semanas.find(w => w.inicio === inicioSemana(hoje))

  return (
    <div className="coluna">
      {erro && <p className="erro">{erro}</p>}
      {aviso && <p className="ok">{aviso}</p>}
      <div className="bloco">
        <h2 style={{ marginTop: 0 }}>Semana atual</h2>
        <p className="rotulo">{atual ? `Quarta ${dataBR(atual.inicio)} a sexta ${dataBR(atual.fim)}` : '—'} · {brl(valorPadrao)} por sócio</p>
        {situacao.map(x => {
          const pago = x.pagoAtual >= x.esperadoAtual
          return (
            <div className="linha" key={x.s.id}>
              <div>
                <div>{x.s.nome}</div>
                {x.emAberto > 0 && <div className="rotulo alerta">Em atraso acumulado: {brl(x.emAberto)}</div>}
              </div>
              {pago
                ? <span className="etiqueta">pago</span>
                : x.prazoPassou ? <span className="etiqueta atraso">atrasado</span> : <span className="etiqueta espera">pendente</span>}
            </div>
          )
        })}
      </div>

      <form className="bloco coluna" onSubmit={registrar}>
        <h2 style={{ margin: 0 }}>Registrar aporte</h2>
        {ehTes ? (
          <label>Sócio
            <select value={socioForm} onChange={e => setSocioForm(e.target.value)}>
              {socios.map(s => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </select>
          </label>
        ) : <p className="rotulo">O dinheiro entra na conta do tesoureiro. Depois de transferir, avise por aqui para ele confirmar.</p>}
        <div className="duas">
          <label>Valor (R$)<input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} required /></label>
          <label>Data<input type="date" value={data} onChange={e => setData(e.target.value)} required /></label>
        </div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={extra} onChange={e => setExtra(e.target.checked)} />
          Aporte extra (fora do compromisso semanal)
        </label>
        <button>{ehTes ? 'Registrar' : 'Avisar o tesoureiro'}</button>
      </form>

      <div className="bloco">
        <h2 style={{ marginTop: 0 }}>Histórico</h2>
        {aportes.length === 0 && <p className="suave">Nenhum aporte registrado.</p>}
        {aportes.slice(0, 30).map(a => (
          <div className="linha" key={a.id}>
            <span>{socios.find(s => s.id === a.socio_id)?.nome ?? '—'} · {dataBR(a.pago_em)}{a.extra ? ' · extra' : ''}{a.anterior ? ' · saldo inicial' : ''}</span>
            <span>{brl(a.valor)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
