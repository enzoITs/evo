// Teste ponta a ponta da cobrança (Edge Functions + banco local + Asaas de mentira). Veja README.md.
import assert from 'node:assert/strict';

const API = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const ANON =
  process.env.SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SERVICE =
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
const MOCK = process.env.MOCK_URL ?? 'http://127.0.0.1:4010';
const WEBHOOK_TOKEN =
  process.env.ASAAS_WEBHOOK_TOKEN ?? 'token-local-de-teste-0123456789abcdef0123456789';
const sufixo = Date.now().toString(36);

let ok = 0;
const check = (cond, msg) => {
  assert.ok(cond, msg);
  ok++;
  console.log(`  ok  ${msg}`);
};
const eq = (a, b, msg) => {
  assert.deepEqual(a, b, `${msg}: veio ${JSON.stringify(a)}, esperado ${JSON.stringify(b)}`);
  ok++;
  console.log(`  ok  ${msg}`);
};

const rest = async (path, { method = 'GET', key = SERVICE, token, body, headers = {} } = {}) => {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token ?? key}`,
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  return { status: r.status, data: t ? JSON.parse(t) : null };
};
const fn = (name, token, body, extra = {}) =>
  rest(`/functions/v1/${name}`, {
    method: 'POST',
    key: ANON,
    token,
    body,
    headers: { 'x-forwarded-for': '200.10.20.30', ...extra },
  });
const mock = async (path) => (await fetch(`${MOCK}${path}`)).json();
const doEmpresa = (estado, tabela, id) =>
  Object.values(estado[tabela]).filter((x) => String(x.externalReference ?? '').includes(id));
const sql = async (table, query) => (await rest(`/rest/v1/${table}?${query}`)).data;

async function novoUsuario(nome) {
  const email = `${nome}-${sufixo}@teste.dev`;
  const senha = 'Senha-Forte-123!';
  const c = await rest('/auth/v1/admin/users', {
    method: 'POST',
    body: { email, password: senha, email_confirm: true },
  });
  const l = await rest('/auth/v1/token?grant_type=password', {
    method: 'POST',
    key: ANON,
    body: { email, password: senha },
  });
  return { id: c.data.id, token: l.data.access_token };
}
async function novaEmpresa(user, nome) {
  const r = await rest('/rest/v1/rpc/create_company', {
    method: 'POST',
    key: ANON,
    token: user.token,
    body: { p_name: nome },
  });
  return r.data;
}
const webhook = (
  event,
  payment,
  token = WEBHOOK_TOKEN,
  id = `evt_${Math.random().toString(36).slice(2)}`,
) =>
  rest('/functions/v1/asaas-webhook', {
    method: 'POST',
    key: ANON,
    token: ANON,
    headers: { 'asaas-access-token': token },
    body: { id, event, dateCreated: '2026-12-21 10:00:00', payment },
  });

const hoje = new Date().toISOString().slice(0, 10);
console.log('Preparando…');
const dono = await novoUsuario('dono');
const outro = await novoUsuario('outro');
const empresa = await novaEmpresa(dono, `Loja Cobranca ${sufixo}`);
const empresa2 = await novaEmpresa(outro, `Outra Loja ${sufixo}`);
// teste grátis já vencido: só o pagamento libera o plano
await rest(`/rest/v1/subscriptions?company_id=eq.${empresa}`, {
  method: 'PATCH',
  body: { trial_ends_at: '2020-01-01' },
});

console.log('Segurança dos endpoints');
eq(
  (await fn('get-subscription', dono.token, { company_id: empresa2 })).status,
  403,
  'dono de uma empresa não vê a assinatura de outra',
);
eq(
  (
    await fn('create-manual-payment', outro.token, {
      company_id: empresa,
      plan: 'pro',
      cycle: 'monthly',
      cpf_cnpj: '52998224725',
    })
  ).status,
  403,
  'estranho não cria cobrança em empresa alheia',
);
eq(
  (
    await fn('create-manual-payment', dono.token, {
      company_id: empresa,
      plan: 'essencial',
      cycle: 'monthly',
      cpf_cnpj: '52998224725',
    })
  ).status,
  400,
  'não contrata o Essencial',
);
eq(
  (
    await fn('create-manual-payment', dono.token, {
      company_id: empresa,
      plan: 'pro',
      cycle: 'weekly',
      cpf_cnpj: '52998224725',
    })
  ).status,
  400,
  'ciclo inválido recusado',
);
eq(
  (
    await fn('create-manual-payment', dono.token, {
      company_id: empresa,
      plan: 'pro',
      cycle: 'monthly',
      cpf_cnpj: '11111111111',
    })
  ).status,
  400,
  'CPF inválido recusado',
);
eq(
  (await webhook('PAYMENT_RECEIVED', { id: 'pay_x' }, 'token-errado')).status,
  401,
  'webhook com token errado é recusado',
);
eq(
  (await webhook('PAYMENT_RECEIVED', { id: 'pay_x' }, '')).status,
  401,
  'webhook sem token é recusado',
);

console.log('Pagamento manual (Pix ou cartão no link do Asaas)');
const m1 = await fn('create-manual-payment', dono.token, {
  company_id: empresa,
  plan: 'pro',
  cycle: 'monthly',
  cpf_cnpj: '529.982.247-25',
  price_cents: 1,
  value: 0.01,
  amount_cents: 1,
});
eq(m1.status, 200, 'cria a cobrança manual');
check(
  m1.data.invoice_url?.startsWith('https://sandbox.asaas.com/i/'),
  'devolve o link hospedado do Asaas',
);
let estado = await mock('/__state');
const pagM1 = Object.values(estado.payments).find((p) =>
  p.externalReference?.startsWith(`evo:${empresa}:`),
);
eq(pagM1.value, 49.9, 'o preço vem do banco (a tela mandou R$ 0,01 e foi ignorado)');
eq(pagM1.billingType, 'UNDEFINED', 'cliente escolhe Pix ou cartão no link');
let pg = await sql('payments', `company_id=eq.${empresa}&select=status,amount_cents,kind,plan`);
eq(
  pg.map((p) => [p.status, p.amount_cents, p.plan]),
  [['pending', 4990, 'pro']],
  'cobrança registrada como pendente',
);
let sub = (await fn('get-subscription', dono.token, { company_id: empresa })).data.subscription;
eq(
  [sub.state, sub.plan],
  ['trial_expired', 'essencial'],
  'pendente: nada é liberado só por criar a cobrança',
);
const m1b = await fn('create-manual-payment', dono.token, {
  company_id: empresa,
  plan: 'pro',
  cycle: 'monthly',
  cpf_cnpj: '52998224725',
});
eq(
  [m1b.status, m1b.data.reused],
  [200, true],
  'repetir o pedido devolve a mesma cobrança (idempotência)',
);
eq(doEmpresa(await mock('/__state'), 'payments', empresa).length, 1, 'e não cria outra no Asaas');

console.log('Webhook: confirmação, duplicado e próxima cobrança');
await fetch(`${MOCK}/__set/${pagM1.id}/RECEIVED`);
const evt = 'evt_pagou_1_' + sufixo;
eq(
  (await webhook('PAYMENT_RECEIVED', { id: pagM1.id }, WEBHOOK_TOKEN, evt)).data.result,
  'applied',
  'aplica o pagamento recebido',
);
eq(
  (await webhook('PAYMENT_RECEIVED', { id: pagM1.id }, WEBHOOK_TOKEN, evt)).data.duplicate,
  true,
  'mesmo evento de novo é ignorado',
);
sub = (await fn('get-subscription', dono.token, { company_id: empresa })).data.subscription;
eq([sub.state, sub.plan, sub.billing_mode], ['active', 'pro', 'manual'], 'pago: plano liberado');
estado = await mock('/__state');
eq(doEmpresa(estado, 'payments', empresa).length, 2, 'gerou a cobrança do próximo período');
pg = await sql('payments', `company_id=eq.${empresa}&select=status&order=due_date`);
eq(
  pg.map((p) => p.status),
  ['received', 'pending'],
  'histórico: uma paga e a próxima pendente',
);
eq(
  await sql('payment_webhook_events', `asaas_event_id=eq.${evt}&select=status,attempts`),
  [{ status: 'processed', attempts: 1 }],
  'evento guardado como processado',
);
// aviso fora de ordem: chega "pendente" depois de recebido; o estado atual no Asaas é que vale
eq(
  (await webhook('PAYMENT_UPDATED', { id: pagM1.id, status: 'PENDING' })).data.result,
  'applied',
  'aviso atrasado não desfaz o pagamento',
);
eq(
  (await sql('payments', `asaas_payment_id=eq.${pagM1.id}&select=status`))[0].status,
  'received',
  'continua recebido',
);
// cobrança que não é nossa
eq(
  (await webhook('PAYMENT_RECEIVED', { id: 'pay_de_outro' })).data.result,
  'unknown',
  'cobrança que não é do Evo é ignorada',
);

console.log('Atraso, regularização e estorno');
const aberta = (
  await sql('payments', `company_id=eq.${empresa}&status=eq.pending&select=id,asaas_payment_id`)
)[0];
await fetch(`${MOCK}/__set/${aberta.asaas_payment_id}/OVERDUE`);
await webhook('PAYMENT_OVERDUE', { id: aberta.asaas_payment_id });
eq(
  (await sql('payments', `id=eq.${aberta.id}&select=status`))[0].status,
  'overdue',
  'cobrança atrasada registrada',
);
const r = await fn('retry-payment', dono.token, { company_id: empresa, payment_id: aberta.id });
eq(r.status, 200, 'regulariza a cobrança atrasada');
check(r.data.invoice_url?.includes('/i/'), 'devolve o link para pagar');
eq(
  (await fn('retry-payment', outro.token, { company_id: empresa2, payment_id: aberta.id })).status,
  403,
  'não regulariza cobrança de outra empresa',
);
await fetch(`${MOCK}/__set/${pagM1.id}/REFUNDED`);
await webhook('PAYMENT_REFUNDED', { id: pagM1.id });
sub = (await fn('get-subscription', dono.token, { company_id: empresa })).data.subscription;
check(
  sub.state === 'grace' && sub.paid_until !== null,
  'estorno puxa o vencimento para trás e começa a tolerância',
);

console.log('Pagamento automático (cartão)');
const dono2 = await novoUsuario('dono2');
const empresa3 = await novaEmpresa(dono2, `Loja Auto ${sufixo}`);
await rest(`/rest/v1/subscriptions?company_id=eq.${empresa3}`, {
  method: 'PATCH',
  body: { trial_ends_at: '2020-01-01' },
});
const holder = {
  name: 'Maria Souza',
  email: 'maria@exemplo.com',
  cpf_cnpj: '52998224725',
  postal_code: '01310100',
  address_number: '100',
  phone: '11912345678',
};
const cartao = {
  holder_name: 'MARIA SOUZA',
  number: '4539656048392220',
  expiry_month: '12',
  expiry_year: '2031',
  ccv: '123',
};
eq(
  (
    await fn('create-subscription', dono2.token, {
      company_id: empresa3,
      plan: 'completo',
      cycle: 'semiannual',
      card: { ...cartao, number: '4539656048392221' },
      holder,
    })
  ).status,
  400,
  'número de cartão inválido recusado',
);
const recusado = await fn('create-subscription', dono2.token, {
  company_id: empresa3,
  plan: 'completo',
  cycle: 'semiannual',
  card: { ...cartao, number: '5184019740373151' },
  holder,
});
eq(recusado.status, 400, 'cartão recusado pelo Asaas volta como erro');
check(/recusado/i.test(recusado.data.error), 'com mensagem clara em português');
eq(
  (
    await sql(
      'subscriptions',
      `company_id=eq.${empresa3}&select=billing_mode,asaas_subscription_id`,
    )
  )[0],
  { billing_mode: null, asaas_subscription_id: null },
  'e nada fica gravado',
);
const criada = await fn('create-subscription', dono2.token, {
  company_id: empresa3,
  plan: 'completo',
  cycle: 'semiannual',
  card: cartao,
  holder,
  price_cents: 1,
});
eq(criada.status, 200, 'cria a assinatura recorrente');
estado = await mock('/__state');
const subMock = doEmpresa(estado, 'subscriptions', empresa3)[0];
eq(
  [subMock.cycle, subMock.value, subMock.billingType],
  ['SEMIANNUALLY', 604.45, 'CREDIT_CARD'],
  'semestral, valor do banco, cartão',
);
const log = JSON.stringify(await mock('/__log'));
check(!log.includes('4539656048392220'), 'o número do cartão não aparece nos registros do mock');
check(
  !JSON.stringify(await sql('subscriptions', `company_id=eq.${empresa3}&select=*`)).includes(
    '4539656048392220',
  ),
  'nem no banco',
);
sub = (await fn('get-subscription', dono2.token, { company_id: empresa3, refresh: true })).data;
eq(
  [sub.subscription.state, sub.subscription.plan, sub.subscription.billing_mode],
  ['active', 'completo', 'auto'],
  'cartão aprovado: plano liberado',
);
eq(
  (
    await fn('create-subscription', dono2.token, {
      company_id: empresa3,
      plan: 'pro',
      cycle: 'monthly',
      card: cartao,
      holder,
    })
  ).status,
  409,
  'não cria uma segunda assinatura automática',
);
const mudar = await fn('change-plan', dono2.token, {
  company_id: empresa3,
  plan: 'deluxe',
  cycle: 'yearly',
});
eq(mudar.status, 200, 'troca de plano agendada');
sub = (await fn('get-subscription', dono2.token, { company_id: empresa3 })).data.subscription;
eq(
  [sub.plan, sub.next_plan, sub.next_cycle],
  ['completo', 'deluxe', 'yearly'],
  'vale no próximo ciclo: hoje segue Completo',
);
eq(
  doEmpresa(await mock('/__state'), 'subscriptions', empresa3)[0].value,
  1899,
  'valor novo enviado ao Asaas',
);

console.log('Cancelamento');
eq(
  (await fn('cancel-subscription', outro.token, { company_id: empresa3 })).status,
  403,
  'estranho não cancela',
);
eq(
  (await fn('cancel-subscription', dono2.token, { company_id: empresa3 })).status,
  200,
  'dono cancela',
);
sub = (await fn('get-subscription', dono2.token, { company_id: empresa3 })).data.subscription;
eq(
  [sub.state, sub.cancel_at_period_end, sub.plan],
  ['active', true, 'completo'],
  'acesso preservado até o fim do período pago',
);
eq(
  doEmpresa(await mock('/__state'), 'subscriptions', empresa3).length,
  0,
  'recorrência removida no Asaas',
);
eq(
  (await fn('cancel-subscription', dono2.token, { company_id: empresa3 })).status,
  409,
  'cancelar de novo é recusado',
);

console.log(`\n${ok} verificações passaram.`);
