# 0039 — Assinatura do próprio Evo cobrada pelo Asaas

Data: 21/12/2026. Complementa as ADRs 0017 e 0018 (planos e ativação manual) e **não** altera a 0027 (cobrança da empresa ao cliente dela).

## Contexto

Até aqui o plano era contratado por WhatsApp e a equipe do Evo ativava a assinatura à mão (`admin_set_subscription`). A ADR 0027 trata de outra coisa: a conta Asaas **da empresa cliente**, onde o Evo não recebe dinheiro. Agora o Evo precisa cobrar a sua própria mensalidade, na **conta Asaas do Evo**, de forma recorrente e sem passo manual.

## Decisão

- **Duas formas de pagar**, escolhidas pelo dono da empresa:
  - **Automática no cartão:** assinatura recorrente no Asaas (`POST /subscriptions`). O cartão é enviado pela Edge Function `create-subscription` ao Asaas na hora, validado de novo no servidor, e **nunca é gravado nem aparece em log** (nem no Evo, nem nos avisos guardados).
  - **Manual:** uma cobrança por período (`POST /payments`, `billingType: UNDEFINED`). A pessoa abre o link hospedado do Asaas e escolhe Pix ou cartão. Ao confirmar um pagamento manual, o Evo cria a cobrança do período seguinte (índice único por empresa e período evita duplicar). Sem Pix Automático.
- **Ciclos: mensal, semestral e anual**, com a regra "quanto mais meses, mais barato por mês": mensal 1×, semestral 5,5×, anual 10× o preço mensal. Os preços ficam na tabela `plans` (única fonte; a tela e o corpo do pedido nunca mandam valor) e espelhados em `packages/core/src/plans.ts`, com teste que garante a igualdade. O semestral (5,5×) é uma **premissa** a confirmar pelo dono do produto.
- **Quem manda no estado é o Asaas.** Cada aviso (webhook) só diz "a cobrança X mudou": o Evo lê `GET /payments/{id}` e aplica o estado atual. Assim a ordem dos avisos não importa e avisos repetidos não fazem mal.
- **Fonte única do acesso:** `subscriptions` + `payments`, lidos por `subscription_state()` no banco. O front só mostra; nunca altera estado financeiro e nunca libera acesso ao voltar do pagamento (a tela consulta e aguarda a confirmação).
- **Tolerância configurável:** `billing_settings.grace_days` (padrão 7). Venceu → tolerância → volta ao Essencial. Estorno ou chargeback puxam `paid_until` para trás; com a tolerância, o acesso fecha em até `grace_days` dias (use `0` para fechar na hora).
- **Cancelar** marca `cancel_at_period_end`: o plano vale até o fim do período já pago e depois cai no Essencial, sem tolerância. A recorrência é removida no Asaas.
- **Trocar de plano ou ciclo** com assinatura automática vale **a partir do próximo ciclo, sem rateio** (decisão do dono). No manual, a nova cobrança já sai no plano escolhido.
- **Durante o teste grátis**, a primeira cobrança vence no dia seguinte ao fim do teste (decisão do dono): nenhum dia de teste se perde. O pagamento feito durante o teste não muda o status até o teste acabar.
- **Webhook único** `asaas-webhook`: sem `?c=` é o da cobrança do Evo (token em `ASAAS_WEBHOOK_TOKEN`, comparação em tempo constante); com `?c=` segue o caminho antigo da ADR 0027, intocado. O aviso é gravado em `payment_webhook_events` (sem dados de cartão) **antes** de responder 200; falha ao processar devolve 500 para o Asaas reenviar.
- **Segredos só no backend:** `ASAAS_API_KEY`, `ASAAS_ENV` (`sandbox` por padrão ou `production`) e `ASAAS_WEBHOOK_TOKEN`. Sandbox e produção ficam separados pelo ambiente gravado em cada assinatura.

## Consequências

- O cartão passa pela Edge Function a caminho do Asaas (a documentação do Asaas não confirma checkout de cartão por link sem enviar os dados). Isso muda o escopo de PCI do Evo; vale confirmar com o contador/jurídico antes de produção. A alternativa (somente link hospedado) está disponível no modo manual.
- Dois mundos de Asaas convivem: a conta do Evo (esta ADR) e a conta de cada cliente (0027). Tabelas, funções e segredos são separados.
- O endpoint `PUT /subscriptions/{id}` tem documentação contraditória sobre alterar `value`; a troca de plano depende disso e **precisa ser conferida no sandbox**.

## Implementação

- Migration `20261221000200_assinatura_asaas.sql`: `plans`, `payments`, `payment_webhook_events`, `billing_settings`, colunas novas em `subscriptions`, funções `billing_*` (só `service_role`, exceto os "prepare", que checam o dono pelo JWT).
- Edge Functions: `create-asaas-customer`, `create-subscription`, `create-manual-payment`, `cancel-subscription`, `change-plan`, `retry-payment`, `get-subscription` e o ramo novo do `asaas-webhook`. Código comum em `_shared/billing*.ts`.
- Web e app: `/assinatura`, `/assinatura/contratar` (web) e `assinatura`, `contratar` (app); `useBilling` & cia em `packages/data/src/billing.tsx`.
- Testes: pgTAP `assinatura_asaas_test.sql` (73), Vitest em `packages/core`, e teste ponta a ponta local contra um Asaas de mentira em `supabase/tests/e2e/`.
