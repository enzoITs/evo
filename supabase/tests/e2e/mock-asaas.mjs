// Asaas de mentira para testar as Edge Functions de cobrança sem chave nem rede (supabase/tests/e2e/README.md).
// Guarda cobranças e assinaturas na memória e deixa o teste mudar o estado em /__set/:id/:status.
import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 4010);
const db = { customers: {}, subscriptions: {}, payments: {}, log: [] };
let seq = 0;
const run = Math.random().toString(36).slice(2, 7);
const next = (p) => `${p}_${run}${String(++seq).padStart(4, '0')}`;
const hoje = () => new Date().toISOString().slice(0, 10);

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
const erro = (res, status, description) =>
  send(res, status, { errors: [{ code: 'invalid_action', description }] });

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString();
  const body = raw ? JSON.parse(raw) : {};
  const [, v3, a, b, c] = url.pathname.split('/');
  db.log.push({
    method: req.method,
    path: url.pathname,
    body: JSON.parse(JSON.stringify(body).replace(/"number":"\d+"/, '"number":"[omitido]"')),
  });

  if (url.pathname === '/__log') return send(res, 200, db.log);
  if (url.pathname === '/__state') return send(res, 200, db);
  if (v3 === '__set') {
    const p = db.payments[a];
    if (!p) return send(res, 404, {});
    p.status = b;
    if (['RECEIVED', 'CONFIRMED'].includes(b)) p.paymentDate = hoje();
    return send(res, 200, p);
  }
  if (req.headers.access_token !== 'chave-de-teste')
    return send(res, 401, { errors: [{ description: 'Chave inválida' }] });
  if (v3 !== 'v3') return send(res, 404, {});

  if (a === 'customers') {
    if (req.method === 'GET')
      return send(res, 200, {
        data: Object.values(db.customers).filter(
          (x) => x.externalReference === url.searchParams.get('externalReference'),
        ),
      });
    if (b) {
      if (!db.customers[b]) return erro(res, 404, 'Cliente não encontrado.');
      Object.assign(db.customers[b], body);
      return send(res, 200, db.customers[b]);
    }
    if (!body.name || !body.cpfCnpj) return erro(res, 400, 'Informe o nome e o CPF ou CNPJ.');
    const id = next('cus');
    db.customers[id] = { id, ...body };
    return send(res, 200, db.customers[id]);
  }
  if (a === 'subscriptions') {
    if (req.method === 'POST' && !b) {
      if (!db.customers[body.customer]) return erro(res, 400, 'Cliente inválido.');
      if (body.creditCard?.number === '5184019740373151')
        return erro(res, 400, 'Transação não autorizada. Cartão recusado.');
      if (!body.remoteIp || !body.creditCardHolderInfo)
        return erro(res, 400, 'Dados do cartão incompletos.');
      const id = next('sub');
      db.subscriptions[id] = {
        id,
        customer: body.customer,
        status: 'ACTIVE',
        value: body.value,
        cycle: body.cycle,
        externalReference: body.externalReference,
        billingType: body.billingType,
        nextDueDate: body.nextDueDate,
      };
      const pid = next('pay');
      const imediato = body.nextDueDate <= hoje();
      db.payments[pid] = {
        id: pid,
        customer: body.customer,
        subscription: id,
        value: body.value,
        billingType: 'CREDIT_CARD',
        dueDate: body.nextDueDate,
        status: imediato ? 'CONFIRMED' : 'PENDING',
        invoiceUrl: `https://sandbox.asaas.com/i/${pid}`,
        ...(imediato ? { confirmedDate: hoje() } : {}),
      };
      return send(res, 200, db.subscriptions[id]);
    }
    const s = db.subscriptions[b];
    if (!s) return erro(res, 404, 'Assinatura não encontrada.');
    if (c === 'payments')
      return send(res, 200, {
        data: Object.values(db.payments).filter((p) => p.subscription === b),
      });
    if (req.method === 'GET') return send(res, 200, s);
    if (req.method === 'PUT') {
      Object.assign(s, body);
      if (body.updatePendingPayments)
        for (const p of Object.values(db.payments))
          if (p.subscription === b && p.status === 'PENDING') p.value = body.value;
      return send(res, 200, s);
    }
    if (req.method === 'DELETE') {
      delete db.subscriptions[b];
      for (const p of Object.values(db.payments))
        if (p.subscription === b && ['PENDING', 'OVERDUE'].includes(p.status))
          delete db.payments[p.id];
      return send(res, 200, { deleted: true, id: b });
    }
  }
  if (a === 'payments') {
    if (req.method === 'POST') {
      if (!db.customers[body.customer]) return erro(res, 400, 'Cliente inválido.');
      const id = next('pay');
      db.payments[id] = {
        id,
        customer: body.customer,
        value: body.value,
        billingType: body.billingType,
        dueDate: body.dueDate,
        status: 'PENDING',
        description: body.description,
        externalReference: body.externalReference,
        invoiceUrl: `https://sandbox.asaas.com/i/${id}`,
      };
      return send(res, 200, db.payments[id]);
    }
    const p = db.payments[b];
    if (!p) return erro(res, 404, 'Cobrança não encontrada.');
    if (req.method === 'GET') return send(res, 200, p);
    if (req.method === 'PUT') {
      Object.assign(p, body);
      if (p.status === 'OVERDUE') p.status = 'PENDING';
      return send(res, 200, p);
    }
    if (req.method === 'DELETE') {
      delete db.payments[b];
      return send(res, 200, { deleted: true, id: b });
    }
  }
  return send(res, 404, {});
}).listen(port, () => console.log(`Asaas de mentira em http://localhost:${port}`));
