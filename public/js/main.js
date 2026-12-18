// Punto de entrada del frontend: arranque, enrutador por hash y eventos globales.
import { api } from './api.js';
import { state, on, setUser, addToCart, toggleWish, syncCart } from './store.js';
import { icon } from './icons.js';
import { toast, escapeHtml, closeModal, isModalOpen } from './ui.js';
import { initCart, openCart, closeCart, isCartOpen } from './cart.js';
import { renderHome } from './views/home.js';
import { renderCatalog } from './views/catalog.js';
import { renderProduct } from './views/product.js';
import { renderCheckout } from './views/checkout.js';
import { renderOrder } from './views/order.js';
import { renderAuth } from './views/auth.js';
import { renderAccount } from './views/account.js';
import { renderFavorites } from './views/favorites.js';
import { renderAdmin } from './views/admin.js';

const brandName = () => state.config?.brand?.name || 'Nuvora';

const routes = [
  { re: /^\/$/, view: renderHome, title: 'Todo lo que buscas, en un solo lugar', nav: 'inicio' },
  { re: /^\/tienda$/, view: renderCatalog, title: 'Tienda', nav: 'tienda' },
  { re: /^\/producto\/([^/]+)$/, view: renderProduct, keys: ['slug'], title: 'Producto' },
  { re: /^\/checkout$/, view: renderCheckout, title: 'Finalizar compra' },
  { re: /^\/pedido\/([^/]+)$/, view: renderOrder, keys: ['code'], title: 'Detalle del pedido' },
  { re: /^\/acceso$/, view: renderAuth, title: 'Iniciar sesión' },
  { re: /^\/cuenta$/, view: renderAccount, title: 'Mi cuenta' },
  { re: /^\/favoritos$/, view: renderFavorites, title: 'Mis favoritos' },
  { re: /^\/admin$/, view: renderAdmin, title: 'Panel de administración' },
];

const viewEl = document.getElementById('view');
const headerWrap = document.getElementById('headerWrap');
const searchInput = document.getElementById('searchInput');
const catNav = document.getElementById('catNav');
const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const accountLabel = document.getElementById('accountLabel');
const accountLink = document.getElementById('accountLink');
const adminQuick = document.getElementById('adminQuick');
const wishCount = document.getElementById('wishCount');

let cleanup = null;
let renderSeq = 0;
let hasRendered = false;

function parseHash() {
  const raw = location.hash || '';
  if (raw && !raw.startsWith('#/')) return null; // anclas internas (p. ej. #view)
  const withoutHash = raw.replace(/^#/, '') || '/';
  const qIndex = withoutHash.indexOf('?');
  const pathRaw = qIndex >= 0 ? withoutHash.slice(0, qIndex) : withoutHash;
  const queryRaw = qIndex >= 0 ? withoutHash.slice(qIndex + 1) : '';
  const path = pathRaw.replace(/\/+$/, '') || '/';
  return { path, query: new URLSearchParams(queryRaw) };
}

function closeMobileNav() {
  headerWrap.classList.remove('nav-open');
  mobileMenuBtn.setAttribute('aria-expanded', 'false');
  mobileMenuBtn.setAttribute('aria-label', 'Abrir menú de categorías');
}

function updateHeader() {
  const user = state.user;
  accountLabel.textContent = user ? user.name.split(/\s+/)[0] : 'Cuenta';
  accountLink.setAttribute('href', user ? '#/cuenta' : '#/acceso');
  accountLink.setAttribute('aria-label', user ? `Mi cuenta (${user.name})` : 'Iniciar sesión');
  adminQuick.hidden = !(user && user.role === 'admin');
  const wc = state.wishlist.length;
  wishCount.hidden = wc === 0;
  wishCount.textContent = String(wc);
}

function renderNav() {
  const cats = state.categories || [];
  catNav.innerHTML =
    `<a class="nav-link" href="#/" data-nav="inicio">${icon('home', 16)} Inicio</a>` +
    `<a class="nav-link" href="#/tienda" data-nav="tienda">Todo</a>` +
    cats
      .map(
        (c) =>
          `<a class="nav-link" href="#/tienda?cat=${encodeURIComponent(c.slug)}" data-nav="cat-${escapeHtml(c.slug)}"><span class="nav-emoji" aria-hidden="true">${escapeHtml(c.emoji)}</span> ${escapeHtml(c.name)}</a>`
      )
      .join('') +
    `<a class="nav-link nav-sale" href="#/tienda?onSale=1" data-nav="ofertas">${icon('percent', 15)} Ofertas</a>`;
}

function updateNavActive(path, query) {
  const active = new Set();
  if (path === '/') active.add('inicio');
  else if (path === '/tienda') {
    if (query.get('onSale') === '1') active.add('ofertas');
    else if (query.get('cat')) active.add(`cat-${query.get('cat')}`);
    else if (!query.get('q')) active.add('tienda');
  }
  catNav.querySelectorAll('.nav-link').forEach((a) => {
    a.classList.toggle('active', active.has(a.dataset.nav));
  });
}

function closeOverlays() {
  if (isCartOpen()) closeCart();
  if (isModalOpen()) closeModal();
  closeMobileNav();
}

export function goTo(hash) {
  const target = hash.startsWith('#') ? hash : `#${hash}`;
  if (location.hash === target) renderRoute();
  else location.hash = target;
}

async function renderRoute() {
  const parsed = parseHash();
  if (!parsed) return; // no es una ruta de la app
  const seq = ++renderSeq;
  const { path, query } = parsed;

  closeOverlays();
  if (hasRendered) window.scrollTo(0, 0);
  hasRendered = true;
  if (cleanup) {
    try {
      cleanup();
    } catch (err) {
      console.error(err);
    }
    cleanup = null;
  }
  updateNavActive(path, query);
  if (path === '/tienda' || path === '/') searchInput.value = path === '/tienda' ? query.get('q') || '' : '';
  else if (document.activeElement !== searchInput) searchInput.value = '';

  let matched = null;
  let params = {};
  for (const r of routes) {
    const m = r.re.exec(path);
    if (!m) continue;
    matched = r;
    (r.keys || []).forEach((k, i) => {
      try {
        params[k] = decodeURIComponent(m[i + 1]);
      } catch {
        params[k] = m[i + 1];
      }
    });
    break;
  }

  if (!matched) {
    document.title = `Página no encontrada — ${brandName()}`;
    viewEl.innerHTML = `<div class="container"><div class="notfound">
      <div class="notfound-code">404</div>
      <h1>No encontramos esta página</h1>
      <p>Puede que el enlace haya cambiado o que la página ya no exista. Vuelve al inicio y sigue explorando.</p>
      <a class="btn btn-primary btn-lg" href="#/">${icon('home', 17)} Ir al inicio</a>
    </div></div>`;
    viewEl.focus({ preventScroll: true });
    return;
  }

  document.title = `${matched.title} — ${brandName()}`;
  const ctx = {
    path,
    params,
    query,
    isCurrent: () => seq === renderSeq,
    navigate: (hash, opts = {}) => {
      const target = hash.startsWith('#') ? hash : `#${hash}`;
      if (opts.replace) {
        history.replaceState(null, '', target);
        if (seq === renderSeq) renderRoute();
      } else {
        goTo(target);
      }
    },
    setTitle: (title) => {
      if (seq === renderSeq) document.title = `${title} — ${brandName()}`;
    },
  };

  try {
    const ret = await matched.view(viewEl, ctx);
    if (typeof ret === 'function') {
      if (seq === renderSeq) cleanup = ret;
      else ret();
    }
  } catch (err) {
    if (seq !== renderSeq) return;
    console.error(err);
    viewEl.innerHTML = `<div class="container"><div class="empty-state" style="margin:48px auto;max-width:640px">
      <div class="empty-ic">${icon('alert', 30)}</div>
      <h3>Algo salió mal</h3>
      <p>${escapeHtml(err?.message || 'No pudimos cargar esta sección.')}</p>
      <div class="empty-action"><button type="button" class="btn btn-primary" id="retryRoute">Reintentar</button></div>
    </div></div>`;
    viewEl.querySelector('#retryRoute')?.addEventListener('click', () => renderRoute());
  }
}

// ── Búsqueda ──
document.getElementById('searchForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = searchInput.value.trim();
  goTo(q ? `#/tienda?q=${encodeURIComponent(q)}` : '#/tienda');
  searchInput.blur();
});

// ── Menú móvil ──
mobileMenuBtn.addEventListener('click', () => {
  const open = !headerWrap.classList.contains('nav-open');
  headerWrap.classList.toggle('nav-open', open);
  mobileMenuBtn.setAttribute('aria-expanded', String(open));
  mobileMenuBtn.setAttribute('aria-label', open ? 'Cerrar menú de categorías' : 'Abrir menú de categorías');
});
catNav.addEventListener('click', (e) => {
  if (e.target.closest('a')) closeMobileNav();
});
document.addEventListener('click', (e) => {
  if (headerWrap.classList.contains('nav-open') && !e.target.closest('#headerWrap') && !e.target.closest('#mobileMenuBtn')) {
    closeMobileNav();
  }
});

// ── Cupón de la barra de anuncio ──
document.getElementById('copyCoupon')?.addEventListener('click', async (e) => {
  const code = e.currentTarget.dataset.code || 'BIENVENIDA10';
  let copied = false;
  try {
    await navigator.clipboard.writeText(code);
    copied = true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = code;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    ta.remove();
  }
  toast(copied ? `Cupón ${code} copiado. Aplícalo al finalizar tu compra.` : `Usa el cupón ${code} al finalizar tu compra.`, copied ? 'success' : 'info');
});

// ── Teclado: cerrar overlays ──
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (isModalOpen()) closeModal();
  else if (isCartOpen()) closeCart();
  else if (headerWrap.classList.contains('nav-open')) closeMobileNav();
});

// ── Acciones globales delegadas ──
function readQty(btn) {
  const sel = btn.dataset.qtyFrom;
  if (!sel) return 1;
  const input = document.querySelector(sel);
  const max = Number(input?.max) || 99;
  const qty = Math.max(1, Math.min(max > 0 ? max : 99, Math.floor(Number(input?.value) || 1)));
  if (input) input.value = String(qty);
  return qty;
}

document.addEventListener('click', (e) => {
  const wishBtn = e.target.closest('[data-wish]');
  if (wishBtn) {
    e.preventDefault();
    const id = Number(wishBtn.dataset.wish);
    const wished = toggleWish(id);
    document.querySelectorAll(`[data-wish="${id}"]`).forEach((btn) => {
      btn.classList.toggle('active', wished);
      btn.setAttribute('aria-pressed', String(wished));
      btn.setAttribute('aria-label', wished ? 'Quitar de favoritos' : 'Añadir a favoritos');
      btn.title = wished ? 'Quitar de favoritos' : 'Añadir a favoritos';
    });
    toast(wished ? 'Guardado en tus favoritos.' : 'Quitado de tus favoritos.', wished ? 'success' : 'info', { duration: 2000 });
    return;
  }

  const addBtn = e.target.closest('[data-add]');
  if (addBtn) {
    e.preventDefault();
    const id = Number(addBtn.dataset.add);
    if (!id) return;
    const qty = readQty(addBtn);
    addToCart(id, qty);
    const name = addBtn.dataset.name;
    const openDrawer = addBtn.dataset.open === 'cart';
    syncCart().then((data) => {
      const info = data?.items?.find((i) => i.productId === id);
      if (!info) return; // el servidor ya avisó del problema (agotado / no disponible)
      if (openDrawer) openCart();
      else toast(name ? `“${name}” se añadió al carrito.` : 'Producto añadido al carrito.', 'success', { duration: 2600 });
    });
    return;
  }

  const buyBtn = e.target.closest('[data-buy-now]');
  if (buyBtn) {
    e.preventDefault();
    const id = Number(buyBtn.dataset.buyNow);
    if (!id) return;
    const qty = readQty(buyBtn);
    addToCart(id, qty);
    syncCart().then((data) => {
      const info = data?.items?.find((i) => i.productId === id);
      if (!info) return;
      goTo('#/checkout');
    });
  }
});

// Algunos navegadores disparan click en enlaces internos al hacer scroll al ancla: evitamos recargas
window.addEventListener('hashchange', (e) => {
  if (!location.hash || !location.hash.startsWith('#/')) return;
  renderRoute();
});
window.addEventListener('popstate', () => {
  if (isModalOpen()) closeModal();
  if (isCartOpen()) closeCart();
});
// Cambios de URL que no disparan hashchange (filtros del catálogo con history.replaceState)
window.addEventListener('nv:locationchange', () => {
  const parsed = parseHash();
  if (!parsed) return;
  updateNavActive(parsed.path, parsed.query);
  if (parsed.path === '/tienda') searchInput.value = parsed.query.get('q') || '';
});

on('user:changed', updateHeader);
on('wish:changed', updateHeader);

async function boot() {
  initCart();
  updateHeader();
  document.getElementById('year').textContent = String(new Date().getFullYear());

  try {
    const [config] = await Promise.all([api('/api/config'), api('/api/auth/me').then((d) => setUser(d.user)).catch(() => setUser(null))]);
    state.config = config;
    state.categories = config.categories || [];
  } catch (err) {
    viewEl.innerHTML = `<div class="container"><div class="empty-state" style="margin:60px auto;max-width:620px">
      <div class="empty-ic">${icon('alert', 30)}</div>
      <h3>No pudimos conectar con la tienda</h3>
      <p>${escapeHtml(err?.message || 'Revisa tu conexión e inténtalo de nuevo.')}</p>
      <div class="empty-action"><button type="button" class="btn btn-primary" id="bootRetry">Reintentar</button></div>
    </div></div>`;
    viewEl.querySelector('#bootRetry')?.addEventListener('click', () => location.reload());
    return;
  }

  renderNav();
  updateHeader();
  syncCart();
  await renderRoute();
}

boot();
