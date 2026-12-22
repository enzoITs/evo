// Estado da assinatura para as telas (web e app): situação, cobranças e a que está em aberto.
// Com `refresh`, confere no Asaas as cobranças em aberto (no máximo a cada 15 s) para a tela não depender só do webhook.
import { UUID, adminClient, cors, dbError, json, readBody, userClient } from '../_shared/asaas.ts';
import { ensureNextManual, platformAsaas, syncPayment } from '../_shared/billing.ts';

const COLUNAS =
  'id, kind, plan, billing_cycle, amount_cents, billing_type, status, due_date, paid_on, period_start, period_end, invoice_url, failure_reason';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  const client = userClient(req);
  if (!client) return json({ error: 'Entre na sua conta.' }, 401);
  const b = await readBody(req);
  const company = String(b?.company_id ?? '');
  if (!UUID.test(company)) return json({ error: 'Pedido inválido.' }, 400);
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) return json({ error: 'Sua sessão venceu. Entre de novo.' }, 401);

  const { data: sub0, error } = await client.rpc('my_subscription', { p_company: company });
  if (error) return dbError(error);
  // O dono recebe os campos de cobrança (null para funcionário).
  const dono = (sub0 as { has_asaas_customer?: boolean | null }).has_asaas_customer != null;

  let atualizou = false;
  if (b?.refresh === true && dono) {
    const admin = adminClient();
    try {
      const { data: claim } = await admin.rpc('billing_sync_claim', { p_company: company });
      const c = claim as {
        go?: boolean;
        subscription_id?: string | null;
        payments?: string[];
      } | null;
      if (c?.go) {
        const ids = new Set<string>(c.payments ?? []);
        if (c.subscription_id) {
          const lista = await platformAsaas<{ data?: { id: string }[] }>(
            `/subscriptions/${c.subscription_id}/payments?limit=5`,
          );
          for (const p of lista.data ?? []) ids.add(p.id);
        }
        for (const id of ids) await syncPayment(admin, id, null);
        await ensureNextManual(company, admin);
        atualizou = true;
      }
    } catch {
      // Sem resposta do Asaas agora: a tela mostra o que já está gravado e o webhook completa depois.
      console.error('get-subscription: não conferiu no Asaas');
    }
  }

  const { data: sub, error: erroSub } = atualizou
    ? await client.rpc('my_subscription', { p_company: company })
    : { data: sub0, error: null };
  if (erroSub) return dbError(erroSub);
  // RLS: só o dono lê as cobranças; funcionário recebe lista vazia.
  const { data: payments } = await client
    .from('payments')
    .select(COLUNAS)
    .eq('company_id', company)
    .order('due_date', { ascending: false })
    .limit(36);
  return json({ subscription: sub, payments: payments ?? [], refreshed: atualizou });
});
