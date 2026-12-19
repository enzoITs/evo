export interface AuthLink {
  accessToken: string | null;
  refreshToken: string | null;
  /** Código do link de confirmação de e-mail (`/confirmar?token_hash=…&type=signup`). */
  tokenHash: string | null;
  /** "recovery" no link de "Esqueci a senha"; "signup" no de confirmação de e-mail. */
  type: string | null;
  /** Texto de erro devolvido pelo Supabase (link vencido, por exemplo). */
  error: string | null;
}

/**
 * Lê os dados de autenticação que o Supabase põe no link do e-mail (no trecho depois de # ou ?).
 * Devolve null se a URL não trouxer nada de autenticação.
 */
export function parseAuthLink(url: string): AuthLink | null {
  const [semFragmento, fragmento = ''] = url.split('#');
  const consulta = semFragmento?.split('?')[1] ?? '';
  const params = new URLSearchParams(fragmento || consulta);
  if (fragmento && consulta) {
    // tokens vêm no fragmento; erros às vezes na consulta
    new URLSearchParams(consulta).forEach((v, k) => {
      if (!params.has(k)) params.set(k, v);
    });
  }
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  const tokenHash = params.get('token_hash');
  const error = params.get('error_description') ?? params.get('error');
  if (!accessToken && !refreshToken && !tokenHash && !error) return null;
  return { accessToken, refreshToken, tokenHash, type: params.get('type'), error };
}
