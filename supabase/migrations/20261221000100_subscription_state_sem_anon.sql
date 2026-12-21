-- Segurança do login (plano T8): subscription_state(uuid) devolvia a situação da assinatura de qualquer empresa
-- a quem só tinha a chave pública (anon), bastando saber o UUID. Só quem entrou (authenticated, usada nas
-- políticas e nas telas) e o servidor precisam dela. As funções security definer que a chamam rodam como dono.
-- O revoke é de PUBLIC também: o padrão do Postgres dá execute a PUBLIC, e anon herda dele.
revoke execute on function public.subscription_state(uuid) from public, anon;
grant execute on function public.subscription_state(uuid) to authenticated, service_role;
