// Batería de pruebas del webhook de la pasarela de pago.
// Levanta el servidor con PAYMENT_WEBHOOK_SECRET y comprueba que un pedido con
// tarjeta queda pendiente hasta que la pasarela notifica el cobro con una firma
// HMAC-SHA256 válida, y que la reserva de stock se libera al confirmarse.
//
//   node docs/auditoria/pruebas-pasarela.mjs
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const PORT = Number(process.env.TEST_PORT || 3102);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = path.join(os.tmpdir(), `nuvora-prueba-pasarela-${process.pid}`);
const SECRET = 'secreto-de-prueba-123';

let ok = 0;
let fail = 0;
const check = (name, condition, detail = '') => {
  if (condition) {
    ok++;
    console.log('OK  ', name, detail);
  } else {
    fail++;
    console.log('FAIL', name, detail);
  }
};

const get = async (route, opts = {}) => {
  const res = await fetch(BASE + route, opts);
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
};
const post = async (route, body, opts = {}) => {
  const { headers: extra, ...rest } = opts;
  const res = await fetch(BASE + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE, ...(extra || {}) },
    body: JSON.stringify(body),
    ...rest,
  });
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
};
const sign = (raw) => `sha256=${crypto.createHmac('sha256', SECRET).update(raw).digest('hex')}`;

fs.rmSync(DATA_DIR, { recursive: true, force: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const server = spawn(process.execPath, ['server.js'], {
  cwd: ROOT,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    DEMO_MODE: '0',
    PORT: String(PORT),
    DATA_DIR,
    ADMIN_PASSWORD: 'ClaveSegura2026!',
    PAYMENT_WEBHOOK_SECRET: SECRET,
    PAYMENT_PROVIDER: 'pasarela-demo',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (chunk) => { serverLog += chunk; });
server.stderr.on('data', (chunk) => { serverLog += chunk; });

async function waitForServer(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(BASE + '/api/config');
      if (res.ok) return true;
    } catch {
      /* aún no responde */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

function cleanup() {
  try { server.kill(); } catch { /* ignore */ }
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
}

try {
  const ready = await waitForServer();
  if (!ready) {
    console.error('El servidor no arrancó. Salida:\n' + serverLog);
    process.exit(1);
  }

  const cfg = await get('/api/config');
  check('pasarela detectada en config', cfg.body?.payments?.provider === 'pasarela-demo', JSON.stringify(cfg.body?.payments));
  check('tarjeta disponible con pasarela', cfg.body?.payments?.cardAvailable === true);
  check('no está en modo simulación', cfg.body?.payments?.simulated === false);

  const prods = await get('/api/products?limit=2');
  const item = prods.body.items[0];

  const order = await post('/api/orders', {
    items: [{ id: item.id, qty: 1 }],
    customer: { name: 'Cliente Hook', email: 'hook@example.com', phone: '5551234567', address: 'Calle 1 #2-3', city: 'Demo' },
    payment: { method: 'card', card: { number: '4111111111111111', holder: 'ANA PRUEBA', expiry: '12/30', cvv: '123' } },
  });
  check('pedido con tarjeta aceptado con pasarela -> 200', order.status === 200, String(order.status));
  check('pedido con tarjeta queda pendiente del webhook', order.body?.order?.paymentStatus === 'pendiente', String(order.body?.order?.paymentStatus));
  check('pedido con tarjeta queda en estado pendiente', order.body?.order?.status === 'pendiente', String(order.body?.order?.status));
  check('pedido con tarjeta reserva stock', !!order.body?.order?.expiresAt);
  const code = order.body?.order?.code;

  const bad = await fetch(BASE + '/api/payments/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Payment-Signature': 'sha256=' + 'a'.repeat(64) },
    body: JSON.stringify({ orderCode: code, status: 'paid' }),
  });
  check('webhook con firma inválida -> 401', bad.status === 401, String(bad.status));

  const raw = JSON.stringify({ orderCode: code, status: 'paid', transactionId: 'tx_1' });
  const good = await fetch(BASE + '/api/payments/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Payment-Signature': sign(raw) },
    body: raw,
  });
  check('webhook con firma válida -> 200', good.status === 200, String(good.status));

  const after = await get('/api/orders/' + code);
  check('pedido pasa a pagado tras el webhook', after.body?.order?.paymentStatus === 'pagado', String(after.body?.order?.paymentStatus));
  check('pedido pasa a preparando tras el webhook', after.body?.order?.status === 'preparando', String(after.body?.order?.status));
  check('la reserva se libera al cobrar', after.body?.order?.expiresAt === null, String(after.body?.order?.expiresAt));
} finally {
  cleanup();
}

console.log(`\nWebhook de pasarela: ${ok} OK, ${fail} fallos`);
process.exit(fail ? 1 : 0);
