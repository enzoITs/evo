# Brevo: passo a passo para o dono (T0 e T7)

Objetivo: os e-mails do login (confirmação, recuperação de senha, aviso de senha alterada, troca de e-mail e convite) saírem do Evo pelo Brevo, sem cair no spam. Decisão em [ADR 0037](decisoes/0037-verificacao-de-email-com-codigo-e-brevo.md). **Nada aqui vale em produção até o passo 6; antes disso a confirmação de e-mail continua desligada.**

`SEU-DOMINIO` = o domínio do Evo. Remetente recomendado: `Evo <nao-responda@mail.SEU-DOMINIO>`. Os nomes dos menus do Brevo mudam de vez em quando; se algo não estiver onde está escrito aqui, procure pelo nome em negrito.

## 1. Conta e domínio no Brevo
1. Crie a conta em brevo.com e entre no painel.
2. **Senders, Domains & Dedicated IPs → Domains → Add a domain.** Digite `mail.SEU-DOMINIO` (subdomínio só para e-mail, protege a reputação do domínio principal).
3. O Brevo mostra os registros DNS (código de verificação, DKIM e DMARC). Crie cada um no painel do DNS do seu domínio exatamente como aparece (tipo, nome e valor).
4. Se o painel não trouxer o SPF, confira que o domínio autoriza o Brevo. Para o DMARC, use um registro TXT em `_dmarc.mail.SEU-DOMINIO` com `v=DMARC1; p=none; rua=mailto:SEU-EMAIL` e, depois de uma semana sem problemas, suba para `p=quarantine`.
5. Volte ao Brevo e clique em **Authenticate** / **Verify**. Espere o status de domínio autenticado (minutos a horas).
6. Em **Senders**, cadastre o remetente `nao-responda@mail.SEU-DOMINIO` (nome: Evo). O Brevo só envia de remetente validado.

## 2. Credenciais SMTP
1. **SMTP & API → SMTP.** Anote o **login SMTP** (algo como `xxxx@smtp-brevo.com`; não é o e-mail da conta).
2. **Generate a new SMTP key** e copie na hora: ela só aparece uma vez. **Não é a chave de API (`xkeysib-…`) nem a senha da conta.**
3. **Não cole login nem chave no chat, no GitHub nem em arquivos do projeto.**

## 3. Teste de envio (antes de ligar qualquer coisa)
Mande um teste de `nao-responda@mail.SEU-DOMINIO` para um Gmail, um Outlook e um e-mail de domínio próprio (pelo Brevo, em **Transactional → Email** ou por um envio de teste). Confira se cai na **caixa de entrada** e abra "Mostrar original" no Gmail: devem aparecer `SPF: PASS`, `DKIM: PASS` e `DMARC: PASS`. Se cair no spam, não siga.

## 4. Supabase (projeto EVO): SMTP
**Authentication → Emails → SMTP Settings → Enable custom SMTP**:
- Sender email: `nao-responda@mail.SEU-DOMINIO` · Sender name: `Evo`
- Host: `smtp-relay.brevo.com` · Port: `587` · Username: **o login SMTP** · Password: **a chave SMTP** (só você cola)
- Em **Rate Limits**, ponha "Rate limit for sending emails" em **30 por hora** e o intervalo mínimo entre e-mails em **60 segundos**.

O plano grátis do Brevo tem limite diário de envios (cerca de 300 por dia; confira no painel). Se o Evo passar disso, é hora de um plano pago.

## 5. Supabase (projeto EVO): modelos e endereços
- **Authentication → URL Configuration:** Site URL = `https://SEU-DOMINIO-DO-APP`; em Redirect URLs, `https://SEU-DOMINIO-DO-APP/**` (já cobre `/confirmar` e `/nova-senha`) e `evo://**` (recuperação de senha e convite no app).
- **Authentication → Emails → Templates:** cole o HTML e o assunto de cada modelo de `supabase/templates/` (os assuntos estão em `supabase/config.jsonc`):
  - Confirm signup → `confirmacao.html`
  - Reset password → `recuperacao.html`
  - Change email address → `troca-email.html`
  - Invite user → `convite.html`
  - Notifications → Password changed → `senha-alterada.html` (ligue o aviso)

## 6. Ligar a confirmação (por último)
Só depois dos passos 3 a 5 e do teste de entrega: **Authentication → Sign In / Providers → Email → Confirm email = ligado**. Faça um cadastro de ponta a ponta com um e-mail real, na web e no app (código, botão do e-mail, "Esqueci a senha" e troca de senha), e confira os e-mails.

## Se algo der errado
Desligue "Confirm email" de novo (volta ao comportamento de antes, sem perder contas) e me avise. Os envios aparecem em Brevo → **Transactional → Logs** e os erros em Supabase → **Logs → Auth**.

## Testar o Brevo no Supabase local (opcional)
Descomente o bloco `smtp` de `supabase/config.jsonc`, ponha `BREVO_SMTP_LOGIN` e `BREVO_SMTP_KEY` num `.env` local e reinicie o `supabase start`. Sem isso, tudo cai no Mailpit (http://127.0.0.1:54324).
