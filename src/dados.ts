import { supabase } from './supabase'

// Chama uma função do banco (RPC). Erros viram exceção com a mensagem em português.
export async function chamar<T = unknown>(nome: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(nome, args ?? {})
  if (error) throw error
  return data as T
}

export type TipoPedido = 'aporte' | 'retirada' | 'pagamento_venda' | 'pagamento_emprestimo' | 'compra_caixa' | 'emprestimo'
export type RespOperacao = { ok: boolean; pendente?: boolean; pedido_id?: string; [k: string]: unknown }

// Tesoureiro: executa na hora. Outro sócio: vira pedido para o tesoureiro aprovar.
export const operar = (tipo: TipoPedido, dados: Record<string, unknown>, descricao?: string) =>
  chamar<RespOperacao>('registrar_ou_pedir', { p_tipo: tipo, p_dados: dados, p_descricao: descricao ?? null })

export const mensagemResultado = (r: RespOperacao, feito: string) =>
  r.pendente ? 'Pedido enviado. O tesoureiro precisa aprovar para valer no caixa.' : feito

// Preços e regras do negócio (tabela regras, com vigência)
export type PrecosPerfume = { custo_caixa: number; preco_caixa: number; preco_frasco: number; frascos_por_caixa: number }
export const precosPadrao: PrecosPerfume = { custo_caixa: 600, preco_caixa: 720, preco_frasco: 200, frascos_por_caixa: 4 }

export async function carregarPrecos(): Promise<PrecosPerfume> {
  const r = await supabase.from('regras').select('parametros').eq('chave', 'perfume_precos').is('vigente_ate', null).maybeSingle()
  return { ...precosPadrao, ...((r.data as { parametros: Partial<PrecosPerfume> } | null)?.parametros ?? {}) }
}

export async function carregarTaxaPadrao(): Promise<number> {
  const r = await supabase.from('regras').select('parametros').eq('chave', 'juros_emprestimo').is('vigente_ate', null).maybeSingle()
  return Number((r.data as { parametros: { taxa?: number } } | null)?.parametros?.taxa ?? 0.3)
}
