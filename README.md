# Caixinha

App web (PWA, feito primeiro para celular e que também funciona no computador) para controlar uma caixinha de investimento entre dois sócios: aportes semanais, compra e venda de perfumes, vendas a prazo para clientes, empréstimos com juros e evolução do patrimônio.

Os dados ficam no Supabase, num schema próprio chamado `caixinha`, separado das demais tabelas do projeto. O acesso é por e-mail e senha, liberado somente para os dois sócios.

## Como a caixinha funciona

- Cada sócio deposita R$ 200 por semana (um na quarta, outro na sexta).
- Compra-se a caixa de perfumes (4 frascos) por R$ 600. Vende-se a caixa fechada por R$ 720 ou cada frasco por R$ 200. Os preços ficam na tabela `regras` e podem ser mudados.
- O dinheiro fica na conta de uma só pessoa, o **tesoureiro**. Só ele move dinheiro no sistema.
- O outro sócio (papel **sócio**) registra vendas, avisa pagamentos e **pede** dinheiro. Tudo que mexe no caixa vira um **pedido** que o tesoureiro aprova.
- Vendas podem ser em preço livre, à vista ou a prazo (com entrada e parcelas), sempre com nome e telefone do cliente quando a prazo. A cobrança sai pelo WhatsApp com mensagem pronta.
- Empréstimos para clientes têm taxa de juros (simples, composto ou fixo) e parcelas com datas definidas.

## Telas

- **Início:** patrimônio e sua composição, pedidos aguardando, atrasados, o que vence nos próximos 7 dias, mercadoria a caminho, crescimento semanal e participação dos sócios.
- **Vendas:** nova venda (caixa ou frasco, lucro estimado na hora), vendas em aberto com receber e cobrar pelo WhatsApp, cancelamento de venda sem pagamento.
- **Empréstimos:** novo empréstimo com simulação do total, parcelas, recebimento e cobrança.
- **Pedidos:** o tesoureiro aprova ou recusa; o sócio acompanha e pode cancelar. Pedido de retirada de dinheiro fica aqui.
- **Aportes:** semana de quarta a sexta, situação de cada sócio e atraso acumulado.
- **Estoque:** compra de caixas, previsão e atraso de entrega, "chegou", resultado de cada compra.
- **Clientes:** cadastro com telefone e quanto cada um deve.
- **Livro-caixa:** todos os lançamentos e saldo. Nada é apagado; correção é estorno.

## Como rodar

Precisa de Node 20 ou superior.

```bash
npm install
cp .env.example .env     # preencha com a URL e a chave pública do Supabase
npm run dev              # abre em http://localhost:5173
npm run build            # gera a pasta dist para publicar
```

A chave usada é a pública (`anon`/`publishable`). Ela pode ir para o navegador porque a segurança vem das políticas RLS do banco. Nunca coloque a chave `service_role` neste projeto.

## Banco de dados

Os scripts estão em `supabase/migrations/` e devem ser aplicados em ordem (`001`, `002`, `003`, `004`). Criam o schema `caixinha`, as tabelas, as políticas de segurança, as funções e as views de cálculo.

- Os sócios **só leem** as tabelas. Toda escrita passa por funções do banco (`registrar_ou_pedir`, `decidir_pedido`, `registrar_venda` e outras), que conferem o papel de quem chamou.
- **Passo obrigatório no painel do Supabase:** em *Project Settings → API → Exposed schemas*, adicione `caixinha`. Sem isso o app não enxerga o schema.

### Saldos de partida

Use `supabase/seed-modelo.sql` como modelo: copie, preencha caixa, estoque, fiados antigos, aportes anteriores e os dois códigos de convite, e rode uma vez no SQL Editor. Não suba a cópia preenchida para o git (ela tem dados reais).

### Primeiro acesso dos sócios

1. Cada sócio abre o app, clica em "Primeiro acesso? Criar conta" e cadastra e-mail e senha.
2. Depois do login, informa o nome e o **código de convite do seu papel**. Há dois códigos de uso único: um para o tesoureiro e outro para o sócio (ficam em `caixinha.config`, chaves `codigo_tesoureiro` e `codigo_convite`; cada um some depois de usado).
3. Se existir uma carga inicial de aportes para o papel (`carga_inicial_tesoureiro` ou `carga_inicial_socio`), ela é lançada no primeiro acesso.
4. Só dois sócios entram, sendo no máximo um tesoureiro. Quem criar conta depois não vê nenhum dado.

## Segurança

Leia `SECURITY.md`. Resumo: o app usa só a chave pública e a proteção real são as políticas RLS e as funções do banco; nada de segredo ou dado real vai para o git (hook `.githooks/pre-commit` e fluxo `Segurança` no GitHub). Ative o hook em cada clone:

```bash
git config core.hooksPath .githooks
```

## Publicação

O app é estático e já publica no GitHub Pages a partir da branch `main` (`.github/workflows/publicar.yml`), usando os segredos `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` do repositório. Também funciona na Vercel ou Netlify com `npm run build` e a pasta `dist`.

## Estrutura

```
src/App.tsx              login, entrada dos sócios, menu (barra de baixo no celular, lateral no computador)
src/paginas/             Painel, Vendas, Emprestimos, Pedidos, Aportes, Estoque, Clientes, LivroCaixa
src/componentes.tsx      peças reaproveitadas: Receber, SeletorCliente, botão de WhatsApp
src/dados.ts             chamadas às funções do banco e leitura de preços e taxas
src/supabase.ts          cliente do Supabase (schema caixinha)
src/util.ts              formatação, datas, rótulos e cálculos de parcela
supabase/migrations/     banco de dados (SQL em ordem)
supabase/seed-modelo.sql modelo de saldos de partida (sem dados reais)
docs/PLANO.md            regras do negócio, modelo de dados e fórmulas
docs/ESTADO.md           o que está feito, pendências e como continuar
```

## Regras de ouro do projeto

Quem for continuar o desenvolvimento, pessoa ou ferramenta, deve respeitar estas regras (detalhes em `docs/PLANO.md`):

- Saldo e patrimônio nunca são digitados; sempre calculados a partir de `movimentacoes`.
- Lançamentos não são apagados nem editados. Correção é estorno (`estorno_de` aponta para o original).
- Dinheiro sempre em `numeric(12,2)`, nunca decimal de ponto flutuante.
- Regras do negócio ficam na tabela `regras` com vigência. Regra nova encerra a antiga com `vigente_ate`.
- O app nunca escreve direto nas tabelas financeiras: usa as funções do banco, que checam o papel.
- Tipo de investimento novo usa `investimentos.campos_extras` antes de virar tabela própria.
- Nenhum dado real (valores, nomes de clientes, códigos) vai para o git.
