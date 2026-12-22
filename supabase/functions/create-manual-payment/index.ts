// Pagamento manual: gera a cobrança do período com o link hospedado do Asaas (Pix ou cartão) e grava.
// O preço vem do banco (tabela plans), nunca da tela. Repetir o pedido devolve a mesma cobrança em aberto.
import { UUID, adminClient, cors, dbError, json, readBody, userClient } from '../_shared/asaas.ts';
import {
  asaasFailure,
  createManualCharge,
  ensureCustomer,
  platformAsaas,
} from '../_shared/billing.ts';
import { cpfCnpjOk, friendlyCardError, isCycle, isPlan, onlyDigits } from '../_shared/billing-utils.ts';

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
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) return json({ error: 'Sua sessão venceu. Entre de novo.' }, 401);

  const admin = adminClient();
  const { data: prep, error } = await client.rpc('billing_prepare', {
    p_company: company,
    p_plan: plan,
    p_cycle: cycle,
    p_mode: 'manual',
  });
  if (error) return dbError(error);
  let keepLock = false;
  try {
    // Já existe uma cobrança manual em aberto do mesmo plano e ciclo: devolve a mesma (idempotência).
    const pend = prep.pending_manual as {
      asaas_payment_id: string;
      plan: string;
      billing_cycle: string;
      invoice_url: string | null;
    } | null;
    if (pend && pend.plan === plan && pend.billing_cycle === cycle && pend.invoice_url) {
      await admin.rpc('billing_release', { p_company: company });
      return json({ ok: true, reused: true, invoice_url: pend.invoice_url });
    }
    const documento = onlyDigits(b.cpf_cnpj || prep.company_document);
    if (!prep.asaas_customer_id && !cpfCnpjOk(documento)) {
      await admin.rpc('billing_release', { p_company: company });
      return json({ error: 'Informe o CPF ou CNPJ de quem paga.' }, 400);
    }
    const customer = await ensureCustomer(company, prep, { cpfCnpj: documento }, admin);
    const { invoiceUrl } = await createManualCharge(
      company,
      {
        customer,
        plan,
        cycle,
        priceCents: Number(prep.price_cents),
        dueOn: String(prep.first_due_on),
      },
      admin,
    );
    // Troca de forma de pagamento: a cobrança antiga sai do ar (o aviso do Asaas fecha o registro).
    if (pend && (pend.plan !== plan || pend.billing_cycle !== cycle)) {
      try {
        await platformAsaas(`/payments/${pend.asaas_payment_id}`, { method: 'DELETE' });
      } catch {
        console.error('create-manual-payment: não removeu a cobrança antiga');
      }
    }
    // Assinatura automática anterior deixa de renovar.
    if (prep.previous_mode === 'auto' && prep.previous_subscription_id) {
      try {
        await platformAsaas(`/subscriptions/${prep.previous_subscription_id}`, {
          method: 'DELETE',
        });
      } catch {
        console.error('create-manual-payment: não removeu a assinatura antiga');
      }
    }
    return json({ ok: true, reused: false, invoice_url: invoiceUrl });
  } catch (e) {
    const f = asaasFailure(e);
    keepLock = f.keepLock;
    if (!keepLock) await admin.rpc('billing_release', { p_company: company });
    return json({ error: friendlyCardError(f.message) }, f.status);
  }
});
