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

## Scripts do fundo animado hospedados no Evo (T5)
O fundo das telas de entrada (`components/ui/fluid-field.tsx`) era um `iframe srcdoc` que carregava de CDNs: Tailwind Play CDN, Iconify, GSAP + ScrollTrigger, Three.js r128 e Google Fonts. Só o Three.js era usado de fato (o resto não era chamado pelo código do fundo), e o visual final é só o canvas do shader sobre `#030306`.
- Ficou `apps/web/public/vendor/three-r128.min.js` (Three.js r128, **MIT**, copiado do pacote npm `three@0.128.0`, devDependency) e `apps/web/public/vendor/fluid-field.js` (o shader, sem mudança de código).
- Saíram Tailwind Play CDN, Iconify, GSAP, ScrollTrigger e Google Fonts (a fonte já vem do `next/font`). O iframe agora só carrega arquivos da própria origem, sem script inline, o que permite `script-src 'self'` (T6).
- Para atualizar o Three.js: trocar a versão da devDependency e copiar `node_modules/three/build/three.min.js` para o mesmo arquivo.

## CSP rígido na web (T6)
A sessão da web continua no `localStorage` (decisão do dono, 21/12/2026), então o CSP é a defesa contra roubo de sessão por XSS. Implementado em `apps/web/proxy.ts`, **com nonce por requisição**:
- `script-src 'self' 'nonce-…' https://challenges.cloudflare.com` (sem `unsafe-inline` nem `strict-dynamic`: o `srcdoc` do fundo animado herda o CSP e carrega `/vendor/*.js` por `'self'`); `style-src 'self' 'unsafe-inline'`; `img-src` com o Storage do Supabase; `connect-src` com o Supabase (https e wss), o Turnstile e o ViaCEP (CEP do cadastro de cliente); `frame-src` só o Turnstile; `worker-src 'self' blob:`.
- O `BRAND_BOOT_SCRIPT` do `layout.tsx` ganhou o `nonce`; o Next marca sozinho os scripts dele.
- **Custo medido:** o layout lê `headers()`, então todas as páginas passam a ser renderizadas por requisição (antes eram estáticas). As telas do sistema são client-side atrás de login, então o conteúdo pesado já era do navegador; o custo é o HTML do servidor a cada acesso. Alternativa se pesar: hash fixo do `BRAND_BOOT_SCRIPT`, mas o Next ainda injeta scripts inline de hidratação, então o nonce é o caminho documentado.
- **Duas etapas:** `frame-ancestors`, `object-src`, `base-uri` e `form-action` valem sempre. O resto vai como `Content-Security-Policy-Report-Only` até `CSP_MODO=bloquear` ser definido na Vercel. Passo a passo: abrir um preview, navegar por todos os módulos e pelas páginas públicas (`/r`, `/o`, `/recibo`, `/site`) com o console aberto, corrigir os avisos, só então definir a variável.
- Verificado em `localhost` com o bloqueio ligado: `/login` hidrata, o widget Turnstile passa e não há violação no console. O fundo animado em `localhost` não carrega dentro do `iframe` sandbox (o navegador barra requisições de `iframe` sandbox para `localhost`), mas o mesmo shader roda normalmente fora do `iframe`; **conferir o fundo no preview público**.
