# Evo ERP — Guia de funções, tipos de dados e roteiro de testes (versão web)

Data: 17/12/2026. Escopo: sistema web (`apps/web`), com o banco, as regras e as Edge Functions que ele usa. O app de celular tem roteiro próprio em `docs/teste-app.md`.

Este documento foi montado a partir do código (`apps/web`, `packages/core`, `packages/data`, `supabase/migrations`, `supabase/functions`), dos relatórios das Fases 1 a 4 e das ADRs. Onde o texto diz "o banco recusa", a regra está numa função SQL, política RLS ou trigger, e o teste deve provar isso também fora da tela.

## Sumário

1. Como usar este documento
2. Ambientes, contas e dados para testar
3. Quem pode o quê: perfis, planos e módulos
4. Tipos de dados
5. Funções por módulo, com roteiro de testes
6. Páginas públicas (sem login)
7. Painel `/admin` (equipe Evo)
8. Edge Functions e funções do banco
9. Testes que valem para o sistema todo
10. Testes automáticos que já existem e o que falta
11. Pendências e riscos conhecidos antes de testar
12. Checklist de aceite

---

## 1. Como usar este documento

- Cada função tem **o que faz**, **quem acessa**, **regras** e uma tabela de testes.
- Os testes têm ID (ex.: `VEN-07`), passos curtos, **resultado esperado** e prioridade:
  - **P1**: se falhar, o sistema não pode ir para cliente (dinheiro, estoque, isolamento entre empresas, login, permissão).
  - **P2**: função importante que tem contorno.
  - **P3**: acabamento, texto, atalho.
- Marque cada teste como **OK**, **Falhou** (tela, passo e o que apareceu) ou **Não testado**.
- Para cada tela, além dos testes da função, passe sempre a lista da seção 9.3 (carregando, vazio, erro, 360 px, teclado).
- Dinheiro aparece como `R$ 1.234,56`, datas como `dd/mm/aaaa`, fuso America/Sao_Paulo. Qualquer valor fora desse padrão é falha P2.

Legenda de perfis usada nas tabelas: **Dono**, **Gerente**, **Vendedor**, **Caixa**, **Estoquista**, **Personalizado** (funcionário), **Evo** (admin da equipe Evo), **Público** (sem login).

---

## 2. Ambientes, contas e dados para testar

### 2.1 Ambientes

| Ambiente | Como subir | Uso |
| --- | --- | --- |
| Local | `supabase start`, `supabase db reset`, `pnpm --filter @evo/web dev` (porta 3000) | Testes do banco (`supabase test db`), E2E, dados da demo |
| Produção (Vercel + Supabase sa-east-1) | Endereço do sistema web | Teste de aceite com **empresa de teste nova**. Nunca teste na empresa Evo nem em empresa de cliente |

Comandos de qualidade: `pnpm lint`, `pnpm typecheck`, `pnpm test` (Vitest do `packages/core`), `supabase test db` (pgTAP), `pnpm --filter @evo/web test:e2e` (Playwright).

### 2.2 Contas e empresas necessárias

Crie com e-mails que você controla. Senhas são digitadas por você; nunca coloque senha neste documento.

| Conta | Para quê |
| --- | --- |
| **Dono A** (empresa A, teste grátis = Deluxe por 14 dias) | Quase todos os testes |
| **Dono B** (empresa B, outra pessoa) | Isolamento: B não pode ler nem mexer em nada de A |
| **Funcionário Vendedor**, **Caixa**, **Estoquista**, **Gerente**, **Personalizado** (convidados na empresa A) | Matriz de permissões (seção 3.2) |
| **Empresa C no plano Essencial** (sem teste) | Limites do plano e cadeados (seção 3.3) |
| **Admin Evo** (e-mail com papel `evo_admin` e autenticador TOTP) | `/admin` (seção 7) |
| Conta Asaas **sandbox** | Cobranças (seção 5.17). Sem a chave, marque "Não testado" |

Ambiente local: o `seed.sql` cria a **Loja Exemplo** (camiseta, boné, caneca e ecobag) e uma conta demo só local. A senha está no próprio `supabase/seed.sql` e no relatório da Fase 1.

### 2.3 Massa de dados mínima na empresa A

- 6 produtos: 1 produto simples com estoque, 1 com estoque zero, 1 "está acabando" (saldo ≤ mínimo), 1 serviço, 1 insumo, 1 com variações (P/M/G).
- 5 clientes: 1 com fiado em aberto, 1 com aniversário nos próximos 7 dias, 1 sem comprar há mais de 30 dias, 1 com tags, 1 com CPF e outro com CNPJ válidos.
- 2 fornecedores, 1 compra recebida, 1 compra "a caminho".
- 3 vendas: dinheiro, pagamento misto (Pix + cartão), fiado; 1 venda cancelada.
- 1 orçamento enviado e 1 vencido.
- 1 funcionário com perfil Vendedor e um registro de equipe com comissão.
- Arquivos: `produtos.csv` e `clientes.csv` (bom e com linhas ruins), um `.xlsx`, um `extrato.ofx` e um `extrato.csv`, logo JPG/PNG/WEBP (de até 2 MB e outro maior), foto de produto (até 5 MB e outra maior), anexo de suporte (até 5 MB e outro maior).

---

## 3. Quem pode o quê: perfis, planos e módulos

### 3.1 Papéis

- **Dono** (`role = owner`): tudo. Sempre pelo menos um dono ativo por empresa (o banco recusa remover o último: "A empresa precisa ter pelo menos um dono ativo.").
- **Funcionário** (`role = staff`) com **perfil de acesso** (`profile`): Gerente, Vendedor, Caixa, Estoquista ou Personalizado. As permissões ficam em `company_members.permissions` (JSON) e valem por pessoa (ADR 0030).
- **Admin Evo**: papel `evo_admin` no token, com TOTP obrigatório; só entra em `/admin`.
- **Público**: só as páginas por código (`/o`, `/r`, `/recibo`, `/site`, `/termos`, `/privacidade`).

### 3.2 Perfis prontos e o que liberam

Permissão por tela, por ação: **Ver / Criar / Editar / Excluir**. Telas com permissão: Dashboard, Funil, Vendas, Orçamentos, Caixa, Clientes, Produtos, Estoque e Compras/Fornecedores.

| Perfil | Telas e ações | Permissões especiais |
| --- | --- | --- |
| Gerente | Todas as telas, as 4 ações | Ver custo e lucro, dar desconto e mudar preço, fechar caixa, ver relatórios |
| Vendedor | Dashboard (ver); Funil, Vendas, Orçamentos, Clientes (ver, criar, editar); Produtos e Estoque (ver) | Nenhuma |
| Caixa | Dashboard (ver); Vendas, Caixa, Clientes (ver, criar, editar); Produtos (ver) | Fechar caixa |
| Estoquista | Produtos, Estoque, Compras (ver, criar, editar) | Ver custo e lucro |
| Personalizado | Começa igual ao Vendedor; o dono escolhe tela por tela | O dono escolhe |

Regras que valem sempre:
- Tirar "Ver" de uma tela tira todas as ações dela; marcar qualquer ação marca "Ver".
- **Cancelar venda** = Vendas/Excluir. **Ajustar estoque** = Estoque/Editar. **Editar produtos** = Produtos/Editar.
- **Só o dono**: Equipe e folha, módulos, planos, assinatura, configurações da empresa, Contas a pagar, Conciliação, DRE e fluxo de caixa, Unidades, Implantação, marca, cobrança (Asaas), site (editar), regras de lembretes, backup, exclusão da empresa, registro de alterações.
- Relatórios (vendas e compras) dependem da permissão especial "Ver relatórios".
- Quem não tem permissão não vê o item no menu e, se digitar o endereço, vê "Esta tela não está no seu acesso" (a checagem de tela é do `ModuleGate`; o banco recusa de novo com "Seu acesso não libera esta tela. Peça ao dono.").
- Funcionário bloqueado (`blocked_at`) não entra; removido some da equipe.

### 3.3 Planos, níveis e limites

| | Essencial (grátis) | Pro (R$ 49,90/mês · R$ 499,00/ano) | Completo (R$ 109,90/mês · R$ 1.099,00/ano) | Deluxe (R$ 189,90/mês · R$ 1.899,00/ano) |
| --- | --- | --- | --- | --- |
| Produtos | até 20 | sem limite | sem limite | sem limite |
| Clientes | até 10 | sem limite | sem limite | sem limite |
| Vendas por mês | até 15 | sem limite | sem limite | sem limite |
| Usuários | 1 | 1 | 3 | sem limite |
| Unidades | 1 | 1 | 1 | 2 |
| Nível dos módulos | Básico: Dashboard, Clientes, Produtos, Vendas | Básico: todos, menos Equipe e folha | Básico em geral; **Vendas e Compras: Intermediário**; inclui Equipe e folha | **Avançado** em todos |

Recursos por plano mínimo (a tela mostra cadeado e prévia; o banco recusa com erro `53400`):

| Plano mínimo | Recursos |
| --- | --- |
| Pro | Sem limites, dashboard completo, backup na nuvem, exportar para Excel, recibos sem marca d'água, suporte por e-mail (24 h úteis), **Caixa** |
| Completo | **Orçamento por link**, **Contas a pagar**, **Equipe e folha** (agenda, recibo, comissão), 3 usuários com perfis de acesso, **Meu site** (básico), exportar PDF, suporte no WhatsApp (8 h úteis) |
| Deluxe | **Cobrança Pix/boleto/cartão (Asaas)**, **Conciliação OFX/CSV**, pagamento da equipe por Pix, **DRE e fluxo de caixa**, usuários ilimitados, **2 unidades**, **marca própria**, **lembretes de cobrança**, **backup diário e histórico de alterações**, site com domínio próprio (em breve), **implantação com 1 h de treinamento**, suporte prioritário (2 h úteis), conferência do caixa e **contagem de inventário** (nível Avançado) |

Estados da assinatura (`subscription_state`): `trial` (14 dias, vale como Deluxe), `trial_expired` (cai para Essencial), `active`, `grace` (7 dias depois de vencer), `overdue`, `canceled`. Em `overdue`, `canceled` e `trial_expired` com limite estourado, a empresa fica **só para consulta** (erro `42501` "A empresa está só para consulta…"). Dados continuam salvos e exportáveis.

Limites de conta (ADR 0022): teste grátis só na 1ª empresa da pessoa; **até 5 empresas por pessoa** (a 6ª recebe erro `54000`); **10 convites por hora por empresa**; **mesmo e-mail só a cada 10 minutos**.

### 3.4 Módulos, dependências e menu

Módulos (`company_modules.module_key`): `customers`, `products`, `stock`, `sales`, `customer_history`, `purchases`, `reports`, `dashboard`, `quotes`, `funnel`, `cash`, `payroll`.

| Módulo | Depende de | Telas que liga |
| --- | --- | --- |
| Produtos | — | Produtos |
| Estoque | Produtos | Estoque, contagem |
| Clientes | — | Clientes, ficha |
| Vendas | Produtos | Vendas, A receber, Cobranças |
| Histórico por cliente | Clientes e Vendas | Histórico na ficha |
| Compras e fornecedores | Produtos | Fornecedores, Compras, Contas a pagar |
| Orçamentos | Clientes e Produtos | Orçamentos |
| Funil de clientes | Clientes | Funil |
| Caixa | Vendas | Caixa |
| Equipe e folha | — (comissão exige Vendas) | Equipe |
| Relatórios | Vendas | Relatório de Vendas e de Compras |
| Dashboard | Vendas | Dashboard |

Regras: ligar exige as dependências ("Ative antes o módulo X: o módulo Y depende dele."); desligar é recusado se outro ligado depende dele ("Desative antes o módulo X: ele depende de Y."). **Desligar esconde, não apaga.** Menu, rotas, cards e RLS/funções respeitam o módulo ligado.

Menu em seções: **Operação** (Dashboard, Funil, Vendas, Orçamentos, Caixa, Clientes, Produtos, Estoque, Fornecedores, Compras), **Financeiro** (A receber, Cobranças, Contas a pagar, Conciliação, DRE e fluxo de caixa, Relatórios), **Equipe** (Meu painel, Equipe), **Minha empresa** (Unidades, Meu site, Implantação, Suporte).

---

## 4. Tipos de dados

### 4.1 Convenções que valem em todo o banco

| Tipo | Como é guardado | Como aparece | Teste |
| --- | --- | --- | --- |
| Identificador | `uuid` gerado no banco (a venda aceita `id` gerado no cliente, para idempotência) | Nunca na tela | Repetir o mesmo envio não duplica |
| Dinheiro | `bigint` em **centavos** (`*_cents`), nunca decimal | `R$ 1.234,56` | R$ 0,01, R$ 0,10, R$ 1.000.000,00, arredondamento de `quantidade × preço` |
| Quantidade | `numeric(14,3)` | `1,5 kg`; unidades inteiras sem vírgula | Até 3 casas; unidade inteira recusa fração |
| Data (dia) | `date` (`*_on`, `due_date`, `birthday`) | `dd/mm/aaaa` | Virada de mês, ano bissexto, dia 31 |
| Data e hora | `timestamptz` (`*_at`) | Fuso America/Sao_Paulo | Venda às 23:50 entra no dia certo |
| Percentual | `numeric` (comissão, taxas) | `12,5%` | Taxas de 0 a 20% |
| Telefone | só dígitos, 10 ou 11 (com DDD); link usa `55` + número | `(14) 99112-1573` | 9 dígitos recusa; `+55` é aceito e normalizado |
| CPF/CNPJ | só dígitos (11 ou 14) com dígito verificador | `529.982.247-25` / `11.222.333/0001-81` | Todos os dígitos iguais recusa; dígito errado recusa |
| CEP | só dígitos (8) | `17500-000` | Busca de endereço preenche rua, bairro, cidade |
| E-mail | minúsculo, sem espaços | — | `Ana@Email.com` vira `ana@email.com` |
| Texto livre | `text` com limite por campo (seção 4.4) | — | Limite exato aceita; um a mais recusa |
| Código público | 64 caracteres hexadecimais (`[0-9a-f]{64}`) | Fica no link | Código inválido mostra "não encontrado", nunca erro técnico |
| Apagar | Nada com movimento é apagado: `active = false` | "Inativo" | Item inativo some das listas e aparece com o filtro "Mostrar inativos" |

Toda tabela de negócio tem `company_id` (não nulo, indexado), `created_at`, `updated_at` e `created_by`. RLS ligado em todas.

### 4.2 Enumerações (valores fixos)

| Domínio | Valores (banco) | Rótulo na tela |
| --- | --- | --- |
| Papel | `owner`, `staff` | Dono, Funcionário |
| Perfil de acesso | `manager`, `seller`, `cashier`, `stock`, `custom` | Gerente, Vendedor, Caixa, Estoquista, Personalizado |
| Ação de tela | `view`, `create`, `edit`, `delete` | Ver, Criar, Editar, Excluir |
| Permissão especial | `see_costs`, `discount_prices`, `close_cash`, `see_reports` | Ver custo e lucro, Dar desconto e mudar preço, Fechar caixa, Ver relatórios |
| Plano | `essencial`, `pro`, `completo`, `deluxe` | Essencial, Pro, Completo, Deluxe |
| Ciclo de cobrança | `monthly`, `yearly` | Mensal, Anual |
| Nível do módulo | `basico`, `intermediario`, `avancado` | Básico, Intermediário, Avançado |
| Status da assinatura | `trial`, `active`, `canceled` (+ estados calculados) | — |
| Tipo de produto | `product`, `supply`, `service` | Produto, Insumo, Serviço |
| Unidade | `un`, `kg`, `g`, `l`, `ml`, `m`, `cx`, `pct` | un., kg, g, L, ml, m, cx., pct. (casas: un 0, kg 3, g 0, l 3, ml 0, m 2, cx 0, pct 0) |
| Movimento de estoque | `initial`, `entry`, `sale`, `purchase`, `adjustment`, `reversal`, `count`, `transfer` | Saldo inicial, Entrada, Venda, Compra, Ajuste, Estorno de venda, Inventário, Transferência |
| Motivo do ajuste | `loss`, `breakage`, `count`, `other` | Perda, Quebra, Contagem (inventário), Outro |
| Situação do estoque (calculada) | `out`, `low`, `ok` | Sem estoque (≤ 0), Está acabando (≤ mínimo), Em estoque |
| Forma de pagamento da venda | `cash`, `pix`, `card`, `store_credit` | Dinheiro, Pix, Cartão, Fiado |
| Forma de recebimento do fiado | `cash`, `pix`, `card` | Dinheiro, Pix, Cartão |
| Status da venda | `confirmed`, `canceled` | Confirmada, Cancelada |
| Etapa do funil | `talking`, `in_progress`, `done` | Conversando, Em andamento, Finalizado |
| Status da compra | `open`, `canceled`; recebimento por `received_at`; pagamento por `paid_at` | A caminho, Recebida, Paga, Cancelada |
| Forma de pagamento da compra | texto livre sugerido: Pix, Boleto, Dinheiro, Cartão de crédito, Cartão de débito, Transferência | — |
| Status do orçamento | `draft`, `sent`, `approved`, `paid`, `declined` (+ `expired` calculado) | Rascunho, Enviado, Aprovado, Pago, Recusado, Vencido |
| Lançamento de caixa | `sale`, `refund`, `withdrawal`, `deposit`, `receivable` | Venda, Estorno, Sangria, Suprimento, Fiado recebido |
| Forma no caixa | `cash`, `pix`, `card` | — |
| Tipo de pagamento da equipe | `monthly`, `daily`, `commission` | Fixo mensal, Diária, Só comissão |
| Status do pagamento da equipe | `scheduled`, `paid`, `canceled` | Agendado, Pago, Cancelado |
| Vale da equipe | `advance`, `discount` | Vale (adiantamento), Desconto |
| Despesa | tipo `fixed`/`variable`; repetição `none`/`weekly`/`monthly` | Fixa/Variável; Uma vez/Toda semana/Todo mês |
| Categoria de despesa | Ocupação, Contas de consumo, Equipe, Marketing, Impostos e taxas, Serviços, Outros | — |
| Conta a pagar (calculado) | `paid`, `overdue`, `due_soon` (até 3 dias), `open` | Paga, Atrasada, Vence em breve, A pagar |
| Fiado (calculado) | `overdue`, `due_today`, `upcoming` | Atrasado há N dias, Vence hoje, Vence em N dias |
| Cobrança (Asaas) | método `pix`/`boleto`/`card`; status `pending`/`paid`/`canceled`/`refunded` (+ `overdue` calculado); ambiente `sandbox`/`production` | Em aberto, Vencida, Paga, Cancelada, Estornada |
| Lembrete de cobrança | tipo `before`/`due`/`after`; status `pending`/`sent`/`skipped`/`canceled` | Antes de vencer, No dia, Depois de vencer |
| Extrato | origem `ofx`/`csv`; status `pending`/`matched`/`divergent`/`ignored` | Pendente, Conciliado, Divergente, Ignorado |
| Aviso (sino) | `stock_low`, `receivable_due`, `subscription`, `birthday`, `customer_idle`, `charge_paid`, `reminder_due`, `site_lead`, `support_reply`, `training` | — |
| Chamado de suporte | `open`, `answered`, `resolved`; autor `customer`/`evo` | Aguardando o Evo, Respondido, Resolvido |
| Treinamento | `requested`, `confirmed`, `done`, `canceled` | — |
| Modelo do site | `aurora`, `noturno`, `feira`, `salao`, `oficina`, `sabor` | — |
| Marca | tema `evo`/`claro`/`escuro`; fonte `evo`/`serifa`/`arredondada`; cantos `arredondado`/`reto`; densidade `confortavel`/`compacta` | — |
| Segmento | `commerce`, `services`, `food`, `beauty`, `repair`, `production`, `autonomous`, `resale`, `other` | Comércio / loja, Serviços, Alimentação, Beleza e saúde, Oficina / técnico, Produção / artesanato, Autônomo / freelancer, Revenda, Outro |
| Termo do cliente | `auto`, `cliente`, `paciente`, `aluno` | muda "Clientes" na tela |
| Regra de venda sem saldo | `warn`, `block` | Avisar e deixar vender, Bloquear a venda |
| Histórico: entidade | `produto`, `preco`, `estoque`, `cliente`, `venda` | Produto, Preço, Estoque, Cliente, Venda |
| Retenção do histórico | 30, 90 (padrão), 180, 365 dias | — |
| Auditoria: admin Evo | `list_companies`, `view_company`, `set_module`, `set_subscription` | — |

### 4.3 Entidades (tabelas) e seus campos

Tipos abreviados: `uuid`, `text`, `int`, `cents` (bigint, centavos), `qty` (numeric(14,3)), `date`, `ts` (timestamptz), `bool`, `json`, `text[]`. "FK" aponta para outra tabela. Todas têm `company_id` (FK `companies`), `created_at`, `updated_at`, `created_by`, salvo quando dito.

**Plataforma e acesso**

| Tabela | Campos principais |
| --- | --- |
| `companies` | `name`, `document`, `segment`, `segment_other`, `phone`, `email`, `logo_url`, `brand` (json), `settings` (json: `stock_policy`, lembretes, retenção), `customer_term`, `team_size`, `sales_channels` (text[]), `pains` (text[]), `profile_done_at`, `deletion_requested_at`, `deletion_scheduled_for` |
| `company_members` | `user_id`, `role`, `profile`, `permissions` (json: `screens`, `special`), `active`, `blocked_at`, `unit_id` |
| `company_invites` | `email`, `role`, `expires_at`, `accepted_at`, `accepted_by` |
| `invite_sends` | `email`, `sent_at` (controle de limite; sem acesso do cliente) |
| `company_modules` | `module_key`, `enabled_at` |
| `company_counters` | `key` (`sale`, `purchase`, `quote`), `value` (numeração sequencial por empresa) |
| `subscriptions` | `plan`, `status`, `billing_cycle`, `trial_ends_at`, `paid_until`, `price_cents`, `requested_plan`, `requested_cycle`, `requested_at`, `notes` |
| `plan_limits`, `plan_features`, `plan_module_levels` | Tabelas de referência do plano (sem `company_id`; o teste confere que batem com `packages/core/src/plans.ts`) |
| `notifications` | `kind`, `title`, `ref_id`, `dedupe_key`, `read_at`, `dismissed_at` |
| `audit_logs` | `user_id`, `action`, `detail` (json), `created_at` |
| `admin_access_logs` | `admin_id`, `company_id`, `action`, `detail`; sem `company_id` obrigatório |

**Cadastros**

| Tabela | Campos principais |
| --- | --- |
| `customers` | `name`, `phone`, `email`, `document`, `address` (json: cep, street, number, complement, district, city, state), `birthday` (date), `notes`, `tags` (text[] até 10, cada uma até 30, minúsculas, sem repetir), `stage`, `stage_since`, `reminders_paused`, `active` |
| `customer_notes` | `customer_id`, `body` |
| `products` | `kind`, `name`, `sku`, `barcode` (único por empresa), `category_id`, `unit`, `price_cents`, `cost_cents`, `min_stock` (qty), `track_stock`, `description`, `photo_url`, `parent_id` (variação), `variant` (json: tamanho, cor), `active` |
| `categories` | `name`, `kind`, `active` |
| `recipe_items` | `product_id`, `supply_id` (insumo), `quantity` (ficha técnica) |
| `suppliers` | `name`, `phone`, `link`, `links` (json: itens que vende com canal e url), `notes`, `active` |
| `units` | `name`, `address`, `manager_name`, `is_main`, `active` |

**Estoque**

| Tabela | Campos principais |
| --- | --- |
| `stock_movements` | `product_id`, `unit_id`, `kind`, `quantity` (com sinal), `reason`, `note`, `ref_type`, `ref_id`. **Não se altera nem apaga**; saldo = soma |
| `stock_levels` | `product_id`, `quantity` (saldo derivado) |
| `unit_stock_levels` | `unit_id`, `product_id`, `quantity` |

**Vendas e dinheiro**

| Tabela | Campos principais |
| --- | --- |
| `sales` | `number` (sequencial por empresa), `customer_id`, `seller_id`, `unit_id`, `sold_at`, `status`, `subtotal_cents`, `discount_cents`, `surcharge_cents`, `total_cents`, `notes`, `receipt_token` (código público), `canceled_at`, `canceled_by`, `cancel_reason` |
| `sale_items` | `sale_id`, `product_id`, `description`, `quantity`, `unit_price_cents`, `unit_cost_cents` (custo no momento), `discount_cents`, `surcharge_cents`, `total_cents`, `position` |
| `sale_payments` | `sale_id`, `method`, `amount_cents`, `received_cents` (dinheiro), `due_date` (fiado), `paid_at` |
| `receivable_payments` | `sale_payment_id`, `amount_cents`, `method`, `paid_at`, `charge_id` |
| `cash_sessions` | `unit_id`, `opened_at`, `opened_by`, `opening_cents`, `expected_cents`, `counted_cents`, `closed_at`, `closed_by` |
| `cash_entries` | `session_id`, `kind`, `method`, `amount_cents`, `sale_id`, `note` |
| `quotes` | `number`, `customer_id`, `customer_name`, `status`, `valid_until`, `subtotal_cents`, `discount_cents`, `total_cents`, `notes`, `public_code`, `sale_id`, `decided_at`, `decided_ip` |
| `quote_items` | `quote_id`, `product_id`, `description`, `quantity`, `unit_price_cents`, `discount_cents`, `total_cents`, `position` |

**Compras e contas**

| Tabela | Campos principais |
| --- | --- |
| `purchases` | `number`, `supplier_id`, `unit_id`, `purchased_at`, `due_date`, `payment_method`, `installments` (1 a 48), `notes`, `total_cents`, `status`, `received_at`, `paid_at`, `update_cost`, `canceled_at`, `cancel_reason` |
| `purchase_items` | `purchase_id`, `product_id` (opcional), `description`, `quantity`, `unit_cost_cents`, `total_cents`, `position` |
| `payables` | `description`, `supplier`, `amount_cents`, `due_on`, `paid_at`, `paid_by`, `note` |
| `expenses` | `description`, `category`, `kind`, `amount_cents`, `recurrence`, `starts_on`, `ends_on`, `paid`, `unit_id`, `active` |

**Equipe**

| Tabela | Campos principais |
| --- | --- |
| `employees` | `name`, `role`, `phone`, `cpf` e `pix_key` (**só o dono vê**), `pay_type`, `amount_cents`, `commission_pct`, `pay_day` (1 a 31), `goal_cents`, `user_id` (liga ao login), `unit_id`, `active` |
| `payroll_advances` | `employee_id`, `kind`, `amount_cents`, `occurred_on`, `note`, `payment_id` |
| `payroll_payments` | `employee_id`, `period` (`aaaa-mm`), `due_date`, `status`, `base_cents`, `days`, `sales_cents`, `commission_cents`, `advances_cents`, `discounts_cents`, `total_cents`, `paid_at`, `public_code` |
| `staff_tasks` | `employee_id`, `title`, `due_on`, `done`, `done_at` |

**Deluxe**

| Tabela | Campos principais |
| --- | --- |
| `gateway_accounts` | `provider`, `environment`, `key_hint` (4 últimos caracteres), `secret_id` (chave cifrada, lida só por Edge Function), `fees` (json pix/boleto/card), `webhook_ref`, `webhook_token_hash` |
| `charges` | `number`, `customer_id`, `sale_payment_id`, `method`, `amount_cents`, `due_on`, `status`, `environment`, `provider_ref`, `link`, `pix_code`, `boleto_line`, `paid_at`, `paid_cents`, `canceled_at`, `description` |
| `reminder_queue` | `customer_id`, `charge_id`, `sale_payment_id`, `kind`, `due_on`, `scheduled_at`, `status`, `sent_at`, `sent_by`, `source_key`, `notified_at` |
| `statement_imports` | `source`, `file_name`, `lines_total`, `lines_new` |
| `statement_lines` | `import_id`, `posted_on`, `description`, `amount_cents` (negativo = saída), `bank_id`, `line_hash` (evita duplicar), `status`, `match_kind`, `match_id`, `matched_at`, `note` |
| `sites` | `slug` (3 a 40 letras, números ou hífens), `model`, `content` (json), `published`, `published_at` |
| `site_leads` | `site_id`, `name`, `phone`, `message`, `ip_hash`, `read_at` |
| `support_tickets` | `number`, `subject` (3–120), `description` (10–4.000), `attachment_path`, `status`, `response_hours`, `due_at`, `last_reply_at`, `resolved_at` |
| `support_replies` | `ticket_id`, `author`, `author_id`, `body` (1–4.000) |
| `training_requests` | `preferred_date`, `preferred_time`, `notes`, `status`, `scheduled_at`, `admin_note` |

### 4.4 Validações de formulário (campo a campo)

Valem no navegador (Zod em `packages/core`) **e** de novo no banco. Teste os dois: tente burlar a tela e chame a regra pelo banco (RPC) quando possível.

**Conta e login**

| Campo | Regra | Mensagem |
| --- | --- | --- |
| E-mail | obrigatório, formato válido, vira minúsculo | "Digite seu e-mail" / "Esse e-mail parece incompleto. Confira o @ e o domínio" |
| Senha (login) | mínimo 6 | "A senha tem pelo menos 6 caracteres" |
| Senha (cadastro e nova) | mínimo 8; medidor de força (Muito fraca a Forte) | "Use pelo menos 8 caracteres" |
| Repetir senha | igual à senha | "As senhas não são iguais" |
| Nome (cadastro) | mínimo 3 | "Digite seu nome completo" |
| Nome do negócio | mínimo 2 | "Digite o nome do seu negócio" |
| WhatsApp (cadastro) | pelo menos 10 dígitos | "Digite o telefone com DDD, ex.: (14) 99112-1573" |
| Termos | marcado | "Aceite os termos para criar a conta" |
| Meu perfil: nome | 3 a 80 | "Use até 80 caracteres" |
| Troca de senha | senha atual preenchida; nova ≠ atual | "A senha nova precisa ser diferente da atual." / "A senha atual não confere." |

**Empresa**

| Campo | Regra |
| --- | --- |
| Nome | 2 a 120 |
| CPF/CNPJ | opcional; se preenchido, dígito verificador válido |
| Segmento | um dos 9 valores ou vazio |
| Telefone | vazio ou 10–11 dígitos |
| E-mail | vazio ou válido |
| Logo | JPG, PNG ou WEBP, até 2 MB |
| Convite | e-mail válido; 10/hora; 10 min por e-mail |

**Cliente**

| Campo | Regra |
| --- | --- |
| Nome | 2 a 120 (obrigatório) |
| Telefone | vazio ou 10–11 dígitos |
| E-mail | vazio ou válido |
| CPF/CNPJ | vazio ou válido |
| CEP | vazio ou 8 dígitos |
| Rua / Bairro / Cidade | até 120 / 80 / 80 |
| Número | até 20 |
| UF | até 2 letras, vira maiúscula |
| Aniversário | `aaaa-mm-dd` ou vazio |
| Anotações | até 2.000 |
| Tags | até 10; cada uma até 30 |
| Etapa | `talking`, `in_progress` ou `done` |
| Duplicidade | aviso ao salvar com telefone ou CPF/CNPJ iguais ao de outro cliente; dá para salvar assim mesmo |

**Produto**

| Campo | Regra |
| --- | --- |
| Tipo | Produto, Insumo ou Serviço |
| Nome | 2 a 120 |
| Código (SKU) | até 60 |
| Código de barras | 4 a 40 letras/números/hífen; único na empresa |
| Categoria | até 60; cria na hora |
| Unidade | uma das 8 |
| Preço de venda | inteiro ≥ 0; **maior que zero**, exceto insumo |
| Custo | inteiro ≥ 0 |
| Estoque mínimo | ≥ 0 |
| Estoque inicial | ≥ 0; inteiro para unidades inteiras; só na criação |
| Controlar estoque | liga/desliga (serviço não controla) |
| Descrição | até 1.000 |
| Foto | JPG, PNG ou WEBP, até 5 MB |
| Variação | tamanho e/ou cor (1 a 30 letras); pelo menos um; sem repetir a mesma combinação |
| Ficha técnica | só produto; insumos sem repetir; quantidade > 0 com até 3 casas |

**Ajuste de estoque**

| Campo | Regra |
| --- | --- |
| Modo | Entrada (soma, positiva) ou Ajuste (soma ou tira) |
| Quantidade | diferente de zero; inteira para unidades inteiras |
| Motivo | obrigatório no ajuste: Perda, Quebra, Contagem ou Outro |
| Observação | até 300; **obrigatória (3+ letras)** se o motivo for "Outro" |

**Venda**

| Campo | Regra |
| --- | --- |
| Itens | pelo menos 1; quantidade > 0; produto ativo e que não seja insumo |
| Desconto do item | ≤ valor do item (quantidade × preço + acréscimo) |
| Desconto e acréscimo no total | ≥ 0; desconto ≤ total |
| Pagamentos | a soma fecha **exatamente** o total |
| Dinheiro | "recebi" ≥ valor; troco = recebi − valor |
| Fiado | exige cliente e vencimento |
| Variação | produto com variações exige escolher a variação |
| Sem saldo | conforme a regra da empresa: avisa e deixa, ou bloqueia ("Sem saldo de X: faltam N no estoque.") |
| Cancelamento | motivo obrigatório; só quem tem Vendas/Excluir |

**Fiado (recebimento)**: valor inteiro > 0, não passa do que falta; forma Dinheiro, Pix ou Cartão.

**Orçamento**: ≥ 1 item; validade padrão 7 dias; desconto não negativo; cliente opcional (nome livre); status só avança nas regras da seção 5.8.

**Compra**: fornecedor obrigatório; ≥ 1 item com quantidade e custo > 0; forma de pagamento obrigatória; vencimento não anterior à compra; parcelas de 1 a 48; máx. de itens por compra definido no banco ("Compra com itens demais.").

**Fornecedor**: nome 2–120; telefone vazio ou 10–11 dígitos; link começa com `http://` ou `https://` (até 500); observações até 2.000; itens que vende (nome, onde vende, link).

**Equipe**: nome obrigatório; CPF e Pix só o dono vê; tipo de pagamento; valor; comissão %; dia do pagamento (1 a 31; mês curto usa o último dia); meta mensal; vale/desconto com data e valor > 0.

**Despesa**: descrição, categoria, tipo, valor > 0, repetição, início, fim opcional (vazio = sem fim). Saldo inicial não negativo.

**Cobrança Asaas**: cliente (com CPF/CNPJ cadastrado); valor **mínimo R$ 5,00**; método Pix, boleto ou cartão; vencimento de hoje até 1 ano; descrição 2–200. Chave Asaas: 20 a 300 caracteres, sem espaços. Taxas de 0 a 20%.

**Lembretes**: dias antes 0–30; dias depois 0–60; horário `HH:MM`; cada mensagem 10 a 600 caracteres; variáveis `{cliente}`, `{valor}`, `{vencimento}`, `{link}` (sem link, a frase do link é omitida).

**Marca**: cores `#RRGGBB`; contraste mínimo AA (cor com pouco contraste é recusada); tema, fonte, cantos e densidade dentre os valores da seção 4.2; textos de rodapé e agradecimento.

**Site**: endereço 3–40 (letras, números, hífen; palavras reservadas como `admin`, `api`, `login`, `suporte` recusadas; único); nome ≤ 60; frase ≤ 80; sobre ≤ 400; horário ≤ 120; endereço ≤ 160; título Google ≤ 60; descrição Google ≤ 160; até 8 produtos em destaque; até 12 fotos; WhatsApp só números com DDD. Formulário público: nome, WhatsApp com DDD e mensagem; limite de envios ("Muitas mensagens seguidas…").

**Suporte**: assunto 3–120; descrição 10–4.000; resposta 1–4.000; anexo PNG, JPEG, WEBP, PDF ou TXT de até 5 MB; limite diário de chamados.

**Backup**: senha do arquivo com 8+ caracteres (cifra no navegador, PBKDF2 210.000 voltas); formato `evo-backup` versão 2.

**Importação**: CSV (UTF-8 ou Windows-1252) ou `.xlsx`; até **2.000 linhas**; colunas por nome (aceita apelidos como `sku`, `ref`, `grupo`); produtos: nome, tipo, categoria, unidade, preço, custo, estoque, estoque mínimo, código; clientes: nome, telefone, e-mail, CPF/CNPJ, CEP, endereço, número, bairro, cidade, UF, aniversário, observações. Linha ruim fica de fora com o motivo.

**Extrato**: OFX ou CSV (escolha de colunas); até 5.000 linhas por arquivo; linhas já importadas (mesmo `line_hash`) não duplicam.

**Exclusão**: digitar `EXCLUIR` (empresa) ou `EXCLUIR MINHA CONTA` (conta) para confirmar.

### 4.5 Retornos públicos (o que as páginas sem login recebem)

| Retorno | Campos |
| --- | --- |
| Orçamento público (`public_quote`) | empresa (nome, telefone, logo, marca), número, status, validade, **primeiro nome** do cliente, observações, subtotal, desconto, total, itens (descrição, qtd., preço, desconto, total) |
| Comprovante público (`public_receipt`) | empresa, número, data, status, **primeiro nome** do cliente, subtotal, desconto, acréscimo, total, itens, pagamentos (forma, valor, vencimento, pago) |
| Recibo de folha (`public_payroll_receipt`) | empresa, nome e função da pessoa, período, data do pagamento, base, dias, vendas, comissão, vales, descontos, total, marca d'água (plano sem recibo limpo) |
| Site público (`public_site`) | conteúdo publicado, modelo, produtos em destaque, marca |

Nenhum deles pode trazer CPF, telefone do cliente, e-mail, custo, margem nem dados de outra empresa.

---

## 5. Funções por módulo, com roteiro de testes

Convenção: "empresa A" é a do dono que testa; "empresa B" é a de outra pessoa, usada nos testes de isolamento.

### 5.1 Entrada: cadastro, login e recuperação de senha

**Telas:** `/cadastro`, `/login`, `/nova-senha`, `/empresa`. **Quem:** qualquer pessoa.

**O que faz**
- Cadastro com nome, nome do negócio, e-mail, WhatsApp, senha (com medidor de força) e aceite dos Termos e da Política de Privacidade. Cria a conta (Supabase Auth) e a primeira empresa, com 14 dias de teste Deluxe.
- Login com e-mail e senha e "Lembrar de mim". Mostra o nome de quem entrou ("Que bom te ver, …") e avisa quando a sessão terminou.
- "Esqueci a senha": envia link para `/nova-senha`.
- `/empresa`: depois do login, lista **convites pendentes** para aceitar, ou cria uma empresa nova (nome, CPF/CNPJ opcional, tipo de negócio). Pode escolher depois.
- Mensagens de erro do Auth em português (senha errada, e-mail não confirmado, e-mail já cadastrado, senha fraca, muitas tentativas, sem conexão).

**Regras:** senhas só pelo Supabase Auth; a confirmação de e-mail está desligada até haver SMTP próprio; até 5 empresas por pessoa; teste grátis só na 1ª empresa.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| AUT-01 | Cadastro completo | Preencher tudo certo, aceitar termos, enviar | Conta criada, mensagem "Conta criada. Bora organizar o negócio.", entra no sistema na empresa nova com teste de 14 dias | P1 |
| AUT-02 | Cadastro com erros | Enviar vazio; nome com 2 letras; e-mail sem `@`; telefone com 9 dígitos; senha com 7; sem aceitar termos | Cada campo mostra a mensagem da seção 4.4, nada é criado | P1 |
| AUT-03 | E-mail repetido | Cadastrar o mesmo e-mail duas vezes | "Esse e-mail já tem conta. Entre com ele ou use outro." | P1 |
| AUT-04 | Medidor de senha | Digitar `abc`, `abcdefgh`, `Abcdefgh1`, `Abcdefgh1!xyz` | Rótulos de Muito fraca a Forte, em ordem crescente | P3 |
| AUT-05 | Login correto | Entrar com e-mail e senha | Vai para a primeira tela do menu liberada (ou Configurações se nenhum módulo) | P1 |
| AUT-06 | Login com senha errada | Errar a senha | "E-mail ou senha incorretos…", sem dizer qual dos dois errou | P1 |
| AUT-07 | Muitas tentativas | Errar a senha várias vezes seguidas | "Muitas tentativas seguidas. Espere um minuto…" | P2 |
| AUT-08 | Lembrar de mim | Entrar com e sem a opção, fechar e abrir o navegador | Com a opção a sessão continua; sem ela, pede login | P2 |
| AUT-09 | Sessão vencida | Apagar a sessão em outra aba e agir | "Sua sessão terminou. Entre de novo." e volta ao login, sem tela quebrada | P1 |
| AUT-10 | Esqueci a senha | Pedir link, abrir, definir senha nova (8+), repetir igual | "Senha nova salva."; login com a nova funciona, a antiga não | P1 |
| AUT-11 | Link de senha vencido ou reutilizado | Abrir o mesmo link duas vezes | "Esse link venceu ou já foi usado. Peça um novo…" | P2 |
| AUT-12 | Senhas diferentes na nova senha | Digitar duas senhas diferentes | "As senhas não são iguais" | P2 |
| AUT-13 | Rota protegida sem login | Abrir `/vendas`, `/configuracoes`, `/admin` sem sessão | Redireciona ao login; nenhum dado aparece | P1 |
| AUT-14 | Convite pendente | Convidar um e-mail, criar a conta com ele, entrar | `/empresa` mostra "Você foi convidado:"; aceitar entra na empresa A com o perfil dado | P1 |
| AUT-15 | Convite de outro e-mail | Aceitar convite estando logado com outro e-mail | "Convite inválido, vencido ou de outro e-mail." | P1 |
| AUT-16 | Criar empresa extra | Criar empresas até 5; tentar a 6ª | A 6ª é recusada com mensagem em português; as empresas seguintes nascem Essencial, sem novo teste | P1 |
| AUT-17 | Trocar de empresa | Menu da conta → "Trocar de empresa" | Dados, menu e módulos mudam; aviso "Agora você está em …" | P1 |
| AUT-18 | Sair | Menu da conta → Sair | Volta ao login; botão "voltar" do navegador não mostra dados | P1 |
| AUT-19 | Termos e privacidade | Abrir os links no cadastro | `/termos` e `/privacidade` abrem sem login com o texto do dono do produto | P3 |

### 5.2 Início guiado, perfil do negócio, tour e primeiros passos

**Telas:** `/comecar`, `/bem-vindo`, tour de boas-vindas, lista "primeiros passos" no painel. **Quem:** dono.

**O que faz**
- `/comecar`: o dono escolhe os módulos (respeitando dependências), cadastra o primeiro produto ou importa planilha, importa clientes (opcional) e conclui indo para a primeira venda. "Pular por agora" disponível. Só o dono faz.
- `/bem-vindo`: perfil do negócio — tipo de negócio, como vende (balcão, WhatsApp/Instagram, online, encomenda), tamanho do time (só eu, 1 a 3, 4 ou mais), o que mais pesa (estoque, lucro, cobrar, contatos, equipe) e como chamar quem compra (Cliente, Paciente, Aluno). O vocabulário da tela muda ("Clientes" vira "Pacientes").
- Tour guiado (pular, voltar, rever em Configurações) e checklist "primeiros passos" (cadastrar produto, cliente, primeira venda, fornecedor; no Deluxe, roteiro de implantação).
- Dashboard convida o dono a responder o perfil até ele preencher.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| ONB-01 | Fluxo feliz | Conta nova → `/comecar` → escolher módulos → cadastrar produto → concluir | Cai na primeira venda; `finish_onboarding` marca o início como concluído | P1 |
| ONB-02 | Dependência de módulo | Marcar Vendas sem Produtos | A tela liga Produtos junto ou avisa; nunca deixa combinação inválida | P1 |
| ONB-03 | Funcionário no início guiado | Entrar como Vendedor e abrir `/comecar` | "Só o dono faz o início guiado" | P2 |
| ONB-04 | Pular | Tocar "Pular por agora" | Vai ao sistema; o início pode ser reaberto em Configurações | P3 |
| ONB-05 | Perfil do negócio | Responder `/bem-vindo` e salvar | "Perfil salvo"; escolher "Paciente" troca o termo no menu e nas telas de clientes | P2 |
| ONB-06 | Convite do perfil | Dashboard com perfil vazio | Cartão "Conte sobre o seu negócio"; some depois de responder | P3 |
| ONB-07 | Tour | Abrir com conta nova; pular; rever em Configurações | Passos apontam para elementos reais, "Passo anterior" e "Pular" funcionam | P3 |
| ONB-08 | Primeiros passos | Fazer cada tarefa | Cada item marca sozinho; "Esconder primeiros passos" some e não volta sozinho | P3 |

### 5.3 Módulos, equipe e perfis de acesso (Configurações)

**Telas:** `/configuracoes` (abas Geral, Cobrança, Segurança), cartões Módulos, Usuários e convites, Dados da empresa, Regras da empresa, Categorias, Seus dados e privacidade. **Quem:** dono.

**O que faz**
- **Módulos:** liga e desliga com as dependências (seção 3.4); o dono vê o plano ao lado.
- **Usuários e convites:** convida por e-mail (Edge Function `invite-staff`), lista membros e convites pendentes, cancela convite, **bloqueia ou libera**, **remove** a pessoa, escolhe o **perfil de acesso** e abre "Permissões por tela" (grade Ver/Criar/Editar/Excluir por tela e as 4 permissões especiais).
- **Dados da empresa:** nome, CPF/CNPJ, tipo de negócio, telefone, e-mail, logo (recorte, até 2 MB, "Tirar o logo").
- **Regras da empresa:** venda sem estoque = avisar e deixar vender, ou bloquear.
- **Categorias:** renomear e apagar (sem produto ativo ligado).
- **Seus dados e privacidade (LGPD):** baixar meus dados; **excluir a empresa** (agenda para 30 dias, somente leitura até lá, dá para desistir); **excluir minha conta** (imediata, recusada a quem é dono de empresa não agendada).
- **Ajuda:** rever o tour, mostrar primeiros passos, atalhos (`Ctrl K`, `[` recolhe o menu).

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| CFG-01 | Ligar e desligar módulo | Desligar Estoque; abrir `/estoque`; religar | Item some do menu; a rota mostra "Ligar em Configurações"; dados voltam intactos ao religar | P1 |
| CFG-02 | Desligar com dependente | Desligar Produtos com Vendas ligado | "Desative antes o módulo Vendas: ele depende de Produtos." | P1 |
| CFG-03 | Ligar sem dependência | Ligar Orçamentos sem Clientes | "Ative antes o módulo Clientes…" | P1 |
| CFG-04 | Módulo desligado no banco | Com Vendas desligado, chamar `create_sale` direto | "O módulo Vendas está desligado." (42501) | P1 |
| CFG-05 | Só o dono mexe | Como Gerente, chamar `set_company_module` | "Só o dono da empresa pode ativar ou desativar módulos." | P1 |
| CFG-06 | Convidar | Convidar `pessoa@email.com` com perfil Vendedor | Aparece em "Convites pendentes"; e-mail enviado | P1 |
| CFG-07 | Limite de convites | Enviar 11 convites em 1 hora; reenviar ao mesmo e-mail em < 10 min | "Você já enviou 10 convites na última hora…" / "Este e-mail já recebeu um convite há pouco. Espere 10 minutos…" | P2 |
| CFG-08 | Limite de usuários do plano | No Essencial/Pro, convidar o 2º usuário; no Completo, o 4º | Janela de limite com "Ver planos"; nada é criado (53400) | P1 |
| CFG-09 | Perfil e permissões | Criar um Personalizado: só Vendas (ver, criar); salvar | "Acesso de X salvo."; ao recarregar, a pessoa só vê Vendas | P1 |
| CFG-10 | Marcar ação liga "Ver" | Marcar "Editar" em Produtos | "Ver" marca junto; tirar "Ver" limpa as outras ações | P2 |
| CFG-11 | Bloquear e liberar | Bloquear a pessoa; ela tenta usar; liberar | Bloqueada não acessa; liberada volta | P1 |
| CFG-12 | Remover pessoa | Remover membro | "Pessoa removida da equipe"; perde acesso na hora | P1 |
| CFG-13 | Último dono | Tentar remover ou rebaixar o único dono | "A empresa precisa ter pelo menos um dono ativo." | P1 |
| CFG-14 | Perfis de acesso por plano | No Pro, abrir "Perfil de acesso" | Cadeado "Perfis de acesso fazem parte do plano Completo"; o banco também recusa | P2 |
| CFG-15 | Dados da empresa | Salvar nome, CPF/CNPJ válido, telefone, e-mail, logo | "Dados da empresa salvos"; logo aparece no menu, recibo e orçamento | P2 |
| CFG-16 | Dados inválidos | CNPJ com dígito errado; logo de 3 MB; formato GIF | Mensagens da seção 4.4; nada salvo | P2 |
| CFG-17 | Regra de venda sem estoque | Trocar entre "Avisar" e "Bloquear" e vender sem saldo | Avisar: vende e mostra aviso; Bloquear: "Sem saldo de X: faltam N no estoque." | P1 |
| CFG-18 | Categorias | Renomear e apagar uma categoria | "Nome atualizado" / "Categoria apagada"; produtos desligam da categoria sem sumir | P2 |
| CFG-19 | Baixar meus dados | "Baixar meus dados" | Arquivo com os dados da empresa; só o dono consegue | P2 |
| CFG-20 | Excluir empresa | Digitar `EXCLUIR`; confirmar | "Exclusão agendada para dd/mm/aaaa"; faixa avisa; empresa fica **só leitura**; "Desfazer a exclusão" volta ao normal | P1 |
| CFG-21 | Exclusão efetiva | Simular a data (`purge_scheduled_companies`) | Empresa e dados somem; pg_cron roda a limpeza | P2 |
| CFG-22 | Excluir conta | Dono de empresa ativa tenta excluir a conta | Recusa: "Você é dono da empresa "X". Peça a exclusão dela antes…"; funcionário exclui e sai | P1 |
| CFG-23 | Confirmação digitada | Digitar texto errado | "Digite EXCLUIR para confirmar." | P2 |
| CFG-24 | Atalhos | `Ctrl K` abre a busca; `[` recolhe o menu; `Esc` fecha janelas | Funcionam sem digitar dentro de campo | P3 |

### 5.4 Clientes, ficha, histórico, anotações e funil

**Telas:** `/clientes`, `/clientes/[id]`, `/funil`. **Módulos:** Clientes (Histórico exige Clientes e Vendas; Funil exige Clientes). **Plano Essencial:** até 10 clientes.

**O que faz**
- **Lista:** busca por nome, telefone ou documento; filtro por etapa e por tag; "Mostrar inativos"; colunas Cliente, Telefone, Documento, Cidade, Etapa, Total comprado; ações Editar, Inativar; importar planilha.
- **Cadastro:** campos da seção 4.4, tags com sugestões (atacado, varejo, recorrente, vip, indicação), busca de CEP, aviso de **duplicidade** (telefone ou CPF/CNPJ).
- **Cadastro rápido** (nome e telefone) dentro da venda.
- **Ficha:** contato, endereço, observações; indicadores (compras, total gasto, ticket médio, última compra); **mais comprados** (por quantidade); histórico de compras com itens; **anotações de atendimento** (criar e apagar); **orçamentos e fiado em aberto**; botão WhatsApp (`wa.me`); atalho "Registrar venda"; lembretes de cobrança do cliente; pausar lembretes.
- **Inativar** em vez de apagar (cliente com compras nunca some).
- **Funil:** quadro em 3 colunas (Conversando, Em andamento, Finalizado); arrastar cartão muda a etapa e desfaz; busca por nome, telefone ou cidade; filtros (todos, parados há 5+ dias, já compraram); ao finalizar sugere registrar a venda.
- **Lembretes:** aniversário (próximos dias) e cliente sem comprar há X dias entram no sino.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| CLI-01 | Cadastrar completo | Preencher todos os campos válidos e salvar | Cliente na lista; CEP preencheu endereço; telefone e documento salvos só com dígitos e exibidos com máscara | P1 |
| CLI-02 | Só o nome | Salvar apenas o nome | Salva; demais campos vazios | P1 |
| CLI-03 | Validações | Nome com 1 letra; e-mail sem `@`; CPF `111.111.111-11`; CNPJ com dígito errado; CEP com 7 dígitos; telefone com 9 | Cada campo mostra a mensagem; nada salvo | P1 |
| CLI-04 | Limites de texto | Nome de 121 letras, anotações de 2.001, 11 tags, tag de 31 letras | Recusa com a mensagem do campo | P2 |
| CLI-05 | Duplicidade | Cadastrar outro cliente com o mesmo telefone | Aviso "Fulano já usa esse telefone." com link; dá para salvar mesmo assim | P2 |
| CLI-06 | Tags | Digitar `VIP`, ` vip `, `Vip` | Vira uma só tag `vip` (minúscula, sem repetir) | P2 |
| CLI-07 | Buscar e filtrar | Buscar por parte do nome, telefone e CPF; filtrar por etapa e tag; "Limpar filtros" | Lista confere; vazio mostra "Nenhum cliente encontrado" | P1 |
| CLI-08 | Editar | Mudar nome e telefone | Atualiza na lista e na ficha; registro de alterações anota | P1 |
| CLI-09 | Inativar e reativar | Inativar; ligar "Mostrar inativos"; reativar | Sai da busca da venda; reativar respeita o limite do plano | P1 |
| CLI-10 | Limite do Essencial | Cadastrar o 11º cliente no Essencial | Janela de limite com "Ver planos"; banco recusa (53400) | P1 |
| CLI-11 | Cadastro rápido na venda | Na venda, "Cadastrar cliente novo" só com nome e telefone | Cliente criado e já selecionado na venda | P1 |
| CLI-12 | Ficha: indicadores | Cliente com 3 compras e 1 cancelada | Compras, total gasto e ticket médio **ignoram a cancelada**; última compra correta | P1 |
| CLI-13 | Ficha: mais comprados | Comprar o mesmo item em vendas diferentes | Soma de quantidade correta, ordenada | P2 |
| CLI-14 | Ficha: histórico | Abrir uma compra | Mostra itens, quantidade, preço e total; venda cancelada marcada "Cancelada" | P1 |
| CLI-15 | Anotações | Criar e apagar | "Anotação salva"; some ao apagar; autor e data registrados | P2 |
| CLI-16 | Pendências | Cliente com fiado e orçamento em aberto | Os dois aparecem em "Orçamentos e pendências"; sem pendência mostra "Nada pendente com este cliente." | P2 |
| CLI-17 | WhatsApp | Tocar WhatsApp com e sem telefone | Abre `wa.me/55…` com o número limpo; sem telefone o botão avisa/desabilita | P2 |
| CLI-18 | Cliente de outra empresa | Abrir `/clientes/<id de B>` logado em A | "Não achei esse cliente"; nenhum dado de B | P1 |
| CLI-19 | Permissão | Vendedor edita cliente; Estoquista abre Clientes | Vendedor pode (ver, criar, editar); Estoquista não vê a tela | P1 |
| CLI-20 | Módulo Histórico desligado | Desligar Histórico por cliente | Ficha perde histórico e indicadores; cadastro continua | P2 |
| FUN-01 | Mover no funil | Arrastar um cartão de Conversando para Em andamento | Etapa muda; mensagem com "Desfazer" volta | P1 |
| FUN-02 | Finalizar | Mover para Finalizado | "Cliente finalizado. Que tal registrar a venda?" com atalho | P2 |
| FUN-03 | Filtros do funil | "Parados há 5+ dias" e "Já compraram" | Mostra só quem atende ao filtro; `stage_since` conta a partir da última mudança | P2 |
| FUN-04 | Funil vazio | Empresa sem clientes | "Seu funil está vazio" com "Cadastrar cliente" | P3 |
| FUN-05 | Mover sem permissão | Perfil só com "Ver" no Funil tenta arrastar | Banco recusa; tela volta o cartão e mostra mensagem | P1 |
| CLI-21 | Aniversário e cliente parado | Cliente com aniversário próximo e outro sem comprar há X dias | Avisos no sino (`birthday`, `customer_idle`), com um aviso por cliente e período | P2 |

### 5.5 Produtos, insumos, serviços, variações e ficha técnica

**Telas:** `/produtos` (abas Produtos, Insumos, Serviços, conforme o código), janelas de Variações, Ficha técnica e Preço por fornecedor. **Módulo:** Produtos. **Essencial:** até 20 produtos.

**O que faz**
- Lista com busca por nome, código ou categoria; filtros de categoria e de estoque (Todos, Está acabando, Sem estoque); colunas Nome, Custo, Preço, Lucro, Lucro/un., Estoque; "Mostrar inativos"; importar planilha.
- Cadastro com campos da seção 4.4: foto, categoria criada na hora, estoque inicial, mínimo, código de barras.
- Painel de **lucro por unidade e lucro potencial** do estoque; alerta "Vendendo abaixo do custo".
- **Custo e lucro só aparecem para quem tem "Ver custo e lucro"** (dono, Gerente, Estoquista).
- **Variações** (tamanho e cor): cada variação é um produto filho com preço, custo e estoque próprios; o pai não vende sozinho.
- **Ficha técnica**: o produto lista insumos e quantidades; o custo passa a ser calculado pela ficha; a venda baixa os insumos.
- **Preço por fornecedor** (histórico das compras).
- **Inativar** (nunca apaga o que tem movimento).

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| PRO-01 | Cadastrar produto | Nome, preço, custo, estoque inicial 10, mínimo 3 | Aparece na lista; estoque = 10 com movimento "Saldo inicial" | P1 |
| PRO-02 | Preço zero | Preço de venda 0 (produto e serviço) | "O preço de venda precisa ser maior que zero"; **insumo** com preço 0 é aceito | P1 |
| PRO-03 | Validações | Nome com 1 letra; custo vazio; mínimo negativo; código de barras com 3 caracteres | Mensagens da seção 4.4 | P1 |
| PRO-04 | Unidade inteira | Unidade `un` com estoque inicial 1,5 | "Use um número inteiro para esta unidade" | P1 |
| PRO-05 | Unidade fracionada | Unidade `kg`, estoque 1,250 | Salva e mostra "1,25 kg" | P2 |
| PRO-06 | Código de barras repetido | Dois produtos com o mesmo código | Recusa no segundo (único por empresa) | P1 |
| PRO-07 | Serviço | Cadastrar serviço | Sem controle de estoque; vende sem saldo; não entra em "Está acabando" | P1 |
| PRO-08 | Insumo na venda | Buscar um insumo na venda | Não aparece; chamada direta recusa "X é insumo e não pode ser vendido." | P1 |
| PRO-09 | Lucro | Preço 100, custo 60 | Lucro/un. R$ 40,00; custo > preço mostra "Vendendo abaixo do custo" | P1 |
| PRO-10 | Esconder custo | Entrar como Vendedor | Colunas Custo, Lucro e Lucro/un. não existem; também não vêm nos dados enviados pela rede | P1 |
| PRO-11 | Foto | Foto de 5 MB, de 6 MB, em GIF | 5 MB passa; 6 MB e GIF recusados com mensagem | P2 |
| PRO-12 | Buscar e filtrar | Buscar por nome, código e categoria; filtrar "Está acabando" | Lista confere; "Nada encontrado" quando vazio | P1 |
| PRO-13 | Editar preço | Mudar preço | Vendas antigas mantêm o preço da época; entra no histórico de alterações | P1 |
| PRO-14 | Inativar | Inativar produto com vendas | Some da busca da venda; histórico preservado; reativar volta | P1 |
| PRO-15 | Limite do plano | Cadastrar o 21º produto no Essencial | Janela de limite; banco recusa (53400); reativar também respeita | P1 |
| PRO-16 | Variações | Criar M e G do mesmo produto | Cada uma com preço e estoque próprios; mesma combinação repetida é recusada | P1 |
| PRO-17 | Vender produto com variação | Selecionar o pai na venda | Exige escolher a variação (nome fica "Camiseta · M · Azul") | P1 |
| PRO-18 | Variação inválida | Tamanho e cor vazios; 31 letras | "Informe o tamanho ou a cor" / "Use até 30 letras" | P2 |
| PRO-19 | Ficha técnica | Produto com 2 insumos; salvar | Custo do produto = soma das quantidades × custo dos insumos | P1 |
| PRO-20 | Venda baixa insumos | Vender 3 unidades de produto com ficha | Insumos baixam (3 × quantidade da ficha); movimentos criados | P1 |
| PRO-21 | Ficha inválida | Insumo repetido; quantidade 0; 4 casas; produto do tipo insumo | Mensagens: "Um insumo só pode aparecer uma vez", "…maior que zero, com até 3 casas", "Só insumos entram na ficha técnica." | P2 |
| PRO-22 | Remover ficha | Salvar vazia | Ficha removida; custo volta ao cadastrado | P2 |
| PRO-23 | Preço por fornecedor | Receber 2 compras do mesmo item em fornecedores diferentes | Mostra o último custo por fornecedor | P2 |
| PRO-24 | Permissão de edição | Vendedor tenta editar produto | Botões ausentes; banco: "Você não pode editar produtos nesta empresa." | P1 |
| PRO-25 | Isolamento | Abrir produto de B pelo id em A | Não encontrado; nenhuma linha vem | P1 |
| PRO-26 | Categoria de outra empresa | Chamar a gravação com `category_id` de B | "Categoria de outra empresa." | P1 |

### 5.6 Estoque, "o que repor" e contagem de inventário

**Telas:** `/estoque` (saldo, histórico, "O que repor"), `/estoque/contagem`. **Módulo:** Estoque (exige Produtos). **Ajustar:** perfil com Estoque/Editar.

**O que faz**
- Saldo atual por item (soma dos movimentos), mínimo, situação (Sem estoque, Está acabando, Em estoque), busca e filtros.
- **Entrada** (soma ao estoque) e **Ajuste** (soma ou tira) com motivo e observação, confirmação antes de salvar.
- **Histórico de movimentos** por item: entrada, venda, compra, ajuste, estorno, inventário, transferência.
- **"O que repor"**: lista de itens abaixo do mínimo com **quantidade sugerida = 2 × mínimo − saldo** (inteira para un, cx, pct; até 3 casas para as outras), último fornecedor, "Copiar lista" e "Registrar compra".
- **Contagem de inventário** (nível Avançado): digita ou bipa o código de barras, informa o contado, vê as diferenças, aplica de uma vez; gera movimentos `count` e registro de alterações.
- **Aviso de estoque baixo** no sino.
- Estoque por unidade (Deluxe) e transferência (seção 5.14).

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| EST-01 | Entrada | Entrada de 5 num item com saldo 10 | Saldo 15; movimento "Entrada" com quem e quando | P1 |
| EST-02 | Entrada negativa | Entrada de −3 | "Entrada precisa ser positiva" | P1 |
| EST-03 | Ajuste com motivo | Ajuste −2, motivo "Quebra" | Saldo cai 2; histórico "Ajuste: quebra"; pede confirmação antes | P1 |
| EST-04 | Ajuste sem motivo | Ajuste sem escolher motivo | "Escolha o motivo do ajuste" | P1 |
| EST-05 | Motivo "Outro" | Motivo Outro com observação de 2 letras | "Explique o motivo do ajuste" | P2 |
| EST-06 | Quantidade zero | Ajuste 0 | "A quantidade não pode ser zero" | P2 |
| EST-07 | Unidade inteira | Ajuste de 1,5 em `un` | "Este produto é contado em unidades inteiras. Use um número sem vírgula." | P1 |
| EST-08 | Serviço | Ajustar saldo de serviço | "Este item não controla estoque." / "Serviço não tem estoque." | P2 |
| EST-09 | Movimento imutável | Tentar editar ou apagar uma linha de `stock_movements` direto no banco | "Movimento de estoque não pode ser alterado nem apagado. Faça um ajuste." | P1 |
| EST-10 | Saldo = soma | Fazer entrada, venda, compra recebida, ajuste, estorno | Saldo da tela = soma exata dos movimentos | P1 |
| EST-11 | Filtros | "Está acabando" e "Sem estoque" | Regras: ≤ 0 = sem; ≤ mínimo = acabando | P1 |
| EST-12 | Permissão | Vendedor tenta ajustar | Botão ausente; banco: "Só o dono pode mexer no estoque, ou quem ele liberou." | P1 |
| EST-13 | O que repor | Itens com mínimo 10 e saldos 4, 12, 0 | Sugere 16 e 20; item acima do mínimo não aparece; "Copiar lista" gera texto | P1 |
| EST-14 | Repor com fração | Item em kg com mínimo 2,5 e saldo 1 | Sugere 4 (arredondado a 3 casas) | P2 |
| EST-15 | Registrar compra pela lista | "Registrar compra" a partir da lista | Abre a compra com os itens e quantidades sugeridas | P2 |
| EST-16 | Contagem | Contar 3 itens (um igual, um a mais, um a menos) | Só os diferentes são ajustados; confirmação lista "antes → contado (±N)" | P1 |
| EST-17 | Contagem inválida | Contado negativo; unidade inteira com fração | "A contagem não pode ser negativa." / aviso de inteiro | P1 |
| EST-18 | Contagem fora do plano | Plano abaixo do Deluxe | "A contagem faz parte do nível Avançado" com link para planos | P2 |
| EST-19 | Leitor de código | Bipar código de um produto | Foca a linha do item | P2 |
| EST-20 | Aviso de estoque baixo | Saldo cai até o mínimo | Aviso no sino, um por item (sem repetir) | P2 |
| EST-21 | Módulo Estoque desligado | Desligar e vender | A venda funciona e **não baixa saldo**; ao religar, o saldo anterior continua | P1 |
| EST-22 | Isolamento | Chamar `adjust_stock` com produto de B | "Produto de outra empresa." / "Produto não encontrado." | P1 |

### 5.7 Vendas, pagamentos, cancelamento, comprovante e A receber (fiado)

**Telas:** `/vendas`, janela de nova venda, `/receber`, `/r/[codigo]` (público). **Módulo:** Vendas (exige Produtos). **Essencial:** 15 vendas por mês.

**O que faz**
- **Nova venda** (também pelo `Ctrl K` e pelos atalhos): busca produto ou serviço, quantidade, preço unitário editável (quem tem permissão), **desconto por item**, **desconto e acréscimo no total** (ex.: entrega), cliente opcional com cadastro rápido, **vários pagamentos** (Dinheiro com troco, Pix, Cartão, Fiado com vencimento), aviso de saldo (conforme a regra da empresa), unidade da venda (Deluxe).
- **Atomicidade e idempotência:** `create_sale` grava itens, pagamentos, movimentos de estoque e caixa numa transação só; reenviar o mesmo `id` não duplica. Número sequencial por empresa.
- **Lista:** período (Hoje, 7 dias, 30 dias, Este mês, Tudo), situação (Todas, Confirmadas, Canceladas), busca por cliente, item ou número; totais "Total vendido", "Ticket médio", itens, forma de pagamento, lucro (só quem vê custo).
- **Detalhe:** itens, pagamentos, cliente, "Comprovante", "Copiar link", "WhatsApp", "Ver cliente", cancelar.
- **Cancelar venda** com motivo: estorna estoque e caixa; fiado não recebido some de A receber; ação sensível entra no registro de alterações.
- **Comprovante público** (`/r/[codigo]`): PDF por impressão e botão WhatsApp; mostra só o primeiro nome do cliente.
- **A receber:** lista de fiado em aberto com cliente, venda, vencimento (atrasado há N dias, vence hoje, vence em N dias), falta receber; **recebimento parcial ou total** com forma de pagamento; "Cobrar" (WhatsApp ou Asaas).
- Vendedor padrão não dá desconto nem muda preço (permissão "Dar desconto e mudar preço").

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| VEN-01 | Venda simples em dinheiro | 1 item de R$ 50,00; pagar R$ 50,00 | "Venda #N registrada"; estoque baixa 1; aparece na lista; caixa (se aberto) recebe | P1 |
| VEN-02 | Troco | Total R$ 37,50; recebi R$ 50,00 | Troco R$ 12,50; "recebido" gravado em `received_cents` | P1 |
| VEN-03 | Dinheiro insuficiente | Recebi menos que o valor | "O dinheiro recebido não cobre o valor." | P1 |
| VEN-04 | Pagamento misto | Total R$ 100,00 = Pix 60 + cartão 40 | Venda salva com 2 pagamentos; relatório por forma soma certo | P1 |
| VEN-05 | Pagamento não fecha | Pagamentos somando R$ 99,99 e R$ 100,01 | "Ainda falta receber…" / "Os pagamentos passam do total…"; nada salvo | P1 |
| VEN-06 | Fiado | Cliente + vencimento; sem pagamento agora | Venda confirmada; aparece em A receber com vencimento | P1 |
| VEN-07 | Fiado sem cliente / sem data | Tentar sem cliente; sem vencimento | "Venda fiado precisa de cliente." / "Informe o vencimento do fiado." | P1 |
| VEN-08 | Desconto no item | 2 × R$ 30,00 com desconto R$ 10,00 no item | Item R$ 50,00; total correto | P1 |
| VEN-09 | Desconto maior que o item | Desconto de R$ 70,00 no item de R$ 60,00 | "O desconto do item é maior que o valor dele." | P1 |
| VEN-10 | Desconto no total e acréscimo | Desconto 10 e acréscimo 5 no total | Total = soma dos itens − 10 + 5 | P1 |
| VEN-11 | Desconto maior que o total | Desconto no total acima do subtotal | "O desconto é maior que o total da venda." | P1 |
| VEN-12 | Valores negativos | Desconto ou acréscimo negativo (pela API) | "Desconto e acréscimo não podem ser negativos." | P1 |
| VEN-13 | Sem itens | Registrar sem item | "Adicione pelo menos um item." | P1 |
| VEN-14 | Quantidade inválida | 0, negativa; 1,5 em produto `un` | "A quantidade precisa ser maior que zero." / "…unidades inteiras." | P1 |
| VEN-15 | Venda sem saldo (avisar) | Vender mais que o saldo com regra "Avisar" | Vende; mostra aviso "X ficou com saldo −N" | P1 |
| VEN-16 | Venda sem saldo (bloquear) | Mesma venda com regra "Bloquear" | "Sem saldo de X: faltam N no estoque."; nada gravado | P1 |
| VEN-17 | Concorrência | Duas abas vendem o último item ao mesmo tempo (bloquear) | Só uma passa; a outra recebe o erro de saldo | P1 |
| VEN-18 | Idempotência | Enviar o mesmo `id` duas vezes (rede lenta, duplo clique) | Uma venda só; estoque baixa uma vez | P1 |
| VEN-19 | Duplo clique | Clicar duas vezes em "Registrar venda" | Botão trava; uma venda | P1 |
| VEN-20 | Numeração | Fazer 3 vendas em empresas A e B | Cada empresa tem sua sequência (1, 2, 3) sem pular nem repetir | P1 |
| VEN-21 | Cancelar | Cancelar com motivo "cliente desistiu" | "Venda #N cancelada"; estoque devolvido (movimento `reversal`); caixa estornado; sai dos totais; botão some | P1 |
| VEN-22 | Cancelar sem motivo | Confirmar sem escrever | "Escreva o motivo do cancelamento." | P1 |
| VEN-23 | Cancelar duas vezes | Cancelar uma venda já cancelada | "Esta venda já foi cancelada." | P1 |
| VEN-24 | Cancelar sem permissão | Vendedor tenta cancelar | Botão ausente; banco: "Só o dono pode cancelar vendas, ou quem ele liberou." | P1 |
| VEN-25 | Cancelar fiado com recebimento | Cancelar venda fiado já paga em parte | Recebimentos e caixa estornam; A receber não mostra mais | P1 |
| VEN-26 | Lista e filtros | Alternar Hoje, 7 dias, 30 dias, Este mês, Tudo; Confirmadas/Canceladas; buscar por nº, cliente e item | Contagem, "Total vendido" e "Ticket médio" mudam e batem com a soma da lista | P1 |
| VEN-27 | Venda às 23:59 | Vender perto da meia-noite | Entra no dia certo (America/Sao_Paulo) | P2 |
| VEN-28 | Comprovante público | Abrir `/r/<token>` sem login | Mostra empresa, itens, pagamentos; só primeiro nome; "Baixar PDF" imprime; "Enviar no WhatsApp" abre `wa.me` com a mensagem | P1 |
| VEN-29 | Token inválido | `/r/abc` ou token de 64 hex inexistente | Mensagem de não encontrado, sem erro técnico | P1 |
| VEN-30 | Comprovante de cancelada | Abrir o link de venda cancelada | "Esta venda foi cancelada." | P2 |
| VEN-31 | Lucro escondido | Perfil sem "Ver custo e lucro" abre Vendas e o detalhe | Sem coluna Lucro nem custo em nenhuma tela ou resposta | P1 |
| VEN-32 | Desconto sem permissão | Vendedor tenta dar desconto ou mudar preço | Campos travados; banco recusa (permissão `discount_prices`) | P1 |
| VEN-33 | Limite do Essencial | 16ª venda do mês no Essencial | Janela de limite; banco recusa (53400) | P1 |
| VEN-34 | Modo só consulta | Assinatura vencida (`overdue`) | Venda recusada: "A empresa está só para consulta…"; lista continua visível | P1 |
| VEN-35 | Cliente de outra empresa | Chamar `create_sale` com `customer_id` de B | "Cliente não encontrado." | P1 |
| VEN-36 | Produto inativo | Vender produto inativo | Não aparece na busca; chamada direta: "X está inativo." | P1 |
| VEN-37 | Itens demais | Mandar quantidade de itens acima do teto do banco | "Venda com itens demais." | P3 |
| REC-01 | Lista A receber | Ter 3 fiados (atrasado, vence hoje, a vencer) | Cada um com o texto certo ("Atrasado há N dias", "Vence hoje", "Vence em N dias"); total correto | P1 |
| REC-02 | Receber parcial | Fiado de R$ 100,00; receber R$ 40,00 em Pix | Falta R$ 60,00; caixa recebe R$ 40,00 (`receivable`); continua na lista | P1 |
| REC-03 | Receber o resto | Receber R$ 60,00 | Fiado quitado e some; "Quitado" na venda | P1 |
| REC-04 | Receber a mais | Receber R$ 70,00 quando faltam R$ 60,00 | "O valor passa do que falta receber." | P1 |
| REC-05 | Valor inválido | 0 ou negativo | "Informe um valor maior que zero." | P1 |
| REC-06 | Já quitado | Receber de novo | "Este fiado já foi quitado." | P1 |
| REC-07 | Só fiado recebe | Tentar receber pagamento de venda à vista | "Só o fiado recebe pagamentos depois da venda." | P1 |
| REC-08 | Busca | Buscar cliente e nº da venda | Filtra; vazio: "Nenhum fiado nessa busca" | P2 |
| REC-09 | Aviso de vencimento | Fiado que vence | Aviso no sino ("receivable_due") | P2 |
| REC-10 | Cobrar | Botão "Cobrar" | Abre WhatsApp com mensagem pronta; com Asaas ligado, oferece gerar cobrança | P2 |
| REC-11 | Sem permissão | Perfil sem Vendas/Criar tenta receber | "Você não pode registrar recebimentos nesta empresa." | P1 |

### 5.8 Orçamentos (com link público)

**Telas:** `/orcamentos`, página pública `/o/[codigo]`. **Módulo:** Orçamentos (exige Clientes e Produtos). **Plano:** Completo (link).

**O que faz**
- Criar orçamento: cliente (cadastrado ou nome livre), itens com preço e desconto, desconto total, validade (padrão **7 dias**), observações. **Salvar rascunho** ou **Salvar e enviar**.
- Enviar por **link** (copiar) ou **WhatsApp** (mensagem pronta com número, valor e validade); "Marcar como enviado".
- O cliente abre o link **sem login**, vê o orçamento com a marca da empresa e **Aprova** ou **Recusa**; guarda o IP de quem decidiu (ADR 0023).
- Orçamento **vence** sozinho quando passa da validade (status calculado "Vencido").
- **Virar venda:** só orçamento enviado ou aprovado; escolhe como foi pago (Dinheiro, Pix, Cartão); cria a venda e baixa o estoque; orçamento vira "Pago".
- Quem não tem "Dar desconto e mudar preço" não altera preço nem desconto.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| ORC-01 | Criar rascunho | Cliente, 2 itens, validade padrão, salvar rascunho | Número sequencial; status Rascunho; validade = hoje + 7 | P1 |
| ORC-02 | Sem itens | Salvar sem item | "Adicione pelo menos um item ao orçamento." | P1 |
| ORC-03 | Totais | Itens com desconto + desconto total | Total = soma − desconto, nunca negativo | P1 |
| ORC-04 | Enviar | "Salvar e enviar" / "Marcar como enviado" | Status Enviado; "Orçamento marcado como enviado" | P1 |
| ORC-05 | Link | Copiar link | "Link copiado"; formato `/o/<64 hex>` | P1 |
| ORC-06 | WhatsApp | Botão WhatsApp | Mensagem "Olá, Nome! Segue o orçamento nº N da Empresa, no valor de R$ …, válido até dd/mm/aaaa…" | P2 |
| ORC-07 | Cliente aprova | Abrir link anônimo, "Aprovar orçamento" | Status Aprovado; IP e hora gravados; aviso ao dono; não decide de novo | P1 |
| ORC-08 | Cliente recusa | "Recusar" | Status Recusado; não vira venda | P1 |
| ORC-09 | Decidir duas vezes | Aprovar e depois recusar (outra aba) | "Este orçamento já foi respondido." | P1 |
| ORC-10 | Orçamento vencido | Validade no passado; abrir o link e tentar aprovar | Mostra Vencido; "Este orçamento venceu. Peça um novo ao vendedor." | P1 |
| ORC-11 | Editar depois de decidido | Editar orçamento aprovado | "Este orçamento já foi decidido e não pode mais ser alterado." | P1 |
| ORC-12 | Virar venda | Orçamento aprovado → "Virar venda" → Pix | Venda criada com os mesmos itens e preços; estoque baixa; orçamento Pago; vincula `sale_id` | P1 |
| ORC-13 | Virar venda inválido | Rascunho ou recusado | "Só dá para virar venda um orçamento enviado ou aprovado." | P1 |
| ORC-14 | Virar venda sem forma | Não escolher pagamento | "Escolha como foi o pagamento: dinheiro, Pix ou cartão." | P1 |
| ORC-15 | Marca no orçamento | Empresa Deluxe com marca própria | Página pública usa logo e cores da empresa | P2 |
| ORC-16 | Privacidade | Link público | Só o primeiro nome do cliente; sem telefone, e-mail ou custo | P1 |
| ORC-17 | Código inválido | `/o/zzz` | Mensagem de não encontrado | P1 |
| ORC-18 | Plano | Plano Pro cria orçamento por link | Cadeado / "Orçamento por link faz parte do plano Completo." (53400) | P2 |
| ORC-19 | Permissão | Perfil só "Ver" em Orçamentos tenta criar | Botão ausente; banco recusa | P1 |
| ORC-20 | Itens demais | Orçamento com itens acima do teto | "Orçamento com itens demais." | P3 |

### 5.9 Caixa

**Tela:** `/caixa`. **Módulo:** Caixa (exige Vendas). **Plano:** Pro ou acima; conferência do contado = nível Avançado (Deluxe).

**O que faz**
- **Abrir caixa** com troco inicial; as vendas do dia entram sozinhas (venda, estorno, fiado recebido).
- **Sangria** (retirada) e **Suprimento** (entrada) com motivo.
- Painel: dinheiro na gaveta esperado, por forma (dinheiro, Pix, cartão), totais de vendas, fiado recebido, sangrias e suprimentos.
- **Fechar caixa:** informa o dinheiro contado e vê a **diferença** ("Bateu certinho", "Faltaram R$ …", "Sobraram R$ …"); só quem tem "Fechar caixa".
- **Caixas anteriores** consultáveis; um caixa aberto por unidade.

Esperado = troco inicial + movimentos em **dinheiro** (vendas + fiado recebido + suprimentos − estornos − sangrias).

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| CAI-01 | Abrir | Abrir com troco R$ 100,00 | Estado Aberto; esperado R$ 100,00 | P1 |
| CAI-02 | Abrir duas vezes | Abrir com um já aberto | "Já existe um caixa aberto." | P1 |
| CAI-03 | Troco negativo | Troco inicial −1 | "O troco inicial não pode ser negativo." | P1 |
| CAI-04 | Venda entra | Vender R$ 50,00 em dinheiro | Esperado R$ 150,00; lançamento "Venda" | P1 |
| CAI-05 | Venda no Pix | Vender R$ 80,00 no Pix | Entra por forma Pix; **não** soma na gaveta | P1 |
| CAI-06 | Sangria | R$ 30,00 "levei para o banco" | Esperado cai R$ 30,00; lançamento Sangria | P1 |
| CAI-07 | Suprimento | R$ 20,00 | Esperado sobe R$ 20,00 | P1 |
| CAI-08 | Valores inválidos | Sangria 0, negativa, ou sem caixa aberto | "O valor não pode ser negativo." / "Não há caixa aberto." / "Abra o caixa primeiro." | P1 |
| CAI-09 | Cancelar venda | Cancelar a venda de R$ 50,00 | Lançamento "Estorno"; esperado volta | P1 |
| CAI-10 | Fiado recebido | Receber um fiado em dinheiro | Entra como "Fiado recebido" | P1 |
| CAI-11 | Fechar certinho | Contado = esperado | "Caixa fechado"; "Bateu certinho"; diferença 0 | P1 |
| CAI-12 | Fechar com falta/sobra | Contado menor e depois maior | "Faltaram R$ …" / "Sobraram R$ …" | P1 |
| CAI-13 | Fechar sem permissão | Vendedor tenta fechar | "Você não tem permissão para fechar o caixa. Peça ao dono." | P1 |
| CAI-14 | Venda sem caixa aberto | Vender com caixa fechado | A venda é registrada; "Abra o caixa para as vendas de hoje entrarem sozinhas" | P2 |
| CAI-15 | Caixas anteriores | Abrir lista | Mostra aberto, fechado, esperado, contado e diferença de cada um | P2 |
| CAI-16 | Fora do plano | Essencial abre Caixa | "O Caixa faz parte do plano Pro." (53400) | P2 |
| CAI-17 | Conferência Avançada | Pro tenta informar contado | "A conferência do dinheiro contado faz parte do nível Avançado (plano Deluxe)." | P2 |
| CAI-18 | Isolamento | Outra empresa/unidade lê as entradas | Só vê as da própria empresa; caixa por unidade respeita a unidade | P1 |
| CAI-19 | Cancelar depois de fechar | Fechar o caixa e só então cancelar uma venda do dia | O estorno vai para o caixa aberto **agora**; se não houver caixa aberto, não gera lançamento (o estoque volta mesmo assim) | P2 |

### 5.10 Fornecedores, compras, recebimento e contas a pagar

**Telas:** `/fornecedores`, `/compras`, `/pagar`, relatório de compras. **Módulo:** Compras e fornecedores (exige Produtos). **Contas a pagar:** plano Completo, só o dono.

**O que faz**
- **Fornecedor:** nome, telefone (WhatsApp), link principal, observações e **itens que vende** (nome, onde vende, link); busca por fornecedor ou item ("caixa"); inativar.
- **Compra:** fornecedor, data, vencimento, forma de pagamento, parcelas, itens (ligados a produto ou só descrição), observações; opções "Já recebi a mercadoria" e "Usar o custo médio como novo custo".
- **Receber** a compra dá entrada no estoque (`receive_purchase`) e atualiza o custo pelo **custo médio ponderado** = (saldo × custo atual + entrada × custo novo) ÷ (saldo + entrada).
- **Pagar** marca a compra como paga; **cancelar** (com motivo) estorna o estoque se já tinha entrado (o custo médio não volta).
- Cartões: A pagar, Vence em até 7 dias, Comprado e pago neste mês. Filtros: status (A caminho, Recebida, Paga, Canceladas), fornecedor, forma de pagamento.
- **Contas a pagar:** lança conta avulsa (aluguel etc.), junta com as compras em aberto; status Paga, Atrasada, Vence em breve (≤ 3 dias), A pagar; marcar como paga; excluir.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| FOR-01 | Cadastrar fornecedor | Nome, telefone, link, observações | Aparece na lista; telefone com máscara | P1 |
| FOR-02 | Validações | Nome com 1 letra; link sem `http`; telefone com 9 dígitos | Mensagens da seção 4.4 | P1 |
| FOR-03 | Itens que vende | Adicionar "caixa" com link; buscar "caixa" | O fornecedor aparece na busca por item | P2 |
| FOR-04 | Inativar | Inativar fornecedor com compras | Some das opções de nova compra; compras antigas preservadas | P1 |
| COM-01 | Compra recebida | 10 un a R$ 5,00, "Já recebi" | Estoque +10; custo do produto atualizado (se marcado) | P1 |
| COM-02 | Custo médio | Saldo 10 a R$ 5,00; compra 10 a R$ 7,00 | Novo custo R$ 6,00 | P1 |
| COM-03 | Custo sem atualizar | Desmarcar "usar custo médio" | Estoque sobe; custo do produto não muda | P1 |
| COM-04 | Compra a caminho | Registrar sem receber | Status "A caminho"; **sem** entrada de estoque | P1 |
| COM-05 | Receber depois | "Recebi" → "Confirmar recebimento" | Entrada no estoque, status Recebida | P1 |
| COM-06 | Receber de novo | Receber compra já recebida | "Esta compra já foi recebida." | P1 |
| COM-07 | Item sem produto | Item só com descrição | Aviso "Nenhum item está ligado a um produto, então o estoque não muda." | P2 |
| COM-08 | Cancelar recebida | Cancelar com motivo | Quantidades saem do estoque; custo médio não volta; aviso na janela | P1 |
| COM-09 | Cancelar duas vezes | Repetir | "Esta compra já foi cancelada." | P1 |
| COM-10 | Validações | Sem fornecedor; sem itens; custo 0; vencimento antes da compra; 49 parcelas | "Escolha o fornecedor", "Coloque pelo menos um item…", "O vencimento não pode ser antes da compra", "De 1 a 48 parcelas" | P1 |
| COM-11 | Unidade inteira | 1,5 de um item `un` | Aviso de unidade inteira | P1 |
| COM-12 | Duplicidade | Enviar a mesma compra duas vezes (mesmo `id`) | "Compra duplicada." / uma só | P1 |
| COM-13 | Pagar | Marcar como paga | Cartão "A pagar" diminui; "Paga" | P1 |
| COM-14 | Filtros e cartões | Combinar status, fornecedor e forma | Lista e cartões batem com a soma | P2 |
| COM-15 | Custo escondido | Vendedor abre Compras | Sem acesso: "Você não tem acesso às compras desta empresa." / "…ver custos de compra." | P1 |
| COM-16 | Estoquista | Registrar e receber compra como Estoquista | Permitido; vê custo | P1 |
| PAG-01 | Nova conta | "Aluguel" R$ 1.500,00, vence em 5 dias | Aparece em "A pagar"; "Vence em breve" quando faltarem ≤ 3 dias | P1 |
| PAG-02 | Atrasada | Vencimento ontem | Status Atrasada, texto "venceu ontem" | P1 |
| PAG-03 | Marcar paga | Pagar uma conta | Vai para Paga; totais mudam | P1 |
| PAG-04 | Compras em aberto | Compra com vencimento e não paga | Aparece como "Compra #N" junto das contas | P2 |
| PAG-05 | Só o dono | Gerente abre `/pagar` | "Só o dono vê as contas a pagar" | P1 |
| PAG-06 | Plano | Plano Pro | "Contas a pagar fazem parte do plano Completo." | P2 |
| PAG-07 | Excluir conta | Excluir lançamento | Some; só o dono | P2 |

### 5.11 Relatórios de vendas e de compras e resumo

**Telas:** `/relatorio-vendas`, `/relatorio-compras`. **Módulo:** Relatórios (exige Vendas). **Acesso:** permissão "Ver relatórios".

**O que faz:** período (Hoje, Este mês, 3 meses, Ano ou datas), agrupamento por dia ou mês; **Vendido**, **Entrou**, **Fiado em aberto**, **Lucro estimado** (só com custo liberado), **Ticket médio**; gráfico no tempo; **por forma de pagamento**; **mais vendidos** (por quantidade); **melhores clientes** (por valor); compras: **Comprado**, **Pago**, **A pagar**, por fornecedor; **exportar planilha** e **PDF** (impressão). Cálculo no banco (`sales_summary`, `purchases_summary`).

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| REL-01 | Totais batem | Somar à mão as vendas do mês | "Vendido" = soma das confirmadas; canceladas fora | P1 |
| REL-02 | Por forma de pagamento | Mix de Dinheiro/Pix/Cartão/Fiado | Cada forma soma certo; fiado separado em "aberto" | P1 |
| REL-03 | Lucro estimado | Itens com custo conhecido | Lucro = receita líquida − custo gravado na venda (`unit_cost_cents`) | P1 |
| REL-04 | Sem permissão de custo | Perfil sem "Ver custo e lucro" | Cartão Lucro não existe; planilha também não traz custo | P1 |
| REL-05 | Período | Trocar período; datas > 1 ano | Recalcula; "Escolha um período de até 1 ano." | P2 |
| REL-06 | Período vazio | Período sem vendas | "Nenhuma venda nesse período" | P2 |
| REL-07 | Exportar planilha | Baixar | "Planilha exportada"; colunas e totais iguais à tela | P1 |
| REL-08 | Exportar PDF | Imprimir como PDF | Layout legível, sem menu | P3 |
| REL-09 | Mais vendidos e melhores clientes | Conferir top 5 | Ordem por quantidade e por valor comprado no período | P2 |
| REL-10 | Compras | Compras pagas e a pagar no período | "Comprado", "Pago", "A pagar" e "Por fornecedor" batem | P1 |
| REL-11 | Acesso | Vendedor abre `/relatorio-vendas` | Sem acesso ao item e à rota; banco: "Você não tem acesso a este relatório." | P1 |
| REL-12 | Limites de data | Dia 31, fevereiro, virada de ano | Sem perder nem duplicar vendas na fronteira | P1 |

### 5.12 Dashboard

**Tela:** `/dashboard`. **Módulo:** Dashboard (exige Vendas). Cards se adaptam aos módulos ligados.

**O que faz:** **Vendido no mês** (com comparação "vs. mês anterior"), **Lucro estimado**, **A receber (fiado)**, **Contas a pagar**, **Estoque baixo**, gráfico **Vendas em cada mês** do ano, **mais vendidos**, **melhores clientes**, atalhos (Registrar venda, Ver resumo, Ver quem ainda vai pagar). Seletor de mês no topo, com "Voltar para este mês".

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| DAS-01 | Números = relatórios | Comparar Dashboard e Relatório do mesmo mês | Mesmos valores (mesma função no banco) | P1 |
| DAS-02 | Comparação | Mês com e sem mês anterior | "vs. mês anterior" com variação %, ou "Sem mês anterior para comparar" | P2 |
| DAS-03 | Empresa nova | Sem vendas | Estados vazios úteis ("Nenhuma venda neste ano", "Nenhum produto vendido ainda") | P2 |
| DAS-04 | Cards por módulo | Desligar Compras, Estoque | Cards "Contas a pagar" e "Estoque baixo" somem | P1 |
| DAS-05 | Lucro por permissão | Perfil sem custo | Card de lucro ausente | P1 |
| DAS-06 | Escolher mês | Trocar mês e ano no topo | Cards e gráfico acompanham; "Voltar para este mês" volta | P2 |
| DAS-07 | Fuso | Venda às 23:30 do último dia do mês | Entra no mês certo | P2 |
| DAS-08 | Atalhos | Tocar nos atalhos | Abrem a tela certa com o filtro certo | P3 |

### 5.13 Equipe, folha, Meu painel e comissão

**Telas:** `/equipe`, `/meu-painel`, `/recibo/[codigo]` (público). **Módulo:** Equipe e folha. **Plano:** Completo. **Equipe e folha é só do dono**; CPF e Pix só o dono vê.

**O que faz**
- **Cadastro de pessoa:** nome, função, telefone, CPF, Pix, tipo (Fixo mensal, Diária, Só comissão), valor, **comissão %**, dia do pagamento, meta do mês, **liga ao login** ("Entra no sistema como": as vendas dela entram na comissão e no painel).
- **Vales e descontos** com data e motivo; "Abatido" ou "Em aberto".
- **Folha do mês:** base (fixo, ou diária × dias) + comissão (% × vendas do mês da pessoa) − vales − descontos; total nunca negativo. Prepara, **marca como pago** (gera recibo com código público), cancela pagamento agendado.
- **Recibo** público com WhatsApp; marca d'água em plano sem recibo limpo.
- **Meu painel** (funcionário): meta do mês, vendas de hoje, comissão do mês, próximo pagamento, **tarefas** (o dono passa, a pessoa marca), recibos; o dono usa "Ver como" para ver o painel de outra pessoa.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| EQP-01 | Cadastrar pessoa | Preencher e salvar | "Pessoa salva"; CPF e Pix visíveis só para o dono | P1 |
| EQP-02 | Fixo mensal | R$ 2.000,00, comissão 0, sem vales | Total da folha R$ 2.000,00 | P1 |
| EQP-03 | Diária | R$ 100,00 × 15 dias | Base R$ 1.500,00 | P1 |
| EQP-04 | Comissão | 5% sobre R$ 10.000,00 de vendas dela | Comissão R$ 500,00, só de vendas **confirmadas** e dela | P1 |
| EQP-05 | Vales e descontos | Vale R$ 300,00 e desconto R$ 50,00 | Total = base + comissão − 350; não fica negativo | P1 |
| EQP-06 | Dia 31 | Dia do pagamento 31 em fevereiro | Vence no último dia do mês | P2 |
| EQP-07 | Marcar pago | "Marcar como pago" | Status Pago; recibo com código; vales ficam "Abatido"; **idempotente** | P1 |
| EQP-08 | Pagar de novo | Repetir | "Este pagamento já foi feito." | P1 |
| EQP-09 | Cancelar agendado | Cancelar um agendado | Volta a "Não preparado"; pago não cancela ("Só dá para cancelar um pagamento agendado.") | P2 |
| EQP-10 | Recibo público | Abrir `/recibo/<codigo>` sem login | Valores corretos; sem CPF e sem Pix; WhatsApp compartilha o link | P1 |
| EQP-11 | Só o dono | Gerente tenta abrir Equipe ou chamar a folha | "Só o dono mexe na folha de pagamento." | P1 |
| EQP-12 | Plano | Plano Pro | "Equipe e folha fazem parte do plano Completo." | P2 |
| EQP-13 | Liga ao login | Ligar a pessoa a um usuário | Vendas dele passam a contar; escolher pessoa de outra empresa é recusado ("Escolha uma pessoa da equipe desta empresa.") | P1 |
| MPA-01 | Meu painel | Funcionário abre `/meu-painel` | Meta, vendas de hoje, comissão, próximo pagamento | P1 |
| MPA-02 | Tarefas | Dono cria; funcionário marca | `done_at` gravado; o dono vê o andamento | P2 |
| MPA-03 | Só o seu | Funcionário tenta ver painel de outra pessoa | "Só o dono vê o painel de outra pessoa." | P1 |
| MPA-04 | Ver como | Dono usa "Ver como" | Mostra o painel da pessoa escolhida | P3 |
| MPA-05 | Item de menu | Dono não vê "Meu painel"; funcionário vê | Item só para funcionário | P2 |
| MPA-06 | Vendas do painel | Funcionário vende | Aparece em "Vendas de hoje" e soma na comissão | P1 |

### 5.14 Unidades (lojas)

**Tela:** `/unidades`, seletor de unidade na barra do topo. **Plano:** Deluxe (até 2 unidades). **Só o dono.**

**O que faz:** cria e liga/desliga unidades (uma é a **principal**, não se troca); **comparativo do mês** (vendas, ticket médio, lucro bruto, caixa aberto, ranking); **estoque por unidade**; **transferência de estoque** entre unidades (movimento `transfer`); **unidade em uso** no topo (Todas ou uma): vendas, caixa, compras, despesas e equipe respeitam a escolha. Em "Todas", o que for registrado vai para a principal.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| UNI-01 | Criar | "Loja do Centro" | Aparece; 2ª unidade no Deluxe | P1 |
| UNI-02 | Limite | Criar a 3ª unidade | "Seu plano permite 2 unidades." | P1 |
| UNI-03 | Plano | Plano Completo abre `/unidades` | "Faz parte do plano Deluxe" | P2 |
| UNI-04 | Venda por unidade | Escolher a unidade e vender | Venda e baixa de estoque na unidade escolhida | P1 |
| UNI-05 | Transferir | 5 un de A para B | Saldo de A −5, de B +5; total da empresa igual; 2 movimentos | P1 |
| UNI-06 | Transferência inválida | Mesma unidade; quantidade 0; mais que o saldo | "Escolha unidades diferentes." / "Informe uma quantidade maior que zero." / "Saldo insuficiente…" | P1 |
| UNI-07 | Comparativo | Vendas nas duas | Cada unidade mostra só as suas; ranking correto | P2 |
| UNI-08 | Caixa por unidade | Abrir caixa em cada uma | Um caixa aberto por unidade; vendas entram no da própria | P1 |
| UNI-09 | Principal | Tentar trocar a principal | "A unidade principal não pode ser trocada." | P1 |
| UNI-10 | Outra empresa | Usar unidade de B | "Unidade de outra empresa." | P1 |
| UNI-11 | Funcionário | Funcionário vinculado a uma unidade | Vende e vê só na dele (conforme o vínculo) | P2 |
| UNI-12 | Seletor | Trocar entre Todas e a unidade | Telas recarregam; aviso explica a regra de "Todas" | P2 |

### 5.15 DRE, fluxo de caixa e despesas

**Tela:** `/financeiro` (abas DRE e Fluxo de caixa). **Plano:** Deluxe. **Só o dono.**

**O que faz**
- **Despesas:** descrição, categoria, tipo (fixa/variável), valor, repetição (uma vez, toda semana, todo mês), início e fim, unidade; "Parada" para suspender.
- **DRE do período:** receita líquida (vendido com desconto), **lucro bruto** = receita − custo do vendido, **despesas** (cadastradas + contas a pagar do mês + pagamentos da equipe), **lucro líquido** e margens; por categoria.
- **Fluxo de caixa:** saldo inicial informado, entradas e saídas dia a dia, parte **realizada** (linha cheia) e **prevista** (tracejada, de hoje em diante) com fiado a receber, contas a pagar, despesas e folha; **aviso do primeiro dia com saldo negativo**.
- Respeita a unidade escolhida no topo.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| FIN-01 | Despesa única | Aluguel R$ 1.000,00 | Aparece no DRE do mês | P1 |
| FIN-02 | Despesa mensal | Início em jan, sem fim | Entra uma vez por mês; mês curto usa o último dia | P1 |
| FIN-03 | Despesa semanal | Toda segunda | Uma por semana dentro do período | P2 |
| FIN-04 | Parar | "Parada" | Some das próximas ocorrências, mantém as passadas | P2 |
| FIN-05 | DRE confere | Receita R$ 10.000,00, custo R$ 4.000,00, despesas R$ 3.000,00 | Lucro bruto R$ 6.000,00 (60%), líquido R$ 3.000,00 (30%) | P1 |
| FIN-06 | Sem dupla contagem | Conta a pagar + despesa + folha no mesmo mês | Cada valor entra uma vez | P1 |
| FIN-07 | Saldo inicial | Informar e depois negativo | "O saldo inicial não pode ser negativo." | P1 |
| FIN-08 | Fluxo previsto | Fiado a receber e conta a pagar futuros | Aparecem tracejados na data certa | P1 |
| FIN-09 | Aviso de saldo negativo | Saídas maiores que o saldo | Mensagem com o primeiro dia negativo | P1 |
| FIN-10 | Unidade | Escolher uma unidade no topo | Só vendas, despesas e equipe dela | P2 |
| FIN-11 | Só o dono | Gerente abre | "Só o dono vê o financeiro" / "Só o dono vê o DRE e o fluxo de caixa." | P1 |
| FIN-12 | Plano | Plano Completo | "Faz parte do plano Deluxe" / 53400 | P2 |
| FIN-13 | Período | Mês, 3 meses, ano | Totais acompanham; "Escolha um mês válido." para mês inválido | P2 |

### 5.16 Conciliação de extrato (OFX e CSV)

**Tela:** `/conciliacao`. **Plano:** Deluxe. **Só o dono.**

**O que faz:** importa extrato `.ofx` (melhor) ou `.csv` (escolhe as colunas de data, descrição e valor); lê no navegador; **não duplica** linhas já importadas; para cada linha **sugere com o quê bate** (venda, fiado recebido, compra, conta a pagar, despesa, folha) por valor, data e palavras, com confiança Alta, Média ou Baixa; ações **Conciliar**, **Divergente**, **Ignorar**, **Criar lançamento** (cria despesa ou entrada já conciliada).

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| CON-01 | Importar OFX | Arquivo com 20 linhas | "20 novas"; linhas na lista | P1 |
| CON-02 | Importar de novo | Mesmo arquivo | 0 novas (não duplica) | P1 |
| CON-03 | CSV | Escolher colunas; valores `1.234,56`, `-50,00`; datas `dd/mm/aaaa` | Valores e datas interpretados certo; saída fica negativa | P1 |
| CON-04 | Sugestão | Linha com valor igual ao de uma venda | Sugestão com confiança; "Conciliado" ao aceitar | P1 |
| CON-05 | Já conciliado | Conciliar outra linha com o mesmo lançamento | "Esse lançamento já foi conciliado com outra linha." | P1 |
| CON-06 | Linha já conciliada | Conciliar de novo | "Essa linha já está conciliada." | P2 |
| CON-07 | Divergente e ignorar | Marcar cada um | Estado muda e filtro por situação confere | P2 |
| CON-08 | Criar lançamento | Linha de saída sem par | Cria despesa categorizada e já concilia | P1 |
| CON-09 | Arquivo grande | 5.001 linhas | "O extrato tem mais de 5.000 linhas. Exporte um período menor." | P2 |
| CON-10 | Arquivo inválido | PDF ou texto qualquer | Mensagem clara; nada importado | P2 |
| CON-11 | Só o dono | Gerente | "Só o dono concilia o extrato." | P1 |
| CON-12 | Plano | Plano Completo | "A conciliação faz parte do plano Deluxe." | P2 |

### 5.17 Cobranças Asaas e lembretes de cobrança

**Telas:** `/cobrancas` (abas Cobranças e Lembretes), Configurações → Cobrança. **Plano:** Deluxe. **Dinheiro vai direto para a conta Asaas do cliente; o Evo não recebe nem repassa (ADR 0027).**

**O que faz**
- **Ligar o Asaas:** ambiente (Teste/sandbox ou Produção), cola a chave da API; a chave vai cifrada para o servidor (Edge Function `asaas-connect`); a tela mostra só "terminada em XXXX"; **desligar**; **taxas do contrato** (Pix, boleto, cartão, 0–20%) só para mostrar o valor líquido. Padrão: Pix 0,99%, boleto 1,99%, cartão 3,49%.
- **Nova cobrança:** cliente (precisa de CPF/CNPJ), valor (mínimo R$ 5,00), método Pix/boleto/cartão, vencimento, descrição; opção de **cobrar um fiado** (a baixa vem sozinha); mostra link, Pix copia e cola, linha digitável; **copiar**, **WhatsApp**, **cancelar**.
- **Webhook** (`asaas-webhook`): confirma o pagamento, dá baixa no fiado, lança no caixa e avisa no sino ("charge_paid"); estorno devolve o valor e avisa.
- **Lembretes:** regras (dias antes 0–30, no dia, dias depois 0–60, horário, 3 mensagens com variáveis); a fila "Para mandar hoje" é montada por `pg_cron`; botões **Mandar** (abre `wa.me` com a mensagem e marca enviado), **Pular**, **Desfazer**; cliente sem celular é sinalizado; cliente com lembretes pausados é ignorado.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| COB-01 | Ligar com chave de teste | Ambiente Teste + chave sandbox | "Conta Asaas ligada"; aparece só o final da chave; chave **nunca** vai para o navegador depois | P1 |
| COB-02 | Chave inválida | Chave curta ou com espaços | Recusa com mensagem; nada gravado | P1 |
| COB-03 | Desligar | "Desligar" + confirmar | Conta removida; novas cobranças bloqueadas ("Ligue a sua conta Asaas…") | P1 |
| COB-04 | Taxas | 0–20; 25 | Salva / "Informe as taxas entre 0 e 20%." | P2 |
| COB-05 | Criar Pix | Cliente com CPF, R$ 50,00, vencimento hoje+3 | "Cobrança nº N criada"; link e copia e cola | P1 |
| COB-06 | Valor mínimo | R$ 4,99 | "O Asaas cobra a partir de R$ 5,00." | P1 |
| COB-07 | Cliente sem documento | Cobrar cliente sem CPF/CNPJ | "Cadastre o CPF ou CNPJ de X para cobrar pelo Asaas." | P1 |
| COB-08 | Cobrar fiado | Vincular a um fiado | Ao pagar no sandbox: fiado baixa sozinho, entra no caixa, aviso no sino | P1 |
| COB-09 | Fiado já cobrado | Outra cobrança para o mesmo fiado | "Esse fiado já tem uma cobrança em aberto." | P1 |
| COB-10 | Cancelar | Cancelar cobrança em aberto / paga | Em aberto cancela; paga: "Só dá para cancelar cobrança em aberto." | P1 |
| COB-11 | Estorno | Estornar no Asaas | Status Estornada; aviso "O valor voltou para o cliente. Confira o fiado e o caixa." | P1 |
| COB-12 | Webhook falso | Chamar `asaas-webhook` sem o token | "Token do webhook inválido."; nada muda | P1 |
| COB-13 | Webhook repetido | Mandar o mesmo evento duas vezes | Uma baixa só | P1 |
| COB-14 | Lista | Buscar cliente/nº; filtrar por situação | Em aberto, Vencida (calculada), Paga, Cancelada, Estornada | P2 |
| COB-15 | Permissão e plano | Vendedor; plano Completo | "Seu acesso não libera cobranças…" / "A cobrança… faz parte do plano Deluxe." | P1 |
| COB-16 | Ambiente de teste | Conta em sandbox | Faixa "Ambiente de teste. Ninguém é cobrado de verdade…" | P2 |
| LEM-01 | Regras | Dias antes 2, no dia, depois 3, 09:00 | "Regras salvas. A fila foi refeita." | P1 |
| LEM-02 | Regras inválidas | 31 antes, 61 depois, horário `25:00`, mensagem de 5 letras | "Avise de 0 a 30 dias antes." etc. | P1 |
| LEM-03 | Fila de hoje | Fiado que vence em 2 dias | Entra "Antes de vencer" hoje; mensagem com `{cliente}`, `{valor}`, `{vencimento}` preenchidos | P1 |
| LEM-04 | Mandar | Tocar "Mandar" | Abre `wa.me` com a mensagem; marca "Enviado"; "Desfazer" volta | P1 |
| LEM-05 | Pular | "Pular" | Sai da fila de hoje; não volta no mesmo dia | P2 |
| LEM-06 | Sem link | Fiado sem cobrança | A frase do `{link}` some da mensagem | P2 |
| LEM-07 | Cliente sem celular | Cliente sem telefone | "Cliente sem celular cadastrado."; botão desativado | P2 |
| LEM-08 | Pausar lembretes | Pausar na ficha do cliente | Cliente sai da fila | P2 |
| LEM-09 | Fiado pago | Pagar depois de gerar o lembrete | Lembrete é cancelado | P1 |
| LEM-10 | Aviso no sino | Lembrete do dia | Aviso "reminder_due" leva a `/cobrancas?aba=lembretes` | P3 |

### 5.18 Marca própria, Meu perfil e Meu site

**Telas:** `/perfil` (abas Meu perfil e Personalização), `/site`, `/site/[apelido]` (público). **Planos:** marca = Deluxe; site = Completo (modelo básico) e Deluxe.

**O que faz**
- **Meu perfil** (qualquer pessoa): nome, e-mail (a troca vale só após o link de confirmação), WhatsApp, **trocar senha** conferindo a atual.
- **Marca:** logo (recorte), nome, **paletas prontas** ou cores próprias com **contraste AA obrigatório**, tema (Evo, Claro, Escuro), fonte, cantos, densidade, dados do negócio (CPF/CNPJ, telefone, endereço), rodapé do recibo e agradecimento; **prévia ao vivo** (fundo claro e escuro); "Voltar ao padrão Evo". Aplica no sistema, recibo, comprovante e orçamento. **Vale para toda a equipe; só o dono muda.** O botão laranja de ação continua o do Evo.
- **Meu site:** escolhe 1 de 6 modelos (Aurora, Noturno, Feira, Salão, Oficina, Sabor), edita conteúdo (nome, frase, sobre, horário, endereço, WhatsApp, produtos em destaque até 8, galeria até 12 fotos, mapa, formulário de contato, Google), **prévia ao vivo** (celular e computador), **Publicar** e **Tirar do ar**, endereço `/site/<apelido>`; **mensagens do site** (contatos) com "Responder no WhatsApp" e "Marcar como lidas"; domínio próprio e vitrine aparecem como "em breve".

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| PER-01 | Trocar nome e WhatsApp | Editar e salvar | "Dados salvos"; reflete no menu da conta | P1 |
| PER-02 | Trocar senha | Atual correta + nova + repetir | "Senha trocada"; login novo funciona | P1 |
| PER-03 | Senha atual errada | Errar a atual | "A senha atual não confere." | P1 |
| PER-04 | Nova igual à atual | Repetir a atual | "A senha nova precisa ser diferente da atual." | P1 |
| PER-05 | Trocar e-mail | Digitar e-mail novo | Pede confirmação por link no e-mail novo; antes disso o e-mail antigo vale (depende do SMTP) | P2 |
| PER-06 | Mostrar senhas | Alternar "Mostrar as senhas" | Campos alternam entre ocultos e visíveis | P3 |
| MAR-01 | Editar cores | Escolher paleta e cores próprias | Prévia muda na hora; sistema inteiro usa ao salvar ("Marca salva") | P1 |
| MAR-02 | Contraste | Cor principal muito clara (ex.: `#ffff00`) | Recusada: "Confira os campos marcados."; não salva | P1 |
| MAR-03 | Formato da cor | `#12345`, `azul` | "Use cores no formato #RRGGBB." | P2 |
| MAR-04 | Tema escuro e densidade | Trocar tema, fonte, cantos, densidade | Aplicam sem quebrar layout; recarregar mantém sem "piscar" | P2 |
| MAR-05 | Recibo e orçamento | Abrir `/r/…` e `/o/…` | Logo, nome, cores, rodapé e agradecimento da empresa | P1 |
| MAR-06 | Reset | "Voltar ao padrão Evo" | Confirmação; volta às cores do Evo | P2 |
| MAR-07 | Só o dono | Funcionário abre a aba | "Só o dono muda a marca"; banco: "Só o dono muda a marca." | P1 |
| MAR-08 | Plano | Plano Completo | "A marca própria faz parte do plano Deluxe." | P2 |
| MAR-09 | Páginas livres de marca | `/login`, `/cadastro`, `/admin`, `/site/…`, `/r`, `/o`, `/recibo` | Não aplicam a marca em cache da empresa errada | P2 |
| SIT-01 | Montar e publicar | Modelo + conteúdo + "Publicar" | "Seu site está no ar"; `/site/<apelido>` abre anônimo | P1 |
| SIT-02 | Rascunho | Salvar sem publicar | "Rascunho salvo"; público não vê | P1 |
| SIT-03 | Salvar antes de publicar | Publicar sem salvar | "Salve o site antes de publicar." | P2 |
| SIT-04 | Endereço | `ab`, 41 letras, `admin`, já usado | Recusas: "Escolha um endereço com 3 a 40 letras, números ou hífens." / "Esse endereço já está em uso." | P1 |
| SIT-05 | Mudar endereço | Trocar após publicar | Aviso "O link vai mudar"; o antigo deixa de achar | P2 |
| SIT-06 | Limites de texto | Estourar nome, frase, sobre, horário, endereço | "Algum texto passou do tamanho máximo." / contadores | P2 |
| SIT-07 | Destaques e galeria | 9 destaques; 13 fotos | Corta em 8 e 12 | P3 |
| SIT-08 | Tirar do ar | "Tirar do ar" | Link passa a dar não encontrado | P1 |
| SIT-09 | Contato público | Enviar nome, WhatsApp, mensagem | "Mensagem enviada…"; aparece em Mensagens e no sino | P1 |
| SIT-10 | Contato inválido | WhatsApp sem DDD; vazio | "Confira nome, WhatsApp com DDD e a mensagem." | P1 |
| SIT-11 | Spam | Enviar muitos contatos seguidos | "Muitas mensagens seguidas. Tente de novo mais tarde." | P2 |
| SIT-12 | Site não publicado | Enviar contato a site fora do ar | "Este site não recebe mensagens." | P2 |
| SIT-13 | Privacidade | Código-fonte da página pública | Sem e-mail do dono, sem ids internos, sem dados de outras empresas | P1 |
| SIT-14 | Plano | Plano Essencial/Pro | "O site do negócio faz parte dos planos Completo e Deluxe." | P2 |
| SIT-15 | Prévia | Alternar Celular e Computador | Prévia ao vivo acompanha o que foi digitado | P3 |

### 5.19 Backup, histórico de alterações e registro de alterações

**Telas:** Configurações → **Segurança**; `/auditoria`. **Plano:** histórico e backup diário = Deluxe; registro de alterações = só o dono.

**O que faz**
- **Baixar backup:** arquivo `evo-backup` v2 com todas as tabelas da empresa, **cifrado no navegador** com a senha do dono (8+ caracteres); **Conferir um arquivo** abre e mostra o que tem dentro (contagens); **cópia diária automática** (`daily-backup`) com lista para baixar. Restaurar um backup inteiro só pelo suporte.
- **Histórico de alterações:** antes e depois por campo de produto, preço, estoque, cliente e venda; filtro por tipo; **"Voltar este campo"** (só produto e cliente voltam; "Esse campo não volta." para os demais); retenção 30, 90 (padrão), 180 ou 365 dias; limpeza automática.
- **Registro de alterações** (`/auditoria`): quem cancelou vendas, ajustou estoque, mudou preço e permissões, ligou/desligou módulos; lista do mais recente ao mais antigo; **só o dono**.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| BKP-01 | Baixar | Senha de 8+ e repetir | "Backup baixado"; arquivo não legível sem a senha | P1 |
| BKP-02 | Senha curta ou diferente | 7 caracteres; senhas diferentes | "Pelo menos 8 caracteres." / não confere | P1 |
| BKP-03 | Conferir | Abrir o arquivo com a senha certa | "O arquivo abriu e está inteiro" + contagens batendo com a empresa | P1 |
| BKP-04 | Senha errada / arquivo alterado | Senha errada; editar 1 byte | Recusa clara; não mostra dados | P1 |
| BKP-05 | Sem dados de outra empresa | Procurar ids de B no arquivo | Nenhum | P1 |
| BKP-06 | Cópia diária | Esperar a madrugada (ou chamar `daily-backup`) | Lista "Cópias diárias" com a nova; "Baixar" funciona. **Depende da publicação da função e dos segredos (seção 11)** | P2 |
| HIS-01 | Mudar preço | Alterar preço de produto | Entra "Preço: de R$ X para R$ Y", com quem e quando | P1 |
| HIS-02 | Voltar campo | "Voltar este campo" | Valor antigo volta; novo registro "Voltou para como era antes" | P1 |
| HIS-03 | Campo que não volta | Estoque, venda | "Esse campo não volta." / botão ausente | P2 |
| HIS-04 | Filtrar | Por tipo (Produto, Preço, Estoque, Cliente, Venda) | Lista filtra | P3 |
| HIS-05 | Retenção | Trocar para 30 dias | "Prazo do histórico salvo"; antigos além do prazo saem na limpeza | P2 |
| HIS-06 | Só o dono / plano | Gerente; plano Completo | "Só o dono vê o histórico de alterações." / "O histórico… faz parte do plano Deluxe." | P1 |
| AUD-01 | Ações sensíveis | Cancelar venda, ajustar estoque, mudar preço, mudar permissão, ligar módulo | Cada uma aparece com quem, quando e o que mudou, em português | P1 |
| AUD-02 | Ordem | "Mais recentes" e "Mais antigas" | Ordem correta | P3 |
| AUD-03 | Só o dono | Funcionário abre `/auditoria` | "Só o dono vê o registro" | P1 |
| AUD-04 | Imutável | Tentar alterar ou apagar `audit_logs` pelo cliente | Recusado pelo RLS | P1 |
| AUD-05 | Vazio | Empresa nova | "Nada registrado ainda" | P3 |

### 5.20 Suporte e implantação (cliente)

**Telas:** `/suporte`, `/implantacao`. **Plano:** suporte para todos (prazo de resposta por plano: Pro 24 h úteis, Completo 8 h, Deluxe 2 h; Essencial sem prazo garantido); implantação = Deluxe, só o dono.

**O que faz**
- **Chamados:** assunto, descrição, anexo (print, PDF ou texto até 5 MB); número do chamado; prazo em **horas úteis (seg a sex, 9h–18h, sem feriados)** com contagem ("faltam 1h30 úteis", "prazo vencido"); resposta do cliente e da equipe; **"Já resolveu"**; atalho "Chamar no WhatsApp" e, no Deluxe, "Quero resposta em 2h".
- **Implantação (Deluxe):** roteiro de passos que **marcam sozinhos** (dados da empresa, produtos e clientes, equipe, marca, cobrança, site, treinamento) com progresso; **pedido de treinamento de 1 h** (dia útil a partir de amanhã, até 60 dias, das 9h às 17h) que aparece no `/admin/suporte`.
- Respostas do suporte chegam no **sino** (não por e-mail, por enquanto).

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| SUP-01 | Abrir chamado | Assunto, descrição, anexo de 1 MB | "Chamado nº N aberto"; aparece em "Meus chamados" com prazo conforme o plano | P1 |
| SUP-02 | Validações | Assunto de 2 letras; descrição de 9; descrição de 4.001 | "Escreva o assunto." / "Conte um pouco mais (pelo menos 10 caracteres)." / "Use até 4.000 caracteres." | P1 |
| SUP-03 | Anexo | 5 MB, 6 MB, `.exe`, `.gif` | 5 MB aceita; os demais recusados; nome do arquivo é limpo (sem acento nem espaço) | P1 |
| SUP-04 | Prazo em horas úteis | Abrir sexta às 17h (Deluxe) | Prazo cai na segunda; texto "faltam … úteis" correto; sábado e domingo não contam | P2 |
| SUP-05 | Responder e resolver | Cliente responde; marca "Já resolveu" | Status Resolvido; nova resposta reabre ou bloqueia conforme regra | P2 |
| SUP-06 | Resposta da equipe | `/admin/suporte` responde | Aviso "support_reply" no sino leva a `/suporte` | P1 |
| SUP-07 | Limite diário | Abrir muitos chamados no dia | "Muitos chamados hoje. Responda num chamado aberto ou tente amanhã." | P3 |
| SUP-08 | Isolamento | Abrir chamado ou anexo de B | Não encontrado: "Chamado não encontrado." | P1 |
| IMPL-01 | Passos automáticos | Fazer dados, importação, equipe, marca, cobrança, site | Cada passo marca sozinho em `/implantacao` | P2 |
| IMPL-02 | Pedir treinamento | Escolher um dia útil futuro e horário | "Pedido enviado"; aparece em "Você pediu" | P1 |
| IMPL-03 | Datas inválidas | Hoje, sábado, > 60 dias, 8h ou 17h30 | "Escolha um dia útil a partir de amanhã, em até 60 dias." / "Escolha um horário entre 9h e 17h." | P1 |
| IMPL-04 | Pedido repetido | Pedir de novo com um aberto | "Já existe um treinamento pedido. Fale com o suporte…" | P2 |
| IMPL-05 | Só o dono / plano | Gerente; plano Completo | "Só o dono vê a implantação." / "A implantação… faz parte do plano Deluxe." | P1 |
| IMPL-06 | Confirmação | Admin confirma o horário | Aviso "training" no sino; "Marcado para …" na tela | P2 |

### 5.21 Importar planilha

**Tela:** `/importar` (também pelo `/comecar` e por botões em Produtos e Clientes). **Quem:** quem pode criar produtos/clientes.

**O que faz:** escolhe **Produtos** ou **Clientes**; **Baixar modelo** (CSV); envia CSV ou `.xlsx`; a **prévia por linha** mostra "Pronta" ou o motivo do problema; as linhas com problema ficam de fora e o restante é importado; produtos aceitam estoque (cria movimento "Saldo inicial") e categorias novas; limite de **2.000 linhas**; respeita os limites do plano.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| IMP-P-01 | Modelo | Baixar modelo de produtos e de clientes | CSV com cabeçalhos e uma linha de exemplo | P2 |
| IMP-P-02 | Produtos bons | Importar 20 linhas válidas | "20 produtos importados"; estoque criado onde havia; categorias criadas | P1 |
| IMP-P-03 | Linhas ruins | Misturar nome vazio, preço inválido, unidade desconhecida, CPF inválido (clientes) | Cada linha ruim mostra o motivo e fica de fora; as boas entram | P1 |
| IMP-P-04 | Colunas fora de ordem e apelidos | Usar `sku`, `ref`, `grupo`, `un` | Reconhece pelo nome; coluna desconhecida é ignorada e avisada | P2 |
| IMP-P-05 | Codificação | CSV em UTF-8 com BOM e em Windows-1252 | Acentos corretos | P1 |
| IMP-P-06 | Excel | `.xlsx` real | Lê a 1ª planilha corretamente | P1 |
| IMP-P-07 | Limite | 2.001 linhas | "Importe até 2.000 linhas por vez." | P1 |
| IMP-P-08 | Arquivo vazio/inválido | Arquivo sem linhas, ou PDF | "Nenhuma linha para importar." / mensagem de arquivo inválido | P2 |
| IMP-P-09 | Limite do plano | Essencial importando 25 produtos | Importa até o limite ou recusa com mensagem (53400) sem corromper | P1 |
| IMP-P-10 | Sem Estoque ligado | Importar saldo com Estoque desligado | "Ligue o módulo Estoque para importar saldo." | P2 |
| IMP-P-11 | Permissão | Vendedor tenta importar produtos | "Você não pode importar nesta empresa." | P1 |
| IMP-P-12 | Importar outro arquivo | Botão "Importar outro arquivo" | Volta ao passo 2 sem sobras da prévia | P3 |
| IMP-P-13 | Idempotência | Importar o mesmo arquivo duas vezes | Segunda vez avisa duplicidade de clientes (telefone/CPF) conforme regra; produtos seguem a regra definida (conferir o resultado e registrar) | P2 |

### 5.22 Assinatura, planos e exportação de dados

**Telas:** `/assinatura`, `/planos`, faixa de assinatura. **Quem:** dono.

**O que faz**
- **Situação:** plano, teste até dd/mm, pago até, tolerância até, valor combinado; faixa no topo (tom info, aviso ou erro) conforme os dias que faltam.
- **Planos:** compara os 4 planos, mensal ou anual, "O que cada plano libera"; **pedir mudança de plano** ("Pedido enviado") — a cobrança é combinada com a equipe do Evo; não há cobrança automática.
- **Exportação** de clientes, produtos, vendas e compras em planilha, **sempre disponível**, inclusive no modo só leitura.
- Estados: teste 14 dias → `trial_expired` (cai para Essencial); `active` → vencido → `grace` (7 dias) → `overdue` (só consulta); `canceled`.

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| ASS-01 | Conta nova | Ver `/assinatura` | "Teste vai até" = hoje + 14 dias; faixa "Teste grátis: faltam N dias" | P1 |
| ASS-02 | Faltam ≤ 3 dias | Ajustar `trial_ends_at` | Faixa em tom de aviso; no dia: "termina hoje" | P2 |
| ASS-03 | Teste vencido | `trial_ends_at` no passado | Plano vira Essencial; limites passam a valer; faixa de erro | P1 |
| ASS-04 | Ativa e vencendo | `paid_until` daqui a 3 dias | "Sua assinatura vence em 3 dias"; tolerância 7 dias | P2 |
| ASS-05 | Tolerância e atraso | `paid_until` há 3 dias e há 10 dias | Primeiro: aviso; segundo: só consulta, gravações recusadas | P1 |
| ASS-06 | Cancelada | `status = canceled` | Só consulta; "Seus dados continuam salvos e podem ser exportados." | P1 |
| ASS-07 | Exportar | Baixar clientes, produtos, vendas e compras | "Planilha baixada"; conteúdo bate com a tela; funciona em modo só leitura; **sem** custo para quem não vê custo | P1 |
| ASS-08 | Pedir plano | Escolher plano e ciclo | "Pedido enviado"; fica visível no `/admin` | P1 |
| ASS-09 | Plano inválido | Chamar `request_plan` com plano ou ciclo inexistente | "Plano inválido." / "Ciclo inválido." | P2 |
| ASS-10 | Só o dono | Funcionário pede plano | "Só o dono pede mudança de plano." | P1 |
| ASS-11 | Valores | Conferir preços na tela de planos | Batem com a seção 3.3 (e com `plan_*` no banco) | P1 |
| ASS-12 | Empresas antigas | Empresas criadas antes da assinatura | Receberam 14 dias a partir da migration (conferir em produção) | P3 |
| PLN-01 | Cadeados | Plano Essencial vê o menu | Itens com plano maior mostram cadeado e abrem a prévia bloqueada, com "Ver planos" | P1 |
| PLN-02 | Janela de limite | Estourar produto, cliente, venda, usuário, unidade | Janela "Ver planos / Agora não"; nada criado | P1 |
| PLN-03 | Bater tela × banco | Forçar chamada direta | O banco recusa igual (erro 53400); `plan_*` = `packages/core/src/plans.ts` | P1 |

### 5.23 Navegação, busca, avisos e atalhos

**Componentes:** menu lateral (recolher, seções, cadeado), barra do topo (busca, seletor de mês, seletor de unidade, troca de empresa, sino, menu da conta), **paleta de comandos** (`Ctrl K`), **sino de avisos**, **faixa de assinatura**, **faixa de exclusão agendada**, links "Pular para o conteúdo".

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| NAV-01 | Menu por perfil | Dono, Vendedor, Caixa, Estoquista | Cada um vê só o que a matriz da seção 3.2 libera, nas seções corretas | P1 |
| NAV-02 | Menu por módulo | Ligar/desligar módulos | Itens aparecem e somem; rota direta de módulo desligado mostra "Ligar em Configurações" (dono) | P1 |
| NAV-03 | Recolher | Botão ou `[` | Menu vira só ícones; estado persiste ao recarregar | P3 |
| NAV-04 | Paleta `Ctrl K` | Digitar "novo cli", "nova venda", "planos" | Encontra páginas e ações (Nova venda, Novo cliente, Novo produto, Nova compra); "Nada encontrado. Tente outro nome." | P2 |
| NAV-05 | Busca no topo | Buscar cliente e produto | Resultados corretos e só da empresa atual | P1 |
| NAV-06 | Sino | Ter aviso de estoque, fiado, aniversário, cobrança paga, contato do site, resposta do suporte | Cada aviso leva à tela certa; "Marcar como lidos", "Excluir aviso", "Limpar tudo", "Desfazer"; "Tudo em dia por aqui." quando vazio | P1 |
| NAV-07 | Aviso sem repetir | Abrir o app várias vezes | Mesmo aviso não duplica (`dedupe_key`); excluído não volta sem mudança no motivo | P2 |
| NAV-08 | Seletor de mês | Escolher mês e ano; "Voltar para este mês" | Telas com período acompanham | P2 |
| NAV-09 | Seletor de unidade | Trocar de unidade | Vendas, caixa e relatórios acompanham; empresa sem 2ª unidade não mostra o seletor | P2 |
| NAV-10 | Foco e teclado | Percorrer só com Tab; "Pular para o conteúdo" | Ordem lógica, foco visível, Esc fecha janelas | P2 |
| NAV-11 | Carregamento | Trocar de rota | Barra de progresso de rota; esqueleto, sem tela em branco | P3 |
| NAV-12 | Faixas | Assinatura em teste/vencida; exclusão agendada | Faixa correta, com link "Ver minha assinatura" ou "Ver ou desfazer" | P2 |

---

## 6. Páginas públicas (sem login)

| Página | Para quê | O que mostra | Ações |
| --- | --- | --- | --- |
| `/` | Entrada | "Carregando" e redireciona (login ou primeira tela) | — |
| `/r/[codigo]` | Comprovante de venda | Empresa (marca), nº, data, **primeiro nome** do cliente, itens, totais, pagamentos | Baixar PDF, Enviar no WhatsApp |
| `/o/[codigo]` | Orçamento | Empresa (marca), itens, validade, total, observações | Aprovar orçamento, Recusar |
| `/recibo/[codigo]` | Recibo de pagamento da folha | Empresa, pessoa, período, base, comissão, vales, total pago | Imprimir/compartilhar |
| `/site/[apelido]` | Site da empresa | Conteúdo publicado no modelo escolhido | Botão WhatsApp, formulário de contato |
| `/termos` | Termos de Uso | Texto fornecido pelo dono do produto | — |
| `/privacidade` | Política de Privacidade | Texto fornecido pelo dono do produto | — |

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| PUB-01 | Abrir sem login | Abrir cada link numa janela anônima | Abre; sem menu do sistema; sem dados de outras empresas | P1 |
| PUB-02 | Código adivinhável | Alterar 1 caractere do código; usar código curto | "Não encontrado"; nenhum erro técnico; sem confirmar que o código "quase" existe | P1 |
| PUB-03 | Não indexa nem vaza origem | Conferir cabeçalhos de `/r`, `/o`, `/recibo` | `Referrer-Policy: no-referrer`; demais páginas `strict-origin-when-cross-origin` | P1 |
| PUB-04 | Privacidade dos dados | Ler a resposta de rede de cada link | Sem CPF, e-mail, telefone do cliente, custo, margem, ids internos úteis | P1 |
| PUB-05 | Marca por empresa | Abrir links de duas empresas com marcas diferentes | Cada uma com seu logo e cores; nada de cache cruzado | P1 |
| PUB-06 | Celular pequeno | 360 px | Itens e totais legíveis, botões acessíveis | P2 |
| PUB-07 | Impressão | "Baixar PDF" | Folha limpa, sem botões | P3 |
| PUB-08 | Revogação | Cancelar a venda ou vencer o orçamento | Página reflete (cancelada / vencido) | P1 |
| PUB-09 | Link não revogável | Comprovante antigo continua abrindo (limitação conhecida) | Registrar como risco aceito | P3 |

---

## 7. Painel `/admin` (equipe Evo)

**Telas:** `/admin` (contas), `/admin/empresas/[id]` (ficha), `/admin/registro` (registro de acesso), `/admin/suporte` (chamados e treinamentos). **Só web.** Exige papel `evo_admin` e **segundo fator (TOTP)**; cada acesso é registrado.

**O que faz**
- **Contas:** lista com busca por empresa, CPF/CNPJ ou e-mail do dono; colunas Empresa, Dono, Segmento, Usuários, Módulos, Vendas, Última venda, Criada, Início guiado concluído.
- **Ficha da conta:** dados da empresa, dono, usuários, **módulos** (liga e desliga com as mesmas dependências), **assinatura** (plano, status, ciclo, valor combinado, vencimento, fim do teste), acessos da equipe Evo à conta.
- **Registro de acesso:** quem da equipe Evo viu o quê, quando e em qual conta; exclusões agendadas pendentes.
- **Suporte:** fila de chamados (Aguardando o Evo, Respondidos, Resolvidos, Todos), responder, responder e resolver, resolver sem responder, ver anexo; **treinamentos** (confirmar dia e horário em Brasília com recado, marcar como feito, cancelar).

| ID | Cenário | Passos | Resultado esperado | Prio |
| --- | --- | --- | --- | --- |
| ADM-01 | Dono de empresa tenta entrar | Logar como dono comum e abrir `/admin` | "Página não encontrada"/sem acesso; nenhuma conta listada | P1 |
| ADM-02 | Admin sem 2º fator | Primeiro acesso de admin | Obriga cadastrar autenticador (QR code ou chave); "Segundo fator ativado" | P1 |
| ADM-03 | Código TOTP | Código errado e correto | "Código não confere…" / entra | P1 |
| ADM-04 | Listar e buscar | Buscar por empresa, CNPJ e e-mail do dono | Resultado correto; acesso registrado em `admin_access_logs` | P1 |
| ADM-05 | Ficha da conta | Abrir uma empresa | Dados, usuários e módulos; registro "view_company" | P1 |
| ADM-06 | Ligar/desligar módulo | Mudar um módulo | Mesmas dependências; efeito imediato para o dono; registro "set_module" | P1 |
| ADM-07 | Editar assinatura | Plano, status, valor, vencimento | Reflete em `/assinatura` do cliente; registro "set_subscription" | P1 |
| ADM-08 | Registro | Abrir `/admin/registro` | Ações listadas com quem, quando e conta; imutável | P1 |
| ADM-09 | Suporte: responder | Responder chamado | Cliente recebe aviso no sino; status Respondido | P1 |
| ADM-10 | Suporte: resolver | "Responder e resolver" e "Resolver sem responder" | Status Resolvido; fila atualiza | P2 |
| ADM-11 | Anexo | "Ver anexo" | Abre o arquivo do cliente certo (acesso assinado, não público) | P1 |
| ADM-12 | Treinamento | Confirmar horário com recado; marcar feito; cancelar | "Treinamento atualizado"; cliente vê "Marcado para …" | P2 |
| ADM-13 | Funções protegidas | Chamar `admin_*` com usuário comum | "Acesso restrito à equipe do Evo." (42501) | P1 |
| ADM-14 | Sem `service_role` no cliente | Inspecionar bundle e rede do `/admin` | Nenhuma chave de serviço; consultas por função com checagem de papel | P1 |

---

## 8. Edge Functions e funções do banco

### 8.1 Edge Functions (`supabase/functions`)

| Função | O que faz | Quem chama | Testar |
| --- | --- | --- | --- |
| `invite-staff` | Grava o convite (RLS: só dono) e dispara e-mail de convite para conta nova; respeita 10/hora e 10 min | Dono, pela tela | 401 sem login; 429 com limite; e-mail novo e e-mail já cadastrado |
| `asaas-connect` | Valida a chave no Asaas, guarda cifrada, registra o webhook, grava `key_hint` | Dono | Chave inválida; sandbox × produção; chave nunca volta ao cliente |
| `charge-create` | Cria a cobrança no Asaas e grava `charges` | Quem tem permissão de cobrança | Valor mínimo; cliente sem documento; fiado já cobrado |
| `charge-cancel` | Cancela a cobrança em aberto no Asaas | Idem | Só em aberto |
| `asaas-webhook` | Recebe eventos (pago, estornado), confere token e dá baixa | Asaas | Token inválido; evento repetido; evento fora de ordem |
| `daily-backup` | Gera a cópia diária cifrada de cada empresa Deluxe | `pg_cron` (chave `BACKUP_CRON_KEY`) | Chamada sem a chave é recusada; arquivo por empresa |

### 8.2 Funções SQL (RPC) que guardam as regras de dinheiro e estoque

Agrupadas por assunto. Cada uma tem checagem de empresa, perfil e módulo dentro dela e, quando mexe em dados, é **atômica**.

| Assunto | Funções |
| --- | --- |
| Acesso e permissão | `is_member`, `has_role`, `can`, `can_screen`, `can_screen_any`, `module_enabled`, `module_writable`, `can_write`, `my_access`, `set_member_access`, `set_member_blocked`, `validate_member_permissions`, `guard_last_owner` |
| Módulos e plano | `set_company_module`, `apply_company_module`, `module_dependencies`, `module_level`, `plan_allows`, `plan_limit`, `current_plan`, `enforce_plan_limit`, `request_plan`, `subscription_state`, `my_subscription` |
| Empresa e conta | `create_company`, `accept_invite`, `my_pending_invites`, `register_invite_send`, `set_company_settings`, `finish_onboarding`, `request_company_deletion`, `cancel_company_deletion`, `purge_scheduled_companies`, `delete_my_account`, `export_company_data` |
| Vendas e fiado | `create_sale`, `cancel_sale`, `public_receipt`, `receivables`, `receive_payment`, `sale_costs`, `sales_summary`, `sales_in_period`, `set_sale_seller` |
| Estoque | `adjust_stock`, `apply_stock_movement`, `set_initial_stock`, `stock_count`, `restock_list`, `stock_policy`, `transfer_stock`, `product_by_barcode`, `forbid_movement_change` (trigger) |
| Produtos e fichas | `set_recipe`, `recipe_cost`, `product_costs`, `product_supplier_prices`, `check_product_variant`, `check_whole_quantity`, `import_rows` |
| Compras | `create_purchase`, `receive_purchase`, `apply_purchase_receipt`, `cancel_purchase`, `set_purchase_paid`, `purchases_summary` |
| Orçamentos | `save_quote`, `decide_quote`, `decline_quote_internal`, `convert_quote_to_sale`, `public_quote`, `quote_effective_status` |
| Caixa | `open_cash_session`, `cash_move`, `close_cash_session`, `cash_expected`, `cash_guard`, gatilhos `cash_on_sale_payment`, `cash_on_sale_cancel`, `cash_on_receivable_payment` |
| Equipe | `employee_list`, `add_payroll_advance`, `prepare_payroll_payment`, `mark_payroll_paid`, `cancel_payroll_payment`, `public_payroll_receipt`, `my_panel`, `staff_tasks_done_at` |
| Financeiro | `add_payable`, `mark_payable_paid`, `delete_payable`, `finance_dre`, `cash_flow`, `expense_occurrences`, `set_opening_balance`, `import_statement`, `match_statement_line`, `set_statement_line_status`, `reconcile_candidates`, `create_entry_from_line` |
| Cobrança e lembretes | `gateway_save`, `gateway_remove`, `gateway_secret`, `set_gateway_fees`, `charge_prepare`, `charge_record`, `charge_apply_event`, `charge_mark_canceled`, `reminder_settings`, `set_reminder_settings`, `refresh_reminders`, `reminders_tick`, `reminders_today`, `set_reminder_status` |
| Marca e site | `set_company_brand`, `reset_company_brand`, `company_public_brand`, `save_site`, `set_site_published`, `public_site`, `submit_site_lead`, `mark_site_leads_read`, `site_clean_content`, `site_slug_reserved` |
| Histórico e backup | `track_changes`, `history_entries`, `revert_change`, `set_history_retention`, `purge_change_history`, `backup_company_data`, `request_daily_backup`, `backup_companies_due` |
| Auditoria e avisos | `audit_write`, `audit_entries`, gatilhos `audit_*`, `refresh_notifications`, `mark_notifications_read`, `dismiss_notifications`, `restore_notifications` |
| Suporte | `open_support_ticket`, `reply_support_ticket`, `resolve_support_ticket`, `request_training`, `implantation_status`, `add_business_hours` |
| Unidades | `units_overview`, `set_my_unit`, `current_unit`, `main_unit`, `units_guard_main`, `units_plan_limit` |
| Clientes | `customer_stats`, `customer_top_products`, `find_duplicate_customers`, `best_customers`, `set_customer_reminders_paused`, `customers_normalize_tags` |
| Admin Evo | `admin_list_companies`, `admin_company_detail`, `admin_set_module`, `admin_set_subscription`, `admin_support_queue`, `admin_reply_ticket`, `admin_resolve_ticket`, `admin_training_requests`, `admin_set_training`, `admin_pending_deletions`, `log_admin_access`, `require_evo_admin` |

**Teste de cada função crítica (pgTAP e chamada direta):** (1) usuário de outra empresa é recusado; (2) usuário sem o perfil é recusado; (3) módulo desligado é recusado; (4) plano que não cobre é recusado com 53400; (5) empresa só leitura é recusada com 42501; (6) caminho feliz muda exatamente o que deve; (7) repetir a chamada não duplica (onde há `id` do cliente); (8) valores inválidos têm mensagem em português.

---

## 9. Testes que valem para o sistema todo

### 9.1 Isolamento entre empresas (regra mais importante)

Para **todas** as tabelas com `company_id` (seção 4.3): com a empresa B populada, logado como dono de A (e como funcionário de A):

| ID | Verificação | Esperado | Prio |
| --- | --- | --- | --- |
| ISO-01 | `select` na tabela sem filtro | Só linhas de A | P1 |
| ISO-02 | `select` pelo id de uma linha de B | 0 linhas | P1 |
| ISO-03 | `update` e `delete` em linha de B | 0 linhas afetadas, sem erro vazando dados | P1 |
| ISO-04 | `insert` com `company_id` de B | Recusado pelo RLS | P1 |
| ISO-05 | Chaves estrangeiras cruzadas (cliente, produto, unidade, categoria, fornecedor de B dentro de linha de A) | Recusado com mensagem ("Cliente não encontrado.", "Produto de outra empresa." etc.) | P1 |
| ISO-06 | RPC com id de B | Recusado | P1 |
| ISO-07 | Storage (logo, foto, anexo de suporte, arquivos de backup) | Caminho por empresa; A não lê arquivo de B nem adivinhando o caminho | P1 |
| ISO-08 | Troca de empresa na mesma sessão | Cache da empresa anterior não aparece (listas, marca, permissões, módulos) | P1 |
| ISO-09 | Usuário em duas empresas | Permissões e módulos de cada uma não se misturam | P1 |
| ISO-10 | Tabelas sem política (ex.: `invite_sends`) | Cliente não lê nem escreve | P1 |

### 9.2 Matriz de permissões (rodar uma vez por perfil)

Para Dono, Gerente, Vendedor, Caixa, Estoquista e Personalizado, confira **menu**, **rota digitada**, **botões** e **chamada direta ao banco**:

| Ação | Dono | Gerente | Vendedor | Caixa | Estoquista |
| --- | --- | --- | --- | --- | --- |
| Registrar venda | sim | sim | sim | sim | não |
| Dar desconto / mudar preço na venda | sim | sim | **não** | **não** | não |
| Cancelar venda | sim | sim | **não** | **não** | não |
| Ver custo, margem e lucro | sim | sim | **não** | **não** | sim |
| Cadastrar/editar produto | sim | sim | **não** (só ver) | **não** | sim |
| Ajustar estoque / contagem | sim | sim | **não** | **não** | sim |
| Registrar e receber compra | sim | sim | **não** | **não** | sim |
| Abrir caixa / sangria / suprimento | sim | sim | não | sim | não |
| Fechar caixa | sim | sim | **não** | sim | não |
| Cadastrar cliente | sim | sim | sim | sim | não |
| Orçamentos | sim | sim | sim | não | não |
| Relatórios | sim | sim | **não** | **não** | **não** |
| Equipe e folha, módulos, planos, assinatura, marca, cobrança, site, DRE, conciliação, unidades, contas a pagar, backup, registro | sim | **não** | **não** | **não** | **não** |

Para cada célula "não": o item some do menu, a rota mostra "Esta tela não está no seu acesso", o botão não existe **e** a chamada direta ao banco falha (mensagem "Seu acesso não libera esta tela. Peça ao dono." ou a específica). Para cada "sim": a ação funciona de ponta a ponta. Teste também o Personalizado alterando uma ação por vez.

### 9.3 Qualidade de tela (passar em toda tela)

| ID | Verificação | Como testar | Esperado | Prio |
| --- | --- | --- | --- | --- |
| UX-01 | Carregando | Em cada tela | Esqueleto ou indicador, sem tela em branco e sem "pulo" de layout | P2 |
| UX-02 | Vazio útil | Em cada tela | Mensagem em português com o próximo passo (botão de criar) | P2 |
| UX-03 | Erro de rede | Em cada tela | Derrubar a rede/servidor: mensagem em português e "Tentar de novo"; nada de erro técnico em inglês, `undefined`, `null`, stack ou código SQL | P1 |
| UX-04 | Erro do banco | Provocar os erros citados nas seções 5.1 a 5.23 | Cada erro aparece traduzido, sem código nem texto em inglês | P1 |
| UX-05 | 360 px de largura | Em cada tela | Sem rolagem horizontal da página; tabelas rolam dentro do cartão; botões alcançáveis | P1 |
| UX-06 | Tablet e desktop | Em cada tela | 768, 1024, 1440 px sem sobreposição | P2 |
| UX-07 | Teclado | Em cada tela | Tab percorre em ordem; Enter envia formulários; Esc fecha janelas; foco visível; foco volta ao botão que abriu a janela | P2 |
| UX-08 | Acessibilidade AA | Em cada tela | Contraste de texto ≥ 4,5:1 (incluindo marca própria), rótulos em todos os campos, `aria-label` em ícones, erros ligados ao campo | P2 |
| UX-09 | Leitor de tela | Navegar pelo menu e por um formulário de venda | Nomes e estados anunciados | P3 |
| UX-10 | Textos | Em cada tela | Sem "SKU", "kardex", "tenant" ou termos técnicos na tela; moeda `R$ 1.234,56`, data `dd/mm/aaaa`; plural correto ("1 dia", "2 dias") | P2 |
| UX-11 | Confirmação só no que não volta | Em cada tela | Cancelar venda, ajustar estoque, cancelar compra, excluir empresa pedem confirmação; o resto não | P2 |
| UX-12 | Vender em até 3 toques | Na tela de venda | Tela de venda: tocar no produto → forma de pagamento → confirmar | P1 |
| UX-13 | Botão duplo e reenvio | Clicar duas vezes nos botões que gravam | Só uma gravação; botão mostra estado "carregando" | P1 |
| UX-14 | Voltar e atualizar | F5 no meio de formulário e botão voltar do navegador | Sem erro; sem perder sessão | P2 |
| UX-15 | Várias abas | Mesma conta em 2 abas: mudar módulo/permissão numa | Outra aba reflete no próximo carregamento sem quebrar | P2 |
| UX-16 | Impressão | Comprovante, recibo e relatórios | Sem menu e sem botões | P3 |

### 9.4 Segurança

| ID | Verificação | Como testar | Esperado | Prio |
| --- | --- | --- | --- | --- |
| SEG-01 | `service_role` no cliente | Procurar no bundle do navegador e nas variáveis `NEXT_PUBLIC_*` | Nenhuma ocorrência | P1 |
| SEG-02 | Chave do Asaas | Resposta de qualquer tela ou rede | Só os 4 últimos caracteres | P1 |
| SEG-03 | Cabeçalhos | Resposta HTTP | `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, `Permissions-Policy`, `Referrer-Policy` | P1 |
| SEG-04 | XSS | Salvar `<script>alert(1)</script>` e `"><img src=x onerror=alert(1)>` em nome de cliente, produto, observação, anotação, descrição do chamado, conteúdo do site, mensagem de contato, descrição de despesa | Aparece como texto; nada executa (inclusive nas páginas públicas e no admin) | P1 |
| SEG-05 | Injeção | `'; drop table customers; --` nos campos e na busca | Tratado como texto | P1 |
| SEG-06 | IDOR | Trocar ids em URLs (`/clientes/<id>`, anexos, links de storage) | Nada de outra empresa | P1 |
| SEG-07 | Links com código | Tentar enumerar `/r`, `/o`, `/recibo` | 64 hex impossível de adivinhar; sem lista nem pista | P1 |
| SEG-08 | Rate limit | Login, convite, contato do site, chamados, cobranças | Limites com mensagens em português | P2 |
| SEG-09 | Sessão | Sair em uma aba e agir em outra; token expirado | Volta ao login, sem dados | P1 |
| SEG-10 | Senha | Não aparece em log, URL, resposta de rede ou aviso | Nunca | P1 |
| SEG-11 | Upload | Enviar `.html`, `.svg` com script, arquivo renomeado `.png`, tamanho acima do limite | Recusado ou inofensivo; sem execução quando aberto | P1 |
| SEG-12 | Auditoria | Ações sensíveis | Registradas e imutáveis (seção 5.19) | P1 |
| SEG-13 | Webhook | Seção 5.17 (COB-12/13) | Token validado, repetição inócua | P1 |
| SEG-14 | Backup cifrado | Abrir o arquivo em editor de texto | Ilegível sem a senha | P1 |
| SEG-15 | Modo só leitura | `overdue`, `canceled`, exclusão agendada | Nenhuma gravação passa, nem por chamada direta | P1 |

### 9.5 LGPD

| ID | Verificação | Como testar | Esperado | Prio |
| --- | --- | --- | --- | --- |
| LGPD-01 | Exportar dados | "Baixar meus dados" e exportação da assinatura | Contém dados da empresa; só o dono | P1 |
| LGPD-02 | Excluir empresa | Agenda 30 dias; somente leitura; desistência | Seção 5.3 (CFG-20/21) | P1 |
| LGPD-03 | Excluir conta | Imediata; recusada a dono de empresa ativa | Seção 5.3 (CFG-22) | P1 |
| LGPD-04 | Termos e Privacidade | Aceite no cadastro e links no rodapé | Texto do dono do produto | P2 |
| LGPD-05 | Dados mínimos em links públicos | Seção 6 | Sem dado pessoal além do necessário | P1 |

### 9.6 Dinheiro, quantidades e datas

| ID | Verificação | Como testar | Esperado | Prio |
| --- | --- | --- | --- | --- |
| DIN-01 | Centavos | 0,01 + 0,02 em vários itens | Total exato 0,03, sem 0,030000000000000004 | P1 |
| DIN-02 | Arredondamento | 3 × R$ 3,33; 1,5 kg × R$ 9,99 | Arredonda ao centavo; total da venda = soma das linhas; pagamentos fecham | P1 |
| DIN-03 | Valores grandes | R$ 99.999.999,99 | Digita, grava e mostra sem estourar | P2 |
| DIN-04 | Máscara de moeda | Digitar `1`, `2`, `5`, `0` | Mostra 0,01 → 0,12 → 1,25 → 12,50; apagar volta a vazio | P2 |
| DIN-05 | Negativos | Preço, custo, desconto, valores de caixa | Recusados onde não fazem sentido | P1 |
| QTD-01 | Casas decimais | 0,0005 kg | Arredonda/recusa a 3 casas | P2 |
| QTD-02 | Unidade inteira | Fração em `un`, `cx`, `pct`, `g`, `ml` | Mensagem de inteiro (a regra do banco vale para todas as unidades com 0 casa) | P1 |
| DAT-01 | Fuso | Registrar às 23:50 e às 00:10 | Cada uma no dia certo em America/Sao_Paulo | P1 |
| DAT-02 | Datas-limite | 29/02, 31/12, 01/01, mês de 30 dias | Cálculo de vencimento, aniversário e período corretos | P1 |
| DAT-03 | Formato | Todas as telas | `dd/mm/aaaa`; nunca ISO na tela | P2 |

### 9.7 Concorrência e consistência

| ID | Verificação | Esperado | Prio |
| --- | --- | --- | --- |
| CON-ST-01 | Duas vendas no último item (bloqueando saldo) | Só uma passa | P1 |
| CON-ST-02 | Cancelar a mesma venda em duas abas | Estorno uma vez só | P1 |
| CON-ST-03 | Receber o mesmo fiado em duas abas | Não passa do que falta | P1 |
| CON-ST-04 | Receber a mesma compra em duas abas | Entrada uma vez só | P1 |
| CON-ST-05 | Numeração com vendas simultâneas | Sem repetir, sem pular | P1 |
| CON-ST-06 | Saldo × movimentos | Para todo produto, `stock_levels` = soma de `stock_movements` | P1 |
| CON-ST-07 | Caixa × vendas | Esperado do caixa = troco + soma dos lançamentos em dinheiro | P1 |
| CON-ST-08 | Relatório × vendas | Totais do relatório = soma das vendas listadas | P1 |

---

## 10. Testes automáticos que já existem e o que falta

### 10.1 O que existe

| Camada | Onde | Cobre |
| --- | --- | --- |
| Vitest (`packages/core`, 233 testes no relatório da Fase 4) | `packages/core/src/__tests__/` (`vendas`, `fiado`, `compras`, `cash`, `payroll`, `finance`, `quotes`, `plans`, `access`, `modules`, `subscription`, `importacao`, `statement`, `reminders`, `site`, `brand`, `support`, `history-backup`, `datas`, `auth`, `profile*`, e outros) | Regra pura: totais, desconto, troco, custo médio, folha, DRE, permissões, planos, validações, importação, extrato |
| pgTAP (44 arquivos em `supabase/tests`) | `isolamento_test`, `isolamento_fase4_test` (todas as tabelas), `vendas_estoque`, `venda_offline`, `compras`, `fiado_comprovante`, `caixa`, `caixa_fiado`, `orcamentos`, `equipe`, `equipe_folha`, `acesso_funcionario`, `conferencia_por_tela`, `permissao_desconto`, `planos`, `planos_limites`, `assinatura`, `abusos_conta`, `lgpd_exclusao`, `resumo_dashboard`, `variacoes_ficha`, `inventario`, `quantidade_inteira`, `contas_pagar`, `dre_fluxo`, `conciliacao`, `cobrancas`, `lembretes`, `marca`, `site`, `historico_backup`, `suporte`, `unidades`, `meu_painel`, `auditoria_notificacoes`, `avisos_dispensar`, `onboarding_importacao`, `admin`, `clientes_f2`, `relacionamento`, `perfil_negocio`, `preco_fornecedor`, `seguranca_links_assinatura`, `aniversario_isolamento_caixa_orcamento` | Funções críticas e RLS |
| Playwright (web, 21 arquivos, 38 testes) | `apps/web/e2e/`: `auth`, `empresa`, `modulos`, `onboarding`, `fluxo-principal`, `venda`, `fiado`, `compras`, `variacoes`, `resumo`, `orcamentos`, `caixa`, `equipe`, `pagar`, `estoque-contagem`, `auditoria`, `assinatura`, `clientes-f2`, `perfil`, `deluxe`, `admin` | Fluxo principal (login, produto, venda, estoque baixa, venda no histórico do cliente) e as telas das fases 2 a 4 |
| CI | `.github/workflows/ci.yml` | Lint, typecheck, Vitest e build do web (mais exportação do app Android); banco do zero com todas as migrations e pgTAP; Playwright em Chromium com Mailpit e Edge Functions |

### 10.2 Lacunas conhecidas (o teste manual deve cobrir)

- **Asaas real:** código pronto, nunca rodado contra o Asaas; E2E de cobrança e baixa por webhook não existe (COB-01 a COB-13 são manuais).
- **E2E não escritos:** unidades com venda e consolidado; conciliação com `extrato.ofx`; DRE com dados; meu site publicado; marca com contraste; backup e histórico; suporte ponta a ponta; lembretes.
- **Planos e limites na tela:** o `LimitModal` é testado pouco; teste cada limite (PLN-02).
- **Matriz de permissões na interface:** o pgTAP cobre o banco; os botões e menus por perfil são manuais (seção 9.2).
- **Responsivo 360 px, acessibilidade e leitor de tela:** manual.
- **E-mails:** convite e confirmação dependem de SMTP; a resposta do suporte chega só no sino.
- **Backup diário:** depende dos segredos e da publicação da função (seção 11).
- **Navegadores:** Chrome, Edge, Firefox e Safari (iOS e macOS) em versões atuais; só Chrome é exercitado pelo Playwright.

---

## 11. Pendências e riscos conhecidos antes de testar

Confirme o estado de cada um antes de começar, para não registrar como falha o que ainda é pendência.

| Item | Impacto no teste |
| --- | --- |
| Chave de teste (sandbox) do Asaas | Sem ela, a seção 5.17 fica "Não testado" |
| SMTP próprio (Resend) | Confirmação de e-mail está desligada; troca de e-mail do perfil só vale após o link; o suporte avisa só pelo sino |
| Backup diário | Exige `project_url` e `backup_cron_key` no Vault, `BACKUP_CRON_KEY` nos segredos das Edge Functions e a função `daily-backup` publicada |
| Edge Functions publicadas | `asaas-connect`, `asaas-webhook`, `charge-create`, `charge-cancel`, `daily-backup` e `invite-staff` precisam estar no projeto |
| Migrations | Conferir que todas as 49 migrations estão aplicadas no ambiente testado (memória do projeto: Fase 4 aplicada na produção em 15/12) |
| `invite-staff` no edge runtime local | Falhou no passado ("failed to determine entrypoint"); no local, o teste de convite pode falhar sem ser bug do sistema |
| Admin Evo | Precisa de uma conta com papel `evo_admin` e TOTP (ver `docs/admin.md`) |
| Feriados | Prazo do suporte conta seg a sex, 9h–18h, sem feriados |
| Domínio próprio e vitrine do site | "Em breve": não testar como função |
| Restaurar backup inteiro | Só pelo suporte; o cliente apenas baixa e confere |
| Link do comprovante | Não pode ser revogado (risco aceito) |
| Importação | Limite de 2.000 linhas por envio |
| Empresas criadas antes da assinatura | Ganharam 14 dias de teste na data da migration |

---

## 12. Checklist de aceite

Marque quando **todos os P1** da área passarem e não houver P2 aberto sem decisão do dono do produto.

- [ ] Entrada: cadastro, login, recuperação, convite, troca de empresa (5.1)
- [ ] Início guiado, perfil do negócio, tour (5.2)
- [ ] Módulos, equipe, perfis, LGPD (5.3)
- [ ] Clientes, ficha, funil (5.4)
- [ ] Produtos, variações, ficha técnica (5.5)
- [ ] Estoque, repor, contagem (5.6)
- [ ] Vendas, cancelamento, comprovante, A receber (5.7)
- [ ] Orçamentos e link público (5.8)
- [ ] Caixa (5.9)
- [ ] Fornecedores, compras, contas a pagar (5.10)
- [ ] Relatórios e Dashboard (5.11, 5.12)
- [ ] Equipe, folha, Meu painel (5.13)
- [ ] Unidades (5.14)
- [ ] DRE, fluxo de caixa, despesas (5.15)
- [ ] Conciliação (5.16)
- [ ] Cobranças Asaas e lembretes (5.17) — ou registrado como "Não testado: falta chave sandbox"
- [ ] Marca, perfil, site (5.18)
- [ ] Backup, histórico, registro (5.19)
- [ ] Suporte e implantação (5.20)
- [ ] Importação (5.21)
- [ ] Assinatura, planos, exportação (5.22)
- [ ] Navegação, busca, avisos (5.23)
- [ ] Páginas públicas (6) e `/admin` (7)
- [ ] Isolamento entre empresas em todas as tabelas (9.1)
- [ ] Matriz de permissões por perfil (9.2)
- [ ] Qualidade de tela em 360 px, teclado e AA (9.3)
- [ ] Segurança e LGPD (9.4, 9.5)
- [ ] Dinheiro, quantidades, datas e concorrência (9.6, 9.7)
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test`, `supabase test db` e `pnpm --filter @evo/web test:e2e` verdes
- [ ] Relatório de resultados (OK, Falhou, Não testado) arquivado em `docs/`

### Como registrar um defeito

Use uma linha por defeito: **ID do teste**, **perfil e empresa usados**, **passos**, **esperado × obtido**, **print ou vídeo**, **navegador e largura da tela**, **hora** (para achar no registro de alterações) e **gravidade** (P1, P2, P3). Defeito de dinheiro, estoque, permissão ou isolamento é sempre P1.
