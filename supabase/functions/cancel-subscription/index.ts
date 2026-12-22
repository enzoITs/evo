// Cancelar a assinatura: para a renovação e apaga as cobranças em aberto no Asaas. O acesso continua até o fim do período já pago.
import {
  AsaasError,
  UUID,
  adminClient,
  cors,
  dbError,
  json,
  readBody,
  userClient,
} from '../_shared/asaas.ts';
import { asaasFailure, platformAsaas } from '../_shared/billing.ts';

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

  const { data: prep, error } = await client.rpc('billing_cancel_prepare', { p_company: company });
  if (error) return dbError(error);
  const p = prep as { mode: 'auto' | 'manual'; subscription_id: string | null; payments: string[] };
  try {
    if (p.mode === 'auto' && p.subscription_id) {
      try {
        await platformAsaas(`/subscriptions/${p.subscription_id}`, { method: 'DELETE' });
      } catch (e) {
        if (!(e instanceof AsaasError && e.status === 404)) throw e;
      }
    }
    // Cobranças em aberto: o Asaas já apaga as da assinatura; as manuais saem uma a uma (erro numa não trava o resto).
    for (const id of p.payments) {
      try {
        await platformAsaas(`/payments/${id}`, { method: 'DELETE' });
      } catch {
        // já removida ou não removível: o aviso do Asaas acerta o registro
      }
    }
  } catch (e) {
    const f = asaasFailure(e);
    return json({ error: f.message }, f.status);
  }
  const { error: erroGravar } = await adminClient().rpc('billing_cancel_record', {
    p_company: company,
    p_user: auth.user.id,
  });
  if (erroGravar) return dbError(erroGravar);
  return json({ ok: true });
});
