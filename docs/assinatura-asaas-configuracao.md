# Assinatura do Evo pelo Asaas: como configurar e testar

Decisões em `docs/decisoes/0039-assinatura-do-evo-via-asaas.md`. Este guia é o passo a passo do dono do produto.

## 1. Segredos (Supabase > Edge Functions > Secrets)

| Nome                  | Valor                                  | Observação                                                                         |
| --------------------- | -------------------------------------- | ---------------------------------------------------------------------------------- |
| `ASAAS_API_KEY`       | chave de API da **conta Asaas do Evo** | Sandbox primeiro. A chave é da conta, nunca vai para o repositório nem para o app. |
| `ASAAS_ENV`           | `sandbox` ou `production`              | Se faltar, vale `sandbox`. Em produção, troque junto com a chave.                  |
| `ASAAS_WEBHOOK_TOKEN` | texto aleatório de 32 a 255 caracteres | Não use a chave de API. Gere um valor longo e único.                               |

`ASAAS_TEST_BASE_URL` existe só para o teste local (aponta para o Asaas de mentira) e só vale com `ASAAS_ENV=sandbox` em `localhost`, `127.0.0.1` ou `host.docker.internal`. Não configure no projeto real.

Comando de exemplo (troque pelos seus valores):

```powershell
supabase secrets set ASAAS_API_KEY="..." ASAAS_ENV="sandbox" ASAAS_WEBHOOK_TOKEN="..."
```

**Dados comerciais da conta (obrigatório para o cartão):** no painel do Asaas, preencha todos os dados comerciais da conta do Evo, com CPF ou CNPJ, e espere a aprovação. Sem isso o link manual funciona, mas o cartão automático é recusado com "Necessário preenchimento do CPF/CNPJ no cadastro para criação de cobranças de cartão de crédito". Vale para o sandbox (aprovação automática) e para a produção, que são contas separadas.

## 2. Publicar

1. Aplicar a migration `20261221000200_assinatura_asaas.sql` (`supabase db push`).
2. Publicar as funções: `create-asaas-customer`, `create-subscription`, `create-manual-payment`, `cancel-subscription`, `change-plan`, `retry-payment`, `get-subscription` e `asaas-webhook`.
3. O `asaas-webhook` precisa de `--no-verify-jwt` (já marcado em `supabase/config.jsonc`).

## 3. Webhook no painel do Asaas

Faça **no sandbox** primeiro e repita na produção (os dois são independentes).

1. Asaas > Integrações > Webhooks > novo webhook.
2. URL: `https://<seu-projeto>.supabase.co/functions/v1/asaas-webhook` (**sem** `?c=`; com `?c=` é o webhook de cobrança das empresas clientes, outra coisa).
3. Token de autenticação: o mesmo valor de `ASAAS_WEBHOOK_TOKEN`.
4. Versão da API: v3. Webhook ativo. Se o painel oferecer envio sequencial ou não sequencial, escolha o **não sequencial** (o Evo não depende da ordem).
5. Eventos de cobrança: criada, atualizada, confirmada, recebida, vencida, removida, restaurada, estornada (e parcial), chargeback (solicitado, em disputa, aguardando reversão), cartão recusado, reprovada ou aprovada na análise de risco, cobrança em negativação.
6. Eventos de assinatura: criada, atualizada, inativada e removida.
7. O Asaas só considera entregue o HTTP 200. Depois de 15 falhas seguidas ele **pausa a fila**: se acontecer, corrija a causa e reative no painel.

## 4. Preços e tolerância

- Preços: tabela `plans` (centavos). Mudou preço? Faça uma migration que atualize a tabela **e** `packages/core/src/plans.ts` (o teste `plans.test.ts` falha se ficarem diferentes).
- Tolerância depois do vencimento (padrão 7 dias): `update public.billing_settings set grace_days = 3;`.

## 5. Teste no sandbox (sem dinheiro de verdade)

Use só o sandbox. Nada disso mexe na produção.

1. Conta de teste com teste grátis vencido (ou use uma nova e aguarde o teste). Abra **Planos > Quero o Pro > Continuar para o pagamento**.
2. **Cartão automático:** cartão aprovado de teste do Asaas (por exemplo Visa 4539 6560 4839 2220, qualquer validade futura e CVV). Resultado esperado: plano liberado; em `payments` uma cobrança confirmada. Cartão recusado (Mastercard 5184 0197 4037 3151): mensagem de recusa e nada gravado.
3. **Manual:** gere o link, abra, escolha Pix ou cartão. Para simular o pagamento no sandbox use o painel ou `POST /v3/sandbox/payment/{id}/confirm`. Esperado: plano liberado e a cobrança do próximo período criada.
4. **Atraso:** `POST /v3/sandbox/payment/{id}/overdue`. Esperado: situação "vencida/tolerância", botão Regularizar.
5. **Cancelar:** plano segue até o fim do período; recorrência some do Asaas.
6. **Webhook inválido:** `curl -X POST .../asaas-webhook -H "asaas-access-token: errado" -d "{}"` deve dar 401.
7. **Trocar de plano** (automático): confira no Asaas se o valor da assinatura mudou (a documentação é contraditória; veja a ADR 0039).
8. Antes de ir para produção: troque `ASAAS_API_KEY` e `ASAAS_ENV`, recrie o webhook na conta de produção e limpe do banco as assinaturas e cobranças de sandbox (`asaas_env = 'sandbox'`).

## 6. Teste local sem Asaas

Veja `supabase/tests/e2e/README.md`. Roda as Edge Functions de verdade contra um Asaas de mentira, sem chave e sem rede.

## 7. Se algo der errado

- Evento com problema: `select * from payment_webhook_events where status in ('failed','ignored') order by created_at desc;` (só `service_role`).
- Cobrança parada: o dono pode usar "Já paguei, conferir" na tela de Assinatura; ela consulta o Asaas direto.
- Chave inválida ou vencida: as funções devolvem "não deu para falar com o servidor de pagamentos"; o aviso do log não mostra a chave.
