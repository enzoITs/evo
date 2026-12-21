"use client";

import { Captcha, captchaAtivo } from "@/components/features/auth/Captcha";

declare global {
  interface Window {
    ReactNativeWebView?: { postMessage: (m: string) => void };
  }
}

/**
 * Página mínima do Turnstile para o app (ADR 0038): o app abre esta tela numa WebView e recebe o token por
 * `postMessage`. Mensagens: `{ tipo: "token", token }`, `{ tipo: "expirou" }` e `{ tipo: "pronto" }`.
 */
export default function CaptchaPage() {
  const enviar = (m: Record<string, unknown>) => window.ReactNativeWebView?.postMessage(JSON.stringify(m));
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0A0B1E] p-2">
      {captchaAtivo ? (
        <Captcha
          theme="dark"
          onToken={(token) => enviar(token ? { tipo: "token", token } : { tipo: "expirou" })}
        />
      ) : (
        <p className="text-sm text-white">Captcha desligado neste ambiente.</p>
      )}
    </main>
  );
}
