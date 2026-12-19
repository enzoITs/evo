# Relatório das correções do teste da web

Origem: relatório da extensão do Claude (35 rodadas, 17 e 18/12/2026, empresa "Loja Teste Evo"), sem falha P1, com falhas P2 e muitas P3. Plano: `docs/plano-correcoes-teste-web.md` (T1 a T22). Decisões do dono: D1 a D6, todas na recomendação.

## O que foi entregue
| # | O que mudou | PR |
|---|---|---|
| T1 | Números animados terminam sempre no valor certo. Os "R$ 98,96 em vez de R$ 100" e "Vendido R$ 0,00 em novembro" eram a animação parada com a aba em segundo plano, não conta errada. | #119 |
| T2 | "Primeiros passos" conta produto, cliente, venda e fornecedor nos dados reais (web e app). | #120 |
| T3 | Sangria maior que o dinheiro da gaveta é recusada, com o valor que tem. Mostra "Na gaveta" antes de enviar. Migration `20261219000100`. | #121 |
| T4 | Página "não encontrada" em português; id inválido na rota não vai ao banco. | #122 |
| T5 | "Em estoque 10 contra 15" não reproduziu; ficou um teste que confere o saldo na venda. | #123 |
| T6 | Ctrl K acha cliente, produto, fornecedor e venda por número (web). | #124 |
| T7 | "Está acabando" passa a ser "igual ou abaixo do mínimo" em todo lugar. Migration `20261219000200`. | #125 |
| T8 | Orçamento cancelado pela loja tem situação "Cancelado"; textos da auditoria de orçamento. Migration `20261219000300`. | #126 |
| T9 | Folha com vencimento passado aparece como "Atrasado". | #127 |
| T10 | Desconto maior que o item é avisado e o total nunca fica negativo; lucro potencial mostra o prejuízo. | #128 |
| T11 | Fluxo de caixa: saldo inicial com 0,00 e aviso do primeiro dia negativo. | #129 |
| T12 | Entrada manual de estoque entra na auditoria. Migration `20261219000400`. | #130 |
| T13 | Filtro por forma de pagamento soma só a parte paga naquela forma. | #131 |
| T14 | O aviso de erro do formulário some quando o campo é corrigido. | #132 |
| T15 | Equipe: o erro diz o campo (comissão 0 a 100%, dia 1 a 31, salário). Produto: valor gigante vira aviso no campo. Excluir cliente que já comprou avisa por 10 s com o botão Inativar. | #133 |
| T16 | Quantidade começa vazia (não "0"); limite "No máximo 9.999.999". | #134 |
| T17 | Transferência sem saldo diz "tem 4" (não "4.000"); telefone do fornecedor com máscara na compra; cartão do fiado "em aberto hoje". Migration `20261219000500`. | #135 |
| T18 | Gráficos recebiam centavos e formatavam como reais: o eixo de R$ 231 mostrava "R$ 20 mil". Agora a escala é a certa (Dashboard, relatórios de vendas e de compras). | #136 |
| T19 | Cliques seguidos em módulos entram na fila e a tela muda na hora; nada se perde. | #137 |
| T20 | Contadores do funil seguem a tag; tabela de clientes sem rolagem lateral; funil sem cartões antigos. | #138 |
| T21 | CPF/CNPJ da empresa sem preenchimento automático do navegador. | #139 |

## Conferido e não é defeito
- Saldo "Em estoque" (T5): não reproduziu.
- FOR-05 (link `javascript:`): já era recusado.
- COM-13 (seletor "Somar no estoque de"): é `select` nativo; a ferramenta de teste não clica opções de `select` nativo.
- ORC-14: Pix já vem escolhido na conversão do orçamento; é o padrão.
- CFG-33: CNPJ válido aceito e inválido recusado, como deve ser.
- Sino "Marcar como lidos": o aviso lido continua na lista, mais claro, e a contagem zera; "Limpar tudo" esvazia.
- Perda de dígito em CEP e preço: não reproduzi no código; os limites da T15/T16 evitam o caso do número gigante. Entra no reteste.
- Funil não move sozinho para "Finalizado" (D6): continua manual.

## Como testar (web e app)
1. **Gaveta**: abrir o caixa com R$ 50 e tentar sangria de R$ 80; deve recusar com "Só tem R$ 50,00 na gaveta".
2. **Gráficos**: com uma venda de R$ 231, abrir Relatório de vendas; o eixo vai até uns R$ 250, não "mil".
3. **Equipe**: nova pessoa com comissão 150 e dia 45; os avisos aparecem em cada campo e somem ao corrigir.
4. **Módulos**: Configurações, ligar Funil e Compras em dois cliques seguidos; os dois ficam ligados após recarregar.
5. **Ctrl K** (só web): digitar parte do nome de um cliente ou "venda 3".
6. **Estoque**: "Quantidade que chegou" vem vazio; 99999999999999 mostra "No máximo 9.999.999".
7. **Orçamento**: cancelar pela loja; no link público aparece "Cancelado" e na lista a situação "Cancelado".
8. No app: Caixa (sangria), Financeiro (aviso de saldo negativo), Orçamentos (situação) e Módulos (cliques seguidos).

## Pendências e riscos
- Migration `20261219000500` (T17) só vale na produção depois do merge e de aplicada.
- O reteste (T22) é uma nova rodada da extensão só nesses itens, mais os P2 do resumo; não foi feito.
- Não verificado em navegador por mim: tudo passou por typecheck, lint, Vitest, pgTAP e Playwright no CI, mas a conferência visual é do reteste.
- Termos de uso: o texto vem do dono do produto; continua pendente.
- Não cobertos pelo teste: segunda conta e isolamento, funcionários e permissões, `/admin`, Asaas, e-mail, backup, importação, conciliação, 360 px e LGPD.
