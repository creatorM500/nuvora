import { DatabaseSync } from 'node:sqlite';

const base = 'http://127.0.0.1:3000';
const origin = base;
let ok = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { ok++; console.log('OK  ', name, extra); }
  else { fail++; console.log('FAIL', name, extra); }
};

const get = async (p, opts = {}) => {
  const r = await fetch(base + p, opts);
  const body = await r.json().catch(() => null);
  return { status: r.status, body, headers: r.headers };
};
const post = async (p, body, opts = {}) => {
  const r = await fetch(base + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, ...(opts.headers || {}) },
    body: JSON.stringify(body),
    ...opts,
  });
  const data = await r.json().catch(() => null);
  return { status: r.status, body: data, headers: r.headers };
};

// 1. Config + modo demo
const cfg = await get('/api/config');
check('config 200', cfg.status === 200);
check('config expone demoMode', cfg.body?.demoMode === true, String(cfg.body?.demoMode));
check('config expone credenciales demo', !!cfg.body?.demo?.admin);
check('cabeceras de seguridad en JSON 200', !!cfg.headers.get('content-security-policy') && cfg.headers.get('x-content-type-options') === 'nosniff');

// 2. Página enorme (antes daba 500)
const hugePage = await get('/api/products?page=9999999999999999999');
check('page gigante devuelve 200', hugePage.status === 200, String(hugePage.status));
const badPage = await get('/api/products?page=abc');
check('page no numérico devuelve 200', badPage.status === 200, String(badPage.status));

// 3. Body demasiado grande -> 413 JSON (no reset)
const big = await fetch(base + '/api/cart', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Origin: origin },
  body: JSON.stringify({ items: [], pad: 'x'.repeat(1200000) }),
});
const bigText = await big.text();
check('body > 1MB responde 413', big.status === 413, String(big.status));
check('body > 1MB devuelve JSON', bigText.includes('demasiado grande'), bigText.slice(0, 80));

// 4. Login admin
const login = await post('/api/auth/login', { email: 'admin@nuvora.shop', password: 'Admin123!' });
check('login admin 200', login.status === 200, String(login.status));
const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
const setCookie = login.headers.get('set-cookie') || '';
check('cookie HttpOnly', /HttpOnly/i.test(setCookie));
check('cookie SameSite=Lax', /SameSite=Lax/i.test(setCookie));
check('cookie sin Secure en http local', !/;\s*Secure/i.test(setCookie), setCookie);

// 5. Token de sesión hasheado en la BD
const db = new DatabaseSync('C:/Users/Diego/Desktop/HTMLs/nuvora/data/store.db');
const sessions = db.prepare('SELECT token_hash FROM sessions').all();
const raw = cookie.split('=')[1];
check('sesiones almacenadas hasheadas', sessions.length > 0 && sessions.every((s) => s.token_hash !== raw && s.token_hash.length === 64), JSON.stringify(sessions).slice(0, 120));

// 6. CSRF: mutación con cookie y sin Origin/Referer -> 403
const csrf = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } });
check('CSRF: sin Origin con sesión -> 403', csrf.status === 403, String(csrf.status));
const csrf2 = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { Cookie: cookie, Origin: 'http://evil.example' } });
check('CSRF: Origin ajeno -> 403', csrf2.status === 403, String(csrf2.status));

// 7. Cookie + Origin propio -> permitido
const logoutOk = await fetch(base + '/api/auth/logout', { method: 'POST', headers: { Cookie: cookie, Origin: origin } });
check('logout con Origin propio -> 200', logoutOk.status === 200, String(logoutOk.status));

// 8. Crear pedido como invitado y comprobar privacidad
const products = await get('/api/products?limit=2');
const item = products.body.items[0];
const orderRes = await post('/api/orders', {
  customer: { name: 'Cliente Prueba Seguridad', email: 'seguridad@example.com', phone: '+1 555 111 2222', address: 'Calle Privada 123', city: 'Ciudad Demo', region: 'Centro', postalCode: '01010' },
  payment: { method: 'cod' },
  items: [{ id: item.id, qty: 1 }],
});
check('pedido invitado creado', orderRes.status === 200, String(orderRes.status));
const code = orderRes.body?.order?.code;
const token = orderRes.body?.publicToken;
check('pedido devuelve token de seguimiento', !!token);
check('pedido creado trae datos completos', !!orderRes.body?.order?.customer?.address);

const publicView = await get(`/api/orders/${code}`);
check('consulta pública sin token -> sin PII', publicView.status === 200 && !publicView.body.order.customer, JSON.stringify(publicView.body?.order?.customer || null));
check('consulta pública conserva estado y artículos', publicView.body?.order?.status && publicView.body?.order?.items?.length === 1);

const tokenView = await get(`/api/orders/${code}`, { headers: { 'X-Order-Token': token } });
check('consulta con token -> pedido completo', !!tokenView.body?.order?.customer?.address);

const wrongToken = await get(`/api/orders/${code}`, { headers: { 'X-Order-Token': 'a'.repeat(64) } });
check('token incorrecto -> vista pública', !wrongToken.body?.order?.customer);

const notFound = await get('/api/orders/NV-AAAAAA');
check('código inexistente -> 404', notFound.status === 404, String(notFound.status));

// 9. El titular de la cuenta ve su pedido completo
const loginCli = await post('/api/auth/login', { email: 'cliente@nuvora.shop', password: 'Cliente123!' });
const cliCookie = (loginCli.headers.get('set-cookie') || '').split(';')[0];
const mine = await get('/api/orders/mine', { headers: { Cookie: cliCookie } });
check('orders/mine 200 con sesión', mine.status === 200 && Array.isArray(mine.body.orders), String(mine.status));
if (mine.body?.orders?.length) {
  const own = mine.body.orders[0];
  const ownView = await get(`/api/orders/${own.code}`, { headers: { Cookie: cliCookie } });
  check('titular ve su pedido completo', !!ownView.body?.order?.customer);
} else {
  check('titular ve su pedido completo', false, 'sin pedidos');
}

// 10. Admin: transición hacia atrás bloqueada
const adminLogin = await post('/api/auth/login', { email: 'admin@nuvora.shop', password: 'Admin123!' });
const admCookie = (adminLogin.headers.get('set-cookie') || '').split(';')[0];
const adminOrders = await get('/api/admin/orders', { headers: { Cookie: admCookie } });
check('listado admin 200', adminOrders.status === 200 && adminOrders.body.orders.length > 0);
const entregado = adminOrders.body.orders.find((o) => o.status === 'entregado');
if (entregado) {
  const back = await fetch(base + `/api/admin/orders/${entregado.id}/status`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: admCookie },
    body: JSON.stringify({ status: 'pendiente' }),
  });
  check('retroceder estado -> 409', back.status === 409, String(back.status));
} else {
  check('retroceder estado -> 409', false, 'sin pedido entregado');
}

// 11. Coupon: array no válido
const coupon = await post('/api/coupons/validate', { code: ['BIENVENIDA10'], subtotal: 100 });
check('cupón con tipo inválido -> 400', coupon.status === 400, String(coupon.status));

// 12. Login con usuario inexistente: tiempo similar al existente
const t0 = Date.now();
await post('/api/auth/login', { email: 'noexiste@example.com', password: 'Aa12345678' });
const t1 = Date.now();
await post('/api/auth/login', { email: 'cliente@nuvora.shop', password: 'Aa12345678' });
const t2 = Date.now();
const diff = Math.abs((t1 - t0) - (t2 - t1));
check('tiempo de login similar (existente vs inexistente)', diff < 120, `diff=${diff}ms`);

// 13. Rate limit de cupones (35 intentos -> 429)
let limited = false;
for (let i = 0; i < 35; i++) {
  const r = await post('/api/coupons/validate', { code: 'NOEXISTE' + i, subtotal: 10 });
  if (r.status === 429) { limited = true; break; }
}
check('rate limit de cupones activo', limited);

db.close();
console.log(`\nResultados: ${ok} OK, ${fail} fallos`);
process.exit(fail ? 1 : 0);
