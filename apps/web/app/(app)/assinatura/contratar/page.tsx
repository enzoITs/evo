"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CreditCard, Link2, Lock, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import {
  CYCLE_LABEL,
  PAID_PLANS,
  autoCheckoutSchema,
  cardExpired,
  cycleDiscountPercent,
  manualCheckoutSchema,
  perMonthCents,
  type BillingCycle,
  type BillingMode,
  type PaidPlanId,
} from "@evo/core";
import { useChangePlan, useSubscription, useStartAutoSubscription, useStartManualPayment } from "@evo/data";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Callout, Card, CardHeader, PageHeader, PageSkeleton, SectionTag } from "@/components/ui/primitives";
import { LoadError, errorText } from "@/components/ui/LoadError";
import { brl, cn, maskCEP, maskDocument, maskPhone, onlyDigits } from "@/lib/format";
import { useAuth } from "@/lib/store/auth";

const CYCLES: BillingCycle[] = ["monthly", "semiannual", "yearly"];

const maskCard = (v: string) =>
  onlyDigits(v)
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, "$1 ");

interface Form {
  mode: BillingMode;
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

/** Contratar ou trocar de plano: ciclo, forma de pagamento (automática no cartão ou manual) e dados. */
function CheckoutInner() {
  const router = useRouter();
  const params = useSearchParams();
  const session = useAuth((s) => s.session);
  const { data: sub, isLoading, isError, error, refetch } = useSubscription();
  const auto = useStartAutoSubscription();
  const manual = useStartManualPayment();
  const change = useChangePlan();

  const planParam = params.get("plano");
  const plan: PaidPlanId = PAID_PLANS.some((p) => p.id === planParam) ? (planParam as PaidPlanId) : "pro";
  const cycleParam = params.get("ciclo");
  const [cycle, setCycle] = useState<BillingCycle>(CYCLES.includes(cycleParam as BillingCycle) ? (cycleParam as BillingCycle) : "monthly");
  const [f, setF] = useState<Form>({
    mode: "auto",
    cpfCnpj: "",
    holderName: "",
    number: "",
    expiryMonth: "",
    expiryYear: "",
    ccv: "",
    name: "",
    email: session?.email ?? "",
    postalCode: "",
    addressNumber: "",
    phone: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState("");

  const info = PAID_PLANS.find((p) => p.id === plan)!;
  // Já tem cartão automático em dia: aqui só se agenda a troca (vale no próximo ciclo).
  const trocar = !!sub && sub.billingMode === "auto" && (sub.status === "active" || sub.state === "active") && !sub.cancelAtPeriodEnd && sub.hasAsaasCustomer;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    setErrors((p) => ({ ...p, [k]: "" }));
    setFormError("");
  };

  const busy = auto.isPending || manual.isPending || change.isPending;
  const total = info.priceCents[cycle];
  const permonth = perMonthCents(total, cycle);

  if (isLoading) return <PageSkeleton />;
  if (isError || !sub) return <LoadError message={errorText(error)} onRetry={() => void refetch()} />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    try {
      if (trocar) {
        await change.mutateAsync({ plan, cycle });
        toast.success("Troca agendada", { description: "Vale a partir da próxima cobrança, sem rateio." });
        router.push("/assinatura");
        return;
      }
      if (f.mode === "manual") {
        const r = manualCheckoutSchema.safeParse({ plan, cycle, mode: "manual", cpfCnpj: f.cpfCnpj });
        if (!r.success) {
          setErrors({ cpfCnpj: r.error.issues[0]?.message ?? "CPF ou CNPJ inválido." });
          return;
        }
        await manual.mutateAsync({ plan, cycle, cpfCnpj: f.cpfCnpj });
        toast.success("Cobrança criada", { description: "Pague pelo link do Asaas, com Pix ou cartão." });
        router.push("/assinatura?pago=link");
        return;
      }
      const r = autoCheckoutSchema.safeParse({
        plan,
        cycle,
        mode: "auto",
        cpfCnpj: f.cpfCnpj,
        card: { holderName: f.holderName, number: f.number, expiryMonth: f.expiryMonth, expiryYear: f.expiryYear, ccv: f.ccv },
        holder: { name: f.name, email: f.email, cpfCnpj: f.cpfCnpj, postalCode: f.postalCode, addressNumber: f.addressNumber, phone: f.phone },
      });
      if (!r.success) {
        const next: Record<string, string> = {};
        for (const i of r.error.issues) {
          const path = i.path.filter((p) => p !== "holder" && p !== "card").join(".") || String(i.path[0]);
          next[path] ??= i.message;
        }
        setErrors(next);
        return;
      }
      if (cardExpired(f.expiryMonth, f.expiryYear)) {
        setErrors({ expiryMonth: "Esse cartão está vencido." });
        return;
      }
      await auto.mutateAsync(r.data);
      toast.success("Cartão recebido", { description: "Estamos confirmando o pagamento." });
      router.push("/assinatura?pago=auto");
    } catch (err) {
      setFormError(errorText(err));
    }
  };

  const label = trocar ? "Agendar a troca" : f.mode === "auto" ? `Assinar por ${brl(total)}` : "Gerar link de pagamento";

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="mx-auto max-w-[760px] space-y-5">
      <PageHeader tag={<SectionTag>Assinatura</SectionTag>} first={trocar ? "Trocar de plano." : "Contratar o"} second={trocar ? "Vale no próximo ciclo." : `Plano ${info.name}.`} />

      <Card className="p-5 sm:p-6">
        <CardHeader title="Ciclo de pagamento" subtitle="Quanto mais meses de uma vez, menos você paga por mês." />
        <div role="radiogroup" aria-label="Ciclo de pagamento" className="mt-4 grid gap-3 sm:grid-cols-3">
          {CYCLES.map((c) => {
            const on = c === cycle;
            const off = cycleDiscountPercent(plan, c);
            return (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setCycle(c)}
                className={cn(
                  "min-h-[88px] rounded-[14px] border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo",
                  on ? "border-indigo bg-[#F0F3FF]" : "border-[var(--line-light)] bg-white hover:border-[var(--line-light-hover)]",
                )}
              >
                <span className="flex items-center justify-between gap-2 text-[14px] font-medium text-ink">
                  {CYCLE_LABEL[c]}
                  {off > 0 && <span className="rounded-full bg-sucesso/20 px-2 py-0.5 text-[12px] font-semibold text-sucesso-ink">{String(off).replace(".", ",")}% menos</span>}
                </span>
                <span className="t-data mt-1 block text-[20px] text-ink">{brl(info.priceCents[c])}</span>
                <span className="t-caption block text-ink-soft">{brl(perMonthCents(info.priceCents[c], c))} por mês</span>
              </button>
            );
          })}
        </div>
      </Card>

      {trocar ? (
        <Callout tone="info" title="Sua assinatura automática continua.">
          A troca para o {info.name} ({CYCLE_LABEL[cycle].toLowerCase()}) vale a partir da próxima cobrança. Até lá você segue no plano atual e não paga nada a mais.
        </Callout>
      ) : (
        <>
          <Card className="p-5 sm:p-6">
            <CardHeader title="Como você quer pagar?" />
            <div role="radiogroup" aria-label="Forma de pagamento" className="mt-4 grid gap-3 sm:grid-cols-2">
              {(
                [
                  { v: "auto", icon: CreditCard, title: "Automático no cartão", text: "Cobramos o cartão sozinho a cada ciclo. Cancele quando quiser." },
                  { v: "manual", icon: Link2, title: "Manual: Pix ou cartão", text: "A cada vencimento você paga por um link do Asaas, sem guardar cartão." },
                ] as const
              ).map(({ v, icon: Icon, title, text }) => {
                const on = f.mode === v;
                return (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => set("mode", v)}
                    className={cn(
                      "min-h-[96px] rounded-[14px] border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo",
                      on ? "border-indigo bg-[#F0F3FF]" : "border-[var(--line-light)] bg-white hover:border-[var(--line-light-hover)]",
                    )}
                  >
                    <span className="flex items-center gap-2 text-[15px] font-medium text-ink">
                      <Icon className="h-[18px] w-[18px] text-indigo" strokeWidth={1.75} aria-hidden />
                      {title}
                    </span>
                    <span className="t-caption mt-1 block text-ink-soft">{text}</span>
                  </button>
                );
              })}
            </div>
          </Card>

          {f.mode === "manual" ? (
            <Card className="p-5 sm:p-6">
              <CardHeader title="Quem paga" subtitle="O Asaas pede o CPF ou CNPJ para emitir a cobrança." />
              <Field className="mt-4" label="CPF ou CNPJ" htmlFor="cpf" error={errors.cpfCnpj}>
                <Input id="cpf" inputMode="numeric" autoComplete="off" value={f.cpfCnpj} onChange={(e) => set("cpfCnpj", maskDocument(e.target.value))} invalid={!!errors.cpfCnpj} placeholder="000.000.000-00" />
              </Field>
            </Card>
          ) : (
            <>
              <Card className="p-5 sm:p-6">
                <CardHeader icon={<CreditCard className="h-[18px] w-[18px]" strokeWidth={1.75} />} title="Cartão de crédito" subtitle="Os dados vão direto ao Asaas e não ficam guardados no Evo." />
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field className="sm:col-span-2" label="Nome como está no cartão" htmlFor="holderName" error={errors.holderName}>
                    <Input id="holderName" autoComplete="cc-name" value={f.holderName} onChange={(e) => set("holderName", e.target.value.toUpperCase())} invalid={!!errors.holderName} />
                  </Field>
                  <Field className="sm:col-span-2" label="Número do cartão" htmlFor="number" error={errors.number}>
                    <Input id="number" inputMode="numeric" autoComplete="cc-number" value={f.number} onChange={(e) => set("number", maskCard(e.target.value))} invalid={!!errors.number} placeholder="0000 0000 0000 0000" />
                  </Field>
                  <Field label="Mês de validade" htmlFor="expiryMonth" error={errors.expiryMonth}>
                    <Input id="expiryMonth" inputMode="numeric" autoComplete="cc-exp-month" maxLength={2} value={f.expiryMonth} onChange={(e) => set("expiryMonth", onlyDigits(e.target.value))} invalid={!!errors.expiryMonth} placeholder="MM" />
                  </Field>
                  <Field label="Ano de validade" htmlFor="expiryYear" error={errors.expiryYear}>
                    <Input id="expiryYear" inputMode="numeric" autoComplete="cc-exp-year" maxLength={4} value={f.expiryYear} onChange={(e) => set("expiryYear", onlyDigits(e.target.value))} invalid={!!errors.expiryYear} placeholder="AAAA" />
                  </Field>
                  <Field label="Código de segurança" htmlFor="ccv" error={errors.ccv}>
                    <Input id="ccv" inputMode="numeric" autoComplete="cc-csc" maxLength={4} value={f.ccv} onChange={(e) => set("ccv", onlyDigits(e.target.value))} invalid={!!errors.ccv} placeholder="123" />
                  </Field>
                </div>
              </Card>
              <Card className="p-5 sm:p-6">
                <CardHeader title="Titular do cartão" subtitle="Exigido pelo Asaas para aprovar o pagamento." />
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field className="sm:col-span-2" label="Nome completo" htmlFor="name" error={errors.name}>
                    <Input id="name" autoComplete="name" value={f.name} onChange={(e) => set("name", e.target.value)} invalid={!!errors.name} />
                  </Field>
                  <Field label="E-mail" htmlFor="email" error={errors.email}>
                    <Input id="email" type="email" autoComplete="email" value={f.email} onChange={(e) => set("email", e.target.value)} invalid={!!errors.email} />
                  </Field>
                  <Field label="CPF ou CNPJ" htmlFor="cpf" error={errors.cpfCnpj}>
                    <Input id="cpf" inputMode="numeric" autoComplete="off" value={f.cpfCnpj} onChange={(e) => set("cpfCnpj", maskDocument(e.target.value))} invalid={!!errors.cpfCnpj} />
                  </Field>
                  <Field label="CEP" htmlFor="postalCode" error={errors.postalCode}>
                    <Input id="postalCode" inputMode="numeric" autoComplete="postal-code" value={f.postalCode} onChange={(e) => set("postalCode", maskCEP(e.target.value))} invalid={!!errors.postalCode} placeholder="00000-000" />
                  </Field>
                  <Field label="Número do endereço" htmlFor="addressNumber" error={errors.addressNumber}>
                    <Input id="addressNumber" autoComplete="off" value={f.addressNumber} onChange={(e) => set("addressNumber", e.target.value)} invalid={!!errors.addressNumber} />
                  </Field>
                  <Field className="sm:col-span-2" label="Telefone com DDD" htmlFor="phone" error={errors.phone}>
                    <Input id="phone" inputMode="tel" autoComplete="tel" value={f.phone} onChange={(e) => set("phone", maskPhone(e.target.value))} invalid={!!errors.phone} placeholder="(00) 00000-0000" />
                  </Field>
                </div>
              </Card>
            </>
          )}
        </>
      )}

      <Card className="p-5 sm:p-6">
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[15px]">
          <dt className="text-ink-soft">Plano</dt>
          <dd className="text-right font-medium text-ink">{info.name}</dd>
          <dt className="text-ink-soft">Ciclo</dt>
          <dd className="text-right">{CYCLE_LABEL[cycle]}</dd>
          <dt className="text-ink-soft">Por mês</dt>
          <dd className="text-right">{brl(permonth)}</dd>
          <dt className="font-medium text-ink">{trocar ? "Valor a cada cobrança" : "Total agora"}</dt>
          <dd className="t-data text-right text-[20px] text-ink">{brl(total)}</dd>
        </dl>
        {sub.state === "trial" && !trocar && <p className="t-caption mt-3 text-ink-soft">Seu teste grátis continua até o fim do prazo: a primeira cobrança só vence depois dele.</p>}
        <p className="t-caption mt-3 flex items-start gap-1.5 text-ink-soft">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />O valor vem do plano escolhido, não pode ser alterado por esta tela. O pagamento é processado pelo Asaas.
        </p>
        {formError && (
          <Callout tone="erro" className="mt-4">
            {formError}
          </Callout>
        )}
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={() => router.push("/planos")} disabled={busy}>
            Voltar
          </Button>
          <Button type="submit" variant="primary" loading={busy} icon={<Lock className="h-4 w-4" strokeWidth={1.75} />}>
            {label}
          </Button>
        </div>
      </Card>
    </form>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense>
      <CheckoutInner />
    </Suspense>
  );
}
