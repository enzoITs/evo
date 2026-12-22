// Trocar de plano ou ciclo com a assinatura em dia: o valor novo vale a partir da próxima cobrança, sem rateio.
import { UUID, adminClient, cors, dbError, json, readBody, userClient } from '../_shared/asaas.ts';
import { asaasFailure, platformAsaas, syncPayment } from '../_shared/billing.ts';
import {
  ASAAS_CYCLE,
  chargeDescription,
  isCycle,
  isPlan,
  reais,
} from '../_shared/billing-utils.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  const client = userClient(req);
  if (!client) return json({ error: 'Entre na sua conta.' }, 401);
  const b = await readBody(req);
  const company = String(b?.company_id ?? '');
  const plan = b?.plan;
  const cycle = b?.cycle;
  if (!UUID.test(company) || !isPlan(plan) || !isCycle(cycle))
    return json({ error: 'Escolha o plano e o ciclo.' }, 400);
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) return json({ error: 'Sua sessão venceu. Entre de novo.' }, 401);

  const { data: prep, error } = await client.rpc('billing_change_prepare', {
    p_company: company,
    p_plan: plan,
    p_cycle: cycle,
  });
  if (error) return dbError(error);
  const p = prep as {
    mode: 'auto' | 'manual';
    subscription_id: string | null;
    price_cents: number;
    payments: { id: string; due_date: string }[];
  };
  const admin = adminClient();
  try {
    const value = reais(Number(p.price_cents));
    if (p.mode === 'auto' && p.subscription_id) {
      await platformAsaas(`/subscriptions/${p.subscription_id}`, {
        method: 'PUT',
        body: {
          value,
          cycle: ASAAS_CYCLE[cycle],
          description: chargeDescription(plan, cycle),
          updatePendingPayments: true,
        },
      });
    } else {
      for (const pay of p.payments) {
        await platformAsaas(`/payments/${pay.id}`, {
          method: 'PUT',
          body: {
            billingType: 'UNDEFINED',
            value,
            dueDate: pay.due_date,
            description: chargeDescription(plan, cycle),
          },
        });
      }
    }
  } catch (e) {
    const f = asaasFailure(e);
    return json({ error: `Não deu para agendar a troca. ${f.message}` }, f.status);
  }
  const { error: erroGravar } = await admin.rpc('billing_change_record', {
    p_company: company,
    p_user: auth.user.id,
    p_plan: plan,
    p_cycle: cycle,
  });
  if (erroGravar) return dbError(erroGravar);
  // As cobranças em aberto já saem com o valor novo: atualiza o registro de cada uma.
  const ids = p.mode === 'manual' ? p.payments.map((x) => x.id) : [];
  for (const id of ids) {
    try {
      await syncPayment(admin, id, 'PAYMENT_UPDATED');
    } catch {
      console.error('change-plan: o aviso do Asaas acerta a cobrança');
    }
  }
  return json({ ok: true });
});
