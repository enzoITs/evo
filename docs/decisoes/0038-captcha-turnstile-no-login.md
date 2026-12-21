# 0038 — Captcha Cloudflare Turnstile no login

Data: 21/12/2026. Origem: [plano de segurança do login](../plano-seguranca-login.md).

## Contexto
O teste de segurança mostrou que o login aceita tentativas ilimitadas de senha errada. O Supabase só limita por IP (15 a cada 5 min depois da T1), o que não barra credential stuffing vindo de vários IPs.

## Decisão
Usar o **Cloudflare Turnstile** (gratuito, modo Managed) pelo captcha nativo do Supabase Auth, na web e no app. Serviço novo, aprovado pelo dono do produto em 21/12/2026.
- O widget aparece em Entrar, Cadastro, Esqueci a senha, reenvio de código e troca de senha. O token (`captchaToken`) vale uma vez; o widget reinicia depois de cada tentativa.
- Chave pública do site em `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (web) e `EXPO_PUBLIC_TURNSTILE_SITE_KEY` (app). A chave secreta fica **só** no painel do Supabase. Sem chave pública, o widget não aparece (dev local) e o login segue sem captcha.
- No app, o Turnstile não tem SDK nativo: uma `WebView` abre a página `/captcha` da web, que devolve o token por `postMessage`.
- Mensagens: "Confirme que você não é um robô." e "Não foi possível verificar. Recarregue a página." (`packages/core/src/auth.ts`).
- **Ordem de ativação:** publicar a web e o build do app antes de ligar o captcha no Supabase, senão quem não tem o widget para de entrar.
- Emergência (Turnstile fora do ar): desligar o captcha em Attack Protection, um clique.

## Alternativas descartadas
hCaptcha/reCAPTCHA (mais atrito para o cliente); bloqueio por conta (o Supabase não oferece sem hook de senha).
