// Webhook do Asaas para a assinatura do Evo (ADR 0039). Sem JWT: vale o header asaas-access-token = ASAAS_WEBHOOK_TOKEN.
// 1) confere o token  2) grava o evento (id único = idempotência)  3) lê o estado ATUAL no Asaas e aplica  4) responde 200.
// Se algo falhar depois de gravar, responde 500: o Asaas tenta de novo e o evento (status 'failed') é reprocessado.
import { adminClient, json } from './asaas.ts';
import { ensureNextManual, platformAsaas, syncPayment } from './billing.ts';
import { AsaasError } from './asaas.ts';
import {
  classifyEvent,
  eventKey,
  sanitizeEvent,
  timingSafeEqual,
  toDbSubscription,
} from './billing-utils.ts';

const MAX_BYTES = 256 * 1024;

export async function handleBillingWebhook(req: Request): Promise<Response> {
  const esperado = Deno.env.get('ASAAS_WEBHOOK_TOKEN') ?? '';
  if (!esperado) {
    console.error('billing-webhook: ASAAS_WEBHOOK_TOKEN não configurado');
    return json({ error: 'Webhook não configurado.' }, 503);
  }
  const token = req.headers.get('asaas-access-token') ?? '';
  if (!token || !timingSafeEqual(token, esperado)) return json({ error: 'Não autorizado.' }, 401);

  const texto = await req.text();
  if (texto.length > MAX_BYTES) return json({ error: 'Pedido grande demais.' }, 413);
  let corpo: Record<string, unknown>;
  try {
    corpo = JSON.parse(texto) as Record<string, unknown>;
  } catch {
    return json({ error: 'Pedido inválido.' }, 400);
  }
  const evento = typeof corpo.event === 'string' ? corpo.event : '';
  const tipo = classifyEvent(evento);
  // Avisos que não mexem no dinheiro (link visto, split...) não precisam nem ser guardados.
  if (tipo === 'ignore') return json({ ok: true, result: 'ignored' });

  const pay = (corpo.payment ?? null) as { id?: string } | null;
  const sub = (corpo.subscription ?? null) as { id?: string } | string | null;
  const recurso =
    tipo === 'payment' ? pay?.id : typeof sub === 'object' && sub ? sub.id : undefined;
  if (!recurso || typeof recurso !== 'string') return json({ ok: true, result: 'ignored' });

  const admin = adminClient();
  const chave = await eventKey(corpo);
  // Persistir ANTES de responder: se cair daqui para a frente, o aviso fica registrado e o Asaas reenvia.
  const { data: estado, error: erroReg } = await admin.rpc('billing_event_register', {
    p_event_id: chave,
    p_event: evento,
    p_resource: recurso,
    p_payload: sanitizeEvent(corpo),
  });
  if (erroReg) {
    console.error('billing-webhook: não gravou o evento', erroReg.code);
    return json({ error: 'Falha ao registrar.' }, 500);
  }
  if (estado === 'done') return json({ ok: true, duplicate: true });

  try {
    let company: string | null = null;
    let resultado = 'ignored';
    if (tipo === 'payment') {
      const r = await syncPayment(admin, recurso, evento);
      company = r.company_id ?? null;
      resultado = r.result;
      if (
        r.result === 'applied' &&
        r.kind === 'manual' &&
        (r.status === 'confirmed' || r.status === 'received') &&
        company
      ) {
        await ensureNextManual(company, admin);
      }
    } else {
      let fresh: unknown = null;
      let apagada = evento === 'SUBSCRIPTION_DELETED';
      try {
        fresh = await platformAsaas(`/subscriptions/${encodeURIComponent(recurso)}`);
      } catch (e) {
        if (!(e instanceof AsaasError && e.status === 404)) throw e;
        apagada = true;
      }
      const dados = toDbSubscription(fresh ?? { id: recurso }, apagada) ?? {
        id: recurso,
        deleted: apagada,
      };
      if (!fresh && typeof sub === 'object' && sub)
        (dados as Record<string, unknown>).customer = (sub as { customer?: string }).customer;
      const { data, error } = await admin.rpc('billing_apply_subscription', {
        p: dados,
        p_event: evento,
      });
      if (error) throw error;
      company = (data as { company_id?: string }).company_id ?? null;
      resultado = (data as { result: string }).result;
    }
    const desconhecido = ['unknown', 'unknown_status', 'invalid'].includes(resultado);
    await admin.rpc('billing_event_finish', {
      p_event_id: chave,
      p_status:
        desconhecido || resultado === 'mismatch' || resultado === 'duplicate_period'
          ? 'ignored'
          : 'processed',
      p_company: company,
      p_error:
        desconhecido || resultado === 'mismatch' || resultado === 'duplicate_period'
          ? resultado
          : null,
    });
    return json({ ok: true, result: resultado });
  } catch (e) {
    const code =
      (e as { code?: string }).code ?? (e instanceof AsaasError ? `asaas_${e.status}` : 'erro');
    console.error('billing-webhook: falha ao processar', evento, code);
    await admin.rpc('billing_event_finish', {
      p_event_id: chave,
      p_status: 'failed',
      p_company: null,
      p_error: `falha: ${code}`,
    });
    // 500 faz o Asaas reenviar; o evento já está guardado.
    return json({ error: 'Falha ao processar.' }, 500);
  }
}
