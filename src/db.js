import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config, dbPath } from './config.js';
import { hashPassword, randomCode } from './auth.js';
import { categories, products, coupons, reviewPool } from './seed-data.js';

fs.mkdirSync(config.dataDir, { recursive: true });

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','admin')),
  totp_secret TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  email_verified INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  password_changed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#0f8a5f',
  description TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  description TEXT NOT NULL,
  features TEXT NOT NULL DEFAULT '[]',
  price REAL NOT NULL,
  compare_price REAL,
  stock INTEGER NOT NULL DEFAULT 0,
  image TEXT NOT NULL DEFAULT '',
  badge TEXT NOT NULL DEFAULT '',
  rating REAL NOT NULL DEFAULT 0,
  review_count INTEGER NOT NULL DEFAULT 0,
  sold_count INTEGER NOT NULL DEFAULT 0,
  is_featured INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL,
  is_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  public_token TEXT,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT '',
  postal_code TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  payment_method TEXT NOT NULL CHECK (payment_method IN ('card','cod','transfer')),
  payment_status TEXT NOT NULL DEFAULT 'pendiente' CHECK (payment_status IN ('pendiente','pagado','reembolsado')),
  subtotal REAL NOT NULL,
  discount REAL NOT NULL DEFAULT 0,
  shipping REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL,
  coupon_code TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','preparando','enviado','entregado','cancelado')),
  expires_at INTEGER,
  cancel_reason TEXT NOT NULL DEFAULT '',
  payment_ref TEXT NOT NULL DEFAULT '',
  payment_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  image TEXT NOT NULL DEFAULT '',
  price REAL NOT NULL,
  qty INTEGER NOT NULL,
  line_total REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS coupons (
  code TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('percent','fixed')),
  value REAL NOT NULL,
  min_subtotal REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  description TEXT NOT NULL DEFAULT '',
  expires_at TEXT,
  max_uses INTEGER NOT NULL DEFAULT 0,
  per_user_limit INTEGER NOT NULL DEFAULT 0,
  used_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS coupon_redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  coupon_code TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  order_id INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_redemptions_coupon ON coupon_redemptions(coupon_code);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  entity TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  reset_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS email_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  purpose TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS newsletter (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recipient TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'simulado' CHECK (status IN ('enviado','simulado','error')),
  provider TEXT NOT NULL DEFAULT '',
  provider_id TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_email_log_created ON email_log(created_at DESC);
`;

db.exec(SCHEMA);

// Migraciones ligeras para bases de datos creadas con versiones anteriores.
const tableColumns = (table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
const addColumn = (table, column, definition) => {
  if (!tableColumns(table).includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
};
const sessionColumns = tableColumns('sessions');
if (sessionColumns.includes('token') && !sessionColumns.includes('token_hash')) {
  db.exec('ALTER TABLE sessions RENAME COLUMN token TO token_hash');
  // Los tokens antiguos estaban en claro; se invalidan al migrar.
  db.exec('DELETE FROM sessions');
}
if (!tableColumns('orders').includes('public_token')) {
  db.exec('ALTER TABLE orders ADD COLUMN public_token TEXT');
}
addColumn('users', 'totp_secret', 'TEXT');
addColumn('users', 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0');
addColumn('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 1');
addColumn('users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0');
addColumn('users', 'password_changed_at', 'TEXT');
addColumn('reviews', 'is_verified', 'INTEGER NOT NULL DEFAULT 0');
addColumn('orders', 'expires_at', 'INTEGER');
addColumn('orders', 'cancel_reason', "TEXT NOT NULL DEFAULT ''");
addColumn('orders', 'payment_ref', "TEXT NOT NULL DEFAULT ''");
addColumn('orders', 'payment_url', "TEXT NOT NULL DEFAULT ''");
addColumn('coupons', 'expires_at', 'TEXT');
addColumn('coupons', 'max_uses', 'INTEGER NOT NULL DEFAULT 0');
addColumn('coupons', 'per_user_limit', 'INTEGER NOT NULL DEFAULT 0');
addColumn('coupons', 'used_count', 'INTEGER NOT NULL DEFAULT 0');
try {
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_user_product ON reviews(product_id, user_id) WHERE user_id IS NOT NULL');
} catch (err) {
  console.warn('[db] No se pudo crear el índice único de reseñas:', err.message);
}

function toSqlDate(date) {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function mulberry32(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function computeDiscount(coupon, subtotal) {
  if (!coupon || !coupon.active) return 0;
  if (subtotal < coupon.min_subtotal) return 0;
  const raw = coupon.type === 'percent' ? (subtotal * coupon.value) / 100 : coupon.value;
  return Math.round(Math.min(raw, subtotal) * 100) / 100;
}

export function computeShipping(subtotalAfterDiscount) {
  return subtotalAfterDiscount >= config.shipping.freeFrom ? 0 : config.shipping.flat;
}

export function uniqueOrderCode() {
  for (let i = 0; i < 20; i++) {
    const code = `NV-${randomCode(6)}`;
    const exists = db.prepare('SELECT 1 FROM orders WHERE code = ?').get(code);
    if (!exists) return code;
  }
  return `NV-${randomCode(8)}`;
}

function insertOrderSeed(order) {
  const now = new Date();
  const created = new Date(now.getTime() - order.hoursAgo * 3600 * 1000);
  const productStmt = db.prepare('SELECT * FROM products WHERE slug = ?');
  let subtotal = 0;
  const lines = order.items.map(([slug, qty]) => {
    const p = productStmt.get(slug);
    if (!p) throw new Error(`Producto semilla no encontrado: ${slug}`);
    const lineTotal = Math.round(p.price * qty * 100) / 100;
    subtotal += lineTotal;
    return { p, qty, lineTotal };
  });
  subtotal = Math.round(subtotal * 100) / 100;
  let discount = 0;
  let couponCode = '';
  if (order.coupon) {
    const c = db.prepare('SELECT * FROM coupons WHERE code = ?').get(order.coupon);
    discount = computeDiscount(c, subtotal);
    if (discount > 0) couponCode = c.code;
  }
  const shipping = computeShipping(subtotal - discount);
  const total = Math.round((subtotal - discount + shipping) * 100) / 100;
  const code = uniqueOrderCode();
  const createdSql = toSqlDate(created);
  const res = db
    .prepare(
      `INSERT INTO orders (code, user_id, customer_name, email, phone, address, city, region, postal_code, notes, payment_method, payment_status, subtotal, discount, shipping, total, coupon_code, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      code, order.userId ?? null, order.name, order.email, order.phone || '+1 555 000 0000', order.address, order.city,
      order.region || '', order.postalCode || '', order.notes || '', order.paymentMethod, order.paymentStatus || 'pendiente',
      subtotal, discount, shipping, total, couponCode, order.status, createdSql, createdSql
    );
  const orderId = Number(res.lastInsertRowid);
  const itemStmt = db.prepare(
    'INSERT INTO order_items (order_id, product_id, name, image, price, qty, line_total) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  for (const l of lines) {
    itemStmt.run(orderId, l.p.id, l.p.name, l.p.image, l.p.price, l.qty, l.lineTotal);
  }
  // Los pedidos de ejemplo también cuentan como canje de cupón.
  if (couponCode) {
    db.prepare('INSERT INTO coupon_redemptions (coupon_code, email, user_id, order_id) VALUES (?, ?, ?, ?)').run(
      couponCode,
      order.email,
      order.userId ?? null,
      orderId
    );
    db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE code = ?').run(couponCode);
  }
}

export function seed() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM categories').get().n;
  if (count > 0) return;

  console.log('→ Inicializando base de datos con el catálogo de ejemplo…');

  // Categorías
  const insCat = db.prepare('INSERT INTO categories (slug, name, emoji, color, description, sort) VALUES (?, ?, ?, ?, ?, ?)');
  categories.forEach((c, i) => insCat.run(c.slug, c.name, c.emoji, c.color, c.description, i));
  const catIdBySlug = Object.fromEntries(db.prepare('SELECT id, slug FROM categories').all().map((c) => [c.slug, c.id]));

  // Usuarios
  const insUser = db.prepare('INSERT INTO users (name, email, password_hash, role, phone, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  const daysAgo = (d) => toSqlDate(new Date(Date.now() - d * 86400 * 1000));
  insUser.run(config.seedAdmin.name, config.seedAdmin.email, hashPassword(config.seedAdmin.password), 'admin', '+1 555 010 0000', daysAgo(90));

  // Las cuentas y los datos de ejemplo solo se crean en modo demo.
  let demoId = null;
  let fakeCustomers = [];
  if (config.demoMode) {
    demoId = Number(insUser.run(config.seedCustomer.name, config.seedCustomer.email, hashPassword(config.seedCustomer.password), 'customer', '+1 555 010 0001', daysAgo(45)).lastInsertRowid);
    fakeCustomers = [
      ['Ana Morales', 'ana.morales@example.com', 38],
      ['Luis Torres', 'luis.torres@example.com', 30],
      ['Camila Ríos', 'camila.rios@example.com', 21],
      ['Jorge Vargas', 'jorge.vargas@example.com', 12],
    ].map(([name, email, days]) => ({
      id: Number(insUser.run(name, email, hashPassword('Cliente123!'), 'customer', '', daysAgo(days)).lastInsertRowid),
      name, email,
    }));
  }

  // Productos
  const insProd = db.prepare(
    `INSERT INTO products (slug, name, category_id, description, features, price, compare_price, stock, image, badge, is_featured, sold_count, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  products.forEach((p, idx) => {
    insProd.run(
      p.slug, p.name, catIdBySlug[p.cat], p.description, JSON.stringify(p.features || []), p.price, p.compare ?? null, p.stock,
      `/img/products/${p.slug}.jpg`, p.badge || '', p.featured ? 1 : 0, p.sold || 0,
      // Los últimos productos del catálogo se consideran "recién llegados"
      daysAgo(Math.max(0, Math.round((products.length - idx) * 1.3)))
    );
  });

  // Reseñas de ejemplo (deterministas), solo en modo demo.
  if (config.demoMode) {
    const rand = mulberry32(20261124);
    const allProducts = db.prepare('SELECT id FROM products ORDER BY id').all();
    const insReview = db.prepare('INSERT INTO reviews (product_id, user_id, author_name, rating, comment, is_verified, created_at) VALUES (?, NULL, ?, ?, ?, 1, ?)');
    for (const { id: productId } of allProducts) {
      const n = 2 + Math.floor(rand() * 3); // 2 a 4 reseñas
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const name = reviewPool.names[Math.floor(rand() * reviewPool.names.length)];
        const comment = reviewPool.comments[Math.floor(rand() * reviewPool.comments.length)];
        const r = rand();
        const rating = r < 0.62 ? 5 : r < 0.92 ? 4 : 3;
        sum += rating;
        insReview.run(productId, name, rating, comment, toSqlDate(new Date(Date.now() - Math.floor(rand() * 80 + 1) * 86400 * 1000)));
      }
      const avg = Math.round((sum / n) * 10) / 10;
      db.prepare('UPDATE products SET rating = ?, review_count = ? WHERE id = ?').run(avg, n, productId);
    }
  }

  // Cupones
  const insCoupon = db.prepare('INSERT INTO coupons (code, type, value, min_subtotal, active, description, expires_at, max_uses, per_user_limit, used_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)');
  for (const c of coupons) {
    insCoupon.run(c.code, c.type, c.value, c.min_subtotal, c.active, c.description, c.expires_at || null, c.max_uses || 0, c.per_user_limit || 0);
  }

  // Pedidos de ejemplo (para que el panel de administración tenga datos), solo en modo demo.
  if (config.demoMode) {
  const guests = [
    ['Roberto Díaz', 'roberto.diaz@example.com'],
    ['Elena Castro', 'elena.castro@example.com'],
  ];
  const sampleOrders = [
    { hoursAgo: 3, name: guests[0][0], email: guests[0][1], address: 'Calle Roble 118', city: 'Ciudad Demo', region: 'Centro', postalCode: '01010', items: [['audifonos-inalambricos-pro', 1], ['botella-termica-acero', 1]], paymentMethod: 'card', paymentStatus: 'pagado', status: 'pendiente' },
    { hoursAgo: 9, userId: demoId, name: config.seedCustomer.name, email: config.seedCustomer.email, address: 'Av. Reforma 502, Depto 3B', city: 'Ciudad Demo', region: 'Centro', postalCode: '01020', items: [['freidora-de-aire-5l', 1], ['cafe-grano-especialidad', 1]], paymentMethod: 'card', paymentStatus: 'pagado', status: 'preparando', coupon: 'ENVIOGRATIS' },
    { hoursAgo: 26, userId: fakeCustomers[0].id, name: fakeCustomers[0].name, email: fakeCustomers[0].email, address: 'Calle Los Pinos 45', city: 'Villa Verde', region: 'Norte', postalCode: '02030', items: [['rutina-skincare-4-pasos', 1], ['set-brochas-maquillaje', 1]], paymentMethod: 'transfer', paymentStatus: 'pagado', status: 'preparando' },
    { hoursAgo: 33, name: guests[1][0], email: guests[1][1], address: 'Pasaje Sol 7', city: 'Ciudad Demo', region: 'Centro', postalCode: '01015', items: [['tenis-urbanos-blancos', 1], ['sudadera-con-capucha', 1]], paymentMethod: 'cod', paymentStatus: 'pendiente', status: 'enviado' },
    { hoursAgo: 52, userId: fakeCustomers[1].id, name: fakeCustomers[1].name, email: fakeCustomers[1].email, address: 'Av. del Puerto 1200', city: 'Puerto Claro', region: 'Costa', postalCode: '03040', items: [['smartwatch-deportivo-gps', 1]], paymentMethod: 'card', paymentStatus: 'pagado', status: 'enviado' },
    { hoursAgo: 74, userId: fakeCustomers[2].id, name: fakeCustomers[2].name, email: fakeCustomers[2].email, address: 'Calle Magnolia 89', city: 'Ciudad Demo', region: 'Centro', postalCode: '01025', items: [['bloques-construccion-500', 1], ['peluche-oso-gigante', 1], ['rompecabezas-1000-piezas', 1]], paymentMethod: 'card', paymentStatus: 'pagado', status: 'entregado', coupon: 'BIENVENIDA10' },
    { hoursAgo: 98, userId: demoId, name: config.seedCustomer.name, email: config.seedCustomer.email, address: 'Av. Reforma 502, Depto 3B', city: 'Ciudad Demo', region: 'Centro', postalCode: '01020', items: [['tapete-yoga-antideslizante', 1]], paymentMethod: 'cod', paymentStatus: 'pagado', status: 'entregado' },
    { hoursAgo: 121, userId: fakeCustomers[3].id, name: fakeCustomers[3].name, email: fakeCustomers[3].email, address: 'Calle Cedros 330', city: 'Villa Verde', region: 'Norte', postalCode: '02035', items: [['comedero-automatico-6l', 1], ['cama-ortopedica-perro', 1]], paymentMethod: 'card', paymentStatus: 'pagado', status: 'entregado' },
    { hoursAgo: 140, name: guests[0][0], email: guests[0][1], address: 'Calle Roble 118', city: 'Ciudad Demo', region: 'Centro', postalCode: '01010', items: [['set-sartenes-antiadherentes', 1]], paymentMethod: 'transfer', paymentStatus: 'pagado', status: 'cancelado' },
  ];
  db.exec('BEGIN');
  try {
    for (const o of sampleOrders) insertOrderSeed(o);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  }

  console.log('✓ Base de datos lista.');
}

seed();
