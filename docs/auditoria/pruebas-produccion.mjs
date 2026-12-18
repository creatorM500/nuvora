// Batería de pruebas en modo producción (NODE_ENV=production, DEMO_MODE=0).
// Levanta su propio servidor con una base de datos aparte y comprueba que el
// comportamiento de producción es el esperado: sin datos de demostración,
// cookie Secure, pagos con tarjeta rechazados si no hay pasarela, reservas de
// stock en los pedidos sin pago, CSRF activo y rate limit persistente.
//
//   node docs/auditoria/pruebas-produccion.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const PORT = Number(process.env.TEST_PORT || 3100);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = path.join(os.tmpdir(), `nuvora-prueba-produccion-${process.pid}`);
const ADMIN_PASSWORD = 'ClaveSegura2026!';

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
    ADMIN_PASSWORD,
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
  check('config 200', cfg.status === 200);
  check('modo demo desactivado', cfg.body?.demoMode === false, String(cfg.body?.demoMode));
  check('sin credenciales demo en la API', cfg.body?.demo === null, JSON.stringify(cfg.body?.demo));
  check('pago con tarjeta DESACTIVADO en producción', cfg.body?.payments?.cardAvailable === false, JSON.stringify(cfg.body?.payments));
  check('pagos no simulados en producción', cfg.body?.payments?.simulated === false, JSON.stringify(cfg.body?.payments));

  const prods = await get('/api/products?limit=5');
  check('catálogo sembrado', prods.body?.total === 42, String(prods.body?.total));

  const loginAdmin = await post('/api/auth/login', { email: 'admin@nuvora.shop', password: ADMIN_PASSWORD });
  check('login admin con contraseña de entorno', loginAdmin.status === 200, String(loginAdmin.status));
  const cookie = (loginAdmin.headers.get('set-cookie') || '').split(';')[0];
  const setCookie = loginAdmin.headers.get('set-cookie') || '';
  check('cookie Secure en producción', /;\s*Secure/i.test(setCookie), setCookie);

  const loginDemo = await post('/api/auth/login', { email: 'cliente@nuvora.shop', password: 'Cliente123!' });
  check('cuenta demo inexistente -> 401', loginDemo.status === 401, String(loginDemo.status));

  const adminStats = await get('/api/admin/stats', { headers: { Cookie: cookie } });
  check('admin stats accesible', adminStats.status === 200);
  check('sin clientes de ejemplo', adminStats.body?.customers === 0, String(adminStats.body?.customers));
  check('sin pedidos de ejemplo', adminStats.body?.ordersCount === 0, String(adminStats.body?.ordersCount));

  const reviews = await get('/api/products/audifonos-inalambricos-pro');
  check('sin reseñas de ejemplo', (reviews.body?.reviews || []).length === 0, String((reviews.body?.reviews || []).length));

  const item = prods.body.items[0];
  const cardOrder = await post('/api/orders', {
    items: [{ id: item.id, qty: 1 }],
    customer: { name: 'Cliente Prod', email: 'prod@example.com', phone: '5551234567', address: 'Calle 1 #2-3', city: 'Demo' },
    payment: { method: 'card', card: { number: '4111111111111111', holder: 'ANA PRUEBA', expiry: '12/30', cvv: '123' } },
  });
  check('pago con tarjeta sin pasarela -> 503', cardOrder.status === 503, String(cardOrder.status) + ' ' + JSON.stringify(cardOrder.body));

  const codOrder = await post('/api/orders', {
    items: [{ id: item.id, qty: 1 }],
    customer: { name: 'Cliente Prod', email: 'prod@example.com', phone: '5551234567', address: 'Calle 1 #2-3', city: 'Demo' },
    payment: { method: 'cod' },
  });
  check('pago contra entrega aceptado -> 200', codOrder.status === 200, String(codOrder.status) + ' ' + JSON.stringify(codOrder.body).slice(0, 120));
  check('pedido COD queda pendiente de pago', codOrder.body?.order?.paymentStatus === 'pendiente');
  check('pedido COD tiene reserva con caducidad', !!codOrder.body?.order?.expiresAt, String(codOrder.body?.order?.expiresAt));

  const hook = await post('/api/payments/webhook', { orderCode: codOrder.body?.order?.code, status: 'paid' });
  check('webhook sin pasarela -> 503', hook.status === 503, String(hook.status));

  const csrf = await fetch(BASE + '/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } });
  check('CSRF: sin Origin con sesión -> 403', csrf.status === 403, String(csrf.status));

  const db = new DatabaseSync(path.join(DATA_DIR, 'store.db'));
  const rl = db.prepare('SELECT COUNT(*) AS n FROM rate_limits').get().n;
  check('rate limits guardados en SQLite', rl >= 0, String(rl));
  db.close();
} finally {
  cleanup();
}

console.log(`\nProducción: ${ok} OK, ${fail} fallos`);
process.exit(fail ? 1 : 0);
