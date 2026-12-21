"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion } from "framer-motion";
import { Check, MailCheck } from "lucide-react";
import { toast } from "sonner";
import { REENVIO_CODIGO_SEGUNDOS, verifyCodeSchema, type VerifyCodeValues } from "@evo/core";
import { Captcha, useCaptcha } from "@/components/features/auth/Captcha";
import { fieldItem, fieldStagger } from "@/components/features/auth/AuthShell";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { AuthError, useAuth, type Session } from "@/lib/store/auth";

interface Props {
  email: string;
  /** Segundos até liberar "Reenviar código": 60 logo depois do cadastro, 0 quando a pessoa chega pelo login. */
  initialCooldown?: number;
  /** Chamado com a conta já logada, depois do código certo. */
  onVerified: (session: Session) => void;
  /** Volta para o formulário para corrigir o e-mail. */
  onChangeEmail: () => void;
}

/** Passo "Confirme seu e-mail": campo do código de 6 dígitos, reenvio com contador e troca de e-mail. */
export function ConfirmEmailStep({ email, initialCooldown = REENVIO_CODIGO_SEGUNDOS, onVerified, onChangeEmail }: Props) {
  const verifySignupCode = useAuth((s) => s.verifySignupCode);
  const resendConfirmation = useAuth((s) => s.resendConfirmation);
  const [formError, setFormError] = useState("");
  const [cooldown, setCooldown] = useState(initialCooldown);
  const [resending, setResending] = useState(false);
  const [done, setDone] = useState(false);
  const cap = useCaptcha();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<VerifyCodeValues>({ resolver: zodResolver(verifyCodeSchema), defaultValues: { code: "" } });

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const onSubmit = async (v: VerifyCodeValues) => {
    setFormError("");
    try {
      const session = await verifySignupCode(email, v.code);
      setDone(true);
      onVerified(session);
    } catch (e) {
      setFormError(e instanceof AuthError ? e.message : "Não deu para confirmar agora. Tente de novo em instantes.");
    }
  };

  const resend = async () => {
    const aviso = cap.exigir();
    if (aviso) return setFormError(aviso);
    setFormError("");
    setResending(true);
    try {
      await resendConfirmation(email, cap.token);
      setCooldown(REENVIO_CODIGO_SEGUNDOS);
      toast.success("Mandamos outro código para o seu e-mail.");
    } catch (e) {
      setCooldown(REENVIO_CODIGO_SEGUNDOS);
      setFormError(e instanceof AuthError ? e.message : "Não deu para reenviar agora. Tente de novo em instantes.");
    } finally {
      setResending(false);
      cap.reiniciar();
    }
  };

  return (
    <motion.form variants={fieldStagger} initial="hidden" animate="show" onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate aria-labelledby="confirmar-titulo">
      <motion.div variants={fieldItem} className="flex items-start gap-3 rounded-ctl border border-info/25 bg-info/[0.07] px-3.5 py-3">
        <MailCheck className="mt-0.5 h-5 w-5 shrink-0 text-info" strokeWidth={1.75} aria-hidden />
        <div>
          <p id="confirmar-titulo" className="text-[15px] font-medium leading-6 text-lav-clara">
            Confirme seu e-mail
          </p>
          <p className="text-[14px] leading-5 text-lav-suave">
            Enviamos um código de 6 números para <strong className="break-all font-medium text-lav-clara">{email}</strong>. Digite abaixo ou toque no botão da mensagem. Se não achar, olhe o spam.
          </p>
        </div>
      </motion.div>

      <motion.div variants={fieldItem}>
        <Field label="Código" htmlFor="codigo" error={errors.code?.message}>
          <Input
            id="codigo"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            maxLength={9}
            placeholder="000000"
            className="text-center text-[22px] font-medium tracking-[0.4em]"
            invalid={!!errors.code}
            {...register("code")}
          />
        </Field>
      </motion.div>

      {formError && (
        <motion.p role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="animate-shake rounded-ctl border border-erro/40 bg-erro/10 px-3.5 py-2.5 text-[14px] leading-5 text-lav-clara">
          {formError}
        </motion.p>
      )}

      <motion.div variants={fieldItem}>
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={isSubmitting && !done} icon={done ? <Check className="h-5 w-5" strokeWidth={2.25} /> : undefined}>
          {done ? "E-mail confirmado" : isSubmitting ? "Confirmando…" : "Confirmar e-mail"}
        </Button>
      </motion.div>

      <Captcha ref={cap.ref} onToken={cap.onToken} />

      <motion.div variants={fieldItem} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[14px]">
        <button
          type="button"
          onClick={resend}
          disabled={cooldown > 0 || resending}
          className="min-h-[44px] text-lav-deco underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:text-lav-suave/60 disabled:no-underline"
        >
          {cooldown > 0 ? `Reenviar código em ${cooldown} s` : resending ? "Reenviando…" : "Reenviar código"}
        </button>
        <button type="button" onClick={onChangeEmail} className="min-h-[44px] text-lav-deco underline-offset-4 hover:underline">
          Trocar e-mail
        </button>
      </motion.div>
    </motion.form>
  );
}
