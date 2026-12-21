"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mail } from "lucide-react";
import { toast } from "sonner";
import { parseAuthLink } from "@evo/core";
import { Captcha, useCaptcha } from "@/components/features/auth/Captcha";
import { ConfirmEmailStep } from "@/components/features/auth/ConfirmEmailStep";
import { ShellLink, useAuthShell } from "@/components/features/auth/AuthShell";
import { resetOnboarding } from "@/components/features/auth/onboarding";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { AuthError, useAuth, type EmailLinkType } from "@/lib/store/auth";

type Estado = "carregando" | "erro" | "codigo" | "ok";

const TIPOS: EmailLinkType[] = ["signup", "email_change"];

/** Destino do botão "Confirmar e-mail" da mensagem: confere o link (token_hash) e já entra com a conta. */
export default function ConfirmarPage() {
  const { finish } = useAuthShell();
  const verifyEmailLink = useAuth((s) => s.verifyEmailLink);
  const resendConfirmation = useAuth((s) => s.resendConfirmation);
  const [estado, setEstado] = useState<Estado>("carregando");
  const [mensagem, setMensagem] = useState("");
  const [email, setEmail] = useState("");
  const [emailErro, setEmailErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const cap = useCaptcha();
  // O link só vale uma vez: no modo estrito do React o efeito roda duas vezes, e a 2ª tentativa daria "link usado".
  const tentou = useRef(false);

  useEffect(() => {
    if (tentou.current) return;
    tentou.current = true;
    const link = parseAuthLink(window.location.href);
    const tipo = link?.type as EmailLinkType | null | undefined;
    if (!link?.tokenHash || !tipo || !TIPOS.includes(tipo)) {
      setMensagem(link?.error ? "Esse link venceu ou já foi usado." : "Esse link está incompleto. Abra de novo o botão da mensagem ou use o código.");
      setEstado("erro");
      return;
    }
    verifyEmailLink(link.tokenHash, tipo)
      .then(() => {
        if (tipo === "signup") resetOnboarding();
        toast.success(tipo === "signup" ? "E-mail confirmado. Bora organizar o negócio." : "E-mail confirmado.");
        // No celular, a pessoa pode ter se cadastrado no app: oferece voltar para ele (link evo://, aberto por um toque).
        if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) setEstado("ok");
        else finish("/");
      })
      .catch((e) => {
        setMensagem(e instanceof AuthError ? e.message : "Não deu para confirmar agora. Tente de novo em instantes.");
        setEstado("erro");
      });
  }, [verifyEmailLink, finish]);

  const pedirOutro = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setEmailErro("Digite um e-mail válido, ex.: voce@email.com");
    const aviso = cap.exigir();
    if (aviso) return setEmailErro(aviso);
    setEmailErro("");
    setEnviando(true);
    try {
      await resendConfirmation(email, cap.token);
      setEstado("codigo");
    } catch (err) {
      setEmailErro(err instanceof AuthError ? err.message : "Não deu para enviar agora. Tente de novo em instantes.");
    } finally {
      setEnviando(false);
      cap.reiniciar();
    }
  };

  if (estado === "carregando") {
    return (
      <div role="status" className="flex items-center gap-3 text-[15px] leading-6 text-lav-clara">
        <Loader2 className="h-5 w-5 animate-spin text-lav-deco" aria-hidden />
        Confirmando seu e-mail…
      </div>
    );
  }

  if (estado === "ok") {
    return (
      <div className="space-y-5">
        <p role="status" className="text-[15px] leading-6 text-lav-clara">
          E-mail confirmado. Agora é só entrar com a sua senha.
        </p>
        <a href="evo://entrar" className="relative inline-flex h-12 w-full items-center justify-center rounded-ctl bg-coral px-6 t-btn text-ink hover:bg-coral-hover active:bg-coral-press">
          Abrir o app
        </a>
        <Button type="button" variant="secondary" size="lg" className="w-full" onClick={() => finish("/")}>
          Continuar no navegador
        </Button>
      </div>
    );
  }

  if (estado === "codigo") {
    return (
      <ConfirmEmailStep
        email={email.trim().toLowerCase()}
        onVerified={() => {
          resetOnboarding();
          toast.success("E-mail confirmado. Bora organizar o negócio.");
          finish("/");
        }}
        onChangeEmail={() => setEstado("erro")}
      />
    );
  }

  return (
    <div className="space-y-5">
      <p role="alert" className="rounded-ctl border border-erro/40 bg-erro/10 px-3.5 py-2.5 text-[14px] leading-5 text-lav-clara">
        {mensagem || "Link vencido ou já usado."} Peça outro código e digite aqui.
      </p>
      <form onSubmit={pedirOutro} className="space-y-4" noValidate>
        <Field label="Seu e-mail" htmlFor="email" error={emailErro}>
          <Input id="email" type="email" autoComplete="email" placeholder="voce@email.com" leading={<Mail className="h-4 w-4" strokeWidth={1.75} />} invalid={!!emailErro} value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Captcha ref={cap.ref} onToken={cap.onToken} />
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={enviando}>
          Mandar outro código
        </Button>
      </form>
      <ShellLink href="/login" className="inline-block font-medium text-lav-deco underline-offset-4 hover:underline">
        Voltar para o login
      </ShellLink>
    </div>
  );
}
