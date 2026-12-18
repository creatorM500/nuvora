// Estado global del cliente: configuración, usuario, carrito y favoritos.
import { api } from './api.js';

const CART_KEY = 'nv_cart_v1';
const WISH_KEY = 'nv_wish_v1';
const ORDER_TOKENS_KEY = 'nv_order_tokens_v1';
const LEGACY_DRAFT_KEY = 'nv_checkout_draft_v1';

function readJson(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* almacenamiento no disponible */
  }
}

// Los tokens de seguimiento de pedidos viven en sessionStorage: desaparecen al cerrar la pestaña.
function readOrderTokens() {
  try {
    const value = JSON.parse(sessionStorage.getItem(ORDER_TOKENS_KEY) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

export function saveOrderToken(code, token) {
  if (!code || !token) return;
  try {
    const tokens = readOrderTokens();
    tokens[String(code).toUpperCase()] = String(token);
    sessionStorage.setItem(ORDER_TOKENS_KEY, JSON.stringify(tokens));
  } catch {
    /* almacenamiento no disponible */
  }
}

export function getOrderToken(code) {
  if (!code) return '';
  return readOrderTokens()[String(code).toUpperCase()] || '';
}

// Limpia los datos personales guardados en el navegador (al cerrar sesión o cambiar de usuario).
export function clearPrivateData() {
  try {
    localStorage.removeItem(LEGACY_DRAFT_KEY);
  } catch {
    /* ignore */
  }
  try {
    sessionStorage.removeItem(ORDER_TOKENS_KEY);
  } catch {
    /* ignore */
  }
}

function sanitizeCart(items) {
  if (!Array.isArray(items)) return [];
  const map = new Map();
  for (const it of items) {
    const id = Number(it?.id);
    const qty = Math.floor(Number(it?.qty));
    if (Number.isInteger(id) && id > 0 && Number.isFinite(qty) && qty > 0) {
      map.set(id, Math.min(99, (map.get(id) || 0) + qty));
    }
  }
  return [...map.entries()].map(([id, qty]) => ({ id, qty }));
}

function sanitizeWish(items) {
  if (!Array.isArray(items)) return [];
  return [...new Set(items.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
}

export const state = {
  config: null,
  categories: [],
  user: null,
  cart: sanitizeCart(readJson(CART_KEY, [])),
  wishlist: sanitizeWish(readJson(WISH_KEY, [])),
  cartData: null, // último carrito validado por el servidor
};

// ── Bus de eventos ──
const listeners = new Map();
export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}
export function emit(event, detail) {
  for (const fn of listeners.get(event) || []) {
    try {
      fn(detail);
    } catch (err) {
      console.error(err);
    }
  }
}

// ── Usuario ──
export function setUser(user) {
  state.user = user || null;
  emit('user:changed', state.user);
}

// ── Carrito ──
export function cartCountLocal() {
  return state.cart.reduce((sum, i) => sum + i.qty, 0);
}

function saveCart() {
  writeJson(CART_KEY, state.cart);
}

export function addToCart(id, qty = 1) {
  id = Number(id);
  qty = Math.max(1, Math.floor(Number(qty) || 1));
  const existing = state.cart.find((i) => i.id === id);
  if (existing) existing.qty = Math.min(99, existing.qty + qty);
  else state.cart.push({ id, qty: Math.min(99, qty) });
  saveCart();
  emit('cart:changed', { reason: 'add', id, qty });
}

export function setCartQty(id, qty) {
  id = Number(id);
  qty = Math.floor(Number(qty) || 0);
  if (qty <= 0) {
    state.cart = state.cart.filter((i) => i.id !== id);
  } else {
    const item = state.cart.find((i) => i.id === id);
    if (item) item.qty = Math.min(99, qty);
    else state.cart.push({ id, qty: Math.min(99, qty) });
  }
  saveCart();
  emit('cart:changed', { reason: 'qty', id });
}

export function removeFromCart(id) {
  state.cart = state.cart.filter((i) => i.id !== Number(id));
  saveCart();
  emit('cart:changed', { reason: 'remove', id: Number(id) });
}

export function clearCart() {
  state.cart = [];
  state.cartData = { items: [], subtotal: 0, count: 0, issues: [], normalized: [] };
  saveCart();
  emit('cart:changed', { reason: 'clear' });
  emit('cart:synced', state.cartData);
}

let syncSeq = 0;

/** Valida el carrito contra el servidor (precios, stock, productos eliminados). */
export async function syncCart() {
  const seq = ++syncSeq;
  if (!state.cart.length) {
    state.cartData = { items: [], subtotal: 0, count: 0, issues: [], normalized: [] };
    emit('cart:synced', state.cartData);
    return state.cartData;
  }
  try {
    const data = await api('/api/cart', { method: 'POST', body: { items: state.cart } });
    if (seq !== syncSeq) return state.cartData;
    const before = JSON.stringify(state.cart);
    const after = JSON.stringify(data.normalized);
    state.cartData = data;
    if (before !== after) {
      state.cart = data.normalized;
      saveCart();
    }
    emit('cart:synced', data);
    if (before !== after) emit('cart:changed', { reason: 'sync' });
    return data;
  } catch (err) {
    if (seq === syncSeq) emit('cart:sync-error', err);
    return state.cartData;
  }
}

// ── Favoritos ──
export function isWished(id) {
  return state.wishlist.includes(Number(id));
}

export function toggleWish(id) {
  id = Number(id);
  const has = isWished(id);
  state.wishlist = has ? state.wishlist.filter((x) => x !== id) : [...state.wishlist, id];
  writeJson(WISH_KEY, state.wishlist);
  emit('wish:changed', { id, wished: !has });
  return !has;
}
