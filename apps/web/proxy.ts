import { NextResponse, type NextRequest } from "next/server";

/**
 * CSP por requisição, com nonce (ADR 0038, T6). A sessão da web fica no localStorage, então o CSP é a defesa
 * contra XSS: só roda script do próprio Evo, com o nonce da requisição, e o Turnstile da Cloudflare.
 *
 * Duas etapas: com `CSP_MODO=bloquear` a política vale (bloqueia); sem ela vai como `Report-Only` (só avisa no
 * console), para navegar por todos os módulos em preview antes de bloquear. As travas de baixo risco
 * (`frame-ancestors`, `object-src`, `base-uri`, `form-action`) valem sempre.
 */
function origem(url: string | undefined): string {
  try {
    return url ? new URL(url).origin : "";
  } catch {
    return "";
  }
}

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const supabase = origem(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const supabaseWs = supabase.replace(/^http/, "ws");
  const turnstile = "https://challenges.cloudflare.com";

  const politica = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' ${turnstile}${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${supabase}`.trim(),
    "font-src 'self' data:",
    `connect-src 'self' ${supabase} ${supabaseWs} ${turnstile} https://viacep.com.br${dev ? " ws://localhost:* http://localhost:*" : ""}`.replace(/\s+/g, " "),
    `frame-src ${turnstile}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join("; ");
  const travas = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'";
  const bloquear = process.env.CSP_MODO === "bloquear";

  // O Next lê o nonce deste cabeçalho da requisição para marcar os scripts dele.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", `${politica}; ${travas}`);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", bloquear ? `${politica}; ${travas}` : travas);
  if (!bloquear) response.headers.set("Content-Security-Policy-Report-Only", politica);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|vendor|brand|exemplos).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
