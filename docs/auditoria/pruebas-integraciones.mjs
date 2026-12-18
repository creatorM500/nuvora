// Batería de pruebas de integraciones: Stripe Checkout + webhook firmado y correo transaccional (Resend).
// Levanta dos servidores HTTP falsos locales (Stripe y Resend) y el servidor real de la tienda
// apuntando a ellos con STRIPE_API_BASE y RESEND_API_BASE. Comprueba:
//  · creación de la sesión de Checkout (form-encoded, URLs de retorno con token),
//  · rollback completo del pedido si Stripe falla al crear la sesión,
//  · webhook de Stripe firmado (firma inválida/caducada, pago, fallo, expiración, reembolso, idempotencia),
//  · expiración de la sesión en Stripe al cancelar desde el panel,
//  · correos reales (plantillas → Resend), registro email_log, correo de prueba, rebote y timeout,
//  · endpoints admin de Integraciones y su protección (sesión, CSRF, rate limit).
//
//   node docs/auditoria/pruebas-integraciones.mjs
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const PORT = Number(process.env.TEST_PORT || 3104);
const STRIPE_PORT = Number(process.env.TEST_STRIPE_PORT || 3194);
const RESEND_PORT = Number(process.env.TEST_RESEND_PORT || 3195);
const BASE = `http://127.0.0.1:${PORT}`;
const FAKE_STRIPE = `http://127.0.0.1:${STRIPE_PORT}`;
const FAKE_RESEND = `http://127.0.0.1:${RESEND_PORT}`;
const PUBLIC_URL = BASE;
const DATA_DIR = path.join(os.tmpdir(), `nuvora-prueba-integraciones-${process.pid}`);
const STRIPE_SECRET = 'sk_test_integraciones_fake';
const STRIPE_WHSEC = 'whsec_prueba_integraciones_123';
const RESEND_KEY = 're_test_integraciones_fake';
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
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitUntil(fn, timeoutMs = 2000, stepMs = 40) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return true;
    await sleep(stepMs);
  }
  return !!fn();
}

// ── Servidores falsos ──────────────────────────────────────────────────────
// Stripe falso: POST /v1/checkout/sessions y POST /v1/checkout/sessions/:id/expire.
const stripeState = { sessions: [], expires: [], counter: 0, authFails: 0 };
const stripeServer = http.createServer((req, res) => {
  req.on('error', () => {});
  res.on('error', () => {});
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    const send = (status, obj) => {
      if (res.writableEnded) return;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    if ((req.headers.authorization || '') !== `Bearer ${STRIPE_SECRET}`) {
      stripeState.authFails += 1;
      return send(401, { error: { message: 'Invalid API Key', code: 'api_key_invalid' } });
    }
    if (req.method === 'POST' && req.url === '/v1/checkout/sessions') {
      const params = Object.fromEntries(new URLSearchParams(raw));
      stripeState.counter += 1;
      const record = { params, at: Date.now(), id: `cs_test_int_${stripeState.counter}` };
      stripeState.sessions.push(record);
      if (params.customer_email === 'rechazo@example.com') {
        return send(500, { error: { message: 'Fallo simulado de Stripe', code: 'api_error' } });
      }
      return send(200, {
        id: record.id,
        url: `https://checkout.stripe.test/c/pay/${record.id}`,
        status: 'open',
        expires_at: Number(params.expires_at) || 0,
      });
    }
    const expireMatch = /^\/v1\/checkout\/sessions\/([^/]+)\/expire$/.exec(req.url || '');
    if (req.method === 'POST' && expireMatch) {
      const id = decodeURIComponent(expireMatch[1]);
      stripeState.expires.push({ id, at: Date.now() });
      return send(200, { id, status: 'expired' });
    }
    return send(404, { error: { message: 'Not found' } });
  });
});

// Resend falso: POST /emails. Los destinatarios con «rebote@» devuelven 422 y los «timeout@»
// tardan más que MAIL_TIMEOUT_MS (1000 ms) para probar los fallos de envío.
const resendState = { mails: [], counter: 0, authFails: 0 };
const resendServer = http.createServer((req, res) => {
  req.on('error', () => {});
  res.on('error', () => {});
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    const send = (status, obj) => {
      if (res.writableEnded) return;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    if (req.method !== 'POST' || req.url !== '/emails') return send(404, { message: 'Not found' });
    if ((req.headers.authorization || '') !== `Bearer ${RESEND_KEY}`) {
      resendState.authFails += 1;
      return send(401, { message: 'API key is invalid' });
    }
    let payload = {};
    try {
      payload = JSON.parse(raw);
    } catch {
      /* payload inválido */
    }
    const to = Array.isArray(payload.to) ? String(payload.to[0] || '') : String(payload.to || '');
    resendState.counter += 1;
    const record = {
      id: `re_test_${resendState.counter}`,
      to,
      from: payload.from || '',
      subject: payload.subject || '',
      text: payload.text || '',
      html: payload.html || '',
      replyTo: payload.reply_to || '',
      at: Date.now(),
    };
    if (to.includes('rebote@')) return send(422, { message: 'The recipient address is invalid', name: 'validation_error' });
    if (to.includes('timeout@')) {
      const timer = setTimeout(() => {
        resendState.mails.push(record);
        send(200, { id: record.id });
      }, 1700);
      res.on('close', () => clearTimeout(timer));
      return;
    }
    resendState.mails.push(record);
    return send(200, { id: record.id });
  });
});

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
}

// ── Utilidades HTTP contra la tienda ──
const reqJson = async (method, route, body, opts = {}) => {
  const { headers: extra, ...rest } = opts;
  const hasBody = body !== undefined;
  const res = await fetch(BASE + route, {
    method,
    headers: {
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      Origin: BASE,
      ...(extra || {}),
    },
    body: hasBody ? JSON.stringify(body) : undefined,
    ...rest,
  });
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
};
const get = (route, opts = {}) => reqJson('GET', route, undefined, opts);
const post = (route, body, opts = {}) => reqJson('POST', route, body, opts);

async function stripeHook(event, { secret = STRIPE_WHSEC, ts = Math.floor(Date.now() / 1000), header } = {}) {
  const raw = JSON.stringify(event);
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.${raw}`).digest('hex');
  const res = await fetch(`${BASE}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Stripe-Signature': header ?? `t=${ts},v1=${sig}` },
    body: raw,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const stripeEvent = (id, type, object) => ({ id, type, data: { object } });

const mailsTo = (to) => resendState.mails.filter((m) => m.to === to);
const lastMailTo = (to) => {
  const list = mailsTo(to);
  return list[list.length - 1] || null;
};
const customerFor = (email, name = 'Cliente Integración') => ({
  name,
  email,
  phone: '5551234567',
  address: 'Calle Prueba 123',
  city: 'Ciudad Demo',
  region: 'Demo',
  postalCode: '12345',
});

// ── Arranque ───────────────────────────────────────────────────────────────
fs.rmSync(DATA_DIR, { recursive: true, force: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

let server = null;
let serverLog = '';
function cleanup() {
  try {
    server?.kill();
  } catch {
    /* ignore */
  }
  try {
    stripeServer.closeAllConnections?.();
    stripeServer.close();
  } catch {
    /* ignore */
  }
  try {
    resendServer.closeAllConnections?.();
    resendServer.close();
  } catch {
    /* ignore */
  }
  try {
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

async function waitForServer(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(BASE + '/api/config');
      if (res.ok) return true;
    } catch {
      /* aún no responde */
    }
    await sleep(250);
  }
  return false;
}

try {
  await listen(stripeServer, STRIPE_PORT);
  await listen(resendServer, RESEND_PORT);

  server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      DEMO_MODE: '0',
      PORT: String(PORT),
      DATA_DIR,
      ADMIN_PASSWORD,
      PUBLIC_URL,
      STRIPE_SECRET_KEY: STRIPE_SECRET,
      STRIPE_WEBHOOK_SECRET: STRIPE_WHSEC,
      STRIPE_API_BASE: FAKE_STRIPE,
      STRIPE_SESSION_MINUTES: '30',
      STRIPE_WEBHOOK_TOLERANCE_SECONDS: '300',
      PAYMENT_WEBHOOK_SECRET: '',
      SIMULATE_PAYMENTS: '',
      REQUIRE_EMAIL_VERIFICATION: '',
      RESEND_API_KEY: RESEND_KEY,
      RESEND_API_BASE: FAKE_RESEND,
      MAIL_FROM: 'Nuvora <no-reply@nuvora.test>',
      MAIL_REPLY_TO: 'soporte@nuvora.test',
      MAIL_TIMEOUT_MS: '1000',
      ORDER_NOTIFY_EMAIL: 'avisos@nuvora.test',
      BANK_NAME: 'Banco Integración',
      BANK_HOLDER: 'Nuvora Store S.A.',
      BANK_ACCOUNT: '1234 5678 9012 3456',
      BANK_CLABE: '012345678901234567',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => {
    serverLog += chunk;
  });
  server.stderr.on('data', (chunk) => {
    serverLog += chunk;
  });

  const ready = await waitForServer();
  if (!ready) {
    console.error('El servidor no arrancó. Salida:\n' + serverLog);
    process.exit(1);
  }

  // ── 1. Configuración pública y arranque ──
  const cfg = await get('/api/config');
  check(
    'config: Stripe Checkout activo (pago alojado)',
    cfg.body?.payments?.hostedCheckout === true && cfg.body?.payments?.provider === 'stripe' && cfg.body?.payments?.cardAvailable === true,
    JSON.stringify(cfg.body?.payments)
  );
  check('config: sin pagos simulados en producción', cfg.body?.payments?.simulated === false);
  check(
    'config: datos bancarios públicos personalizados',
    cfg.body?.payments?.bankTransfer?.bank === 'Banco Integración' &&
      cfg.body?.payments?.bankTransfer?.clabe === '012345678901234567'
  );
  check(
    'log de arranque: Stripe, correo y webhook',
    serverLog.includes('Pagos con tarjeta: Stripe Checkout') &&
      serverLog.includes('Correo transaccional habilitado (resend)') &&
      serverLog.includes(`Webhook de pagos: POST ${PUBLIC_URL}/api/payments/webhook`),
    serverLog.split('\n').filter((l) => l.includes('Stripe') || l.includes('Correo') || l.includes('Webhook')).join(' | ').slice(0, 300)
  );

  // ── 2. Correos de cuenta (plantillas + registro) ──
  const reg = await post('/api/auth/register', {
    name: 'Ana <b>Prueba</b>',
    email: 'ana@example.com',
    password: 'ClaveAna123!',
  });
  check('registro de cuenta -> 200', reg.status === 200 && reg.body?.user?.email === 'ana@example.com', `status ${reg.status}`);
  const welcomeMail = lastMailTo('ana@example.com');
  check(
    'registro: correo de bienvenida real vía Resend',
    welcomeMail?.subject === '¡Te damos la bienvenida a Nuvora, Ana <b>Prueba</b>!',
    welcomeMail?.subject
  );
  check(
    'correo de bienvenida: remitente y responder-a configurados',
    welcomeMail?.from === 'Nuvora <no-reply@nuvora.test>' && welcomeMail?.replyTo === 'soporte@nuvora.test',
    `${welcomeMail?.from} / ${welcomeMail?.replyTo}`
  );
  check(
    'plantillas: el nombre del usuario se escapa en el HTML',
    (welcomeMail?.html || '').includes('&lt;b&gt;Prueba&lt;/b&gt;') && !(welcomeMail?.html || '').includes('<b>Prueba</b>')
  );

  const forgot = await post('/api/auth/password/forgot', { email: 'ana@example.com' });
  const resetMail = lastMailTo('ana@example.com');
  const resetToken = /#\/acceso\?reset=([A-Za-z0-9_-]+)/.exec(resetMail?.text || '')?.[1];
  check(
    'recuperación: correo de restablecimiento con enlace',
    forgot.status === 200 && resetMail?.subject === 'Restablece tu contraseña de Nuvora' && !!resetToken,
    `status ${forgot.status}`
  );
  check(
    'recuperación: enlace del correo apunta a PUBLIC_URL',
    (resetMail?.html || '').includes(`${PUBLIC_URL}/#/acceso?reset=`) && !forgot.body?.devLink
  );
  const resetDone = await post('/api/auth/password/reset', { token: resetToken || '', password: 'NuevaClave123!' });
  const changedMail = lastMailTo('ana@example.com');
  check('recuperación: contraseña restablecida -> 200', resetDone.status === 200, `status ${resetDone.status}`);
  check('recuperación: aviso de contraseña actualizada', changedMail?.subject === 'Tu contraseña de Nuvora se actualizó');

  const news1 = await post('/api/newsletter', { email: 'boletin@example.com' });
  const newsMailCount = mailsTo('boletin@example.com').length;
  const news2 = await post('/api/newsletter', { email: 'boletin@example.com' });
  check(
    'boletín: correo de bienvenida solo en la suscripción nueva',
    news1.status === 200 &&
      news2.status === 200 &&
      newsMailCount === 1 &&
      lastMailTo('boletin@example.com')?.subject === '¡Gracias por suscribirte al boletín de Nuvora!',
    `suscripciones=${newsMailCount}, tras repetir=${mailsTo('boletin@example.com').length}`
  );

  // ── 3. Login de administrador ──
  const login = await post('/api/auth/login', { email: 'admin@nuvora.shop', password: ADMIN_PASSWORD });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  check('login admin -> 200 con cookie de sesión', login.status === 200 && cookie.startsWith('nv_session='), `status ${login.status}`);
  const adminHeaders = { Cookie: cookie };

  // ── 4. Checkout con Stripe: pedido A ──
  const catalog = await get('/api/products?limit=100');
  const item = (catalog.body?.items || []).slice().sort((a, b) => (b.stock || 0) - (a.stock || 0))[0];
  check('catálogo con producto de stock suficiente', !!item && item.stock >= 10, item ? `${item.slug} stock=${item.stock}` : 'sin productos');
  const stockOf = async () => {
    const r = await get('/api/products?limit=100');
    return r.body?.items?.find((p) => p.id === item.id)?.stock;
  };
  const stock0 = item.stock;

  const orderA = await post('/api/orders', {
    items: [{ id: item.id, qty: 1 }],
    customer: customerFor('compra@example.com', 'Laura Compra'),
    payment: { method: 'card' },
  });
  const orderAJson = orderA.body?.order || {};
  const codeA = orderAJson.code || '';
  const tokenA = orderA.body?.publicToken || '';
  const sessA = stripeState.sessions.find((s) => s.params.customer_email === 'compra@example.com');
  check(
    'pedido con tarjeta (Stripe) aceptado sin datos de tarjeta -> 200',
    orderA.status === 200 && /^NV-/.test(codeA) && tokenA.length >= 20,
    `status ${orderA.status} code=${codeA}`
  );
  check(
    'pedido Stripe: pendiente de pago y con URL de Checkout',
    orderAJson.paymentStatus === 'pendiente' &&
      orderAJson.status === 'pendiente' &&
      orderAJson.checkoutUrl === `https://checkout.stripe.test/c/pay/${sessA?.id}`,
    `${orderAJson.paymentStatus}/${orderAJson.status} ${orderAJson.checkoutUrl}`
  );
  check(
    'sesión Stripe: form-encoded correcto (modo, importe, moneda, metadata)',
    !!sessA &&
      sessA.params.mode === 'payment' &&
      sessA.params['line_items[0][price_data][unit_amount]'] === String(Math.round(orderAJson.total * 100)) &&
      sessA.params['line_items[0][price_data][currency]'] === 'usd' &&
      sessA.params['line_items[0][quantity]'] === '1' &&
      sessA.params['metadata[order_code]'] === codeA &&
      sessA.params['payment_intent_data[metadata][order_code]'] === codeA &&
      sessA.params['line_items[0][price_data][product_data][name]'] === `Pedido ${codeA}`,
    JSON.stringify(sessA?.params || {}).slice(0, 260)
  );
  const expectedSuccess = `${PUBLIC_URL}/#/pedido/${codeA}?token=${tokenA}&nuevo=1`;
  const expectedCancel = `${PUBLIC_URL}/#/pedido/${codeA}?token=${tokenA}&pago=cancelado`;
  check(
    'sesión Stripe: URLs de retorno con token y caducidad',
    sessA?.params.success_url === expectedSuccess &&
      sessA?.params.cancel_url === expectedCancel &&
      Number(sessA?.params.expires_at) > Math.floor(Date.now() / 1000) + 1500,
    `${sessA?.params.success_url}`
  );
  check('sesión Stripe: cabecera Authorization con la clave secreta', stripeState.authFails === 0 && !!sessA);
  check('pedido Stripe: descuenta stock al reservar', (await stockOf()) === stock0 - 1, `${await stockOf()} vs ${stock0 - 1}`);

  const confirmMailA = lastMailTo('compra@example.com');
  check(
    'pedido Stripe: correo de confirmación con enlace de pago',
    confirmMailA?.subject === `Confirmación de tu pedido ${codeA} · Nuvora` &&
      (confirmMailA?.text || '').includes(orderAJson.checkoutUrl) &&
      (confirmMailA?.text || '').includes(`${PUBLIC_URL}/#/pedido/${codeA}?token=${tokenA}`) &&
      (confirmMailA?.html || '').includes('Completar pago con tarjeta'),
    confirmMailA?.subject
  );
  check(
    'pedido Stripe: aviso interno de nuevo pedido a ORDER_NOTIFY_EMAIL',
    mailsTo('avisos@nuvora.test').some((m) => m.subject.startsWith(`[Nuvora] Nuevo pedido ${codeA} · `) && (m.text || '').includes('compra@example.com')),
    mailsTo('avisos@nuvora.test').map((m) => m.subject).join(' | ').slice(0, 200)
  );

  const pubView = await get(`/api/orders/${codeA}`);
  const pubTokenView = await get(`/api/orders/${codeA}?token=${tokenA}`);
  const fullHeaderView = await get(`/api/orders/${codeA}`, { headers: { 'X-Order-Token': tokenA } });
  check(
    'vista pública del pedido: sin datos personales ni URL de pago',
    pubView.status === 200 &&
      pubView.body?.order?.publicView === true &&
      pubView.body?.order?.checkoutUrl === undefined &&
      !JSON.stringify(pubView.body).includes('compra@example.com'),
    JSON.stringify(pubView.body?.order || {}).slice(0, 160)
  );
  check(
    'vista con token (query o cabecera): incluye checkoutUrl',
    pubTokenView.body?.order?.checkoutUrl === orderAJson.checkoutUrl &&
      fullHeaderView.body?.order?.checkoutUrl === orderAJson.checkoutUrl &&
      fullHeaderView.body?.order?.customer?.email === 'compra@example.com'
  );

  // Rollback completo si Stripe falla al crear la sesión.
  const stockBeforeFail = await stockOf();
  const ordersBeforeFail = (await get('/api/admin/orders?limit=1', { headers: adminHeaders })).body?.total;
  const orderFail = await post('/api/orders', {
    items: [{ id: item.id, qty: 1 }],
    customer: customerFor('rechazo@example.com', 'Raúl Rechazo'),
    payment: { method: 'card' },
  });
  const ordersAfterFail = (await get('/api/admin/orders?limit=1', { headers: adminHeaders })).body?.total;
  check(
    'fallo de Stripe al crear la sesión -> 502 con mensaje claro',
    orderFail.status === 502 && /No se pudo iniciar el pago/.test(orderFail.body?.error || ''),
    `${orderFail.status} ${orderFail.body?.error}`
  );
  check('fallo de Stripe: rollback repone stock', (await stockOf()) === stockBeforeFail, `${await stockOf()} vs ${stockBeforeFail}`);
  check('fallo de Stripe: rollback elimina el pedido', ordersAfterFail === ordersBeforeFail && ordersBeforeFail === 1, `${ordersBeforeFail} -> ${ordersAfterFail}`);
  check('fallo de Stripe: no envía confirmación al cliente', mailsTo('rechazo@example.com').length === 0);
  check('fallo de Stripe: no deja aviso interno de pedido', !mailsTo('avisos@nuvora.test').some((m) => m.text.includes('rechazo@example.com')));

  // Panel: estado de integraciones a mitad de la batería (aún hay pocos eventos).
  const integMid = await get('/api/admin/integrations', { headers: adminHeaders });
  const pm = integMid.body?.payments || {};
  const mm = integMid.body?.mail || {};
  check('admin integrations -> 200', integMid.status === 200, `status ${integMid.status}`);
  check(
    'integraciones: estado de pagos con Stripe',
    pm.mode === 'stripe' &&
      pm.provider === 'stripe' &&
      pm.configured === true &&
      pm.stripeConfigured === true &&
      pm.stripePartial === false &&
      pm.genericConfigured === false &&
      pm.simulated === false &&
      pm.hostedCheckout === true,
    JSON.stringify(pm).slice(0, 240)
  );
  check(
    'integraciones: URL de webhook y parámetros de Stripe',
    pm.webhookPath === '/api/payments/webhook' &&
      pm.webhookUrl === `${PUBLIC_URL}/api/payments/webhook` &&
      pm.stripeToleranceSeconds === 300 &&
      pm.stripeSessionMinutes === 30 &&
      Array.isArray(pm.stripeEvents) &&
      pm.stripeEvents.length === 6 &&
      pm.stripeEvents.includes('checkout.session.completed') &&
      pm.stripeEvents.includes('charge.refunded'),
    `${pm.webhookUrl} · ${(pm.stripeEvents || []).join(',')}`
  );
  check(
    'integraciones: estado del correo (Resend)',
    mm.enabled === true &&
      mm.provider === 'resend' &&
      mm.simulated === false &&
      mm.from === 'Nuvora <no-reply@nuvora.test>' &&
      mm.replyTo === 'soporte@nuvora.test' &&
      mm.notifyEmail === 'avisos@nuvora.test' &&
      mm.requireVerification === false &&
      mm.timeoutMs === 1000,
    JSON.stringify(mm).slice(0, 240)
  );
  check(
    'integraciones: estadísticas de correo y eventos recientes de pago',
    mm.stats?.total >= 4 &&
      mm.stats?.sent >= 4 &&
      mm.stats?.simulated === 0 &&
      mm.stats?.errors === 0 &&
      (integMid.body?.recentPayments || []).some((e) => e.action === 'order.payment.session') &&
      (integMid.body?.recentPayments || []).some((e) => e.action === 'order.payment.failed'),
    JSON.stringify(mm.stats)
  );
  check(
    'integraciones: datos bancarios y URL pública',
    integMid.body?.bankTransfer?.bank === 'Banco Integración' &&
      integMid.body?.bankTransfer?.clabe === '012345678901234567' &&
      integMid.body?.publicUrl === PUBLIC_URL
  );

  // ── 5. Webhook de Stripe ──
  const paidEvtA = stripeEvent('evt_paid_a', 'checkout.session.completed', {
    id: sessA.id,
    client_reference_id: codeA,
    payment_status: 'paid',
    payment_intent: 'pi_test_a',
    metadata: { order_code: codeA },
  });
  const badSecret = await stripeHook(paidEvtA, { secret: 'whsec_otro_secreto' });
  check('webhook Stripe: firma con otro secreto -> 401', badSecret.status === 401, `status ${badSecret.status}`);
  const staleTs = await stripeHook(paidEvtA, { ts: Math.floor(Date.now() / 1000) - 3600 });
  check('webhook Stripe: timestamp fuera de tolerancia -> 401', staleTs.status === 401, `status ${staleTs.status}`);
  const malformed = await stripeHook(paidEvtA, { header: 'garbage' });
  check('webhook Stripe: cabecera malformada -> 401', malformed.status === 401, `status ${malformed.status}`);
  const noSigRes = await fetch(`${BASE}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(paidEvtA),
  });
  check('webhook sin firma con Stripe configurado -> 401', noSigRes.status === 401, `status ${noSigRes.status}`);
  check('firmas inválidas: el pedido sigue pendiente de pago', (await get(`/api/orders/${codeA}?token=${tokenA}`)).body?.order?.paymentStatus === 'pendiente');

  const failedEvtA = await stripeHook(
    stripeEvent('evt_fail_a', 'payment_intent.payment_failed', { id: 'pi_test_a_fail', metadata: { order_code: codeA } })
  );
  const afterFailA = await get(`/api/orders/${codeA}?token=${tokenA}`);
  check('webhook payment_intent.payment_failed -> 200', failedEvtA.status === 200, `status ${failedEvtA.status}`);
  check(
    'pago rechazado: sigue pendiente y guarda el motivo sin cancelar',
    afterFailA.body?.order?.paymentStatus === 'pendiente' &&
      afterFailA.body?.order?.status === 'pendiente' &&
      (afterFailA.body?.order?.cancelReason || '').includes('rechazado'),
    afterFailA.body?.order?.cancelReason
  );

  const paidRes = await stripeHook(paidEvtA);
  const afterPaidA = await get(`/api/orders/${codeA}?token=${tokenA}`);
  const afterPaidOrder = afterPaidA.body?.order || {};
  check('webhook checkout.session.completed (paid) -> 200', paidRes.status === 200 && paidRes.body?.ok === true, `status ${paidRes.status}`);
  check(
    'webhook: pedido pagado y en preparación',
    afterPaidOrder.paymentStatus === 'pagado' && afterPaidOrder.status === 'preparando',
    `${afterPaidOrder.paymentStatus}/${afterPaidOrder.status}`
  );
  check(
    'webhook: limpia reserva, enlace de pago y motivo de rechazo',
    afterPaidOrder.expiresAt === null && afterPaidOrder.checkoutUrl === null && afterPaidOrder.cancelReason === '',
    `${afterPaidOrder.expiresAt} / ${afterPaidOrder.checkoutUrl} / ${afterPaidOrder.cancelReason}`
  );
  check('webhook: no vuelve a descontar stock', (await stockOf()) === stock0 - 1);
  const paidMailsA = mailsTo('compra@example.com').filter((m) => m.subject === `Pago confirmado · Pedido ${codeA} · Nuvora`);
  check(
    'webhook: correo de pago confirmado al cliente',
    paidMailsA.length === 1 && (paidMailsA[0].html || '').includes(codeA) && (paidMailsA[0].html || '').includes('confirmamos el pago'),
    `correos=${paidMailsA.length}`
  );
  check(
    'webhook: aviso interno de pago confirmado',
    mailsTo('avisos@nuvora.test').some((m) => m.subject.startsWith('[Nuvora] Pago confirmado · ') && m.subject.includes(codeA))
  );

  const dupPaid = await stripeHook(paidEvtA);
  const paidMailsAfterDup = mailsTo('compra@example.com').filter((m) => m.subject === `Pago confirmado · Pedido ${codeA} · Nuvora`).length;
  check(
    'webhook repetido (idempotencia): 200 y sin correos duplicados',
    dupPaid.status === 200 && paidMailsAfterDup === 1,
    `correos=${paidMailsAfterDup}`
  );

  const unknownType = await stripeHook(stripeEvent('evt_ping', 'customer.created', { id: 'cus_1' }));
  check('evento Stripe no gestionado -> 200 ignorado', unknownType.status === 200 && !!unknownType.body?.ignored, JSON.stringify(unknownType.body));
  const unknownOrder = await stripeHook(
    stripeEvent('evt_ghost', 'checkout.session.completed', {
      id: 'cs_ghost',
      client_reference_id: 'NV-NOEXISTE9',
      payment_status: 'paid',
    })
  );
  check(
    'webhook de pedido inexistente -> 200 ignorado (sin reintentos)',
    unknownOrder.status === 200 && unknownOrder.body?.ok === true && !!unknownOrder.body?.ignored,
    JSON.stringify(unknownOrder.body)
  );
  const expiredPaid = await stripeHook(
    stripeEvent('evt_exp_paid', 'checkout.session.expired', {
      id: sessA.id,
      client_reference_id: codeA,
      metadata: { order_code: codeA },
    })
  );
  const afterExpiredPaid = await get(`/api/orders/${codeA}?token=${tokenA}`);
  check(
    'expiración de un pedido ya pagado -> ignorada sin cambios',
    expiredPaid.status === 200 &&
      !!expiredPaid.body?.ignored &&
      afterExpiredPaid.body?.order?.status === 'preparando' &&
      afterExpiredPaid.body?.order?.paymentStatus === 'pagado',
    JSON.stringify(expiredPaid.body)
  );

  // Cambio de estado desde el panel: preparando -> enviado (correo al cliente).
  const sendA = await reqJson('PUT', `/api/admin/orders/${orderAJson.id}/status`, { status: 'enviado' }, { headers: adminHeaders });
  check(
    'admin: cambiar pedido pagado a enviado -> 200',
    sendA.status === 200 && sendA.body?.order?.status === 'enviado' && sendA.body?.order?.paymentStatus === 'pagado',
    `status ${sendA.status}`
  );
  const sentMailA = lastMailTo('compra@example.com');
  check(
    'cambio de estado: correo de pedido enviado al cliente',
    sentMailA?.subject === `Tu pedido ${codeA} está en camino · Nuvora` && (sentMailA?.html || '').includes(codeA),
    sentMailA?.subject
  );

  // ── 6. Pedido B: expiración por webhook ──
  const stockB0 = await stockOf();
  const orderB = await post('/api/orders', {
    items: [{ id: item.id, qty: 1 }],
    customer: customerFor('expira@example.com', 'Bruno Expira'),
    payment: { method: 'card' },
  });
  const codeB = orderB.body?.order?.code || '';
  const tokenB = orderB.body?.publicToken || '';
  const sessB = stripeState.sessions.find((s) => s.params.customer_email === 'expira@example.com');
  check('segundo pedido Stripe creado y stock reservado', orderB.status === 200 && !!sessB?.id && (await stockOf()) === stockB0 - 1);
  const expiredEvtB = stripeEvent('evt_exp_b', 'checkout.session.expired', {
    id: sessB.id,
    client_reference_id: codeB,
    payment_status: 'unpaid',
    metadata: { order_code: codeB },
  });
  const expB = await stripeHook(expiredEvtB);
  const afterExpB = (await get(`/api/orders/${codeB}?token=${tokenB}`)).body?.order || {};
  check('webhook checkout.session.expired -> 200', expB.status === 200 && expB.body?.ok === true, `status ${expB.status}`);
  check(
    'sesión expirada: pedido cancelado sin cobro',
    afterExpB.status === 'cancelado' && afterExpB.paymentStatus === 'pendiente',
    `${afterExpB.status}/${afterExpB.paymentStatus}`
  );
  check(
    'sesión expirada: motivo y limpieza del enlace de pago',
    afterExpB.cancelReason === 'La sesión de pago expiró sin completarse.' && afterExpB.checkoutUrl === null,
    afterExpB.cancelReason
  );
  check('sesión expirada: repone el stock reservado', (await stockOf()) === stockB0, `${await stockOf()} vs ${stockB0}`);
  check('sesión expirada: no llama a la API de Stripe para expirar', !stripeState.expires.some((e) => e.id === sessB.id));
  const cancelMailB = lastMailTo('expira@example.com');
  check(
    'sesión expirada: correo de cancelación con motivo',
    cancelMailB?.subject === `Tu pedido ${codeB} fue cancelado · Nuvora` &&
      (cancelMailB?.html || '').includes('expiró sin completarse'),
    cancelMailB?.subject
  );
  const expAgainB = await stripeHook(expiredEvtB);
  check(
    'webhook de expiración repetido: 200 ignorado y sin duplicar stock',
    expAgainB.status === 200 && !!expAgainB.body?.ignored && (await stockOf()) === stockB0,
    JSON.stringify(expAgainB.body)
  );

  // ── 7. Pedido C: cancelación desde el panel (expira la sesión en Stripe) ──
  const orderC = await post('/api/orders', {
    items: [{ id: item.id, qty: 1 }],
    customer: customerFor('cancelc@example.com', 'Carla Cancela'),
    payment: { method: 'card' },
  });
  const codeC = orderC.body?.order?.code || '';
  const sessC = stripeState.sessions.find((s) => s.params.customer_email === 'cancelc@example.com');
  check('tercer pedido Stripe creado', orderC.status === 200 && !!sessC?.id && (await stockOf()) === stockB0 - 1);
  const cancelC = await reqJson(
    'PUT',
    `/api/admin/orders/${orderC.body.order.id}/status`,
    { status: 'cancelado', reason: 'Cancelado a petición del cliente' },
    { headers: adminHeaders }
  );
  const cancelCOrder = cancelC.body?.order || {};
  check(
    'admin: cancelar pedido pendiente -> 200 con motivo y sin enlace',
    cancelC.status === 200 &&
      cancelCOrder.status === 'cancelado' &&
      cancelCOrder.paymentStatus === 'pendiente' &&
      cancelCOrder.cancelReason === 'Cancelado a petición del cliente' &&
      cancelCOrder.checkoutUrl === null,
    `status ${cancelC.status} ${cancelCOrder.cancelReason}`
  );
  check('admin: cancelar pedido repone el stock', (await stockOf()) === stockB0, `${await stockOf()} vs ${stockB0}`);
  const sessionExpired = await waitUntil(() => stripeState.expires.some((e) => e.id === sessC.id), 2500);
  check('admin: cancelar expira la sesión abierta en Stripe', sessionExpired, sessC.id);
  const cancelMailC = lastMailTo('cancelc@example.com');
  check(
    'admin: cancelación avisa por correo al cliente con el motivo',
    cancelMailC?.subject === `Tu pedido ${codeC} fue cancelado · Nuvora` &&
      (cancelMailC?.html || '').includes('Cancelado a petición del cliente'),
    cancelMailC?.subject
  );

  // ── 8. Pedido D: pago diferido (async) y reembolsos ──
  const orderD = await post('/api/orders', {
    items: [{ id: item.id, qty: 1 }],
    customer: customerFor('async@example.com', 'Diego Async'),
    payment: { method: 'card' },
  });
  const codeD = orderD.body?.order?.code || '';
  const tokenD = orderD.body?.publicToken || '';
  const sessD = stripeState.sessions.find((s) => s.params.customer_email === 'async@example.com');
  check('cuarto pedido Stripe creado', orderD.status === 200 && !!sessD?.id && (await stockOf()) === stockB0 - 1);
  const unpaidD = await stripeHook(
    stripeEvent('evt_d_unpaid', 'checkout.session.completed', {
      id: sessD.id,
      client_reference_id: codeD,
      payment_status: 'unpaid',
      payment_intent: 'pi_d',
      metadata: { order_code: codeD },
    })
  );
  check(
    'checkout.session.completed con payment_status unpaid -> ignorado',
    unpaidD.status === 200 && !!unpaidD.body?.ignored && (await get(`/api/orders/${codeD}?token=${tokenD}`)).body?.order?.paymentStatus === 'pendiente',
    JSON.stringify(unpaidD.body)
  );
  const failD = await stripeHook(
    stripeEvent('evt_d_fail', 'checkout.session.async_payment_failed', {
      id: sessD.id,
      client_reference_id: codeD,
      payment_status: 'unpaid',
      payment_intent: 'pi_d_fail',
      metadata: { order_code: codeD },
    })
  );
  const afterFailD = (await get(`/api/orders/${codeD}?token=${tokenD}`)).body?.order || {};
  check(
    'checkout.session.async_payment_failed -> 200; sigue pendiente con motivo',
    failD.status === 200 &&
      afterFailD.paymentStatus === 'pendiente' &&
      afterFailD.status === 'pendiente' &&
      (afterFailD.cancelReason || '').includes('rechazado'),
    `${afterFailD.paymentStatus}/${afterFailD.cancelReason}`
  );
  const okD = await stripeHook(
    stripeEvent('evt_d_ok', 'checkout.session.async_payment_succeeded', {
      id: sessD.id,
      client_reference_id: codeD,
      payment_status: 'paid',
      payment_intent: 'pi_d_ok',
      metadata: { order_code: codeD },
    })
  );
  const afterOkD = (await get(`/api/orders/${codeD}?token=${tokenD}`)).body?.order || {};
  check(
    'checkout.session.async_payment_succeeded -> pedido pagado y en preparación',
    okD.status === 200 &&
      afterOkD.paymentStatus === 'pagado' &&
      afterOkD.status === 'preparando' &&
      afterOkD.cancelReason === '',
    `${afterOkD.paymentStatus}/${afterOkD.status}`
  );
  check(
    'pago diferido confirmado: un solo correo de pago confirmado',
    mailsTo('async@example.com').filter((m) => m.subject === `Pago confirmado · Pedido ${codeD} · Nuvora`).length === 1
  );
  const partialRefund = await stripeHook(
    stripeEvent('evt_d_ref_partial', 'charge.refunded', { id: 'ch_d', refunded: false, payment_intent: 'pi_d_ok' })
  );
  const afterPartial = (await get(`/api/orders/${codeD}?token=${tokenD}`)).body?.order || {};
  check(
    'charge.refunded parcial -> 200 sin cambiar el pedido',
    partialRefund.status === 200 && afterPartial.paymentStatus === 'pagado',
    JSON.stringify(partialRefund.body)
  );
  const fullRefund = await stripeHook(
    stripeEvent('evt_d_ref_full', 'charge.refunded', { id: 'ch_d', refunded: true, payment_intent: 'pi_d_ok' })
  );
  const afterRefund = (await get(`/api/orders/${codeD}?token=${tokenD}`)).body?.order || {};
  check(
    'charge.refunded total (por payment_intent) -> pedido reembolsado',
    fullRefund.status === 200 && afterRefund.paymentStatus === 'reembolsado',
    `${fullRefund.status}/${afterRefund.paymentStatus}`
  );

  // ── 9. Pedido E: transferencia con datos bancarios en el correo ──
  const stockE0 = await stockOf();
  const orderE = await post('/api/orders', {
    items: [{ id: item.id, qty: 1 }],
    customer: customerFor('transfer@example.com', 'Elena Transfiere'),
    payment: { method: 'transfer' },
  });
  const codeE = orderE.body?.order?.code || '';
  const transferMail = lastMailTo('transfer@example.com');
  check(
    'transferencia: pedido aceptado sin Checkout y con datos bancarios en el correo',
    orderE.status === 200 &&
      orderE.body?.order?.checkoutUrl === null &&
      orderE.body?.order?.paymentStatus === 'pendiente' &&
      transferMail?.subject === `Confirmación de tu pedido ${codeE} · Nuvora` &&
      (transferMail?.html || '').includes('Banco Integración') &&
      (transferMail?.html || '').includes('012345678901234567') &&
      (transferMail?.text || '').includes('Datos para la transferencia'),
    `status ${orderE.status}`
  );
  check('transferencia: reserva stock con caducidad', !!orderE.body?.order?.expiresAt && (await stockOf()) === stockE0 - 1);

  // ── 10. Endpoints admin de correo: registro, filtros y paginación ──
  const emailsBefore = await get('/api/admin/emails?limit=100', { headers: adminHeaders });
  const statsBefore = emailsBefore.body?.stats || {};
  check(
    'admin emails -> 200 con registro completo y estadísticas',
    emailsBefore.status === 200 &&
      emailsBefore.body?.total === resendState.mails.length &&
      statsBefore.total === resendState.mails.length &&
      statsBefore.sent === resendState.mails.length &&
      statsBefore.simulated === 0 &&
      statsBefore.errors === 0,
    `total=${emailsBefore.body?.total} mails=${resendState.mails.length} stats=${JSON.stringify(statsBefore)}`
  );
  const compraEmails = await get('/api/admin/emails?q=compra%40example.com&limit=100', { headers: adminHeaders });
  const compraKinds = (compraEmails.body?.emails || []).map((e) => e.kind);
  check(
    'admin emails: búsqueda por destinatario y tipos registrados',
    compraEmails.status === 200 &&
      compraEmails.body?.emails?.length === 3 &&
      compraEmails.body.emails.every((e) => e.recipient === 'compra@example.com' && e.status === 'enviado' && e.provider === 'resend' && /^re_test_/.test(e.providerId)) &&
      ['pedido_confirmacion', 'pago_confirmado', 'pedido_enviado'].every((k) => compraKinds.includes(k)),
    `kinds=${compraKinds.join(',')}`
  );
  const pageTwo = await get('/api/admin/emails?limit=5&page=2', { headers: adminHeaders });
  check(
    'admin emails: paginación',
    pageTwo.status === 200 &&
      pageTwo.body?.page === 2 &&
      pageTwo.body?.limit === 5 &&
      pageTwo.body?.emails?.length === 5 &&
      pageTwo.body?.pages === Math.ceil(resendState.mails.length / 5) &&
      pageTwo.body?.total === resendState.mails.length,
    `page=${pageTwo.body?.page} pages=${pageTwo.body?.pages} total=${pageTwo.body?.total}`
  );

  // Protección de los endpoints (sesión, rol admin y CSRF).
  const noAuthInt = await fetch(`${BASE}/api/admin/integrations`).then((r) => r.status);
  const noAuthEmails = await fetch(`${BASE}/api/admin/emails`).then((r) => r.status);
  const noAuthTest = await fetch(`${BASE}/api/admin/integrations/test-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BASE },
    body: JSON.stringify({ to: 'prueba@example.com' }),
  }).then((r) => r.status);
  const noOriginTest = await fetch(`${BASE}/api/admin/integrations/test-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ to: 'prueba@example.com' }),
  }).then((r) => r.status);
  check(
    'endpoints de integraciones protegidos (401 sin sesión, 403 sin Origin)',
    noAuthInt === 401 && noAuthEmails === 401 && noAuthTest === 401 && noOriginTest === 403,
    `${noAuthInt}/${noAuthEmails}/${noAuthTest}/${noOriginTest}`
  );

  // ── 11. Correo de prueba desde el panel ──
  const badTest = await post('/api/admin/integrations/test-email', { to: 'no-es-correo' }, { headers: adminHeaders });
  check('correo de prueba: destino inválido -> 400', badTest.status === 400, `status ${badTest.status}`);
  const goodTest = await post('/api/admin/integrations/test-email', { to: 'prueba@example.com' }, { headers: adminHeaders });
  const testMail = lastMailTo('prueba@example.com');
  check(
    'correo de prueba real -> 200 entregado por Resend',
    goodTest.status === 200 &&
      goodTest.body?.ok === true &&
      goodTest.body?.delivered === true &&
      goodTest.body?.simulated === false &&
      testMail?.subject === 'Correo de prueba · Nuvora' &&
      (testMail?.html || '').includes('no-reply@nuvora.test') &&
      (testMail?.html || '').includes('soporte@nuvora.test'),
    `${goodTest.status} ${JSON.stringify(goodTest.body).slice(0, 160)}`
  );
  const bounceTest = await post('/api/admin/integrations/test-email', { to: 'rebote@example.com' }, { headers: adminHeaders });
  check(
    'correo de prueba: rebote del proveedor -> 502 con error',
    bounceTest.status === 502 && /respondió con error \(422\)/.test(bounceTest.body?.error || ''),
    `${bounceTest.status} ${bounceTest.body?.error}`
  );
  const t0 = Date.now();
  const timeoutTest = await post('/api/admin/integrations/test-email', { to: 'timeout@example.com' }, { headers: adminHeaders });
  const elapsed = Date.now() - t0;
  check(
    'correo de prueba: timeout del proveedor -> 502 sin colgar la petición',
    timeoutTest.status === 502 && elapsed >= 900 && elapsed < 6000,
    `${timeoutTest.status} en ${elapsed} ms: ${timeoutTest.body?.error}`
  );
  const goodTest2 = await post('/api/admin/integrations/test-email', { to: 'prueba2@example.com' }, { headers: adminHeaders });
  check('correo de prueba: segundo envío válido -> 200', goodTest2.status === 200 && goodTest2.body?.delivered === true, `status ${goodTest2.status}`);
  const limitedTest = await post('/api/admin/integrations/test-email', { to: 'prueba3@example.com' }, { headers: adminHeaders });
  check('correo de prueba: rate limit (5 en 10 min) -> 429', limitedTest.status === 429, `status ${limitedTest.status} ${limitedTest.body?.error}`);

  const emailsAfter = await get('/api/admin/emails?limit=10', { headers: adminHeaders });
  const statsAfter = emailsAfter.body?.stats || {};
  check(
    'email_log: registra envíos, rebotes y timeouts',
    emailsAfter.status === 200 &&
      statsAfter.total === statsBefore.total + 4 &&
      statsAfter.sent === statsBefore.sent + 2 &&
      statsAfter.errors === 2 &&
      statsAfter.simulated === 0 &&
      (emailsAfter.body?.emails || []).some((e) => e.kind === 'prueba' && e.status === 'enviado' && e.recipient === 'prueba2@example.com'),
    JSON.stringify(statsAfter)
  );
  const errorEmails = await get('/api/admin/emails?status=error&limit=50', { headers: adminHeaders });
  const errorRecipients = (errorEmails.body?.emails || []).map((e) => e.recipient);
  check(
    'email_log: filtro por estado error',
    errorEmails.status === 200 &&
      errorEmails.body?.emails?.length === 2 &&
      errorEmails.body.emails.every((e) => e.status === 'error' && e.kind === 'prueba' && !!e.error) &&
      errorRecipients.includes('rebote@example.com') &&
      errorRecipients.includes('timeout@example.com'),
    errorRecipients.join(',')
  );
  const timeoutRow = (errorEmails.body?.emails || []).find((e) => e.recipient === 'timeout@example.com');
  check('email_log: error de timeout describe la causa', (timeoutRow?.error || '').includes('tardó demasiado'), timeoutRow?.error);

  const audit = await get('/api/admin/audit?limit=20', { headers: adminHeaders });
  check(
    'auditoría: registra los correos de prueba',
    audit.status === 200 &&
      (audit.body?.entries || []).some((e) => e.action === 'integration.test_email' && e.entity === 'prueba@example.com') &&
      (audit.body?.entries || []).some((e) => e.action === 'integration.test_email' && e.entity === 'rebote@example.com'),
    (audit.body?.entries || []).slice(0, 4).map((e) => `${e.action}:${e.entity}`).join(' | ')
  );

  // ── 12. Estado final de integraciones (eventos de pago recientes) ──
  const integEnd = await get('/api/admin/integrations', { headers: adminHeaders });
  const recent = integEnd.body?.recentPayments || [];
  const actions = new Set(recent.map((e) => e.action));
  check(
    'integraciones: últimos eventos de pago (webhook, ignorados, desconocidos, expirados, sesiones)',
    integEnd.status === 200 &&
      recent.length > 0 &&
      recent.length <= 20 &&
      ['payment.webhook', 'payment.webhook.ignored', 'payment.webhook.unknown', 'payment.webhook.invalid', 'order.payment.session', 'order.expired'].every((a) => actions.has(a)),
    [...actions].join(',')
  );
  check(
    'integraciones: contadores de pagos coherentes',
    typeof integEnd.body?.payments?.pendingPayments === 'number' &&
      typeof integEnd.body?.payments?.paidLast24h === 'number' &&
      integEnd.body?.payments?.pendingPayments >= 1,
    `pendientes=${integEnd.body?.payments?.pendingPayments} pagados24h=${integEnd.body?.payments?.paidLast24h}`
  );
} catch (err) {
  fail++;
  console.error('FAIL excepción en la batería:', err?.stack || err);
  if (serverLog) console.error('Salida del servidor:\n' + serverLog.slice(-1500));
} finally {
  cleanup();
}

console.log(`\nIntegraciones (Stripe + correo): ${ok} OK, ${fail} fallos`);
process.exit(fail ? 1 : 0);
