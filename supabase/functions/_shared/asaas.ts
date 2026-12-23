// Asaas (ADR 0027): a conta é do próprio cliente; a chave só é lida aqui, no servidor, com o service_role.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AsaasEnv = 'sandbox' | 'production';

const BASE: Record<AsaasEnv, string> = {
  sandbox: 'https://api-sandbox.asaas.com/v3',
  production: 'https://api.asaas.com/v3',
};

/** Só para testes locais: com ASAAS_ENV=sandbox, ASAAS_TEST_BASE_URL pode apontar para um Asaas de mentira na própria máquina. */
function baseUrl(env: AsaasEnv): string {
  const teste = Deno.env.get('ASAAS_TEST_BASE_URL');
  if (teste && env === 'sandbox') {
    const host = new URL(teste).hostname;
    if (['localhost', '127.0.0.1', 'host.docker.internal'].includes(host)) return teste;
  }
  return BASE[env];
}

export class AsaasError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Chamada à API do Asaas com a chave da empresa. Erros viram mensagem em português. */
export async function asaas<T>(env: AsaasEnv, key: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(`${baseUrl(env)}${path}`, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'Evo ERP', access_token: key },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    // O Asaas recomenda 60 s no mínimo; sem limite, uma chamada travada seguraria a função inteira.
    signal: AbortSignal.timeout(60_000),
  });
  const texto = await r.text();
  let corpo: unknown = null;
  try {
    corpo = texto ? JSON.parse(texto) : null;
  } catch {
    corpo = null;
  }
  if (!r.ok) {
    if (r.status === 401) throw new AsaasError('O Asaas recusou a chave. Confira se copiou a chave inteira e o ambiente (teste ou produção).', 401);
    const erros = (corpo as { errors?: { description?: string }[] } | null)?.errors;
    const msg = erros?.map((e) => e.description).filter(Boolean).join(' ') || `O Asaas respondeu com erro (${r.status}).`;
    throw new AsaasError(msg, r.status);
  }
  return corpo as T;
}

/** No servidor não há sessão para guardar nem renovar; o padrão da biblioteca deixaria um temporizador vivo por cliente. */
const AUTH = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };

/** Cliente com o JWT de quem chamou (as regras do banco valem para a pessoa). Um por pedido: nunca reaproveitar entre pessoas. */
export function userClient(req: Request): SupabaseClient | null {
  const authorization = req.headers.get('Authorization');
  if (!authorization) return null;
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization } },
    auth: AUTH,
  });
}

let admin: SupabaseClient | undefined;

/**
 * service_role: só aqui no servidor, nunca vai para o navegador nem para o app.
 * Um só por instância da função (ADR 0040). Não carrega dados de ninguém; não faça login (`auth.signIn*`) com ele.
 */
export function adminClient(): SupabaseClient {
  admin ??= createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: AUTH });
  return admin;
}

/** Erro do banco (RPC) → resposta HTTP com a mensagem já em português. */
export function dbError(e: { code?: string; message: string }) {
  const status = e.code === '42501' ? 403 : e.code === '53400' ? 402 : e.code === '55000' ? 409 : e.code === '23505' ? 409 : 400;
  return json({ error: e.message, code: e.code }, status);
}

export async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = await req.json();
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function getSecret(company: string): Promise<{ environment: AsaasEnv; api_key: string; webhook_ref: string | null } | null> {
  const { data, error } = await adminClient().rpc('gateway_secret', { p_company: company });
  if (error) throw error;
  const row = (data as { environment: AsaasEnv; api_key: string; webhook_ref: string | null }[] | null)?.[0];
  return row ?? null;
}
