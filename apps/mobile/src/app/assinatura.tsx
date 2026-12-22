import {
  BILLING_TYPE_LABEL,
  CYCLE_LABEL,
  MODE_LABEL,
  PAYMENT_STATUS_LABEL,
  PAYMENT_STATUS_TONE,
  PLAN_LABEL,
  TRIAL_PLAN_LABEL,
  formatBRL,
  formatDate,
  isAsaasUrl,
  isOpen,
  isPaid,
  openPayment,
  paymentHint,
  subscriptionBanner,
  type PaymentInfo,
  type PaymentTone,
} from '@evo/core';
import { useBilling, useCancelSubscription, usePermissions, useRetryPayment, useSubscription } from '@evo/data';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ExternalLink } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';

import { textoErro } from '@/lib/erro';
import { rota } from '@/lib/ir';
import { Page } from '@/ui/casca/Page';
import { Aviso, Botao, Card, Confirmar, ErroTela, LinhaDado, Selo, Skeleton, Texto, TituloSecao, avisar, type TomSelo } from '@/ui/evo';

const ESTADO = {
  trial: 'Teste grátis',
  trial_expired: 'Teste vencido',
  active: 'Em dia',
  grace: 'Vencida, na tolerância',
  overdue: 'Em atraso',
  canceled: 'Cancelada',
} as const;

const TOM: Record<PaymentTone, TomSelo> = { info: 'info', sucesso: 'sucesso', aviso: 'aviso', erro: 'erro', neutro: 'neutro' };

const abrir = (url: string) => void Linking.openURL(url).catch(() => avisar('Não deu para abrir o link', { tom: 'erro' }));

/** Plano liberado: já há pagamento confirmado (ou cartão automático guardado durante o teste, cobrado só no fim dele). */
const liberou = (d: { subscription: { state: string; billingMode: string | null }; payments: PaymentInfo[] }) => {
  if (d.subscription.state !== 'active' && d.subscription.state !== 'trial') return false;
  if (d.payments.some((p) => isPaid(p.status))) return true;
  return d.subscription.billingMode === 'auto' && d.subscription.state === 'trial';
};

/** Assinatura: situação, cobrança em aberto, histórico, trocar e cancelar. Mesma regra da web. */
export default function Assinatura() {
  const router = useRouter();
  const { pago } = useLocalSearchParams<{ pago?: string }>();
  const { isOwner } = usePermissions();
  const assinatura = useSubscription();
  // Logo depois de pagar, confere no Asaas a cada 5 s até o plano ser liberado (nunca libera só por voltar do pagamento).
  const [ativo, setAtivo] = useState(!!pago);
  const [expirou, setExpirou] = useState(false);
  const cobrancas = useBilling({ poll: ativo && !expirou, until: liberou });
  const cancela = useCancelSubscription();
  const retry = useRetryPayment();
  const [confirmaCancelar, setConfirmaCancelar] = useState(false);

  useEffect(() => {
    if (!ativo) return;
    const t = setTimeout(() => setExpirou(true), 120_000);
    return () => clearTimeout(t);
  }, [ativo]);

  const reconferir = () => {
    setAtivo(true);
    setExpirou(false);
  };

  const s = assinatura.data;
  if (assinatura.isLoading)
    return (
      <Page titulo="Assinatura" voltar>
        <Skeleton className="h-72 rounded-card" />
      </Page>
    );
  if (assinatura.isError || !s)
    return (
      <Page titulo="Assinatura" voltar>
        <ErroTela texto="Não deu para carregar a sua assinatura." onTentar={() => void assinatura.refetch()} />
      </Page>
    );

  const pagamentos = cobrancas.data?.payments ?? [];
  const aberta = openPayment(pagamentos);
  const paga = liberou({ subscription: s, payments: pagamentos });
  const conferindo = ativo && !expirou && !paga;
  const link = aberta && isAsaasUrl(aberta.invoiceUrl) ? aberta.invoiceUrl : null;
  const banner = subscriptionBanner(s);

  const regularizar = async (p: PaymentInfo) => {
    try {
      const r = await retry.mutateAsync(p.id);
      if (r.paid) return avisar('Esta cobrança já estava paga');
      if (isAsaasUrl(r.invoice_url)) abrir(r.invoice_url);
      reconferir();
    } catch (e) {
      avisar('Não deu para gerar o link', { detalhe: textoErro(e), tom: 'erro' });
    }
  };

  const cancelar = async () => {
    try {
      await cancela.mutateAsync();
      avisar('Assinatura cancelada', { detalhe: s.paidUntil ? `Você usa o plano até ${formatDate(s.paidUntil)}.` : 'O plano continua até o fim do período pago.' });
      setConfirmaCancelar(false);
    } catch (e) {
      avisar('Não deu para cancelar', { detalhe: textoErro(e), tom: 'erro' });
    }
  };

  return (
    <Page titulo="Assinatura" voltar>
      <View className="gap-3">
        {conferindo ? <Aviso tom="info" texto="Conferindo o seu pagamento… Assim que o Asaas confirmar, o plano é liberado sozinho e esta tela atualiza. O Pix costuma ser na hora." /> : null}
        {paga && pago ? <Aviso tom="sucesso" texto={s.state === 'trial' ? 'Assinatura criada! Seu teste grátis continua e a primeira cobrança vem depois dele.' : `Pagamento confirmado! Seu plano ${PLAN_LABEL[s.plan]} já está liberado.`} /> : null}
        {pago && !conferindo && !paga ? <Aviso tom="aviso" texto="Ainda não vimos o pagamento. Se você já pagou, o Asaas pode levar um pouco mais para avisar o Evo." /> : null}

        <Card className="gap-1">
          <View className="mb-1 flex-row items-center justify-between gap-3">
            <Texto v="h4">Situação</Texto>
            <Selo texto={ESTADO[s.state]} tom={s.writable ? 'sucesso' : 'erro'} />
          </View>
          <LinhaDado rotulo="Plano" valor={s.state === 'trial' ? TRIAL_PLAN_LABEL : PLAN_LABEL[s.plan]} />
          {s.billingMode ? <LinhaDado rotulo="Ciclo" valor={CYCLE_LABEL[s.billingCycle]} /> : null}
          {s.billingMode ? <LinhaDado rotulo="Pagamento" valor={MODE_LABEL[s.billingMode]} /> : null}
          {s.status === 'trial' ? <LinhaDado rotulo="Teste vai até" valor={s.trialEndsAt ? formatDate(s.trialEndsAt) : '—'} /> : null}
          {s.status === 'active' ? <LinhaDado rotulo={s.cancelAtPeriodEnd ? 'Acesso até' : 'Pago até'} valor={s.paidUntil ? formatDate(s.paidUntil) : 'Sem vencimento'} /> : null}
          {s.status === 'active' && s.graceEndsAt && !s.cancelAtPeriodEnd ? <LinhaDado rotulo="Tolerância até" valor={formatDate(s.graceEndsAt)} /> : null}
          {aberta ? <LinhaDado rotulo="Próximo vencimento" valor={`${formatDate(aberta.dueDate)} · ${formatBRL(aberta.amountCents)}`} /> : null}
          {s.nextPlan && s.nextCycle && s.billingMode === 'auto' && (s.nextPlan !== s.contractedPlan || s.nextCycle !== s.billingCycle) ? (
            <LinhaDado rotulo="Próximo ciclo" valor={`${PLAN_LABEL[s.nextPlan]} · ${CYCLE_LABEL[s.nextCycle].toLowerCase()}`} />
          ) : null}
          {s.priceCents != null ? <LinhaDado rotulo="Valor combinado" valor={`${formatBRL(s.priceCents)} por mês`} /> : null}
          {banner ? (
            <Texto v="legenda" cor="inkSoft" className="mt-2">
              {banner.text}
            </Texto>
          ) : null}
        </Card>

        {s.cancelAtPeriodEnd ? <Aviso tom="aviso" texto={`Assinatura cancelada. Você continua com o plano até ${s.paidUntil ? formatDate(s.paidUntil) : 'o fim do período pago'} e não será cobrado de novo.`} /> : null}

        {isOwner ? <Botao titulo={s.status === 'active' ? 'Trocar de plano' : 'Escolher um plano'} variante={aberta ? 'escuro' : 'primario'} cheio onPress={() => router.push(rota('/planos'))} /> : null}

        {isOwner && cobrancas.isError ? <Aviso tom="aviso" texto={`Não deu para carregar as cobranças. ${textoErro(cobrancas.error)}`} /> : null}

        {isOwner && aberta ? (
          <Card className="gap-2">
            <View className="flex-row items-center justify-between gap-3">
              <Texto v="h4">{aberta.status === 'overdue' ? 'Cobrança em atraso' : 'Cobrança em aberto'}</Texto>
              <Selo texto={PAYMENT_STATUS_LABEL[aberta.status]} tom={TOM[PAYMENT_STATUS_TONE[aberta.status]]} />
            </View>
            <Texto v="corpo" style={{ fontSize: 15 }}>
              {PLAN_LABEL[aberta.plan]} · {CYCLE_LABEL[aberta.billingCycle].toLowerCase()} · {formatBRL(aberta.amountCents)} · vence em {formatDate(aberta.dueDate)}
            </Texto>
            <Texto v="legenda" cor="inkSoft">
              {paymentHint(aberta)}
            </Texto>
            {link ? (
              <Botao
                titulo="Pagar com Pix ou cartão"
                icone={ExternalLink}
                cheio
                onPress={() => {
                  abrir(link);
                  reconferir();
                }}
              />
            ) : null}
            <Botao titulo={aberta.status === 'overdue' ? 'Regularizar' : 'Gerar novo link'} variante="escuro" cheio carregando={retry.isPending} onPress={() => void regularizar(aberta)} />
            <Botao titulo="Já paguei, conferir" variante="fantasma" cheio onPress={reconferir} />
          </Card>
        ) : null}

        {isOwner && pagamentos.length ? (
          <>
            <TituloSecao>Histórico de pagamentos</TituloSecao>
            <Card className="gap-0 p-0">
              {pagamentos.map((p, i) => (
                <View key={p.id} className={`gap-1 px-4 py-3 ${i ? 'border-t border-line-light' : ''}`}>
                  <View className="flex-row items-center justify-between gap-3">
                    <Texto v="corpo" peso={500} style={{ fontSize: 15 }}>
                      {formatDate(p.dueDate)} · {formatBRL(p.amountCents)}
                    </Texto>
                    <Selo texto={PAYMENT_STATUS_LABEL[p.status]} tom={TOM[PAYMENT_STATUS_TONE[p.status]]} />
                  </View>
                  <Texto v="legenda" cor="inkSoft">
                    {PLAN_LABEL[p.plan]} · {CYCLE_LABEL[p.billingCycle].toLowerCase()} · {p.billingType ? (BILLING_TYPE_LABEL[p.billingType] ?? '—') : p.kind === 'manual' ? 'Pix ou cartão' : 'Cartão'}
                    {p.paidOn ? ` · pago em ${formatDate(p.paidOn)}` : ''}
                  </Texto>
                  {isOpen(p.status) && p.failureReason ? (
                    <Texto v="legenda" cor="erroInk">
                      {p.failureReason}
                    </Texto>
                  ) : null}
                </View>
              ))}
            </Card>
          </>
        ) : null}

        {isOwner && s.billingMode && s.status === 'active' && !s.cancelAtPeriodEnd ? (
          <>
            <TituloSecao>Cancelar assinatura</TituloSecao>
            <Texto v="legenda" cor="inkSoft">
              Você mantém o plano até o fim do período já pago. Seus dados ficam salvos e podem ser baixados em Configurações.
            </Texto>
            <Botao titulo="Cancelar assinatura" variante="escuro" cheio onPress={() => setConfirmaCancelar(true)} />
          </>
        ) : null}

        {!isOwner ? (
          <Texto v="legenda" cor="inkSoft">
            Só o dono da empresa vê as cobranças e muda o plano.
          </Texto>
        ) : null}
      </View>

      <Confirmar
        aberta={confirmaCancelar}
        aoFechar={() => setConfirmaCancelar(false)}
        titulo="Cancelar a assinatura?"
        texto={`Você continua com o plano ${PLAN_LABEL[s.plan]} até ${s.paidUntil ? formatDate(s.paidUntil) : 'o fim do período pago'} e não será cobrado de novo. Depois disso a conta volta ao Essencial. Esta ação não devolve valores já pagos.`}
        rotuloConfirmar="Cancelar assinatura"
        carregando={cancela.isPending}
        onConfirmar={() => void cancelar()}
      />
    </Page>
  );
}
