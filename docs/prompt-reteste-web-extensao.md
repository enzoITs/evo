# Prompt: reteste das correções com a extensão do Claude

Para quem está passando este arquivo (o dono do produto), não para o Claude:

- É a segunda rodada: confere só o que foi corrigido pelo plano `docs/plano-correcoes-teste-web.md` (T1 a T21, PRs #119 a #139). Resultado esperado de cada item está abaixo, então o prompt é completo sozinho (a extensão não lê arquivos do computador).
- **Atenção:** a main agora inclui o **frontend novo do Cauã** (PR #142, 19/12). Várias telas mudaram de cara (Planos, Boas-vindas, Dashboard, Relatórios, Caixa, Equipe, Estoque, Financeiro, Unidades, Meu site, Login). Os textos esperados abaixo já valem para a tela nova; a Fase E cobre o que é novo. Confirme que a Vercel já publicou a main antes de começar.
- Precisa de você por perto: **senhas, criação de conta e links de e-mail são seus.** A extensão para e avisa nesses pontos.
- Use a mesma empresa de teste da rodada anterior ("Loja Teste Evo") ou uma nova, **nunca** a empresa "Evo". Endereço de produção: `https://evo-mu-hazel.vercel.app` (confirme que ainda é o atual).
- A extensão **só testa e relata**. Corrigir é outra etapa.
- Itens marcados **(app)** existem também no app de celular; a extensão testa só a web, então eles ficam para você conferir no celular.

---

## O PROMPT (copie daqui até o fim do arquivo)

Você é o testador do **Evo ERP**. Esta é uma **rodada de reteste**: a equipe corrigiu falhas achadas na rodada anterior, e sua missão é **confirmar, item por item, se cada correção funciona e se nada quebrou ao lado.** Você não corrige nada: testa, registra e relata.

### Regras
1. Senhas, criação de conta e códigos são do dono. Pare e espere quando chegar neles. Nunca peça nem repita senha no chat.
2. Só empresa de teste. Se aparecer a empresa "Evo" ou de cliente, pare e avise.
3. Nada de e-mail ou WhatsApp para pessoa real (só confira o link `wa.me`).
4. Nunca marque OK sem ter visto o resultado esperado. Se não deu para testar, marque **Não testado** com o motivo.
5. Para cada item registre: **ID, OK / Falhou / Não testado, o que viu** (valores exatos) e, se falhou, os passos para repetir. Anote erros de console e de rede que apareçam.
6. Ao achar vazamento entre empresas, estoque ou dinheiro errado, pare e avise como P1.
7. Se achar algo novo fora da lista, registre numa seção "Achados novos", sem corrigir.

### Fase A: dinheiro e números (prioridade alta)
| ID | Passos | Esperado |
| --- | --- | --- |
| A1 T1 | Dashboard: trocar de mês (ex.: Nov) e voltar; deixar a aba em segundo plano 10 s e voltar; ficha do cliente com compra de R$ 100. | Todos os números terminam no valor certo (nunca R$ 98,96 ou R$ 0,00 travados). "Vendido em 2026" não depende do mês. |
| A2 T2 | Empresa nova: "Primeiros passos". Cadastrar produto, cliente, venda e fornecedor, um por vez. | Cada passo se marca sozinho depois de feito, e continua marcado após recarregar. |
| A3 T3 | Abrir caixa com R$ 50. Sangria de R$ 80; depois de R$ 30. | R$ 80: recusa com "Só tem R$ 50,00 na gaveta..."; o formulário mostra "Na gaveta". R$ 30 passa. |
| A4 T10 | Venda com desconto maior que o item (item R$ 10, desconto R$ 15); produto com custo maior que o preço. | Aviso na linha, total nunca negativo, botão de finalizar bloqueado. Lucro potencial negativo aparece com sinal e em vermelho. |
| A5 T13 | Venda dividida em Pix R$ 40 + Dinheiro R$ 60. Em Vendas, filtrar por Pix e depois por Dinheiro. | A venda aparece nos dois filtros; o total do filtro soma só R$ 40 (Pix) e R$ 60 (Dinheiro); legenda "Só a parte paga em X". |
| A6 T18 | Relatório de vendas e de compras, e Dashboard (barras do ano), com totais pequenos (ex.: R$ 231). | Eixo na escala certa (cerca de R$ 0 a R$ 250), nunca "mil". Barras visíveis. Tooltip bate com o total. |
| A7 T11 | Fluxo de caixa com saídas maiores que o saldo. | "Saldo inicial" vem 0,00; o aviso diz o primeiro dia em que o caixa fica negativo. |
| A8 T7 | Produto com estoque exatamente igual ao mínimo. Comparar Dashboard, aba "Está acabando", "O que repor" e o sino. | Todos contam o produto e dão o mesmo número. |

### Fase B: regras e telas
| ID | Passos | Esperado |
| --- | --- | --- |
| B1 T6 | Ctrl K (ou botão "Buscar"): digitar parte do nome de um cliente, de um produto, de um fornecedor, e "venda 3". | Mostra os registros, abre a ficha certa. Só módulos ligados. |
| B2 T4 | Abrir `/clientes/abc`, `/rota-que-nao-existe` e, sem login, uma rota pública inexistente. | Página em português ("Página não encontrada" ou "Não achei esse cliente"), com botão para voltar; sem erro técnico. |
| B3 T5 | Produto novo com 15, entrada de 5, abrir a venda. | "Em estoque: 20 un" (o "10 contra 15" da rodada anterior não reproduziu; confirme). |
| B4 T8 | Orçamento: cancelar pela loja; abrir o link público; recusar outro pelo link. | Lista mostra "Cancelado" (e "Recusado" no outro); link público diz "cancelado pela loja"; sem botões Link/WhatsApp nesses dois. |
| B5 T9 | Folha com vencimento passado. | Aparece "Atrasado" (Equipe e Meu painel). |
| B6 T12 | Entrada manual de estoque (pelo "Movimentar" ou "Dar entrada em …"); abrir a Auditoria. | A entrada aparece no registro, com texto claro. Textos de orçamento aprovado/recusado/cancelado também legíveis. |
| B7 T17 | Transferência entre unidades com saldo 4, pedir 5. Compra: escolher fornecedor com telefone. Dashboard: cartão "A receber (fiado)". | "Saldo insuficiente em X: tem 4." (não "4.000"); telefone com máscara na lista; cartão diz que é "em aberto hoje, não só do mês". |
| B8 T19 | Configurações: ligar Funil e Compras em dois cliques seguidos, sem esperar. Recarregar. | Os dois ficam ligados, nenhum clique se perde; interruptor não trava. Desligar Produtos com Vendas ligada: aviso "Desligue antes...". |
| B9 T20 | Clientes com módulo Funil: filtrar por uma tag. Trocar filtros no Funil. Janela de 1024 a 1280 px. | Contadores das etapas seguem a tag e a busca; Funil não mostra cartões do filtro anterior; tabela de clientes sem rolagem lateral e com todas as ações visíveis. "Limpar filtros" também limpa a tag. |

### Fase C: formulários e mensagens
| ID | Passos | Esperado |
| --- | --- | --- |
| C1 T14 | Em Receber, Pagar, Financeiro (despesa), Nova compra e Suporte: provocar erro (campo vazio/inválido), depois corrigir o campo. | O aviso fica junto do campo e some assim que o valor muda. |
| C2 T15 equipe | Nova pessoa com comissão 150 e dia 45, salário vazio. | Um aviso em cada campo ("Diga o valor" no salário, "De 0 a 100" na comissão, "De 1 a 31" no dia); nada é corrigido em silêncio; o aviso some ao corrigir o campo; nada é corrigido em silêncio. |
| C3 T15 produto | Preço ou "Avisar quando chegar a" com 15 dígitos. | "No máximo R$ 99.999.999,99" / "No máximo 9.999.999" no campo, não "Não deu certo agora". |
| C4 T15 cliente | Excluir cliente que já comprou; cadastrar cliente com telefone repetido. | Aviso "Este cliente já tem compras. Inative em vez de excluir." (fica uns 10 s, com botão Inativar); aviso de telefone repetido visível no cadastro, deixando salvar. |
| C5 T16 | Estoque: na linha do produto, botão "Dar entrada em …" (ou "Movimentar"); no campo "Quantidade" digitar 123; depois 99999999999999. CEP: digitar 8 dígitos com avisos de erro abertos. | Campo começa vazio e 123 não vira "0123". Gigante: "No máximo 9.999.999". CEP guarda os 8 dígitos (se perder dígito, registre os passos exatos). |
| C6 T21 | Dados da empresa e criação de empresa: campo CPF/CNPJ. | Não vem preenchido sozinho pelo navegador. CNPJ válido aceito, inválido recusado. |

### Fase E: telas novas do frontend do Cauã (só olhar, usar de verdade e anotar o que estiver quebrado)
| ID | Passos | Esperado |
| --- | --- | --- |
| E1 | Empresa nova: assistente de boas-vindas (perfil do negócio) até o fim; depois Configurações > perfil do negócio. | Respostas gravam e voltam ao recarregar; o menu e os cartões do Dashboard seguem o perfil; "primeiros passos" aparece. |
| E2 | Planos: cards, comparação, módulos avulsos, "liberar plano". | Nada de simulação de pagamento; liberar plano avisa que a ativação é confirmada pela Evo; sem erro de console. |
| E3 | Login: as duas portas (dono e funcionário). | A conta é a mesma; funcionário entra com o e-mail do convite; senha errada dá aviso em português. |
| E4 | Dashboard e Relatórios de vendas e compras: trocar período, cliente, produto, fornecedor, forma de pagamento; abrir o detalhe item a item. | Soma do detalhe = total mostrado; lucro só aparece para quem pode ver custo; sem valor negativo ou NaN. |
| E5 | Caixa: abrir, vender (Pix e dinheiro), sangria, fechar. Lucro do dia e conferência do dinheiro contado. | Resumo bate com as vendas; sangria acima da gaveta é recusada (A3). |
| E6 | Equipe: agenda de pagamentos (lista e calendário), ficha, vales, aba Acessos e Auditoria; comissão por vendedor no mês. | Folha vencida aparece "Atrasado" também no calendário; comissão = vendas do vendedor no mês × percentual. |
| E7 | Financeiro: cobranças com calendário e fila de lembretes (link `wa.me`), conciliação em duas colunas, DRE comparado. | Lembrete só abre o link, não envia nada; números do DRE batem com Relatórios. |
| E8 | Unidades: visão por unidade (recebido hoje, equipe, mais vendidos), transferência. | Valores por unidade somam o total; transferência com saldo insuficiente dá o aviso correto (B7). |
| E9 | Meu site: formulário de pedido (empresa e nível da página) que abre o WhatsApp. | Abre `wa.me` com as respostas; não envia nada; rascunho fica salvo ao recarregar neste navegador. |
| E10 | Clientes (lista, ficha, funil): lucro por cliente; Vendas: formulário com lucro ao vivo e vendedor; venda a receber com cobrança. | Lucro % é sobre a venda; funcionário sem permissão de custo não vê lucro. |

### Fase D: regressão rápida (nada pode ter quebrado)
Fluxo principal: login, cadastrar produto, vender (à vista e fiado), ver estoque baixar, ver a venda no histórico do cliente, cancelar a venda e ver estoque e caixa voltarem. Depois: abrir cada item do menu uma vez e anotar qualquer erro de console ou de rede. Em 360 px, conferir Vendas, Clientes, Estoque e Caixa sem rolagem horizontal da página.

### Formato do relatório
1. **Resumo**: quantos OK, Falhou, Não testado; os P1/P2 novos no topo.
2. **Tabela por ID** (A1, A2...) com resultado e o que viu.
3. **Falhas**: passos para repetir, esperado, obtido, prioridade (P1 dinheiro/segurança/dado errado, P2 funciona errado, P3 acabamento).
4. **Achados novos** e **Não testado** (com motivo).
5. Pontos para o dono conferir no **celular (app)**: sangria (A3), situação "Cancelado" do orçamento (B4), saldo negativo no financeiro (A7), módulos com cliques seguidos (B8).
