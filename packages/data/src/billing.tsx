import {
  parsePayment,
  parseSubscription,
  type AutoCheckoutInput,
  type BillingCycle,
  type PaidPlanId,
  type PaymentInfo,
  type SubscriptionInfo,
} from '@evo/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useCompany } from './company';
import { DataError } from './errors';

/** Chama uma Edge Function de cobrança. A mensagem de erro já vem em português no corpo. */
async function chamar<T>(
  client: SupabaseClient,
  nome: string,
  body: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await client.functions.invoke<T>(nome, { body });
  if (error) {
    const resposta = (error as { context?: Response }).context;
    const corpo = resposta
      ? ((await resposta.json().catch(() => null)) as { error?: string; code?: string } | null)
      : null;
    throw new DataError(
      corpo?.error ??
        'Não deu para falar com o servidor de pagamentos agora. Tente de novo em instantes.',
      corpo?.code,
    );
  }
  return data as T;
}

export interface BillingState {
  subscription: SubscriptionInfo;
  payments: PaymentInfo[];
}

interface BillingResponse {
  subscription: unknown;
  payments: unknown[];
}

/**
 * Assinatura e cobranças da empresa (só o dono vê as cobranças).
 * Com `poll`, confere no Asaas a cada 5 s (usado logo depois de pagar) até `until` dizer que o plano foi liberado.
 */
export function useBilling(opts: { poll?: boolean; until?: (s: BillingState) => boolean } = {}) {
  const { client, active } = useCompany();
  const qc = useQueryClient();
  const companyId = active?.id ?? null;
  const poll = opts.poll === true;
  const until = opts.until;
  return useQuery({
    queryKey: ['billing', companyId],
    enabled: !!companyId,
    // Com `until`, a conferência rápida para sozinha quando a condição é atendida.
    refetchInterval: (q) => (poll && !(q.state.data && until?.(q.state.data)) ? 5_000 : 5 * 60_000),
    queryFn: async (): Promise<BillingState> => {
      const r = await chamar<BillingResponse>(client, 'get-subscription', {
        company_id: companyId!,
        refresh: poll,
      });
      const subscription = parseSubscription(r.subscription);
      // A situação mais recente também atualiza o resto do app (faixa de aviso, bloqueios).
      qc.setQueryData(['subscription', companyId], subscription);
      return { subscription, payments: (r.payments ?? []).map(parsePayment) };
    },
  });
}

function useAfterBilling() {
  const qc = useQueryClient();
  const { active } = useCompany();
  const companyId = active?.id ?? null;
  return () => {
    void qc.invalidateQueries({ queryKey: ['billing', companyId] });
    void qc.invalidateQueries({ queryKey: ['subscription', companyId] });
  };
}

const onlyDigits = (s: string) => s.replace(/\D/g, '');

/** Assinatura automática no cartão. O número do cartão vai direto ao servidor e nunca é guardado. */
export function useStartAutoSubscription() {
  const { client, active } = useCompany();
  const done = useAfterBilling();
  return useMutation({
    mutationFn: async (v: AutoCheckoutInput) =>
      chamar<{ ok: true; payment_status: string | null }>(client, 'create-subscription', {
        company_id: active!.id,
        plan: v.plan,
        cycle: v.cycle,
        card: {
          holder_name: v.card.holderName,
          number: onlyDigits(v.card.number),
          expiry_month: v.card.expiryMonth,
          expiry_year: v.card.expiryYear,
          ccv: v.card.ccv,
        },
        holder: {
          name: v.holder.name,
          email: v.holder.email,
          cpf_cnpj: onlyDigits(v.holder.cpfCnpj),
          postal_code: onlyDigits(v.holder.postalCode),
          address_number: v.holder.addressNumber,
          phone: onlyDigits(v.holder.phone),
        },
      }),
    onSuccess: done,
  });
}

/** Pagamento manual: devolve o link do Asaas, onde a pessoa escolhe Pix ou cartão. */
export function useStartManualPayment() {
  const { client, active } = useCompany();
  const done = useAfterBilling();
  return useMutation({
    mutationFn: async (v: { plan: PaidPlanId; cycle: BillingCycle; cpfCnpj: string }) =>
      chamar<{ ok: true; reused: boolean; invoice_url: string | null }>(
        client,
        'create-manual-payment',
        {
          company_id: active!.id,
          plan: v.plan,
          cycle: v.cycle,
          cpf_cnpj: onlyDigits(v.cpfCnpj),
        },
      ),
    onSuccess: done,
  });
}

/** Cancela no fim do período já pago (o plano continua até lá). */
export function useCancelSubscription() {
  const { client, active } = useCompany();
  const done = useAfterBilling();
  return useMutation({
    mutationFn: async () =>
      chamar<{ ok: true }>(client, 'cancel-subscription', { company_id: active!.id }),
    onSuccess: done,
  });
}

/** Troca de plano ou ciclo; vale a partir do próximo ciclo, sem rateio. */
export function useChangePlan() {
  const { client, active } = useCompany();
  const done = useAfterBilling();
  return useMutation({
    mutationFn: async (v: { plan: PaidPlanId; cycle: BillingCycle }) =>
      chamar<{ ok: true }>(client, 'change-plan', {
        company_id: active!.id,
        plan: v.plan,
        cycle: v.cycle,
      }),
    onSuccess: done,
  });
}

/** Regulariza uma cobrança em aberto ou atrasada: devolve o link atualizado para pagar. */
export function useRetryPayment() {
  const { client, active } = useCompany();
  const done = useAfterBilling();
  return useMutation({
    mutationFn: async (paymentId: string) =>
      chamar<{ ok: true; paid: boolean; invoice_url: string | null }>(client, 'retry-payment', {
        company_id: active!.id,
        payment_id: paymentId,
      }),
    onSuccess: done,
  });
}
