# Plano — e-mails de avisos fora do login (rascunho para aprovação)

Data: 20/12/2026 · Depende de: [ADR 0037](decisoes/0037-verificacao-de-email-com-codigo-e-resend.md) e [docs/resend.md](resend.md) (domínio verificado e chave de envio)

**Nada deste plano foi construído.** Ele só cobre o que o dono pediu além do login: notificações financeiras, avisos de assinatura e pagamento, e comunicados da empresa para os clientes dela. Há regras de negócio aqui (quem recebe o quê, quando e com qual texto) que não estão no PDF; por isso as perguntas abaixo precisam de resposta antes de qualquer código.

## O que já existe
- Sino dentro do sistema: tabela `notifications` (tipos `stock_low`, `receivable_due`, `subscription`), `refresh_notifications` e avisos que o usuário pode dispensar.
- Assinatura do Evo: tabela `subscriptions` e limites de plano.
- Cobrança do cliente final pela conta Asaas da própria empresa (ADR 0027): Edge Functions `charge-create`, `charge-cancel`, `asaas-webhook`. O Evo não recebe dinheiro.
- Lembretes de cobrança e aniversário por link `wa.me` (ADR 0028), fila em `reminder_queue`. O sistema não envia a mensagem, só abre o WhatsApp com o texto pronto.
- E-mails do login pelo SMTP do Supabase com o Resend (ADR 0037).

## Proposta técnica (se aprovada)
- **Uma Edge Function `send-email`** chamando a API do Resend com a chave guardada nas secrets (nunca no cliente). Modelos HTML em português reaproveitando a paleta de `supabase/templates/`.
- **Tabela `email_log`** (`company_id`, tipo, destinatário, status, id do Resend, erro) com RLS por empresa, para o dono ver o que foi enviado e para evitar envio duplicado (chave de deduplicação por evento).
- **Disparo por fila + `pg_cron`**: o evento (pagamento recebido, assinatura vencendo...) grava uma linha na fila; uma função agendada chama a Edge Function. Sem enviar e-mail dentro de transação de venda ou de pagamento.
- **Descadastro e preferências:** cada pessoa pode desligar os avisos que não são obrigatórios. E-mail de segurança e de assinatura não desliga.
- Web e app andam juntos: o que aparece em Configurações vale nas duas pontas; o envio em si roda só no servidor.

## Os três grupos pedidos

| Grupo | Quem recebe | Estado |
|---|---|---|
| Avisos de assinatura e pagamento do Evo (teste acabando, assinatura vencendo, pagamento recusado) | Dono da empresa | Precisa de decisão |
| Notificações financeiras (conta a receber vencendo, cobrança paga, caixa) | Dono e, se permitido, gerente | Precisa de decisão |
| Comunicados da empresa para os clientes dela (orçamento, cobrança, aniversário) | Cliente final, com e-mail cadastrado | Precisa de decisão; hoje é só `wa.me` |

## Perguntas para o dono do produto
1. **Assinatura:** quais avisos por e-mail? Sugestão: teste termina em 3 dias; assinatura vence em 3 dias; pagamento não confirmado; assinatura cancelada. Em quantos dias avisar e quantas vezes?
2. **Financeiro:** o e-mail repete o que o sino já mostra (conta a receber vencendo, estoque baixo) ou só avisos novos? Resumo diário ou um e-mail por evento? Só o dono ou também gerente?
3. **Cliente final:** a empresa passa a enviar orçamento, cobrança e lembrete por e-mail além do `wa.me`? Se sim, o remetente é sempre o Evo (`Evo <nao-responda@send.domínio>` com o nome da empresa no texto e o e-mail da empresa em "responder para") ou cada empresa com domínio próprio? Esta segunda opção é bem maior e fica para depois.
4. **Consentimento (LGPD):** para e-mail a cliente final, a empresa precisa avisar que o cliente aceita receber? Há texto de privacidade e de descadastro a definir (é seu, não invento).
5. **Limite de envio:** o plano grátis do Resend é pequeno (confira no painel). Com esses avisos, o volume sobe; aceitar um plano pago do Resend? (fora do PDF, preciso do seu OK).
6. **Quando:** entra em qual fase? Hoje o CLAUDE.md prevê lembretes por `wa.me` na Fase 4; e-mail para cliente final seria extensão. Quer tratar como fase própria?

## Tarefas (só depois das respostas)
- T1 Migration: `email_log`, fila e preferências, com RLS e testes de isolamento entre empresas.
- T2 Edge Function `send-email` + modelos + teste com Mailpit local.
- T3 Avisos de assinatura e pagamento.
- T4 Notificações financeiras.
- T5 Comunicados da empresa ao cliente (telas na web e no app, com o mesmo design).
- T6 Relatório e passo a passo de teste.
