-- 004: papéis (tesoureiro/sócio), clientes, vendas a prazo, pedidos ao tesoureiro e empréstimos com parcelas
-- Aplicar depois de 001, 002 e 003. Tudo fica no schema caixinha.
--
-- Ideia central: quem guarda o dinheiro (tesoureiro) é o único que movimenta o caixa.
-- O outro sócio faz "pedidos" (retirada, recebimento, compra, empréstimo) e o tesoureiro
-- aprova; ao aprovar, o sistema grava tudo de uma vez (livro-caixa + tabelas do negócio).
-- O app nunca escreve direto nas tabelas: só chama as funções (RPC) abaixo.

------------------------------------------------------------------
-- 1) Papéis dos sócios
------------------------------------------------------------------
alter table caixinha.socios add column if not exists papel text not null default 'socio'
  check (papel in ('tesoureiro','socio'));
alter table caixinha.socios add column if not exists telefone text;
create unique index if not exists socios_um_tesoureiro on caixinha.socios (papel) where papel = 'tesoureiro';
revoke update on caixinha.socios from authenticated;
grant update (nome, telefone) on caixinha.socios to authenticated;

create or replace function caixinha.is_tesoureiro() returns boolean
language sql stable security definer set search_path = caixinha, pg_temp as $$
  select exists (select 1 from caixinha.socios s where s.user_id = auth.uid() and s.ativo and s.papel = 'tesoureiro');
$$;
revoke all on function caixinha.is_tesoureiro() from public, anon;
grant execute on function caixinha.is_tesoureiro() to authenticated;

-- Entrada dos sócios: um código para o sócio e outro para o tesoureiro. Cada código vale uma vez.
-- Se existir a chave config 'carga_inicial_<papel>' (JSON), os aportes anteriores ao app
-- são gravados quando a pessoa entra (sem mexer no caixa, pois já estão no saldo inicial).
create or replace function caixinha.entrar_como_socio(p_nome text, p_codigo text)
returns jsonb
language plpgsql security definer set search_path = caixinha, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_socio text; v_tes text; v_papel text; v_chave text; v_id uuid; v_ini jsonb; v_item jsonb;
  v_semana date; v_esperado numeric;
begin
  if v_uid is null then return jsonb_build_object('ok', false, 'erro', 'Faça login primeiro'); end if;
  if length(trim(coalesce(p_nome,''))) = 0 then return jsonb_build_object('ok', false, 'erro', 'Informe seu nome'); end if;
  if exists (select 1 from caixinha.socios where user_id = v_uid) then return jsonb_build_object('ok', true); end if;

  delete from caixinha.tentativas_convite where em < now() - interval '1 day';
  if (select count(*) from caixinha.tentativas_convite where user_id = v_uid and em > now() - interval '1 hour') >= 5
     or (select count(*) from caixinha.tentativas_convite where em > now() - interval '1 hour') >= 20 then
    return jsonb_build_object('ok', false, 'erro', 'Muitas tentativas. Tente novamente mais tarde');
  end if;

  select valor into v_socio from caixinha.config where chave = 'codigo_convite';
  select valor into v_tes from caixinha.config where chave = 'codigo_tesoureiro';
  if v_tes is not null and p_codigo is not distinct from v_tes then
    v_papel := 'tesoureiro'; v_chave := 'codigo_tesoureiro';
  elsif v_socio is not null and p_codigo is not distinct from v_socio then
    v_papel := 'socio'; v_chave := 'codigo_convite';
  else
    insert into caixinha.tentativas_convite (user_id) values (v_uid);
    return jsonb_build_object('ok', false, 'erro', 'Código de convite inválido');
  end if;

  if (select count(*) from caixinha.socios) >= 2 then
    return jsonb_build_object('ok', false, 'erro', 'A caixinha já tem 2 sócios');
  end if;
  if v_papel = 'tesoureiro' and exists (select 1 from caixinha.socios where papel = 'tesoureiro') then
    return jsonb_build_object('ok', false, 'erro', 'A caixinha já tem tesoureiro');
  end if;

  insert into caixinha.socios (user_id, nome, papel) values (v_uid, left(trim(p_nome), 80), v_papel) returning id into v_id;
  delete from caixinha.config where chave = v_chave;   -- convite usado

  select valor::jsonb into v_ini from caixinha.config where chave = 'carga_inicial_' || v_papel;
  if v_ini is not null then
    select coalesce((parametros->>'valor_por_socio')::numeric, 200) into v_esperado
      from caixinha.regras where chave = 'aporte_semanal' and vigente_ate is null order by vigente_de desc limit 1;
    for v_item in select * from jsonb_array_elements(v_ini->'aportes') loop
      v_semana := (v_item->>'data')::date - ((extract(dow from (v_item->>'data')::date)::int - 3 + 7) % 7);
      insert into caixinha.semanas (inicio, fim, valor_esperado) values (v_semana, v_semana + 2, coalesce(v_esperado, 200))
        on conflict (inicio) do nothing;
      insert into caixinha.aportes (semana_id, socio_id, valor, pago_em, extra, anterior)
        values ((select id from caixinha.semanas where inicio = v_semana), v_id, (v_item->>'valor')::numeric, (v_item->>'data')::date, false, true);
    end loop;
    delete from caixinha.config where chave = 'carga_inicial_' || v_papel;
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function caixinha.entrar_como_socio(text, text) from public, anon;
grant execute on function caixinha.entrar_como_socio(text, text) to authenticated;

------------------------------------------------------------------
-- 2) Tabelas novas e colunas novas
------------------------------------------------------------------
alter table caixinha.aportes add column if not exists anterior boolean not null default false; -- já contido no saldo inicial

create table if not exists caixinha.clientes (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) > 0),
  telefone text,
  observacao text,
  criado_por uuid references auth.users(id) default auth.uid(),
  criado_em timestamptz not null default now()
);

create table if not exists caixinha.vendas (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid references caixinha.clientes(id),
  data date not null,
  descricao text,
  valor_total numeric(12,2) not null check (valor_total > 0),
  forma text not null check (forma in ('avista','prazo')),
  origem text not null default 'estoque' check (origem in ('estoque','anterior')), -- 'anterior' = fiado de antes do app
  cancelada boolean not null default false,
  cancelada_motivo text,
  cancelada_em timestamptz,
  criado_por uuid references auth.users(id) default auth.uid(),
  criado_em timestamptz not null default now()
);
create index if not exists vendas_cliente on caixinha.vendas (cliente_id);

create table if not exists caixinha.venda_parcelas (
  id uuid primary key default gen_random_uuid(),
  venda_id uuid not null references caixinha.vendas(id) on delete restrict,
  numero int not null,
  vencimento date,                       -- vazio só em fiados antigos sem data combinada
  valor numeric(12,2) not null check (valor > 0),
  pago_valor numeric(12,2) not null default 0 check (pago_valor >= 0),
  pago_em date,
  unique (venda_id, numero),
  check (pago_valor <= valor)
);

alter table caixinha.mercadoria_fracoes add column if not exists venda_id uuid references caixinha.vendas(id);
create index if not exists fracoes_venda on caixinha.mercadoria_fracoes (venda_id);
alter table caixinha.movimentacoes add column if not exists venda_id uuid references caixinha.vendas(id);
alter table caixinha.emprestimos add column if not exists cliente_id uuid references caixinha.clientes(id);
alter table caixinha.emprestimo_parcelas add column if not exists numero int;

-- Lote pode ter mais de 50 partes (várias caixas na mesma compra)
do $$
declare r record;
begin
  for r in select conname from pg_constraint
    where conrelid = 'caixinha.mercadoria_lotes'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%qtd_fracoes%'
  loop execute format('alter table caixinha.mercadoria_lotes drop constraint %I', r.conname); end loop;
end $$;
alter table caixinha.mercadoria_lotes add constraint mercadoria_lotes_qtd_fracoes_chk check (qtd_fracoes between 1 and 400);

create table if not exists caixinha.pedidos (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('aporte','retirada','pagamento_venda','pagamento_emprestimo','compra_caixa','emprestimo')),
  valor numeric(12,2) not null check (valor > 0),
  descricao text,
  dados jsonb not null default '{}'::jsonb,
  socio_id uuid references caixinha.socios(id),          -- quem pediu
  status text not null default 'pendente' check (status in ('pendente','aprovado','recusado','cancelado')),
  resposta text,
  decidido_por uuid references caixinha.socios(id),
  decidido_em timestamptz,
  criado_por uuid references auth.users(id) default auth.uid(),
  criado_em timestamptz not null default now()
);
create index if not exists pedidos_status on caixinha.pedidos (status, criado_em desc);

-- Segurança das tabelas novas e endurecimento das antigas:
-- os sócios só LEEM; toda escrita passa pelas funções abaixo (que checam o papel).
alter table caixinha.clientes enable row level security;
alter table caixinha.vendas enable row level security;
alter table caixinha.venda_parcelas enable row level security;
alter table caixinha.pedidos enable row level security;
drop policy if exists clientes_socios on caixinha.clientes;
create policy clientes_socios on caixinha.clientes for all to authenticated using (caixinha.is_socio()) with check (caixinha.is_socio());
create policy vendas_ler on caixinha.vendas for select to authenticated using (caixinha.is_socio());
create policy venda_parcelas_ler on caixinha.venda_parcelas for select to authenticated using (caixinha.is_socio());
create policy pedidos_ler on caixinha.pedidos for select to authenticated using (caixinha.is_socio());

revoke all on caixinha.clientes, caixinha.vendas, caixinha.venda_parcelas, caixinha.pedidos from anon, authenticated, public;
grant select, insert, update on caixinha.clientes to authenticated;
grant select on caixinha.vendas, caixinha.venda_parcelas, caixinha.pedidos to authenticated;
revoke insert, update, delete on caixinha.contas, caixinha.regras, caixinha.semanas, caixinha.investimentos,
  caixinha.aportes, caixinha.mercadoria_lotes, caixinha.mercadoria_fracoes, caixinha.emprestimos,
  caixinha.emprestimo_parcelas from authenticated;

-- Lançamento manual direto no livro-caixa: só o tesoureiro
drop policy if exists mov_inserir on caixinha.movimentacoes;
create policy mov_inserir on caixinha.movimentacoes for insert to authenticated
  with check (caixinha.is_tesoureiro() and criado_por = auth.uid());

------------------------------------------------------------------
-- 3) Funções internas
------------------------------------------------------------------
create or replace function caixinha._saldo() returns numeric
language sql stable security definer set search_path = caixinha, pg_temp as $$
  select coalesce(sum(caixa), 0) from caixinha.v_mov_calc;
$$;
revoke all on function caixinha._saldo() from public, anon, authenticated;

create or replace function caixinha._criar_pedido(p_tipo text, p_dados jsonb, p_descricao text, p_valor numeric, p_socio uuid)
returns uuid language plpgsql security definer set search_path = caixinha, pg_temp as $$
declare v_id uuid;
begin
  insert into caixinha.pedidos (tipo, dados, descricao, valor, socio_id) values (p_tipo, p_dados, p_descricao, p_valor, p_socio)
    returning id into v_id;
  return v_id;
end $$;
revoke all on function caixinha._criar_pedido(text, jsonb, text, numeric, uuid) from public, anon, authenticated;

-- Executa de verdade uma operação que mexe no dinheiro. Só é chamada pelo tesoureiro
-- (direto ou ao aprovar um pedido). Tudo acontece numa única transação.
create or replace function caixinha._executar(p_tipo text, p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = caixinha, pg_temp as $$
declare
  v_conta uuid := (select id from caixinha.contas where ativa order by nome limit 1);
  v_data date := coalesce((p_dados->>'data')::date, current_date);
  v_valor numeric; v_socio uuid; v_extra boolean; v_ini date; v_semana uuid; v_esperado numeric;
  v_qtd int; v_fpc int; v_custo_caixa numeric; v_frete numeric; v_custo numeric; v_inv uuid; v_nome text;
  v_parc uuid; v_rec record; v_cliente uuid; v_taxa numeric; v_tj text; v_n int; v_primeiro date; v_intervalo int;
  v_dias int; v_juros numeric; v_total numeric; v_base numeric; v_principal numeric; v_ja numeric;
  v_pago_total numeric; v_princ numeric; v_jur numeric;
begin
  if v_conta is null then raise exception 'Nenhuma conta de caixa cadastrada'; end if;
  if not caixinha.is_tesoureiro() then raise exception 'Só o tesoureiro movimenta o caixa'; end if;

  if p_tipo = 'aporte' then
    v_socio := (p_dados->>'socio_id')::uuid;
    v_valor := (p_dados->>'valor')::numeric;
    v_extra := coalesce((p_dados->>'extra')::boolean, false);
    if v_valor is null or v_valor <= 0 then raise exception 'Informe um valor maior que zero'; end if;
    if not exists (select 1 from caixinha.socios where id = v_socio and ativo) then raise exception 'Sócio não encontrado'; end if;
    if not v_extra then
      v_ini := v_data - ((extract(dow from v_data)::int - 3 + 7) % 7);
      select coalesce((parametros->>'valor_por_socio')::numeric, 200) into v_esperado
        from caixinha.regras where chave = 'aporte_semanal' and vigente_ate is null order by vigente_de desc limit 1;
      insert into caixinha.semanas (inicio, fim, valor_esperado) values (v_ini, v_ini + 2, coalesce(v_esperado, 200))
        on conflict (inicio) do nothing;
      select id into v_semana from caixinha.semanas where inicio = v_ini;
    end if;
    insert into caixinha.aportes (semana_id, socio_id, valor, pago_em, extra) values (v_semana, v_socio, v_valor, v_data, v_extra);
    insert into caixinha.movimentacoes (data, tipo, sentido, valor, conta_id, socio_id, descricao, criado_por)
      values (v_data, 'aporte', 'entrada', v_valor, v_conta, v_socio, case when v_extra then 'Aporte extra' else 'Aporte semanal' end, auth.uid());
    return jsonb_build_object('ok', true);

  elsif p_tipo = 'retirada' then
    v_socio := (p_dados->>'socio_id')::uuid;
    v_valor := (p_dados->>'valor')::numeric;
    if v_valor is null or v_valor <= 0 then raise exception 'Informe um valor maior que zero'; end if;
    if not exists (select 1 from caixinha.socios where id = v_socio and ativo) then raise exception 'Sócio não encontrado'; end if;
    if v_valor > caixinha._saldo() then
      raise exception 'Saldo em caixa insuficiente (disponível: R$ %)', to_char(caixinha._saldo(), 'FM999999990.00');
    end if;
    insert into caixinha.movimentacoes (data, tipo, sentido, valor, conta_id, socio_id, descricao, criado_por)
      values (v_data, 'retirada', 'saida', v_valor, v_conta, v_socio, coalesce(nullif(trim(p_dados->>'descricao'), ''), 'Retirada de sócio'), auth.uid());
    return jsonb_build_object('ok', true);

  elsif p_tipo = 'compra_caixa' then
    v_qtd := (p_dados->>'caixas')::int;
    v_fpc := coalesce((p_dados->>'frascos_por_caixa')::int, 4);
    v_custo_caixa := (p_dados->>'custo_caixa')::numeric;
    v_frete := coalesce((p_dados->>'frete')::numeric, 0);
    if v_qtd is null or v_qtd < 1 or v_qtd * v_fpc > 400 then raise exception 'Quantidade de caixas inválida'; end if;
    if v_custo_caixa is null or v_custo_caixa <= 0 then raise exception 'Informe o custo da caixa'; end if;
    v_custo := round(v_qtd * v_custo_caixa, 2);
    if v_custo + v_frete > caixinha._saldo() then
      raise exception 'Saldo em caixa insuficiente (disponível: R$ %)', to_char(caixinha._saldo(), 'FM999999990.00');
    end if;
    v_nome := coalesce(nullif(trim(p_dados->>'nome'), ''), format('Perfumes: %s caixa(s)', v_qtd));
    insert into caixinha.investimentos (tipo, nome, status, valor_aplicado, aplicado_em)
      values ('mercadoria', v_nome, 'pago', v_custo + v_frete, v_data) returning id into v_inv;
    insert into caixinha.mercadoria_lotes (investimento_id, fornecedor, custo, frete, pago_em, previsao_entrega, qtd_fracoes)
      values (v_inv, nullif(trim(p_dados->>'fornecedor'), ''), v_custo, v_frete, v_data, nullif(p_dados->>'previsao_entrega', '')::date, v_qtd * v_fpc);
    insert into caixinha.mercadoria_fracoes (lote_id, descricao)
      select v_inv, 'Frasco ' || g from generate_series(1, v_qtd * v_fpc) g;
    insert into caixinha.movimentacoes (data, tipo, sentido, valor, conta_id, investimento_id, descricao, criado_por)
      values (v_data, 'compra_mercadoria', 'saida', v_custo, v_conta, v_inv, 'Compra: ' || v_nome, auth.uid());
    if v_frete > 0 then
      insert into caixinha.movimentacoes (data, tipo, sentido, valor, conta_id, investimento_id, descricao, criado_por)
        values (v_data, 'frete', 'saida', v_frete, v_conta, v_inv, 'Frete: ' || v_nome, auth.uid());
    end if;
    return jsonb_build_object('ok', true, 'lote_id', v_inv);

  elsif p_tipo = 'pagamento_venda' then
    v_parc := (p_dados->>'parcela_id')::uuid;
    v_valor := (p_dados->>'valor')::numeric;
    if v_valor is null or v_valor <= 0 then raise exception 'Informe um valor maior que zero'; end if;
    select p.id, p.venda_id, p.valor, p.pago_valor, v.cancelada, v.cliente_id, v.descricao into v_rec
      from caixinha.venda_parcelas p join caixinha.vendas v on v.id = p.venda_id where p.id = v_parc for update of p;
    if not found then raise exception 'Parcela não encontrada'; end if;
    if v_rec.cancelada then raise exception 'Esta venda foi cancelada'; end if;
    if v_valor > v_rec.valor - v_rec.pago_valor + 0.005 then
      raise exception 'O valor passa do que falta receber (R$ %)', to_char(v_rec.valor - v_rec.pago_valor, 'FM999999990.00');
    end if;
    update caixinha.venda_parcelas set pago_valor = pago_valor + v_valor,
      pago_em = case when pago_valor + v_valor >= valor then v_data else pago_em end where id = v_parc;
    select nome into v_nome from caixinha.clientes where id = v_rec.cliente_id;
    insert into caixinha.movimentacoes (data, tipo, sentido, valor, conta_id, venda_id, descricao, criado_por)
      values (v_data, 'venda', 'entrada', v_valor, v_conta, v_rec.venda_id,
        'Recebido' || coalesce(' de ' || v_nome, '') || coalesce(' · ' || v_rec.descricao, ''), auth.uid());
    return jsonb_build_object('ok', true);

  elsif p_tipo = 'emprestimo' then
    v_cliente := nullif(p_dados->>'cliente_id', '')::uuid;
    v_valor := (p_dados->>'valor')::numeric;
    v_taxa := (p_dados->>'taxa')::numeric;                      -- fração: 0,30 = 30%
    v_tj := coalesce(p_dados->>'tipo_juros', 'composto');
    v_n := greatest(1, coalesce((p_dados->>'parcelas')::int, 1));
    v_primeiro := coalesce((p_dados->>'primeiro_vencimento')::date, v_data + 30);
    v_intervalo := greatest(1, coalesce((p_dados->>'intervalo_dias')::int, 30));
    select nome into v_nome from caixinha.clientes where id = v_cliente;
    if v_nome is null then raise exception 'Escolha o cliente do empréstimo'; end if;
    if v_valor is null or v_valor <= 0 then raise exception 'Informe o valor do empréstimo'; end if;
    if v_taxa is null or v_taxa < 0 then raise exception 'Informe a taxa de juros'; end if;
    if v_tj not in ('simples', 'composto', 'fixo') then raise exception 'Tipo de juros inválido'; end if;
    if v_n > 60 then raise exception 'No máximo 60 parcelas'; end if;
    if v_valor > caixinha._saldo() then
      raise exception 'Saldo em caixa insuficiente (disponível: R$ %)', to_char(caixinha._saldo(), 'FM999999990.00');
    end if;
    v_dias := (v_primeiro + (v_n - 1) * v_intervalo) - v_data;
    if v_dias < 1 then raise exception 'O primeiro vencimento deve ser depois da data do empréstimo'; end if;
    v_juros := round(case v_tj
      when 'simples' then v_valor * v_taxa * v_dias / 30.0
      when 'composto' then v_valor * (power(1 + v_taxa, v_dias / 30.0) - 1)
      else v_valor * v_taxa end, 2);
    v_total := v_valor + v_juros;
    insert into caixinha.investimentos (tipo, nome, status, valor_aplicado, aplicado_em)
      values ('emprestimo', 'Empréstimo: ' || v_nome, 'ativo', v_valor, v_data) returning id into v_inv;
    insert into caixinha.emprestimos (investimento_id, tomador, cliente_id, tipo_juros, taxa, periodo, prazo_dias, ciclo_atual_inicio)
      values (v_inv, v_nome, v_cliente, v_tj, v_taxa, 'mes', v_dias, v_data);
    v_base := trunc(v_total / v_n, 2);
    for i in 1..v_n loop
      insert into caixinha.emprestimo_parcelas (emprestimo_id, numero, vencimento, valor)
        values (v_inv, i, v_primeiro + (i - 1) * v_intervalo, case when i = v_n then v_total - v_base * (v_n - 1) else v_base end);
    end loop;
    insert into caixinha.movimentacoes (data, tipo, sentido, valor, conta_id, investimento_id, descricao, criado_por)
      values (v_data, 'emprestimo_saida', 'saida', v_valor, v_conta, v_inv, 'Empréstimo para ' || v_nome, auth.uid());
    return jsonb_build_object('ok', true, 'emprestimo_id', v_inv, 'total', v_total, 'juros', v_juros);

  elsif p_tipo = 'pagamento_emprestimo' then
    v_parc := (p_dados->>'parcela_id')::uuid;
    v_valor := (p_dados->>'valor')::numeric;
    if v_valor is null or v_valor <= 0 then raise exception 'Informe um valor maior que zero'; end if;
    select p.id, p.emprestimo_id, p.valor, p.pago_valor, e.tomador into v_rec
      from caixinha.emprestimo_parcelas p join caixinha.emprestimos e on e.investimento_id = p.emprestimo_id
      where p.id = v_parc for update of p;
    if not found then raise exception 'Parcela não encontrada'; end if;
    if v_valor > v_rec.valor - v_rec.pago_valor + 0.005 then
      raise exception 'O valor passa do que falta receber (R$ %)', to_char(v_rec.valor - v_rec.pago_valor, 'FM999999990.00');
    end if;
    update caixinha.emprestimo_parcelas set pago_valor = pago_valor + v_valor,
      pago_em = case when pago_valor + v_valor >= valor then v_data else pago_em end where id = v_parc;
    select valor_aplicado into v_principal from caixinha.investimentos where id = v_rec.emprestimo_id;
    select sum(valor), sum(pago_valor) into v_total, v_pago_total from caixinha.emprestimo_parcelas where emprestimo_id = v_rec.emprestimo_id;
    select coalesce(sum(retorno_principal), 0) into v_ja from caixinha.v_mov_calc where investimento_id = v_rec.emprestimo_id;
    -- Cada pagamento devolve principal e juros na mesma proporção; o último fecha a conta certinha
    if v_pago_total >= v_total then v_princ := v_principal - v_ja;
    else v_princ := round(v_valor * v_principal / v_total, 2); end if;
    v_princ := least(greatest(v_princ, 0), v_valor);
    v_jur := v_valor - v_princ;
    if v_princ > 0 then
      insert into caixinha.movimentacoes (data, tipo, sentido, valor, conta_id, investimento_id, descricao, criado_por)
        values (v_data, 'emprestimo_recebimento', 'entrada', v_princ, v_conta, v_rec.emprestimo_id, 'Principal recebido de ' || v_rec.tomador, auth.uid());
    end if;
    if v_jur > 0 then
      insert into caixinha.movimentacoes (data, tipo, sentido, valor, conta_id, investimento_id, descricao, criado_por)
        values (v_data, 'juros', 'entrada', v_jur, v_conta, v_rec.emprestimo_id, 'Juros recebidos de ' || v_rec.tomador, auth.uid());
    end if;
    if v_pago_total >= v_total then update caixinha.investimentos set status = 'quitado' where id = v_rec.emprestimo_id; end if;
    return jsonb_build_object('ok', true);
  end if;

  raise exception 'Operação desconhecida: %', p_tipo;
end $$;
revoke all on function caixinha._executar(text, jsonb) from public, anon, authenticated;

------------------------------------------------------------------
-- 4) Funções que o app chama
------------------------------------------------------------------
-- Tesoureiro: executa na hora. Outro sócio: cria um pedido para o tesoureiro aprovar.
create or replace function caixinha.registrar_ou_pedir(p_tipo text, p_dados jsonb, p_descricao text default null)
returns jsonb language plpgsql security definer set search_path = caixinha, pg_temp as $$
declare v_meu uuid; v_dados jsonb := coalesce(p_dados, '{}'::jsonb); v_valor numeric; v_id uuid;
begin
  if not caixinha.is_socio() then raise exception 'Acesso negado'; end if;
  if p_tipo not in ('aporte','retirada','pagamento_venda','pagamento_emprestimo','compra_caixa','emprestimo') then
    raise exception 'Tipo de operação inválido';
  end if;
  if caixinha.is_tesoureiro() then return caixinha._executar(p_tipo, v_dados); end if;

  select id into v_meu from caixinha.socios where user_id = auth.uid();
  if p_tipo in ('aporte','retirada') then   -- quem não é tesoureiro só pede para si mesmo
    v_dados := jsonb_set(v_dados, '{socio_id}', to_jsonb(v_meu::text));
  end if;
  v_valor := case p_tipo
    when 'compra_caixa' then round(coalesce((v_dados->>'caixas')::numeric, 0) * coalesce((v_dados->>'custo_caixa')::numeric, 0) + coalesce((v_dados->>'frete')::numeric, 0), 2)
    else (v_dados->>'valor')::numeric end;
  if v_valor is null or v_valor <= 0 then raise exception 'Informe um valor maior que zero'; end if;
  v_id := caixinha._criar_pedido(p_tipo, v_dados, p_descricao, v_valor, v_meu);
  return jsonb_build_object('ok', true, 'pendente', true, 'pedido_id', v_id);
end $$;

create or replace function caixinha.decidir_pedido(p_pedido uuid, p_aprovar boolean, p_resposta text default null, p_data date default current_date)
returns jsonb language plpgsql security definer set search_path = caixinha, pg_temp as $$
declare v_p caixinha.pedidos; v_meu uuid; v_dados jsonb;
begin
  if not caixinha.is_tesoureiro() then raise exception 'Só o tesoureiro decide pedidos'; end if;
  select * into v_p from caixinha.pedidos where id = p_pedido for update;
  if not found then raise exception 'Pedido não encontrado'; end if;
  if v_p.status <> 'pendente' then raise exception 'Este pedido já foi decidido'; end if;
  select id into v_meu from caixinha.socios where user_id = auth.uid();
  if p_aprovar then
    v_dados := v_p.dados;
    -- dinheiro que SAI é lançado na data em que o tesoureiro aprova; o que ENTRA mantém a data informada
    if v_p.tipo in ('retirada','compra_caixa','emprestimo') then v_dados := jsonb_set(v_dados, '{data}', to_jsonb(p_data::text)); end if;
    perform caixinha._executar(v_p.tipo, v_dados);
  end if;
  update caixinha.pedidos set status = case when p_aprovar then 'aprovado' else 'recusado' end,
    decidido_por = v_meu, decidido_em = now(), resposta = nullif(trim(coalesce(p_resposta, '')), '') where id = p_pedido;
  return jsonb_build_object('ok', true);
end $$;

create or replace function caixinha.cancelar_pedido(p_pedido uuid)
returns jsonb language plpgsql security definer set search_path = caixinha, pg_temp as $$
declare v_meu uuid;
begin
  if not caixinha.is_socio() then raise exception 'Acesso negado'; end if;
  select id into v_meu from caixinha.socios where user_id = auth.uid();
  update caixinha.pedidos set status = 'cancelado', decidido_em = now()
    where id = p_pedido and status = 'pendente' and socio_id = v_meu;
  if not found then raise exception 'Só dá para cancelar um pedido seu que ainda está pendente'; end if;
  return jsonb_build_object('ok', true);
end $$;

-- Registra uma venda (qualquer sócio). Tira os frascos do estoque e cria as parcelas.
-- Recebimento depende do tesoureiro: se ele registra e marca "recebido agora", entra no caixa na hora;
-- se for o outro sócio, vira pedido de confirmação.
create or replace function caixinha.registrar_venda(p_dados jsonb)
returns jsonb language plpgsql security definer set search_path = caixinha, pg_temp as $$
declare
  v_data date := coalesce((p_dados->>'data')::date, current_date);
  v_frascos int := (p_dados->>'frascos')::int;
  v_total numeric(12,2) := (p_dados->>'valor_total')::numeric;
  v_forma text := p_dados->>'forma';
  v_cliente uuid := nullif(p_dados->>'cliente_id', '')::uuid;
  v_nome text := nullif(trim(coalesce(p_dados->>'cliente_nome', '')), '');
  v_tel text := nullif(trim(coalesce(p_dados->>'cliente_telefone', '')), '');
  v_n int := greatest(1, coalesce((p_dados->>'parcelas')::int, 1));
  v_entrada numeric(12,2) := coalesce((p_dados->>'entrada')::numeric, 0);
  v_primeiro date := coalesce((p_dados->>'primeiro_vencimento')::date, v_data);
  v_intervalo int := greatest(1, coalesce((p_dados->>'intervalo_dias')::int, 30));
  v_desc text := nullif(trim(coalesce(p_dados->>'descricao', '')), '');
  v_recebido boolean := coalesce((p_dados->>'recebido_agora')::boolean, false);
  v_venda uuid; v_ids uuid[]; v_unit numeric; v_resto numeric; v_base numeric; v_num int := 0;
  v_p1 uuid; v_p1_valor numeric; v_meu uuid; v_disp int;
begin
  if not caixinha.is_socio() then raise exception 'Acesso negado'; end if;
  if v_frascos is null or v_frascos < 1 then raise exception 'Informe quantos frascos'; end if;
  if v_total is null or v_total <= 0 then raise exception 'Informe o valor da venda'; end if;
  if v_forma not in ('avista', 'prazo') then raise exception 'Escolha à vista ou a prazo'; end if;
  if v_cliente is null and v_nome is not null then
    insert into caixinha.clientes (nome, telefone) values (v_nome, v_tel) returning id into v_cliente;
  end if;
  if v_forma = 'prazo' and v_cliente is null then raise exception 'Informe o cliente para vender a prazo'; end if;
  if v_forma = 'prazo' and v_entrada >= v_total then raise exception 'A entrada deve ser menor que o valor total'; end if;
  if v_forma = 'prazo' and v_n > 60 then raise exception 'No máximo 60 parcelas'; end if;

  select array_agg(id) into v_ids from (
    select f.id from caixinha.mercadoria_fracoes f join caixinha.mercadoria_lotes l on l.investimento_id = f.lote_id
    where f.vendido_em is null and f.venda_id is null and l.recebido_em is not null
    order by l.pago_em, f.id limit v_frascos for update of f skip locked) s;
  if coalesce(array_length(v_ids, 1), 0) < v_frascos then
    v_disp := coalesce(array_length(v_ids, 1), 0);
    raise exception 'Estoque insuficiente: só há % frasco(s) disponível(is) (confira se a compra foi marcada como recebida)', v_disp;
  end if;

  insert into caixinha.vendas (cliente_id, data, descricao, valor_total, forma)
    values (v_cliente, v_data, coalesce(v_desc, format('%s frasco(s)', v_frascos)), v_total, v_forma) returning id into v_venda;

  v_unit := trunc(v_total / v_frascos, 2);
  update caixinha.mercadoria_fracoes set venda_id = v_venda, vendido_em = v_data, preco_venda = v_unit where id = any(v_ids);
  update caixinha.mercadoria_fracoes set preco_venda = v_unit + (v_total - v_unit * v_frascos) where id = v_ids[array_length(v_ids, 1)];

  if v_forma = 'avista' then
    insert into caixinha.venda_parcelas (venda_id, numero, vencimento, valor) values (v_venda, 1, v_data, v_total) returning id into v_p1;
    v_p1_valor := v_total;
  else
    if v_entrada > 0 then
      v_num := 1;
      insert into caixinha.venda_parcelas (venda_id, numero, vencimento, valor) values (v_venda, 1, v_data, v_entrada) returning id into v_p1;
      v_p1_valor := v_entrada;
    end if;
    v_resto := v_total - v_entrada;
    v_base := trunc(v_resto / v_n, 2);
    if v_base <= 0 then raise exception 'Valor pequeno demais para dividir em % parcelas', v_n; end if;
    for i in 1..v_n loop
      insert into caixinha.venda_parcelas (venda_id, numero, vencimento, valor)
        values (v_venda, v_num + i, v_primeiro + (i - 1) * v_intervalo, case when i = v_n then v_resto - v_base * (v_n - 1) else v_base end);
    end loop;
  end if;

  if v_recebido and v_p1 is not null then
    if caixinha.is_tesoureiro() then
      perform caixinha._executar('pagamento_venda', jsonb_build_object('parcela_id', v_p1, 'valor', v_p1_valor, 'data', v_data));
    else
      select id into v_meu from caixinha.socios where user_id = auth.uid();
      perform caixinha._criar_pedido('pagamento_venda', jsonb_build_object('parcela_id', v_p1, 'valor', v_p1_valor, 'data', v_data),
        'Confirmar recebimento da venda: ' || coalesce(v_desc, format('%s frasco(s)', v_frascos)), v_p1_valor, v_meu);
    end if;
  end if;
  return jsonb_build_object('ok', true, 'venda_id', v_venda);
end $$;

create or replace function caixinha.cancelar_venda(p_venda uuid, p_motivo text default null)
returns jsonb language plpgsql security definer set search_path = caixinha, pg_temp as $$
declare v_v caixinha.vendas;
begin
  if not caixinha.is_socio() then raise exception 'Acesso negado'; end if;
  select * into v_v from caixinha.vendas where id = p_venda for update;
  if not found then raise exception 'Venda não encontrada'; end if;
  if v_v.cancelada then raise exception 'Esta venda já foi cancelada'; end if;
  if exists (select 1 from caixinha.venda_parcelas where venda_id = p_venda and pago_valor > 0) then
    raise exception 'Esta venda já tem pagamento recebido e não pode ser cancelada';
  end if;
  update caixinha.pedidos set status = 'recusado', resposta = 'Venda cancelada', decidido_em = now()
    where status = 'pendente' and tipo = 'pagamento_venda'
      and (dados->>'parcela_id')::uuid in (select id from caixinha.venda_parcelas where venda_id = p_venda);
  update caixinha.mercadoria_fracoes set venda_id = null, vendido_em = null, preco_venda = null where venda_id = p_venda;
  update caixinha.vendas set cancelada = true, cancelada_motivo = nullif(trim(coalesce(p_motivo, '')), ''), cancelada_em = now() where id = p_venda;
  return jsonb_build_object('ok', true);
end $$;

create or replace function caixinha.marcar_lote_recebido(p_lote uuid, p_data date default current_date)
returns jsonb language plpgsql security definer set search_path = caixinha, pg_temp as $$
begin
  if not caixinha.is_socio() then raise exception 'Acesso negado'; end if;
  update caixinha.mercadoria_lotes set recebido_em = p_data where investimento_id = p_lote and recebido_em is null;
  if not found then raise exception 'Lote não encontrado ou já recebido'; end if;
  update caixinha.investimentos set status = 'em venda' where id = p_lote;
  return jsonb_build_object('ok', true);
end $$;

-- Cria as semanas de aporte que faltam, da primeira até a semana de "p_hoje"
create or replace function caixinha.garantir_semanas(p_hoje date default current_date)
returns void language plpgsql security definer set search_path = caixinha, pg_temp as $$
declare v_primeira date; v_atual date; v_esperado numeric;
begin
  if not caixinha.is_socio() then raise exception 'Acesso negado'; end if;
  v_atual := p_hoje - ((extract(dow from p_hoje)::int - 3 + 7) % 7);
  select min(inicio) into v_primeira from caixinha.semanas;
  if v_primeira is null or v_primeira > v_atual then v_primeira := v_atual; end if;
  select coalesce((parametros->>'valor_por_socio')::numeric, 200) into v_esperado
    from caixinha.regras where chave = 'aporte_semanal' and vigente_ate is null order by vigente_de desc limit 1;
  insert into caixinha.semanas (inicio, fim, valor_esperado)
    select d::date, d::date + 2, coalesce(v_esperado, 200) from generate_series(v_primeira, v_atual, interval '7 days') d
    on conflict (inicio) do nothing;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'registrar_ou_pedir(text, jsonb, text)', 'decidir_pedido(uuid, boolean, text, date)', 'cancelar_pedido(uuid)',
    'registrar_venda(jsonb)', 'cancelar_venda(uuid, text)', 'marcar_lote_recebido(uuid, date)', 'garantir_semanas(date)']
  loop
    execute format('revoke all on function caixinha.%s from public, anon', f);
    execute format('grant execute on function caixinha.%s to authenticated', f);
  end loop;
end $$;

------------------------------------------------------------------
-- 5) Views de cálculo (patrimônio = caixa + estoque a custo + a receber de clientes + empréstimos em aberto)
------------------------------------------------------------------
create or replace view caixinha.v_mov_calc with (security_invoker = true) as
select m.id, m.data, m.tipo, m.sentido, m.valor, m.conta_id, m.investimento_id, m.socio_id,
  case m.sentido when 'entrada' then m.valor else -m.valor end as caixa,
  case when m.tipo in ('compra_mercadoria','frete','emprestimo_saida','outro_investimento')
    then case m.sentido when 'saida' then m.valor else -m.valor end else 0 end as aplicado,
  case when m.tipo in ('venda','emprestimo_recebimento','outro_retorno')
    then case m.sentido when 'entrada' then m.valor else -m.valor end else 0 end as retorno_principal,
  case when m.tipo in ('juros','multa')
    then case m.sentido when 'entrada' then m.valor else -m.valor end else 0 end as lucro_juros,
  m.venda_id
from caixinha.movimentacoes m;

create or replace view caixinha.v_estoque with (security_invoker = true) as
select
  count(*) filter (where f.vendido_em is null and l.recebido_em is not null)::int as frascos_disponiveis,
  count(*) filter (where f.vendido_em is null and l.recebido_em is null)::int as frascos_em_transito,
  coalesce(sum((l.custo + l.frete) / l.qtd_fracoes) filter (where f.vendido_em is null), 0)::numeric(12,2) as valor_custo
from caixinha.mercadoria_fracoes f join caixinha.mercadoria_lotes l on l.investimento_id = f.lote_id;

create or replace view caixinha.v_composicao_patrimonio with (security_invoker = true) as
select 'caixa'::text as componente, coalesce(sum(saldo), 0)::numeric(12,2) as valor from caixinha.v_saldo_contas
union all
select 'mercadoria', valor_custo from caixinha.v_estoque
union all
select 'a_receber', coalesce(sum(p.valor - p.pago_valor), 0)::numeric(12,2)
  from caixinha.venda_parcelas p join caixinha.vendas v on v.id = p.venda_id where not v.cancelada
union all
select tipo, coalesce(sum(capital_aberto), 0)::numeric(12,2) from caixinha.v_resultado_investimento where tipo <> 'mercadoria' group by tipo;

create or replace view caixinha.v_patrimonio_semanal with (security_invoker = true) as
with limites as (select date_trunc('week', min(data))::date as ini from caixinha.movimentacoes),
semanas as (
  select gs::date as semana_inicio, least((gs + interval '6 days')::date, current_date) as semana_fim
  from limites, generate_series(limites.ini, date_trunc('week', current_date)::date, interval '1 week') gs
  where limites.ini is not null
),
calc as (
  select s.semana_inicio,
    coalesce((select sum(caixa) from caixinha.v_mov_calc where data <= s.semana_fim), 0) as caixa,
    coalesce((select sum((l.custo + l.frete) / l.qtd_fracoes *
        (select count(*) from caixinha.mercadoria_fracoes f where f.lote_id = l.investimento_id and (f.vendido_em is null or f.vendido_em > s.semana_fim)))
      from caixinha.mercadoria_lotes l where l.pago_em <= s.semana_fim), 0) as estoque,
    coalesce((select sum(v.valor_total) from caixinha.vendas v where not v.cancelada and v.data <= s.semana_fim), 0)
      - coalesce((select sum(c.retorno_principal) from caixinha.v_mov_calc c join caixinha.vendas v2 on v2.id = c.venda_id
                  where not v2.cancelada and c.data <= s.semana_fim), 0) as a_receber,
    coalesce((select sum(greatest(0, x.a - x.r)) from (
        select sum(c.aplicado) a, sum(c.retorno_principal) r
        from caixinha.v_mov_calc c join caixinha.investimentos i on i.id = c.investimento_id
        where c.data <= s.semana_fim and i.tipo <> 'mercadoria' group by c.investimento_id) x), 0) as emprestimos
  from semanas s
)
select semana_inicio,
  caixa::numeric(12,2) as caixa,
  (estoque + a_receber + emprestimos)::numeric(12,2) as capital_aplicado,
  (caixa + estoque + a_receber + emprestimos)::numeric(12,2) as patrimonio
from calc;

create or replace view caixinha.v_participacao_socios with (security_invoker = true) as
select s.id, s.nome, coalesce(sum(a.valor) filter (where not a.anterior), 0)::numeric(12,2) as total_aportado,
  case when sum(sum(a.valor) filter (where not a.anterior)) over () > 0
    then round(coalesce(sum(a.valor) filter (where not a.anterior), 0) / sum(sum(a.valor) filter (where not a.anterior)) over (), 4)
    else round(1.0 / count(*) over (), 4) end as participacao
from caixinha.socios s left join caixinha.aportes a on a.socio_id = s.id
where s.ativo group by s.id, s.nome;

-- Tudo que ainda vai entrar: parcelas de vendas e de empréstimos
create or replace view caixinha.v_a_receber with (security_invoker = true) as
select 'venda'::text as origem, p.id as parcela_id, v.id as ref_id, v.cliente_id, c.nome as cliente, c.telefone,
  p.numero, (select count(*) from caixinha.venda_parcelas q where q.venda_id = v.id)::int as total_parcelas,
  p.vencimento, p.valor, p.pago_valor, (p.valor - p.pago_valor) as restante, v.descricao
from caixinha.venda_parcelas p join caixinha.vendas v on v.id = p.venda_id left join caixinha.clientes c on c.id = v.cliente_id
where not v.cancelada and p.pago_valor < p.valor
union all
select 'emprestimo', p.id, e.investimento_id, e.cliente_id, coalesce(c.nome, e.tomador), c.telefone,
  coalesce(p.numero, 1), (select count(*) from caixinha.emprestimo_parcelas q where q.emprestimo_id = e.investimento_id)::int,
  p.vencimento, p.valor, p.pago_valor, (p.valor - p.pago_valor), i.nome
from caixinha.emprestimo_parcelas p join caixinha.emprestimos e on e.investimento_id = p.emprestimo_id
  join caixinha.investimentos i on i.id = e.investimento_id left join caixinha.clientes c on c.id = e.cliente_id
where p.pago_valor < p.valor;

-- Resultado de cada compra de mercadoria, contando pelo que já foi vendido
create or replace view caixinha.v_resultado_lote with (security_invoker = true) as
select l.investimento_id as id, i.nome, l.qtd_fracoes,
  count(f.id) filter (where f.vendido_em is not null)::int as vendidos,
  coalesce(sum(f.preco_venda) filter (where f.vendido_em is not null), 0)::numeric(12,2) as receita,
  ((l.custo + l.frete) / l.qtd_fracoes * count(f.id) filter (where f.vendido_em is not null))::numeric(12,2) as custo_vendido,
  (coalesce(sum(f.preco_venda) filter (where f.vendido_em is not null), 0)
    - (l.custo + l.frete) / l.qtd_fracoes * count(f.id) filter (where f.vendido_em is not null))::numeric(12,2) as lucro
from caixinha.mercadoria_lotes l join caixinha.investimentos i on i.id = l.investimento_id
  left join caixinha.mercadoria_fracoes f on f.lote_id = l.investimento_id
group by l.investimento_id, i.nome, l.qtd_fracoes, l.custo, l.frete;

grant select on caixinha.v_estoque, caixinha.v_a_receber, caixinha.v_resultado_lote to authenticated;
