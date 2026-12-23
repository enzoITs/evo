// Funções puras da cobrança da assinatura (ADR 0039). Sem Deno nem rede: o Vitest do packages/core importa este arquivo.

export type BillingCycle = 'monthly' | 'semiannual' | 'yearly';
export type PaidPlan = 'pro' | 'completo' | 'deluxe';

export const PLANS: readonly PaidPlan[] = ['pro', 'completo', 'deluxe'];
export const CYCLES: readonly BillingCycle[] = ['monthly', 'semiannual', 'yearly'];

export const ASAAS_CYCLE: Record<BillingCycle, string> = {
  monthly: 'MONTHLY',
  semiannual: 'SEMIANNUALLY',
  yearly: 'YEARLY',
};
export const CYCLE_NAME: Record<BillingCycle, string> = {
  monthly: 'mensal',
  semiannual: 'semestral',
  yearly: 'anual',
};
export const PLAN_NAME: Record<PaidPlan, string> = {
  pro: 'Pro',
  completo: 'Completo',
  deluxe: 'Deluxe',
};

export const isPlan = (v: unknown): v is PaidPlan =>
  typeof v === 'string' && (PLANS as readonly string[]).includes(v);
export const isCycle = (v: unknown): v is BillingCycle =>
  typeof v === 'string' && (CYCLES as readonly string[]).includes(v);

export const onlyDigits = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

/** Texto que o Asaas mostra na cobrança. Sem dados pessoais. */
export const chargeDescription = (plan: PaidPlan, cycle: BillingCycle): string =>
  `Evo - Plano ${PLAN_NAME[plan]} (${CYCLE_NAME[cycle]})`;

/** Referência que liga a cobrança do Asaas à empresa. */
export const manualReference = (company: string, dueOn: string): string =>
  `evo:${company}:${dueOn}`;
export const subscriptionReference = (company: string): string => `evo:${company}:sub`;

/* ---------------- documento e cartão ---------------- */

export function cpfCnpjOk(texto: string): boolean {
  const d = onlyDigits(texto);
  if (d.length === 11) {
    if (/^(\d)\1{10}$/.test(d)) return false;
    const dig = (n: number) => {
      let soma = 0;
      for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
      const r = (soma * 10) % 11;
      return r === 10 ? 0 : r;
    };
    return dig(9) === Number(d[9]) && dig(10) === Number(d[10]);
  }
  if (d.length === 14) {
    if (/^(\d)\1{13}$/.test(d)) return false;
    const dig = (n: number) => {
      const pesos =
        n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
      const r = pesos.reduce((s, p, i) => s + p * Number(d[i]), 0) % 11;
      return r < 2 ? 0 : 11 - r;
    };
    return dig(12) === Number(d[12]) && dig(13) === Number(d[13]);
  }
  return false;
}

export function luhnOk(numero: string): boolean {
  const d = onlyDigits(numero);
  if (d.length < 13 || d.length > 19) return false;
  let soma = 0;
  let alt = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = Number(d[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    soma += n;
    alt = !alt;
  }
  return soma % 10 === 0;
}

export interface CardBody {
  holderName: string;
  number: string;
  expiryMonth: string;
  expiryYear: string;
  ccv: string;
}
export interface HolderBody {
  name: string;
  email: string;
  cpfCnpj: string;
  postalCode: string;
  addressNumber: string;
  phone: string;
}

/** Valida o cartão e o titular que vieram da tela (o servidor não confia na tela). Devolve mensagem em português ou null. */
export function validateCard(
  card: Record<string, unknown> | null,
  holder: Record<string, unknown> | null,
  today = new Date(),
): { error: string } | { card: CardBody; holder: HolderBody } {
  if (!card || !holder) return { error: 'Informe os dados do cartão e do titular.' };
  const c: CardBody = {
    holderName: String(card.holder_name ?? '')
      .trim()
      .slice(0, 60),
    number: onlyDigits(card.number),
    expiryMonth: String(card.expiry_month ?? '').padStart(2, '0'),
    expiryYear: String(card.expiry_year ?? ''),
    ccv: onlyDigits(card.ccv),
  };
  const h: HolderBody = {
    name: String(holder.name ?? '')
      .trim()
      .slice(0, 100),
    email: String(holder.email ?? '')
      .trim()
      .slice(0, 120),
    cpfCnpj: onlyDigits(holder.cpf_cnpj),
    postalCode: onlyDigits(holder.postal_code),
    addressNumber: String(holder.address_number ?? '')
      .trim()
      .slice(0, 10),
    phone: onlyDigits(holder.phone),
  };
  if (c.holderName.length < 3) return { error: 'Informe o nome como está no cartão.' };
  if (!luhnOk(c.number)) return { error: 'Confira o número do cartão.' };
  if (!/^(0[1-9]|1[0-2])$/.test(c.expiryMonth) || !/^\d{4}$/.test(c.expiryYear))
    return { error: 'Confira a validade do cartão.' };
  if (
    Number(c.expiryYear) < today.getFullYear() ||
    (Number(c.expiryYear) === today.getFullYear() && Number(c.expiryMonth) < today.getMonth() + 1)
  ) {
    return { error: 'Este cartão está vencido.' };
  }
  if (!/^\d{3,4}$/.test(c.ccv)) return { error: 'Confira o código de segurança do cartão.' };
  if (h.name.length < 3) return { error: 'Informe o nome completo do titular.' };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(h.email)) return { error: 'E-mail do titular inválido.' };
  if (!cpfCnpjOk(h.cpfCnpj)) return { error: 'CPF ou CNPJ do titular inválido.' };
  if (h.postalCode.length !== 8) return { error: 'CEP do titular inválido.' };
  if (h.addressNumber.length < 1) return { error: 'Informe o número do endereço do titular.' };
  if (![10, 11].includes(h.phone.length))
    return { error: 'Telefone do titular inválido (com DDD).' };
  return { card: c, holder: h };
}

/* ---------------- webhook ---------------- */

/** Comparação que leva o mesmo tempo para qualquer token (evita descobrir o token pelo tempo de resposta). */
export function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

export type EventKind = 'payment' | 'subscription' | 'ignore';

/** Avisos do Asaas que mudam o estado financeiro. Os outros (link visto, antecipação, split...) só são ignorados. */
const PAYMENT_EVENTS = new Set([
  'PAYMENT_CREATED',
  'PAYMENT_UPDATED',
  'PAYMENT_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE',
  'PAYMENT_DELETED',
  'PAYMENT_RESTORED',
  'PAYMENT_REFUNDED',
  'PAYMENT_PARTIALLY_REFUNDED',
  'PAYMENT_REFUND_IN_PROGRESS',
  'PAYMENT_REFUND_DENIED',
  'PAYMENT_RECEIVED_IN_CASH_UNDONE',
  'PAYMENT_CHARGEBACK_REQUESTED',
  'PAYMENT_CHARGEBACK_DISPUTE',
  'PAYMENT_AWAITING_CHARGEBACK_REVERSAL',
  'PAYMENT_DUNNING_REQUESTED',
  'PAYMENT_DUNNING_RECEIVED',
  'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED',
  'PAYMENT_REPROVED_BY_RISK_ANALYSIS',
  'PAYMENT_APPROVED_BY_RISK_ANALYSIS',
  'PAYMENT_AWAITING_RISK_ANALYSIS',
  'PAYMENT_AUTHORIZED',
]);
const SUBSCRIPTION_EVENTS = new Set([
  'SUBSCRIPTION_CREATED',
  'SUBSCRIPTION_UPDATED',
  'SUBSCRIPTION_INACTIVATED',
  'SUBSCRIPTION_DELETED',
]);

export function classifyEvent(event: unknown): EventKind {
  if (typeof event !== 'string') return 'ignore';
  if (PAYMENT_EVENTS.has(event)) return 'payment';
  if (SUBSCRIPTION_EVENTS.has(event)) return 'subscription';
  return 'ignore';
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null;
const str = (v: unknown, max = 200): string | null =>
  typeof v === 'string' && v.length > 0 ? v.slice(0, max) : null;

/** Só o necessário do aviso fica guardado: nada de cartão, endereço, e-mail ou telefone. */
export function sanitizeEvent(body: unknown): Obj {
  const b = obj(body) ?? {};
  const pay = obj(b.payment);
  const sub = obj(b.subscription);
  return {
    id: str(b.id, 120),
    event: str(b.event, 80),
    dateCreated: str(b.dateCreated, 40),
    ...(pay
      ? {
          payment: {
            id: str(pay.id, 80),
            customer: str(pay.customer, 80),
            subscription: str(pay.subscription, 80),
            status: str(pay.status, 40),
            value: typeof pay.value === 'number' ? pay.value : null,
            billingType: str(pay.billingType, 30),
            dueDate: str(pay.dueDate, 10),
            externalReference: str(pay.externalReference, 120),
          },
        }
      : {}),
    ...(sub
      ? {
          subscription: {
            id: str(sub.id, 80),
            customer: str(sub.customer, 80),
            status: str(sub.status, 40),
            value: typeof sub.value === 'number' ? sub.value : null,
            cycle: str(sub.cycle, 20),
          },
        }
      : {}),
  };
}

export async function sha256Hex(texto: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** Chave de idempotência: o id do evento do Asaas. Sem id, um resumo estável do conteúdo. */
export async function eventKey(body: unknown): Promise<string> {
  const b = obj(body) ?? {};
  const id = str(b.id, 120);
  if (id && /^[A-Za-z0-9_.:&=-]{1,120}$/.test(id)) return id;
  const pay = obj(b.payment);
  const sub = obj(b.subscription);
  return `sha-${(await sha256Hex(`${b.event}|${pay?.id ?? sub?.id ?? ''}|${b.dateCreated ?? ''}|${pay?.status ?? sub?.status ?? ''}`)).slice(0, 48)}`;
}

/** Cobrança lida da API do Asaas -> o que o banco espera (só campos usados). */
export function toDbPayment(p: unknown): Obj | null {
  const o = obj(p);
  if (!o || !str(o.id)) return null;
  return {
    id: str(o.id, 80),
    customer: str(o.customer, 80),
    subscription: str(o.subscription, 80),
    status: o.deleted === true ? 'DELETED' : str(o.status, 40),
    value: typeof o.value === 'number' ? o.value : null,
    billingType: str(o.billingType, 30),
    dueDate: str(o.dueDate, 10),
    paymentDate: str(o.paymentDate, 10),
    clientPaymentDate: str(o.clientPaymentDate, 10),
    confirmedDate: str(o.confirmedDate, 10),
    invoiceUrl: str(o.invoiceUrl, 300),
    externalReference: str(o.externalReference, 120),
  };
}

export function toDbSubscription(s: unknown, deleted = false): Obj | null {
  const o = obj(s);
  if (!o || !str(o.id)) return null;
  return {
    id: str(o.id, 80),
    customer: str(o.customer, 80),
    status: str(o.status, 20),
    deleted: deleted || o.deleted === true,
    externalReference: str(o.externalReference, 120),
  };
}

/** IP de quem chamou, para o `remoteIp` que o Asaas exige no cartão. */
export function clientIp(headers: Headers): string | null {
  const raw =
    headers.get('x-real-ip') ??
    headers.get('cf-connecting-ip') ??
    headers.get('x-forwarded-for') ??
    '';
  const first = raw.split(',')[0]?.trim() ?? '';
  return /^[0-9a-fA-F:.]{3,45}$/.test(first) ? first : null;
}

/** Valor em reais (número com 2 casas) a partir dos centavos do banco. */
export const reais = (cents: number): number => Math.round(cents) / 100;

/**
 * O Asaas só cobra no cartão se a conta de quem recebe (a do Evo) tiver os dados comerciais completos e aprovados.
 * A mensagem fala em "CPF/CNPJ no cadastro", mas não é o do cliente: esse o Evo sempre envia.
 */
export function isAccountIncomplete(msg: string): boolean {
  const m = msg.toLowerCase();
  return /cpf|cnpj/.test(m) && m.includes('no cadastro') && m.includes('cartão de crédito');
}

/** Mensagem segura para a pessoa quando algo dá errado (nunca repete texto cru de provedor de pagamento com dados). */
export function friendlyCardError(msg: string): string {
  const m = msg.toLowerCase();
  if (
    m.includes('recusad') ||
    m.includes('negad') ||
    m.includes('refused') ||
    m.includes('transação')
  ) {
    return 'O cartão foi recusado. Confira os dados ou tente outro cartão.';
  }
  if (m.includes('cpf') || m.includes('cnpj')) {
    return 'Não deu para concluir. Confira o CPF ou CNPJ e tente de novo.';
  }
  if (m.includes('celular') || m.includes('telefone') || m.includes('phone')) {
    return 'O celular informado não foi aceito. Confira o número com DDD e tente de novo.';
  }
  if (m.includes('cep') || m.includes('postal')) {
    return 'O CEP informado não foi aceito. Confira e tente de novo.';
  }
  return msg.slice(0, 200);
}
