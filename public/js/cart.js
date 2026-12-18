// Carrito lateral (drawer) y contador de la cabecera.
import { icon } from './icons.js';
import { state, on, syncCart, setCartQty, removeFromCart, cartCountLocal } from './store.js';
import { money, escapeHtml, toast } from './ui.js';

const drawer = document.getElementById('cartDrawer');
const overlay = document.getElementById('drawerOverlay');
const itemsEl = document.getElementById('cartItems');
const shipEl = document.getElementById('cartShip');
const footEl = document.getElementById('cartFoot');
const headCountEl = document.getElementById('cartHeadCount');
const badgeEl = document.getElementById('cartCount');
const cartBtn = document.getElementById('cartBtn');

export function isCartOpen() {
  return drawer.classList.contains('open');
}

export function initCart() {
  cartBtn.addEventListener('click', openCart);
  document.getElementById('cartClose').addEventListener('click', closeCart);
  overlay.addEventListener('click', closeCart);

  drawer.addEventListener('click', (e) => {
    if (e.target.closest('a[href^="#/"]')) {
      closeCart();
      return;
    }
    const minus = e.target.closest('[data-cart-minus]');
    if (minus) return changeQty(Number(minus.dataset.cartMinus), -1);
    const plus = e.target.closest('[data-cart-plus]');
    if (plus) return changeQty(Number(plus.dataset.cartPlus), 1);
    const remove = e.target.closest('[data-cart-remove]');
    if (remove) {
      removeFromCart(Number(remove.dataset.cartRemove));
      syncCart();
    }
  });
  drawer.addEventListener('change', (e) => {
    const input = e.target.closest('[data-cart-qty]');
    if (!input) return;
    const id = Number(input.dataset.cartQty);
    const qty = Math.max(1, Math.floor(Number(input.value) || 1));
    setCartQty(id, qty);
    syncCart();
  });

  on('cart:changed', () => {
    renderBadge();
    if (isCartOpen()) renderCart();
  });
  on('cart:synced', (data) => {
    renderBadge();
    if (isCartOpen()) renderCart();
    for (const issue of data.issues || []) toast(issue.message, 'warning');
  });
  on('cart:sync-error', (err) => {
    if (isCartOpen() && !state.cartData) {
      itemsEl.innerHTML = `<div class="cart-empty"><h3>No pudimos cargar tu carrito</h3><p>${escapeHtml(err?.message || 'Inténtalo de nuevo.')}</p></div>`;
    }
  });

  renderBadge();
}

function renderBadge() {
  const count = cartCountLocal();
  badgeEl.textContent = String(count);
  cartBtn.setAttribute('aria-label', `Abrir carrito de compras (${count} ${count === 1 ? 'artículo' : 'artículos'})`);
}

function changeQty(id, delta) {
  const entry = state.cart.find((i) => i.id === id);
  if (!entry) return;
  const info = state.cartData?.items.find((i) => i.productId === id);
  const max = info ? info.stock : 99;
  const next = Math.min(max, Math.max(1, entry.qty + delta));
  if (next === entry.qty) return;
  setCartQty(id, next);
  syncCart();
}

export function openCart() {
  overlay.hidden = false;
  document.body.classList.add('no-scroll');
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => overlay.classList.add('show'));
  renderCart();
  syncCart();
}

export function closeCart() {
  if (!isCartOpen()) return;
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
  overlay.classList.remove('show');
  document.body.classList.remove('no-scroll');
  setTimeout(() => {
    if (!isCartOpen()) overlay.hidden = true;
  }, 300);
}

function renderCart() {
  const freeFrom = state.config?.shipping?.freeFrom ?? 50;
  const data = state.cartData;
  const infoById = new Map((data?.items || []).map((i) => [i.productId, i]));
  const entries = state.cart.map((entry) => {
    const info = infoById.get(entry.id);
    return info ? { ...info, qty: entry.qty } : { productId: entry.id, qty: entry.qty, loading: true };
  });
  const count = entries.reduce((sum, i) => sum + i.qty, 0);
  headCountEl.textContent = count ? `(${count})` : '';

  if (!entries.length) {
    shipEl.hidden = true;
    footEl.hidden = true;
    itemsEl.innerHTML = `<div class="cart-empty">
      <div class="cart-empty-ic">${icon('bag', 30)}</div>
      <h3>Tu carrito está vacío</h3>
      <p>Descubre ofertas increíbles en tecnología, hogar, moda y mucho más.</p>
      <a class="btn btn-primary" href="#/tienda">Explorar productos ${icon('arrowRight', 16)}</a>
    </div>`;
    return;
  }

  const allLoaded = entries.every((i) => !i.loading);
  const subtotal = allLoaded ? entries.reduce((sum, i) => sum + i.price * i.qty, 0) : (data?.subtotal ?? 0);
  const remaining = Math.max(0, freeFrom - subtotal);
  shipEl.hidden = false;
  const pct = Math.min(100, (subtotal / freeFrom) * 100);
  shipEl.className = `cart-ship${remaining <= 0 && allLoaded ? ' free' : ''}`;
  shipEl.innerHTML = allLoaded
    ? (remaining > 0
      ? `Te faltan <strong>${money(remaining)}</strong> para tener <strong>envío gratis</strong>.<div class="ship-track"><div class="ship-fill" style="width:${pct}%"></div></div>`
      : `¡Listo! Tu pedido tiene <strong>envío gratis</strong>. 🎉<div class="ship-track"><div class="ship-fill" style="width:100%"></div></div>`)
    : 'Calculando envío…<div class="ship-track"><div class="ship-fill" style="width:${pct}%"></div></div>';

  itemsEl.innerHTML = entries.map((it) => {
    if (it.loading) {
      return `<div class="cart-item cart-skeleton" style="grid-template-columns:76px 1fr;display:grid">
        <div class="sk" style="width:76px;height:76px;border-radius:13px"></div>
        <div><div class="sk sk-line" style="width:85%"></div><div class="sk sk-line" style="width:55%"></div><div class="sk sk-line" style="width:40%"></div></div>
      </div>`;
    }
    const href = `#/producto/${encodeURIComponent(it.slug)}`;
    return `<div class="cart-item">
      <a class="ci-img" href="${href}" aria-label="${escapeHtml(it.name)}"><img src="${escapeHtml(it.image)}" alt="${escapeHtml(it.name)}" width="76" height="76"></a>
      <div class="ci-info">
        <a class="ci-name" href="${href}">${escapeHtml(it.name)}</a>
        <span class="ci-unit">${money(it.price)} c/u</span>
        <div class="ci-controls">
          <div class="qty-stepper" role="group" aria-label="Cantidad de ${escapeHtml(it.name)}">
            <button type="button" class="qty-btn" data-cart-minus="${it.productId}" aria-label="Quitar una unidad" ${it.qty <= 1 ? 'disabled' : ''}>${icon('minus', 14)}</button>
            <input class="qty-input" type="number" inputmode="numeric" min="1" max="${it.stock}" value="${it.qty}" data-cart-qty="${it.productId}" aria-label="Cantidad">
            <button type="button" class="qty-btn" data-cart-plus="${it.productId}" aria-label="Añadir una unidad" ${it.qty >= it.stock ? 'disabled' : ''}>${icon('plus', 14)}</button>
          </div>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
        <span class="ci-total">${money(it.price * it.qty)}</span>
        <button type="button" class="ci-remove" data-cart-remove="${it.productId}" aria-label="Quitar ${escapeHtml(it.name)} del carrito">${icon('trash', 16)}</button>
      </div>
    </div>`;
  }).join('');

  footEl.hidden = false;
  footEl.innerHTML = `
    <div class="cart-sub-row"><span>Subtotal</span><strong>${allLoaded ? money(subtotal) : '…'}</strong></div>
    <p class="cart-foot-note">El envío y los cupones se calculan al finalizar la compra.</p>
    <a class="btn btn-primary btn-lg btn-block" href="#/checkout">Finalizar compra ${icon('arrowRight', 17)}</a>
    <button type="button" class="btn btn-ghost btn-block" id="cartContinue">Seguir comprando</button>`;
  footEl.querySelector('#cartContinue')?.addEventListener('click', closeCart);
}
