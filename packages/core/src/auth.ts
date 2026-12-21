import { z } from 'zod';

const apenasDigitos = (v: string) => v.replace(/\D/g, '');

const emailRule = z
  .string()
  .trim()
  .min(1, 'Digite seu e-mail')
  .email('Esse e-mail parece incompleto. Confira o @ e o domínio')
  .transform((v) => v.toLowerCase());

const phoneRule = z
  .string()
  .refine((v) => apenasDigitos(v).length >= 10, 'Digite o telefone com DDD, ex.: (14) 99112-1573');

export const loginSchema = z.object({
  email: emailRule,
  password: z.string().min(6, 'A senha tem pelo menos 6 caracteres'),
  remember: z.boolean(),
});
export type LoginValues = z.input<typeof loginSchema>;

export const signupSchema = z.object({
  name: z.string().trim().min(3, 'Digite seu nome completo'),
  business: z.string().trim().min(2, 'Digite o nome do seu negócio'),
  email: emailRule,
  phone: phoneRule,
  password: z.string().min(8, 'Use pelo menos 8 caracteres'),
  terms: z.boolean().refine((v) => v, 'Aceite os termos para criar a conta'),
});
export type SignupValues = z.input<typeof signupSchema>;

/** Código de 6 dígitos do e-mail de confirmação; aceita colar com espaço ou traço (ex.: "123 456"). */
export const verifyCodeSchema = z.object({
  code: z
    .string()
    .transform(apenasDigitos)
    .refine((v) => v.length === 6, 'Digite os 6 números que enviamos por e-mail'),
});
export type VerifyCodeValues = z.input<typeof verifyCodeSchema>;

/** Segundos de espera entre um reenvio e outro do código (igual ao `max_frequency` do Supabase Auth). */
export const REENVIO_CODIGO_SEGUNDOS = 60;

export const resetRequestSchema = z.object({ email: emailRule });
export type ResetRequestValues = z.input<typeof resetRequestSchema>;

export const newPasswordSchema = z
  .object({
    password: z.string().min(8, 'Use pelo menos 8 caracteres'),
    confirm: z.string().min(1, 'Repita a senha nova'),
  })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: 'As senhas não são iguais',
  });
export type NewPasswordValues = z.input<typeof newPasswordSchema>;

/** Força da senha para o medidor da tela de cadastro (0 a 4). */
export function passwordStrength(p: string) {
  let s = 0;
  if (p.length >= 8) s++;
  if (p.length >= 12) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
  if (/\d/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p)) s++;
  const level = Math.min(4, s);
  const labels = ['Muito fraca', 'Fraca', 'Razoável', 'Boa', 'Forte'];
  return { level, label: labels[level] ?? labels[0] ?? '' };
}

/** Textos do captcha (Cloudflare Turnstile) usados na web e no app. */
export const MSG_CAPTCHA_OBRIGATORIO = 'Confirme que você não é um robô.';
export const MSG_CAPTCHA_FALHOU = 'Não foi possível verificar. Recarregue a página.';

/** Traduz erros do Supabase Auth para português claro, com o que fazer em seguida. */
export function mensagemErroAuth(
  erro: { message?: string; code?: string; status?: number } | null | undefined,
): string {
  const code = erro?.code ?? '';
  const msg = (erro?.message ?? '').toLowerCase();
  if (code === 'captcha_failed' || msg.includes('captcha')) {
    return MSG_CAPTCHA_FALHOU;
  }
  if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) {
    return 'E-mail ou senha incorretos. Confira e tente de novo, ou use “Esqueci a senha”.';
  }
  if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) {
    return 'Falta confirmar seu e-mail. Digite o código que enviamos ou toque no botão da mensagem.';
  }
  if (code === 'otp_expired' || msg.includes('expired')) {
    return 'Esse código ou link venceu ou já foi usado. Peça outro código.';
  }
  if (code === 'invalid_otp' || (msg.includes('invalid') && msg.includes('token'))) {
    return 'Código incorreto. Confira os 6 números do e-mail e tente de novo.';
  }
  if (code === 'user_already_exists' || msg.includes('already registered')) {
    return 'Esse e-mail já tem conta. Entre com ele ou use outro.';
  }
  if (code === 'weak_password' || msg.includes('password should')) {
    return 'Essa senha é fraca. Use pelo menos 8 caracteres, misturando letras e números.';
  }
  if (code === 'over_email_send_rate_limit' || msg.includes('only request this after')) {
    return 'Espere alguns segundos para pedir outro código.';
  }
  if (code === 'over_request_rate_limit' || erro?.status === 429) {
    return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.';
  }
  if (code === 'same_password' || msg.includes('different from the old password')) {
    return 'A senha nova precisa ser diferente da atual.';
  }
  if (msg.includes('fetch') || msg.includes('network')) {
    return 'Sem conexão no momento. Confira a internet e tente de novo.';
  }
  return 'Não deu certo agora. Tente de novo em instantes.';
}

/** Meu perfil (F4 T13): nome e WhatsApp de quem usa; o e-mail muda com confirmação por link. */
export const profileSchema = z.object({
  name: z.string().trim().min(3, 'Digite seu nome completo').max(80, 'Use até 80 caracteres'),
  email: emailRule,
  phone: z.string().refine((v) => !v || apenasDigitos(v).length >= 10, 'Digite o telefone com DDD, ex.: (14) 99112-1573'),
});
export type ProfileValues = z.input<typeof profileSchema>;

/** Troca de senha com a senha atual (confere antes de trocar). */
export const changePasswordSchema = z
  .object({
    current: z.string().min(1, 'Digite a senha atual'),
    password: z.string().min(8, 'Use pelo menos 8 caracteres'),
    confirm: z.string().min(1, 'Repita a senha nova'),
  })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'As senhas não são iguais' })
  .refine((v) => v.password !== v.current, { path: ['password'], message: 'A senha nova precisa ser diferente da atual.' });
export type ChangePasswordValues = z.input<typeof changePasswordSchema>;
