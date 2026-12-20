# 0037 — Verificação de e-mail com código e link, e-mails do login pelo Brevo

Data: 19/12/2026 · Atualiza a [0006](0006-auth-supabase.md)

## Decisão
- **Confirmação obrigatória.** `enable_confirmations` ligado: quem se cadastra (web ou app) só entra depois de confirmar que o e-mail é dele. Antes disso não há sessão e nada do sistema abre (`accept_invite` e `my_pending_invites` já exigiam `email_confirmed_at`).
- **Código de 6 dígitos como caminho principal, link como alternativa.** O e-mail de confirmação traz o código e um botão. O código é digitado no passo "Confirme seu e-mail" do cadastro e do login (`verifyOtp({ email, token, type: 'signup' })`), igual na web e no app, sem deep link. O botão abre `https://<domínio>/confirmar?token_hash=…&type=signup` (`verifyOtp({ token_hash, type })`), que funciona em qualquer aparelho e sem PKCE.
- **Login sem confirmar** (`email_not_confirmed`): a tela de login abre o mesmo passo do código para aquele e-mail, com "Reenviar código".
- **Reenvio** com intervalo de 60 s (`max_frequency` do Auth, espelhado em `REENVIO_CODIGO_SEGUNDOS` no `packages/core`). Código vale 1 hora (`otp_expiry`).
- **E-mails pelo Brevo via SMTP do Supabase Auth** (`smtp-relay.brevo.com:587`, usuário = login SMTP do Brevo, senha = chave SMTP). Sem código nem Edge Function. Remetente em subdomínio só para e-mail (ex.: `Evo <nao-responda@mail.<domínio>>`) para proteger a reputação do domínio principal. Cobre confirmação, recuperação de senha, aviso de senha alterada, troca de e-mail e convite de funcionário, todos com modelos em português em `supabase/templates/`.
- **Troca de provedor (19/12/2026):** a primeira versão desta decisão usava o Resend; o dono do produto passou para o Brevo antes de qualquer envio em produção. Nenhum código muda, só a configuração de SMTP.
- **Recuperação de senha** segue por link (`/nova-senha` na web, `evo://nova-senha` no app). Na confirmação, a página `/confirmar` oferece "Abrir o app" quando aberta num celular.
- **Local e CI** continuam no Mailpit; os testes Playwright leem o código lá. Nenhuma migration.

## Por que não o Send Email Hook
Um hook (Edge Function chamando a API do Brevo) daria mais controle (React Email, logs próprios), mas traz código, segredo e um ponto de falha a mais, sem ganho para o que o PDF pede. Fica anotado para o dia em que existirem e-mails fora do login.

## Por que código e link
No app, o link depende de deep link (`evo://`), que falha no Expo Go, em alguns leitores de e-mail e quando a pessoa abre o e-mail no computador tendo se cadastrado no celular. O código funciona em todos esses casos.

## Consequências
- O login e a chave SMTP do Brevo ficam só no painel do Supabase (produção) e em `.env` local, se usada; nunca no cliente nem no repositório.
- O Brevo passa a receber o e-mail das pessoas (suboperador): a Política de Privacidade pode precisar citar. O texto é do dono do produto.
- Limites: Brevo grátis = cerca de 300 e-mails/dia (confira no painel); `rate_limit.email_sent` do Auth em 30/hora (vale só com SMTP próprio).
- Subir para produção só depois do teste de entrega (SPF, DKIM e DMARC verificados): ligar a confirmação antes do SMTP próprio travaria os cadastros (ver `docs/brevo.md` e o plano).
