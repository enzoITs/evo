"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CreditCard, Download, ExternalLink, Receipt } from "lucide-react";
import { toast } from "sonner";
import {
  BILLING_TYPE_LABEL,
  CYCLE_LABEL,
  EXPORT_KINDS,
  MODE_LABEL,
  PAYMENT_STATUS_LABEL,
  PAYMENT_STATUS_TONE,
  PLAN_LABEL,
  TRIAL_PLAN_LABEL,
  exportFileName,
  exportHeader,
  exportRows,
  formatDate,
  isAsaasUrl,
  isOpen,
  isPaid,
  openPayment,
  paymentHint,
  subscriptionBanner,
  type ExportKind,
  type PaymentInfo,
  type PaymentTone,
} from "@evo/core";
import { useBilling, useCancelSubscription, useExportData, usePermissions, useRetryPayment, useSubscription } from "@evo/data";
import { brl, downloadCSV } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { TableShell, Th, tdClass, trClass } from "@/components/ui/Table";
import { Badge, Callout, Card, CardHeader, PageHeader, PageSkeleton, SectionTag } from "@/components/ui/primitives";
import { LoadError, errorText } from "@/components/ui/LoadError";

const STATE_LABEL = {
  trial: "Teste grátis",
  trial_expired: "Teste vencido",
  active: "Em dia",
  grace: "Vencida, na tolerância",
  overdue: "Em atraso",
  canceled: "Cancelada",
} as const;

const TONE: Record<PaymentTone, "info" | "sucesso" | "aviso" | "erro" | "neutral"> = { info: "info", sucesso: "sucesso", aviso: "aviso", erro: "erro", neutro: "neutral" };

function PaymentBadge({ p }: { p: PaymentInfo }) {
  return <Badge tone={TONE[PAYMENT_STATUS_TONE[p.status]]}>{PAYMENT_STATUS_LABEL[p.status]}</Badge>;
}

/** Plano liberado: já há pagamento confirmado (ou cartão automático guardado durante o teste, cobrado só no fim dele). */
const liberou = (d: { subscription: { state: string; billingMode: string | null }; payments: PaymentInfo[] }) => {
  if (d.subscription.state !== "active" && d.subscription.state !== "trial") return false;
  if (d.payments.some((p) => isPaid(p.status))) return true;
  return d.subscription.billingMode === "auto" && d.subscription.state === "trial";
};

function SubscriptionInner() {
  const params = useSearchParams();
  const voltou = params.get("pago"); // "auto" ou "link": acabou de contratar, confere o pagamento até liberar
  const [ativo, setAtivo] = useState(!!voltou);
  const [expirou, setExpirou] = useState(false);
  const { data: s, isLoading, isError, error, refetch } = useSubscription();
  const billing = useBilling({ poll: ativo && !expirou, until: liberou });
  const { isOwner } = usePermissions();
  const exporta = useExportData();
  const cancela = useCancelSubscription();
  const retry = useRetryPayment();
  const [baixando, setBaixando] = useState<ExportKind | null>(null);
  const [confirmaCancelar, setConfirmaCancelar] = useState(false);

  const reconferir = () => {
    setAtivo(true);
    setExpirou(false);
  };
  const pagamentos = billing.data?.payments ?? [];
  const aberta = openPayment(pagamentos);
  const paga = !!s && liberou({ subscription: s, payments: pagamentos });
  const conferindo = ativo && !expirou && !paga;

  // Depois de ~2 min sem confirmação, para de conferir (o aviso do Asaas completa quando chegar).
  useEffect(() => {
    if (!ativo) return;
    const t = setTimeout(() => setExpirou(true), 120_000);
    return () => clearTimeout(t);
  }, [ativo]);

  if (isLoading) return <PageSkeleton />;
  if (isError || !s) return <LoadError message={errorText(error)} onRetry={() => void refetch()} />;
  const banner = subscriptionBanner(s);
  const link = aberta && isAsaasUrl(aberta.invoiceUrl) ? aberta.invoiceUrl : null;
  const mostraFechado = !!voltou && !conferindo && !paga;

  const baixar = async (what: ExportKind) => {
    setBaixando(what);
    try {
      const d = await exporta.mutateAsync(what);
      downloadCSV(exportFileName(what), exportHeader(d), exportRows(d));
      toast.success("Planilha baixada", { description: `${d.rows.length} linhas` });
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBaixando(null);
    }
  };

  const regularizar = async (p: PaymentInfo) => {
    try {
      const r = await retry.mutateAsync(p.id);
      if (r.paid) {
        toast.success("Esta cobrança já estava paga.");
        return;
      }
      if (isAsaasUrl(r.invoice_url)) window.open(r.invoice_url, "_blank", "noopener,noreferrer");
      reconferir();
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  const cancelar = async () => {
    try {
      await cancela.mutateAsync();
      toast.success("Assinatura cancelada", { description: s.paidUntil ? `Você usa o plano até ${formatDate(s.paidUntil)}.` : "O plano continua até o fim do período pago." });
      setConfirmaCancelar(false);
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        tag={<SectionTag>Assinatura</SectionTag>}
        first="Sua assinatura."
        second="Situação, cobranças e seus dados."
        actions={isOwner ? <Button variant="primary" href="/planos">{s.status === "active" ? "Trocar de plano" : "Escolher um plano"}</Button> : undefined}
      />

      {conferindo && (
        <Callout tone="info" title="Conferindo o seu pagamento…">
          Assim que o Asaas confirmar, o plano é liberado sozinho e esta tela atualiza. Pode levar alguns minutos (o Pix costuma ser na hora). O acesso nunca é liberado só por voltar do pagamento.
        </Callout>
      )}
      {paga && voltou && (
        <Callout tone="sucesso" title={s.state === "trial" ? "Assinatura criada!" : "Pagamento confirmado!"}>
          {s.state === "trial"
            ? `Seu teste grátis continua até ${s.trialEndsAt ? formatDate(s.trialEndsAt) : "o fim do prazo"}. A primeira cobrança vem depois dele.`
            : `Seu plano ${PLAN_LABEL[s.plan]} já está liberado.`}
        </Callout>
      )}
      {mostraFechado && (
        <Callout tone="aviso" title="Ainda não vimos o pagamento">
          Se você já pagou, o Asaas pode levar um pouco mais para avisar o Evo. Esta tela confere sozinha de tempos em tempos.
        </Callout>
      )}

      <Card className="p-5 sm:p-6">
        <CardHeader title="Situação" actions={<Badge tone={s.writable ? "sucesso" : "erro"}>{STATE_LABEL[s.state]}</Badge>} />
        <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-[15px]">
          <dt className="text-ink-soft">Plano</dt>
          <dd>{s.state === "trial" ? TRIAL_PLAN_LABEL : PLAN_LABEL[s.plan]}</dd>
          {s.billingMode && (
            <>
              <dt className="text-ink-soft">Ciclo</dt>
              <dd>{CYCLE_LABEL[s.billingCycle]}</dd>
              <dt className="text-ink-soft">Pagamento</dt>
              <dd>{MODE_LABEL[s.billingMode]}</dd>
            </>
          )}
          {s.status === "trial" && (
            <>
              <dt className="text-ink-soft">Teste vai até</dt>
              <dd>{s.trialEndsAt ? formatDate(s.trialEndsAt) : "—"}</dd>
            </>
          )}
          {s.status === "active" && (
            <>
              <dt className="text-ink-soft">{s.cancelAtPeriodEnd ? "Acesso até" : "Pago até"}</dt>
              <dd>{s.paidUntil ? formatDate(s.paidUntil) : "Sem vencimento"}</dd>
              {s.graceEndsAt && !s.cancelAtPeriodEnd && (
                <>
                  <dt className="text-ink-soft">Tolerância até</dt>
                  <dd>{formatDate(s.graceEndsAt)}</dd>
                </>
              )}
            </>
          )}
          {aberta && (
            <>
              <dt className="text-ink-soft">Próximo vencimento</dt>
              <dd>
                {formatDate(aberta.dueDate)} · {brl(aberta.amountCents)}
              </dd>
            </>
          )}
          {s.nextPlan && s.nextCycle && s.billingMode === "auto" && (s.nextPlan !== s.contractedPlan || s.nextCycle !== s.billingCycle) && (
            <>
              <dt className="text-ink-soft">Próximo ciclo</dt>
              <dd>
                {PLAN_LABEL[s.nextPlan]} · {CYCLE_LABEL[s.nextCycle].toLowerCase()}
              </dd>
            </>
          )}
          {s.priceCents != null && (
            <>
              <dt className="text-ink-soft">Valor combinado</dt>
              <dd>{brl(s.priceCents)} por mês</dd>
            </>
          )}
        </dl>
        {banner && <p className="mt-4 text-[14px] text-ink-soft">{banner.text}</p>}
        {s.cancelAtPeriodEnd && (
          <Callout tone="aviso" className="mt-4" title="Assinatura cancelada">
            Você continua com o plano até {s.paidUntil ? formatDate(s.paidUntil) : "o fim do período pago"} e não será cobrado de novo. Para voltar, escolha um plano.
          </Callout>
        )}
      </Card>

      {isOwner && aberta && (
        <Card className="p-5 sm:p-6">
          <CardHeader
            icon={<CreditCard className="h-[18px] w-[18px]" strokeWidth={1.75} />}
            title={aberta.status === "overdue" ? "Cobrança em atraso" : "Cobrança em aberto"}
            actions={<PaymentBadge p={aberta} />}
          />
          <p className="mt-3 text-[15px] text-ink">
            {PLAN_LABEL[aberta.plan]} · {CYCLE_LABEL[aberta.billingCycle].toLowerCase()} · <span className="font-medium">{brl(aberta.amountCents)}</span> · vence em {formatDate(aberta.dueDate)}
          </p>
          <p className="t-caption mt-1 text-ink-soft">{paymentHint(aberta)}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {link && (
              <Button variant="primary" href={link} external icon={<ExternalLink className="h-4 w-4" strokeWidth={1.75} />} onClick={reconferir}>
                Pagar com Pix ou cartão
              </Button>
            )}
            <Button variant="secondary" loading={retry.isPending} onClick={() => void regularizar(aberta)}>
              {aberta.status === "overdue" ? "Regularizar" : "Gerar novo link"}
            </Button>
            <Button variant="ghost" onClick={reconferir}>
              Já paguei, conferir
            </Button>
          </div>
        </Card>
      )}

      {isOwner && billing.isError && (
        <Callout tone="aviso" title="Não deu para carregar as cobranças" action={<Button size="sm" variant="secondary" onClick={() => void billing.refetch()}>Tentar de novo</Button>}>
          {errorText(billing.error)}
        </Callout>
      )}

      {isOwner && pagamentos.length > 0 && (
        <Card className="overflow-hidden">
          <div className="p-5 sm:p-6">
            <CardHeader icon={<Receipt className="h-[18px] w-[18px]" strokeWidth={1.75} />} title="Histórico de pagamentos" subtitle="Cobranças do seu plano, da mais recente para a mais antiga." />
          </div>
          <TableShell minWidth={620}>
            <thead>
              <tr className="text-[13px] text-ink-soft">
                <Th>Vencimento</Th>
                <Th>Plano</Th>
                <Th>Forma</Th>
                <Th align="right">Valor</Th>
                <Th>Situação</Th>
              </tr>
            </thead>
            <tbody>
              {pagamentos.map((p) => (
                <tr key={p.id} className={trClass}>
                  <td className={tdClass}>{formatDate(p.dueDate)}</td>
                  <td className={tdClass}>
                    {PLAN_LABEL[p.plan]} <span className="text-ink-soft">· {CYCLE_LABEL[p.billingCycle].toLowerCase()}</span>
                  </td>
                  <td className={tdClass}>{p.billingType ? (BILLING_TYPE_LABEL[p.billingType] ?? "—") : p.kind === "manual" ? "Pix ou cartão" : "Cartão"}</td>
                  <td className={`${tdClass} text-right`}>{brl(p.amountCents)}</td>
                  <td className={tdClass}>
                    <PaymentBadge p={p} />
                    {p.paidOn && <span className="t-caption ml-2 text-ink-soft">pago em {formatDate(p.paidOn)}</span>}
                    {isOpen(p.status) && p.failureReason && <span className="t-caption block text-erro-ink">{p.failureReason}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableShell>
        </Card>
      )}

      {isOwner && s.billingMode && s.status === "active" && !s.cancelAtPeriodEnd && (
        <Card className="p-5 sm:p-6">
          <CardHeader title="Cancelar assinatura" subtitle="Você mantém o plano até o fim do período já pago. Seus dados ficam salvos e podem ser baixados." />
          <div className="mt-4">
            <Button variant="secondary" onClick={() => setConfirmaCancelar(true)}>
              Cancelar assinatura
            </Button>
          </div>
        </Card>
      )}

      {isOwner && (
        <Card className="p-5 sm:p-6">
          <CardHeader icon={<Download className="h-[18px] w-[18px]" strokeWidth={1.75} />} title="Seus dados" subtitle="Baixe uma planilha de cada parte. Fica sempre disponível, até com a conta só para consulta." />
          <div className="mt-5 flex flex-wrap gap-2">
            {EXPORT_KINDS.map((k) => (
              <Button key={k.value} variant="secondary" loading={baixando === k.value} onClick={() => void baixar(k.value)}>
                {k.label}
              </Button>
            ))}
          </div>
        </Card>
      )}

      {!isOwner && (
        <p className="t-caption text-ink-soft">
          Só o dono da empresa vê as cobranças e muda o plano. Dúvidas? <Link className="text-indigo underline" href="/suporte">Fale com o suporte</Link>.
        </p>
      )}

      <Modal
        open={confirmaCancelar}
        onClose={() => setConfirmaCancelar(false)}
        title="Cancelar a assinatura?"
        description={`Você continua com o plano ${PLAN_LABEL[s.plan]} até ${s.paidUntil ? formatDate(s.paidUntil) : "o fim do período pago"} e não será cobrado de novo. Depois disso a conta volta ao Essencial.`}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmaCancelar(false)} disabled={cancela.isPending}>
              Manter assinatura
            </Button>
            <Button variant="danger" loading={cancela.isPending} onClick={() => void cancelar()}>
              Cancelar assinatura
            </Button>
          </>
        }
      >
        <p className="text-[15px] text-ink-soft">Esta ação não devolve valores já pagos. Para voltar depois, é só escolher um plano de novo.</p>
      </Modal>
    </div>
  );
}

export default function SubscriptionPage() {
  return (
    <Suspense>
      <SubscriptionInner />
    </Suspense>
  );
}
