# Teste ponta a ponta da cobrança (sem chave do Asaas)

Roda as Edge Functions de assinatura contra o banco local e um Asaas de mentira (`mock-asaas.mjs`).
Não usa nenhum dado de produção nem chave real.

1. `supabase start` (e `supabase db reset` se for a primeira vez).
2. Crie `supabase/.env.e2e.local` com:
   ```
   ASAAS_API_KEY=chave-de-teste
   ASAAS_ENV=sandbox
   ASAAS_TEST_BASE_URL=http://host.docker.internal:4010/v3
   ASAAS_WEBHOOK_TOKEN=token-local-de-teste-0123456789abcdef0123456789
   ```
3. Terminal 1: `node supabase/tests/e2e/mock-asaas.mjs`
4. Terminal 2: `supabase functions serve --env-file supabase/.env.e2e.local`
5. Terminal 3: `node supabase/tests/e2e/run-billing-e2e.mjs`

`ASAAS_TEST_BASE_URL` só vale com `ASAAS_ENV=sandbox` e só para `localhost`, `127.0.0.1` e `host.docker.internal`.
