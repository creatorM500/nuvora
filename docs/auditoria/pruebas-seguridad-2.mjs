const base = 'http://127.0.0.1:3000';
// El rate-limit ahora es persistente en SQLite: se limpia para que la batería sea repetible.
const { DatabaseSync } = await import('node:sqlite');
const dbLocal = new DatabaseSync('C:/Users/Diego/Desktop/HTMLs/nuvora/data/store.db');
dbLocal.exec('DELETE FROM rate_limits');
dbLocal.close();
let ok = 0, fail = 0;
const check = (n, c, e = '') => { if (c) { ok++; console.log('OK  ', n, e); } else { fail++; console.log('FAIL', n, e); } };
const get = async (p, opts = {}) => { const r = await fetch(base + p, opts); return { status: r.status, body: await r.json().catch(() => null), headers: r.headers }; };
const post = async (p, body, opts = {}) => {
  const { headers: extra, ...rest } = opts;
  const r = await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...(extra || {}) }, body: JSON.stringify(body), ...rest });
  return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
};
const put = async (p, body, opts = {}) => {
  const { headers: extra, ...rest } = opts;
  const r = await fetch(base + p, { method: 'PUT', headers: { 'Content-Type': 'application/json', Origin: base, ...(extra || {}) }, body: JSON.stringify(body), ...rest });
  return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
};
const patch = async (p, body, opts = {}) => {
  const { headers: extra, ...rest } = opts;
  const r = await fetch(base + p, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Origin: base, ...(extra || {}) }, body: JSON.stringify(body), ...rest });
  return { status: r.status, body: await r.json().catch(() => null), headers: r.headers };
};

// --- config ---
const cfg = await get('/api/config');
check('config 200', cfg.status === 200);
check('config expone pagos', !!cfg.body?.payments, JSON.stringify(cfg.body?.payments));
check('modo demo sigue activo', cfg.body?.demoMode === true);
check('pago tarjeta disponible en demo', cfg.body?.payments?.cardAvailable === true);
check('pagos simulados en demo', cfg.body?.payments?.simulated === true);

// --- login admin ---
const login = await post('/api/auth/login', { email: 'admin@nuvora.shop', password: 'Admin123!' });
check('login admin 200', login.status === 200, String(login.status));
const cookie = (login.headers.get('set-cookie') || '').split(';')[0];

// --- 2FA setup ---
const setup = await post('/api/auth/totp/setup', {}, { headers: { Cookie: cookie } });
check('totp setup 200', setup.status === 200, String(setup.status));
check('totp setup devuelve secreto', typeof setup.body?.secret === 'string' && setup.body.secret.length >= 16);
check('totp setup devuelve uri otpauth', String(setup.body?.uri || '').startsWith('otpauth://totp/'));

// código incorrecto
const badEnable = await post('/api/auth/totp/enable', { code: '000000' }, { headers: { Cookie: cookie } });
check('totp enable con código inválido -> 400', badEnable.status === 400, String(badEnable.status));

// código correcto
const { currentTotp } = await import('file:///C:/Users/Diego/Desktop/HTMLs/nuvora/src/totp.js');
const code = currentTotp(setup.body.secret);
const enable = await post('/api/auth/totp/enable', { code }, { headers: { Cookie: cookie } });
check('totp enable con código válido -> 200', enable.status === 200, String(enable.status));

const me = await get('/api/auth/me', { headers: { Cookie: cookie } });
check('serializeUser expone totpEnabled', me.body?.user?.totpEnabled === true);

// login sin código
const noCode = await post('/api/auth/login', { email: 'admin@nuvora.shop', password: 'Admin123!' });
check('login con 2FA sin código -> 401', noCode.status === 401, String(noCode.status));
check('login con 2FA indica requiresTotp', noCode.body?.requiresTotp === true);

// login con código incorrecto
const badCode = await post('/api/auth/login', { email: 'admin@nuvora.shop', password: 'Admin123!', code: '000000' });
check('login con 2FA código incorrecto -> 401', badCode.status === 401, String(badCode.status));

// login con código correcto
const goodCode = await post('/api/auth/login', { email: 'admin@nuvora.shop', password: 'Admin123!', code: currentTotp(setup.body.secret) });
check('login con 2FA código correcto -> 200', goodCode.status === 200, String(goodCode.status));
const cookie2 = (goodCode.headers.get('set-cookie') || '').split(';')[0];

// desactivar 2FA
const off = await post('/api/auth/totp/disable', { password: 'Admin123!', code: currentTotp(setup.body.secret) }, { headers: { Cookie: cookie2 } });
check('totp disable 200', off.status === 200, String(off.status));
const back = await post('/api/auth/login', { email: 'admin@nuvora.shop', password: 'Admin123!' });
check('login tras desactivar 2FA -> 200', back.status === 200, String(back.status));
const adminCookie = (back.headers.get('set-cookie') || '').split(';')[0];

// --- recuperación de contraseña ---
const forgot = await post('/api/auth/password/forgot', { email: 'cliente@nuvora.shop' });
check('forgot 200 (respuesta genérica)', forgot.status === 200, String(forgot.status));
check('forgot no revela si existe (mensaje genérico)', !!forgot.body?.message);
const forgotUnknown = await post('/api/auth/password/forgot', { email: 'nada@example.com' });
check('forgot con correo inexistente -> mismo mensaje', forgotUnknown.body?.message === forgot.body?.message);

// reset con token (modo dev devuelve devLink)
const link = forgot.body?.devLink;
if (link) {
  const token = new URL(link.replace('#/', '')).searchParams.get('reset') || link.split('reset=')[1];
  const reset = await post('/api/auth/password/reset', { token, password: 'NuevaClave123!' });
  check('reset de contraseña 200', reset.status === 200, JSON.stringify(reset.body).slice(0, 120));
  const relogin = await post('/api/auth/login', { email: 'cliente@nuvora.shop', password: 'NuevaClave123!' });
  check('login con nueva contraseña -> 200', relogin.status === 200, String(relogin.status));
  const reuse = await post('/api/auth/password/reset', { token, password: 'OtraClave123!' });
  check('token de reset de un solo uso -> 400', reuse.status === 400, String(reuse.status));
} else {
  check('reset de contraseña (sin devLink)', false, 'no se obtuvo devLink');
}

// --- cupones admin ---
const coupons = await get('/api/admin/coupons', { headers: { Cookie: adminCookie } });
check('admin coupons 200', coupons.status === 200 && Array.isArray(coupons.body?.coupons));
check('cupón BIENVENIDA10 con límite por usuario', coupons.body?.coupons?.find((c) => c.code === 'BIENVENIDA10')?.perUserLimit === 1);
const createCoupon = await post('/api/admin/coupons', { code: 'TEST10', type: 'percent', value: 10, minSubtotal: 10, maxUses: 2, perUserLimit: 1, description: 'Prueba' }, { headers: { Cookie: adminCookie } });
check('admin crea cupón -> 200', createCoupon.status === 200, String(createCoupon.status));
const patchCoupon = await patch('/api/admin/coupons/TEST10', { active: false }, { headers: { Cookie: adminCookie } });
check('admin desactiva cupón', patchCoupon.status === 200 && patchCoupon.body?.coupon?.active === false, String(patchCoupon.status));
const validateDisabled = await post('/api/coupons/validate', { code: 'TEST10', subtotal: 50 });
check('cupón desactivado no valida -> 400', validateDisabled.status === 400, String(validateDisabled.status));

// --- auditoría ---
const auditRes = await get('/api/admin/audit', { headers: { Cookie: adminCookie } });
check('admin audit 200', auditRes.status === 200 && Array.isArray(auditRes.body?.entries));
check('auditoría registra login', auditRes.body?.entries?.some((e) => e.action === 'auth.login'));
check('auditoría registra cupón creado', auditRes.body?.entries?.some((e) => e.action === 'coupon.create'));

// --- respaldos ---
const backups = await get('/api/admin/backups', { headers: { Cookie: adminCookie } });
check('admin backups 200', backups.status === 200 && Array.isArray(backups.body?.backups));
const mkBackup = await post('/api/admin/backups', {}, { headers: { Cookie: adminCookie } });
check('admin crea respaldo -> 200', mkBackup.status === 200 && !!mkBackup.body?.backup?.name, String(mkBackup.status));
const dl = await fetch(base + '/api/admin/backups/' + encodeURIComponent(mkBackup.body.backup.name), { headers: { Cookie: adminCookie } });
check('descarga de respaldo 200', dl.status === 200, String(dl.status));

// --- paginación ---
const orders = await get('/api/admin/orders?page=1&limit=5', { headers: { Cookie: adminCookie } });
check('admin orders paginado', orders.status === 200 && orders.body?.limit === 5 && Array.isArray(orders.body?.orders));
check('admin orders devuelve total/páginas', typeof orders.body?.total === 'number' && typeof orders.body?.pages === 'number');
const customers = await get('/api/admin/customers?page=1&limit=3', { headers: { Cookie: adminCookie } });
check('admin customers paginado', customers.status === 200 && customers.body?.limit === 3);
const prods = await get('/api/admin/products?page=1&limit=5', { headers: { Cookie: adminCookie } });
check('admin products paginado', prods.status === 200 && prods.body?.limit === 5 && prods.body?.products.length <= 5);

// --- admin exige sesión ---
const noAuth = await get('/api/admin/audit');
check('admin audit sin sesión -> 401', noAuth.status === 401, String(noAuth.status));

// --- restauración del estado (la batería cambia contraseñas) ---
if (link) {
  const cli = await post('/api/auth/login', { email: 'cliente@nuvora.shop', password: 'NuevaClave123!' });
  const cliCookie = (cli.headers.get('set-cookie') || '').split(';')[0];
  const restore = await post('/api/auth/password/change', { currentPassword: 'NuevaClave123!', newPassword: 'Cliente123!' }, { headers: { Cookie: cliCookie } });
  check('se restaura la contraseña de demo', restore.status === 200, String(restore.status));
}

console.log(`\nResultados: ${ok} OK, ${fail} fallos`);
process.exit(fail ? 1 : 0);
