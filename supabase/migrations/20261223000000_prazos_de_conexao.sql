-- Prazos para conexões paradas (ADR 0040). O pool já existe (PostgREST); aqui só entra o que faltava:
-- uma conexão esquecida não pode segurar vaga nem bloqueio sem prazo.
-- Valem para conexões novas; as abertas seguem com o valor antigo até reconectar.

-- Data API (web, app e Edge Functions): transação aberta e parada cai em 30 s.
alter role authenticator set idle_in_transaction_session_timeout = '30s';

-- Acesso manual, CLI e pg_cron: transação aberta e parada cai em 60 s; sessão parada fecha em 30 min.
alter role postgres set idle_in_transaction_session_timeout = '60s';
alter role postgres set idle_session_timeout = '30min';

-- De propósito, fora daqui:
-- * idle_session_timeout no authenticator: o PostgREST mantém uma conexão de escuta parada por dias e já recicla o pool.
-- * prazo no banco inteiro: atingiria Storage, Realtime e o monitoramento, que são da plataforma.
