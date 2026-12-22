-- Assinatura cobrada pelo Asaas (ADR 0039): planos, cobranças, eventos, acesso e isolamento. Rodar com: supabase test db
begin;
create extension if not exists pgtap with schema extensions;

select plan(73);

insert into auth.users (id, email, email_confirmed_at) values
  ('aaaaaaaa-0000-0000-0000-0000000000e1', 'dona-asaas@teste.dev', now()),
  ('aaaaaaaa-0000-0000-0000-0000000000e2', 'func-asaas@teste.dev', now()),
  ('aaaaaaaa-0000-0000-0000-0000000000e3', 'outra-asaas@teste.dev', now()),
  ('aaaaaaaa-0000-0000-0000-0000000000e4', 'admin-asaas@teste.dev', now());

set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000e1", "role": "authenticated"}';
select public.create_company('Loja Asaas') as empresa \gset
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000e3", "role": "authenticated"}';
select public.create_company('Outra Loja Asaas') as outra \gset
reset role;
insert into public.company_members (company_id, user_id, role) values (:'empresa', 'aaaaaaaa-0000-0000-0000-0000000000e2', 'staff');

-- ---------------------------------------------------------------- planos e preços
select is(public.plan_price_cents('pro', 'monthly'), 4990::bigint, 'Pro mensal vem da tabela plans');
select is(public.plan_price_cents('pro', 'semiannual'), 27445::bigint, 'Pro semestral');
select is(public.plan_price_cents('deluxe', 'yearly'), 189900::bigint, 'Deluxe anual');
select ok(public.plan_price_cents('pro', 'semiannual') / 6 < public.plan_price_cents('pro', 'monthly'), 'semestral: o mês sai mais barato');
select ok(public.plan_price_cents('pro', 'yearly') / 12 < public.plan_price_cents('pro', 'semiannual') / 6, 'anual: o mês sai ainda mais barato');
select is(public.plan_price_cents('pro', 'weekly'), null, 'ciclo desconhecido não tem preço');
select is(public.billing_cycle_interval('semiannual'), interval '6 months', 'semestral = 6 meses');

-- ---------------------------------------------------------------- permissões e RLS
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000e1", "role": "authenticated"}';
select is((select count(*)::int from public.plans), 4, 'logado lê os planos');
select throws_ok($$ update public.plans set monthly_cents = 1 where id = 'pro' $$, '42501', null, 'tela não muda preço');
select throws_ok($$ insert into public.payments (company_id, asaas_payment_id, kind, plan, billing_cycle, amount_cents, status, due_date, period_start, period_end)
  values (gen_random_uuid(), 'pay_x', 'manual', 'pro', 'monthly', 100, 'received', current_date, current_date, current_date + 30) $$,
  '42501', null, 'tela não cria cobrança');
select throws_ok($$ select * from public.payment_webhook_events $$, '42501', null, 'tela não lê eventos de webhook');
select throws_ok($$ update public.subscriptions set paid_until = current_date + 999 $$, '42501', null, 'tela não libera a própria assinatura');
select throws_ok($$ select public.billing_apply_payment('{"id":"pay_1"}'::jsonb) $$, '42501', null, 'tela não aplica pagamento');
select throws_ok($$ select public.billing_set_customer(gen_random_uuid(), 'cus_abc', 'sandbox') $$, '42501', null, 'tela não grava cliente do Asaas');

-- ---------------------------------------------------------------- contratação: preço do banco, só o dono
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000e2", "role": "authenticated"}';
select throws_ok(format($$ select public.billing_prepare(%L, 'pro', 'monthly', 'manual') $$, :'empresa'), '42501', null, 'funcionário não contrata');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000e3", "role": "authenticated"}';
select throws_ok(format($$ select public.billing_prepare(%L, 'pro', 'monthly', 'manual') $$, :'empresa'), '42501', null, 'dono de outra empresa não contrata');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000e1", "role": "authenticated"}';
select throws_ok(format($$ select public.billing_prepare(%L, 'essencial', 'monthly', 'manual') $$, :'empresa'), '22023', null, 'Essencial não se contrata');
select throws_ok(format($$ select public.billing_prepare(%L, 'pro', 'weekly', 'manual') $$, :'empresa'), '22023', null, 'ciclo inválido');
select is(public.billing_prepare(:'empresa', 'completo', 'semiannual', 'manual') ->> 'price_cents', '60445', 'preço do plano vem do banco');
select throws_ok(format($$ select public.billing_prepare(%L, 'pro', 'monthly', 'manual') $$, :'empresa'), '55000', null, 'trava de 90 s impede duas cobranças ao mesmo tempo');

reset role;
select public.billing_release(:'empresa');

-- Durante o teste o primeiro vencimento é o dia seguinte ao fim do teste
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000e1", "role": "authenticated"}';
select is((public.billing_prepare(:'empresa', 'pro', 'monthly', 'manual') ->> 'first_due_on')::date,
          (select trial_ends_at + 1 from public.subscriptions where company_id = :'empresa'), 'cobrança só vence depois do teste grátis');
reset role;
select public.billing_release(:'empresa');

-- ---------------------------------------------------------------- cobrança manual: criar, confirmar, liberar
select public.billing_set_customer(:'empresa', 'cus_000001', 'sandbox');
select lives_ok(format($$ select public.billing_record_manual(%L, jsonb_build_object(
  'plan', 'pro', 'cycle', 'monthly', 'env', 'sandbox', 'customer_id', 'cus_000001',
  'payment', jsonb_build_object('id', 'pay_m1', 'customer', 'cus_000001', 'status', 'PENDING', 'value', 49.90, 'billingType', 'UNDEFINED',
     'dueDate', (current_date - 10)::text, 'invoiceUrl', 'https://sandbox.asaas.com/i/m1', 'externalReference', 'evo:' || %L || ':' || (current_date - 10)::text))) $$,
  :'empresa', :'empresa'), 'registra a cobrança manual');
select is((select status from public.payments where asaas_payment_id = 'pay_m1'), 'pending', 'nasce pendente');
select is((select amount_cents from public.payments where asaas_payment_id = 'pay_m1'), 4990::bigint, 'valor em centavos');
select is((select period_end - period_start from public.payments where asaas_payment_id = 'pay_m1'), (select (current_date - 10 + interval '1 month')::date - (current_date - 10)), 'período de 1 mês');

-- teste vencido: pendente não libera nada
update public.subscriptions set trial_ends_at = (now() at time zone 'America/Sao_Paulo')::date - 30 where company_id = :'empresa';
select is(public.subscription_state(:'empresa'), 'trial_expired', 'pagamento pendente: continua sem acesso pago');
select is(public.current_plan(:'empresa'), 'essencial', 'pendente: Essencial');

-- confirmado: libera o plano pago
select is(public.billing_apply_payment(jsonb_build_object('id', 'pay_m1', 'customer', 'cus_000001', 'status', 'RECEIVED', 'value', 49.90,
  'billingType', 'PIX', 'dueDate', (current_date - 10)::text, 'paymentDate', (current_date - 8)::text), 'PAYMENT_RECEIVED') ->> 'result', 'applied', 'aplica o pagamento');
select is((select status from public.payments where asaas_payment_id = 'pay_m1'), 'received', 'cobrança recebida');
select is((select paid_on from public.payments where asaas_payment_id = 'pay_m1'), current_date - 8, 'data do pagamento vem do Asaas');
select is(public.current_plan(:'empresa'), 'pro', 'plano contratado vale depois da confirmação');
select is((select status from public.subscriptions where company_id = :'empresa'), 'active', 'assinatura ativa');
select is((select paid_until from public.subscriptions where company_id = :'empresa'), (current_date - 10 + interval '1 month')::date, 'pago até o fim do período');

-- o mesmo aviso de novo não duplica nada
select is(public.billing_apply_payment(jsonb_build_object('id', 'pay_m1', 'customer', 'cus_000001', 'status', 'RECEIVED', 'value', 49.90,
  'dueDate', (current_date - 10)::text, 'paymentDate', (current_date - 8)::text), 'PAYMENT_RECEIVED') ->> 'result', 'applied', 'reaplicar é inofensivo');
select is((select count(*)::int from public.payments where company_id = :'empresa'), 1, 'continua uma cobrança só');
select is((select count(*)::int from public.notifications where company_id = :'empresa' and dedupe_key = 'pay-pay_m1-ok'), 1, 'um aviso de pagamento só');

-- vencida: tolerância configurável
update public.subscriptions set paid_until = (now() at time zone 'America/Sao_Paulo')::date - 3 where company_id = :'empresa';
select is(public.subscription_state(:'empresa'), 'grace', 'venceu há 3 dias: tolerância de 7');
update public.billing_settings set grace_days = 2;
select is(public.subscription_state(:'empresa'), 'overdue', 'tolerância configurada para 2 dias: já em atraso');
select is(public.current_plan(:'empresa'), 'essencial', 'em atraso: volta ao Essencial');
update public.billing_settings set grace_days = 7;
update public.subscriptions set paid_until = (now() at time zone 'America/Sao_Paulo')::date + 10 where company_id = :'empresa';

-- ---------------------------------------------------------------- relação cobrança x cliente
select is(public.billing_apply_payment(jsonb_build_object('id', 'pay_x1', 'customer', 'cus_999999', 'status', 'RECEIVED', 'value', 49.90,
  'dueDate', current_date::text, 'externalReference', 'evo:' || :'empresa' || ':x'), 'PAYMENT_RECEIVED') ->> 'result', 'mismatch', 'cobrança de outro cliente não vale');
select is((select count(*)::int from public.payments where asaas_payment_id = 'pay_x1'), 0, 'e não é gravada');
select is(public.billing_apply_payment(jsonb_build_object('id', 'pay_y1', 'customer', 'cus_desconhecido', 'status', 'RECEIVED', 'value', 49.90,
  'dueDate', current_date::text), 'PAYMENT_RECEIVED') ->> 'result', 'unknown', 'cobrança de quem não conhecemos é ignorada');
select is(public.billing_apply_payment(jsonb_build_object('id', 'pay_z1', 'customer', 'cus_000001', 'status', 'RECEIVED', 'value', 49.90,
  'dueDate', 'ontem'), 'PAYMENT_RECEIVED') ->> 'result', 'invalid', 'cobrança sem vencimento válido é recusada');
select is(public.billing_apply_payment(jsonb_build_object('id', 'pay_z2', 'customer', 'cus_000001', 'status', 'ESTRANHO', 'value', 49.90,
  'dueDate', current_date::text), 'PAYMENT_UPDATED') ->> 'result', 'unknown_status', 'situação que não conhecemos é recusada');

-- ---------------------------------------------------------------- estorno e contestação tiram o acesso
select public.billing_apply_payment(jsonb_build_object('id', 'pay_m1', 'customer', 'cus_000001', 'status', 'REFUNDED', 'value', 49.90,
  'dueDate', (current_date - 10)::text), 'PAYMENT_REFUNDED');
select is((select status from public.payments where asaas_payment_id = 'pay_m1'), 'refunded', 'estornada');
select is(public.current_plan(:'empresa'), 'essencial', 'estorno: sem acesso pago');
select public.billing_apply_payment(jsonb_build_object('id', 'pay_m1', 'customer', 'cus_000001', 'status', 'RECEIVED', 'value', 49.90,
  'dueDate', (current_date - 10)::text, 'paymentDate', (current_date - 8)::text), 'PAYMENT_RECEIVED_IN_CASH_UNDONE');
select is((select status from public.payments where asaas_payment_id = 'pay_m1'), 'received', 'a ordem dos avisos não importa: vale o estado atual');
select public.billing_apply_payment(jsonb_build_object('id', 'pay_m1', 'customer', 'cus_000001', 'status', 'CHARGEBACK_REQUESTED', 'value', 49.90,
  'dueDate', (current_date - 10)::text), 'PAYMENT_CHARGEBACK_REQUESTED');
select is((select status from public.payments where asaas_payment_id = 'pay_m1'), 'chargeback', 'contestada');
select is(public.current_plan(:'empresa'), 'essencial', 'contestação: sem acesso pago');

-- ---------------------------------------------------------------- próxima cobrança manual (uma por período)
select public.billing_apply_payment(jsonb_build_object('id', 'pay_m1', 'customer', 'cus_000001', 'status', 'RECEIVED', 'value', 49.90,
  'dueDate', (current_date - 10)::text, 'paymentDate', (current_date - 8)::text), 'PAYMENT_RECEIVED');
select is((public.billing_next_manual(:'empresa') ->> 'due_on')::date, (current_date - 10 + interval '1 month')::date, 'próxima cobrança vence no fim do período pago');
select is(public.billing_next_manual(:'empresa'), null, 'com a trava ligada não gera duas');
select public.billing_release(:'empresa');
select public.billing_record_manual(:'empresa', jsonb_build_object('plan', 'pro', 'cycle', 'monthly', 'env', 'sandbox', 'customer_id', 'cus_000001',
  'payment', jsonb_build_object('id', 'pay_m2', 'customer', 'cus_000001', 'status', 'PENDING', 'value', 49.90, 'billingType', 'UNDEFINED',
    'dueDate', (current_date - 10 + interval '1 month')::date::text, 'invoiceUrl', 'https://sandbox.asaas.com/i/m2')));
select is(public.billing_next_manual(:'empresa'), null, 'já existe a cobrança do período: nada a gerar');
select is(public.billing_apply_payment(jsonb_build_object('id', 'pay_m2b', 'customer', 'cus_000001', 'status', 'PENDING', 'value', 49.90,
  'dueDate', (current_date - 10 + interval '1 month')::date::text), 'PAYMENT_CREATED') ->> 'result', 'duplicate_period', 'duas cobranças manuais do mesmo período: a segunda é recusada');

-- cartão recusado marca a cobrança
select public.billing_apply_payment(jsonb_build_object('id', 'pay_m2', 'customer', 'cus_000001', 'status', 'PENDING', 'value', 49.90,
  'dueDate', (current_date - 10 + interval '1 month')::date::text), 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED');
select is((select failure_reason from public.payments where asaas_payment_id = 'pay_m2'), 'Cartão recusado', 'recusa do cartão fica registrada');
select public.billing_apply_payment(jsonb_build_object('id', 'pay_m2', 'customer', 'cus_000001', 'status', 'RECEIVED', 'value', 49.90,
  'dueDate', (current_date - 10 + interval '1 month')::date::text, 'paymentDate', current_date::text), 'PAYMENT_RECEIVED');
select is((select failure_reason from public.payments where asaas_payment_id = 'pay_m2'), null, 'pago: some a recusa');

-- ---------------------------------------------------------------- cancelamento no fim do período
update public.subscriptions set paid_until = (now() at time zone 'America/Sao_Paulo')::date + 5 where company_id = :'empresa';
select public.billing_cancel_record(:'empresa', 'aaaaaaaa-0000-0000-0000-0000000000e1');
select is(public.subscription_state(:'empresa'), 'active', 'cancelada: vale até o fim do período pago');
update public.subscriptions set paid_until = (now() at time zone 'America/Sao_Paulo')::date - 1 where company_id = :'empresa';
select is(public.subscription_state(:'empresa'), 'canceled', 'depois do período pago: cancelada, sem tolerância');
select is((select cancel_at_period_end from public.subscriptions where company_id = :'empresa'), true, 'marca de cancelamento');

-- ---------------------------------------------------------------- eventos de webhook: idempotência
select is(public.billing_event_register('evt_1', 'PAYMENT_RECEIVED', 'pay_m1', '{}'::jsonb), 'new', 'primeiro aviso');
select is(public.billing_event_register('evt_1', 'PAYMENT_RECEIVED', 'pay_m1', '{}'::jsonb), 'retry', 'reenvio de aviso que não terminou: tenta de novo');
select public.billing_event_finish('evt_1', 'processed', :'empresa', null);
select is(public.billing_event_register('evt_1', 'PAYMENT_RECEIVED', 'pay_m1', '{}'::jsonb), 'done', 'aviso já processado: não processa de novo');
select public.billing_event_register('evt_2', 'PAYMENT_OVERDUE', 'pay_m1', '{}'::jsonb);
select public.billing_event_finish('evt_2', 'failed', null, 'falha: asaas_500');
select is(public.billing_event_register('evt_2', 'PAYMENT_OVERDUE', 'pay_m1', '{}'::jsonb), 'retry', 'aviso que falhou volta a ser processado');

-- ---------------------------------------------------------------- pagou durante o teste: o teste vai até o fim
reset role;
insert into public.subscriptions (company_id, status, trial_ends_at)
  select c.id, 'trial', (now() at time zone 'America/Sao_Paulo')::date + 5 from public.companies c where c.id = :'outra'
  on conflict (company_id) do update set status = 'trial', trial_ends_at = (now() at time zone 'America/Sao_Paulo')::date + 5, paid_until = null;
select public.billing_set_customer(:'outra', 'cus_000002', 'sandbox');
select public.billing_record_manual(:'outra', jsonb_build_object('plan', 'completo', 'cycle', 'yearly', 'env', 'sandbox', 'customer_id', 'cus_000002',
  'payment', jsonb_build_object('id', 'pay_t1', 'customer', 'cus_000002', 'status', 'PENDING', 'value', 1099.00, 'billingType', 'UNDEFINED',
    'dueDate', ((now() at time zone 'America/Sao_Paulo')::date + 6)::text)));
select public.billing_apply_payment(jsonb_build_object('id', 'pay_t1', 'customer', 'cus_000002', 'status', 'CONFIRMED', 'value', 1099.00,
  'dueDate', ((now() at time zone 'America/Sao_Paulo')::date + 6)::text, 'confirmedDate', current_date::text), 'PAYMENT_CONFIRMED');
select is(public.subscription_state(:'outra'), 'trial', 'pagou no teste: continua no teste até o fim');
select is(public.current_plan(:'outra'), 'deluxe', 'e com tudo liberado');
update public.subscriptions set trial_ends_at = (now() at time zone 'America/Sao_Paulo')::date - 1 where company_id = :'outra';
select is(public.subscription_state(:'outra'), 'active', 'acabou o teste: segue como assinante');
select is(public.current_plan(:'outra'), 'completo', 'no plano pago');

-- ---------------------------------------------------------------- adoção de assinatura cuja resposta se perdeu
select public.billing_apply_subscription(jsonb_build_object('id', 'sub_lost1', 'customer', 'cus_000002', 'status', 'ACTIVE',
  'externalReference', 'evo:' || :'outra' || ':sub'), 'SUBSCRIPTION_CREATED');
select is((select asaas_subscription_id from public.subscriptions where company_id = :'outra'), 'sub_lost1', 'assinatura criada no Asaas e perdida no caminho é adotada');
select public.billing_apply_subscription(jsonb_build_object('id', 'sub_lost1', 'customer', 'cus_000002', 'status', 'INACTIVE', 'deleted', false), 'SUBSCRIPTION_INACTIVATED');
select is((select cancel_at_period_end from public.subscriptions where company_id = :'outra'), true, 'assinatura inativada no Asaas: não renova mais');

-- ---------------------------------------------------------------- RLS: cada dono só vê as próprias cobranças
set local role authenticated;
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000e1", "role": "authenticated"}';
select is((select count(*)::int from public.payments), 2, 'dono vê as cobranças da própria empresa');
select is((select count(*)::int from public.payments where company_id = :'outra'), 0, 'e nenhuma da outra');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000e2", "role": "authenticated"}';
select is((select count(*)::int from public.payments), 0, 'funcionário não vê cobranças');
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000e3", "role": "authenticated"}';
select is((select count(*)::int from public.payments), 1, 'a outra empresa vê só a dela');

-- admin continua podendo ativar à mão, agora também no semestral
set local request.jwt.claims = '{"sub": "aaaaaaaa-0000-0000-0000-0000000000e4", "role": "authenticated", "aal": "aal2", "app_metadata": {"role": "evo_admin"}}';
select lives_ok(format($$ select public.admin_set_subscription(%L, 'active', null, (now() at time zone 'America/Sao_Paulo')::date + 180, 27445, null, 'pro', 'semiannual') $$, :'empresa'),
  'admin ativa no ciclo semestral');

select * from finish();
rollback;
