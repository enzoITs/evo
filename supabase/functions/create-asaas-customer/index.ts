// Cadastra a empresa como cliente na conta Asaas do Evo (uma vez). Só o dono. O CPF/CNPJ vai direto ao Asaas.
import { UUID, adminClient, cors, dbError, json, readBody, userClient } from '../_shared/asaas.ts';
import { asaasFailure, ensureCustomer } from '../_shared/billing.ts';
import { cpfCnpjOk, friendlyCardError, onlyDigits } from '../_shared/billing-utils.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);
  const client = userClient(req);
  if (!client) return json({ error: 'Entre na sua conta.' }, 401);
  const b = await readBody(req);
  if (!b) return json({ error: 'Pedido inválido.' }, 400);
  const company = String(b.company_id ?? '');
  const cpfCnpj = onlyDigits(b.cpf_cnpj);
  if (!UUID.test(company)) return json({ error: 'Pedido inválido.' }, 400);
  if (!cpfCnpjOk(cpfCnpj)) return json({ error: 'CPF ou CNPJ inválido.' }, 400);
  const { data: auth } = await client.auth.getUser();
  if (!auth.user) return json({ error: 'Sua sessão venceu. Entre de novo.' }, 401);

  const { data: prep, error } = await client.rpc('billing_customer_prepare', {
    p_company: company,
  });
  if (error) return dbError(error);
  try {
    const id = await ensureCustomer(
      company,
      prep,
      { cpfCnpj, phone: b.phone ? onlyDigits(b.phone) : null },
      adminClient(),
    );
    return json({ ok: true, customer_created: !prep.asaas_customer_id, has_customer: !!id });
  } catch (e) {
    const f = asaasFailure(e);
    return json({ error: friendlyCardError(f.message) }, f.status);
  }
});
