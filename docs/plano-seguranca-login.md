# Plano — Segurança do login

Data: 21/12/2026
Origem: "Relatório de Segurança — Login do Evo" (teste feito pelo Claude no navegador em `app.evosistema.com.br/login`, 21/12/2026), conferido contra o código e o banco de produção (projeto `orxyyorkdbmnlygpcjqa`).
Situação: **aguardando aprovação do dono do produto** (regra 1 do CLAUDE.md).

## Decisões do dono do produto (21/12/2026)
1. **Força bruta no login:** usar captcha **Cloudflare Turnstile** pelo próprio Supabase Auth, na web e no app. O Turnstile é gratuito, mas é um serviço novo: vira a ADR 0038.
2. **Sessão na web:** fica no `localStorage`, como hoje. A proteção contra roubo de sessão por XSS vem de um **CSP rígido**. Não haverá migração para cookie HttpOnly (`@supabase/ssr`).
3. **Fundo animado das telas de entrada:** os scripts que hoje vêm de CDNs de terceiros passam a ser **hospedados no próprio Evo**, sem mudar o visual.

## O que o relatório achou e o que a conferência mostrou

| # | Achado do relatório | Severidade | Conferência no código/banco |
|---|---|---|---|
| 1 | Login aceita tentativas ilimitadas de senha errada | Crítica | Confirmado em parte. O Supabase tem limite **por IP** (`sign_in_sign_ups` = 30 a cada 5 min), então as 8 tentativas do teste ficaram abaixo dele. Não há bloqueio **por conta** nem captcha, então um ataque vindo de vários IPs (credential stuffing) passa. A correção é o captcha (T2–T4). |
| 2 | Redirect URLs do reset de senha (open redirect) | Média | **Pior do que o relatório supôs.** A ADR 0006 manda cadastrar `https://*.vercel.app/**` nas Redirect URLs do projeto remoto. Qualquer pessoa pode publicar um site em `*.vercel.app`, então um link de "esqueci a senha" com `redirect_to` apontando para lá entregaria os tokens da vítima ao atacante. O `config.jsonc` local já usa o padrão restrito `https://evo-*-ch-ina.vercel.app/**`. Corrigir no painel (T1). |
| 3 | Backend exposto como Supabase / conferir RLS | Baixa | Confirmado como esperado. **Todas** as tabelas de `public` têm RLS ligado. Seis têm RLS sem política (`admin_access_logs`, `change_history`, `company_counters`, `gateway_customers`, `gateway_events`, `invite_sends`), o que nega todo acesso pelo cliente. É intencional: só funções e Edge Functions acessam essas tabelas. |
| 4 | CSP sem `script-src` | Baixa | Confirmado: `apps/web/next.config.ts` só define `frame-ancestors 'none'`. Agora é **importante**, porque a sessão continua no `localStorage` (decisão 2). Complicação: o fundo animado (`components/ui/fluid-field.tsx`) é um `iframe srcdoc`, que herda o CSP da página, e carrega 5 scripts de CDN mais o Google Fonts. Um `script-src 'self'` quebraria esse fundo antes da T5. |
| 5 | Teste de injeção e de senha vazia não concluído | Lacuna | Fazer no ambiente local/preview com Playwright (T7). |
| 6 | Onde fica o token de sessão | Lacuna | Respondido pelo código: na web fica no `localStorage` (supabase-js padrão, `apps/web/lib/supabase.ts`). No app fica no SecureStore (ADR 0006). Mantido por decisão (2). |

### Achados novos (não estavam no relatório)
- **Senhas vazadas liberadas:** o advisor do Supabase acusa `auth_leaked_password_protection` desligado (checagem no HaveIBeenPwned no cadastro e na troca de senha).
- **Scripts de terceiros sem integridade** nas telas de login, cadastro e nova senha: Tailwind Play CDN, Iconify, GSAP + ScrollTrigger e Three.js r128. O iframe roda com `sandbox="allow-scripts"`, sem `allow-same-origin`, então esses scripts **não** leem a sessão da página. O risco é baixo, mas é uma dependência de terceiros na tela mais sensível.
- **`subscription_state(p_company)` executável por `anon`:** devolve o estado da assinatura de qualquer empresa a partir do UUID. O vazamento é baixo, porque o UUID não é adivinhável, mas não há motivo para estar aberto a quem não fez login. As outras funções `security definer` abertas a `anon` são as dos links públicos (`public_quote`, `public_receipt`, `public_site` etc.), que são intencionais, e funções de trigger, que não são chamáveis por RPC.
- **`pg_net` no schema `public`** (advisor WARN): é instalado e gerenciado pelo Supabase. Mover pode quebrar `pg_cron`/webhooks. **Aceito como risco**, sem ação.

## Tarefas (uma por vez, um branch por tarefa)

### T1 — Ajustes no painel do Supabase (dono do produto, sem código)
No painel do projeto de produção:
1. **Authentication → URL Configuration → Redirect URLs:** remover `https://*.vercel.app/**` (e qualquer curinga amplo). Deixar só:
   - `https://app.evosistema.com.br/**`
   - `https://evo-*-ch-ina.vercel.app/**` (previews do próprio time, se ainda usados)
   - `evo://**` (app)
   - Site URL = `https://app.evosistema.com.br`
2. **Authentication → Attack Protection:** ligar **Prevent use of leaked passwords**. Se o painel disser que exige plano pago, anotar no relatório e não contratar sem falar com o dono.
3. **Authentication → Rate Limits:** baixar "sign-ups and sign-ins" de 30 para **15 a cada 5 min por IP**. É uma barreira extra enquanto o captcha não entra.

No código (mesmo branch `chore/seguranca-painel`): atualizar a ADR 0006 com a lista certa de Redirect URLs e o `config.jsonc` (`sign_in_sign_ups: 15`), para que o próximo ambiente já nasça certo.

**Teste:** pedir "esqueci a senha" com `redirect_to=https://qualquer-coisa.vercel.app/` pela API → o e-mail deve chegar com o Site URL e não com o endereço pedido.

### T2 — Captcha Turnstile na web
- O dono cria o widget no painel da Cloudflare (conta dele; o Claude não cria contas). Usar o modo **Managed**, que na maioria das vezes não mostra desafio nenhum. Domínios: `app.evosistema.com.br`, os previews e `localhost`.
- Chave do site em `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (`.env.example` e Vercel). A **chave secreta** vai só no painel do Supabase (Attack Protection → Captcha), nunca no repositório.
- Widget nas telas **Entrar, Cadastro e Esqueci a senha**, e na **troca de senha** em Configurações. A troca reconfere a senha atual com `signInWithPassword` (`apps/web/lib/store/auth.ts:193`), que também passa a exigir o captcha.
- `captchaToken` repassado em `signInWithPassword`, `signUp`, `resetPasswordForEmail` e no reenvio de código. O token vale uma vez, então o widget é reiniciado depois de cada erro.
- Mensagens em português: "Confirme que você não é um robô" e "Não foi possível verificar. Recarregue a página."
- Visual: o widget segue o tema do card de login (claro/escuro), sem redesenhar a tela.
- Testes locais e de CI: usar as **chaves de teste oficiais do Turnstile** (sempre passa / sempre falha), para o Playwright não depender da rede.

### T3 — Captcha Turnstile no app (Expo)
- O Turnstile não tem SDK nativo. O app abre uma tela web embutida (`react-native-webview`, que já faz parte do Expo) com uma página mínima do próprio Evo, `app.evosistema.com.br/captcha`, que devolve o token ao app por `postMessage`.
- Mesmas telas da web: Entrar, Cadastro, Recuperar e troca de senha. Alvos de toque de 44 px e estados de carregamento/erro em português.
- Gerar um build EAS preview e testar em celular pequeno.

### T4 — Ligar o captcha no Supabase (ordem importa)
Quando o captcha é ligado no Supabase, **todo** login, cadastro e "esqueci a senha" sem token passa a falhar. Por isso:
1. Publicar a web com T2 (o widget já envia o token, que é ignorado enquanto o captcha está desligado).
2. Publicar o build do app com T3 e esperar ele chegar aos usuários. Builds antigos param de conseguir entrar.
3. Só então ligar o captcha em Attack Protection, com a chave secreta.
4. Repetir o teste do relatório: 8 senhas erradas seguidas → cada tentativa exige um captcha novo, e um script sem navegador é recusado.

### T5 — Hospedar no Evo os scripts do fundo animado
- Copiar para `apps/web/public/vendor/` as versões exatas usadas hoje: Three.js r128, GSAP 3.12.2 + ScrollTrigger, iconify-icon 1.0.7. Registrar origem e licença em `docs/decisoes/` (MIT/Apache, gratuitos).
- Trocar o **Tailwind Play CDN**, que é um compilador rodando no navegador, pelo CSS já pronto que o snippet usa.
- Fonte Inter: usar a que o Next já serve (`next/font`) em vez de `fonts.googleapis.com`.
- Resultado: o `srcdoc` só carrega arquivos de `'self'`. Comparar com print antes/depois para garantir que o visual não mudou.

### T6 — CSP rígido na web
Política alvo, aplicada em `apps/web/next.config.ts` (ou middleware, se precisar de nonce):

```
default-src 'self';
script-src 'self' 'nonce-<por requisição>' https://challenges.cloudflare.com;
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob: https://<projeto>.supabase.co;
font-src 'self';
connect-src 'self' https://<projeto>.supabase.co wss://<projeto>.supabase.co;
frame-src https://challenges.cloudflare.com;
frame-ancestors 'none';
object-src 'none';
base-uri 'self';
form-action 'self';
```

- O Next (App Router) injeta scripts inline de hidratação, e o `layout.tsx` tem o `BRAND_BOOT_SCRIPT` inline. Por isso o caminho é usar **nonce por requisição** no middleware, como o Next documenta. O custo é que as páginas passam a ser renderizadas por requisição. Se o impacto for grande, a alternativa é o hash fixo do `BRAND_BOOT_SCRIPT`. A escolha fica registrada na ADR.
- Conferir domínios extras que o sistema usa de verdade: Storage do Supabase (logos, fotos), páginas públicas `/r`, `/o`, `/recibo`, `/site` e Asaas (só pela Edge Function, então não entra).
- Implantação em duas etapas: primeiro `Content-Security-Policy-Report-Only` em preview, navegar por todos os módulos com o console aberto, corrigir e depois trocar para o header que bloqueia.

### T7 — Fechar as lacunas do relatório (teste no ambiente local/preview)
Playwright contra o Supabase local, com as chaves de teste do Turnstile:
- Senha vazia, senha só com espaços e campo de senha ausente na API → erro genérico, sem entrar.
- Payloads de injeção no e-mail e na senha (`' OR 1=1 --`, `{"$ne":null}`, 10.000 caracteres) → erro genérico, HTTP 4xx, sem stack trace.
- Login sem `captchaToken` com o captcha ligado → recusado.
- Conferir que nenhuma resposta de erro diferencia "e-mail não existe" de "senha errada".
- Teste de headers: a página `/login` responde com o CSP da T6.

### T8 — Endurecer funções do banco
Migration nova: `revoke execute on function public.subscription_state(uuid) from anon;`. Conferir antes, pelo código, que nenhuma tela pública chama essa função sem login. Teste pgTAP: `anon` não executa, `authenticated` membro executa.

### T9 — Relatório e reteste
- `docs/relatorio-seguranca-login.md` com o que foi entregue, como testar (web e app) e riscos aceitos.
- Pedir ao Claude no navegador um **reteste** da página de produção com o mesmo roteiro do relatório original, para confirmar o captcha, os headers novos e as Redirect URLs.

## Ordem e dependências
T1 (hoje, só painel) → T2 → T3 → T4 (depende de T2 e do build de T3 publicado) → T5 → T6 (depende de T2, por causa do domínio da Cloudflare, e de T5) → T7 → T8 → T9.
A T8 é independente e pode entrar a qualquer momento.

## O que fica de fora (e por quê)
- **Cookie HttpOnly / `@supabase/ssr`:** descartado pela decisão 2. A defesa é o CSP da T6.
- **Bloqueio por conta depois de N erros:** o captcha já barra a automação. O Supabase não oferece bloqueio por conta no plano atual sem um hook de verificação de senha. Reavaliar se surgirem ataques.
- **MFA (autenticador):** não está no PDF. Fica como sugestão para fase futura, sem construir agora.
- **Mover `pg_net` de schema:** risco de quebrar `pg_cron`. Aceito.

## Riscos
- **Builds antigos do app param de entrar** quando o captcha liga (T4). Mitigação: ligar só depois que o build novo estiver distribuído, e avisar a equipe de teste.
- **Turnstile fora do ar** impede login. Mitigação: o modo Managed tem alta disponibilidade. O risco fica registrado e o desligamento emergencial é feito no painel do Supabase, em um clique.
- **CSP quebrar alguma tela** que carrega recurso externo não mapeado. Mitigação: etapa Report-Only antes de bloquear.
- **Nonce deixa as páginas dinâmicas**, com custo de Vercel e tempo de resposta. Medir na T6 antes de decidir entre nonce e hash.
