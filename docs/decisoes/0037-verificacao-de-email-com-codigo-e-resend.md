# 0037 — Verificação de e-mail com código e link, e-mails do login pelo Resend

Data: 19/12/2026 (atualizada em 20/12/2026) · Atualiza a [0006](0006-auth-supabase.md)

## Decisão
- **Confirmação obrigatória.** `enable_confirmations` ligado: quem se cadastra (web ou app) só entra depois de confirmar que o e-mail é dele. Antes disso não há sessão e nada do sistema abre (`accept_invite` e `my_pending_invites` já exigiam `email_confirmed_at`).
- **Código de 6 dígitos como caminho principal, link como alternativa.** O e-mail de confirmação traz o código e um botão. O código é digitado no passo "Confirme seu e-mail" do cadastro e do login (`verifyOtp({ email, token, type: 'signup' })`), igual na web e no app, sem deep link. O botão abre `https://<domínio>/confirmar?token_hash=…&type=signup` (`verifyOtp({ token_hash, type })`), que funciona em qualquer aparelho e sem PKCE.
- **Login sem confirmar** (`email_not_confirmed`): a tela de login abre o mesmo passo do código para aquele e-mail, com "Reenviar código".
- **Reenvio** com intervalo de 60 s (`max_frequency` do Auth, espelhado em `REENVIO_CODIGO_SEGUNDOS` no `packages/core`). Código vale 1 hora (`otp_expiry`).
- **E-mails pelo Resend via SMTP do Supabase Auth** (`smtp.resend.com:465`, usuário `resend`, senha = chave de envio restrita ao domínio). Sem código nem Edge Function. Remetente em subdomínio só para e-mail (ex.: `Evo <nao-responda@send.<domínio>>`) para proteger a reputação do domínio principal. Cobre confirmação, recuperação de senha, aviso de senha alterada, troca de e-mail e convite de funcionário, todos com modelos em português em `supabase/templates/`.
- **Histórico do provedor:** a primeira versão usava o Resend (19/12/2026); trocou para o Brevo no mesmo dia; em 20/12/2026 o dono decidiu voltar ao Resend, já com domínio próprio. Nenhum código muda entre os provedores, só a configuração de SMTP.
- **Recuperação de senha** segue por link (`/nova-senha` na web, `evo://nova-senha` no app). Na confirmação, a página `/confirmar` oferece "Abrir o app" quando aberta num celular.
- **Local e CI** continuam no Mailpit; os testes Playwright leem o código lá. Nenhuma migration.

## Por que não o e-mail embutido do Supabase
Ele só entrega para membros da organização do projeto, com limite baixo por hora e sem garantia. Serve para testar, não para cadastro aberto.

## Por que não o Send Email Hook
Um hook (Edge Function chamando a API do Resend) daria mais controle (React Email, logs próprios), mas traz código, segredo e um ponto de falha a mais, sem ganho para o que o PDF pede no login. Fica para os e-mails fora do login (avisos de assinatura, financeiros e das empresas para seus clientes), tratados à parte em `docs/plano-emails-avisos.md`.

## Por que código e link
No app, o link depende de deep link (`evo://`), que falha no Expo Go, em alguns leitores de e-mail e quando a pessoa abre o e-mail no computador tendo se cadastrado no celular. O código funciona em todos esses casos.

## Consequências
- A chave de envio do Resend fica só no painel do Supabase (produção) e em `.env` local, se usada; nunca no cliente nem no repositório.
- O Resend passa a receber o e-mail das pessoas (suboperador): a Política de Privacidade pode precisar citar. O texto é do dono do produto.
- Limites: o plano grátis do Resend é pequeno (cerca de 100 e-mails por dia; confira no painel) e `rate_limit.email_sent` do Auth fica em 30/hora (vale só com SMTP próprio).
- Subir para produção só depois do teste de entrega (SPF, DKIM e DMARC verificados): ligar a confirmação antes do SMTP próprio travaria os cadastros (ver `docs/resend.md` e o plano).
