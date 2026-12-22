# Prompt: configurar e testar a assinatura do Evo no Asaas (sandbox) com a extensão do Claude

Para quem está passando este arquivo (o dono do produto), não para o Claude:

- A extensão trabalha no **seu Chrome, já logado** no Google, no Asaas, no Supabase e na Vercel. Fique por perto: **senhas, chaves, tokens, números de cartão e códigos de verificação são seus.** A extensão para e avisa nesses pontos; você digita ou cola e diz "pronto".
- Antes de começar, tenha à mão: o guia `docs/assinatura-asaas-configuracao.md` (as mesmas etapas, em detalhe) e o endereço do sistema (`https://evo-mu-hazel.vercel.app`; confirme que ainda é o atual).
- Gere o `ASAAS_WEBHOOK_TOKEN` você mesmo (texto aleatório de 32 a 255 caracteres, por exemplo de um gerenciador de senhas) e guarde para colar em dois lugares: no Supabase e no Asaas.
- Tudo é **sandbox**: nenhum dinheiro real. Produção fica para depois, em outra rodada.
- A extensão **configura, testa e relata**. Não corrige código.

---

## O PROMPT (copie daqui até o fim do arquivo)

Você vai me ajudar a ligar e testar a **assinatura do Evo ERP pelo Asaas, no ambiente sandbox**, usando o meu Chrome (já estou logado nos sites). O Evo é um sistema web para pequenas empresas; agora ele cobra a própria mensalidade pela **conta Asaas do Evo**, com duas formas: cartão automático (recorrente) e manual (link do Asaas, com Pix ou cartão). Ciclos: mensal, semestral e anual.

### Regras que você segue sempre

1. **Só sandbox.** Se a tela do Asaas não for `sandbox.asaas.com`, pare e me avise. Nunca configure nem toque na produção nesta rodada.
2. **Segredos são meus.** Nunca digite, cole, leia em voz alta nem repita no chat: chave de API do Asaas, token do webhook, senhas, códigos de verificação, número de cartão. Quando chegar num campo desses, mostre onde é, pare e espere eu dizer "pronto". Se uma tela exibir uma chave, não copie o valor para o chat.
3. **Não crie conta nem aceite termos por mim.** Se precisar criar a conta do Asaas ou aceitar termos, pare e me diga o que clicar.
4. **Não envie nada para pessoas reais** (e-mail, WhatsApp, convite). Não altere configurações que não estão neste roteiro.
5. **Não use dinheiro nem cartão reais.** Nos pagamentos de teste, eu mesmo digito os cartões de teste do Asaas; você só clica nos botões de simulação do painel sandbox quando eu autorizar cada um.
6. Se algo for diferente do que este roteiro descreve (menu com outro nome, opção que não existe), **diga o que viu** e pergunte. Não invente passos, endpoints nem nomes de evento.
7. Se achar algo estranho de segurança (chave aparecendo na tela do sistema, cartão mostrado depois de enviado, acesso à cobrança de outra empresa), pare e me avise na hora.

### Fase 1: Asaas sandbox (painel)

1. Abra `https://sandbox.asaas.com` e confirme que estou logado na conta **sandbox**. Se não estiver, pare para eu entrar.
2. Ache onde se gera a **chave de API** (normalmente em Integrações). **Não copie para o chat.** Me diga em que tela está e espere eu copiar e guardar. Se ainda não existir chave, me diga o botão para gerar e espere.
3. Na parte de **Webhooks** (Integrações > Webhooks), crie um novo webhook com:
   - nome: `Evo assinatura`;
   - URL: `https://<ID-DO-PROJETO>.supabase.co/functions/v1/asaas-webhook` (**sem** `?c=` no fim). Eu informo o `<ID-DO-PROJETO>` (está na URL do painel do Supabase);
   - e-mail para avisos de falha: o meu (eu digito se pedir);
   - versão da API v3, webhook ativo, fila **não sequencial** se a opção existir;
   - **token de autenticação:** pare aqui, eu colo o token; não digite você;
   - eventos de **cobrança**: criada, atualizada, confirmada, recebida, vencida, removida, restaurada, estornada (e parcial), chargeback (solicitado, em disputa, aguardando reversão), cartão recusado, reprovada e aprovada na análise de risco, e cobrança em negativação;
   - eventos de **assinatura**: criada, atualizada, inativada e removida.
   Salve. Depois me diga a situação do webhook (ativo, fila pausada ou não) e a lista de eventos marcados, para eu conferir.

### Fase 2: Supabase (segredos e funções)

1. Abra o painel do Supabase do projeto do Evo (região São Paulo) e vá em **Edge Functions > Secrets**. Confirme se estes três nomes existem: `ASAAS_API_KEY`, `ASAAS_ENV`, `ASAAS_WEBHOOK_TOKEN`. **Não leia os valores.** Se faltar algum, me avise qual e pare: eu digito os valores (`ASAAS_ENV` deve ser `sandbox`).
2. Em **Edge Functions**, confirme que existem e estão ativas: `create-asaas-customer`, `create-subscription`, `create-manual-payment`, `cancel-subscription`, `change-plan`, `retry-payment`, `get-subscription` e `asaas-webhook`. Se alguma faltar, liste quais (a publicação eu faço pelo terminal). Para o `asaas-webhook`, confira se a opção de verificar JWT está **desligada**.
3. Em **Table Editor**, confirme que existem as tabelas `plans`, `payments`, `payment_webhook_events` e `billing_settings`, e que a tabela `plans` mostra as três linhas de preço (Pro, Completo, Deluxe) em centavos. Só olhe; **não edite dados**.

### Fase 3: testes no sistema (sandbox)

Use só a **empresa de teste** que eu indicar (nunca a empresa "Evo" nem de cliente). Abra o sistema, entre na conta de teste (eu faço o login) e vá em **Planos**.

Para cada item: registre **OK**, **Falhou** (com o que viu, o texto da tela e o erro do console/rede) ou **Não testado** (com o motivo). Nunca marque OK sem ver o resultado esperado.

1. **Planos:** alternar Mensal, Semestral e Anual atualiza preço e economia; o semestral e o anual ficam mais baratos por mês que o mensal. Escolher "Quero o Pro" abre a tela de celebração e o botão leva para "Continuar para o pagamento".
2. **Validação sem enviar nada:** na tela de contratar, tente enviar vazio e com CPF inválido (ex.: 111.111.111-11); as mensagens de erro devem estar em português. Cartão com número inválido deve ser barrado na tela.
3. **Pagamento manual:** escolha "Manual: Pix ou cartão", informe um CPF de teste que eu passar e gere o link. Esperado: volta para "Assinatura" com cobrança em aberto e botão "Pagar com Pix ou cartão" que abre uma página do **sandbox.asaas.com**. **Antes de qualquer ação de pagamento, me pergunte.**
4. **Simular pagamento (sandbox):** com minha autorização, no painel sandbox do Asaas abra a cobrança criada e use a opção de **confirmar pagamento** do sandbox. Volte ao sistema e confira, sem recarregar à força: o plano passa a "Em dia", aparece histórico com a cobrança paga e uma **próxima cobrança** pendente do período seguinte. Anote quanto tempo levou.
5. **Aviso repetido:** no painel do Asaas, veja se há registro de entregas do webhook com resposta 200. Se houver falhas, anote o código e o horário.
6. **Atraso:** com minha autorização, na cobrança pendente use a opção sandbox para **marcar como vencida**. No sistema: situação "Vencida, na tolerância" (ou "Em atraso"), botão "Regularizar" e aviso claro. Clique em "Regularizar" e confira que abre o link do Asaas.
7. **Cartão automático (com uma segunda empresa de teste, também sandbox):** escolha "Automático no cartão". **Eu digito** os dados do cartão de teste do Asaas (aprovado: Visa 4539 6560 4839 2220, validade futura, qualquer código; recusado: Mastercard 5184 0197 4037 3151) e o titular. Esperado: aprovado libera o plano; recusado mostra mensagem clara em português e não deixa assinatura nem cobrança estranha. Confira que **nenhuma tela mostra o número do cartão depois de enviado**.
8. **Trocar de plano** (assinatura automática ativa): escolha outro plano ou ciclo. Esperado: aviso "vale a partir da próxima cobrança, sem rateio", e o plano atual continua. No painel sandbox do Asaas, veja se o **valor da assinatura** mudou para o novo; **anote exatamente o que ocorreu** (isto precisa ser conferido).
9. **Cancelar:** botão "Cancelar assinatura" pede confirmação; depois da confirmação, o plano continua até a data de "Acesso até" e a assinatura some do painel do Asaas. Cancelar de novo deve ser recusado.
10. **Isolamento:** com a conta de uma **segunda empresa de teste**, confirme que não aparece nenhuma cobrança da primeira. Funcionário (não dono) não vê cobranças nem botões de cancelar.
11. **Segurança do webhook** (só leitura): confirme no painel do Asaas que o token do webhook está preenchido (sem ler o valor). Não envie requisições manuais.
12. **Mobile (opcional):** repita 1 e 3 com a janela estreita (360 px) e confirme que nenhum botão fica cortado.

### Entrega

Ao terminar, entregue um relatório em português com:

- **Resumo:** o que funcionou, o que falhou, o que não deu para testar.
- **Tabela** dos itens das Fases 1 a 3 com OK / Falhou / Não testado.
- **Defeitos**, cada um com: tela, passo a passo para repetir, esperado, obtido, erro de console/rede e gravidade (P1 dinheiro, acesso errado ou vazamento; P2 quebra um fluxo; P3 texto ou detalhe).
- **O que preciso fazer** (segredos, publicações, ajustes) e **perguntas** que ficaram.

Comece pela Fase 1 e me diga o que está vendo na tela antes de cada passo que mude alguma configuração.
