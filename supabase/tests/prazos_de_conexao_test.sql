-- Prazos de conexões paradas (ADR 0040). Rodar com: supabase test db
begin;
create extension if not exists pgtap with schema extensions;

select plan(6);

create function pg_temp.ajuste(p_role text, p_nome text) returns text language sql as $$
  select split_part(c, '=', 2)
  from pg_db_role_setting s
  join pg_roles r on r.oid = s.setrole
  cross join unnest(s.setconfig) c
  where r.rolname = p_role and s.setdatabase = 0 and split_part(c, '=', 1) = p_nome
$$;

select is(pg_temp.ajuste('authenticator', 'idle_in_transaction_session_timeout'), '30s', 'Data API: transação parada cai em 30 s');
select is(pg_temp.ajuste('postgres', 'idle_in_transaction_session_timeout'), '60s', 'postgres: transação parada cai em 60 s');
select is(pg_temp.ajuste('postgres', 'idle_session_timeout'), '30min', 'postgres: sessão parada fecha em 30 min');

-- O PostgREST mantém uma conexão de escuta parada: derrubá-la faria a API reconectar sem parar.
select is(pg_temp.ajuste('authenticator', 'idle_session_timeout'), null, 'Data API: sem prazo de sessão parada');

-- Os limites que o Supabase já traz continuam valendo (consulta longa também segura vaga no pool).
select isnt(pg_temp.ajuste('authenticator', 'statement_timeout'), null, 'Data API: consulta tem tempo máximo');
select isnt(pg_temp.ajuste('authenticator', 'lock_timeout'), null, 'Data API: espera por bloqueio tem tempo máximo');

select * from finish();
rollback;
