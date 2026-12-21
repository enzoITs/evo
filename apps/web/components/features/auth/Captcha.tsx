"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { MSG_CAPTCHA_FALHOU, MSG_CAPTCHA_OBRIGATORIO } from "@evo/core";

/** Chave pública do widget Cloudflare Turnstile (ADR 0038). Vazia = captcha desligado (ambiente local sem chave). */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
export const captchaAtivo = TURNSTILE_SITE_KEY !== "";

interface TurnstileApi {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  remove: (id?: string) => void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let carregando: Promise<TurnstileApi> | null = null;

function carregarScript(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  carregando ??= new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT_SRC;
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile")));
    s.onerror = () => {
      carregando = null;
      reject(new Error("turnstile"));
    };
    document.head.appendChild(s);
  });
  return carregando;
}

export interface CaptchaHandle {
  /** Pede um token novo: o token vale uma vez só, então chame depois de cada tentativa. */
  reset: () => void;
}

interface Props {
  /** Recebe o token quando o desafio passa, e null quando ele vence ou falha. */
  onToken: (token: string | null) => void;
  /** "dark" nas telas de entrada (card escuro); "auto" segue o sistema. */
  theme?: "dark" | "light" | "auto";
  className?: string;
}

/** Widget Turnstile (modo Managed: quase nunca mostra desafio). Não desenha nada se não houver chave. */
export const Captcha = forwardRef<CaptchaHandle, Props>(function Captcha({ onToken, theme = "dark", className }, ref) {
  const box = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [erro, setErro] = useState(false);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  const reset = useCallback(() => {
    onTokenRef.current(null);
    if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
  }, []);
  useImperativeHandle(ref, () => ({ reset }), [reset]);

  useEffect(() => {
    if (!captchaAtivo || !box.current) return;
    let cancelado = false;
    carregarScript()
      .then((api) => {
        if (cancelado || !box.current) return;
        widgetId.current = api.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme,
          language: "pt-br",
          callback: (t: string) => {
            setErro(false);
            onTokenRef.current(t);
          },
          "expired-callback": () => onTokenRef.current(null),
          "timeout-callback": () => onTokenRef.current(null),
          "error-callback": () => {
            setErro(true);
            onTokenRef.current(null);
          },
        });
      })
      .catch(() => setErro(true));
    return () => {
      cancelado = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [theme]);

  if (!captchaAtivo) return null;
  return (
    <div className={className}>
      <div ref={box} data-testid="captcha" className="min-h-[65px]" />
      {erro && (
        <p role="alert" className="mt-2 text-[13px] leading-5 text-lav-clara">
          {MSG_CAPTCHA_FALHOU}
        </p>
      )}
    </div>
  );
});

/** Estado do captcha de uma tela: token atual, aviso e reinício depois de cada tentativa. */
export function useCaptcha() {
  const [token, setToken] = useState<string | null>(null);
  const ref = useRef<CaptchaHandle>(null);
  return {
    ref,
    token: token ?? undefined,
    onToken: setToken,
    /** true se pode seguir; senão devolve o aviso em português. */
    exigir: (): string | null => (captchaAtivo && !token ? MSG_CAPTCHA_OBRIGATORIO : null),
    reiniciar: () => ref.current?.reset(),
  };
}
