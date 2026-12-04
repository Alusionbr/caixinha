# Plano do app

Resumo das regras do negócio, da arquitetura e das fórmulas. O plano completo e ilustrado foi escrito no documento "Plano do App — Caixinha de Investimento".

## Regras atuais

| Regra | Valor |
| --- | --- |
| Sócios | 2 |
| Aporte semanal | R$ 200 por sócio (R$ 400 no total), de quarta a sexta |
| Atraso de aporte | Acumula para a semana seguinte, sem multa |
| Participação | Proporcional ao total aportado por cada sócio |
| Lucro | Fica na caixinha para reinvestir (regra pode mudar) |
| Caixa de perfumes | Custo de R$ 600, 4 frascos; venda fechada R$ 720, frasco R$ 200 (chave `perfume_precos`) |
| Vendas | Preço livre, à vista ou a prazo (entrada, N parcelas, intervalo em dias) com cliente e telefone |
| Empréstimos | Para clientes; juros simples, composto ou fixo; taxa padrão 30% ao mês (chave `juros_emprestimo`) |
| Quem move dinheiro | Só o tesoureiro. O outro sócio cria pedidos que o tesoureiro aprova |
| Atraso de empréstimo e venda | Aparece como atrasado no Início, com botão de cobrança pelo WhatsApp |

Todas as regras ficam na tabela `regras` com vigência (`vigente_de`, `vigente_ate`) e podem mudar sem alterar o código.

## Princípios

1. **Livro-caixa único.** Toda entrada e saída é uma linha em `movimentacoes`. Saldos e relatórios são calculados, nunca digitados.
2. **Sem apagar.** Correção é estorno: uma linha inversa com `estorno_de` apontando para a original, do mesmo tipo.
3. **Regras versionadas.** Regra nova encerra a antiga com `vigente_ate`.
4. **Investimentos plugáveis.** Mercadoria, empréstimo e outros compartilham a tabela `investimentos`; cada tipo acrescenta campos próprios. Negócio novo começa em `campos_extras`.

## Modelo de dados (schema `caixinha`)

| Tabela | Guarda |
| --- | --- |
| `socios` | Os sócios, ligados ao login do Supabase |
| `contas` | Onde o dinheiro está |
| `regras` | Regras com vigência |
| `semanas` | Ciclos de aporte (quarta a sexta) |
| `aportes` | Aporte de cada sócio |
| `investimentos` | Base de todo investimento |
| `mercadoria_lotes`, `mercadoria_fracoes` | Lote comprado e suas partes vendáveis |
| `emprestimos`, `emprestimo_parcelas` | Empréstimos, parcelas numeradas e vínculo com o cliente |
| `clientes` | Nome e telefone de quem compra ou toma empréstimo |
| `vendas`, `venda_parcelas` | Vendas (à vista ou a prazo), parcelas e quanto já foi pago |
| `pedidos` | Pedidos de um sócio que o tesoureiro aprova ou recusa |
| `movimentacoes` | Livro-caixa |
| `config` | Código de convite (inacessível pela API) |

Views de cálculo: `v_mov_calc`, `v_saldo_contas`, `v_resultado_investimento`, `v_composicao_patrimonio`, `v_patrimonio_atual`, `v_patrimonio_semanal`, `v_participacao_socios`, `v_estoque`, `v_a_receber`, `v_resultado_lote`.

## Papéis e permissões

- Papéis em `socios.papel`: `tesoureiro` (guarda o dinheiro) e `socio`.
- Os sócios só têm `select` nas tabelas. Escrever é sempre por função do banco (`security definer`), que confere o papel.
- `registrar_ou_pedir(tipo, dados, descricao)`: tesoureiro executa na hora; o outro sócio gera um pedido. Tipos: `aporte`, `retirada`, `pagamento_venda`, `pagamento_emprestimo`, `compra_caixa`, `emprestimo`.
- `decidir_pedido`, `cancelar_pedido`, `registrar_venda`, `cancelar_venda`, `marcar_lote_recebido`, `garantir_semanas`.
- Lançamento manual direto no livro-caixa: só o tesoureiro.

## Fórmulas

- Patrimônio = caixa + estoque a custo + a receber de clientes (valor de face das parcelas em aberto) + empréstimos em aberto (principal ainda não devolvido). Esta regra substitui a anterior, mais conservadora: agora o que clientes devem por vendas já feitas entra no patrimônio.
- Estoque: sai por lote mais antigo primeiro (FIFO) e só de lotes marcados como recebidos. Custo do frasco = (custo + frete) / frascos do lote.
- Lucro do lote = soma das vendas − (custo + frete).
- Juros do empréstimo, com prazo `n` em meses de 30 dias contado até a última parcela:
  - simples: P × i × n
  - composto: P × ((1 + i)^n − 1)
  - fixo: P × i (cobrado uma vez)
  O total é dividido em parcelas iguais; a última absorve os centavos.
- Cada recebimento de empréstimo devolve principal e juros na mesma proporção; o último fecha a conta exata.
- ROI = (retornos − aplicado) / aplicado.
- Payback = dias entre a primeira saída de dinheiro e a data em que as entradas acumuladas igualam o valor aplicado.
- Rentabilidade mensal = (1 + ROI)^(30 / dias) − 1.

## Tipos de movimentação

`aporte`, `compra_mercadoria`, `frete`, `venda`, `emprestimo_saida`, `emprestimo_recebimento`, `juros`, `multa`, `retirada`, `ajuste`, `estorno`, `outro_investimento`, `outro_retorno`.

O saldo inicial anterior ao app entra como `ajuste` de entrada na data de início.
