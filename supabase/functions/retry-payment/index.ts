// Regularizar uma cobrança em aberto (atrasada ou com cartão recusado): reabre o link do Asaas com Pix e cartão e vencimento de hoje.
import { UUID, adminClient, cors, dbError, json, readBody, userClient } from '../_shared/asaas.ts';
import { asaasFailure, platformAsaas, syncPayment } from '../_shared/billing.ts';
import { friendlyCardError } from '../_shared/billing-utils.ts';

const hojeSP = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  const client = userClient(req);
  if (!client) return json({ error: 'Entre na sua conta.' }, 401);
  const b = await readBody(req);
  const company = String(b?.company_id ?? '');
  const payment = String(b?.payment_id ?? '');
  if (!UUID.test(company) || !UUID.test(payment)) return json({ error: 'Pedido inválido.' }, 400);
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) return json({ error: 'Sua sessão venceu. Entre de novo.' }, 401);

  const { data: prep, error } = await client.rpc('billing_retry_prepare', {
    p_company: company,
    p_payment: payment,
  });
  if (error) return dbError(error);
  const p = prep as {
    asaas_payment_id: string;
    amount_cents: number;
    due_date: string;
    invoice_url: string | null;
  };
  const admin = adminClient();
  try {
    const fresh = await platformAsaas<{
      status?: string;
      value?: number;
      dueDate?: string;
      invoiceUrl?: string;
    }>(`/payments/${p.asaas_payment_id}`);
    if (fresh.status === 'RECEIVED' || fresh.status === 'CONFIRMED') {
      await syncPayment(admin, p.asaas_payment_id, 'PAYMENT_CONFIRMED');
      return json({ ok: true, paid: true, invoice_url: null });
    }
    let link = fresh.invoiceUrl ?? p.invoice_url;
    const hoje = hojeSP();
    try {
      // Pix e cartão no mesmo link, vencimento de hoje se já passou. O período pago continua o original.
      const novo = await platformAsaas<{ invoiceUrl?: string }>(`/payments/${p.asaas_payment_id}`, {
        method: 'PUT',
        body: {
          billingType: 'UNDEFINED',
          value: fresh.value ?? p.amount_cents / 100,
          dueDate: (fresh.dueDate ?? p.due_date) < hoje ? hoje : (fresh.dueDate ?? p.due_date),
        },
      });
      link = novo.invoiceUrl ?? link;
    } catch {
      // o Asaas não deixou mudar: o link atual continua valendo
    }
    await syncPayment(admin, p.asaas_payment_id, 'PAYMENT_UPDATED');
    return json({ ok: true, paid: false, invoice_url: link });
  } catch (e) {
    const f = asaasFailure(e);
    return json({ error: friendlyCardError(f.message) }, f.status);
  }
});
