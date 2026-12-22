import { describe, expect, it } from 'vitest';
import {
  ASAAS_CYCLE,
  BILLING_CYCLES,
  PAID_PLANS,
  addMonthsIso,
  autoCheckoutSchema,
  cardExpired,
  cardSchema,
  changeSummary,
  cycleDiscountPercent,
  cycleSavingsCents,
  paymentDaysLate,
  isAsaasUrl,
  isOpen,
  isPaid,
  luhnOk,
  manualCheckoutSchema,
  openPayment,
  parsePayment,
  paymentHint,
  perMonthCents,
  periodEnd,
  type PaymentInfo,
} from '../billing';

const pay = (o: Partial<PaymentInfo>): PaymentInfo => ({
  id: 'p',
  kind: 'manual',
  plan: 'pro',
  billingCycle: 'monthly',
  amountCents: 4990,
  billingType: 'UNDEFINED',
  status: 'pending',
  dueDate: '2026-12-30',
  paidOn: null,
  periodStart: '2026-12-30',
  periodEnd: '2027-01-30',
  invoiceUrl: null,
  failureReason: null,
  ...o,
});

describe('ciclos e preço', () => {
  it('o Asaas tem o ciclo semestral (SEMIANNUALLY)', () => {
    expect(BILLING_CYCLES.map((c) => ASAAS_CYCLE[c])).toEqual([
      'MONTHLY',
      'SEMIANNUALLY',
      'YEARLY',
    ]);
  });
  it('o mês sai mais barato quanto maior o ciclo, em todos os planos pagos', () => {
    for (const p of PAID_PLANS) {
      const id = p.id as 'pro' | 'completo' | 'deluxe';
      expect(perMonthCents(p.priceCents.semiannual, 'semiannual')).toBeLessThan(
        p.priceCents.monthly,
      );
      expect(perMonthCents(p.priceCents.yearly, 'yearly')).toBeLessThan(
        perMonthCents(p.priceCents.semiannual, 'semiannual'),
      );
      expect(cycleDiscountPercent(id, 'yearly')).toBeGreaterThan(
        cycleDiscountPercent(id, 'semiannual'),
      );
      expect(cycleDiscountPercent(id, 'monthly')).toBe(0);
    }
  });
  it('economia no Pro', () => {
    expect(cycleSavingsCents('pro', 'monthly')).toBe(0);
    expect(cycleSavingsCents('pro', 'semiannual')).toBe(4990 * 6 - 27445);
    expect(cycleSavingsCents('pro', 'yearly')).toBe(4990 * 12 - 49900);
    expect(cycleDiscountPercent('pro', 'yearly')).toBe(16.7);
    expect(changeSummary('pro', 'semiannual')).toContain('semestral');
  });
});

describe('vencimentos', () => {
  it('soma meses sem passar do fim do mês', () => {
    expect(addMonthsIso('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsIso('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsIso('2026-12-15', 1)).toBe('2027-01-15');
    expect(periodEnd('2026-12-30', 'semiannual')).toBe('2027-06-30');
    expect(periodEnd('2026-12-30', 'yearly')).toBe('2027-12-30');
  });
  it('dias de atraso', () => {
    expect(paymentDaysLate('2026-12-10', '2026-12-15')).toBe(5);
    expect(paymentDaysLate('2026-12-20', '2026-12-15')).toBe(0);
  });
});

describe('cobranças', () => {
  it('situação em aberto x paga', () => {
    expect(isPaid('received')).toBe(true);
    expect(isPaid('pending')).toBe(false);
    expect(isOpen('overdue')).toBe(true);
    expect(isOpen('canceled')).toBe(false);
  });
  it('a cobrança em aberto mais antiga vem primeiro', () => {
    const lista = [
      pay({ id: 'a', status: 'received' }),
      pay({ id: 'b', dueDate: '2027-01-30' }),
      pay({ id: 'c', status: 'overdue', dueDate: '2026-11-30' }),
    ];
    expect(openPayment(lista)?.id).toBe('c');
    expect(openPayment([pay({ status: 'received' })])).toBeNull();
  });
  it('dica com cartão recusado', () => {
    expect(paymentHint(pay({ failureReason: 'Cartão recusado' }))).toContain('Cartão recusado');
    expect(paymentHint(pay({ status: 'overdue' }))).toContain('Venceu');
  });
  it('lê a linha do banco', () => {
    const p = parsePayment({
      id: 'x',
      kind: 'subscription',
      plan: 'completo',
      billing_cycle: 'yearly',
      amount_cents: 109900,
      billing_type: 'CREDIT_CARD',
      status: 'received',
      due_date: '2026-12-30',
      paid_on: '2026-12-30',
      period_start: '2026-12-30',
      period_end: '2027-12-30',
      invoice_url: null,
      failure_reason: null,
    });
    expect(p).toMatchObject({ amountCents: 109900, billingCycle: 'yearly', status: 'received' });
  });
  it('só aceita link de pagamento do Asaas por https', () => {
    expect(isAsaasUrl('https://sandbox.asaas.com/i/abc')).toBe(true);
    expect(isAsaasUrl('https://www.asaas.com/i/abc')).toBe(true);
    expect(isAsaasUrl('http://www.asaas.com/i/abc')).toBe(false);
    expect(isAsaasUrl('https://asaas.com.evil.io/i/abc')).toBe(false);
    expect(isAsaasUrl('javascript:alert(1)')).toBe(false);
    expect(isAsaasUrl(null)).toBe(false);
  });
});

describe('formulário', () => {
  const holder = {
    name: 'Maria Souza',
    email: 'maria@exemplo.com',
    cpfCnpj: '529.982.247-25',
    postalCode: '01310-100',
    addressNumber: '100',
    phone: '(11) 91234-5678',
  };
  const card = {
    holderName: 'MARIA SOUZA',
    number: '4539 6560 4839 2220',
    expiryMonth: '12',
    expiryYear: '2030',
    ccv: '123',
  };
  it('Luhn: aprovado e inválido', () => {
    expect(luhnOk('4539656048392220')).toBe(true);
    expect(luhnOk('4539656048392221')).toBe(false);
    expect(luhnOk('123')).toBe(false);
  });
  it('cartão vencido', () => {
    const hoje = new Date('2026-12-21T12:00:00');
    expect(cardExpired('11', '2026', hoje)).toBe(true);
    expect(cardExpired('12', '2026', hoje)).toBe(false);
    expect(cardExpired('01', '2027', hoje)).toBe(false);
  });
  it('contratação no cartão exige cartão e titular', () => {
    const ok = autoCheckoutSchema.safeParse({
      plan: 'pro',
      cycle: 'monthly',
      mode: 'auto',
      cpfCnpj: '52998224725',
      card,
      holder,
    });
    expect(ok.success).toBe(true);
    expect(
      autoCheckoutSchema.safeParse({
        plan: 'pro',
        cycle: 'monthly',
        mode: 'auto',
        cpfCnpj: '52998224725',
        holder,
      }).success,
    ).toBe(false);
    expect(cardSchema.safeParse({ ...card, number: '1111 1111 1111 1111' }).success).toBe(false);
    expect(cardSchema.safeParse({ ...card, expiryMonth: '13' }).success).toBe(false);
  });
  it('contratação manual só precisa do CPF ou CNPJ', () => {
    expect(
      manualCheckoutSchema.safeParse({
        plan: 'completo',
        cycle: 'yearly',
        mode: 'manual',
        cpfCnpj: '52998224725',
      }).success,
    ).toBe(true);
    expect(
      manualCheckoutSchema.safeParse({
        plan: 'completo',
        cycle: 'yearly',
        mode: 'manual',
        cpfCnpj: '11111111111',
      }).success,
    ).toBe(false);
  });
  it('não existe plano Essencial para contratar nem ciclo livre', () => {
    expect(
      manualCheckoutSchema.safeParse({
        plan: 'essencial',
        cycle: 'monthly',
        mode: 'manual',
        cpfCnpj: '52998224725',
      }).success,
    ).toBe(false);
    expect(
      manualCheckoutSchema.safeParse({
        plan: 'pro',
        cycle: 'weekly',
        mode: 'manual',
        cpfCnpj: '52998224725',
      }).success,
    ).toBe(false);
  });
});
