import { useEffect, useState } from 'react'
import { supabase } from '../supabase'
import type { Socio } from '../App'
import { BotaoZap } from '../componentes'
import { brl, dataBR, diasEntre, hojeISO, msgErro, pct, somaDias } from '../util'

type Comp = { componente: string; valor: number }
type Sem = { semana_inicio: string; caixa: number; capital_aplicado: number; patrimonio: number }
type Part = { id: string; nome: string; total_aportado: number; participacao: number | null }
type Receb = {
  origem: 'venda' | 'emprestimo'; parcela_id: string; cliente: string | null; telefone: string | null
  numero: number; total_parcelas: number; vencimento: string | null; restante: number; descricao: string | null
}
type LotePendente = { investimento_id: string; previsao_entrega: string | null; pago_em: string; investimentos: { nome: string } | null }

const nomeComp: Record<string, string> = {
  caixa: 'Dinheiro em caixa',
  mercadoria: 'Estoque (a custo)',
  a_receber: 'A receber de vendas',
  emprestimo: 'Empréstimos em aberto',
  outro: 'Outros negócios',
}

export default function Painel({ socio, irPara }: {
  socio: Socio
  irPara: (a: 'vendas' | 'emprestimos' | 'pedidos' | 'aportes' | 'estoque' | 'clientes' | 'livro') => void
}) {
  const [patrimonio, setPatrimonio] = useState(0)
  const [comp, setComp] = useState<Comp[]>([])
  const [semanas, setSemanas] = useState<Sem[]>([])
  const [socios, setSocios] = useState<Part[]>([])
  const [receber, setReceber] = useState<Receb[]>([])
  const [pendentes, setPendentes] = useState<LotePendente[]>([])
  const [pedidos, setPedidos] = useState(0)
  const [erro, setErro] = useState('')

  useEffect(() => {
    ;(async () => {
      try {
        const [a, b, c, d, e, f, g] = await Promise.all([
          supabase.from('v_patrimonio_atual').select('patrimonio').maybeSingle(),
          supabase.from('v_composicao_patrimonio').select('componente,valor'),
          supabase.from('v_patrimonio_semanal').select('*').order('semana_inicio'),
          supabase.from('v_participacao_socios').select('*'),
          supabase.from('mercadoria_lotes').select('investimento_id,previsao_entrega,pago_em,investimentos(nome)').is('recebido_em', null),
          supabase.from('v_a_receber').select('origem,parcela_id,cliente,telefone,numero,total_parcelas,vencimento,restante,descricao').order('vencimento', { nullsFirst: false }),
          supabase.from('pedidos').select('id', { count: 'exact', head: true }).eq('status', 'pendente'),
        ])
        for (const r of [a, b, c, d, e, f, g]) if (r.error) throw r.error
        setPatrimonio(Number((a.data as { patrimonio: number } | null)?.patrimonio ?? 0))
        setComp(((b.data ?? []) as Comp[]).filter(x => Number(x.valor) !== 0 || x.componente === 'caixa'))
        setSemanas((c.data ?? []) as Sem[])
        setSocios((d.data ?? []) as Part[])
        setPendentes((e.data ?? []) as unknown as LotePendente[])
        setReceber((f.data ?? []) as Receb[])
        setPedidos(g.count ?? 0)
      } catch (err) {
        setErro(msgErro(err))
      }
    })()
  }, [])

  const hoje = hojeISO()
  const limite = somaDias(hoje, 7)
  const atrasados = receber.filter(r => r.vencimento && r.vencimento < hoje)
  const proximos = receber.filter(r => !r.vencimento || (r.vencimento >= hoje && r.vencimento <= limite))
  const totalAtraso = atrasados.reduce((t, r) => t + Number(r.restante), 0)
  const ultimas = semanas.slice(-8)
  const maximo = Math.max(1, ...ultimas.map(s => Number(s.patrimonio)))

  const linhaReceb = (r: Receb) => (
    <div className="linha" key={r.parcela_id}>
      <div>
        <div>{r.cliente ?? 'Sem nome'} · {r.origem === 'venda' ? 'venda' : 'empréstimo'}</div>
        <div className="rotulo">
          {r.vencimento ? `${dataBR(r.vencimento)}${r.vencimento < hoje ? ` · ${diasEntre(r.vencimento, hoje)} dia(s) de atraso` : ''}` : 'sem data combinada'}
          {r.total_parcelas > 1 ? ` · parcela ${r.numero}/${r.total_parcelas}` : ''}
        </div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <strong>{brl(r.restante)}</strong>
        <div><BotaoZap fone={r.telefone} texto="Cobrar"
          mensagem={`Olá ${r.cliente ?? ''}, tudo bem? Passando para lembrar do pagamento de ${brl(r.restante)}${r.vencimento ? ` (vencimento ${dataBR(r.vencimento)})` : ''}. Qualquer dúvida é só falar. Obrigado!`} /></div>
      </div>
    </div>
  )

  return (
    <div className="coluna">
      {erro && <p className="erro">{erro}</p>}

      {pedidos > 0 && (
        <button className="aviso-topo" onClick={() => irPara('pedidos')}>
          {socio.papel === 'tesoureiro'
            ? `${pedidos} pedido${pedidos > 1 ? 's' : ''} esperando sua decisão`
            : `${pedidos} pedido${pedidos > 1 ? 's' : ''} aguardando o tesoureiro`}
        </button>
      )}

      <div className="bloco">
        <div className="rotulo">Patrimônio da caixinha</div>
        <div className="numero">{brl(patrimonio)}</div>
        <p className="rotulo">Soma do caixa, do estoque a custo, do que clientes ainda devem e dos empréstimos em aberto. O lucro entra quando o dinheiro volta.</p>
      </div>

      <div className="grade">
        {comp.map(c => (
          <div className="bloco" key={c.componente}>
            <div className="rotulo">{nomeComp[c.componente] ?? c.componente}</div>
            <div className="numero" style={{ fontSize: '1.2rem' }}>{brl(c.valor)}</div>
          </div>
        ))}
      </div>

      <div className="grade">
        <button className="atalho" onClick={() => irPara('vendas')}>🧴 Nova venda</button>
        <button className="atalho" onClick={() => irPara('emprestimos')}>🤝 Novo empréstimo</button>
        <button className="atalho" onClick={() => irPara('aportes')}>💵 Aporte da semana</button>
        <button className="atalho" onClick={() => irPara('pedidos')}>📨 {socio.papel === 'tesoureiro' ? 'Pedidos' : 'Pedir dinheiro'}</button>
      </div>

      {atrasados.length > 0 && (
        <div className="bloco">
          <h2 style={{ marginTop: 0 }}>Atrasados · <span className="erro">{brl(totalAtraso)}</span></h2>
          {atrasados.map(linhaReceb)}
        </div>
      )}

      <div className="bloco">
        <h2 style={{ marginTop: 0 }}>Para receber nos próximos 7 dias</h2>
        {proximos.length === 0 && <p className="suave">Nada previsto para esta semana.</p>}
        {proximos.map(linhaReceb)}
      </div>

      {pendentes.length > 0 && (
        <div className="bloco">
          <h2 style={{ marginTop: 0 }}>Mercadorias pagas que ainda não chegaram</h2>
          {pendentes.map(l => {
            const atraso = l.previsao_entrega ? diasEntre(l.previsao_entrega, hoje) : null
            return (
              <div className="linha" key={l.investimento_id}>
                <div>
                  <div>{l.investimentos?.nome ?? 'Lote'}</div>
                  <div className="rotulo">Paga em {dataBR(l.pago_em)} · previsão {dataBR(l.previsao_entrega)}</div>
                </div>
                {atraso !== null && atraso > 0
                  ? <span className="etiqueta atraso">{atraso} dia(s) de atraso</span>
                  : <span className="etiqueta espera">em trânsito</span>}
              </div>
            )
          })}
        </div>
      )}

      <div className="bloco">
        <h2 style={{ marginTop: 0 }}>Crescimento semanal</h2>
        {ultimas.length === 0 && <p className="suave">Ainda não há lançamentos.</p>}
        <div className="barras">
          {ultimas.map(s => (
            <div className="barra" key={s.semana_inicio}>
              <span>{dataBR(s.semana_inicio).slice(0, 5)}</span>
              <div className="trilho"><div className="preenche" style={{ width: `${(Number(s.patrimonio) / maximo) * 100}%` }} /></div>
              <span>{brl(s.patrimonio)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="bloco">
        <h2 style={{ marginTop: 0 }}>Participação dos sócios</h2>
        {socios.map(s => (
          <div className="linha" key={s.id}>
            <span>{s.nome}</span>
            <span>{brl(s.total_aportado)} · {pct(s.participacao)}</span>
          </div>
        ))}
        <p className="rotulo">Conta só os aportes feitos pelo app; o dinheiro que já existia antes entra como saldo inicial.</p>
      </div>
    </div>
  )
}
