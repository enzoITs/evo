// Pagamento automático: cria a assinatura recorrente no cartão. O cartão passa por aqui só para ir ao Asaas
// (que o guarda): não é gravado, não entra em log nem em resposta. O preço vem do banco, nunca da tela.
import { UUID, adminClient, cors, dbError, json, readBody, userClient } from '../_shared/asaas.ts';
import {
  asaasFailure,
  ensureCustomer,
  platformAsaas,
  platformConfig,
  syncPayment,
} from '../_shared/billing.ts';
import {
  ASAAS_CYCLE,
  chargeDescription,
  clientIp,
  friendlyCardError,
  isCycle,
  isPlan,
  reais,
  subscriptionReference,
  validateCard,
} from '../_shared/billing-utils.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  const client = userClient(req);
  if (!client) return json({ error: 'Entre na sua conta.' }, 401);
  const b = await readBody(req);
  if (!b) return json({ error: 'Pedido inválido.' }, 400);
  const company = String(b.company_id ?? '');
  const plan = b.plan;
  const cycle = b.cycle;
  if (!UUID.test(company) || !isPlan(plan) || !isCycle(cycle))
    return json({ error: 'Escolha o plano e o ciclo.' }, 400);
  const valid = validateCard(
    b.card && typeof b.card === 'object' ? (b.card as Record<string, unknown>) : null,
    b.holder && typeof b.holder === 'object' ? (b.holder as Record<string, unknown>) : null,
  );
  if ('error' in valid) return json({ error: valid.error }, 400);
  const ip = clientIp(req.headers);
  if (!ip) return json({ error: 'Não deu para identificar a sua conexão. Tente de novo.' }, 400);
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) return json({ error: 'Sua sessão venceu. Entre de novo.' }, 401);

  const admin = adminClient();
  const { data: prep, error } = await client.rpc('billing_prepare', {
    p_company: company,
    p_plan: plan,
    p_cycle: cycle,
    p_mode: 'auto',
  });
  if (error) return dbError(error);
  try {
    const { env } = platformConfig();
    const customer = await ensureCustomer(
      company,
      prep,
      { cpfCnpj: valid.holder.cpfCnpj, phone: valid.holder.phone },
      admin,
    );
    const sub = await platformAsaas<{ id: string }>('/subscriptions', {
      method: 'POST',
      body: {
        customer,
        billingType: 'CREDIT_CARD',
        value: reais(Number(prep.price_cents)),
        nextDueDate: String(prep.first_due_on),
        cycle: ASAAS_CYCLE[cycle],
        description: chargeDescription(plan, cycle),
        externalReference: subscriptionReference(company),
        creditCard: {
          holderName: valid.card.holderName,
          number: valid.card.number,
          expiryMonth: valid.card.expiryMonth,
          expiryYear: valid.card.expiryYear,
          ccv: valid.card.ccv,
        },
        creditCardHolderInfo: {
          name: valid.holder.name,
          email: valid.holder.email,
          cpfCnpj: valid.holder.cpfCnpj,
          postalCode: valid.holder.postalCode,
          addressNumber: valid.holder.addressNumber,
          phone: valid.holder.phone,
        },
        remoteIp: ip,
      },
    });
    const { error: erroGravar } = await admin.rpc('billing_record_subscription', {
      p_company: company,
      p: { plan, cycle, env, customer_id: customer, subscription_id: sub.id },
    });
    if (erroGravar) {
      // Não gravou: não deixa assinatura solta cobrando no Asaas.
      try {
        await platformAsaas(`/subscriptions/${sub.id}`, { method: 'DELETE' });
      } catch {
        console.error('create-subscription: não deu para desfazer a assinatura no Asaas');
      }
      await admin.rpc('billing_release', { p_company: company });
      return dbError(erroGravar);
    }
    // Primeira cobrança: grava o estado atual (cartão aprovado já aparece como confirmado).
    let status: string | null = null;
    try {
      const lista = await platformAsaas<{ data?: { id: string }[] }>(
        `/subscriptions/${sub.id}/payments?limit=3`,
      );
      for (const p of lista.data ?? []) {
        const r = await syncPayment(admin, p.id, 'SUBSCRIPTION_CREATED');
        status = r.status ?? status;
      }
    } catch {
      console.error('create-subscription: a 1ª cobrança será gravada pelo aviso do Asaas');
    }
    // Troca de forma de pagamento: o que havia antes deixa de cobrar.
    if (
      prep.previous_mode === 'auto' &&
      prep.previous_subscription_id &&
      prep.previous_subscription_id !== sub.id
    ) {
      try {
        await platformAsaas(`/subscriptions/${prep.previous_subscription_id}`, {
          method: 'DELETE',
        });
      } catch {
        console.error('create-subscription: não removeu a assinatura antiga');
      }
    }
    const pend = prep.pending_manual as { asaas_payment_id: string } | null;
    if (pend) {
      try {
        await platformAsaas(`/payments/${pend.asaas_payment_id}`, { method: 'DELETE' });
      } catch {
        console.error('create-subscription: não removeu a cobrança manual antiga');
      }
    }
    return json({ ok: true, payment_status: status });
  } catch (e) {
    const f = asaasFailure(e);
    if (!f.keepLock) await admin.rpc('billing_release', { p_company: company });
    return json({ error: friendlyCardError(f.message) }, f.status);
  }
});
