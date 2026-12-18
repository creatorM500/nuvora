// Límite de peticiones persistente en SQLite.
// A diferencia de un Map en memoria, sobrevive a reinicios y se comparte entre instancias
// que usen la misma base de datos.
import crypto from 'node:crypto';
import { db } from './db.js';
import { HttpError } from './errors.js';

const MAX_KEYS = 20000;

function hashKey(key) {
  return crypto.createHash('sha256').update(String(key)).digest('hex');
}

export function rateLimit(key, max, windowMs, message = null) {
  const now = Date.now();
  const id = hashKey(key);
  const row = db.prepare('SELECT count, reset_at FROM rate_limits WHERE key = ?').get(id);
  let count = 1;
  let resetAt = now + windowMs;
  if (row && row.reset_at > now) {
    count = row.count + 1;
    resetAt = row.reset_at;
  }
  db.prepare(
    'INSERT INTO rate_limits (key, count, reset_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET count = excluded.count, reset_at = excluded.reset_at'
  ).run(id, count, resetAt);

  if (count > max) {
    const seconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    const mins = Math.ceil(seconds / 60);
    const wait = mins > 1 ? `Espera unos ${mins} minutos` : `Espera ${seconds} segundos`;
    throw new HttpError(429, message || `Demasiados intentos. ${wait} e inténtalo de nuevo.`);
  }
  return { count, remaining: Math.max(0, max - count), resetAt };
}

export function clearRateLimit(key) {
  db.prepare('DELETE FROM rate_limits WHERE key = ?').run(hashKey(key));
}

export function sweepRateLimits() {
  db.prepare('DELETE FROM rate_limits WHERE reset_at < ?').run(Date.now());
  const total = db.prepare('SELECT COUNT(*) AS n FROM rate_limits').get().n;
  if (total > MAX_KEYS) {
    db.prepare('DELETE FROM rate_limits WHERE key IN (SELECT key FROM rate_limits ORDER BY reset_at ASC LIMIT ?)').run(total - MAX_KEYS);
  }
}
