import { expect, test } from "@playwright/test";
import { unique } from "./helpers";

// Lacunas do relatório de segurança do login (plano T7). Falam direto com a API do Supabase Auth local
// (sem navegador) e com os cabeçalhos da página. Precisam de NEXT_PUBLIC_SUPABASE_URL e
// NEXT_PUBLIC_SUPABASE_ANON_KEY no ambiente (os mesmos do .env.local); sem a chave os testes de API são pulados.
const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
const headers = { apikey: ANON, "Content-Type": "application/json" };

async function entrarApi(request: import("@playwright/test").APIRequestContext, corpo: unknown) {
  const r = await request.post(`${SUPABASE}/auth/v1/token?grant_type=password`, { headers, data: corpo });
  const texto = await r.text();
  return { status: r.status(), texto };
}

test("a página /login responde com o CSP (travas sempre, política completa com nonce)", async ({ request }) => {
  const r = await request.get("/login");
  expect(r.status()).toBe(200);
  const aplicado = r.headers()["content-security-policy"] ?? "";
  const completo = process.env.CSP_MODO === "bloquear" ? aplicado : (r.headers()["content-security-policy-report-only"] ?? "");
  for (const trava of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"]) {
    expect(aplicado).toContain(trava);
  }
  expect(completo).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+'/);
  expect(completo).toContain("https://challenges.cloudflare.com");
  expect(completo).not.toMatch(/script-src[^;]*'unsafe-inline'/);
  // O nonce muda a cada requisição.
  const outro = await request.get("/login");
  const nonce = (h: string) => /'nonce-([^']+)'/.exec(h)?.[1];
  const h2 = process.env.CSP_MODO === "bloquear" ? (outro.headers()["content-security-policy"] ?? "") : (outro.headers()["content-security-policy-report-only"] ?? "");
  expect(nonce(h2)).not.toBe(nonce(completo));
});

test.describe("API de login do Supabase Auth", () => {
  test.skip(!ANON, "defina NEXT_PUBLIC_SUPABASE_ANON_KEY para rodar contra o Supabase local");

  test("senha vazia, só com espaços ou ausente: erro genérico e nada de sessão", async ({ request }) => {
    const email = unique();
    for (const corpo of [{ email, password: "" }, { email, password: "      " }, { email }]) {
      const { status, texto } = await entrarApi(request, corpo);
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(500);
      expect(texto).not.toContain("access_token");
      expect(texto).not.toMatch(/stack|at .*\(.*:\d+:\d+\)|panic|SQLSTATE/i);
    }
  });

  test("payloads de injeção no e-mail e na senha: 4xx, sem stack trace e sem entrar", async ({ request }) => {
    const payloads: unknown[] = [
      { email: "' OR 1=1 --", password: "' OR 1=1 --" },
      { email: `admin@teste.dev' --`, password: "x" },
      { email: { $ne: null }, password: { $ne: null } },
      { email: "a".repeat(10_000) + "@teste.dev", password: "b".repeat(10_000) },
    ];
    for (const corpo of payloads) {
      const { status, texto } = await entrarApi(request, corpo);
      expect(status, texto.slice(0, 200)).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(500);
      expect(texto).not.toContain("access_token");
      expect(texto).not.toMatch(/stack|at .*\(.*:\d+:\d+\)|panic|SQLSTATE|syntax error/i);
    }
  });

  test("a resposta não diferencia e-mail que não existe de senha errada", async ({ request }) => {
    const existente = unique();
    const cria = await request.post(`${SUPABASE}/auth/v1/signup`, { headers, data: { email: existente, password: "senha-boa-123" } });
    expect(cria.status()).toBeLessThan(500);
    const errada = await entrarApi(request, { email: existente, password: "senha-errada-999" });
    const inexistente = await entrarApi(request, { email: unique("naoexiste"), password: "senha-errada-999" });
    expect(errada.status).toBe(inexistente.status);
    expect(JSON.parse(errada.texto)).toEqual(JSON.parse(inexistente.texto));
  });

  // Só vale com o captcha ligado no Auth local: em supabase/config.jsonc, [auth.captcha] enabled = true,
  // provider = "turnstile" e secret = a chave de teste "2x0000000000000000000000000000000AA" (sempre falha).
  test("com o captcha ligado, login sem captchaToken é recusado", async ({ request }) => {
    test.skip(process.env.E2E_CAPTCHA_ON !== "1", "ligue o captcha no Auth local e use E2E_CAPTCHA_ON=1");
    const { status, texto } = await entrarApi(request, { email: unique(), password: "senha-boa-123" });
    expect(status).toBeGreaterThanOrEqual(400);
    expect(texto).toMatch(/captcha/i);
  });
});
