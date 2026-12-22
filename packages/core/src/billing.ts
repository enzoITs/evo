/**
 * Cobrança da assinatura do Evo pelo Asaas (ADR 0039): ciclos, situação das cobranças, validação do
 * formulário de contratação e texto das telas. Regra pura, sem React nem Supabase. Quem confere de verdade
 * é o banco e as Edge Functions; isto só orienta a tela.
 */
import { z } from 'zod';

import { cpfCnpjValido } from './documento';
import { formatBRL } from './money';
import { PLANS, planById, type BillingCycle, type PlanId } from './plans';

export type BillingMode = 'auto' | 'manual';
export type PaidPlanId = Exclude<PlanId, 'essencial'>;

export const BILLING_CYCLES: readonly BillingCycle[] = ['monthly', 'semiannual', 'yearly'];

export const CYCLE_MONTHS: Record<BillingCycle, number> = { monthly: 1, semiannual: 6, yearly: 12 };
export const CYCLE_LABEL: Record<BillingCycle, string> = {
  monthly: 'Mensal',
  semiannual: 'Semestral',
  yearly: 'Anual',
};
/** Ciclo do Asaas (campo `cycle` da assinatura). */
export const ASAAS_CYCLE: Record<BillingCycle, 'MONTHLY' | 'SEMIANNUALLY' | 'YEARLY'> = {
  monthly: 'MONTHLY',
  semiannual: 'SEMIANNUALLY',
  yearly: 'YEARLY',
};

export const MODE_LABEL: Record<BillingMode, string> = {
  auto: 'Automático no cartão',
  manual: 'Manual (Pix ou cartão a cada vencimento)',
};

/** Preço do mês quando se paga o ciclo inteiro (centavos, arredondado). */
export const perMonthCents = (totalCents: number, cycle: BillingCycle): number =>
  Math.round(totalCents / CYCLE_MONTHS[cycle]);

/** Quanto se economiza no ciclo em relação a pagar mês a mês (centavos). */
export function cycleSavingsCents(plan: PaidPlanId, cycle: BillingCycle): number {
  const p = planById(plan).priceCents;
  return Math.max(0, p.monthly * CYCLE_MONTHS[cycle] - p[cycle]);
}

/** Desconto do ciclo em % sobre a mensalidade cheia (uma casa decimal). */
export function cycleDiscountPercent(plan: PaidPlanId, cycle: BillingCycle): number {
  const p = planById(plan).priceCents;
  const cheio = p.monthly * CYCLE_MONTHS[cycle];
  return cheio === 0 ? 0 : Math.round(((cheio - p[cycle]) / cheio) * 1000) / 10;
}

/** Planos que se contratam (o Essencial é grátis). */
export const PAID_PLANS = PLANS.filter((p) => p.id !== 'essencial');

/* ------------------------------------------------------------------ */
/* Cobranças                                                          */
/* ------------------------------------------------------------------ */

export type PaymentStatus =
  'pending' | 'confirmed' | 'received' | 'overdue' | 'refunded' | 'chargeback' | 'canceled';

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  pending: 'Aguardando pagamento',
  confirmed: 'Pagamento confirmado',
  received: 'Pago',
  overdue: 'Atrasada',
  refunded: 'Estornada',
  chargeback: 'Contestada',
  canceled: 'Cancelada',
};

export type PaymentTone = 'info' | 'sucesso' | 'aviso' | 'erro' | 'neutro';
export const PAYMENT_STATUS_TONE: Record<PaymentStatus, PaymentTone> = {
  pending: 'info',
  confirmed: 'sucesso',
  received: 'sucesso',
  overdue: 'erro',
  refunded: 'aviso',
  chargeback: 'erro',
  canceled: 'neutro',
};

export const isPaid = (s: PaymentStatus): boolean => s === 'confirmed' || s === 'received';
/** Cobrança que ainda pode ser paga pelo link. */
export const isOpen = (s: PaymentStatus): boolean => s === 'pending' || s === 'overdue';

export const BILLING_TYPE_LABEL: Record<string, string> = {
  PIX: 'Pix',
  CREDIT_CARD: 'Cartão de crédito',
  BOLETO: 'Boleto',
  UNDEFINED: 'Pix ou cartão',
  DEBIT_CARD: 'Cartão de débito',
  TRANSFER: 'Transferência',
  DEPOSIT: 'Depósito',
};

export interface PaymentInfo {
  id: string;
  kind: 'subscription' | 'manual';
  plan: PaidPlanId;
  billingCycle: BillingCycle;
  amountCents: number;
  billingType: string | null;
  status: PaymentStatus;
  dueDate: string;
  paidOn: string | null;
  periodStart: string;
  periodEnd: string;
  invoiceUrl: string | null;
  failureReason: string | null;
}

type Raw = Record<string, unknown>;

export function parsePayment(raw: unknown): PaymentInfo {
  const r = raw as Raw;
  return {
    id: String(r.id),
    kind: r.kind as PaymentInfo['kind'],
    plan: r.plan as PaidPlanId,
    billingCycle: r.billing_cycle as BillingCycle,
    amountCents: Number(r.amount_cents),
    billingType: (r.billing_type as string | null) ?? null,
    status: r.status as PaymentStatus,
    dueDate: String(r.due_date),
    paidOn: (r.paid_on as string | null) ?? null,
    periodStart: String(r.period_start),
    periodEnd: String(r.period_end),
    invoiceUrl: (r.invoice_url as string | null) ?? null,
    failureReason: (r.failure_reason as string | null) ?? null,
  };
}

/** A cobrança em aberto que a pessoa precisa resolver agora (a mais antiga primeiro). */
export function openPayment(list: readonly PaymentInfo[]): PaymentInfo | null {
  return (
    [...list]
      .filter((p) => isOpen(p.status))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] ?? null
  );
}

/** Só o link do Asaas vale como destino de pagamento (nunca um endereço qualquer vindo de fora). */
export function isAsaasUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return (
      u.protocol === 'https:' && (u.hostname === 'asaas.com' || u.hostname.endsWith('.asaas.com'))
    );
  } catch {
    return false;
  }
}

/** Texto curto que diz o que está acontecendo com a cobrança em aberto. */
export function paymentHint(p: PaymentInfo): string {
  if (p.failureReason && isOpen(p.status))
    return `${p.failureReason}. Pague pelo link ou troque a forma de pagamento.`;
  if (p.status === 'overdue') return 'Venceu. Pague pelo link para manter o plano.';
  if (p.status === 'pending')
    return 'Assim que o pagamento for confirmado, o plano é liberado sozinho.';
  return PAYMENT_STATUS_LABEL[p.status];
}

/* ------------------------------------------------------------------ */
/* Formulário de contratação                                          */
/* ------------------------------------------------------------------ */

const digits = (s: string) => s.replace(/\D/g, '');

/** Algoritmo de Luhn: confere o número do cartão sem guardar nada. */
export function luhnOk(number: string): boolean {
  const d = digits(number);
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  let alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = Number(d[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export const cardSchema = z.object({
  holderName: z.string().trim().min(3, 'Informe o nome como está no cartão.').max(60),
  number: z.string().refine(luhnOk, 'Confira o número do cartão.'),
  expiryMonth: z.string().regex(/^(0[1-9]|1[0-2])$/, 'Mês com 2 dígitos (01 a 12).'),
  expiryYear: z.string().regex(/^\d{4}$/, 'Ano com 4 dígitos.'),
  ccv: z.string().regex(/^\d{3,4}$/, 'Código de segurança com 3 ou 4 dígitos.'),
});
export type CardInput = z.infer<typeof cardSchema>;

/** Cartão vencido? (vale até o último dia do mês de validade) */
export function cardExpired(month: string, year: string, today: Date = new Date()): boolean {
  const m = Number(month);
  const y = Number(year);
  return y < today.getFullYear() || (y === today.getFullYear() && m < today.getMonth() + 1);
}

export const holderSchema = z.object({
  name: z.string().trim().min(3, 'Informe o nome completo.').max(100),
  email: z.string().trim().email('E-mail inválido.'),
  cpfCnpj: z.string().refine(cpfCnpjValido, 'CPF ou CNPJ inválido.'),
  postalCode: z.string().refine((v) => digits(v).length === 8, 'CEP com 8 números.'),
  addressNumber: z.string().trim().min(1, 'Informe o número do endereço.').max(10),
  phone: z.string().refine((v) => [10, 11].includes(digits(v).length), 'Telefone com DDD.'),
});
export type HolderInput = z.infer<typeof holderSchema>;

export const checkoutBaseSchema = z.object({
  plan: z.enum(['pro', 'completo', 'deluxe']),
  cycle: z.enum(['monthly', 'semiannual', 'yearly']),
  mode: z.enum(['auto', 'manual']),
  cpfCnpj: z.string().refine(cpfCnpjValido, 'CPF ou CNPJ inválido.'),
});
export type CheckoutBase = z.infer<typeof checkoutBaseSchema>;

/** Contratação no cartão: dados do cartão + do titular. O número vai direto ao servidor e nunca é guardado. */
export const autoCheckoutSchema = checkoutBaseSchema.extend({
  mode: z.literal('auto'),
  card: cardSchema,
  holder: holderSchema,
});
export type AutoCheckoutInput = z.infer<typeof autoCheckoutSchema>;

export const manualCheckoutSchema = checkoutBaseSchema.extend({ mode: z.literal('manual') });
export type ManualCheckoutInput = z.infer<typeof manualCheckoutSchema>;

/* ------------------------------------------------------------------ */
/* Vencimento                                                         */
/* ------------------------------------------------------------------ */

/** Soma meses a uma data ISO (yyyy-mm-dd), sem passar do fim do mês (31/01 + 1 mês = 28/02). */
export function addMonthsIso(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** Fim do período que uma cobrança paga (o próximo vencimento). Mesma conta do banco. */
export const periodEnd = (dueDate: string, cycle: BillingCycle): string =>
  addMonthsIso(dueDate, CYCLE_MONTHS[cycle]);

/** Dias de atraso em relação a hoje (0 se ainda não venceu). */
export function paymentDaysLate(dueDate: string, today: string): number {
  const ms = Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86_400_000));
}

/** O que o resumo "trocar de plano" mostra. */
export function changeSummary(plan: PaidPlanId, cycle: BillingCycle): string {
  const p = planById(plan);
  return `${p.name} · ${CYCLE_LABEL[cycle].toLowerCase()} · ${formatBRL(p.priceCents[cycle])}`;
}
