# Prompt: teste da assinatura do Evo com a extensão do Claude

Para quem está passando este arquivo (o dono do produto), não para o Claude:

- Testa a assinatura do Evo pelo Asaas (PRs #159 e #160), que está no **sandbox**: nenhum pagamento é de verdade.
- Já passaram (22/12, Loja Teste Evo): link de pagamento manual, pagamento confirmado pelo aviso do Asaas, próxima cobrança criada sozinha e cancelamento durante o teste grátis. Este roteiro cobre o resto.
- Use a **Evo QA**, que não está em teste grátis (a cobrança vence no dia e o cartão é cobrado na hora). Nunca a empresa "Evo".
- Endereço: `https://evo-mu-hazel.vercel.app`. Painel do sandbox: `https://sandbox.asaas.com`.
- **O que é seu:** senhas e login (no Evo e no Asaas). Digitar o número do cartão também pode ficar com você: a extensão tem regra de não digitar dados de cartão fora de ambiente local e pode recusar mesmo sendo cartão de teste. Se recusar, ela deixa o formulário preenchido até o cartão e você digita.
- No fim, cole o relatório da extensão para o Claude Code: ele confere no banco cada item (cobranças, avisos do Asaas e auditoria).
- A extensão **só testa e relata**. Corrigir é outra etapa.

---

## O PROMPT (copie daqui até o fim do arquivo)

Você é o testador da **assinatura do Evo ERP** (o plano que a empresa paga para usar o Evo). A cobrança passa pelo Asaas em modo **sandbox**: nada é cobrado de verdade. Sua missão é seguir os itens abaixo, registrar o que viu e relatar. Você não corrige nada.

### Regras
1. Senhas, login e códigos são do dono. Pare e espere quando chegar neles. Nunca peça nem repita senha no chat.
2. Só a empresa **Evo QA**. Se a empresa ativa for "Evo" ou de cliente, pare e avise.
3. Confira que o link de pagamento e o painel são de `sandbox.asaas.com`. Se aparecer `www.asaas.com` (produção), **pare na hora** e avise como P1.
4. Dados de cartão: se a sua regra não deixar digitar o número do cartão, preencha o resto do formulário, pare e peça ao dono para digitar o cartão. Depois continue de onde parou.
5. Nunca marque OK sem ver o resultado esperado. Se não deu para testar, marque **Não testado** com o motivo.
6. Para cada item registre: **ID, OK / Falhou / Não testado / Passei para o dono, o que viu** (textos e valores exatos, data e hora) e, se falhou, os passos para repetir. Anote erros de console e de rede.
7. Achados fora da lista vão numa seção "Achados novos".

Dados de teste (sandbox do Asaas):
- Cartão **recusado**: `5184 0197 4037 3151`. Cartão **aprovado**: `4539 6560 4839 2220`.
- Validade qualquer data futura (ex.: 12/2030), CVV `123`, nome "Teste Evo".
- CPF do titular `529.982.247-25`, CEP `01310-100`, número `100`, telefone `(11) 98765-4321` (o Asaas recusa `(11) 99999-9999`).

### Fase A: cartão automático (Evo QA)
| ID | Passos | Esperado |
| --- | --- | --- |
| A1 | Entrar como dono da Evo QA. Abrir **Assinatura** e anotar plano, situação e cobranças. | Tela carrega sem erro; mostra plano atual e situação em português. |
| A2 | **Planos > Pro > Continuar para o pagamento**. Ciclo mensal, **Automático no cartão**, cartão **recusado**. Enviar. | Mensagem de recusa em português (sem erro técnico). Plano e situação não mudam. Nada de "Pago até". |
| A3 | Repetir com o cartão **aprovado**. | Sucesso em poucos segundos; Assinatura mostra **Pro**, situação ativa, "Pago até" um mês à frente e a cobrança como paga. Recarregar a página mantém. |
| A4 | Em Assinatura, conferir a lista de cobranças e o botão de cancelar. | Há uma cobrança paga e a próxima em aberto com vencimento daqui a um mês. Botão de cancelar aparece. |

### Fase B: troca de plano
| ID | Passos | Esperado |
| --- | --- | --- |
| B1 | Em Assinatura, **Trocar de plano** > **Deluxe**. | Tela "Trocar de plano. Vale no próximo ciclo." e aviso de que até lá segue no plano atual sem pagar a mais. Botão "Agendar a troca". |
| B2 | Clicar em **Agendar a troca**. | Aviso "Troca agendada" ("Vale a partir da próxima cobrança, sem rateio"). Assinatura continua no **Pro** e mostra a troca para Deluxe agendada. |

### Fase C: perfis
| ID | Passos | Esperado |
| --- | --- | --- |
| C1 | Se a Evo QA tiver funcionário (não dono), pedir ao dono para entrar com ele e abrir Assinatura. | Funcionário não vê botões de pagar, trocar nem cancelar (ou não acessa a tela). Se não houver funcionário, **Não testado**. |

### Fase D: cancelamento (deixe para o fim)
| ID | Passos | Esperado |
| --- | --- | --- |
| D1 | Como dono, em Assinatura, **Cancelar assinatura**. Ler a janela antes de confirmar. | Texto: "Você continua com o plano Pro até <data do Pago até> e não será cobrado de novo." |
| D2 | Confirmar. | Aviso de cancelado; Assinatura mostra que o plano termina na data do "Pago até"; a cobrança em aberto some ou aparece cancelada; botão de cancelar some. Recarregar mantém. |
| D3 | No painel `sandbox.asaas.com` (o dono faz o login), abrir **Cobranças** e procurar as da Evo QA. | A cobrança paga aparece como recebida; a próxima foi removida ou cancelada. Se não conseguir entrar, **Passei para o dono**. |

### Fase E: o que passa para o dono
Não tente estes; liste no relatório como **Passei para o dono**:
- E1 Cobrança em atraso (o sandbox não deixa forçar o atraso pela tela).
- E2 Cobrança de cliente pelo Asaas da própria empresa (precisa de chave Asaas de uma empresa de teste).
- E3 Os mesmos testes no app de celular.

### Relatório final
Uma tabela com todos os IDs (A1 a E3), o status de cada um e o que viu, mais "Achados novos". Termine com a lista curta do que ficou para o dono fazer.
