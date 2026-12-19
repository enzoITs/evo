-- Teste da web (UNI): a transferência sem saldo dizia "tem 4.000" (a quantidade tem 3 casas no banco). Passa a dizer "tem 4"
-- (e "tem 1,5" quando tiver fração). A função só recebe a troca do texto da mensagem.
do $patch$
declare
  v_def text;
  v_old text;
begin
  v_def := pg_get_functiondef('public.transfer_stock(uuid, uuid, uuid, numeric, text)'::regprocedure);
  v_old := v_def;
  v_def := replace(v_def, 'v_de, coalesce(v_saldo, 0) using errcode', 'v_de, replace(trim_scale(coalesce(v_saldo, 0))::text, ''.'', '','') using errcode');
  if v_def = v_old then
    raise exception 'transfer_stock: trecho esperado não encontrado';
  end if;
  execute v_def;
end;
$patch$;
