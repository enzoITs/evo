# Resend: passo a passo para o dono (T0 e T7)

Objetivo: os e-mails do login (confirmação, recuperação de senha, troca de e-mail e convite) saírem do Evo pelo Resend, sem cair no spam. Decisão em [ADR 0037](decisoes/0037-verificacao-de-email-com-codigo-e-resend.md). **Nada aqui vale em produção até o passo 6; antes disso a confirmação de e-mail continua desligada.**

`SEU-DOMINIO` = o domínio do Evo (o mesmo do app). Remetente recomendado: `Evo <nao-responda@mail.SEU-DOMINIO>`.

## 1. Conta e domínio no Resend
1. Crie a conta em resend.com e entre no painel.
2. **Domains → Add Domain.** Digite `mail.SEU-DOMINIO` (subdomínio só para e-mail) e, se o painel oferecer, escolha a região de envio **São Paulo (sa-east-1)**.
3. O Resend mostra uma tabela de registros DNS (SPF, DKIM e, em alguns casos, MX para o retorno). Crie cada um no painel do DNS do seu domínio exatamente como aparece (tipo, nome e valor).
4. Adicione também o DMARC (recomendado), um registro TXT em `_dmarc.mail.SEU-DOMINIO` com `v=DMARC1; p=none; rua=mailto:SEU-EMAIL`. Depois de uma semana sem problemas, pode subir para `p=quarantine`.
5. Volte ao Resend e clique em **Verify DNS Records**. Espere o status **Verified** (pode levar de minutos a horas).

## 2. Chave de API
1. **API Keys → Create API Key.**
2. Permissão: **Sending access** (só envio). Domínio: `mail.SEU-DOMINIO`.
3. Copie a chave (começa com `re_`) na hora: ela só aparece uma vez. **Não cole no chat, no GitHub nem em arquivos do projeto.**

## 3. Teste de envio (antes de ligar qualquer coisa)
No painel do Resend, em **Emails → Send test email** (ou pelo botão de teste do domínio), mande uma mensagem de `nao-responda@mail.SEU-DOMINIO` para um Gmail, um Outlook e um e-mail de domínio próprio. Confira se cai na **caixa de entrada** e abra "Mostrar original" no Gmail: devem aparecer `SPF: PASS`, `DKIM: PASS` e `DMARC: PASS`. Se cair no spam, não siga: me avise.

## 4. Supabase (projeto EVO): SMTP
**Authentication → Emails → SMTP Settings → Enable custom SMTP**:
- Sender email: `nao-responda@mail.SEU-DOMINIO` · Sender name: `Evo`
- Host: `smtp.resend.com` · Port: `465` · Username: `resend` · Password: **a chave `re_…`** (só você cola)
- Em **Rate Limits**, ponha "Rate limit for sending emails" em **30 por hora** e o intervalo mínimo entre e-mails em **60 segundos**.

## 5. Supabase (projeto EVO): modelos e endereços
- **Authentication → URL Configuration:** Site URL = `https://SEU-DOMINIO-DO-APP`; em Redirect URLs, `https://SEU-DOMINIO-DO-APP/**` (já cobre `/confirmar`), `evo://**`.
- **Authentication → Emails → Templates:** cole o HTML e o assunto de cada modelo de `supabase/templates/` (os assuntos estão em `supabase/config.jsonc`):
  - Confirm signup → `confirmacao.html`
  - Reset password → `recuperacao.html`
  - Change email address → `troca-email.html`
  - Invite user → `convite.html`

## 6. Ligar a confirmação (por último)
Só depois dos passos 3 a 5 e do teste de entrega: **Authentication → Sign In / Providers → Email → Confirm email = ligado**. Faça um cadastro de ponta a ponta com um e-mail real, na web e no app, e confira o código e o botão.

## Se algo der errado
Desligue "Confirm email" de novo (volta ao comportamento de antes, sem perder contas) e me avise. Os e-mails enviados e os erros aparecem em Resend → **Emails** e em Supabase → **Logs → Auth**.
