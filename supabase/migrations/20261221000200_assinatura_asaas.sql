-- Assinatura do Evo cobrada pelo Asaas (ADR 0039). A conta Asaas é do Evo (não é a do cliente da ADR 0027).
-- Cria plans, payments e payment_webhook_events, amplia subscriptions e troca a regra de acesso para usar
-- a tolerância configurável. Quem muda o status financeiro é só o servidor (service_role), nunca a tela.
-- Preço vem de plans (nunca da tela). A ativação manual pelo admin (admin_set_subscription) continua valendo.

-- ---------------------------------------------------------------------------
-- 1) Ciclos: mensal, semestral e anual
-- ---------------------------------------------------------------------------
alter table public.subscriptions drop constraint if exists subscriptions_billing_cycle_check;
alter table public.subscriptions drop constraint if exists subscriptions_requested_cycle_check;
alter table public.subscriptions
  add constraint subscriptions_billing_cycle_check check (billing_cycle in ('monthly', 'semiannual', 'yearly')),
  add constraint subscriptions_requested_cycle_check check (requested_cycle is null or requested_cycle in ('monthly', 'semiannual', 'yearly'));

-- ---------------------------------------------------------------------------
-- 2) Configuração de cobrança (uma linha) e catálogo de planos com preço
-- ---------------------------------------------------------------------------
create table public.billing_settings (
  id boolean primary key default true check (id),
  grace_days int not null default 7 check (grace_days between 0 and 60),
  updated_at timestamptz not null default now()
);
insert into public.billing_settings (id, grace_days) values (true, 7);
alter table public.billing_settings enable row level security;
create policy "billing_settings: logado lê" on public.billing_settings for select to authenticated using (true);
revoke all on public.billing_settings from public, anon, authenticated;
grant select on public.billing_settings to authenticated;
comment on table public.billing_settings is
  'Tolerância (dias) depois do vencimento antes de voltar ao Essencial. Mude com: update public.billing_settings set grace_days = N;';

create table public.plans (
  id text primary key check (id in ('essencial', 'pro', 'completo', 'deluxe')),
  name text not null,
  monthly_cents bigint not null check (monthly_cents >= 0),
  semiannual_cents bigint not null check (semiannual_cents >= 0),
  yearly_cents bigint not null check (yearly_cents >= 0),
  active boolean not null default true,
  sort int not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- quanto mais meses de uma vez, mais barato o mês (semestral < 6 mensais; anual < 2 semestrais)
  check (semiannual_cents <= monthly_cents * 6 and yearly_cents <= semiannual_cents * 2)
);
create trigger plans_updated_at before update on public.plans
  for each row execute function public.set_updated_at();
alter table public.plans enable row level security;
create policy "plans: logado lê" on public.plans for select to authenticated using (true);
revoke all on public.plans from public, anon, authenticated;
grant select on public.plans to authenticated;

-- Mesma tabela de packages/core/src/plans.ts (um teste confere). Quanto mais meses de uma vez, mais barato o mês:
-- mensal 1x, semestral 5,5x (cada mês sai 8,3% mais barato) e anual 10x (cada mês sai 16,7% mais barato).
insert into public.plans (id, name, monthly_cents, semiannual_cents, yearly_cents, sort) values
  ('essencial', 'Essencial', 0, 0, 0, 1),
  ('pro', 'Pro', 4990, 27445, 49900, 2),
  ('completo', 'Completo', 10990, 60445, 109900, 3),
  ('deluxe', 'Deluxe', 18990, 104445, 189900, 4);

create or replace function public.plan_price_cents(p_plan text, p_cycle text)
returns bigint
language sql
stable
set search_path = ''
as $$
  select case p_cycle when 'monthly' then monthly_cents when 'semiannual' then semiannual_cents when 'yearly' then yearly_cents end
  from public.plans where id = p_plan and active;
$$;

create or replace function public.billing_cycle_interval(p_cycle text)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case p_cycle when 'monthly' then interval '1 month' when 'semiannual' then interval '6 months' when 'yearly' then interval '1 year' end;
$$;

-- ---------------------------------------------------------------------------
-- 3) subscriptions: campos do Asaas (o cliente não lê nenhum deles; vão por my_subscription)
-- ---------------------------------------------------------------------------
alter table public.subscriptions
  add column billing_mode text check (billing_mode is null or billing_mode in ('auto', 'manual')),
  add column asaas_env text check (asaas_env is null or asaas_env in ('sandbox', 'production')),
  add column asaas_customer_id text,
  add column asaas_subscription_id text,
  add column next_plan text check (next_plan is null or next_plan in ('pro', 'completo', 'deluxe')),
  add column next_cycle text check (next_cycle is null or next_cycle in ('monthly', 'semiannual', 'yearly')),
  add column cancel_at_period_end boolean not null default false,
  add column canceled_at timestamptz,
  add column billing_lock_until timestamptz,
  add column last_synced_at timestamptz;
create unique index subscriptions_asaas_subscription_idx on public.subscriptions (asaas_subscription_id) where asaas_subscription_id is not null;
create index subscriptions_asaas_customer_idx on public.subscriptions (asaas_customer_id) where asaas_customer_id is not null;

-- ---------------------------------------------------------------------------
-- 4) payments
-- ---------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  asaas_payment_id text not null unique,
  asaas_subscription_id text,
  kind text not null check (kind in ('subscription', 'manual')),
  plan text not null check (plan in ('pro', 'completo', 'deluxe')),
  billing_cycle text not null check (billing_cycle in ('monthly', 'semiannual', 'yearly')),
  amount_cents bigint not null check (amount_cents > 0),
  billing_type text check (billing_type is null or billing_type in ('UNDEFINED', 'PIX', 'CREDIT_CARD', 'BOLETO', 'DEBIT_CARD', 'TRANSFER', 'DEPOSIT')),
  status text not null check (status in ('pending', 'confirmed', 'received', 'overdue', 'refunded', 'chargeback', 'canceled')),
  due_date date not null,
  paid_on date,
  -- período que esta cobrança paga: [period_start, period_end). paid_until = último period_end pago.
  period_start date not null,
  period_end date not null,
  invoice_url text,
  failure_reason text check (failure_reason is null or length(failure_reason) <= 200),
  last_event text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (period_end > period_start)
);
create index payments_company_idx on public.payments (company_id, due_date desc);
create index payments_subscription_idx on public.payments (asaas_subscription_id) where asaas_subscription_id is not null;
-- cobrança manual: um período não ganha duas cobranças vivas (idempotência da "próxima cobrança")
create unique index payments_manual_period_idx on public.payments (company_id, period_start)
  where kind = 'manual' and status <> 'canceled';
create trigger payments_updated_at before update on public.payments
  for each row execute function public.set_updated_at();

alter table public.payments enable row level security;
-- Só o dono da empresa vê as cobranças (valor e histórico são do dono, como o valor da assinatura na ADR 0023).
create policy "payments: dono lê" on public.payments
  for select to authenticated using (public.has_role(company_id, 'owner'));
revoke all on public.payments from public, anon, authenticated;
grant select (id, company_id, kind, plan, billing_cycle, amount_cents, billing_type, status, due_date, paid_on,
              period_start, period_end, invoice_url, failure_reason, created_at, updated_at)
  on public.payments to authenticated;

-- ---------------------------------------------------------------------------
-- 5) payment_webhook_events: só o servidor lê e escreve (RLS ligado, sem política)
-- ---------------------------------------------------------------------------
create table public.payment_webhook_events (
  id uuid primary key default gen_random_uuid(),
  asaas_event_id text not null unique,
  event text not null check (length(event) between 1 and 80),
  resource_id text,
  company_id uuid references public.companies (id) on delete set null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'received' check (status in ('received', 'processed', 'ignored', 'failed')),
  attempts int not null default 1,
  error text check (error is null or length(error) <= 300),
  received_at timestamptz not null default now(),
  processed_at timestamptz
);
create index payment_webhook_events_company_idx on public.payment_webhook_events (company_id, received_at desc);
create index payment_webhook_events_status_idx on public.payment_webhook_events (status) where status in ('received', 'failed');
alter table public.payment_webhook_events enable row level security;
revoke all on public.payment_webhook_events from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6) Regra de acesso (fonte única): subscription_state com tolerância configurável
-- ---------------------------------------------------------------------------
-- trial | trial_expired | active | grace | overdue | canceled
--  * pagamento confirmado move paid_until e libera; pendente não muda nada
--  * venceu: tolerância (billing_settings.grace_days), depois volta ao Essencial (current_plan)
--  * cancelamento no fim do período: vale até paid_until, depois 'canceled'
--  * quem pagou durante o teste continua no teste até o fim dele e depois segue como assinante
create or replace function public.subscription_state(p_company uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when s.company_id is null then 'active'
    when s.status = 'canceled' then 'canceled'
    when s.status = 'trial' and g.today <= coalesce(s.trial_ends_at, '-infinity') then 'trial'
    when s.status = 'trial' and s.paid_until is null then 'trial_expired'
    when s.paid_until is null then 'active'
    when s.cancel_at_period_end and g.today > s.paid_until then 'canceled'
    when g.today <= s.paid_until then 'active'
    when g.today <= s.paid_until + g.grace_days then 'grace'
    else 'overdue'
  end
  from (select (now() at time zone 'America/Sao_Paulo')::date as today,
               coalesce((select b.grace_days from public.billing_settings b limit 1), 7) as grace_days) g
  left join public.subscriptions s on s.company_id = p_company;
$$;
revoke execute on function public.subscription_state(uuid) from public, anon;
grant execute on function public.subscription_state(uuid) to authenticated, service_role;

-- my_subscription: mantém as chaves de antes e acrescenta o que as telas de assinatura precisam.
create or replace function public.my_subscription(p_company uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_state text;
  v_fim date;
  v_grace int := coalesce((select b.grace_days from public.billing_settings b limit 1), 7);
  v_owner boolean := public.has_role(p_company, 'owner');
begin
  if not public.is_member(p_company) then
    raise exception 'Empresa não encontrada.' using errcode = '42501';
  end if;
  select * into s from public.subscriptions where company_id = p_company;
  v_state := public.subscription_state(p_company);
  v_fim := case when v_state = 'trial' then s.trial_ends_at else s.paid_until end;
  return jsonb_build_object(
    'state', v_state,
    'status', case when s.status = 'trial' and v_state in ('active', 'grace', 'overdue', 'canceled') then 'active' else s.status end,
    'plan', public.current_plan(p_company),
    'contracted_plan', s.plan,
    'billing_cycle', s.billing_cycle,
    'requested_plan', s.requested_plan,
    'requested_cycle', s.requested_cycle,
    'trial_ends_at', s.trial_ends_at,
    'paid_until', s.paid_until,
    'grace_ends_at', case when s.paid_until is not null and v_state in ('active', 'grace', 'overdue') then s.paid_until + v_grace end,
    'grace_days', v_grace,
    'days_left', case when v_fim is not null then v_fim - v_hoje end,
    'price_cents', case when v_owner then s.price_cents end,
    'writable', true,
    -- cobrança automática ou manual (só o dono vê os detalhes)
    'billing_mode', case when v_owner then s.billing_mode end,
    'next_plan', case when v_owner then s.next_plan end,
    'next_cycle', case when v_owner then s.next_cycle end,
    'cancel_at_period_end', case when v_owner then s.cancel_at_period_end end,
    'canceled_at', case when v_owner then s.canceled_at end,
    'has_asaas_customer', case when v_owner then s.asaas_customer_id is not null end
  );
end;
$$;
revoke all on function public.my_subscription(uuid) from public, anon;
grant execute on function public.my_subscription(uuid) to authenticated;

-- admin_set_subscription volta a valer para o ciclo semestral (mesmo corpo da 20261209000100).
create or replace function public.admin_set_subscription(
  p_company uuid,
  p_status text,
  p_trial_ends_at date default null,
  p_paid_until date default null,
  p_price_cents bigint default null,
  p_notes text default null,
  p_plan text default null,
  p_cycle text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_evo_admin();
  if not exists (select 1 from public.companies where id = p_company) then
    raise exception 'Empresa não encontrada.' using errcode = 'P0002';
  end if;
  if p_status not in ('trial', 'active', 'canceled') then
    raise exception 'Situação inválida.' using errcode = '22023';
  end if;
  if p_status = 'trial' and p_trial_ends_at is null then
    raise exception 'Informe até quando vai o teste.' using errcode = '22023';
  end if;
  if p_price_cents is not null and p_price_cents < 0 then
    raise exception 'O valor não pode ser negativo.' using errcode = '22023';
  end if;
  if p_plan is not null and p_plan not in ('essencial', 'pro', 'completo', 'deluxe') then
    raise exception 'Plano inválido.' using errcode = '22023';
  end if;
  if p_cycle is not null and p_cycle not in ('monthly', 'semiannual', 'yearly') then
    raise exception 'Ciclo inválido.' using errcode = '22023';
  end if;
  insert into public.subscriptions (company_id, status, trial_ends_at, paid_until, price_cents, notes, plan, billing_cycle)
  values (p_company, p_status, p_trial_ends_at, p_paid_until, p_price_cents, nullif(btrim(p_notes), ''),
          coalesce(p_plan, 'essencial'), coalesce(p_cycle, 'monthly'))
  on conflict (company_id) do update
    set status = excluded.status, trial_ends_at = excluded.trial_ends_at, paid_until = excluded.paid_until,
        price_cents = excluded.price_cents, notes = excluded.notes,
        plan = coalesce(p_plan, public.subscriptions.plan),
        billing_cycle = coalesce(p_cycle, public.subscriptions.billing_cycle),
        requested_plan = case when p_plan is not null and p_plan = public.subscriptions.requested_plan then null
                              else public.subscriptions.requested_plan end,
        requested_cycle = case when p_plan is not null and p_plan = public.subscriptions.requested_plan then null
                               else public.subscriptions.requested_cycle end,
        requested_at = case when p_plan is not null and p_plan = public.subscriptions.requested_plan then null
                            else public.subscriptions.requested_at end;
  perform public.log_admin_access(p_company, 'set_subscription',
    jsonb_build_object('status', p_status, 'plan', p_plan, 'cycle', p_cycle, 'trial_ends_at', p_trial_ends_at,
                       'paid_until', p_paid_until, 'price_cents', p_price_cents));
end;
$$;
revoke all on function public.admin_set_subscription(uuid, text, date, date, bigint, text, text, text) from public, anon;
grant execute on function public.admin_set_subscription(uuid, text, date, date, bigint, text, text, text) to authenticated;

-- request_plan também aceita o semestral
create or replace function public.request_plan(p_company uuid, p_plan text, p_cycle text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_role(p_company, 'owner') then
    raise exception 'Só o dono pede mudança de plano.' using errcode = '42501';
  end if;
  if p_plan not in ('pro', 'completo', 'deluxe') or p_cycle not in ('monthly', 'semiannual', 'yearly') then
    raise exception 'Plano inválido.' using errcode = '22023';
  end if;
  update public.subscriptions
    set requested_plan = p_plan, requested_cycle = p_cycle, requested_at = now()
  where company_id = p_company;
end;
$$;
revoke all on function public.request_plan(uuid, text, text) from public, anon;
grant execute on function public.request_plan(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 7) Funções de cobrança. As "prepare" rodam com o JWT da pessoa (conferem dono e regra) e as "record"
--    só com service_role (gravam o que o Asaas respondeu). Cada record confere a empresa de novo.
-- ---------------------------------------------------------------------------

-- Auditoria e aviso do sino, sem dados sensíveis.
create or replace function public.billing_log(p_company uuid, p_action text, p_detail jsonb)
returns void
language sql
set search_path = ''
as $$
  insert into public.audit_logs (company_id, user_id, action, detail) values (p_company, auth.uid(), p_action, coalesce(p_detail, '{}'::jsonb));
$$;
revoke all on function public.billing_log(uuid, text, jsonb) from public, anon, authenticated;

create or replace function public.billing_notify(p_company uuid, p_key text, p_title text)
returns void
language sql
set search_path = ''
as $$
  insert into public.notifications (company_id, kind, dedupe_key, title)
  values (p_company, 'subscription', left(p_key, 120), left(p_title, 200))
  on conflict (company_id, dedupe_key) do nothing;
$$;
revoke all on function public.billing_notify(uuid, text, text) from public, anon, authenticated;

-- Recalcula o acesso a partir das cobranças pagas (idempotente: a ordem dos eventos não importa).
create or replace function public.billing_recompute(p_company uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  v_until date;
  v_plan text;
  v_cycle text;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into s from public.subscriptions where company_id = p_company for update;
  if not found then
    return;
  end if;
  select pa.period_end, pa.plan, pa.billing_cycle into v_until, v_plan, v_cycle
  from public.payments pa
  where pa.company_id = p_company and pa.status in ('confirmed', 'received')
  order by pa.period_end desc limit 1;

  if v_until is null then
    -- Nenhuma cobrança válida. Se havia uma estornada ou contestada, o acesso volta ao que era antes dela.
    select min(pa.period_start) into v_until
    from public.payments pa where pa.company_id = p_company and pa.status in ('refunded', 'chargeback');
    if v_until is null then
      return;
    end if;
    update public.subscriptions set paid_until = v_until - 1 where company_id = p_company;
    return;
  end if;

  update public.subscriptions
  set paid_until = v_until,
      plan = v_plan,
      billing_cycle = v_cycle,
      status = case when s.status = 'canceled' or v_hoje > coalesce(s.trial_ends_at, '-infinity') then 'active' else s.status end,
      next_plan = case when s.next_plan = v_plan and s.next_cycle = v_cycle then null else s.next_plan end,
      next_cycle = case when s.next_plan = v_plan and s.next_cycle = v_cycle then null else s.next_cycle end,
      requested_plan = case when s.requested_plan = v_plan then null else s.requested_plan end,
      requested_cycle = case when s.requested_plan = v_plan then null else s.requested_cycle end,
      requested_at = case when s.requested_plan = v_plan then null else s.requested_at end
  where company_id = p_company;
end;
$$;
revoke all on function public.billing_recompute(uuid) from public, anon, authenticated;
grant execute on function public.billing_recompute(uuid) to service_role;

-- Dono pede a contratação (automática ou manual). Devolve o preço do catálogo e o primeiro vencimento.
-- O preço NUNCA vem da tela. Também trava por 90 s para dois cliques não criarem duas cobranças.
create or replace function public.billing_prepare(p_company uuid, p_plan text, p_cycle text, p_mode text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  v_price bigint;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_due date;
  v_pending jsonb;
  v_name text;
begin
  if not public.has_role(p_company, 'owner') then
    raise exception 'Só o dono da empresa contrata ou muda o plano.' using errcode = '42501';
  end if;
  if p_plan not in ('pro', 'completo', 'deluxe') or p_cycle not in ('monthly', 'semiannual', 'yearly') or p_mode not in ('auto', 'manual') then
    raise exception 'Plano, ciclo ou forma de pagamento inválidos.' using errcode = '22023';
  end if;
  v_price := public.plan_price_cents(p_plan, p_cycle);
  if v_price is null or v_price <= 0 then
    raise exception 'Este plano não está disponível para contratação.' using errcode = '22023';
  end if;
  select * into s from public.subscriptions where company_id = p_company for update;
  if not found then
    raise exception 'Empresa não encontrada.' using errcode = '42501';
  end if;
  if s.billing_lock_until is not null and s.billing_lock_until > now() then
    raise exception 'Já estamos criando a sua cobrança. Aguarde um instante e confira a tela de assinatura.' using errcode = '55000';
  end if;
  if s.billing_mode = 'auto' and s.asaas_subscription_id is not null and not s.cancel_at_period_end and p_mode = 'auto' then
    raise exception 'Você já tem uma assinatura automática ativa. Para trocar de plano, use "Trocar de plano".' using errcode = '55000';
  end if;
  -- primeiro vencimento: depois do teste, ou quando termina o período já pago, ou hoje
  v_due := greatest(
    v_hoje,
    case when s.status = 'trial' and s.trial_ends_at is not null then s.trial_ends_at + 1 end,
    s.paid_until
  );
  select jsonb_build_object('asaas_payment_id', pa.asaas_payment_id, 'plan', pa.plan, 'billing_cycle', pa.billing_cycle,
                            'invoice_url', pa.invoice_url, 'due_date', pa.due_date)
    into v_pending
  from public.payments pa
  where pa.company_id = p_company and pa.kind = 'manual' and pa.status in ('pending', 'overdue')
  order by pa.due_date limit 1;
  select c.name into v_name from public.companies c where c.id = p_company;

  update public.subscriptions set billing_lock_until = now() + interval '90 seconds' where company_id = p_company;
  perform public.billing_log(p_company, 'billing_checkout_start', jsonb_build_object('plan', p_plan, 'cycle', p_cycle, 'mode', p_mode));
  return jsonb_build_object(
    'price_cents', v_price, 'plan', p_plan, 'cycle', p_cycle, 'mode', p_mode, 'first_due_on', v_due,
    'asaas_customer_id', s.asaas_customer_id, 'asaas_env', s.asaas_env,
    'previous_mode', s.billing_mode, 'previous_subscription_id', s.asaas_subscription_id,
    'pending_manual', v_pending, 'company_name', v_name,
    'owner_email', (select u.email from auth.users u where u.id = auth.uid()),
    'company_document', (select c.document from public.companies c where c.id = p_company)
  );
end;
$$;
revoke all on function public.billing_prepare(uuid, text, text, text) from public, anon;
grant execute on function public.billing_prepare(uuid, text, text, text) to authenticated;

-- Libera a trava quando a criação falhou no Asaas.
create or replace function public.billing_release(p_company uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.subscriptions set billing_lock_until = null where company_id = p_company;
$$;
revoke all on function public.billing_release(uuid) from public, anon, authenticated;
grant execute on function public.billing_release(uuid) to service_role;

-- Dados para criar o cliente no Asaas (dono da empresa). Sem trava: pode ser repetido.
create or replace function public.billing_customer_prepare(p_company uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
begin
  if not public.has_role(p_company, 'owner') then
    raise exception 'Só o dono da empresa cadastra os dados de cobrança.' using errcode = '42501';
  end if;
  select * into s from public.subscriptions where company_id = p_company;
  if not found then
    raise exception 'Empresa não encontrada.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'asaas_customer_id', s.asaas_customer_id, 'asaas_env', s.asaas_env,
    'company_name', (select c.name from public.companies c where c.id = p_company),
    'company_document', (select c.document from public.companies c where c.id = p_company),
    'owner_email', (select u.email from auth.users u where u.id = auth.uid()));
end;
$$;
revoke all on function public.billing_customer_prepare(uuid) from public, anon;
grant execute on function public.billing_customer_prepare(uuid) to authenticated;

-- Cliente Asaas da empresa (criado uma vez). Só service_role.
create or replace function public.billing_set_customer(p_company uuid, p_customer text, p_env text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_env not in ('sandbox', 'production') or p_customer !~ '^cus_[A-Za-z0-9]+$' then
    raise exception 'Cliente do Asaas inválido.' using errcode = '22023';
  end if;
  update public.subscriptions set asaas_customer_id = p_customer, asaas_env = p_env where company_id = p_company;
  if not found then
    raise exception 'Empresa não encontrada.' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.billing_set_customer(uuid, text, text) from public, anon, authenticated;
grant execute on function public.billing_set_customer(uuid, text, text) to service_role;

-- Aplica uma cobrança do Asaas (estado ATUAL lido pela API, nunca só o que veio no aviso).
-- p: id, customer, subscription, status, value (reais), billingType, dueDate, paymentDate, clientPaymentDate,
--    confirmedDate, invoiceUrl, externalReference. p_event: nome do aviso (só informativo).
create or replace function public.billing_apply_payment(p jsonb, p_event text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  v_company uuid;
  v_ref text := p ->> 'externalReference';
  v_status text;
  v_prev text;
  v_cents bigint;
  v_plan text;
  v_cycle text;
  v_due date;
  v_paid date;
  v_kind text;
  v_existing public.payments;
  v_cand record;
  v_start date;
begin
  if coalesce(p ->> 'id', '') = '' then
    return jsonb_build_object('result', 'ignored');
  end if;

  -- 1) empresa: pelo cadastro da cobrança (já gravado) > assinatura > referência > cliente
  select * into v_existing from public.payments where asaas_payment_id = p ->> 'id';
  if found then
    v_company := v_existing.company_id;
  elsif p ->> 'subscription' is not null then
    select company_id into v_company from public.subscriptions where asaas_subscription_id = p ->> 'subscription';
  end if;
  if v_company is null and v_ref ~ '^evo:[0-9a-f-]{36}:' then
    v_company := substring(v_ref from 5 for 36)::uuid;
  end if;
  if v_company is null and p ->> 'customer' is not null then
    select company_id into v_company from public.subscriptions where asaas_customer_id = p ->> 'customer';
  end if;
  if v_company is null then
    return jsonb_build_object('result', 'unknown');
  end if;
  select * into s from public.subscriptions where company_id = v_company for update;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  -- 2) a cobrança tem de ser do cliente Asaas desta empresa (e da assinatura dela, se for recorrente)
  if s.asaas_customer_id is null or coalesce(p ->> 'customer', '') <> s.asaas_customer_id then
    return jsonb_build_object('result', 'mismatch', 'company_id', v_company);
  end if;
  if p ->> 'subscription' is not null and s.asaas_subscription_id is distinct from p ->> 'subscription' then
    return jsonb_build_object('result', 'mismatch', 'company_id', v_company);
  end if;

  v_status := case upper(coalesce(p ->> 'status', ''))
    when 'PENDING' then 'pending' when 'AWAITING_RISK_ANALYSIS' then 'pending'
    when 'RECEIVED' then 'received' when 'RECEIVED_IN_CASH' then 'received' when 'DUNNING_RECEIVED' then 'received'
    when 'CONFIRMED' then 'confirmed'
    when 'OVERDUE' then 'overdue' when 'DUNNING_REQUESTED' then 'overdue'
    when 'REFUNDED' then 'refunded' when 'REFUND_REQUESTED' then 'refunded' when 'REFUND_IN_PROGRESS' then 'refunded'
    when 'CHARGEBACK_REQUESTED' then 'chargeback' when 'CHARGEBACK_DISPUTE' then 'chargeback'
    when 'AWAITING_CHARGEBACK_REVERSAL' then 'chargeback'
    when 'DELETED' then 'canceled'
    else null end;
  if v_status is null then
    return jsonb_build_object('result', 'unknown_status', 'company_id', v_company);
  end if;
  if coalesce((p ->> 'value')::numeric, 0) <= 0 or (p ->> 'dueDate') !~ '^\d{4}-\d{2}-\d{2}$' then
    return jsonb_build_object('result', 'invalid', 'company_id', v_company);
  end if;
  v_cents := round((p ->> 'value')::numeric * 100)::bigint;
  v_due := (p ->> 'dueDate')::date;
  v_paid := nullif(left(coalesce(p ->> 'clientPaymentDate', p ->> 'paymentDate', p ->> 'confirmedDate', ''), 10), '')::date;
  v_kind := case when p ->> 'subscription' is not null then 'subscription' else 'manual' end;

  -- 3) plano e ciclo desta cobrança: o que o valor pago confere (primeiro o plano que vai começar, depois o atual)
  if v_existing.id is not null and (v_existing.amount_cents = v_cents or v_existing.status in ('confirmed', 'received')) then
    v_plan := v_existing.plan;
    v_cycle := v_existing.billing_cycle;
  else
    for v_cand in
      select * from (values (1, s.next_plan, s.next_cycle), (2, s.plan, s.billing_cycle)) c(ord, pl, cy) order by ord
    loop
      if v_cand.pl in ('pro', 'completo', 'deluxe') and public.plan_price_cents(v_cand.pl, v_cand.cy) = v_cents then
        v_plan := v_cand.pl;
        v_cycle := v_cand.cy;
        exit;
      end if;
    end loop;
    if v_plan is null then
      select pl.id, cy into v_plan, v_cycle
      from public.plans pl cross join (values ('monthly'), ('semiannual'), ('yearly')) c(cy)
      where pl.id <> 'essencial' and public.plan_price_cents(pl.id, c.cy) = v_cents
      order by pl.sort limit 1;
    end if;
    if v_plan is null then
      v_plan := case when s.next_plan is not null then s.next_plan when s.plan <> 'essencial' then s.plan else null end;
      v_cycle := coalesce(s.next_cycle, s.billing_cycle);
    end if;
    if v_plan is null then
      return jsonb_build_object('result', 'invalid', 'company_id', v_company);
    end if;
  end if;

  v_prev := v_existing.status;
  v_start := coalesce(v_existing.period_start, v_due);
  begin
    insert into public.payments (company_id, asaas_payment_id, asaas_subscription_id, kind, plan, billing_cycle, amount_cents,
                                 billing_type, status, due_date, paid_on, period_start, period_end, invoice_url, failure_reason, last_event)
    values (v_company, p ->> 'id', p ->> 'subscription', v_kind, v_plan, v_cycle, v_cents, upper(p ->> 'billingType'), v_status, v_due,
            case when v_status in ('confirmed', 'received') then coalesce(v_paid, (now() at time zone 'America/Sao_Paulo')::date) end,
            v_start, (v_start + public.billing_cycle_interval(v_cycle))::date,
            p ->> 'invoiceUrl',
            case when p_event = 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED' then 'Cartão recusado' end,
            p_event)
    on conflict (asaas_payment_id) do update
      set status = excluded.status,
          -- depois de paga, a cobrança não muda mais de valor, plano nem período
          amount_cents = case when public.payments.status in ('confirmed', 'received') then public.payments.amount_cents else excluded.amount_cents end,
          plan = case when public.payments.status in ('confirmed', 'received') then public.payments.plan else excluded.plan end,
          billing_cycle = case when public.payments.status in ('confirmed', 'received') then public.payments.billing_cycle else excluded.billing_cycle end,
          period_end = case when public.payments.status in ('confirmed', 'received') then public.payments.period_end
                            else (public.payments.period_start + public.billing_cycle_interval(excluded.billing_cycle))::date end,
          billing_type = coalesce(excluded.billing_type, public.payments.billing_type),
          due_date = excluded.due_date,
          paid_on = case when excluded.status in ('confirmed', 'received') then coalesce(excluded.paid_on, public.payments.paid_on) else null end,
          invoice_url = coalesce(excluded.invoice_url, public.payments.invoice_url),
          failure_reason = case when excluded.status in ('confirmed', 'received', 'canceled') then null
                                when p_event = 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED' then 'Cartão recusado'
                                else public.payments.failure_reason end,
          last_event = coalesce(p_event, public.payments.last_event);
  exception when unique_violation then
    return jsonb_build_object('result', 'duplicate_period', 'company_id', v_company);
  end;

  perform public.billing_recompute(v_company);

  -- avisos e auditoria só na primeira vez que a cobrança chega a cada situação
  if v_status in ('confirmed', 'received') and v_prev is distinct from v_status and v_prev not in ('confirmed', 'received') then
    perform public.billing_notify(v_company, 'pay-' || (p ->> 'id') || '-ok', 'Pagamento da assinatura confirmado. Obrigado!');
    perform public.billing_log(v_company, 'billing_payment_confirmed', jsonb_build_object('payment', p ->> 'id', 'amount_cents', v_cents, 'plan', v_plan));
  elsif v_status = 'overdue' and v_prev is distinct from 'overdue' then
    perform public.billing_notify(v_company, 'pay-' || (p ->> 'id') || '-late', 'Sua assinatura está com pagamento atrasado. Regularize para manter o plano.');
  elsif p_event = 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED' then
    perform public.billing_notify(v_company, 'pay-' || (p ->> 'id') || '-refused', 'O cartão da assinatura foi recusado. Pague pelo link ou troque a forma de pagamento.');
  elsif v_status in ('refunded', 'chargeback') and v_prev is distinct from v_status then
    perform public.billing_log(v_company, 'billing_payment_reversed', jsonb_build_object('payment', p ->> 'id', 'status', v_status));
    perform public.billing_notify(v_company, 'pay-' || (p ->> 'id') || '-' || v_status, 'Um pagamento da assinatura foi estornado ou contestado. O acesso foi ajustado.');
  end if;
  return jsonb_build_object('result', 'applied', 'company_id', v_company, 'status', v_status, 'kind', v_kind);
end;
$$;
revoke all on function public.billing_apply_payment(jsonb, text) from public, anon, authenticated;
grant execute on function public.billing_apply_payment(jsonb, text) to service_role;

-- Assinatura criada: cobrança automática (cartão). O plano só passa a valer quando o 1º pagamento confirmar.
create or replace function public.billing_record_subscription(p_company uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p ->> 'plan' not in ('pro', 'completo', 'deluxe') or p ->> 'cycle' not in ('monthly', 'semiannual', 'yearly')
     or (p ->> 'subscription_id') !~ '^sub_[A-Za-z0-9]+$' or (p ->> 'env') not in ('sandbox', 'production') then
    raise exception 'Dados da assinatura inválidos.' using errcode = '22023';
  end if;
  update public.subscriptions
  set billing_mode = 'auto', asaas_env = p ->> 'env', asaas_customer_id = p ->> 'customer_id',
      asaas_subscription_id = p ->> 'subscription_id', next_plan = p ->> 'plan', next_cycle = p ->> 'cycle',
      cancel_at_period_end = false, canceled_at = null, billing_lock_until = null
  where company_id = p_company;
  if not found then
    raise exception 'Empresa não encontrada.' using errcode = 'P0002';
  end if;
  perform public.billing_log(p_company, 'billing_subscription_created', jsonb_build_object('plan', p ->> 'plan', 'cycle', p ->> 'cycle'));
end;
$$;
revoke all on function public.billing_record_subscription(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.billing_record_subscription(uuid, jsonb) to service_role;

-- Cobrança manual criada (avulsa, com link do Asaas).
create or replace function public.billing_record_manual(p_company uuid, p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_res jsonb;
begin
  if p ->> 'plan' not in ('pro', 'completo', 'deluxe') or p ->> 'cycle' not in ('monthly', 'semiannual', 'yearly')
     or (p ->> 'env') not in ('sandbox', 'production') then
    raise exception 'Dados da cobrança inválidos.' using errcode = '22023';
  end if;
  update public.subscriptions
  set billing_mode = 'manual', asaas_env = p ->> 'env', asaas_customer_id = p ->> 'customer_id',
      asaas_subscription_id = null, next_plan = p ->> 'plan', next_cycle = p ->> 'cycle',
      cancel_at_period_end = false, canceled_at = null, billing_lock_until = null
  where company_id = p_company;
  if not found then
    raise exception 'Empresa não encontrada.' using errcode = 'P0002';
  end if;
  v_res := public.billing_apply_payment(p -> 'payment', 'MANUAL_CREATED');
  perform public.billing_log(p_company, 'billing_manual_created', jsonb_build_object('plan', p ->> 'plan', 'cycle', p ->> 'cycle'));
  return v_res;
end;
$$;
revoke all on function public.billing_record_manual(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.billing_record_manual(uuid, jsonb) to service_role;

-- Próxima cobrança manual: devolve o que criar (ou null se não precisa). Trava para dois avisos não duplicarem.
create or replace function public.billing_next_manual(p_company uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  v_until date;
  v_plan text;
  v_cycle text;
  v_price bigint;
begin
  select * into s from public.subscriptions where company_id = p_company for update;
  if not found or s.billing_mode is distinct from 'manual' or s.cancel_at_period_end or s.asaas_customer_id is null then
    return null;
  end if;
  if s.billing_lock_until is not null and s.billing_lock_until > now() then
    return null;
  end if;
  select max(pa.period_end) into v_until from public.payments pa where pa.company_id = p_company and pa.status in ('confirmed', 'received');
  if v_until is null then
    return null;
  end if;
  if exists (select 1 from public.payments pa where pa.company_id = p_company and pa.kind = 'manual' and pa.period_start = v_until and pa.status <> 'canceled') then
    return null;
  end if;
  v_plan := coalesce(s.next_plan, s.plan);
  v_cycle := coalesce(s.next_cycle, s.billing_cycle);
  v_price := public.plan_price_cents(v_plan, v_cycle);
  if v_price is null or v_price <= 0 then
    return null;
  end if;
  update public.subscriptions set billing_lock_until = now() + interval '90 seconds' where company_id = p_company;
  return jsonb_build_object('due_on', v_until, 'plan', v_plan, 'cycle', v_cycle, 'price_cents', v_price,
                            'customer_id', s.asaas_customer_id, 'env', s.asaas_env);
end;
$$;
revoke all on function public.billing_next_manual(uuid) from public, anon, authenticated;
grant execute on function public.billing_next_manual(uuid) to service_role;

-- Aviso de assinatura (SUBSCRIPTION_*): inativada ou removida no Asaas = não renova mais.
create or replace function public.billing_apply_subscription(p jsonb, p_event text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  v_stop boolean := coalesce(p_event, '') in ('SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED')
                    or upper(coalesce(p ->> 'status', '')) in ('INACTIVE', 'EXPIRED') or coalesce((p ->> 'deleted')::boolean, false);
begin
  select * into s from public.subscriptions where asaas_subscription_id = p ->> 'id' for update;
  if not found and (p ->> 'externalReference') ~ '^evo:[0-9a-f-]{36}:sub$' then
    -- Assinatura criada no Asaas mas cuja resposta se perdeu (queda no meio): adota se o cliente confere.
    select * into s from public.subscriptions
    where company_id = substring(p ->> 'externalReference' from 5 for 36)::uuid
      and asaas_subscription_id is null and asaas_customer_id = p ->> 'customer' for update;
    if found and not v_stop then
      update public.subscriptions set billing_mode = 'auto', asaas_subscription_id = p ->> 'id' where company_id = s.company_id;
      return jsonb_build_object('result', 'adopted', 'company_id', s.company_id);
    end if;
    return jsonb_build_object('result', 'unknown');
  end if;
  if not found then
    return jsonb_build_object('result', 'unknown');
  end if;
  if coalesce(p ->> 'customer', s.asaas_customer_id) <> s.asaas_customer_id then
    return jsonb_build_object('result', 'mismatch', 'company_id', s.company_id);
  end if;
  if v_stop and not s.cancel_at_period_end then
    update public.subscriptions set cancel_at_period_end = true, canceled_at = coalesce(canceled_at, now()) where company_id = s.company_id;
    perform public.billing_log(s.company_id, 'billing_subscription_stopped', jsonb_build_object('event', p_event));
    perform public.billing_notify(s.company_id, 'sub-' || (p ->> 'id') || '-stopped', 'A cobrança automática da assinatura foi encerrada. Você mantém o acesso até o fim do período pago.');
  end if;
  return jsonb_build_object('result', 'applied', 'company_id', s.company_id);
end;
$$;
revoke all on function public.billing_apply_subscription(jsonb, text) from public, anon, authenticated;
grant execute on function public.billing_apply_subscription(jsonb, text) to service_role;

-- Cancelar: confere e devolve o que apagar no Asaas; depois grava.
create or replace function public.billing_cancel_prepare(p_company uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
begin
  if not public.has_role(p_company, 'owner') then
    raise exception 'Só o dono da empresa cancela a assinatura.' using errcode = '42501';
  end if;
  select * into s from public.subscriptions where company_id = p_company;
  if not found or s.billing_mode is null then
    raise exception 'Não há assinatura para cancelar.' using errcode = '55000';
  end if;
  if s.cancel_at_period_end then
    raise exception 'A assinatura já está cancelada.' using errcode = '55000';
  end if;
  return jsonb_build_object(
    'mode', s.billing_mode, 'subscription_id', s.asaas_subscription_id, 'env', s.asaas_env,
    'payments', coalesce((select jsonb_agg(pa.asaas_payment_id) from public.payments pa
                          where pa.company_id = p_company and pa.status in ('pending', 'overdue')), '[]'::jsonb));
end;
$$;
revoke all on function public.billing_cancel_prepare(uuid) from public, anon;
grant execute on function public.billing_cancel_prepare(uuid) to authenticated;

create or replace function public.billing_cancel_record(p_company uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.subscriptions set cancel_at_period_end = true, canceled_at = now(), next_plan = null, next_cycle = null
  where company_id = p_company and billing_mode is not null;
  if not found then
    raise exception 'Não há assinatura para cancelar.' using errcode = '55000';
  end if;
  update public.payments set status = 'canceled' where company_id = p_company and status in ('pending', 'overdue');
  insert into public.audit_logs (company_id, user_id, action, detail) values (p_company, p_user, 'billing_canceled', '{}'::jsonb);
end;
$$;
revoke all on function public.billing_cancel_record(uuid, uuid) from public, anon, authenticated;
grant execute on function public.billing_cancel_record(uuid, uuid) to service_role;

-- Trocar de plano: vale na próxima cobrança, sem rateio.
create or replace function public.billing_change_prepare(p_company uuid, p_plan text, p_cycle text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  v_price bigint;
begin
  if not public.has_role(p_company, 'owner') then
    raise exception 'Só o dono da empresa muda o plano.' using errcode = '42501';
  end if;
  if p_plan not in ('pro', 'completo', 'deluxe') or p_cycle not in ('monthly', 'semiannual', 'yearly') then
    raise exception 'Plano ou ciclo inválidos.' using errcode = '22023';
  end if;
  v_price := public.plan_price_cents(p_plan, p_cycle);
  if v_price is null or v_price <= 0 then
    raise exception 'Este plano não está disponível para contratação.' using errcode = '22023';
  end if;
  select * into s from public.subscriptions where company_id = p_company for update;
  if not found or s.billing_mode is null or s.cancel_at_period_end or public.subscription_state(p_company) <> 'active'
     or not exists (select 1 from public.payments pa where pa.company_id = p_company and pa.status in ('confirmed', 'received')) then
    raise exception 'Só dá para trocar de plano com a assinatura em dia. Regularize ou contrate de novo.' using errcode = '55000';
  end if;
  if s.plan = p_plan and s.billing_cycle = p_cycle and s.next_plan is null then
    raise exception 'Este já é o seu plano.' using errcode = '55000';
  end if;
  return jsonb_build_object(
    'mode', s.billing_mode, 'subscription_id', s.asaas_subscription_id, 'env', s.asaas_env, 'price_cents', v_price,
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', pa.asaas_payment_id, 'due_date', pa.due_date))
                          from public.payments pa where pa.company_id = p_company and pa.status = 'pending'), '[]'::jsonb));
end;
$$;
revoke all on function public.billing_change_prepare(uuid, text, text) from public, anon;
grant execute on function public.billing_change_prepare(uuid, text, text) to authenticated;

create or replace function public.billing_change_record(p_company uuid, p_user uuid, p_plan text, p_cycle text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.subscriptions
  set next_plan = case when plan = p_plan and billing_cycle = p_cycle then null else p_plan end,
      next_cycle = case when plan = p_plan and billing_cycle = p_cycle then null else p_cycle end
  where company_id = p_company and billing_mode is not null;
  if not found then
    raise exception 'Não há assinatura para mudar.' using errcode = '55000';
  end if;
  insert into public.audit_logs (company_id, user_id, action, detail)
  values (p_company, p_user, 'billing_plan_change', jsonb_build_object('plan', p_plan, 'cycle', p_cycle));
end;
$$;
revoke all on function public.billing_change_record(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.billing_change_record(uuid, uuid, text, text) to service_role;

-- Regularizar cobrança atrasada ou recusada.
create or replace function public.billing_retry_prepare(p_company uuid, p_payment uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  pa public.payments;
begin
  if not public.has_role(p_company, 'owner') then
    raise exception 'Só o dono da empresa regulariza cobranças.' using errcode = '42501';
  end if;
  select * into pa from public.payments where id = p_payment and company_id = p_company;
  if not found then
    raise exception 'Cobrança não encontrada.' using errcode = '42501';
  end if;
  if pa.status not in ('pending', 'overdue') then
    raise exception 'Esta cobrança não está em aberto.' using errcode = '55000';
  end if;
  return jsonb_build_object('asaas_payment_id', pa.asaas_payment_id, 'amount_cents', pa.amount_cents, 'due_date', pa.due_date,
                            'invoice_url', pa.invoice_url, 'status', pa.status, 'kind', pa.kind);
end;
$$;
revoke all on function public.billing_retry_prepare(uuid, uuid) from public, anon;
grant execute on function public.billing_retry_prepare(uuid, uuid) to authenticated;

-- Sincronização sob demanda (depois do checkout): no máximo uma vez a cada 15 s por empresa.
create or replace function public.billing_sync_claim(p_company uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
begin
  select * into s from public.subscriptions where company_id = p_company for update;
  if not found or s.billing_mode is null or (s.last_synced_at is not null and s.last_synced_at > now() - interval '15 seconds') then
    return jsonb_build_object('go', false);
  end if;
  update public.subscriptions set last_synced_at = now() where company_id = p_company;
  return jsonb_build_object('go', true, 'subscription_id', s.asaas_subscription_id, 'env', s.asaas_env,
    'payments', coalesce((select jsonb_agg(pa.asaas_payment_id) from (
        select p2.asaas_payment_id from public.payments p2
        where p2.company_id = p_company and p2.status in ('pending', 'overdue') order by p2.due_date limit 5) pa), '[]'::jsonb));
end;
$$;
revoke all on function public.billing_sync_claim(uuid) from public, anon, authenticated;
grant execute on function public.billing_sync_claim(uuid) to service_role;

-- Eventos de webhook -----------------------------------------------------------------------------
-- 'new' = primeira vez, 'retry' = já chegou e não foi concluído, 'done' = já processado (ignorar).
create or replace function public.billing_event_register(p_event_id text, p_event text, p_resource text, p_payload jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
begin
  insert into public.payment_webhook_events (asaas_event_id, event, resource_id, payload)
  values (left(p_event_id, 120), left(p_event, 80), left(p_resource, 80), coalesce(p_payload, '{}'::jsonb))
  on conflict (asaas_event_id) do nothing;
  if found then
    return 'new';
  end if;
  select status into v_status from public.payment_webhook_events where asaas_event_id = left(p_event_id, 120);
  if v_status in ('processed', 'ignored') then
    return 'done';
  end if;
  update public.payment_webhook_events set attempts = attempts + 1 where asaas_event_id = left(p_event_id, 120);
  return 'retry';
end;
$$;
revoke all on function public.billing_event_register(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.billing_event_register(text, text, text, jsonb) to service_role;

create or replace function public.billing_event_finish(p_event_id text, p_status text, p_company uuid, p_error text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payment_webhook_events
  set status = p_status, company_id = p_company, error = left(p_error, 300), processed_at = now()
  where asaas_event_id = left(p_event_id, 120) and p_status in ('processed', 'ignored', 'failed');
$$;
revoke all on function public.billing_event_finish(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.billing_event_finish(text, text, uuid, text) to service_role;
