# 0040 — Conexões com o banco: pool, prazos e limites

Data: 23/12/2026

## Contexto

Em ambiente serverless, cada instância que abre a própria conexão com o Postgres pode esgotar o banco. A análise de 23/12/2026 mostrou que o Evo **não abre conexão direta**: web, app e Edge Functions falam por HTTP com a Data API (PostgREST), que tem um pool próprio; a Vercel não acessa o banco; o `pg_cron` roda dentro dele. Produção tinha 5 conexões de cliente de um máximo de 60 (plano gratuito). No Supabase local, 300 leituras simultâneas usaram no máximo 11 conexões.

Faltavam prazos: transação esquecida aberta e sessão manual parada ficavam vivas para sempre. Nas Edge Functions, cada pedido criava um cliente admin novo, com um temporizador de renovação de sessão que nunca parava.

## Decisão

- **Continuar só com a Data API.** Nada de driver Postgres (`pg`, `postgres`, Prisma, Drizzle) nem `SUPABASE_DB_URL` na web, no app ou nas Edge Functions: criaria as conexões que hoje não existem e deixaria a RLS por nossa conta. Se um dia for inevitável, usar o pooler em modo transação (porta 6543), sem prepared statements e com uma conexão por instância, depois de uma nova ADR.
- **Prazos** (migration `20261223000000_prazos_de_conexao.sql`):

| Usuário | Transação aberta e parada | Sessão parada | Consulta | Espera por bloqueio |
|---|---|---|---|---|
| `authenticator` (Data API) | 30 s | sem prazo, de propósito | 8 s (já existia; `anon` 3 s) | 8 s (já existia) |
| `postgres` (manual, CLI, `pg_cron`) | 60 s | 30 min | 120 s (já existia) | sem prazo |

- **Sem prazo de sessão no `authenticator`:** o PostgREST mantém uma conexão de escuta parada por dias; derrubá-la só causaria reconexões.
- **Sem prazo no banco inteiro:** atingiria Storage, Realtime e monitoramento, que são da plataforma.
- **Edge Functions:** um cliente admin por instância (`adminClient()`), sem renovação de sessão. O cliente com o JWT da pessoa (`userClient(req)`) continua sendo **um por pedido**: reaproveitá-lo misturaria pessoas.

## Limites

O Supabase não deixa limitar conexões por usuário (`connection limit` é recusado em `postgres` e `authenticator`). O teto é o tamanho de cada pool, no painel do Supabase, e não vai por migration:

- **Data API:** configurações da Data API, tamanho do pool.
- **Pooler (Supavisor):** configurações do banco, "Connection pooling". O Evo não usa; manter o padrão. O Supabase recomenda não passar de 40% do máximo (24 de 60) em projeto que usa muito a Data API.
- **Auth:** configurações do Auth, conexões com o banco.

A soma dos pools precisa ficar abaixo de `max_connections` (60), com folga para Storage, monitoramento e acesso manual. Ao mudar de plano, rever os números.

## Como acompanhar

```sql
select usename, application_name, state, count(*), max(now() - state_change) as parada_ha
from pg_stat_activity
where backend_type = 'client backend'
group by 1, 2, 3
order by 4 desc;
```

Sinais de pool pequeno ou consulta lenta: erro `PGRST003` (504) na Data API. Primeiro procurar a consulta lenta; só depois aumentar o pool.

## Consequências

- Quem deixar o DBeaver ou o `psql` parado por 30 minutos precisa reconectar.
- Um sistema externo que fique ligado no banco com o usuário `postgres` será desconectado se parar por 30 minutos; ele deve ter usuário próprio.
- Os prazos valem para conexões novas. Teste: `prazos_de_conexao_test.sql`.
