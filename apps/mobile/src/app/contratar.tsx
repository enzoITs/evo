import {
  CYCLE_LABEL,
  PAID_PLANS,
  autoCheckoutSchema,
  cardExpired,
  cycleDiscountPercent,
  formatBRL,
  manualCheckoutSchema,
  maskCep,
  maskDocument,
  perMonthCents,
  type BillingCycle,
  type BillingMode,
  type PaidPlanId,
} from '@evo/core';
import { useChangePlan, useStartAutoSubscription, useStartManualPayment, useSubscription } from '@evo/data';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CreditCard, Link2, Lock } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { textoErro } from '@/lib/erro';
import { rota } from '@/lib/ir';
import { Page } from '@/ui/casca/Page';
import { Aviso, Botao, Campo, Card, Chips, ErroTela, Nota, Skeleton, Texto, TituloSecao, avisar } from '@/ui/evo';

const CICLOS: BillingCycle[] = ['monthly', 'semiannual', 'yearly'];
const digitos = (v: string) => v.replace(/\D/g, '');
const mascaraCartao = (v: string) => digitos(v).slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 ');
const mascaraTelefone = (v: string) => {
  const d = digitos(v).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : '';
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

interface Form {
  cpfCnpj: string;
  holderName: string;
  number: string;
  expiryMonth: string;
  expiryYear: string;
  ccv: string;
  name: string;
  email: string;
  postalCode: string;
  addressNumber: string;
  phone: string;
}

const VAZIO: Form = { cpfCnpj: '', holderName: '', number: '', expiryMonth: '', expiryYear: '', ccv: '', name: '', email: '', postalCode: '', addressNumber: '', phone: '' };

/** Contratar ou trocar de plano: ciclo, forma de pagamento (automática no cartão ou manual) e dados. */
export default function Contratar() {
  const router = useRouter();
  const { plano: planoParam, ciclo: cicloParam } = useLocalSearchParams<{ plano?: string; ciclo?: string }>();
  const assinatura = useSubscription();
  const auto = useStartAutoSubscription();
  const manual = useStartManualPayment();
  const trocar = useChangePlan();

  const plano: PaidPlanId = PAID_PLANS.some((p) => p.id === planoParam) ? (planoParam as PaidPlanId) : 'pro';
  const [ciclo, setCiclo] = useState<BillingCycle>(CICLOS.includes(cicloParam as BillingCycle) ? (cicloParam as BillingCycle) : 'monthly');
  const [modo, setModo] = useState<BillingMode>('auto');
  const [f, setF] = useState<Form>(VAZIO);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [erroGeral, setErroGeral] = useState('');

  const s = assinatura.data;
  if (assinatura.isLoading)
    return (
      <Page titulo="Contratar" voltar semIcones>
        <Skeleton className="h-96 rounded-card" />
      </Page>
    );
  if (assinatura.isError || !s)
    return (
      <Page titulo="Contratar" voltar semIcones>
        <ErroTela texto="Não deu para carregar a sua assinatura." onTentar={() => void assinatura.refetch()} />
      </Page>
    );

  const info = PAID_PLANS.find((p) => p.id === plano)!;
  // Já tem cartão automático em dia: aqui só se agenda a troca (vale no próximo ciclo).
  const soTroca = s.billingMode === 'auto' && (s.status === 'active' || s.state === 'active') && !s.cancelAtPeriodEnd && s.hasAsaasCustomer;
  const total = info.priceCents[ciclo];
  const ocupado = auto.isPending || manual.isPending || trocar.isPending;
  const campo = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    setErros((p) => ({ ...p, [k]: '' }));
    setErroGeral('');
  };

  const enviar = async () => {
    setErroGeral('');
    try {
      if (soTroca) {
        await trocar.mutateAsync({ plan: plano, cycle: ciclo });
        avisar('Troca agendada', { detalhe: 'Vale a partir da próxima cobrança, sem rateio.' });
        router.replace(rota('/assinatura'));
        return;
      }
      if (modo === 'manual') {
        const r = manualCheckoutSchema.safeParse({ plan: plano, cycle: ciclo, mode: 'manual', cpfCnpj: f.cpfCnpj });
        if (!r.success) return setErros({ cpfCnpj: r.error.issues[0]?.message ?? 'CPF ou CNPJ inválido.' });
        await manual.mutateAsync({ plan: plano, cycle: ciclo, cpfCnpj: f.cpfCnpj });
        avisar('Cobrança criada', { detalhe: 'Pague pelo link do Asaas, com Pix ou cartão.' });
        router.replace(rota('/assinatura?pago=link'));
        return;
      }
      const r = autoCheckoutSchema.safeParse({
        plan: plano,
        cycle: ciclo,
        mode: 'auto',
        cpfCnpj: f.cpfCnpj,
        card: { holderName: f.holderName, number: f.number, expiryMonth: f.expiryMonth, expiryYear: f.expiryYear, ccv: f.ccv },
        holder: { name: f.name, email: f.email, cpfCnpj: f.cpfCnpj, postalCode: f.postalCode, addressNumber: f.addressNumber, phone: f.phone },
      });
      if (!r.success) {
        const proximo: Record<string, string> = {};
        for (const i of r.error.issues) {
          const chave = i.path.filter((p) => p !== 'holder' && p !== 'card').join('.') || String(i.path[0]);
          proximo[chave] ??= i.message;
        }
        return setErros(proximo);
      }
      if (cardExpired(f.expiryMonth, f.expiryYear)) return setErros({ expiryMonth: 'Esse cartão está vencido.' });
      await auto.mutateAsync(r.data);
      avisar('Cartão recebido', { detalhe: 'Estamos confirmando o pagamento.' });
      router.replace(rota('/assinatura?pago=auto'));
    } catch (e) {
      setErroGeral(textoErro(e));
    }
  };

  const rotulo = soTroca ? 'Agendar a troca' : modo === 'auto' ? `Assinar por ${formatBRL(total)}` : 'Gerar link de pagamento';

  return (
    <Page
      titulo={soTroca ? 'Trocar de plano' : `Contratar o ${info.name}`}
      voltar
      semIcones
      rodape={
        <View className="gap-2">
          {erroGeral ? <Aviso tom="erro" texto={erroGeral} /> : null}
          <Botao titulo={rotulo} icone={Lock} tamanho="lg" cheio carregando={ocupado} onPress={() => void enviar()} />
        </View>
      }>
      <TituloSecao>Ciclo de pagamento</TituloSecao>
      <Chips
        rotulo="Ciclo de pagamento"
        quebrar
        valor={ciclo}
        onChange={setCiclo}
        opcoes={CICLOS.map((c) => {
          const off = cycleDiscountPercent(plano, c);
          return { id: c, rotulo: off > 0 ? `${CYCLE_LABEL[c]} · ${String(off).replace('.', ',')}% menos` : CYCLE_LABEL[c] };
        })}
      />
      <Card className="mt-3 gap-1">
        <Texto v="dado" style={{ fontSize: 24, lineHeight: 32 }}>
          {formatBRL(total)}
        </Texto>
        <Texto v="legenda" cor="inkSoft">
          {formatBRL(perMonthCents(total, ciclo))} por mês · cobrança {CYCLE_LABEL[ciclo].toLowerCase()}
        </Texto>
      </Card>

      {soTroca ? (
        <View className="mt-4">
          <Nota texto={`Sua assinatura automática continua. A troca para o ${info.name} (${CYCLE_LABEL[ciclo].toLowerCase()}) vale a partir da próxima cobrança: até lá você segue no plano atual e não paga nada a mais.`} />
        </View>
      ) : (
        <>
          <TituloSecao>Como você quer pagar?</TituloSecao>
          <Chips
            rotulo="Forma de pagamento"
            quebrar
            valor={modo}
            onChange={setModo}
            opcoes={[
              { id: 'auto', rotulo: 'Automático no cartão' },
              { id: 'manual', rotulo: 'Manual: Pix ou cartão' },
            ]}
          />
          <View className="mt-2 flex-row items-start gap-2">
            {modo === 'auto' ? <CreditCard size={16} color="#4A4F7D" /> : <Link2 size={16} color="#4A4F7D" />}
            <Texto v="legenda" cor="inkSoft" style={{ flex: 1 }}>
              {modo === 'auto' ? 'Cobramos o cartão sozinho a cada ciclo. Cancele quando quiser.' : 'A cada vencimento você paga por um link do Asaas, com Pix ou cartão, sem guardar cartão.'}
            </Texto>
          </View>

          {modo === 'manual' ? (
            <View className="mt-4 gap-4">
              <Campo rotulo="CPF ou CNPJ de quem paga" keyboardType="number-pad" value={f.cpfCnpj} onChangeText={(v) => campo('cpfCnpj', maskDocument(v))} erro={erros.cpfCnpj} dica="O Asaas pede para emitir a cobrança." />
            </View>
          ) : (
            <View className="mt-4 gap-4">
              <TituloSecao>Cartão de crédito</TituloSecao>
              <Nota texto="Os dados do cartão vão direto ao Asaas e não ficam guardados no Evo." />
              <Campo rotulo="Nome como está no cartão" autoCapitalize="characters" autoComplete="cc-name" value={f.holderName} onChangeText={(v) => campo('holderName', v.toUpperCase())} erro={erros.holderName} />
              <Campo rotulo="Número do cartão" keyboardType="number-pad" autoComplete="cc-number" value={f.number} onChangeText={(v) => campo('number', mascaraCartao(v))} erro={erros.number} mono />
              <View className="flex-row gap-3">
                <View className="flex-1">
                  <Campo rotulo="Mês (MM)" keyboardType="number-pad" maxLength={2} value={f.expiryMonth} onChangeText={(v) => campo('expiryMonth', digitos(v))} erro={erros.expiryMonth} mono />
                </View>
                <View className="flex-1">
                  <Campo rotulo="Ano (AAAA)" keyboardType="number-pad" maxLength={4} value={f.expiryYear} onChangeText={(v) => campo('expiryYear', digitos(v))} erro={erros.expiryYear} mono />
                </View>
                <View className="flex-1">
                  <Campo rotulo="Código" keyboardType="number-pad" maxLength={4} secureTextEntry value={f.ccv} onChangeText={(v) => campo('ccv', digitos(v))} erro={erros.ccv} mono />
                </View>
              </View>
              <TituloSecao>Titular do cartão</TituloSecao>
              <Campo rotulo="Nome completo" autoComplete="name" value={f.name} onChangeText={(v) => campo('name', v)} erro={erros.name} />
              <Campo rotulo="E-mail" keyboardType="email-address" autoCapitalize="none" autoComplete="email" value={f.email} onChangeText={(v) => campo('email', v)} erro={erros.email} />
              <Campo rotulo="CPF ou CNPJ" keyboardType="number-pad" value={f.cpfCnpj} onChangeText={(v) => campo('cpfCnpj', maskDocument(v))} erro={erros.cpfCnpj} />
              <View className="flex-row gap-3">
                <View className="flex-[3]">
                  <Campo rotulo="CEP" keyboardType="number-pad" autoComplete="postal-code" value={f.postalCode} onChangeText={(v) => campo('postalCode', maskCep(v))} erro={erros.postalCode} />
                </View>
                <View className="flex-[2]">
                  <Campo rotulo="Número" value={f.addressNumber} onChangeText={(v) => campo('addressNumber', v)} erro={erros.addressNumber} />
                </View>
              </View>
              <Campo rotulo="Telefone com DDD" keyboardType="phone-pad" autoComplete="tel" value={f.phone} onChangeText={(v) => campo('phone', mascaraTelefone(v))} erro={erros.phone} />
            </View>
          )}
        </>
      )}

      <View className="mt-5">
        <Nota texto={`O valor vem do plano escolhido e não pode ser alterado por esta tela. O pagamento é processado pelo Asaas.${s.state === 'trial' && !soTroca ? ' Seu teste grátis continua até o fim do prazo: a primeira cobrança só vence depois dele.' : ''}`} />
      </View>
    </Page>
  );
}
