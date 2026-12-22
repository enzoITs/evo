# Relatório: assinatura do Evo pelo Asaas

Branch `feat/assinatura-asaas` (nada commitado ainda). Decisões: `docs/decisoes/0039-assinatura-do-evo-via-asaas.md`. Passo a passo de configuração: `docs/assinatura-asaas-configuracao.md`.

## O que foi entregue
- **Banco** (`20261221000200_assinatura_asaas.sql`): `plans` (preços por ciclo), `payments`, `payment_webhook_events`, `billing_settings` (tolerância), colunas novas em `subscriptions`, ciclo semestral, estado calculado no banco (`subscription_state`), funções `billing_*` e RLS (dono vê só as cobranças da própria empresa; o front não altera nada financeiro).
- **Edge Functions**: `create-asaas-customer`, `create-subscription` (cartão, recorrente), `create-manual-payment` (link Pix ou cartão do Asaas), `cancel-subscription`, `change-plan`, `retry-payment`, `get-subscription` e o ramo de cobrança do Evo no `asaas-webhook` (o ramo antigo, com `?c=`, não mudou).
- **Regras**: preço sempre do banco; idempotência (clique duplo, pedido repetido, evento repetido, próximo vencimento único); estado lido do Asaas a cada aviso; acesso liberado só por pagamento confirmado; tolerância configurável; cancelamento até o fim do período; troca de plano no próximo ciclo; primeira cobrança no fim do teste.
- **Web**: `/planos` com mensal, semestral e anual e economia por ciclo; `/assinatura/contratar` (ciclo, forma de pagamento, cartão e titular, CPF/CNPJ); `/assinatura` com situação, próximo vencimento, cobrança em aberto (pagar, regularizar, conferir), histórico, cancelar e consulta automática depois de pagar. Painel `/admin` aceita o ciclo semestral.
- **App**: telas `contratar` e `assinatura` equivalentes, planos com os três ciclos, atalho em Configurações.
- **Dados**: hooks em `packages/data/src/billing.tsx`.

## Testes executados (tudo local, nada na produção)
- pgTAP: suíte completa, 50 arquivos, 922 testes, incluindo `assinatura_asaas_test.sql` (73): preços, RLS e permissões, ciclo de vida do pagamento manual, tolerância, evento duplicado ou fora de ordem, estorno, chargeback, cancelamento, pagar durante o teste, isolamento entre empresas.
- Vitest `packages/core`: 43 arquivos, 292 testes.
- Typecheck: core, data, web e mobile sem erro. ESLint sem erro nos arquivos alterados (avisos antigos em arquivos que não toquei).
- **Ponta a ponta local** (`supabase/tests/e2e/`): Edge Functions reais contra um Asaas de mentira, 47 verificações: acesso de outra empresa (403), plano inválido, CPF inválido, webhook sem token ou com token errado (401), preço adulterado ignorado, pedido repetido, pagamento confirmado + evento duplicado + aviso fora de ordem, próxima cobrança criada, atraso e regularização, estorno, cartão recusado, cartão aprovado, número de cartão ausente de banco e logs, segunda assinatura recusada, troca de plano, cancelamento.

## Pendências e riscos (precisam do dono)
1. **Nenhum teste contra o Asaas real foi feito**: depende da sua chave do sandbox. Veja a seção 5 do guia de configuração.
2. **`PUT /subscriptions/{id}` e o campo `value`**: a documentação do Asaas é contraditória. A troca de plano depende disso; confira no sandbox.
3. **Cartão passa pela nossa Edge Function** até o Asaas (nunca é gravado nem logado). Isso muda o escopo de PCI; confirme com quem cuida disso. O modo manual evita o problema.
4. **Preço do semestral**: usei 5,5× o mensal (Pro R$ 274,45, Completo R$ 604,45, Deluxe R$ 1.044,45); anual segue os preços que já existiam (10×). Confirme ou me diga outros valores.
5. **Tolerância após estorno**: o estorno também respeita os 7 dias de tolerância. Para fechar na hora, `grace_days = 0` (vale para todos os vencimentos).
6. O `docs/prompt-*.md` e `docs/guia-funcoes-e-testes-web.md` que aparecem como não rastreados não são meus.
7. Sugestão para o CLAUDE.md (a decisão é sua): citar a ADR 0039 ao lado da 0027 e incluir "assinatura do Evo pelo Asaas" na lista de entregas da Fase 4.
