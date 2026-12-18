// Nuvora — servidor HTTP + API (Node.js, sin dependencias externas).
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './src/config.js';
import { db, computeDiscount, computeShipping, uniqueOrderCode } from './src/db.js';
import { HttpError } from './src/errors.js';
import { rateLimit, clearRateLimit, sweepRateLimits } from './src/rate-limit.js';
import { generateTotpSecret, verifyTotp, totpUri } from './src/totp.js';
import { mailEnabled, mailProviderLabel } from './src/mailer.js';
import { createBackup, listBackups, backupFilePath, maybeAutoBackup } from './src/backup.js';
import {
  cardPaymentsAvailable, simulatedMode, gatewayConfigured, stripeConfigured, stripePartial, paymentProvider, paymentMode,
  hostedCheckout, verifySignature, verifyStripeSignature, normalizeWebhookStatus, createStripeCheckoutSession,
  parseStripeEvent, expireStripeCheckoutSession,
} from './src/payments.js';
import {
  sendVerification, sendPasswordReset, notifyPasswordChanged, notifyWelcome, notifyNewsletterWelcome,
  notifyOrderCreated, notifyPaymentConfirmed, notifyOrderStatus, notifyTestEmail,
} from './src/notifications.js';
import {
  hashPassword, hashPasswordAsync, verifyPassword, verifyPasswordAsync, hashToken, tokensEqual,
  newToken, parseCookies, sessionCookie, randomCode, slugify, isEmail,
} from './src/auth.js';

// Hash de relleno para que un login con correo inexistente cueste lo mismo que uno real.
const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

// ───────────────────────────── Utilidades ─────────────────────────────

const money = (n) => Math.round(Number(n) * 100) / 100;
const iso = (sqlDate) => (sqlDate ? new Date(`${sqlDate.replace(' ', 'T')}Z`).toISOString() : null);
const safeJson = (text, fallback) => {
  try { return JSON.parse(text); } catch { return fallback; }
};
const isTrue = (v) => v === true || v === 1 || v === '1' || v === 'true';

function isHttps(req) {
  if (req.socket?.encrypted) return true;
  if (!config.trustProxy) return false;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function clientIp(req) {
  if (config.trustProxy) {
    const forwarded = req.headers['x-forwarded-for'];
    if (forwarded) {
      const first = String(forwarded).split(',')[0].trim();
      if (first) return first;
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    let destroyed = false;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (destroyed) return;
      if (size > limit * 10) {
        // Protección contra cuerpos desmesurados: se corta la conexión.
        destroyed = true;
        reject(new HttpError(413, 'La solicitud es demasiado grande.'));
        req.destroy();
        return;
      }
      if (tooLarge) return;
      if (size > limit) {
        // Se sigue drenando el cuerpo para poder responder 413 sin resetear el socket.
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (destroyed) return;
      if (tooLarge) reject(new HttpError(413, 'La solicitud es demasiado grande.'));
      else resolve(Buffer.concat(chunks));
    });
    req.on('error', reject);
  });
}

async function readJson(req, limit = 1024 * 1024) {
  const buf = await readBody(req, limit);
  if (!buf.length) return {};
  let data;
  try {
    data = JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'El cuerpo de la solicitud no es un JSON válido.');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Formato de solicitud inválido.');
  return data;
}

// El límite de peticiones vive en SQLite (src/rate-limit.js): sobrevive a reinicios
// y se comparte entre instancias que usen la misma base de datos.
setInterval(() => sweepRateLimits(), 10 * 60 * 1000).unref();

// ── Registro de auditoría (acciones sensibles) ──
function audit(actor, action, entity = '', details = '', ip = '') {
  try {
    db.prepare(
      'INSERT INTO audit_log (actor_id, actor_email, action, entity, details, ip) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      actor?.id ?? null,
      actor?.email || '',
      String(action).slice(0, 60),
      String(entity).slice(0, 60),
      String(details).slice(0, 400),
      String(ip).slice(0, 64)
    );
  } catch {
    /* la auditoría nunca debe romper la operación */
  }
}

// ───────────────────────────── Serializadores ─────────────────────────────

function serializeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone || '',
    role: row.role,
    emailVerified: row.email_verified !== 0,
    totpEnabled: !!row.totp_enabled,
    mustChangePassword: !!row.must_change_password,
    createdAt: iso(row.created_at),
  };
}

function serializeProduct(row) {
  const price = money(row.price);
  const comparePrice = row.compare_price != null ? money(row.compare_price) : null;
  const discount = comparePrice && comparePrice > price ? Math.round((1 - price / comparePrice) * 100) : 0;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: {
      slug: row.category_slug,
      name: row.category_name,
      emoji: row.category_emoji,
      color: row.category_color,
    },
    description: row.description,
    features: safeJson(row.features, []),
    price,
    comparePrice,
    discount,
    stock: row.stock,
    image: row.image,
    badge: row.badge,
    rating: row.rating,
    reviewCount: row.review_count,
    soldCount: row.sold_count,
    isFeatured: !!row.is_featured,
    isActive: !!row.is_active,
    createdAt: iso(row.created_at),
  };
}

function serializeReview(row, user = null) {
  return {
    id: row.id,
    authorName: row.author_name,
    rating: row.rating,
    comment: row.comment,
    verifiedPurchase: !!row.is_verified,
    createdAt: iso(row.created_at),
    mine: !!(user && row.user_id === user.id),
  };
}

function serializeOrderItems(items = []) {
  return items.map((it) => ({
    productId: it.product_id,
    slug: it.slug || null,
    name: it.name,
    image: it.image,
    price: money(it.price),
    qty: it.qty,
    lineTotal: money(it.line_total),
  }));
}

function serializeOrder(row, items = []) {
  return {
    id: row.id,
    code: row.code,
    userId: row.user_id,
    customer: {
      name: row.customer_name,
      email: row.email,
      phone: row.phone,
      address: row.address,
      city: row.city,
      region: row.region,
      postalCode: row.postal_code,
      notes: row.notes,
    },
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    // URL de la sesión de pago alojada (Stripe Checkout). Solo en la vista completa del pedido.
    checkoutUrl: row.payment_url || null,
    subtotal: money(row.subtotal),
    discount: money(row.discount),
    shipping: money(row.shipping),
    total: money(row.total),
    couponCode: row.coupon_code || '',
    status: row.status,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    cancelReason: row.cancel_reason || '',
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    items: serializeOrderItems(items),
  };
}

// Vista pública: permite seguir el pedido con el código, pero sin datos personales.
function serializePublicOrder(row, items = []) {
  return {
    code: row.code,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    subtotal: money(row.subtotal),
    discount: money(row.discount),
    shipping: money(row.shipping),
    total: money(row.total),
    status: row.status,
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    cancelReason: row.cancel_reason || '',
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    publicView: true,
    items: serializeOrderItems(items),
  };
}

function itemsForOrders(orderIds) {
  if (!orderIds.length) return new Map();
  const placeholders = orderIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT oi.*, p.slug AS slug FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id IN (${placeholders}) ORDER BY oi.id ASC`
    )
    .all(...orderIds);
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.order_id)) map.set(r.order_id, []);
    map.get(r.order_id).push(r);
  }
  return map;
}

function loadOrderByCode(code) {
  const row = db.prepare('SELECT * FROM orders WHERE code = ?').get(String(code).toUpperCase());
  if (!row) return null;
  const items = itemsForOrders([row.id]).get(row.id) || [];
  return serializeOrder(row, items);
}

// ───────────────────────────── Consultas de productos ─────────────────────────────

const PRODUCT_SELECT = `
  SELECT p.*, c.slug AS category_slug, c.name AS category_name, c.emoji AS category_emoji, c.color AS category_color
  FROM products p JOIN categories c ON c.id = p.category_id
`;

const getProductBySlug = (slug) => db.prepare(`${PRODUCT_SELECT} WHERE p.slug = ?`).get(slug);
const getProductById = (id) => db.prepare(`${PRODUCT_SELECT} WHERE p.id = ?`).get(id);

const SORTS = {
  relevance: 'p.is_featured DESC, p.sold_count DESC, p.rating DESC',
  popular: 'p.sold_count DESC, p.rating DESC',
  price_asc: 'p.price ASC',
  price_desc: 'p.price DESC',
  rating: 'p.rating DESC, p.review_count DESC',
  newest: 'p.created_at DESC, p.id DESC',
  discount: 'CASE WHEN p.compare_price > p.price THEN (1 - p.price / p.compare_price) ELSE 0 END DESC, p.sold_count DESC',
};

// ───────────────────────────── Carrito y pedidos ─────────────────────────────

function priceCart(rawItems) {
  const issues = [];
  const merged = new Map();
  if (!Array.isArray(rawItems)) rawItems = [];
  for (const it of rawItems.slice(0, 60)) {
    const id = Number(it?.id ?? it?.productId);
    const qty = Math.floor(Number(it?.qty));
    if (!Number.isInteger(id) || id <= 0 || !Number.isFinite(qty) || qty <= 0) continue;
    merged.set(id, Math.min(99, (merged.get(id) || 0) + qty));
  }
  const items = [];
  for (const [id, requested] of merged) {
    const row = getProductById(id);
    if (!row || !row.is_active) {
      issues.push({ productId: id, type: 'removed', message: 'Un producto ya no está disponible y se quitó del carrito.' });
      continue;
    }
    if (row.stock <= 0) {
      issues.push({ productId: id, name: row.name, type: 'removed', message: `“${row.name}” se agotó y se quitó del carrito.` });
      continue;
    }
    let qty = requested;
    if (qty > row.stock) {
      issues.push({
        productId: id, name: row.name, type: 'adjusted',
        message: `Solo quedan ${row.stock} piezas de “${row.name}”. Ajustamos la cantidad.`,
      });
      qty = row.stock;
    }
    items.push({
      productId: id,
      slug: row.slug,
      name: row.name,
      image: row.image,
      price: money(row.price),
      comparePrice: row.compare_price != null ? money(row.compare_price) : null,
      stock: row.stock,
      qty,
      lineTotal: money(row.price * qty),
    });
  }
  const subtotal = money(items.reduce((sum, i) => sum + i.lineTotal, 0));
  const count = items.reduce((sum, i) => sum + i.qty, 0);
  return { items, subtotal, count, issues, normalized: items.map((i) => ({ id: i.productId, qty: i.qty })) };
}

function findCoupon(code) {
  if (!code) return null;
  const coupon = db.prepare('SELECT * FROM coupons WHERE code = ? AND active = 1').get(String(code).trim().toUpperCase());
  if (!coupon) return null;
  if (coupon.expires_at && Date.parse(coupon.expires_at) < Date.now()) return null;
  if (coupon.max_uses > 0 && coupon.used_count >= coupon.max_uses) return null;
  return coupon;
}

function couponUsedBy(couponCode, email) {
  if (!email) return 0;
  return db
    .prepare('SELECT COUNT(*) AS n FROM coupon_redemptions WHERE coupon_code = ? AND email = ?')
    .get(couponCode, String(email).toLowerCase()).n;
}

function couponDiscountOrThrow(code, subtotal, context = {}) {
  if (!code) return { code: '', discount: 0 };
  const coupon = findCoupon(code);
  if (!coupon) throw new HttpError(400, 'El cupón no existe o ya no está vigente.');
  if (subtotal < coupon.min_subtotal) {
    throw new HttpError(400, `El cupón ${coupon.code} requiere una compra mínima de $${coupon.min_subtotal.toFixed(2)}.`);
  }
  if (coupon.per_user_limit > 0 && context.email && couponUsedBy(coupon.code, context.email) >= coupon.per_user_limit) {
    throw new HttpError(400, `El cupón ${coupon.code} ya se usó en tu cuenta.`);
  }
  return { code: coupon.code, discount: computeDiscount(coupon, subtotal) };
}

// ───────────────────────────── Sesiones ─────────────────────────────

function currentUser(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const token = cookies[config.cookieName];
  if (!token) return null;
  const tokenHash = hashToken(token);
  const session = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(tokenHash);
  if (!session) return null;
  if (session.expires_at < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id);
  if (!user) return null;
  // Se devuelve la fila cruda: cada endpoint que la expone al cliente pasa por serializeUser(),
  // que solo expone campos concretos (nunca el hash de contraseña ni el secreto TOTP).
  return { ...user, _sessionHash: tokenHash };
}

function createSession(userId) {
  const token = newToken();
  const maxAgeMs = config.sessionDays * 24 * 60 * 60 * 1000;
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hashToken(token), userId, Date.now() + maxAgeMs);
  return { token, maxAgeSeconds: Math.floor(maxAgeMs / 1000) };
}

function sessionSetCookie(req, res, token, maxAgeSeconds) {
  const secure = config.cookieSecure || isHttps(req);
  res.setHeader('Set-Cookie', sessionCookie(config.cookieName, token, maxAgeSeconds, secure));
}

// ───────────────────────────── Router ─────────────────────────────

const routes = [];
function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const source = pattern
    .split('/')
    .map((seg) => {
      if (seg.startsWith(':')) {
        keys.push(seg.slice(1));
        return '([^/]+)';
      }
      return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  routes.push({ method, regex: new RegExp(`^${source}$`), keys, handler, opts });
}

// ── Config pública y categorías ──
route('GET', '/api/config', () => {
  const cats = db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = 1) AS count
       FROM categories c ORDER BY c.sort ASC`
    )
    .all();
  return {
    brand: config.brand,
    currency: config.currency,
    locale: config.locale,
    shipping: config.shipping,
    lowStockThreshold: config.lowStockThreshold,
    reviewsPerProduct: 30,
    demoMode: config.demoMode,
    // Estado real de los medios de pago (el frontend no ofrece tarjeta si no está disponible).
    payments: {
      cardAvailable: cardPaymentsAvailable(),
      simulated: simulatedMode(),
      provider: paymentProvider(),
      // true con Stripe Checkout: el cliente paga en la página segura de Stripe (no se piden datos de tarjeta aquí).
      hostedCheckout: hostedCheckout(),
      reservationHours: config.reservationHours,
      // Datos para transferencias bancarias (se muestran en el pedido y en los correos).
      bankTransfer: config.bankTransfer,
    },
    mailEnabled: mailEnabled(),
    // Las credenciales de demostración solo se publican en modo demo.
    demo: config.demoMode
      ? {
          customer: { email: config.seedCustomer.email, password: config.seedCustomer.password },
          admin: { email: config.seedAdmin.email, password: config.seedAdmin.password },
        }
      : null,
    categories: cats.map((c) => ({ slug: c.slug, name: c.name, emoji: c.emoji, color: c.color, description: c.description, count: c.count })),
  };
});

// ── Catálogo ──
route('GET', '/api/products', ({ query }) => {
  const where = ['p.is_active = 1'];
  const params = [];

  const q = (query.get('q') || '').trim().slice(0, 80);
  if (q) {
    const like = `%${q.replace(/[%_]/g, '')}%`;
    where.push('(p.name LIKE ? OR p.description LIKE ? OR c.name LIKE ?)');
    params.push(like, like, like);
  }
  const category = (query.get('category') || '').trim();
  if (category) {
    where.push('c.slug = ?');
    params.push(category);
  }
  const min = Number(query.get('min'));
  if (Number.isFinite(min) && query.get('min') !== null && query.get('min') !== '') {
    where.push('p.price >= ?');
    params.push(min);
  }
  const max = Number(query.get('max'));
  if (Number.isFinite(max) && query.get('max') !== null && query.get('max') !== '') {
    where.push('p.price <= ?');
    params.push(max);
  }
  const rating = Number(query.get('rating'));
  if (Number.isFinite(rating) && rating > 0) {
    where.push('p.rating >= ?');
    params.push(rating);
  }
  if (isTrue(query.get('inStock'))) where.push('p.stock > 0');
  if (isTrue(query.get('featured'))) where.push('p.is_featured = 1');
  if (isTrue(query.get('onSale'))) where.push('p.compare_price IS NOT NULL AND p.compare_price > p.price');

  const sortKey = SORTS[query.get('sort')] ? query.get('sort') : 'relevance';
  const limit = Math.min(48, Math.max(1, Math.floor(Number(query.get('limit')) || 12)));
  // Cota superior para evitar OFFSET desmesurados y errores 500 en SQLite.
  const page = Math.min(10000, Math.max(1, Math.floor(Number(query.get('page')) || 1)));
  const whereSql = where.join(' AND ');

  const total = db
    .prepare(`SELECT COUNT(*) AS n FROM products p JOIN categories c ON c.id = p.category_id WHERE ${whereSql}`)
    .get(...params).n;
  const rows = db
    .prepare(`${PRODUCT_SELECT} WHERE ${whereSql} ORDER BY ${SORTS[sortKey]} LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);

  return {
    items: rows.map(serializeProduct),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    limit,
    sort: sortKey,
  };
});

route('GET', '/api/products/:slug', ({ params, user }) => {
  const row = getProductBySlug(params.slug);
  if (!row || !row.is_active) throw new HttpError(404, 'Producto no encontrado.');
  const reviews = db
    .prepare('SELECT * FROM reviews WHERE product_id = ? ORDER BY created_at DESC, id DESC LIMIT 30')
    .all(row.id)
    .map((r) => serializeReview(r, user));
  const breakdownRows = db.prepare('SELECT rating, COUNT(*) AS n FROM reviews WHERE product_id = ? GROUP BY rating').all(row.id);
  const breakdown = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  for (const b of breakdownRows) breakdown[b.rating] = b.n;
  const related = db
    .prepare(`${PRODUCT_SELECT} WHERE p.category_id = ? AND p.id != ? AND p.is_active = 1 ORDER BY p.sold_count DESC LIMIT 4`)
    .all(row.category_id, row.id)
    .map(serializeProduct);
  return { product: serializeProduct(row), reviews, breakdown, related };
});

route(
  'POST',
  '/api/products/:slug/reviews',
  ({ params, body, user, ip }) => {
    rateLimit(`review:${ip}`, 12, 10 * 60 * 1000);
    const row = getProductBySlug(params.slug);
    if (!row || !row.is_active) throw new HttpError(404, 'Producto no encontrado.');
    const rating = Number(body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new HttpError(400, 'Selecciona una calificación de 1 a 5 estrellas.');
    const comment = String(body.comment || '').trim();
    if (comment.length < 5) throw new HttpError(400, 'Escribe un comentario de al menos 5 caracteres.');
    if (comment.length > 700) throw new HttpError(400, 'El comentario no puede superar los 700 caracteres.');
    const existing = db.prepare('SELECT id FROM reviews WHERE product_id = ? AND user_id = ?').get(row.id, user.id);
    if (existing) throw new HttpError(409, 'Ya publicaste una reseña para este producto.');
    // Compra verificada: el usuario debe tener un pedido no cancelado que incluya el producto.
    const purchased = db
      .prepare(
        `SELECT 1 FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE oi.product_id = ? AND o.user_id = ? AND o.status != 'cancelado' LIMIT 1`
      )
      .get(row.id, user.id);

    db.prepare('INSERT INTO reviews (product_id, user_id, author_name, rating, comment, is_verified) VALUES (?, ?, ?, ?, ?, ?)').run(
      row.id,
      user.id,
      user.name,
      rating,
      comment,
      purchased ? 1 : 0
    );
    const agg = db.prepare('SELECT AVG(rating) AS avg, COUNT(*) AS n FROM reviews WHERE product_id = ?').get(row.id);
    db.prepare('UPDATE products SET rating = ?, review_count = ? WHERE id = ?').run(Math.round(agg.avg * 10) / 10, agg.n, row.id);
    const updated = getProductById(row.id);
    return { ok: true, rating: updated.rating, reviewCount: updated.review_count };
  },
  { auth: true }
);

// ── Carrito (precios y stock siempre desde el servidor) ──
route('POST', '/api/cart', ({ body }) => {
  const cart = priceCart(body.items);
  return cart;
});

route('POST', '/api/coupons/validate', ({ body, ip }) => {
  rateLimit(`coupon:${ip}`, 30, 10 * 60 * 1000);
  if (typeof body.code !== 'string') throw new HttpError(400, 'Código de cupón no válido.');
  const subtotal = Math.max(0, Number(body.subtotal) || 0);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const coupon = findCoupon(body.code);
  if (!coupon) throw new HttpError(400, 'El cupón no existe o ya no está vigente.');
  if (subtotal < coupon.min_subtotal) {
    throw new HttpError(400, `El cupón ${coupon.code} requiere una compra mínima de $${coupon.min_subtotal.toFixed(2)}.`);
  }
  if (coupon.per_user_limit > 0 && email && couponUsedBy(coupon.code, email) >= coupon.per_user_limit) {
    throw new HttpError(400, `El cupón ${coupon.code} ya se usó en tu cuenta.`);
  }
  return { valid: true, code: coupon.code, discount: computeDiscount(coupon, subtotal), description: coupon.description };
});

// ── Autenticación ──
const RESET_TOKEN_MINUTES = 60;

// Genera un token de un solo uso. En la base de datos solo se guarda su hash.
function issueSingleUseToken(table, userId, purpose) {
  const token = newToken();
  const expiresAt = Date.now() + RESET_TOKEN_MINUTES * 60 * 1000;
  if (table === 'password_resets') {
    db.prepare('INSERT INTO password_resets (user_id, token_hash, expires_at, used) VALUES (?, ?, ?, 0)').run(
      userId,
      hashToken(token),
      expiresAt
    );
  } else {
    db.prepare('INSERT INTO email_tokens (user_id, token_hash, purpose, expires_at, used) VALUES (?, ?, ?, ?, 0)').run(
      userId,
      hashToken(token),
      purpose,
      expiresAt
    );
  }
  return token;
}

// Consume un token de un solo uso: devuelve el usuario o null.
function consumeSingleUseToken(table, token, purpose = null) {
  if (!token) return null;
  const tokenHash = hashToken(token);
  const sql = table === 'password_resets'
    ? db.prepare('SELECT * FROM password_resets WHERE token_hash = ?').get(tokenHash)
    : db.prepare('SELECT * FROM email_tokens WHERE token_hash = ? AND purpose = ?').get(tokenHash, purpose);
  if (!sql || sql.used) return null;
  if (sql.expires_at < Date.now()) return null;
  db.prepare(`UPDATE ${table} SET used = 1 WHERE id = ?`).run(sql.id);
  return db.prepare('SELECT * FROM users WHERE id = ?').get(sql.user_id) || null;
}

function publicUrl(req) {
  if (config.publicUrl) return config.publicUrl;
  const host = req?.headers?.host || `127.0.0.1:${config.port}`;
  const proto = isHttps(req) ? 'https' : 'http';
  return `${proto}://${host}`;
}

// Enlaces de seguimiento de pedidos: URL completa con el token de la vista privada.
function orderLinkBase(req = null) {
  if (req) return publicUrl(req);
  if (config.publicUrl) return config.publicUrl;
  const host = config.host === '0.0.0.0' || config.host === '::' ? '127.0.0.1' : config.host;
  return `http://${host}:${config.port}`;
}

function orderTrackingUrl(orderRow, req = null) {
  const code = encodeURIComponent(orderRow.code);
  const token = orderRow.public_token ? `?token=${encodeURIComponent(orderRow.public_token)}` : '';
  return `${orderLinkBase(req)}/#/pedido/${code}${token}`;
}

// Correos de cuenta: las plantillas viven en src/emails.js y el envío en src/notifications.js.
async function sendVerificationEmail(user, token, req) {
  const link = `${publicUrl(req)}/#/acceso?verificar=${encodeURIComponent(token)}`;
  return sendVerification(user, link, RESET_TOKEN_MINUTES);
}

async function sendResetEmail(user, token, req) {
  const link = `${publicUrl(req)}/#/acceso?reset=${encodeURIComponent(token)}`;
  return sendPasswordReset(user, link, RESET_TOKEN_MINUTES);
}

route(
  'POST',
  '/api/auth/register',
  async ({ body, req, res, ip }) => {
    rateLimit(`register:${ip}`, 10, 30 * 60 * 1000);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (name.length < 2 || name.length > 70) throw new HttpError(400, 'Escribe tu nombre completo (2 a 70 caracteres).');
    if (!isEmail(email)) throw new HttpError(400, 'Escribe un correo electrónico válido.');
    if (password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres.');
    if (password.length > 100) throw new HttpError(400, 'La contraseña es demasiado larga.');
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'Ya existe una cuenta con ese correo.');
    const needsVerification = config.requireEmailVerification && mailEnabled();
    const result = db
      .prepare('INSERT INTO users (name, email, password_hash, role, email_verified) VALUES (?, ?, ?, ?, ?)')
      .run(name, email, await hashPasswordAsync(password), 'customer', needsVerification ? 0 : 1);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(result.lastInsertRowid));
    audit({ id: user.id, email: user.email }, 'auth.register', user.email, '', ip);
    if (needsVerification) {
      const token = issueSingleUseToken('email_tokens', user.id, 'verify');
      await sendVerificationEmail(user, token, req);
      return { user: serializeUser(user), verificationRequired: true };
    }
    const session = createSession(user.id);
    sessionSetCookie(req, res, session.token, session.maxAgeSeconds);
    await notifyWelcome(user);
    return { user: serializeUser(user) };
  }
);

route(
  'POST',
  '/api/auth/login',
  async ({ body, req, res, ip }) => {
    rateLimit(`login:${ip}`, 15, 10 * 60 * 1000);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    // Límite por cuenta: frena la fuerza bruta aunque se rote de IP.
    rateLimit(`login-cuenta:${email || 'sin-correo'}`, 10, 15 * 60 * 1000);
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    let valid = false;
    if (row) valid = await verifyPasswordAsync(password, row.password_hash);
    else await verifyPasswordAsync(password, DUMMY_PASSWORD_HASH); // iguala tiempos de respuesta
    if (!row || !valid) throw new HttpError(401, 'Correo o contraseña incorrectos.');
    if (!row.email_verified) {
      throw new HttpError(403, 'Verifica tu correo electrónico para poder entrar.', { verificationRequired: true });
    }
    // Verificación en dos pasos (TOTP) para las cuentas con 2FA activado.
    if (row.totp_enabled) {
      const code = String(body.code || '').trim();
      if (!code) {
        throw new HttpError(401, 'Introduce el código de verificación de tu app de autenticación.', { requiresTotp: true });
      }
      if (!verifyTotp(row.totp_secret, code)) {
        rateLimit(`totp:${row.id}`, 6, 10 * 60 * 1000);
        throw new HttpError(401, 'El código de verificación no es válido.');
      }
    }
    clearRateLimit(`login-cuenta:${email}`);
    const session = createSession(row.id);
    sessionSetCookie(req, res, session.token, session.maxAgeSeconds);
    audit({ id: row.id, email: row.email }, 'auth.login', row.email, '', ip);
    return { user: serializeUser(row) };
  }
);

route('POST', '/api/auth/logout', ({ req, res, user, ip }) => {
  if (user?._sessionHash) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(user._sessionHash);
  sessionSetCookie(req, res, '', 0);
  audit(user, 'auth.logout', user?.email || '', '', ip);
  return { ok: true };
});

route('GET', '/api/auth/me', ({ user }) => ({ user: user ? serializeUser(user) : null }));

// ── Recuperación de contraseña ──
route('POST', '/api/auth/password/forgot', async ({ body, req, ip }) => {
  rateLimit(`forgot:${ip}`, 5, 30 * 60 * 1000);
  const email = String(body.email || '').trim().toLowerCase();
  if (!isEmail(email)) throw new HttpError(400, 'Escribe un correo electrónico válido.');
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  // Respuesta idéntica exista o no la cuenta: no se enumeran correos.
  const response = { ok: true, message: 'Si el correo está registrado, te enviamos un enlace para restablecer la contraseña.' };
  if (!user) return response;
  rateLimit(`forgot-cuenta:${email}`, 5, 60 * 60 * 1000);
  const token = issueSingleUseToken('password_resets', user.id, 'reset');
  const sent = await sendResetEmail(user, token, req);
  audit({ id: user.id, email: user.email }, 'auth.reset.request', user.email, '', ip);
  if (!sent.delivered && !config.isProduction) {
    // Sin proveedor de correo, en desarrollo se muestra el enlace para poder probarlo.
    response.devLink = `${publicUrl(req)}/#/acceso?reset=${encodeURIComponent(token)}`;
  }
  return response;
});

route('POST', '/api/auth/password/reset', async ({ body, req, res, ip }) => {
  rateLimit(`reset:${ip}`, 10, 30 * 60 * 1000);
  const token = String(body.token || '');
  const password = String(body.password || '');
  if (password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres.');
  if (password.length > 100) throw new HttpError(400, 'La contraseña es demasiado larga.');
  const user = consumeSingleUseToken('password_resets', token, 'reset');
  if (!user) throw new HttpError(400, 'El enlace no es válido o ya caducó. Solicita uno nuevo.');
  db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = datetime('now') WHERE id = ?").run(
    await hashPasswordAsync(password),
    user.id
  );
  // Cierra todas las sesiones abiertas de la cuenta.
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
  audit({ id: user.id, email: user.email }, 'auth.reset.done', user.email, '', ip);
  await notifyPasswordChanged(user);
  return { ok: true, message: 'Contraseña actualizada. Ya puedes iniciar sesión.' };
});

// ── Verificación de correo ──
route('POST', '/api/auth/verify-email', async ({ body, ip }) => {
  rateLimit(`verify:${ip}`, 20, 30 * 60 * 1000);
  const token = String(body.token || '');
  const user = consumeSingleUseToken('email_tokens', token, 'verify');
  if (!user) throw new HttpError(400, 'El enlace no es válido o ya caducó.');
  db.prepare('UPDATE users SET email_verified = 1 WHERE id = ?').run(user.id);
  audit({ id: user.id, email: user.email }, 'auth.verify', user.email, '', ip);
  await notifyWelcome(user);
  return { ok: true, message: '¡Correo verificado! Ya puedes iniciar sesión.' };
});

route('POST', '/api/auth/resend-verification', async ({ body, req, ip }) => {
  rateLimit(`resend-verify:${ip}`, 5, 30 * 60 * 1000);
  const email = String(body.email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ? AND email_verified = 0').get(email);
  const response = { ok: true, message: 'Si la cuenta existe y no está verificada, te enviamos un nuevo enlace.' };
  if (!user) return response;
  const token = issueSingleUseToken('email_tokens', user.id, 'verify');
  const sent = await sendVerificationEmail(user, token, req);
  if (!sent.delivered && !config.isProduction) {
    response.devLink = `${publicUrl(req)}/#/acceso?verificar=${encodeURIComponent(token)}`;
  }
  return response;
});

// ── Cambio de contraseña con la sesión activa ──
route('POST', '/api/auth/password/change', async ({ body, user, ip }) => {
  rateLimit(`pass-change:${user.id}`, 5, 30 * 60 * 1000);
  const current = String(body.currentPassword || '');
  const next = String(body.newPassword || '');
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  if (!row || !(await verifyPasswordAsync(current, row.password_hash))) {
    throw new HttpError(401, 'La contraseña actual no es correcta.');
  }
  if (next.length < 8) throw new HttpError(400, 'La nueva contraseña debe tener al menos 8 caracteres.');
  if (next.length > 100) throw new HttpError(400, 'La contraseña es demasiado larga.');
  if (await verifyPasswordAsync(next, row.password_hash)) {
    throw new HttpError(400, 'La nueva contraseña debe ser distinta de la actual.');
  }
  db.prepare("UPDATE users SET password_hash = ?, must_change_password = 0, password_changed_at = datetime('now') WHERE id = ?").run(
    await hashPasswordAsync(next),
    user.id
  );
  // Cierra el resto de sesiones (la actual sigue vigente).
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(user.id, user._sessionHash);
  audit(user, 'auth.password.change', user.email, '', ip);
  await notifyPasswordChanged(user);
  return { ok: true, message: 'Contraseña actualizada.' };
}, { auth: true });

// ── Verificación en dos pasos (TOTP) ──
route('POST', '/api/auth/totp/setup', ({ user }) => {
  const secret = generateTotpSecret();
  // El secreto queda pendiente hasta que el usuario lo confirme con un código válido.
  db.prepare('UPDATE users SET totp_secret = ?, totp_enabled = 0 WHERE id = ?').run(secret, user.id);
  return {
    secret,
    uri: totpUri(user.email, secret, config.brand.name),
    digits: 6,
    period: 30,
    issuer: config.brand.name,
  };
}, { auth: true });

route('POST', '/api/auth/totp/enable', ({ body, user, ip }) => {
  rateLimit(`totp-setup:${user.id}`, 8, 15 * 60 * 1000);
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  if (!row?.totp_secret) throw new HttpError(400, 'Genera primero un secreto de verificación.');
  const code = String(body.code || '').trim();
  if (!verifyTotp(row.totp_secret, code)) throw new HttpError(400, 'El código no es válido. Revisa la hora del teléfono y vuelve a intentarlo.');
  db.prepare('UPDATE users SET totp_enabled = 1 WHERE id = ?').run(user.id);
  audit(user, 'auth.totp.enable', user.email, '', ip);
  return { ok: true, message: 'Verificación en dos pasos activada.' };
}, { auth: true });

route('POST', '/api/auth/totp/disable', async ({ body, user, ip }) => {
  rateLimit(`totp-off:${user.id}`, 5, 30 * 60 * 1000);
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  if (!row) throw new HttpError(404, 'Cuenta no encontrada.');
  if (!(await verifyPasswordAsync(String(body.password || ''), row.password_hash))) {
    throw new HttpError(401, 'La contraseña no es correcta.');
  }
  if (row.totp_enabled && !verifyTotp(row.totp_secret, String(body.code || '').trim())) {
    throw new HttpError(400, 'El código de verificación no es válido.');
  }
  db.prepare('UPDATE users SET totp_enabled = 0, totp_secret = NULL WHERE id = ?').run(user.id);
  audit(user, 'auth.totp.disable', user.email, '', ip);
  return { ok: true, message: 'Verificación en dos pasos desactivada.' };
}, { auth: true });

// ── Pedidos ──
const PAYMENT_METHODS = ['card', 'cod', 'transfer'];
const ORDER_STATUSES = ['pendiente', 'preparando', 'enviado', 'entregado', 'cancelado'];

function validateCard(card) {
  const number = String(card?.number || '').replace(/\s|-/g, '');
  const holder = String(card?.holder || '').trim();
  const expiry = String(card?.expiry || '').trim();
  const cvv = String(card?.cvv || '').trim();
  if (!/^\d{13,19}$/.test(number)) throw new HttpError(400, 'El número de tarjeta no es válido.');
  if (holder.length < 3) throw new HttpError(400, 'Escribe el nombre tal como aparece en la tarjeta.');
  const m = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(expiry);
  if (!m) throw new HttpError(400, 'La fecha de vencimiento debe tener el formato MM/AA.');
  const exp = new Date(2000 + Number(m[2]), Number(m[1]), 0, 23, 59, 59);
  if (exp < new Date()) throw new HttpError(400, 'La tarjeta está vencida.');
  if (!/^\d{3,4}$/.test(cvv)) throw new HttpError(400, 'El código CVV no es válido.');
  return number.slice(-4);
}

route(
  'POST',
  '/api/orders',
  async ({ body, user, req, ip }) => {
    rateLimit(`order:${ip}`, 30, 10 * 60 * 1000);
    const c = body.customer || {};
    const customer = {
      name: String(c.name || '').trim(),
      email: String(c.email || '').trim().toLowerCase(),
      phone: String(c.phone || '').trim(),
      address: String(c.address || '').trim(),
      city: String(c.city || '').trim(),
      region: String(c.region || '').trim(),
      postalCode: String(c.postalCode || '').trim(),
      notes: String(c.notes || '').trim(),
    };
    if (customer.name.length < 2 || customer.name.length > 100) throw new HttpError(400, 'Escribe el nombre completo de quien recibe.');
    if (!isEmail(customer.email)) throw new HttpError(400, 'Escribe un correo electrónico válido.');
    if (customer.phone.replace(/\D/g, '').length < 7 || customer.phone.length > 30) throw new HttpError(400, 'Escribe un teléfono de contacto válido.');
    if (customer.address.length < 5 || customer.address.length > 220) throw new HttpError(400, 'Escribe la dirección de envío completa.');
    if (customer.city.length < 2 || customer.city.length > 90) throw new HttpError(400, 'Escribe la ciudad de envío.');
    if (customer.region.length > 90) throw new HttpError(400, 'El estado/región es demasiado largo.');
    if (customer.postalCode.length > 15) throw new HttpError(400, 'El código postal no es válido.');
    if (customer.notes.length > 500) throw new HttpError(400, 'Las notas de entrega son demasiado largas.');

    const method = String(body.payment?.method || '');
    if (!PAYMENT_METHODS.includes(method)) throw new HttpError(400, 'Selecciona un método de pago válido.');
    // Con Stripe Checkout los datos de la tarjeta se introducen en la página segura de Stripe:
    // la tienda no los recibe ni los valida. Sin Stripe se validan localmente.
    const hosted = hostedCheckout();
    if (method === 'card') {
      if (!hosted) validateCard(body.payment?.card);
      // En producción no se acepta "pago con tarjeta" si no hay pasarela real configurada:
      // marcar un pedido como pagado sin cobrar sería un fraude.
      if (!cardPaymentsAvailable()) {
        throw new HttpError(
          503,
          'El pago con tarjeta no está disponible en este momento. Elige contra entrega o transferencia.'
        );
      }
    }

    // Límite de pedidos sin pago por correo: evita que un atacante agote el inventario
    // con pedidos falsos de contra entrega, transferencia o sesiones de pago abandonadas.
    if (method !== 'card' || hosted) {
      const pending = db
        .prepare(
          "SELECT COUNT(*) AS n FROM orders WHERE email = ? AND payment_status = 'pendiente' AND status != 'cancelado' AND created_at >= datetime('now','-1 day')"
        )
        .get(customer.email).n;
      if (pending >= config.maxUnpaidOrdersPerEmail) {
        throw new HttpError(429, 'Tienes varios pedidos pendientes de pago. Espera a que se confirmen antes de hacer otro.');
      }
    }

    const couponCode = String(body.coupon || '').trim().toUpperCase();

    let orderId = null;
    let publicToken = null;
    let appliedCoupon = '';
    db.exec('BEGIN IMMEDIATE');
    try {
      const cart = priceCart(body.items);
      if (!cart.items.length) throw new HttpError(400, 'Tu carrito está vacío.');
      if (cart.issues.length) {
        throw new HttpError(409, 'Algunos productos cambiaron de precio o disponibilidad. Revisa tu carrito antes de confirmar.', {
          issues: cart.issues,
        });
      }
      const subtotal = cart.subtotal;
      const applied = couponDiscountOrThrow(couponCode, subtotal, { email: customer.email });
      appliedCoupon = applied.code;
      const discount = applied.discount;
      const shipping = money(computeShipping(money(subtotal - discount)));
      const total = money(subtotal - discount + shipping);
      // El pago solo se marca como "pagado" si la pasarela lo confirma (o en modo simulación
      // de desarrollo). Con una pasarela real el estado final lo decide el webhook firmado.
      const paidNow = method === 'card' && simulatedMode();
      const paymentStatus = paidNow ? 'pagado' : 'pendiente';
      const status = paidNow ? 'preparando' : 'pendiente';
      // Reserva de stock: los pedidos sin pago verificado liberan el inventario pasado un plazo.
      const reservationExpires = paidNow ? null : Date.now() + config.reservationHours * 60 * 60 * 1000;

      const orderCode = uniqueOrderCode();
      // Token de seguimiento: permite ver el pedido completo sin exponer datos personales.
      publicToken = newToken();
      const result = db
        .prepare(
          `INSERT INTO orders (code, public_token, user_id, customer_name, email, phone, address, city, region, postal_code, notes, payment_method, payment_status, subtotal, discount, shipping, total, coupon_code, status, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          orderCode, publicToken, user?.id ?? null, customer.name, customer.email, customer.phone, customer.address, customer.city,
          customer.region, customer.postalCode, customer.notes, method, paymentStatus, subtotal, discount, shipping, total,
          appliedCoupon, status, reservationExpires
        );
      orderId = Number(result.lastInsertRowid);
      const insItem = db.prepare('INSERT INTO order_items (order_id, product_id, name, image, price, qty, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)');
      const decStock = db.prepare('UPDATE products SET stock = stock - ?, sold_count = sold_count + ? WHERE id = ? AND stock >= ? AND is_active = 1');
      for (const item of cart.items) {
        const upd = decStock.run(item.qty, item.qty, item.productId, item.qty);
        if (upd.changes !== 1) throw new HttpError(409, `“${item.name}” ya no tiene existencias suficientes.`);
        insItem.run(orderId, item.productId, item.name, item.image, item.price, item.qty, item.lineTotal);
      }
      if (appliedCoupon) {
        db.prepare('INSERT INTO coupon_redemptions (coupon_code, email, user_id, order_id) VALUES (?, ?, ?, ?)').run(
          appliedCoupon,
          customer.email,
          user?.id ?? null,
          orderId
        );
        db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE code = ?').run(appliedCoupon);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    let row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    let items = itemsForOrders([orderId]).get(orderId) || [];
    let checkoutUrl = '';

    // Pago con tarjeta mediante Stripe Checkout: se crea la sesión alojada y se guarda su URL.
    // Si Stripe no responde o rechaza la creación, se deshace el pedido por completo
    // (stock, cupón y registro) para que el cliente pueda reintentar sin efectos colaterales.
    if (method === 'card' && hosted) {
      const base = publicUrl(req);
      const codeParam = encodeURIComponent(row.code);
      const tokenParam = encodeURIComponent(publicToken);
      const session = await createStripeCheckoutSession({
        orderCode: row.code,
        amount: money(row.total),
        customerEmail: customer.email,
        description: `${items.reduce((sum, it) => sum + it.qty, 0)} artículo(s) · Envío a ${customer.city}`,
        successUrl: `${base}/#/pedido/${codeParam}?token=${tokenParam}&nuevo=1`,
        cancelUrl: `${base}/#/pedido/${codeParam}?token=${tokenParam}&pago=cancelado`,
      });
      if (!session.ok) {
        try {
          rollbackOrderCreation(orderId);
        } catch (rollbackErr) {
          console.error(`[pagos] No se pudo deshacer el pedido ${row.code} tras fallar Stripe:`, rollbackErr.message);
        }
        audit(user, 'order.payment.failed', row.code, String(session.error || 'stripe_error').slice(0, 80), ip);
        console.error(`[pagos] Stripe rechazó la sesión de ${row.code}: ${session.error || 'error'} ${session.detail || ''}`.trim());
        throw new HttpError(502, 'No se pudo iniciar el pago con tarjeta en la pasarela. No se realizó ningún cargo; inténtalo de nuevo en unos momentos.');
      }
      db.prepare("UPDATE orders SET payment_ref = ?, payment_url = ?, updated_at = datetime('now') WHERE id = ?").run(
        String(session.id || '').slice(0, 200),
        String(session.url),
        orderId
      );
      checkoutUrl = String(session.url);
      row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
      items = itemsForOrders([orderId]).get(orderId) || [];
      audit(user, 'order.payment.session', row.code, 'stripe checkout', ip);
    }

    const orderJson = serializeOrder(row, items);
    audit(user, 'order.create', row.code, `${method} · ${money(row.total)}`, ip);

    // Correos del pedido: confirmación al cliente (+ aviso interno si ORDER_NOTIFY_EMAIL está definido).
    // Un fallo de correo nunca invalida el pedido: los envíos registran el error y continúan.
    try {
      await notifyOrderCreated({
        order: orderJson,
        orderUrl: orderTrackingUrl(row, req),
        paymentLink: checkoutUrl,
      });
    } catch (err) {
      console.error(`[correo] No se pudo notificar el pedido ${row.code}:`, err?.message || err);
    }

    return { order: orderJson, publicToken };
  }
);

// ── Webhook de la pasarela de pago ──
// Soporta dos proveedores:
//  · Stripe (cabecera Stripe-Signature: t=<timestamp>,v1=<HMAC-SHA256 de "t.cuerpo">): eventos
//    checkout.session.completed / async_payment_succeeded / async_payment_failed / expired,
//    payment_intent.payment_failed y charge.refunded.
//  · Pasarela genérica (X-Payment-Signature: sha256=<HMAC-SHA256 del cuerpo con PAYMENT_WEBHOOK_SECRET>):
//    cuerpo { "orderCode": "NV-XXXXXX", "status": "paid|failed|refunded|expired", "transactionId": "..." }.

function findOrderByPaymentRef(paymentRef) {
  if (!paymentRef) return null;
  return db
    .prepare("SELECT * FROM orders WHERE payment_ref = ? AND payment_ref != '' ORDER BY id DESC LIMIT 1")
    .get(String(paymentRef).slice(0, 200)) || null;
}

// Aplica un cambio de estado de pago procedente de una pasarela. Es idempotente: repetir el
// mismo webhook no duplica correos ni altera un pedido ya confirmado. Devuelve { ok, ignored? }.
async function applyPaymentStatus({ order, status, reason = '', paymentRef = '', provider = '', eventType = '', req = null, ip = '' }) {
  const detail = [status, eventType].filter(Boolean).join(' · ') || status || '';
  if (order.status === 'cancelado') {
    audit(null, 'payment.webhook.ignored', order.code, detail ? `${detail} · pedido cancelado` : 'pedido cancelado', ip);
    return { ok: true, ignored: 'pedido cancelado' };
  }

  if (status === 'expirado') {
    // Solo caduca un pedido que sigue pendiente de pago; un pedido ya pagado no se toca.
    if (order.status !== 'pendiente' || order.payment_status !== 'pendiente') {
      audit(null, 'payment.webhook.ignored', order.code, `${detail} · no pendiente`, ip);
      return { ok: true, ignored: 'el pedido no está pendiente de pago' };
    }
    const reasonText = String(reason || 'La sesión de pago expiró sin completarse.').slice(0, 300);
    // La sesión ya expiró en Stripe (evento checkout.session.expired) o es una pasarela genérica:
    // no hace falta volver a llamar a la API para expirarla.
    const updated = cancelOrderWithRestock(order, reasonText, { expireSession: false });
    audit(null, 'payment.webhook', order.code, detail || 'expirado', ip);
    audit(null, 'order.expired', order.code, `${order.payment_method} · reserva liberada`, ip);
    try {
      await notifyOrderStatus({ order: loadOrderByCode(order.code), orderUrl: orderTrackingUrl(updated, req), kind: 'cancelado' });
    } catch (err) {
      console.error(`[correo] No se pudo avisar de la cancelación de ${order.code}:`, err?.message || err);
    }
    return { ok: true, canceled: true };
  }

  let firstPaid = false;
  db.exec('BEGIN IMMEDIATE');
  try {
    const current = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
    if (!current) {
      db.exec('ROLLBACK');
      return { ok: true, ignored: 'pedido no encontrado' };
    }
    if (current.status === 'cancelado') {
      db.exec('ROLLBACK');
      return { ok: true, ignored: 'pedido cancelado' };
    }
    if (status === 'pagado') {
      firstPaid = current.payment_status !== 'pagado';
      // El pago confirmado libera la reserva, quita el enlace de pago y mueve el pedido a preparación.
      db.prepare(
        `UPDATE orders SET payment_status = 'pagado',
           status = CASE WHEN status = 'pendiente' THEN 'preparando' ELSE status END,
           expires_at = NULL, payment_url = '', cancel_reason = '',
           payment_ref = CASE WHEN ? != '' THEN ? ELSE payment_ref END,
           updated_at = datetime('now')
         WHERE id = ?`
      ).run(paymentRef, String(paymentRef).slice(0, 200), current.id);
    } else if (status === 'reembolsado') {
      db.prepare("UPDATE orders SET payment_status = 'reembolsado', updated_at = datetime('now') WHERE id = ?").run(current.id);
    } else if (status === 'fallido') {
      // Un pago rechazado deja el pedido pendiente (nunca degrada uno ya pagado) y solo
      // escribe el motivo si el pedido sigue pendiente de pago.
      const reasonText = String(reason || 'El pago con tarjeta fue rechazado.').slice(0, 300);
      db.prepare(
        `UPDATE orders SET payment_status = CASE WHEN payment_status = 'pagado' THEN 'pagado' ELSE 'pendiente' END,
           cancel_reason = CASE WHEN status = 'pendiente' AND payment_status = 'pendiente' THEN ? ELSE cancel_reason END,
           updated_at = datetime('now')
         WHERE id = ?`
      ).run(reasonText, current.id);
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }

  audit(null, 'payment.webhook', order.code, detail, ip);
  if (status === 'pagado' && firstPaid) {
    const fresh = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
    try {
      await notifyPaymentConfirmed({ order: loadOrderByCode(order.code), orderUrl: orderTrackingUrl(fresh, req) });
    } catch (err) {
      console.error(`[correo] No se pudo avisar del pago de ${order.code}:`, err?.message || err);
    }
  }
  return { ok: true };
}

route('POST', '/api/payments/webhook', async ({ req, rawBody, ip }) => {
  const stripeSig = req.headers['stripe-signature'];
  if (stripeSig && (stripeConfigured() || !gatewayConfigured())) {
    if (!stripeConfigured()) throw new HttpError(503, 'No hay pasarela de pago configurada.');
    if (!verifyStripeSignature(rawBody, String(stripeSig))) {
      audit(null, 'payment.webhook.invalid', '', 'firma Stripe no válida', ip);
      throw new HttpError(401, 'Firma de la notificación no válida.');
    }
    let event;
    try {
      event = JSON.parse(rawBody || '{}');
    } catch {
      throw new HttpError(400, 'Cuerpo de la notificación no válido.');
    }
    const op = parseStripeEvent(event);
    if (!op) return { ok: true, ignored: String(event?.type || 'evento no gestionado') };
    const order =
      (op.orderCode && db.prepare('SELECT * FROM orders WHERE code = ?').get(op.orderCode)) ||
      findOrderByPaymentRef(op.paymentRef);
    if (!order) {
      // 200 para que Stripe no reintente eventos de pedidos que no existen en esta tienda.
      audit(null, 'payment.webhook.unknown', op.orderCode || op.paymentRef || '', String(event?.type || ''), ip);
      return { ok: true, ignored: 'pedido no encontrado' };
    }
    if (!op.status) {
      audit(null, 'payment.webhook.ignored', order.code, String(event?.type || ''), ip);
      return { ok: true, ignored: 'evento sin cambio de estado' };
    }
    return applyPaymentStatus({
      order,
      status: op.status,
      reason: op.reason || '',
      paymentRef: op.paymentRef || '',
      provider: 'stripe',
      eventType: String(event.type || ''),
      req,
      ip,
    });
  }

  if (!gatewayConfigured()) throw new HttpError(503, 'No hay pasarela de pago configurada.');
  const signature = req.headers['x-payment-signature'] || req.headers['x-signature'] || '';
  if (!verifySignature(rawBody, signature)) {
    audit(null, 'payment.webhook.invalid', '', 'firma no válida', ip);
    throw new HttpError(401, 'Firma de la notificación no válida.');
  }
  let data;
  try {
    data = JSON.parse(rawBody || '{}');
  } catch {
    throw new HttpError(400, 'Cuerpo de la notificación no válido.');
  }
  const code = String(data.orderCode || data.code || '').trim().toUpperCase();
  const status = normalizeWebhookStatus(data.status || data.payment_status);
  if (!code || !status) throw new HttpError(400, 'Notificación incompleta (orderCode / status).');
  const order = db.prepare('SELECT * FROM orders WHERE code = ?').get(code);
  if (!order) throw new HttpError(404, 'Pedido no encontrado.');
  if (order.status === 'cancelado') return { ok: true, ignored: 'pedido cancelado' };
  if (status === 'pendiente') {
    audit(null, 'payment.webhook', code, status, ip);
    return { ok: true };
  }
  return applyPaymentStatus({
    order,
    status,
    paymentRef: String(data.transactionId || data.paymentRef || data.transaction_id || ''),
    provider: config.paymentProvider,
    req,
    ip,
  });
}, { raw: true, limit: 256 * 1024 });

// Deshace por completo la creación de un pedido (fallo al crear la sesión de pago):
// repone stock, elimina ítems, devuelve el uso del cupón y borra el pedido.
function rollbackOrderCreation(orderId) {
  db.exec('BEGIN IMMEDIATE');
  try {
    restockOrderItems(orderId);
    db.prepare('DELETE FROM order_items WHERE order_id = ?').run(orderId);
    const redemptions = db.prepare('SELECT coupon_code FROM coupon_redemptions WHERE order_id = ?').all(orderId);
    db.prepare('DELETE FROM coupon_redemptions WHERE order_id = ?').run(orderId);
    const decCoupon = db.prepare('UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE code = ?');
    for (const r of redemptions) decCoupon.run(r.coupon_code);
    db.prepare('DELETE FROM orders WHERE id = ?').run(orderId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ── Cancelación de pedido (reposición de stock + reembolso) ──
function restockOrderItems(orderId) {
  const items = db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(orderId);
  const restock = db.prepare('UPDATE products SET stock = stock + ?, sold_count = MAX(0, sold_count - ?) WHERE id = ?');
  for (const it of items) if (it.product_id) restock.run(it.qty, it.qty, it.product_id);
}

// Si el pedido tenía una sesión de Stripe abierta, intenta expirarla para que el cliente no
// pueda pagar un pedido ya cancelado. Es best-effort y no bloquea la cancelación.
function expireStripeSessionQuietly(order) {
  const ref = String(order?.payment_ref || '');
  if (!stripeConfigured() || !ref.startsWith('cs_')) return;
  expireStripeCheckoutSession(ref)
    .then((res) => {
      if (!res.ok && res.error !== 'not_applicable') {
        console.warn(`[pagos] No se pudo expirar la sesión de Stripe de ${order.code}: ${res.error}`);
      }
    })
    .catch(() => {});
}

function cancelOrderWithRestock(order, reason = '', opts = {}) {
  db.exec('BEGIN IMMEDIATE');
  try {
    restockOrderItems(order.id);
    const paymentStatus = order.payment_status === 'pagado' ? 'reembolsado' : order.payment_status;
    db.prepare("UPDATE orders SET status = 'cancelado', payment_status = ?, payment_url = '', cancel_reason = ?, updated_at = datetime('now') WHERE id = ?").run(
      paymentStatus,
      String(reason).slice(0, 300),
      order.id
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  if (opts.expireSession !== false) expireStripeSessionQuietly(order);
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
}

// Libera las reservas de stock de los pedidos sin pago que superaron el plazo.
async function releaseExpiredReservations() {
  const rows = db
    .prepare("SELECT * FROM orders WHERE status = 'pendiente' AND payment_status = 'pendiente' AND expires_at IS NOT NULL AND expires_at < ?")
    .all(Date.now());
  for (const order of rows) {
    try {
      const updated = cancelOrderWithRestock(order, 'La reserva de stock expiró porque el pago no se confirmó a tiempo.');
      console.log(`[pedidos] Reserva expirada liberada: ${order.code}`);
      audit(null, 'order.expired', order.code, `${order.payment_method} · reserva liberada`, '');
      try {
        await notifyOrderStatus({ order: loadOrderByCode(order.code), orderUrl: orderTrackingUrl(updated), kind: 'cancelado' });
      } catch (err) {
        console.error(`[correo] No se pudo avisar de la reserva expirada ${order.code}:`, err?.message || err);
      }
    } catch (err) {
      console.error(`[pedidos] No se pudo liberar la reserva ${order.code}:`, err.message);
    }
  }
  return rows.length;
}

route('GET', '/api/orders/mine', ({ user }) => {
  const rows = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC, id DESC').all(user.id);
  const items = itemsForOrders(rows.map((r) => r.id));
  return { orders: rows.map((r) => serializeOrder(r, items.get(r.id) || [])) };
}, { auth: true });

route('GET', '/api/orders/:code', ({ params, query, req, user, ip }) => {
  rateLimit(`order-consulta:${ip}`, 60, 10 * 60 * 1000);
  const code = String(params.code || '').toUpperCase();
  const row = db.prepare('SELECT * FROM orders WHERE code = ?').get(code);
  if (!row) throw new HttpError(404, 'No encontramos ese pedido. Verifica el código.');
  const items = itemsForOrders([row.id]).get(row.id) || [];
  const suppliedToken = String(req.headers['x-order-token'] || query.get('token') || '');
  const isOwner = !!user && (user.role === 'admin' || row.user_id === user.id);
  const hasToken = !!row.public_token && tokensEqual(row.public_token, suppliedToken);
  if (isOwner || hasToken) return { order: serializeOrder(row, items) };
  // Vista pública: estado, artículos y totales; sin datos personales.
  return { order: serializePublicOrder(row, items) };
});

// ── Boletín ──
route('POST', '/api/newsletter', async ({ body, ip }) => {
  rateLimit(`newsletter:${ip}`, 10, 10 * 60 * 1000);
  const email = String(body.email || '').trim().toLowerCase();
  if (!isEmail(email)) throw new HttpError(400, 'Escribe un correo electrónico válido.');
  const result = db.prepare('INSERT OR IGNORE INTO newsletter (email) VALUES (?)').run(email);
  // Solo se envía la bienvenida en una suscripción nueva (no en reintentos ni duplicados).
  if (result.changes === 1) await notifyNewsletterWelcome(email);
  return { ok: true };
});

// ───────────────────────────── Administración ─────────────────────────────

function parseProductPayload(body) {
  const name = String(body.name || '').trim();
  if (name.length < 3 || name.length > 140) throw new HttpError(400, 'El nombre debe tener entre 3 y 140 caracteres.');
  const categorySlug = String(body.category || '').trim();
  const category = db.prepare('SELECT id, slug FROM categories WHERE slug = ?').get(categorySlug);
  if (!category) throw new HttpError(400, 'Selecciona una categoría válida.');
  const description = String(body.description || '').trim();
  if (description.length < 15 || description.length > 3000) throw new HttpError(400, 'La descripción debe tener entre 15 y 3000 caracteres.');
  let features = [];
  if (Array.isArray(body.features)) features = body.features;
  else if (typeof body.features === 'string') features = body.features.split('\n');
  features = features.map((f) => String(f).trim()).filter(Boolean).slice(0, 12);
  if (features.some((f) => f.length > 160)) throw new HttpError(400, 'Cada característica puede tener máximo 160 caracteres.');

  const price = Number(body.price);
  if (!Number.isFinite(price) || price <= 0 || price > 999999) throw new HttpError(400, 'El precio debe ser un número mayor que 0.');
  let comparePrice = body.comparePrice === '' || body.comparePrice == null ? null : Number(body.comparePrice);
  if (comparePrice != null) {
    if (!Number.isFinite(comparePrice) || comparePrice <= 0 || comparePrice > 999999) throw new HttpError(400, 'El precio anterior no es válido.');
    if (comparePrice <= price) throw new HttpError(400, 'El precio anterior debe ser mayor que el precio actual.');
    comparePrice = money(comparePrice);
  }
  const stock = Number(body.stock);
  if (!Number.isInteger(stock) || stock < 0 || stock > 1000000) throw new HttpError(400, 'El stock debe ser un número entero mayor o igual a 0.');

  let image = String(body.image || '').trim();
  if (!image) image = '/img/products/placeholder.svg';
  if (image.length > 600) throw new HttpError(400, 'La URL de la imagen es demasiado larga.');
  if (!(image.startsWith('/img/') || image.startsWith('https://'))) {
    throw new HttpError(400, 'La imagen debe estar subida al servidor o ser una URL https.');
  }
  const badge = String(body.badge || '').trim().slice(0, 30);
  const isFeatured = body.isFeatured ? 1 : 0;
  const isActive = body.isActive === false || body.isActive === 0 || body.isActive === '0' ? 0 : 1;
  const rawSlug = String(body.slug || '').trim();
  const baseSlug = slugify(rawSlug || name);
  return { name, baseSlug, category_id: category.id, description, features: JSON.stringify(features), price: money(price), compare_price: comparePrice, stock, image, badge, is_featured: isFeatured, is_active: isActive };
}

function uniqueSlug(base, excludeId = null) {
  let slug = base;
  let n = 2;
  for (;;) {
    const existing = db.prepare('SELECT id FROM products WHERE slug = ?').get(slug);
    if (!existing || existing.id === excludeId) return slug;
    slug = `${base}-${n++}`;
  }
}

route('GET', '/api/admin/stats', () => {
  const revenue = db.prepare("SELECT COALESCE(SUM(total), 0) AS v FROM orders WHERE status != 'cancelado'").get().v;
  const ordersCount = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status != 'cancelado'").get().n;
  const productsActive = db.prepare('SELECT COUNT(*) AS n FROM products WHERE is_active = 1').get().n;
  const productsTotal = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
  const customers = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'customer'").get().n;
  const lowStock = db
    .prepare(`${PRODUCT_SELECT} WHERE p.is_active = 1 AND p.stock <= ? ORDER BY p.stock ASC LIMIT 8`)
    .all(config.lowStockThreshold)
    .map(serializeProduct);

  // Ventas de los últimos 7 días (agrupadas por día local)
  const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const days = [];
  const today = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
    days.push({ date: dayKey(d), label: d.toLocaleDateString('es-MX', { weekday: 'short' }).replace('.', ''), total: 0, orders: 0 });
  }
  const since = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
  const sinceSql = since.toISOString().slice(0, 19).replace('T', ' ');
  const recentAll = db.prepare("SELECT total, created_at FROM orders WHERE status != 'cancelado' AND created_at >= ?").all(sinceSql);
  for (const o of recentAll) {
    const key = dayKey(new Date(`${o.created_at.replace(' ', 'T')}Z`));
    const day = days.find((x) => x.date === key);
    if (day) {
      day.total = money(day.total + o.total);
      day.orders += 1;
    }
  }

  const recentOrders = db.prepare('SELECT * FROM orders ORDER BY created_at DESC, id DESC LIMIT 5').all();
  const recentItems = itemsForOrders(recentOrders.map((r) => r.id));
  const topProducts = db
    .prepare('SELECT id, name, image, price, stock, sold_count AS soldCount FROM products ORDER BY sold_count DESC LIMIT 5')
    .all();
  const pendingOrders = db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status IN ('pendiente','preparando')").get().n;

  return {
    revenue: money(revenue),
    ordersCount,
    productsActive,
    productsTotal,
    customers,
    pendingOrders,
    lowStock,
    salesByDay: days,
    recentOrders: recentOrders.map((r) => serializeOrder(r, recentItems.get(r.id) || [])),
    topProducts,
  };
}, { admin: true });

route('GET', '/api/admin/products', ({ query }) => {
  const q = (query.get('q') || '').trim();
  const page = Math.min(10000, Math.max(1, Math.floor(Number(query.get('page')) || 1)));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(query.get('limit')) || config.adminPageSize)));
  const where = [];
  const params = [];
  if (q) {
    const like = `%${q.replace(/[%_]/g, '')}%`;
    where.push('(p.name LIKE ? OR c.name LIKE ? OR p.slug LIKE ?)');
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db
    .prepare(`SELECT COUNT(*) AS n FROM products p JOIN categories c ON c.id = p.category_id ${whereSql}`)
    .get(...params).n;
  const rows = db
    .prepare(`${PRODUCT_SELECT} ${whereSql} ORDER BY p.id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);
  return {
    products: rows.map(serializeProduct),
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    total,
    limit,
  };
}, { admin: true });

route('POST', '/api/admin/products', ({ body }) => {
  const d = parseProductPayload(body);
  const slug = uniqueSlug(d.baseSlug);
  const result = db
    .prepare(
      `INSERT INTO products (slug, name, category_id, description, features, price, compare_price, stock, image, badge, is_featured, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(slug, d.name, d.category_id, d.description, d.features, d.price, d.compare_price, d.stock, d.image, d.badge, d.is_featured, d.is_active);
  return { product: serializeProduct(getProductById(Number(result.lastInsertRowid))) };
}, { admin: true, status: 201 });

route('PUT', '/api/admin/products/:id', ({ params, body }) => {
  const id = Number(params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
  if (!existing) throw new HttpError(404, 'Producto no encontrado.');
  const d = parseProductPayload(body);
  const slug = uniqueSlug(d.baseSlug, id);
  db.prepare(
    `UPDATE products SET slug = ?, name = ?, category_id = ?, description = ?, features = ?, price = ?, compare_price = ?, stock = ?, image = ?, badge = ?, is_featured = ?, is_active = ? WHERE id = ?`
  ).run(slug, d.name, d.category_id, d.description, d.features, d.price, d.compare_price, d.stock, d.image, d.badge, d.is_featured, d.is_active, id);
  return { product: serializeProduct(getProductById(id)) };
}, { admin: true });

route('DELETE', '/api/admin/products/:id', ({ params }) => {
  const id = Number(params.id);
  const existing = db.prepare('SELECT id FROM products WHERE id = ?').get(id);
  if (!existing) throw new HttpError(404, 'Producto no encontrado.');
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  return { ok: true };
}, { admin: true });

// Detecta el tipo real por los bytes mágicos, sin confiar en el MIME declarado.
function imageTypeFromBuffer(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

route('POST', '/api/admin/upload', async ({ body, ip }) => {
  rateLimit(`upload:${ip}`, 20, 60 * 60 * 1000);
  const dataUrl = String(body.dataUrl || '');
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw new HttpError(400, 'La imagen debe ser JPG, PNG o WebP.');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) throw new HttpError(400, 'La imagen está vacía.');
  if (buf.length > 3 * 1024 * 1024) throw new HttpError(400, 'La imagen no puede superar los 3 MB.');
  const ext = imageTypeFromBuffer(buf);
  if (!ext) throw new HttpError(400, 'El archivo no es una imagen JPG, PNG o WebP válida.');
  const dir = path.join(config.publicDir, 'img', 'products');
  await fsp.mkdir(dir, { recursive: true });
  // Cuota de almacenamiento para evitar llenar el disco con subidas.
  let used = 0;
  for (const file of await fsp.readdir(dir)) {
    try {
      used += (await fsp.stat(path.join(dir, file))).size;
    } catch {
      /* archivo inaccesible */
    }
  }
  if (used + buf.length > 250 * 1024 * 1024) {
    throw new HttpError(400, 'Se alcanzó el límite de almacenamiento de imágenes. Borra algunas o contacta al administrador.');
  }
  const filename = `upload-${Date.now()}-${randomCode(5).toLowerCase()}.${ext}`;
  await fsp.writeFile(path.join(dir, filename), buf);
  return { url: `/img/products/${filename}` };
}, { admin: true, limit: 6 * 1024 * 1024 });

route('GET', '/api/admin/orders', ({ query }) => {
  const status = query.get('status') || '';
  const q = (query.get('q') || '').trim();
  const page = Math.min(10000, Math.max(1, Math.floor(Number(query.get('page')) || 1)));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(query.get('limit')) || config.adminPageSize)));
  const where = [];
  const params = [];
  if (ORDER_STATUSES.includes(status)) {
    where.push('status = ?');
    params.push(status);
  }
  if (q) {
    const like = `%${q.replace(/[%_]/g, '')}%`;
    where.push('(code LIKE ? OR customer_name LIKE ? OR email LIKE ?)');
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM orders ${whereSql}`).get(...params).n;
  const rows = db
    .prepare(`SELECT * FROM orders ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);
  const items = itemsForOrders(rows.map((r) => r.id));
  return {
    orders: rows.map((r) => serializeOrder(r, items.get(r.id) || [])),
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    total,
    limit,
  };
}, { admin: true });

route('PUT', '/api/admin/orders/:id/status', async ({ params, body, user, ip }) => {
  const id = Number(params.id);
  const newStatus = String(body.status || '');
  if (!ORDER_STATUSES.includes(newStatus)) throw new HttpError(400, 'Estado de pedido no válido.');
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!order) throw new HttpError(404, 'Pedido no encontrado.');
  if (order.status === newStatus) {
    const o = loadOrderByCode(order.code);
    return { order: o };
  }
  if (order.status === 'cancelado') throw new HttpError(409, 'Un pedido cancelado ya no se puede modificar.');
  if (order.status === 'entregado' && newStatus !== 'cancelado') throw new HttpError(409, 'Un pedido entregado solo puede marcarse como cancelado (devolución).');
  // Flujo de estados: solo se permite avanzar (o cancelar), nunca retroceder.
  const FLOW = ['pendiente', 'preparando', 'enviado', 'entregado'];
  if (newStatus !== 'cancelado' && FLOW.indexOf(newStatus) < FLOW.indexOf(order.status)) {
    throw new HttpError(409, `No se puede devolver el pedido de “${order.status}” a “${newStatus}”.`);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    let paymentStatus = order.payment_status;
    if (newStatus === 'cancelado') {
      restockOrderItems(id);
      paymentStatus = order.payment_status === 'pagado' ? 'reembolsado' : order.payment_status;
      db.prepare("UPDATE orders SET status = 'cancelado', payment_status = ?, payment_url = '', cancel_reason = ?, updated_at = datetime('now') WHERE id = ?").run(
        paymentStatus,
        String(body.reason || 'Cancelado por el administrador.').slice(0, 300),
        id
      );
    } else if (newStatus === 'entregado' && order.payment_method === 'cod' && order.payment_status === 'pendiente') {
      paymentStatus = 'pagado';
      db.prepare("UPDATE orders SET status = ?, payment_status = ?, expires_at = NULL, updated_at = datetime('now') WHERE id = ?").run(newStatus, paymentStatus, id);
    } else {
      db.prepare("UPDATE orders SET status = ?, payment_status = ?, updated_at = datetime('now') WHERE id = ?").run(newStatus, paymentStatus, id);
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
  audit(user, 'order.status', order.code, `${order.status} → ${newStatus}`, ip);
  // Si el pedido tenía una sesión de pago abierta en Stripe, se expira al cancelarlo.
  if (newStatus === 'cancelado') expireStripeSessionQuietly(order);
  // Aviso al cliente por cada cambio de estado relevante (los fallos de correo no afectan a la gestión).
  if (['cancelado', 'preparando', 'enviado', 'entregado'].includes(newStatus)) {
    const changed = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
    try {
      await notifyOrderStatus({ order: loadOrderByCode(order.code), orderUrl: orderTrackingUrl(changed), kind: newStatus });
    } catch (err) {
      console.error(`[correo] No se pudo avisar del cambio de estado de ${order.code}:`, err?.message || err);
    }
  }
  return { order: loadOrderByCode(order.code) };
}, { admin: true });

route('GET', '/api/admin/customers', ({ query }) => {
  const q = (query.get('q') || '').trim();
  const page = Math.min(10000, Math.max(1, Math.floor(Number(query.get('page')) || 1)));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(query.get('limit')) || config.adminPageSize)));
  const where = [];
  const params = [];
  if (q) {
    const like = `%${q.replace(/[%_]/g, '')}%`;
    where.push('(u.name LIKE ? OR u.email LIKE ?)');
    params.push(like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM users u ${whereSql}`).get(...params).n;
  const rows = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.phone, u.created_at,
              COUNT(o.id) AS orders_count,
              COALESCE(SUM(CASE WHEN o.status != 'cancelado' THEN o.total ELSE 0 END), 0) AS total_spent,
              MAX(o.created_at) AS last_order_at
       FROM users u LEFT JOIN orders o ON o.user_id = u.id
       ${whereSql}
       GROUP BY u.id ORDER BY u.created_at DESC LIMIT ? OFFSET ?`
    )
    .all(...params, limit, (page - 1) * limit);
  return {
    customers: rows.map((r) => ({
      id: r.id, name: r.name, email: r.email, role: r.role, phone: r.phone || '',
      createdAt: iso(r.created_at), ordersCount: r.orders_count, totalSpent: money(r.total_spent),
      lastOrderAt: iso(r.last_order_at),
    })),
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    total,
    limit,
  };
}, { admin: true });

// ── Cupones (gestión) ──
function serializeCoupon(row) {
  return {
    code: row.code,
    type: row.type,
    value: money(row.value),
    minSubtotal: money(row.min_subtotal),
    active: !!row.active,
    description: row.description,
    expiresAt: row.expires_at || null,
    maxUses: row.max_uses,
    perUserLimit: row.per_user_limit,
    usedCount: row.used_count,
    exhausted: row.max_uses > 0 && row.used_count >= row.max_uses,
    expired: !!(row.expires_at && Date.parse(row.expires_at) < Date.now()),
  };
}

route('GET', '/api/admin/coupons', () => {
  const rows = db.prepare('SELECT * FROM coupons ORDER BY code ASC').all();
  return { coupons: rows.map(serializeCoupon) };
}, { admin: true });

// Normaliza la caducidad del cupón. Un input type="date" llega como YYYY-MM-DD y
// se guarda como el último instante de ese día (23:59:59.999 UTC).
function normalizeCouponExpiry(raw) {
  if (raw === undefined) return undefined;
  if (raw === null || raw === '') return null;
  const value = String(raw).slice(0, 30);
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const parsed = Date.parse(`${value}T23:59:59.999Z`);
    if (Number.isNaN(parsed)) throw new HttpError(400, 'La fecha de caducidad del cupón no es válida.');
    return new Date(parsed).toISOString();
  }
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) throw new HttpError(400, 'La fecha de caducidad del cupón no es válida.');
  return new Date(parsed).toISOString();
}

route('POST', '/api/admin/coupons', ({ body, user, ip }) => {
  const code = String(body.code || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,24}$/.test(code)) throw new HttpError(400, 'El código debe tener 3 a 24 caracteres (A-Z, 0-9, guion o guion bajo).');
  const type = body.type === 'fixed' ? 'fixed' : 'percent';
  const value = Number(body.value);
  if (!Number.isFinite(value) || value <= 0) throw new HttpError(400, 'El valor del cupón no es válido.');
  if (type === 'percent' && value > 90) throw new HttpError(400, 'El porcentaje no puede superar el 90 %.');
  const minSubtotal = Math.max(0, Number(body.minSubtotal) || 0);
  const maxUses = Math.max(0, Math.floor(Number(body.maxUses) || 0));
  const perUserLimit = Math.max(0, Math.floor(Number(body.perUserLimit) || 0));
  const expiresAt = normalizeCouponExpiry(body.expiresAt) ?? null;
  const description = String(body.description || '').slice(0, 200);
  if (db.prepare('SELECT 1 FROM coupons WHERE code = ?').get(code)) throw new HttpError(409, 'Ya existe un cupón con ese código.');
  db.prepare(
    'INSERT INTO coupons (code, type, value, min_subtotal, active, description, expires_at, max_uses, per_user_limit, used_count) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, 0)'
  ).run(code, type, value, minSubtotal, description, expiresAt, maxUses, perUserLimit);
  audit(user, 'coupon.create', code, `${type} ${value}`, ip);
  return { coupon: serializeCoupon(db.prepare('SELECT * FROM coupons WHERE code = ?').get(code)) };
}, { admin: true });

route('PATCH', '/api/admin/coupons/:code', ({ params, body, user, ip }) => {
  const code = String(params.code || '').toUpperCase();
  const row = db.prepare('SELECT * FROM coupons WHERE code = ?').get(code);
  if (!row) throw new HttpError(404, 'Cupón no encontrado.');
  const active = body.active === undefined ? row.active : body.active ? 1 : 0;
  const description = body.description === undefined ? row.description : String(body.description).slice(0, 200);
  const normalizedExpiry = normalizeCouponExpiry(body.expiresAt);
  const expiresAt = normalizedExpiry === undefined ? row.expires_at : normalizedExpiry;
  const maxUses = body.maxUses === undefined ? row.max_uses : Math.max(0, Math.floor(Number(body.maxUses) || 0));
  const perUserLimit = body.perUserLimit === undefined ? row.per_user_limit : Math.max(0, Math.floor(Number(body.perUserLimit) || 0));
  db.prepare(
    'UPDATE coupons SET active = ?, description = ?, expires_at = ?, max_uses = ?, per_user_limit = ? WHERE code = ?'
  ).run(active, description, expiresAt, maxUses, perUserLimit, code);
  audit(user, 'coupon.update', code, `activo=${active}`, ip);
  return { coupon: serializeCoupon(db.prepare('SELECT * FROM coupons WHERE code = ?').get(code)) };
}, { admin: true });

// ── Registro de auditoría ──
route('GET', '/api/admin/audit', ({ query }) => {
  const page = Math.min(10000, Math.max(1, Math.floor(Number(query.get('page')) || 1)));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(query.get('limit')) || config.adminPageSize)));
  const total = db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n;
  const rows = db
    .prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ? OFFSET ?')
    .all(limit, (page - 1) * limit);
  return {
    entries: rows.map((r) => ({
      id: r.id,
      actor: r.actor_email || 'sistema',
      action: r.action,
      entity: r.entity,
      details: r.details,
      ip: r.ip,
      createdAt: iso(r.created_at),
    })),
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    total,
    limit,
  };
}, { admin: true });

// ── Integraciones (pagos y correo) ──
// Acciones de auditoría que se muestran como «últimos eventos de pago» en el panel.
const PAYMENT_AUDIT_ACTIONS = [
  'payment.webhook',
  'payment.webhook.invalid',
  'payment.webhook.ignored',
  'payment.webhook.unknown',
  'order.payment.session',
  'order.payment.failed',
  'order.expired',
];
// Eventos de Stripe que la tienda sabe procesar (para configurar el webhook en Stripe).
const STRIPE_EVENTS = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
  'payment_intent.payment_failed',
  'charge.refunded',
];

function emailLogStats() {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN status = 'enviado' THEN 1 ELSE 0 END), 0) AS sent,
              COALESCE(SUM(CASE WHEN status = 'simulado' THEN 1 ELSE 0 END), 0) AS simulated,
              COALESCE(SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), 0) AS errors
       FROM email_log`
    )
    .get();
  return { total: row.total, sent: row.sent, simulated: row.simulated, errors: row.errors };
}

route('GET', '/api/admin/integrations', ({ req }) => {
  const placeholders = PAYMENT_AUDIT_ACTIONS.map(() => '?').join(',');
  const events = db
    .prepare(`SELECT * FROM audit_log WHERE action IN (${placeholders}) ORDER BY id DESC LIMIT 20`)
    .all(...PAYMENT_AUDIT_ACTIONS);
  const paidLast24h = db
    .prepare("SELECT COUNT(*) AS n FROM orders WHERE payment_status = 'pagado' AND updated_at >= datetime('now','-1 day')")
    .get().n;
  const pendingPayments = db
    .prepare("SELECT COUNT(*) AS n FROM orders WHERE payment_status = 'pendiente' AND status = 'pendiente'")
    .get().n;
  return {
    payments: {
      // Modo efectivo: 'stripe' | 'gateway' | 'simulated' | 'disabled'.
      mode: paymentMode(),
      provider: paymentProvider(),
      configured: gatewayConfigured(),
      stripeConfigured: stripeConfigured(),
      stripePartial: stripePartial(),
      genericConfigured: Boolean(config.paymentWebhookSecret),
      genericProvider: config.paymentProvider,
      simulated: simulatedMode(),
      hostedCheckout: hostedCheckout(),
      webhookPath: '/api/payments/webhook',
      webhookUrl: `${publicUrl(req)}/api/payments/webhook`,
      stripeToleranceSeconds: config.stripe.webhookToleranceSeconds,
      stripeSessionMinutes: config.stripe.sessionMinutes,
      stripeEvents: STRIPE_EVENTS,
      paidLast24h,
      pendingPayments,
    },
    mail: {
      enabled: mailEnabled(),
      provider: mailProviderLabel(),
      simulated: !mailEnabled(),
      from: config.mailFrom,
      replyTo: config.mailReplyTo || config.brand.email,
      notifyEmail: config.orderNotifyEmail || '',
      requireVerification: config.requireEmailVerification,
      timeoutMs: config.mailTimeoutMs,
      stats: emailLogStats(),
    },
    bankTransfer: config.bankTransfer,
    publicUrl: config.publicUrl || '',
    recentPayments: events.map((r) => ({
      id: r.id,
      action: r.action,
      entity: r.entity,
      details: r.details,
      ip: r.ip,
      createdAt: iso(r.created_at),
    })),
  };
}, { admin: true });

route('GET', '/api/admin/emails', ({ query }) => {
  const page = Math.min(10000, Math.max(1, Math.floor(Number(query.get('page')) || 1)));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(query.get('limit')) || config.adminPageSize)));
  const status = String(query.get('status') || '').trim();
  const q = String(query.get('q') || '').trim().slice(0, 120);
  const where = [];
  const params = [];
  if (['enviado', 'simulado', 'error'].includes(status)) {
    where.push('status = ?');
    params.push(status);
  }
  if (q) {
    const like = `%${q.replace(/[%_]/g, '')}%`;
    where.push('(recipient LIKE ? OR subject LIKE ? OR kind LIKE ?)');
    params.push(like, like, like);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS n FROM email_log ${whereSql}`).get(...params).n;
  const rows = db
    .prepare(`SELECT * FROM email_log ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, (page - 1) * limit);
  return {
    emails: rows.map((r) => ({
      id: r.id,
      recipient: r.recipient,
      kind: r.kind,
      subject: r.subject,
      status: r.status,
      provider: r.provider,
      providerId: r.provider_id || '',
      error: r.error || '',
      createdAt: iso(r.created_at),
    })),
    stats: emailLogStats(),
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    total,
    limit,
  };
}, { admin: true });

route('POST', '/api/admin/integrations/test-email', async ({ body, user, ip }) => {
  rateLimit(`test-email:${user.id}`, 5, 10 * 60 * 1000);
  const to = String(body.to || '').trim().toLowerCase();
  if (!isEmail(to) || to.length > 254) throw new HttpError(400, 'Escribe un correo de destino válido.');
  const result = await notifyTestEmail(to);
  const detail = result.delivered ? 'enviado' : result.simulated ? 'simulado' : `error: ${result.error || 'desconocido'}`;
  audit(user, 'integration.test_email', to, detail.slice(0, 140), ip);
  if (result.delivered) {
    return { ok: true, delivered: true, simulated: false, message: `Correo de prueba enviado a ${to}.` };
  }
  if (result.simulated) {
    return {
      ok: true,
      delivered: false,
      simulated: true,
      message: 'Correo de prueba simulado: no hay proveedor configurado (RESEND_API_KEY). Quedó registrado en el historial y en la consola del servidor.',
    };
  }
  throw new HttpError(502, result.error || 'No se pudo enviar el correo de prueba. Revisa la configuración del proveedor.');
}, { admin: true });

// ── Respaldos de la base de datos ──
route('GET', '/api/admin/backups', () => {
  const list = listBackups();
  return {
    backups: list,
    keep: config.backupKeep,
    intervalHours: config.backupIntervalHours,
    autoBackup: true,
  };
}, { admin: true });

route('POST', '/api/admin/backups', ({ user, ip }) => {
  const created = createBackup();
  audit(user, 'backup.create', created.name, `${created.size} bytes`, ip);
  return { backup: created, backups: listBackups() };
}, { admin: true });

route('GET', '/api/admin/backups/:name', async ({ params, req, res }) => {
  const file = backupFilePath(params.name);
  if (!file) throw new HttpError(404, 'Respaldo no encontrado.');
  const stat = await fsp.stat(file);
  res.writeHead(200, {
    'Content-Type': 'application/octet-stream',
    'Content-Length': stat.size,
    'Content-Disposition': `attachment; filename="${path.basename(file)}"`,
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = fs.createReadStream(file);
  stream.pipe(res);
});

// ───────────────────────────── Archivos estáticos ─────────────────────────────

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; worker-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
};

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const filePath = path.normalize(path.join(config.publicDir, rel));
  if (filePath !== config.publicDir && !filePath.startsWith(config.publicDir + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('Acceso denegado');
    return;
  }
  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    stat = null;
  }
  if (!stat || !stat.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end('No encontrado');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const isImage = rel.startsWith('/img/');
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': isImage ? 'public, max-age=604800' : 'no-cache',
    ...SECURITY_HEADERS,
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

// ───────────────────────────── Servidor ─────────────────────────────

async function handleApi(req, res, url, ip) {
  const method = req.method.toUpperCase();

  // Protección CSRF: si el navegador envía Origin debe coincidir con el host.
  // Si la petición lleva cookie de sesión pero no aporta Origin/Referer, se rechaza.
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = req.headers.origin;
    const hasSession = Boolean(parseCookies(req.headers.cookie || '')[config.cookieName]);
    let sameHost = false;
    if (origin) {
      try { sameHost = new URL(origin).host === req.headers.host; } catch { sameHost = false; }
    } else if (hasSession) {
      const referer = req.headers.referer;
      if (referer) {
        try { sameHost = new URL(referer).host === req.headers.host; } catch { sameHost = false; }
      }
    } else {
      sameHost = true;
    }
    if (!sameHost) throw new HttpError(403, 'Origen de la solicitud no permitido.');
  }

  const user = currentUser(req);
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.regex.exec(url.pathname);
    if (!m) continue;
    if (r.opts.admin && !user) throw new HttpError(401, 'Inicia sesión para continuar.');
    if (r.opts.admin && user.role !== 'admin') throw new HttpError(403, 'No tienes permisos para acceder a esta sección.');
    if (r.opts.auth && !user) throw new HttpError(401, 'Inicia sesión para continuar.');
    const params = {};
    r.keys.forEach((k, i) => {
      try { params[k] = decodeURIComponent(m[i + 1]); } catch { params[k] = m[i + 1]; }
    });
    const ctx = { req, res, params, query: url.searchParams, body: {}, rawBody: null, user, ip };
    if (['POST', 'PUT', 'PATCH'].includes(method)) {
      if (r.opts.raw) ctx.rawBody = (await readBody(req, r.opts.limit || 256 * 1024)).toString('utf8');
      else ctx.body = await readJson(req, r.opts.limit || 1024 * 1024);
    }
    const result = await r.handler(ctx);
    if (result !== undefined && !res.writableEnded) sendJson(res, r.opts.status || 200, result);
    return;
  }
  // Compatibilidad: si la ruta existe para otro método
  for (const r of routes) {
    if (r.method !== method && r.regex.test(url.pathname)) throw new HttpError(405, 'Método no permitido.');
  }
  throw new HttpError(404, 'Ruta no encontrada.');
}

const server = http.createServer(async (req, res) => {
  // Cabeceras de seguridad en todas las respuestas (HTML, API y errores).
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
  if (config.hsts && isHttps(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  const ip = clientIp(req);
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Solicitud inválida');
    return;
  }

  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url, ip);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(req, res, url.pathname);
    } else {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Método no permitido');
    }
  } catch (err) {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (err instanceof HttpError) {
      const payload = { error: err.message, ...(err.extra || {}) };
      sendJson(res, err.status, payload, { ...SECURITY_HEADERS });
    } else {
      console.error('[error]', req.method, url.pathname, err);
      sendJson(res, 500, { error: 'Ocurrió un error inesperado en el servidor.' }, { ...SECURITY_HEADERS });
    }
  }
});

// Limpieza periódica de sesiones expiradas.
setInterval(() => {
  try {
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  } catch {
    /* ignorar */
  }
}, 60 * 60 * 1000).unref();

// Libera las reservas de stock de los pedidos sin pagar que superaron el plazo.
setInterval(() => {
  releaseExpiredReservations().catch((err) => {
    console.error('[pedidos] Error al liberar reservas:', err.message);
  });
}, 15 * 60 * 1000).unref();

// Respaldos automáticos de la base de datos.
setInterval(() => {
  try {
    maybeAutoBackup();
  } catch (err) {
    console.error('[respaldos] Error en el respaldo automático:', err.message);
  }
}, 60 * 60 * 1000).unref();

// Comprobaciones de seguridad antes de aceptar tráfico.
try {
  maybeAutoBackup();
} catch (err) {
  console.error('[respaldos] No se pudo crear el respaldo inicial:', err.message);
}

if (config.isProduction) {
  const admin = db.prepare("SELECT email, password_hash FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1").get();
  if (admin && verifyPassword('Admin123!', admin.password_hash)) {
    console.error('\n[seguridad] El administrador conserva la contraseña por defecto (Admin123!).');
    console.error('[seguridad] Define ADMIN_PASSWORD y regenera la base de datos (npm run reset-db) antes de publicar.\n');
    process.exit(1);
  }
  if (config.demoMode) {
    console.warn('[seguridad] DEMO_MODE está activo: las cuentas de prueba son públicas. Desactívalo con DEMO_MODE=0.\n');
  }
  const demoUser = db.prepare('SELECT password_hash FROM users WHERE email = ?').get(config.seedCustomer.email);
  if (demoUser && verifyPassword(config.seedCustomer.password, demoUser.password_hash)) {
    console.warn(`[seguridad] La cuenta de cliente de demostración (${config.seedCustomer.email}) sigue activa con contraseña conocida.\n`);
  }
}

server.listen(config.port, config.host, () => {
  const shownHost = config.host === '0.0.0.0' || config.host === '::' ? 'localhost' : config.host;
  console.log(`\n  ${config.brand.name} está en marcha`);
  console.log(`  ➜  http://${shownHost}:${config.port}`);
  console.log(`  ➜  Admin: ${config.seedAdmin.email} (revisa data/ o las variables ADMIN_EMAIL / ADMIN_PASSWORD)`);
  if (config.demoMode) console.log('  ➜  Modo demo activo (cuentas de prueba visibles en el acceso)');
  if (stripeConfigured()) {
    console.log('  ➜  Pagos con tarjeta: Stripe Checkout (el webhook firmado confirma el cobro)');
  } else if (gatewayConfigured()) {
    console.log(`  ➜  Pasarela de pago: ${config.paymentProvider} (webhook firmado activo)`);
  } else if (simulatedMode()) {
    console.log('  ➜  Pagos SIMULADOS (solo desarrollo: nunca uses esto en producción)');
  } else {
    console.log('  ➜  Sin pasarela de pago: el pago con tarjeta está desactivado');
  }
  if (stripePartial()) {
    console.warn('  ⚠  Stripe está configurado a medias: define STRIPE_SECRET_KEY y STRIPE_WEBHOOK_SECRET.');
    console.warn('     Mientras falte una de las dos claves, los pagos con tarjeta NO usan Stripe.');
  }
  if (gatewayConfigured()) {
    const shownBase = config.publicUrl || `http://${shownHost}:${config.port}`;
    console.log(`  ➜  Webhook de pagos: POST ${shownBase}/api/payments/webhook`);
  }
  if (mailEnabled()) console.log(`  ➜  Correo transaccional habilitado (${mailProviderLabel()})`);
  else console.log('  ➜  Correo simulado (configura RESEND_API_KEY para enviar correos reales)');
  if (config.orderNotifyEmail) console.log(`  ➜  Avisos internos de pedidos a ${config.orderNotifyEmail}`);
  console.log('');
});

function shutdown() {
  server.close(() => {
    try { db.close(); } catch { /* ignore */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
