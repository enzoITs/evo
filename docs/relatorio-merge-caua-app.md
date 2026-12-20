# Relatório: app novo do Cauã na main, ligado ao backend, e build

Data: 19/12/2026 · Plano: `docs/plano-merge-caua-app.md`

## O que foi entregue

| Tarefa | PR | O que fez |
|---|---|---|
| T1 merge | #144 | Branch `cauã-app` do fork `Cauamd/evo` (30 commits) na main. 4 conflitos resolvidos. ADR 0036 (substitui o 0029) e regra 5 do `CLAUDE.md`, aceitos pelo dono. |
| T2 banco e tipos | #145 | Tipos do banco gerados da produção (EVO). As 109 funções e 35 tabelas que a web e o app usam existem. Sem migration. |
| T3 paridade | #146 | 6 correções do teste da web que faltavam no app (busca por número da venda, "Atrasado" na equipe, fiado em aberto hoje, contadores do funil e dos clientes, aviso de erro que some). |
| T5 build | EAS | APK preview (Android) da main `0983d93`, build `1b0c22be-c673-4c5f-b337-e021c7366e76`. Link: https://expo.dev/accounts/tropa-da-evo/projects/evo/builds/1b0c22be-c673-4c5f-b337-e021c7366e76 |

### Backend e banco
- As telas do app do Cauã já usavam os hooks de `packages/data` (Supabase com RLS). Não há dados de exemplo. O que fica só no aparelho é o previsto no ADR 0036: fila de vendas sem internet, tour, rascunho do pedido de página e biometria.
- Nenhuma migration nova. A produção está na `20261220000300`, igual ao repositório.
- `database.types.ts` agora sai do gerador do Supabase (antes tinha assinaturas escritas à mão).

## Como testar

### App (APK preview, empresa Evo QA)
1. Instale o APK e entre com a conta do dono. Troque a empresa para **Evo QA** (botão da empresa no Início).
2. **Busca** (lupa no topo): digite `venda 1` → aparece "Venda nº 1" com data, cliente e total; tocar abre a venda. Digite `joao` → acha "João".
3. **Clientes**: busque um nome; os números nas etapas mudam conforme a busca.
4. **Funil**: com mais de 8 clientes, a busca também muda os contadores.
5. **Equipe → Agenda**: um pagamento agendado com o vencimento já passado aparece como **Atrasado** (vermelho).
6. **Início**: o cartão "A receber (fiado)" diz "Em aberto hoje, não só do mês".
7. **Contas a pagar** e **Nova compra**: salve com um campo vazio, depois corrija → o aviso some na hora.
8. **Financeiro**: abas DRE, Fluxo de caixa e Despesas; com saldo negativo no passado o aviso diz "ficou negativo".
9. Fluxo principal: venda em 3 toques, estoque baixa, venda aparece no histórico do cliente.

### Web
Sem mudança visível de tela além do que já estava na main.

## Pendências e riscos
- **Teste no aparelho não feito por mim**: o celular não estava ligado no cabo; o dono instala o APK pelo link e segue o roteiro acima. Se algo falhar, abrir correção.
- **Teste ponta a ponta da Equipe instável** (`apps/web/e2e/equipe.spec.ts`, comissão 150 → aviso "De 0 a 100"): falhou no #144 e duas vezes no #145 e passou ao rodar de novo; a parte web é igual à da main. Causa não achada; vale investigar à parte.
- O job do banco no CI às vezes falha por limite de download do Supabase CLI no GitHub (não é do código); rodar de novo resolve.
- Lint local de `packages/core` e `packages/data` não roda nesta máquina (plugin do TypeScript não resolvido na instalação local); no CI passa.
