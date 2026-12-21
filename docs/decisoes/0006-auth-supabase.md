# 0006 — Autenticação (T5)

Data: 06/12/2026

## Decisão
- Supabase Auth com e-mail e senha. Senha mínima de 8 no cadastro (e no `config` do Supabase); o login aceita 6 por compatibilidade com o padrão do Supabase.
- Web: o store `useAuth` (zustand) do evo-frontend manteve a API e passou a usar o Supabase por baixo; as telas de login e cadastro só perderam a conta de demonstração. Nova tela `/nova-senha` (destino do link de recuperação, mesmo visual do card de login) porque o PDF exige recuperação de senha e não havia tela.
- App: `AuthProvider`/`useAuth` em `packages/data` (reutilizável), sessão no SecureStore com valor partido em pedaços (limite de ~2 KB por item), telas Entrar, Cadastro, Recuperar e Nova senha. A recuperação abre o app pelo link `evo://nova-senha` e entra com os tokens do link.
- NativeWind 4 + Tailwind 3 no app, com os tokens de `packages/ui-tokens/tokens.json` (fonte única, lida também pelo preset do Tailwind). `node-linker` hoisted agora fica em `pnpm-workspace.yaml` (pnpm 12 ignora `.npmrc`).
- Conta nova guarda nome, negócio e telefone em `user_metadata`; a criação da empresa é a T6.

## Configuração exigida no projeto Supabase remoto
Site URL = domínio do app; Redirect URLs só com `https://app.evosistema.com.br/**`, `https://evo-*-ch-ina.vercel.app/**` (previews do próprio time) e `evo://**`. **Nunca** `https://*.vercel.app/**`: qualquer pessoa publica um site em `vercel.app`, e um link de "esqueci a senha" com `redirect_to` para lá entregaria os tokens da vítima (corrigido em 21/12/2026, ver `docs/plano-seguranca-login.md`). Limite de entradas por IP: 15 a cada 5 min; senhas vazadas (HaveIBeenPwned) bloqueadas, se o plano permitir; confirmação de e-mail ligada; senha mínima 8; SMTP próprio antes de abrir para clientes (limite do SMTP padrão é baixo).

## Atualização (19/12/2026)
A confirmação de e-mail por código e link e o envio pelo Resend (SMTP próprio) foram implementados na [ADR 0037](0037-verificacao-de-email-com-codigo-e-resend.md); a recuperação de senha continua pelo link `evo://nova-senha`.

## Pendências
O fluxo de recuperação por deep link foi validado só no navegador (Expo web) e por testes do parser; falta testar em aparelho Android/emulador (build EAS, T8).
