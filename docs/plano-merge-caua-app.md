# Plano: trazer o app novo do Cauã (`cauã-app`) para a main, ligar ao backend e gerar o build

Data: 19/12/2026 · Status: **aprovado** (19/12: ADR 0036 aceito; paridade com a web antes do build; build EAS preview instalado no celular)

## O que foi encontrado

- A branch está no fork `Cauamd/evo` com o nome **`cauã-app`** (com til), não `caua-app`. Último commit `c5d2f39`, 30 commits.
- Ela parte da main no #126 e já tem o PR #141 (frontend web do Cauã, já mesclado pelo #142). O que vem de novo é quase todo `apps/mobile` (102 arquivos), mais 11 de `packages/core`, 7 de `apps/web` (testes e uma tela), 1 de `packages/data`, `packages/ui-tokens`, o **ADR 0036** e uma mudança na regra 5 do `CLAUDE.md`.
- **Nenhuma migration nova e nenhuma biblioteca nova** (`package.json`, `app.json`, `eas.json` e `pnpm-lock.yaml` iguais).
- Simulação do merge: **4 conflitos**, todos simples:
  | Arquivo | Conflito | Como resolver |
  |---|---|---|
  | `packages/core/src/index.ts` | ordem dos `export` (main tem `./busca` a mais) | manter os três: `busca`, `ids`, `breakdown` |
  | `apps/web/app/(app)/caixa/page.tsx` | nomes de variáveis e `brl` × `money` | manter a versão da main (correções do reteste) com o formato do Cauã onde não muda nada |
  | `apps/web/e2e/venda-saldo.spec.ts` | teste da entrada de estoque | manter a versão da main (campo vazio e limite de 9.999.999) e somar a checagem "Entrada registrada" se ainda existir na tela |
  | `apps/mobile/src/app/financeiro.tsx` | main mudou o aviso de caixa negativo ("ficou negativo" × "fica negativo"); Cauã refez a tela em abas | tela nova do Cauã + reaplicar o aviso da main (`firstNegative.kind === 'started'`) |
- **O app já usa dados reais.** Auditei as telas: todas leem e gravam pelos hooks de `packages/data` (Supabase). Não há dados de exemplo nem simulação. O armazenamento no aparelho é só o previsto no ADR 0036: fila de vendas sem internet, tour, rascunho do pedido de página e biometria.
- O que falta de "backend" é outra coisa: a main recebeu **19 correções da web depois que a branch saiu** (reteste 1 e 2). Parte delas está em `packages/core`/`packages/data` (vem de graça no merge), parte só na tela da web e precisa ser repetida no app (regra 5: web e app andam juntos).

## Tarefas (uma branch e um PR por tarefa)

### T1 · Merge da `cauã-app` na main (branch `merge/caua-app`)
1. Trazer `cauã-app` do fork e fazer `git merge --no-ff` numa branch nova a partir da main.
2. Resolver os 4 conflitos como na tabela.
3. `pnpm install`, `pnpm typecheck`, `pnpm lint`, `pnpm test` (Vitest). Corrigir o que quebrar por diferenças de assinatura entre os hooks da main e o que o app chama.
4. PR no GitHub, CI verde, mesclar com o seu OK. Commit de merge com os créditos do Cauã preservados.

### T2 · Banco e tipos
1. Conferir na produção (EVO, `orxyyorkdbmnlygpcjqa`) que todas as funções RPC e tabelas que o app chama existem. As migrations da main até `20261220000300` já estão aplicadas; a branch não traz nenhuma.
2. Regenerar `packages/core/src/database.types.ts` a partir do banco (hoje há assinaturas escritas à mão, contra a regra do `CLAUDE.md`) e corrigir o que o typecheck apontar.
3. Sem migration nova, a menos que a T3 ache uma regra que precise de banco (aí eu paro e pergunto).

### T3 · Paridade do app com as correções da web de 19/12 (branch `fix/app-paridade-reteste`)
Checar no app, uma a uma, e repetir o que estiver só na web:
- Lucro do mês segue o mês escolhido (Início/relatório); eixo dos gráficos em reais.
- Campo de quantidade começa vazio, limite de 9.999.999 e preço de no máximo 15 dígitos; erro diz qual campo está errado e some quando corrigido.
- Aviso de desconto maior que o item e lucro potencial negativo na venda.
- Filtro por forma de pagamento soma só a parte paga nela.
- Fiado "em aberto hoje", máscara de telefone do fornecedor, mensagem de transferência sem casas decimais.
- Folha agendada vencida aparece como "Atrasado" na Equipe.
- Contadores do funil seguem a etapa; funil sem cartões antigos.
- Módulos: cliques seguidos entram na fila (a main mexeu em `modulos.tsx`; conferir se o merge manteve).
- Busca acha venda por número; orçamento recusado sem Link/WhatsApp; aviso de caixa negativo.

### T4 · Teste rápido no aparelho
Dev build pelo cabo USB (como no teste de 18/12), empresa **Evo QA**: login, Início, venda em 3 toques com baixa de estoque, Caixa, Financeiro em abas, Conciliação, Unidades, Backup, Cobranças. Sem gravar na empresa "Evo". Você digita a senha.

### T5 · Build do app
1. Build **EAS `preview`** (APK Android, distribuição interna, `br.com.evo.app`) a partir da main final, como o build `01910d9e` de 18/12.
2. Com seu OK, baixar o APK e instalar no celular com `adb install -r`.
3. Relatório curto em `docs/relatorio-merge-caua-app.md`: o que entrou, como testar (web e app), pendências e riscos.

## Riscos
- O ADR 0036 **substitui o ADR 0029** e muda a regra 5 do `CLAUDE.md`: Conciliação, Perfil e marca, Implantação, DRE e Backup passam a funcionar completos no app (antes mostravam "Abra no computador"). É decisão de produto: precisa do seu OK (pergunta 2).
- O CI leva cerca de 11 minutos por PR e às vezes falha por limite do Supabase CLI (aí rodo de novo só o que falhou).
- O build EAS usa a cota grátis da conta Expo; se ela tiver acabado, o build fica na fila ou pede plano pago (eu paro e aviso).
