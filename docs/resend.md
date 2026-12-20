# Resend: passo a passo para o dono (T0 e T7)

Objetivo: os e-mails do login (confirmação, recuperação de senha, aviso de senha alterada, troca de e-mail e convite) saírem do Evo pelo Resend, sem cair no spam. Decisão em [ADR 0037](decisoes/0037-verificacao-de-email-com-codigo-e-resend.md). **Nada aqui vale em produção até o passo 6; antes disso a confirmação de e-mail continua desligada.**

`SEU-DOMINIO` = o domínio do Evo. Remetente recomendado: `Evo <nao-responda@send.SEU-DOMINIO>`. Os nomes dos menus do Resend mudam de vez em quando; se algo não estiver onde está escrito aqui, procure pelo nome em negrito. Os dados do SMTP abaixo foram escritos de memória: confirme no painel do Resend (**Settings → SMTP** ou a documentação) antes de colar no Supabase.

**Sem domínio verificado o Resend só entrega no e-mail da própria conta dele.** Por isso o passo 1 vem antes de tudo.

## 1. Conta e domínio no Resend
1. Crie a conta em resend.com e entre no painel.
2. **Domains → Add Domain.** Digite `send.SEU-DOMINIO` (subdomínio só para e-mail, protege a reputação do domínio principal). Região: escolha a mais próxima do Brasil que o painel oferecer (São Paulo, se houver).
3. O Resend mostra os registros DNS (SPF e DKIM; costumam ser um MX e um TXT para o SPF e um TXT para o DKIM). Crie cada um no painel do DNS do seu domínio exatamente como aparece (tipo, nome e valor). Se o DNS ficar na Vercel, é em **Domains → DNS Records**.
4. Para o DMARC, crie um TXT em `_dmarc.SEU-DOMINIO` com `v=DMARC1; p=none; rua=mailto:SEU-EMAIL` e, depois de uma semana sem problemas, suba para `p=quarantine`.
5. Volte ao Resend e clique em **Verify DNS Records**. Espere o status **Verified** (minutos a horas).

## 2. Chave de envio
1. **API Keys → Create API Key.** Nome: `evo-supabase-auth`. Permissão: **Sending access**, restrita ao domínio `send.SEU-DOMINIO`.
2. Copie a chave (`re_…`) na hora: ela só aparece uma vez. Ela é a **senha** do SMTP; o usuário do SMTP é a palavra `resend`.
3. **Não cole a chave no chat, no GitHub nem em arquivos do projeto.**

## 3. Teste de envio (antes de ligar qualquer coisa)
Mande um teste de `nao-responda@send.SEU-DOMINIO` para um Gmail, um Outlook e um e-mail de domínio próprio (pelo painel do Resend, em **Emails → Send test email**, ou pela API). Confira se cai na **caixa de entrada** e abra "Mostrar original" no Gmail: devem aparecer `SPF: PASS`, `DKIM: PASS` e `DMARC: PASS`. Se cair no spam, não siga.

## 4. Supabase (projeto EVO): SMTP
**Authentication → Emails → SMTP Settings → Enable custom SMTP**:
- Sender email: `nao-responda@send.SEU-DOMINIO` · Sender name: `Evo`
- Host: `smtp.resend.com` · Port: `465` · Username: `resend` · Password: **a chave de envio** (só você cola)
- Em **Rate Limits**, ponha "Rate limit for sending emails" em **30 por hora** e o intervalo mínimo entre e-mails em **60 segundos**.

O plano grátis do Resend tem limite diário e mensal de envios (cerca de 100 por dia e 3.000 por mês; confira no painel). Cada cadastro gasta pelo menos 1 e-mail, e cada reenvio de código, mais 1. Se o Evo passar disso, é hora de um plano pago.

## 5. Supabase (projeto EVO): modelos e endereços
- **Authentication → URL Configuration:** Site URL = `https://SEU-DOMINIO-DO-APP`; em Redirect URLs, `https://SEU-DOMINIO-DO-APP/**` (já cobre `/confirmar` e `/nova-senha`) e `evo://**` (recuperação de senha e convite no app).
- **Authentication → Emails → Templates:** cole o HTML e o assunto de cada modelo de `supabase/templates/` (os assuntos estão em `supabase/config.jsonc`):
  - Confirm signup → `confirmacao.html`
  - Reset password → `recuperacao.html`
  - Change email address → `troca-email.html`
  - Invite user → `convite.html`
  - Notifications → Password changed → `senha-alterada.html` (ligue o aviso)

## 6. Ligar a confirmação (por último)
Só depois dos passos 3 a 5 e do teste de entrega: **Authentication → Sign In / Providers → Email → Confirm email = ligado**. Antes, rode no SQL Editor (só leitura) `select count(*) from auth.users where email_confirmed_at is null;` para saber quantas contas já existem sem confirmação. Faça um cadastro de ponta a ponta com um e-mail real, na web e no app (código, botão do e-mail, "Esqueci a senha" e troca de senha), e confira os e-mails.

## Se algo der errado
Desligue "Confirm email" de novo (volta ao comportamento de antes, sem perder contas) e me avise. Os envios aparecem em Resend → **Emails** (com o motivo de cada recusa) e os erros em Supabase → **Logs → Auth**.

## Testar o Resend no Supabase local (opcional)
Descomente o bloco `smtp` de `supabase/config.jsonc`, ponha `RESEND_API_KEY` e `RESEND_SENDER` num `.env` local e reinicie o `supabase start`. Sem isso, tudo cai no Mailpit (http://127.0.0.1:54324).
