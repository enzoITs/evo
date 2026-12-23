// Testa o código puro das Edge Functions de cobrança (supabase/functions/_shared/billing-utils.ts) com o Vitest do core.
import { describe, expect, it } from 'vitest';
import {
  ASAAS_CYCLE,
  chargeDescription,
  classifyEvent,
  clientIp,
  cpfCnpjOk,
  eventKey,
  friendlyCardError,
  isAccountIncomplete,
  luhnOk,
  manualReference,
  sanitizeEvent,
  timingSafeEqual,
  toDbPayment,
  toDbSubscription,
  validateCard,
} from '../../../../supabase/functions/_shared/billing-utils';

const card = {
  holder_name: 'MARIA SOUZA',
  number: '4539 6560 4839 2220',
  expiry_month: '12',
  expiry_year: '2030',
  ccv: '123',
};
const holder = {
  name: 'Maria Souza',
  email: 'maria@exemplo.com',
  cpf_cnpj: '529.982.247-25',
  postal_code: '01310-100',
  address_number: '100',
  phone: '(11) 91234-5678',
};

describe('webhook: token e eventos', () => {
  it('compara tokens sem diferença de tempo e recusa diferentes', () => {
    expect(timingSafeEqual('abc123', 'abc123')).toBe(true);
    expect(timingSafeEqual('abc123', 'abc124')).toBe(false);
    expect(timingSafeEqual('abc123', 'abc12')).toBe(false);
    expect(timingSafeEqual('', 'x')).toBe(false);
  });
  it('trata os avisos pedidos e ignora o resto', () => {
    for (const e of [
      'PAYMENT_CREATED',
      'PAYMENT_CONFIRMED',
      'PAYMENT_RECEIVED',
      'PAYMENT_OVERDUE',
      'PAYMENT_REFUNDED',
      'PAYMENT_CHARGEBACK_REQUESTED',
      'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED',
      'PAYMENT_DELETED',
    ]) {
      expect(classifyEvent(e), e).toBe('payment');
    }
    for (const e of [
      'SUBSCRIPTION_CREATED',
      'SUBSCRIPTION_UPDATED',
      'SUBSCRIPTION_INACTIVATED',
      'SUBSCRIPTION_DELETED',
    ])
      expect(classifyEvent(e), e).toBe('subscription');
    expect(classifyEvent('PAYMENT_BANK_SLIP_VIEWED')).toBe('ignore');
    expect(classifyEvent('PAYMENT_CHECKOUT_VIEWED')).toBe('ignore');
    expect(classifyEvent('TRANSFER_DONE')).toBe('ignore');
    expect(classifyEvent(undefined)).toBe('ignore');
  });
  it('chave de idempotência é o id do evento do Asaas', async () => {
    expect(
      await eventKey({
        id: 'evt_05b708f961d739ea7eba7e4db318f621&368604920',
        event: 'PAYMENT_RECEIVED',
      }),
    ).toBe('evt_05b708f961d739ea7eba7e4db318f621&368604920');
  });
  it('sem id usa um resumo estável do conteúdo', async () => {
    const a = await eventKey({
      event: 'PAYMENT_RECEIVED',
      dateCreated: '2026-12-21 10:00:00',
      payment: { id: 'pay_1', status: 'RECEIVED' },
    });
    const b = await eventKey({
      event: 'PAYMENT_RECEIVED',
      dateCreated: '2026-12-21 10:00:00',
      payment: { id: 'pay_1', status: 'RECEIVED' },
    });
    const c = await eventKey({
      event: 'PAYMENT_OVERDUE',
      dateCreated: '2026-12-21 10:00:00',
      payment: { id: 'pay_1', status: 'OVERDUE' },
    });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a.startsWith('sha-')).toBe(true);
  });
  it('guarda só o necessário do aviso (nada de cartão, e-mail ou endereço)', () => {
    const cru = {
      id: 'evt_1',
      event: 'PAYMENT_RECEIVED',
      dateCreated: '2026-12-21 10:00:00',
      account: { id: 'x' },
      payment: {
        id: 'pay_1',
        customer: 'cus_1',
        subscription: 'sub_1',
        status: 'RECEIVED',
        value: 49.9,
        billingType: 'CREDIT_CARD',
        dueDate: '2026-12-21',
        creditCard: {
          creditCardNumber: '2220',
          creditCardBrand: 'VISA',
          creditCardToken: 'tok_secret',
        },
        email: 'a@b.com',
        externalReference: 'evo:x',
      },
    };
    const limpo = JSON.stringify(sanitizeEvent(cru));
    expect(limpo).toContain('pay_1');
    expect(limpo).not.toContain('creditCard');
    expect(limpo).not.toContain('tok_secret');
    expect(limpo).not.toContain('a@b.com');
    expect(limpo).not.toContain('account');
  });
  it('cobrança e assinatura lidas do Asaas viram o formato do banco', () => {
    expect(
      toDbPayment({
        id: 'pay_1',
        customer: 'cus_1',
        status: 'CONFIRMED',
        value: 49.9,
        dueDate: '2026-12-21',
        invoiceUrl: 'https://x',
        creditCard: { token: 'x' },
      }),
    ).toMatchObject({ id: 'pay_1', status: 'CONFIRMED', value: 49.9 });
    expect(
      JSON.stringify(toDbPayment({ id: 'pay_1', creditCard: { token: 'segredo' } })),
    ).not.toContain('segredo');
    expect(toDbPayment({ status: 'X' })).toBeNull();
    expect(toDbPayment({ id: 'pay_1', status: 'PENDING', deleted: true })).toMatchObject({
      status: 'DELETED',
    });
    expect(toDbSubscription({ id: 'sub_1', customer: 'cus_1', status: 'INACTIVE' })).toMatchObject({
      id: 'sub_1',
      deleted: false,
    });
    expect(toDbSubscription({ id: 'sub_1' }, true)).toMatchObject({ deleted: true });
  });
});

describe('contratação', () => {
  it('ciclos do Asaas e textos', () => {
    expect(ASAAS_CYCLE).toEqual({
      monthly: 'MONTHLY',
      semiannual: 'SEMIANNUALLY',
      yearly: 'YEARLY',
    });
    expect(chargeDescription('pro', 'semiannual')).toBe('Evo - Plano Pro (semestral)');
    expect(manualReference('abc', '2027-01-10')).toBe('evo:abc:2027-01-10');
  });
  it('documento e cartão', () => {
    expect(cpfCnpjOk('529.982.247-25')).toBe(true);
    expect(cpfCnpjOk('111.111.111-11')).toBe(false);
    expect(cpfCnpjOk('11.222.333/0001-81')).toBe(true);
    expect(cpfCnpjOk('11.222.333/0001-82')).toBe(false);
    expect(luhnOk('4539656048392220')).toBe(true);
    expect(luhnOk('4539656048392222')).toBe(false);
  });
  it('o servidor valida o cartão e o titular de novo', () => {
    const hoje = new Date('2026-12-21T12:00:00');
    expect('card' in validateCard(card, holder, hoje)).toBe(true);
    const erro = (c: Record<string, unknown>, h: Record<string, unknown> = holder) => {
      const r = validateCard(c, h, hoje);
      return 'error' in r ? r.error : null;
    };
    expect(erro({ ...card, number: '1111 1111 1111 1111' })).toContain('número do cartão');
    expect(erro({ ...card, expiry_month: '11', expiry_year: '2026' })).toContain('vencido');
    expect(erro({ ...card, ccv: '1' })).toContain('segurança');
    expect(erro(card, { ...holder, cpf_cnpj: '123' })).toContain('CPF ou CNPJ');
    expect(erro(card, { ...holder, email: 'sem-arroba' })).toContain('E-mail');
    expect(validateCard(null, holder)).toEqual({
      error: 'Informe os dados do cartão e do titular.',
    });
  });
  it('IP de quem chamou', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '200.10.20.30, 10.0.0.1' }))).toBe(
      '200.10.20.30',
    );
    expect(clientIp(new Headers({ 'x-real-ip': '2804:14d::1' }))).toBe('2804:14d::1');
    expect(clientIp(new Headers({ 'x-forwarded-for': 'lixo;drop' }))).toBeNull();
    expect(clientIp(new Headers())).toBeNull();
  });
  it('recusa de cartão vira texto claro', () => {
    expect(friendlyCardError('Transação não autorizada')).toContain('recusado');
    expect(friendlyCardError('O CPF/CNPJ informado é inválido.')).toBe(
      'Não deu para concluir. Confira o CPF ou CNPJ e tente de novo.',
    );
    expect(friendlyCardError('O celular informado é inválido.')).toContain('celular');
    expect(friendlyCardError('Valor mínimo não atingido.')).toBe('Valor mínimo não atingido.');
  });
  it('conta do Evo incompleta no Asaas não vira erro no CPF do cliente', () => {
    expect(
      isAccountIncomplete(
        'Necessário preenchimento do CPF/CNPJ no cadastro para criação de cobranças de cartão de crédito.',
      ),
    ).toBe(true);
    expect(isAccountIncomplete('O CPF/CNPJ informado é inválido.')).toBe(false);
    expect(isAccountIncomplete('Transação não autorizada')).toBe(false);
  });
});
