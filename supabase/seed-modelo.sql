-- MODELO de carga inicial (saldos de partida). Não contém dados reais.
-- Como usar: copie este arquivo, preencha os valores na primeira parte (bloco "ajuste aqui"),
-- rode UMA vez no SQL Editor do Supabase e NÃO suba a cópia preenchida para o git.
-- Rode somente depois das migrações 001 a 004.

do $$
declare
  -- ====== ajuste aqui ======
  v_data_inicio    date    := current_date;   -- data dos saldos de partida
  v_caixa          numeric := 0;              -- dinheiro em caixa nessa data
  v_caixas_estoque int     := 0;              -- caixas fechadas em estoque
  v_custo_caixa    numeric := 0;              -- quanto custou cada caixa
  v_frascos_caixa  int     := 4;              -- frascos por caixa
  v_codigo_socio   text    := 'TROCAR-CODIGO-SOCIO';
  v_codigo_tes     text    := 'TROCAR-CODIGO-TESOUREIRO';
  -- fiados de antes do app: um item por cliente {"nome":"...","telefone":"...","valor":0}
  v_fiados         jsonb   := '[]'::jsonb;
  -- aportes anteriores de cada papel, já contidos no caixa acima: [{"data":"AAAA-MM-DD","valor":0}]
  v_aportes_tes    jsonb   := '[]'::jsonb;
  v_aportes_socio  jsonb   := '[]'::jsonb;
  -- ====== fim do ajuste ======
  v_conta uuid; v_inv uuid; v_cli uuid; v_venda uuid; v_item jsonb;
begin
  if v_caixa <= 0 and v_caixas_estoque <= 0 and jsonb_array_length(v_fiados) = 0 then
    raise exception 'Preencha os valores do bloco "ajuste aqui" antes de rodar';
  end if;
  if v_codigo_socio like 'TROCAR%' or v_codigo_tes like 'TROCAR%' then
    raise exception 'Defina os dois códigos de convite';
  end if;

  select id into v_conta from caixinha.contas where ativa order by nome limit 1;

  if v_caixa > 0 then
    insert into caixinha.movimentacoes (data, tipo, sentido, valor, conta_id, descricao)
      values (v_data_inicio, 'ajuste', 'entrada', v_caixa, v_conta, 'Saldo inicial anterior ao app');
  end if;

  if v_caixas_estoque > 0 then
    insert into caixinha.investimentos (tipo, nome, status, valor_aplicado, aplicado_em)
      values ('mercadoria', 'Estoque inicial', 'em venda', v_caixas_estoque * v_custo_caixa, v_data_inicio) returning id into v_inv;
    insert into caixinha.mercadoria_lotes (investimento_id, custo, frete, pago_em, recebido_em, qtd_fracoes)
      values (v_inv, v_caixas_estoque * v_custo_caixa, 0, v_data_inicio, v_data_inicio, v_caixas_estoque * v_frascos_caixa);
    insert into caixinha.mercadoria_fracoes (lote_id, descricao)
      select v_inv, 'Frasco ' || g from generate_series(1, v_caixas_estoque * v_frascos_caixa) g;
  end if;

  for v_item in select * from jsonb_array_elements(v_fiados) loop
    insert into caixinha.clientes (nome, telefone) values (v_item->>'nome', nullif(v_item->>'telefone', '')) returning id into v_cli;
    insert into caixinha.vendas (cliente_id, data, descricao, valor_total, forma, origem)
      values (v_cli, v_data_inicio, 'Fiado anterior ao app', (v_item->>'valor')::numeric, 'prazo', 'anterior') returning id into v_venda;
    insert into caixinha.venda_parcelas (venda_id, numero, vencimento, valor)
      values (v_venda, 1, null, (v_item->>'valor')::numeric);
  end loop;

  insert into caixinha.config (chave, valor) values ('codigo_convite', v_codigo_socio), ('codigo_tesoureiro', v_codigo_tes)
    on conflict (chave) do update set valor = excluded.valor;
  if jsonb_array_length(v_aportes_tes) > 0 then
    insert into caixinha.config (chave, valor) values ('carga_inicial_tesoureiro', jsonb_build_object('aportes', v_aportes_tes)::text)
      on conflict (chave) do update set valor = excluded.valor;
  end if;
  if jsonb_array_length(v_aportes_socio) > 0 then
    insert into caixinha.config (chave, valor) values ('carga_inicial_socio', jsonb_build_object('aportes', v_aportes_socio)::text)
      on conflict (chave) do update set valor = excluded.valor;
  end if;
end $$;
