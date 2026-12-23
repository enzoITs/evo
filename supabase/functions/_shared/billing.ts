// Cobrança da assinatura do Evo (ADR 0039): conta Asaas do próprio Evo. Segredos só aqui, no servidor:
//   ASAAS_API_KEY        chave da conta Evo no ambiente escolhido
//   ASAAS_ENV            'sandbox' (padrão) ou 'production'
//   ASAAS_WEBHOOK_TOKEN  token que o Asaas manda no header asaas-access-token
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { AsaasError, adminClient, asaas, type AsaasEnv } from './asaas.ts';
import {
  chargeDescription,
  isAccountIncomplete,
  manualReference,
  reais,
  toDbPayment,
  type BillingCycle,
  type PaidPlan,
} from './billing-utils.ts';

export class BillingConfigError extends Error {}

export function platformConfig(): { env: AsaasEnv; key: string } {
  const key = Deno.env.get('ASAAS_API_KEY') ?? '';
  const raw = (Deno.env.get('ASAAS_ENV') ?? 'sandbox').toLowerCase();
  if (!key) throw new BillingConfigError('ASAAS_API_KEY não configurada');
  if (raw !== 'sandbox' && raw !== 'production')
    throw new BillingConfigError('ASAAS_ENV deve ser sandbox ou production');
  return { env: raw, key };
}

/** Chamada à API do Asaas com a chave do Evo. Timeout de 60 s (o Asaas pede no mínimo isso para criação). */
export async function platformAsaas<T>(
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<T> {
  const { env, key } = platformConfig();
  try {
    return await asaas<T>(env, key, path, init);
  } catch (e) {
    // Só método, caminho (sem a busca) e a resposta do Asaas: nunca o corpo, que pode ter dados do cartão.
    if (e instanceof AsaasError)
      console.error(`billing: Asaas ${init.method ?? 'GET'} ${path.split('?')[0]} -> ${e.status}: ${e.message}`);
    throw e;
  }
}

export const isTimeout = (e: unknown): boolean =>
  e instanceof DOMException && (e.name === 'TimeoutError' || e.name === 'AbortError');

/** Erro do Asaas -> resposta curta e segura. */
export function asaasFailure(e: unknown): { status: number; message: string; keepLock: boolean } {
  if (e instanceof BillingConfigError) {
    console.error('billing: configuração incompleta');
    return {
      status: 503,
      message: 'A cobrança ainda não está disponível. Fale com o suporte do Evo.',
      keepLock: false,
    };
  }
  if (e instanceof AsaasError) {
    if (e.status === 401 || e.status === 403) {
      console.error('billing: o Asaas recusou a chave do Evo');
      return {
        status: 503,
        message: 'A cobrança está indisponível no momento. Tente de novo em instantes.',
        keepLock: false,
      };
    }
    if (isAccountIncomplete(e.message)) {
      console.error('billing: faltam os dados comerciais da conta Asaas do Evo (Minha conta no painel)');
      return {
        status: 503,
        message:
          'O pagamento automático no cartão está indisponível no momento. Escolha o pagamento manual ou tente mais tarde.',
        keepLock: false,
      };
    }
    return { status: e.status >= 500 ? 502 : 400, message: e.message, keepLock: e.status >= 500 };
  }
  if (isTimeout(e)) {
    return {
      status: 504,
      message:
        'O Asaas demorou para responder. Não repita agora: aguarde 2 minutos e confira a tela de assinatura.',
      keepLock: true,
    };
  }
  return {
    status: 502,
    message: 'Não deu para falar com o Asaas agora. Tente de novo em instantes.',
    keepLock: false,
  };
}

interface CustomerPrep {
  asaas_customer_id: string | null;
  asaas_env: AsaasEnv | null;
  company_name: string;
  company_document: string | null;
  owner_email: string | null;
}

/** Cliente Asaas da empresa: reaproveita o gravado (do mesmo ambiente), procura por referência, ou cria. */
export async function ensureCustomer(
  company: string,
  prep: CustomerPrep,
  extra: { cpfCnpj: string; phone?: string | null },
  admin: SupabaseClient = adminClient(),
): Promise<string> {
  const { env } = platformConfig();
  let id: string | null = prep.asaas_customer_id && prep.asaas_env === env ? prep.asaas_customer_id : null;
  const gravado = id !== null;
  if (!id) {
    const achados = await platformAsaas<{ data?: { id: string }[] }>(
      `/customers?externalReference=${encodeURIComponent(company)}&limit=1`,
    );
    if (achados.data?.[0]?.id) id = achados.data[0].id;
  }
  if (id) {
    // Cliente que já existia pode ter ficado sem CPF/CNPJ, e o Asaas recusa cobrança no cartão sem ele.
    const atual = await platformAsaas<{ cpfCnpj?: string | null; deleted?: boolean }>(`/customers/${id}`, {
      method: 'POST',
      body: { cpfCnpj: extra.cpfCnpj },
    });
    console.log(
      `billing: cliente ${id} reaproveitado (${gravado ? 'gravado' : 'achado'}), cpfCnpj ${atual.cpfCnpj ? 'presente' : 'AUSENTE'}${atual.deleted ? ', REMOVIDO no Asaas' : ''}`,
    );
    if (gravado) return id;
  } else {
    const c = await platformAsaas<{ id: string }>('/customers', {
      method: 'POST',
      body: {
        name: prep.company_name,
        cpfCnpj: extra.cpfCnpj,
        ...(prep.owner_email ? { email: prep.owner_email } : {}),
        ...(extra.phone ? { mobilePhone: extra.phone } : {}),
        externalReference: company,
      },
    });
    id = c.id;
  }
  const { error } = await admin.rpc('billing_set_customer', {
    p_company: company,
    p_customer: id,
    p_env: env,
  });
  if (error) throw error;
  return id;
}

/** Cria a cobrança manual (link hospedado: o cliente escolhe Pix ou cartão) e grava. */
export async function createManualCharge(
  company: string,
  v: { customer: string; plan: PaidPlan; cycle: BillingCycle; priceCents: number; dueOn: string },
  admin: SupabaseClient = adminClient(),
): Promise<{ result: Record<string, unknown>; invoiceUrl: string | null }> {
  const { env } = platformConfig();
  const pagamento = await platformAsaas<Record<string, unknown>>('/payments', {
    method: 'POST',
    body: {
      customer: v.customer,
      billingType: 'UNDEFINED',
      value: reais(v.priceCents),
      dueDate: v.dueOn,
      description: chargeDescription(v.plan, v.cycle),
      externalReference: manualReference(company, v.dueOn),
    },
  });
  const payload = toDbPayment(pagamento);
  if (!payload) throw new Error('resposta do Asaas sem id');
  const { data, error } = await admin.rpc('billing_record_manual', {
    p_company: company,
    p: { plan: v.plan, cycle: v.cycle, env, customer_id: v.customer, payment: payload },
  });
  const recusada = (data as { result?: string } | null)?.result;
  if (error || (recusada && recusada !== 'applied')) {
    // Não gravou: desfaz no Asaas para não ficar cobrança solta.
    try {
      await platformAsaas(`/payments/${payload.id}`, { method: 'DELETE' });
    } catch {
      console.error('billing: não deu para desfazer a cobrança no Asaas');
    }
    throw error ?? new Error('cobrança não gravada: ' + recusada);
  }
  return {
    result: data as Record<string, unknown>,
    invoiceUrl: (payload.invoiceUrl as string | null) ?? null,
  };
}

/** Gera a próxima cobrança manual, se o ciclo pede (uma só por período; erro aqui nunca derruba quem chamou). */
export async function ensureNextManual(
  company: string,
  admin: SupabaseClient = adminClient(),
): Promise<boolean> {
  const { data } = await admin.rpc('billing_next_manual', { p_company: company });
  const n = data as {
    due_on: string;
    plan: PaidPlan;
    cycle: BillingCycle;
    price_cents: number;
    customer_id: string;
  } | null;
  if (!n) return false;
  try {
    await createManualCharge(
      company,
      {
        customer: n.customer_id,
        plan: n.plan,
        cycle: n.cycle,
        priceCents: Number(n.price_cents),
        dueOn: n.due_on,
      },
      admin,
    );
    return true;
  } catch {
    console.error('billing: não gerou a próxima cobrança manual');
    await admin.rpc('billing_release', { p_company: company });
    return false;
  }
}

/** Lê a cobrança no Asaas e grava o estado atual (a ordem dos avisos não importa). */
export async function syncPayment(
  admin: SupabaseClient,
  paymentId: string,
  event: string | null,
): Promise<{ result: string; company_id?: string; status?: string; kind?: string }> {
  let fresh: Record<string, unknown> | null = null;
  try {
    fresh = await platformAsaas<Record<string, unknown>>(
      `/payments/${encodeURIComponent(paymentId)}`,
    );
  } catch (e) {
    if (!(e instanceof AsaasError && e.status === 404)) throw e;
  }
  const payload = fresh ? toDbPayment(fresh) : null;
  if (!payload) {
    // Sumiu do Asaas: tratamos como cancelada (só se já a conhecemos).
    const { data: conhecida } = await admin
      .from('payments')
      .select('company_id')
      .eq('asaas_payment_id', paymentId)
      .maybeSingle();
    if (!conhecida) return { result: 'unknown' };
    const { data: linha } = await admin
      .from('payments')
      .select('amount_cents, due_date, kind, asaas_subscription_id')
      .eq('asaas_payment_id', paymentId)
      .single();
    const { data: sub } = await admin
      .from('subscriptions')
      .select('asaas_customer_id')
      .eq('company_id', conhecida.company_id)
      .single();
    const { data, error } = await admin.rpc('billing_apply_payment', {
      p: {
        id: paymentId,
        customer: sub?.asaas_customer_id,
        subscription: linha?.asaas_subscription_id,
        status: 'DELETED',
        value: Number(linha?.amount_cents ?? 0) / 100,
        dueDate: linha?.due_date,
      },
      p_event: event,
    });
    if (error) throw error;
    return data as { result: string };
  }
  const { data, error } = await admin.rpc('billing_apply_payment', { p: payload, p_event: event });
  if (error) throw error;
  return data as { result: string; company_id?: string; status?: string; kind?: string };
}
