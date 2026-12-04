# Estado do projeto

Atualize este arquivo ao final de cada sessão de trabalho. Quem for continuar deve ler primeiro `README.md`, depois `docs/PLANO.md` e por fim este arquivo.

Última atualização: 04/12/2026

## Decisões tomadas

- Hospedagem dos dados: schema `caixinha` dentro de um projeto Supabase já existente do dono, porque o plano gratuito só permite 2 projetos. As tabelas dos outros apps (schema `public`) não são tocadas. O nome e o endereço do projeto ficam fora do repositório, apenas nos segredos e no `.env`. A isolação é por schema e RLS; a lista de usuários (`auth.users`) é compartilhada com os outros apps do projeto.
- Front-end: React + Vite + TypeScript, PWA, mobile primeiro (barra de baixo no celular, menu lateral no computador).
- Aporte: R$ 200 por sócio por semana, de quarta a sexta. Atraso acumula, sem multa.
- Participação no patrimônio: proporcional ao total aportado a partir do uso do app. O saldo anterior ao app entra como saldo inicial e não conta como aporte.
- Papéis: **tesoureiro** (guarda o dinheiro e é o único que move o caixa) e **sócio** (registra vendas, avisa pagamentos e faz pedidos). Pedidos do sócio ficam pendentes até o tesoureiro aprovar.
- Escrita só por funções do banco; os sócios só leem as tabelas.
- Vendas: estoque por lote mais antigo primeiro, só de lotes marcados como recebidos. Cada caixa tem 4 frascos. Venda a prazo aceita entrada, parcelas e intervalo em dias. Venda sem pagamento pode ser cancelada.
- Empréstimos: juros simples, composto ou fixo, calculados sobre o prazo inteiro em meses de 30 dias e divididos em parcelas iguais.
- Patrimônio = caixa + estoque a custo + a receber de clientes (valor de face) + empréstimos em aberto (principal). Mudou em relação ao critério conservador anterior: o que clientes devem por vendas já feitas agora conta. Registrado em `docs/PLANO.md`.
- Convite: dois códigos de uso único (tesoureiro e sócio) com limite de tentativas. Uma carga inicial por papel pode ser lançada no primeiro acesso.

## Feito

- [x] Banco: migrações `001` a `004` aplicadas (tabelas, RLS, funções, views, papéis, vendas, pedidos, empréstimos).
- [x] Saldos de partida de 27/11/2026 carregados direto no banco (não estão no git de propósito). Modelo sem dados em `supabase/seed-modelo.sql`.
- [x] Testes de cenário no banco, com desfazer: aporte, venda à vista e a prazo, cancelamento, empréstimo com os três tipos de juros, pedido aprovado e recusado, saldo insuficiente.
- [x] Telas: login, entrada dos sócios, Início, Vendas, Empréstimos, Pedidos, Aportes, Estoque, Clientes, Livro-caixa.
- [x] Build de produção sem erros.

## Pendente

- [ ] Liberar o schema `caixinha` em *Settings → API → Exposed schemas* no Supabase (ação manual, obrigatória; não foi possível verificar daqui).
- [ ] Os dois sócios criarem conta e informarem o código do seu papel.
- [ ] Revisar os preços na tabela `regras` (chave `perfume_precos`) se mudarem.
- [ ] Testar no celular real: fluxo de venda, recebimento, pedido e cobrança pelo WhatsApp.
- [ ] Fase 3: lembretes automáticos (quarta de manhã e sexta à tarde), exportação em PDF e planilha.
- [ ] Fase 4: edição das regras pela tela, mora por atraso em empréstimo, perdão de mora com justificativa.
- [ ] Teste de saldo insuficiente em retirada com sócio válido (o teste feito usou sócio vazio e não exercitou essa trava).

## Pontos de atenção

- O plano gratuito do Supabase pausa projetos sem uso por um período. Se o app parar de responder, reative o projeto no painel.
- Os alertas de segurança do Supabase podem listar itens de outros schemas; filtre por `caixinha` ao revisar.
- Segurança: leia `SECURITY.md` antes de mexer em chaves, políticas RLS ou publicação. Ative o hook com `git config core.hooksPath .githooks`.
- Para trocar um código de convite ainda não usado: `update caixinha.config set valor = 'novo' where chave = 'codigo_convite';` (sócio) ou `chave = 'codigo_tesoureiro'`.
- Corrigir um lançamento de venda, empréstimo ou aporte: faça pela tela de origem. O estorno do livro-caixa só é liberado para ajuste, multa, outros investimentos e retirada, porque os demais mexem em parcelas e estoque.

## Como retomar com outra ferramenta ou pessoa

1. Forneça este repositório, o `docs/PLANO.md` e acesso ao projeto Supabase (sem colar chaves em conversas ou arquivos).
2. Diga qual item da lista "Pendente" seguir e peça para respeitar as "Regras de ouro" do `README.md`.
3. Para mexer no banco, crie uma nova migração numerada (`005_...sql`); nunca edite as já aplicadas.
4. Mudou regra de cálculo? Atualize `docs/PLANO.md` no mesmo commit.
5. Todo texto do app, comentários e documentação ficam em português.
