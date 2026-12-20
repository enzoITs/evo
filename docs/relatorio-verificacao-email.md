# Relatório — Verificação de e-mail com Brevo (web e app)

**Provedor:** o plano falava em Resend, o relatório foi escrito com o Brevo (19/12/2026) e em 20/12/2026 o dono voltou ao Resend (`docs/resend.md`). Só a configuração de SMTP e os docs mudam; onde este relatório diz Brevo, leia Resend.

Data: 19/12/2026 · Branch: `feat/verificacao-email` · Plano: [plano-verificacao-email.md](plano-verificacao-email.md) · ADR: [0037](decisoes/0037-verificacao-de-email-com-codigo-e-resend.md)

## O que foi entregue (T1 a T6 e T8; T0 e T7 são do dono)
- **T1** `supabase/config.jsonc`: confirmação ligada, reenvio a cada 60 s, código de 6 dígitos que vale 1 h, `email_sent` em 30/h (vale só com SMTP próprio), bloco `smtp` do Brevo comentado. Cinco modelos em português em `supabase/templates/` (confirmação com código e botão, recuperação, senha alterada, troca de e-mail e convite). `.env.example` com `BREVO_SMTP_LOGIN` e `BREVO_SMTP_KEY` comentados.
- **T2** `packages/core`: `verifyCodeSchema` (aceita "123 456" e "123-456"), `REENVIO_CODIGO_SEGUNDOS`, erros novos em português (código errado, vencido, reenvio cedo demais) e `parseAuthLink` lendo `token_hash`. Vitest: 264 passam.
- **T3** `verifySignupCode`, `resendConfirmation` e `verifyEmailLink` no store da web e em `packages/data`; `AuthError` passa a carregar o `code`.
- **T4 Web:** passo "Confirme seu e-mail" (campo do código com `autocomplete="one-time-code"`, reenvio com contador, "Trocar e-mail") em `/cadastro` e em `/login` (quando volta `email_not_confirmed`). **Tela nova `/confirmar`** (destino do botão do e-mail): carregando, sucesso e erro com "Mandar outro código".
- **T5 App:** o mesmo passo (`PassoCodigo`) em `cadastro.tsx` e `entrar.tsx`, com `textContentType="oneTimeCode"`, alvos de 48 px e reenvio com contador. Sem deep link novo. Feito no app atual (o branch `chore/app-tipos-banco` ainda não está na `main`).
- **T6 Testes:** o helper `cadastrar` do Playwright lê o código no Mailpit. Testes novos: código errado, "trocar e-mail", login sem confirmar com reenvio, link `/confirmar` entra e link usado mostra o erro, link inválido deixa pedir outro código. O job de e2e do CI já subia o Mailpit (só o job `banco` o exclui), então o CI não mudou. Sem migration; pgTAP continua passando (48 arquivos, 845 testes).
- **T8** ADR 0037, atualização da 0006, `CLAUDE.md` e o passo a passo do dono em [resend.md](resend.md).

## Verificado
- Playwright completo no Supabase local: 53 testes, todos passando (um falhou no começo porque o banco local estava desatualizado; passou depois de recriar o banco).
- typecheck dos 5 pacotes, Vitest do core, lint do app e dos arquivos alterados. O `pnpm lint` do `@evo/core` não roda nesta máquina (eslint não instalado no pacote), é anterior a este trabalho.
- **Não verificado:** entrega real pelo Brevo (caixa de entrada x spam), o app em celular/emulador e a página `/confirmar` com o e-mail aberto no celular.

## Como testar, passo a passo
**Web (local, com `supabase start` e Mailpit em http://127.0.0.1:54324):**
1. `/cadastro`, preencha e crie a conta. Aparece "Confirme seu e-mail".
2. No Mailpit, abra o e-mail e digite o código de 6 números. Você entra e segue para `/empresa`.
3. Repita o cadastro e, em vez do código, clique em "Confirmar e-mail" no e-mail: abre `/confirmar` e entra. Clique no mesmo botão de novo: "venceu ou já foi usado".
4. Cadastre sem confirmar, vá em `/login` e entre com a senha: abre o passo do código. "Reenviar código" libera depois de 60 s.
**App:** mesmos passos 1, 2 e 4 nas telas Cadastro e Entrar; o código também vale no celular (o iPhone sugere o código do e-mail).

## Pendências (precisam de você)
1. **T0:** criar a conta e o domínio no Brevo, validar o remetente e gerar a chave SMTP (siga [resend.md](resend.md)).
2. **Pergunta 3 do plano:** qual domínio será o remetente. Usei `mail.SEU-DOMINIO` como exemplo.
3. **T7 (produção):** SMTP, modelos, Redirect URLs e, por último, ligar "Confirm email"; teste de ponta a ponta com e-mail real. Antes, conferir por SQL de leitura se há contas sem `email_confirmed_at`. Não mexi na produção.
4. A Política de Privacidade talvez precise citar o Brevo como suboperador (texto é seu).
5. Decidir como entregar: os commits estão todos neste branch (um por tarefa). Se preferir um PR por tarefa, separo.

## Riscos
- Ligar "Confirm email" antes do SMTP do Brevo e do teste de entrega trava os cadastros (limite baixo do SMTP padrão). Siga a ordem de [resend.md](resend.md).
- A migration `20261214000600` e outras usam `\n` nas correções de função e falham em checkout com CRLF (Windows); para recriar o banco local nesta máquina, converta as migrations para LF. Não afeta o CI (Linux).
- No app, a confirmação é pelo código; o botão do e-mail abre `/confirmar` no navegador e, num celular, oferece "Abrir o app" (`evo://entrar`). Links `evo://` direto no e-mail não são usados porque Gmail e outros leitores bloqueiam esse tipo de link.
