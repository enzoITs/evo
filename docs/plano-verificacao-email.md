# Plano — Verificação de e-mail com Resend (web e app)

> **Atualização 20/12/2026:** o provedor de e-mail é o **Resend** (ADR 0037 e `docs/resend.md`; no dia 19/12 passou pelo Brevo e voltou). SMTP `smtp.resend.com:465`, usuário `resend`, senha = chave de envio. O resto do plano continua valendo.

Data: 19/12/2026 · Branch: `feat/verificacao-email` · Status: **aguardando aprovação do dono do produto**

## Objetivo
Quem cria conta no Evo (web ou app) confirma que o e-mail é dele antes do primeiro acesso. Todos os e-mails do login (confirmação, recuperação de senha, troca de e-mail e convite de funcionário) saem pelo Resend, com remetente do Evo e texto em português, em vez do SMTP padrão do Supabase (que tem limite baixo e cai no spam).

## Como está hoje
- `enable_confirmations` está **desligado** (`supabase/config.jsonc`) e o projeto de produção usa o SMTP padrão do Supabase. A ADR 0006 já pedia "confirmação de e-mail ligada" e "SMTP próprio antes de abrir para clientes"; isso nunca foi feito.
- O código já espera a confirmação em parte:
  - Web (`apps/web/lib/store/auth.ts`) e app (`packages/data/src/auth.tsx`) tratam o `signUp` sem sessão como "conta criada, falta confirmar". A web mostra "Enviamos um link para…"; o app guarda o e-mail em `confirmar`.
  - `packages/core/src/auth.ts` já traduz `email_not_confirmed`.
  - `accept_invite` e `my_pending_invites` já exigem `email_confirmed_at`.
- O que falta: o envio de verdade, os modelos de e-mail em português, digitar o código, reenviar o e-mail, a página de destino do link e os testes com a confirmação ligada (o Playwright hoje supõe sessão logo após o cadastro, e o CI sobe o Supabase sem o Mailpit).

## Como fica (proposta)
1. A pessoa se cadastra. O Supabase cria a conta sem sessão e manda **um e-mail com um código de 6 dígitos e um botão "Confirmar e-mail"**.
2. **Código (caminho principal, web e app):** no mesmo cartão do cadastro aparece o passo "Confirme seu e-mail" com o campo do código, "Reenviar código" (libera depois de 60 s) e "Trocar e-mail". Com o código certo, `verifyOtp({ email, token, type: 'signup' })` devolve a sessão e a pessoa segue para criar a empresa (`/empresa`), como hoje.
3. **Link (alternativa):** o botão do e-mail abre `https://<domínio>/confirmar?token_hash=…&type=signup` na web. A página chama `verifyOtp({ token_hash, type })` e entra. Funciona em qualquer aparelho, sem deep link e sem PKCE. No celular, a página oferece "Abrir o app" (`evo://entrar`).
4. **Login sem confirmar:** quando `signInWithPassword` volta `email_not_confirmed`, a tela de login (web e app) mostra o mesmo passo do código para aquele e-mail, com reenvio.
5. **Recuperação de senha, troca de e-mail e convite** continuam com o fluxo atual. Só passam a sair pelo Resend, com modelo em português.

Por que código e link: no app o link depende de deep link (`evo://`), que falha no Expo Go, em alguns leitores de e-mail e quando a pessoa abre o e-mail no computador e se cadastrou no celular. O código funciona em todos esses casos. O link fica para quem prefere clicar.

## Integração com o Resend
- **SMTP do Supabase Auth apontando para o Resend** (`smtp.resend.com`, porta 465, usuário `resend`, senha = chave de API do Resend). Não precisa de código nem de Edge Function: o próprio Supabase passa a mandar os e-mails do login pelo Resend.
- Alternativa descartada por enquanto: um Send Email Hook (Edge Function chamando a API do Resend). Daria mais controle (React Email, logs próprios), mas traz código, segredo e um ponto de falha a mais, sem ganho para o que o PDF pede. Fica anotado para o futuro (e-mails fora do login, se um dia existirem).
- A chave do Resend só fica no painel do Supabase (produção) e em `.env` local, se usada. Nunca vai para o cliente nem para o repositório. Quem cola a chave no painel é o dono.
- Local e CI continuam no **Mailpit** (sem Resend): os testes leem o código lá.

## Tarefas (uma por vez, cada uma com commit e PR próprios)

### T0 — Conta e domínio no Resend (dono, com meu passo a passo)
- Criar a conta no Resend e escolher a região de envio (São Paulo, se o painel oferecer).
- Adicionar o domínio (ver pergunta 3) e criar no DNS os registros que o Resend mostrar (SPF, DKIM e, recomendado, DMARC). Esperar o status "Verified".
- Criar uma chave de API com permissão **só de envio** (Sending access), restrita ao domínio.
- Entrego um passo a passo em `docs/resend.md` com cada tela, e um teste de envio (ver T6).

### T1 — Configuração do Auth e modelos de e-mail (repositório)
- `supabase/config.jsonc`: `enable_confirmations: true`, `max_frequency: "60s"` (intervalo do reenvio), `otp_length: 6`, `otp_expiry: 3600`, `rate_limit.email_sent` maior (vale só com SMTP próprio) e `additional_redirect_urls` com `/confirmar`.
- Modelos em `supabase/templates/` (HTML simples, com a marca do Evo e linguagem simples): `confirmacao.html` (código + botão), `recuperacao.html`, `troca-email.html`, `convite.html`. Assuntos em português.
- Bloco `smtp` comentado com `env(RESEND_API_KEY)`, para quem quiser testar o Resend local; `.env.example` ganha `RESEND_API_KEY=` comentado.

### T2 — Regra pura e textos (`packages/core`)
- `verifyCodeSchema` (Zod: 6 dígitos, aceita colar com espaço).
- Tradução dos erros novos: código errado ou vencido (`otp_expired`, `invalid_otp`), reenvio cedo demais (`over_email_send_rate_limit`: "Espere alguns segundos para pedir outro código"), link usado ou vencido.
- `parseAuthLink` passa a ler `token_hash` e `type`, se a página `/confirmar` usar o parser.
- Vitest para tudo.

### T3 — Funções de login (`packages/data` e store da web)
- `verifySignupCode(email, code)` e `resendConfirmation(email, redirectTo)` (`auth.resend({ type: 'signup' })`) em `packages/data/src/auth.tsx` e em `apps/web/lib/store/auth.ts` (a web ainda usa o store próprio, ADR 0006).
- `verifyEmailLink(tokenHash, type)` para a página do link.

### T4 — Web
- `/cadastro`: troca a mensagem "Enviamos um link…" pelo passo do código (mesmo cartão e mesmo visual do login).
- `/login`: `email_not_confirmed` abre o passo do código com reenvio.
- **Tela nova `/confirmar`** (destino do link): mesmo visual do card de `/nova-senha`, com carregando, sucesso (segue para `/empresa` ou para o painel) e erro em português ("Link vencido ou já usado" + "Mandar outro código"). **Precisa da sua aprovação, por ser tela nova.**
- 360 px, carregamento, erro e acessibilidade (campo com `autocomplete="one-time-code"` e `inputmode="numeric"`).

### T5 — App
- `cadastro.tsx` e `entrar.tsx`: o mesmo passo do código, com alvos de 44 px, `textContentType="oneTimeCode"` (o iPhone sugere o código do e-mail) e reenvio com contador.
- Sem deep link novo: a confirmação no app é pelo código. O link do e-mail abre a web.
- Feito sobre o app novo do Cauã, quando o branch `chore/app-tipos-banco` estiver na main. Se ainda não estiver, faço no app atual e levo junto no merge.

### T6 — Testes e CI
- Playwright: o helper `cadastrar` passa a ler o código no Mailpit e digitá-lo; testes novos: login sem confirmar mostra o passo do código, reenvio, link `/confirmar` entra e link vencido mostra o erro.
- CI: o job de e2e sobe o Supabase **com** o Mailpit (hoje está em `-x … mailpit`).
- pgTAP: nada muda no banco (nenhuma migration). Só confirmo que os testes de convite continuam passando.
- Teste manual de entrega pelo Resend (Gmail, Outlook e um e-mail com domínio próprio), conferindo se cai na caixa de entrada, e não no spam.

### T7 — Produção (só depois de T1–T6 mesclados e com a sua aprovação)
- Conferir antes, por SQL só de leitura, quantas contas existem sem `email_confirmed_at` (com a confirmação desligada, o Supabase marca todas como confirmadas, então não deve haver nenhuma. Se houver, decidimos o que fazer antes de ligar).
- No painel do Supabase (projeto EVO): Authentication → SMTP Settings com os dados do Resend (**o dono cola a chave**), remetente, modelos de e-mail e assuntos, Redirect URLs com `/confirmar`, intervalo e limite de envio e, por último, ligar "Confirm email".
- Teste de ponta a ponta na produção com um e-mail real, na web e no app.

### T8 — Documentação
- ADR 0037 (verificação de e-mail com código e link, SMTP pelo Resend, por que não o hook), atualização da ADR 0006 e da linha "Decisões já tomadas" do `CLAUDE.md`.
- Relatório com como testar, passo a passo, na web e no app.

## Perguntas para o dono do produto
1. **Como a pessoa confirma?**
   A) Código de 6 dígitos na tela e botão de link no mesmo e-mail **(recomendado: funciona no app sem deep link e em qualquer aparelho)**.
   B) Só o link (menos telas, mas o app depende de deep link e falha se o e-mail for aberto em outro aparelho).
   C) Só o código (sem a tela `/confirmar`, mas quem clica no e-mail não acha botão).
2. **Antes de confirmar, a pessoa usa o sistema?**
   A) Não. Só entra depois de confirmar **(recomendado: é o padrão do Supabase e o código já espera isso; evita conta com e-mail errado e abuso do teste grátis)**.
   B) Entra e usa por até 7 dias com um aviso no topo. Exige regra nova no banco, mais trabalho e mais risco.
3. **Qual remetente?** Precisa ser um domínio seu, verificado no Resend.
   A) Subdomínio só para e-mail, por exemplo `Evo <nao-responda@mail.SEU-DOMINIO>` **(recomendado: protege a reputação do domínio principal)**.
   B) O domínio principal, por exemplo `nao-responda@SEU-DOMINIO`.
   C) Outro (diga qual).

Também preciso do seu ok para a **tela nova `/confirmar`** na web (T4).

## Custos e limites
- Resend: o plano grátis manda até 100 e-mails por dia e 3.000 por mês, com 1 domínio. Acima disso o plano é pago (confira o preço atual no site do Resend antes de contratar). Para cadastro, recuperação e convites, o grátis deve bastar no começo.
- O Supabase limita os e-mails por hora (`email_sent`). Com SMTP próprio, o limite pode subir; proponho 30 por hora no início.

## Riscos
- **E-mail no spam:** sem SPF, DKIM e DMARC certos, os e-mails caem no spam e a pessoa não consegue entrar. Por isso o T0 vem primeiro e o T7 só liga a confirmação depois do teste de entrega.
- **Ligar a confirmação antes do SMTP:** com o SMTP padrão (poucos e-mails por hora) os cadastros travariam. A ordem do T7 evita isso.
- **LGPD:** o Resend passa a receber o e-mail das pessoas (suboperador). A Política de Privacidade talvez precise citar isso. O texto é seu, eu não escrevo.
- **Testes e2e mais lentos:** passam a esperar o e-mail no Mailpit (já fazem isso na recuperação de senha).

## Fora do escopo
E-mails de marketing ou de aviso (resumo, cobrança por e-mail), recuperação de senha por código, login sem senha (link mágico) e verificação de telefone.
