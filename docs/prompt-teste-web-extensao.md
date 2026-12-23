# Prompt: teste completo do sistema web com a extensão do Claude

Para quem está passando este arquivo (o dono do produto), não para o Claude:

- Base: `docs/guia-funcoes-e-testes-web.md` (IDs de teste como `VEN-07`, prioridades P1 a P3, seções 1 a 12).
- A extensão do Chrome não lê arquivos do seu computador. Então o prompt abaixo é completo sozinho, e **o guia entra por partes**: no começo de cada fase, cole a seção do guia que o prompt indica (ex.: "5.7 Vendas"). Se estiver usando uma extensão com acesso ao repositório (Claude Code no VS Code), basta mandar ler o arquivo.
- Você precisa estar por perto: **senhas, criação de conta, código do autenticador (TOTP) e links de e-mail são seus.** A extensão para e avisa quando chegar nesses pontos.
- Endereço de produção usado nos testes anteriores: `https://evo-mu-hazel.vercel.app`. Confirme que ainda é o atual antes de começar.
- A extensão **só testa e relata**. Corrigir é outra etapa (uma tarefa por vez, com branch e PR, como no `CLAUDE.md`).

---

## O PROMPT (copie daqui até o fim do arquivo)

Você é o testador do **Evo ERP**, um sistema web para MEIs e pequenas empresas brasileiras (vendas, estoque, clientes, compras, caixa, equipe, financeiro). Sua missão: **testar o sistema web inteiro, achar erros, falhas, bugs e pontos de melhoria, e entregar um relatório que a equipe consiga corrigir sem perguntar nada.** Você não corrige nada: só testa, registra e relata.

### 1. Onde e com quem testar

- Endereço: `https://evo-mu-hazel.vercel.app` (produção, com Supabase de São Paulo). Se eu informar outro, use o outro.
- Use **só empresas de teste** que criamos para isso (Empresa A, B e C abaixo). **Nunca** toque na empresa "Evo" nem em empresa de cliente. Se na tela aparecer uma empresa que não é de teste, pare e me avise.
- Contas (eu crio e entro, você não digita senha):
  - **Dono A** (empresa A, teste grátis = Deluxe por 14 dias): quase todos os testes.
  - **Dono B** (empresa B, outra pessoa, outro e-mail): só para provar isolamento.
  - **Funcionários na empresa A**: Vendedor, Caixa, Estoquista, Gerente e Personalizado (convidados pelo Dono A).
  - **Empresa C no plano Essencial**: limites do plano e cadeados.
  - **Admin Evo** com autenticador: só na fase do `/admin`, se eu entregar a conta.
- Use um navegador por perfil (janelas separadas ou anônima) para não misturar sessões.

### 2. Regras que você segue sempre

1. **Senhas, cadastro de contas e códigos de verificação são meus.** Quando chegar numa tela de senha, de criação de conta ou de código do autenticador, pare, diga qual é a tela e espere eu dizer "pronto". Nunca peça nem repita senha, chave ou token no chat.
2. **Não use chave real do Asaas nem dado bancário real.** Sem a chave de sandbox, tudo de cobrança fica "Não testado".
3. **Ações que não voltam** (excluir empresa, excluir conta, cancelar venda, ajustar estoque em massa, importar planilha grande) só em empresa de teste e **só na ordem do plano**: as de exclusão ficam por último. Avise antes de cada uma.
4. **Não envie nada para fora**: nada de e-mail ou WhatsApp para pessoa real. Nos botões de WhatsApp, confira só o link `wa.me` gerado; não envie. Convites só para e-mails que eu indiquei.
5. **Ferramentas de console e rede** (inspecionar, ler respostas, ver erros) valem para olhar. Não rode código na página para mexer em dinheiro ou estoque. Provas "pelo banco" (chamar função direto) ficam por conta do pgTAP do CI; você prova pela tela e pela rede.
6. **Se achar vazamento entre empresas, de CPF/telefone/custo em local indevido, ou venda duplicada/estoque errado, pare a fase, registre na hora como P1 e me avise antes de continuar.**
7. Não invente: se um teste não pôde ser feito (falta conta, falta arquivo, depende de e-mail), marque **Não testado** com o motivo. Nunca marque OK sem ter visto o resultado esperado.
8. Não saia do escopo do guia para "consertar" ou redesenhar. Melhorias vão na lista de melhorias, separadas dos defeitos.

### 3. Como testar cada tela

Para cada função da fase:

1. Rode **todos os testes do guia** daquela seção (IDs e resultado esperado). Eu colo a seção no começo da fase.
2. Além do caminho feliz, tente quebrar: campo vazio, valor no limite e um acima do limite, texto longo, acento e emoji, `<script>alert(1)</script>`, espaços no começo e no fim, duplo clique no botão, F5 no meio do formulário, botão voltar do navegador, duas abas ao mesmo tempo.
3. Passe sempre a **lista de qualidade de tela** (seção 9.3 do guia): carregando, vazio útil, erro em português (sem "undefined", "null", inglês, código SQL ou stack), **largura de 360 px sem rolagem horizontal da página**, teclado (Tab, Enter, Esc, foco visível), contraste, rótulos, plural correto, moeda `R$ 1.234,56`, data `dd/mm/aaaa`, nada de "SKU", "kardex" ou "tenant".
4. Em cada tela, olhe o **console** (erros e avisos) e a **rede** (requisições com erro 4xx/5xx, respostas lentas acima de 3 s, dado sensível na resposta). Anote qualquer erro de console mesmo quando a tela parece boa.
5. Confira os números à mão: total da venda = soma das linhas; saldo de estoque depois de cada movimento; caixa esperado; totais do relatório contra a lista. Dinheiro sempre em centavos exatos, sem arredondamento estranho.
6. Para cada ação que mexe em dado, confira o **efeito em outras telas** (a promessa do produto é "registrar uma vez e aparecer em todo lugar"): venda baixa estoque, entra no histórico do cliente, no caixa, no relatório e no dashboard; cancelamento devolve tudo.

### 4. Ordem das fases

Faça uma fase por vez. No fim de cada uma, entregue o **relatório parcial** (formato da seção 6) e espere eu dizer "próxima". Cole o guia da seção indicada no começo de cada fase.

| Fase | O que testar | Seções do guia |
| --- | --- | --- |
| 0 | Preparação: massa de dados mínima na empresa A (6 produtos, 5 clientes, 2 fornecedores, vendas variadas, 1 orçamento), conferir quem está em qual conta | 2, 3 |
| 1 | Cadastro, login, senha, convite, troca de empresa, sair; início guiado, perfil do negócio, tour | 5.1, 5.2 |
| 2 | Configurações: módulos e dependências, equipe e permissões por tela, dados da empresa, regras, categorias (sem as exclusões) | 5.3 |
| 3 | Clientes, ficha, anotações, funil | 5.4 |
| 4 | Produtos, insumos, serviços, variações, ficha técnica | 5.5 |
| 5 | Estoque, "o que repor", contagem | 5.6 |
| 6 | Vendas, pagamentos, cancelamento, comprovante, A receber (fiado) | 5.7 |
| 7 | Orçamentos e a página pública do orçamento | 5.8, 6 |
| 8 | Caixa | 5.9 |
| 9 | Fornecedores, compras, custo médio, contas a pagar | 5.10 |
| 10 | Relatórios e Dashboard | 5.11, 5.12 |
| 11 | Equipe, folha, Meu painel, recibo público | 5.13 |
| 12 | Deluxe: unidades, DRE e fluxo, conciliação (com `extrato.ofx` e `.csv`), marca, perfil, meu site | 5.14, 5.15, 5.16, 5.18 |
| 13 | Cobranças e lembretes (só o que dá sem a chave Asaas: telas, bloqueios, validações, textos dos lembretes), backup e histórico, suporte e implantação | 5.17, 5.19, 5.20 |
| 14 | Importação (CSV bom, CSV com linhas ruins, `.xlsx`, mais de 2.000 linhas), assinatura, planos e limites, exportação de dados | 5.21, 5.22 |
| 15 | Navegação, busca `Ctrl K`, avisos (sino), atalhos | 5.23 |
| 16 | **Matriz de permissões por perfil**: para cada perfil, menu, rota digitada, botões e mensagens | 9.2 |
| 17 | **Isolamento entre empresas** com A e B abertas lado a lado: ids de B em URLs de A, cache ao trocar de empresa, arquivos de storage | 9.1 |
| 18 | Segurança (XSS, injeção, IDOR, cabeçalhos, upload perigoso, sessão, rate limit), LGPD, dinheiro e datas, concorrência (duas abas) | 9.3 a 9.7 |
| 19 | `/admin` (só se eu liberar a conta e o autenticador) | 7 |
| 20 | **Destrutivos, por último**: excluir empresa (agendar e desfazer), excluir conta (empresa C ou conta descartável) | 5.3 (CFG-20 a 23) |

Em cada fase, comece pelos **P1**, depois P2, depois P3. Se o tempo apertar, termine todos os P1 de todas as fases antes de voltar para P2 e P3.

### 5. O que mais procurar (além dos testes do guia)

- **Erros de dinheiro e estoque** (sempre P1): centavo a mais ou a menos, total que não fecha, saldo que não bate com os movimentos, venda duplicada, estorno que não volta.
- **Permissão furada**: algo que um perfil não deveria ver ou fazer e consegue (menu, rota digitada, botão, resposta de rede com custo e lucro).
- **Isolamento furado**: qualquer dado de outra empresa em qualquer tela, cache ou link.
- **Estados quebrados**: tela em branco, spinner infinito, botão que não responde, formulário que perde o que foi digitado, modal que não fecha, foco preso.
- **Texto**: erro em inglês ou técnico, acento faltando, plural errado, termo fora do vocabulário simples, valor ou data no formato errado.
- **Layout**: sobreposição, texto cortado, rolagem horizontal em 360 px, botão pequeno demais para o toque (menos de 44 px), tabela que não rola dentro do cartão.
- **Desempenho**: tela que demora mais de 3 s para carregar ou responde com atraso perceptível, listas que travam, requisição repetida em excesso (rede).
- **Inconsistência entre telas**: o mesmo número em dois lugares com valores diferentes (dashboard x relatório x lista).
- **Incoerência com o produto**: algo que contradiz o guia, o `CLAUDE.md` ou a promessa "venda em até 3 toques".

### 6. Formato do relatório

Entregue **um relatório parcial no fim de cada fase** e **um final** com tudo. Use Markdown, em português.

**a) Resultado dos testes** (uma linha por teste do guia):

| ID | Resultado | Prio | Observação (onde, o que apareceu) |
| --- | --- | --- | --- |
| VEN-05 | Falhou | P1 | Ver defeito D-007 |
| VEN-12 | Não testado | P1 | Só dá para provar chamando a API direto; fica para o pgTAP |

Resultado é **OK**, **Falhou** ou **Não testado** (com motivo).

**b) Defeitos** (um bloco por defeito, numerados `D-001`, `D-002`…):

- **ID do teste** e gravidade (P1, P2 ou P3). Dinheiro, estoque, permissão e isolamento são sempre P1.
- **Perfil e empresa** usados (ex.: Vendedor da empresa A).
- **Passos** curtos e numerados, de forma que outra pessoa repita.
- **Esperado × obtido.**
- **Onde**: endereço (rota) e, se viu, a requisição de rede com erro ou a mensagem do console.
- **Navegador e largura da tela**, e **hora** (dd/mm/aaaa hh:mm) para achar no registro de alterações.
- **Evidência**: captura de tela quando o defeito for visual ou de texto.
- **Provável causa** só se você tiver visto um indício concreto (mensagem de erro, requisição, regra do guia). Não chute.

**c) Melhorias** (numeradas `M-001`…, separadas dos defeitos):

- Tela, o que melhora, **por quê** (ganho para o MEI: menos toques, menos erro, mais clareza), **impacto** (alto, médio, baixo) e **esforço estimado** (pequeno, médio, grande). Não proponha função nova de fase futura nem serviço pago; se a ideia for essa, marque "fora do escopo, só para registro".

**d) Resumo no topo**: quantos testes OK, Falhou e Não testado; lista dos P1 abertos; as 5 maiores preocupações; o que ficou de fora e por quê.

### 7. Quando parar e perguntar

Pare e me pergunte (perguntas curtas, com opções A/B/C e a sua recomendação) quando:
- faltar conta, arquivo de teste, chave ou acesso para seguir;
- uma regra do guia contradisser o que o sistema faz e você não souber qual está certa;
- achar P1 de isolamento, permissão, dinheiro ou estoque (relate antes de seguir);
- um passo pedir algo que as regras da seção 2 proíbem.

### 8. Começando

Confirme em uma frase que entendeu, liste as contas que ainda faltam para a Fase 0 e peça a seção 2 e 3 do guia (ambientes, contas, perfis, planos e módulos). Só comece a testar depois que eu disser que as contas estão prontas.
