# Relatório — Segurança do login

Data: 21/12/2026. Plano: [plano-seguranca-login.md](plano-seguranca-login.md). Decisões técnicas: [ADR 0038](decisoes/0038-captcha-turnstile-no-login.md).

## O que foi entregue (no código)
| Tarefa | Entrega | Onde |
|---|---|---|
| T1 (código) | ADR 0006 com as Redirect URLs certas (sem `https://*.vercel.app/**`) e `sign_in_sign_ups: 15` no `config.jsonc` | `docs/decisoes/0006-auth-supabase.md`, `supabase/config.jsonc` |
| T2 | Captcha Turnstile na web: Entrar, Cadastro, Esqueci a senha, reenvio de código e troca de senha. `captchaToken` em `signInWithPassword`, `signUp`, `resetPasswordForEmail` e `resend`. Sem `NEXT_PUBLIC_TURNSTILE_SITE_KEY` o widget não aparece | `apps/web/components/features/auth/Captcha.tsx`, `apps/web/lib/store/auth.ts`, telas de auth e `ProfileForm` |
| T3 | Captcha no app por `WebView` (`react-native-webview`) que abre `/captcha` da web e devolve o token por `postMessage`. Mesmas telas da web | `apps/mobile/src/ui/casca/Captcha.tsx`, `apps/web/app/captcha/page.tsx`, `packages/data/src/auth.tsx` |
| T5 | Fundo animado hospedado no Evo (Three.js r128, MIT). Saíram Tailwind Play CDN, Iconify, GSAP, ScrollTrigger e Google Fonts (não eram usados pelo fundo) | `apps/web/components/ui/fluid-field.tsx`, `apps/web/public/vendor/` |
| T6 | CSP com nonce por requisição (`proxy.ts`). Travas (`frame-ancestors`, `object-src`, `base-uri`, `form-action`) sempre; política completa em Report-Only até `CSP_MODO=bloquear` | `apps/web/proxy.ts`, `apps/web/app/layout.tsx` |
| T7 | Testes: cabeçalhos do `/login`; API com senha vazia, só espaços, sem senha, injeção e 10.000 caracteres; resposta igual para e-mail inexistente e senha errada; captcha ligado sem token | `apps/web/e2e/seguranca-login.spec.ts` |
| T8 | Migration que tira o `execute` de `anon` e `public` em `subscription_state(uuid)`, com teste pgTAP | `supabase/migrations/20261221000100_subscription_state_sem_anon.sql`, `supabase/tests/subscription_state_anon_test.sql` |

Mensagens em português: "Confirme que você não é um robô." e "Não foi possível verificar. Recarregue a página." (`packages/core/src/auth.ts`, com teste).

## O que ainda depende do dono do produto (nada disso foi feito por mim)
1. **T1, painel do Supabase:** remover `https://*.vercel.app/**` das Redirect URLs (deixar `https://app.evosistema.com.br/**`, `https://evo-*-ch-ina.vercel.app/**` e `evo://**`, Site URL `https://app.evosistema.com.br`); ligar "Prevent use of leaked passwords" (anotar se pedir plano pago); baixar "sign-ups and sign-ins" para 15 a cada 5 min.
2. **Cloudflare:** criar o widget Turnstile (modo Managed; domínios `app.evosistema.com.br`, previews e `localhost`).
3. **Vercel:** `NEXT_PUBLIC_TURNSTILE_SITE_KEY`; no app (EAS): `EXPO_PUBLIC_TURNSTILE_SITE_KEY` e `EXPO_PUBLIC_WEB_URL`.
4. **T3, build do app:** a `react-native-webview` é módulo nativo, então precisa de **novo build EAS** (não dá para entregar por atualização OTA). Gerar o preview e testar em celular pequeno. Não gerei o build.
5. **T4, ordem de ativação:** (a) publicar a web; (b) publicar o build do app e esperar chegar aos usuários; (c) só então ligar o captcha em Attack Protection com a chave secreta (a secreta só no painel do Supabase); (d) repetir o teste do relatório original. Builds antigos do app param de entrar quando o captcha liga.
6. **Aplicar a migration da T8** na produção (`supabase db push`) depois de revisar.
7. **T6, ligar o bloqueio:** abrir um preview, navegar por todos os módulos e pelas páginas `/r`, `/o`, `/recibo`, `/site` com o console aberto; sem avisos, definir `CSP_MODO=bloquear` na Vercel.

## Como testar
**Web (com captcha de teste):** `NEXT_PUBLIC_TURNSTILE_SITE_KEY=1x00000000000000000000AA` (sempre passa) ou `2x00000000000000000000AB` (sempre falha) no `.env.local`; abrir `/login` e conferir o widget, o aviso ao enviar sem token e o novo token depois de cada erro. Sem a chave: tudo como antes.
**App:** com as duas variáveis `EXPO_PUBLIC_*` preenchidas e o build novo, as telas Entrar, Cadastro, Recuperar, reenvio de código e Trocar senha mostram a verificação; alvos de toque de 44 px; sem rede, aparece "Não foi possível verificar. Recarregue a página."
**Playwright:** `pnpm --filter ./apps/web exec playwright test e2e/seguranca-login.spec.ts` (o teste de cabeçalhos roda sem Supabase; os de API pedem o Supabase local e `NEXT_PUBLIC_SUPABASE_ANON_KEY`; o do captcha pede `E2E_CAPTCHA_ON=1`).
**pgTAP:** `supabase test db`.

## O que verifiquei e o que não
- Verificado aqui: `tsc` da web, do app e de `@evo/data`; Vitest do core (264 testes, com os novos); lint do app; o teste de cabeçalhos do Playwright; em `localhost` com o CSP bloqueando, `/login` hidrata, o widget Turnstile (chave de teste) passa e não há violação no console.
- **Não verificado** (sem Docker/Supabase local nesta máquina e sem preview público): testes de API do Playwright, pgTAP, login de ponta a ponta com captcha ligado, WebView no celular e o fundo animado **dentro do `iframe`** em `localhost` (o navegador barra requisição de `iframe` sandbox para `localhost`; o mesmo shader roda normalmente fora do `iframe`). Conferir o fundo no preview público.
- `pnpm install` mexeu no `pnpm-lock.yaml` (Three.js e WebView) e o lint da web segue com os avisos de hooks que já existiam (regra de aviso, ADR).

## Riscos aceitos
- `pg_net` no schema `public`: gerenciado pelo Supabase, mover pode quebrar `pg_cron`. Sem ação.
- Turnstile fora do ar impede o login: desligar o captcha em Attack Protection (um clique).
- Nonce deixa as páginas dinâmicas (HTML por requisição). Medir na Vercel; alternativa documentada na ADR.
- `subscription_state` continua legível por qualquer pessoa logada que saiba o UUID de uma empresa (só `anon` foi fechado, como no plano).

## Reteste
Depois dos passos do dono (principalmente T1 e T4), pedir ao Claude no navegador o reteste da página de produção com o roteiro do relatório original: 8 senhas erradas seguidas devem exigir captcha novo a cada tentativa, os cabeçalhos devem trazer o CSP, e o `redirect_to` para `*.vercel.app` deve cair no Site URL.
