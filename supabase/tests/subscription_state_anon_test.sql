-- Segurança do login (T8): anon não executa subscription_state; quem entrou executa. Rodar com: supabase test db
begin;
create extension if not exists pgtap with schema extensions;

select plan(4);

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-0000000000d1', 'dona-anon@teste.dev', now());

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000d1", "role": "authenticated"}';
select public.create_company('Loja Anon') as empresa \gset

select is(public.subscription_state(:'empresa'), 'trial', 'quem entrou lê a situação da própria empresa');

reset role;
select ok(not has_function_privilege('anon', 'public.subscription_state(uuid)', 'execute'), 'anon não tem execute (nem por PUBLIC)');
select ok(has_function_privilege('authenticated', 'public.subscription_state(uuid)', 'execute'), 'authenticated tem execute');

set local role anon;
select throws_ok(format($$ select public.subscription_state(%L) $$, :'empresa'), '42501', null, 'anon chamando a função recebe permissão negada');

select * from finish();
rollback;
