// Utilidades de interfaz: formato, estrellas, tarjetas de producto, toasts y modales.
import { icon, starSvg } from './icons.js';
import { state, isWished } from './store.js';

export const money = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function formatDate(isoStr, opts = {}) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric', ...opts });
}

export function formatDateTime(isoStr) {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}`;
}

export function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || '?';
}

export function toQueryString(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === '' || v === null || v === undefined || v === false) continue;
    sp.set(k, v === true ? '1' : String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export function starsHtml(rating = 0, size = 14) {
  const r = Math.max(0, Math.min(5, Number(rating) || 0));
  let html = `<span class="stars" role="img" aria-label="${r.toFixed(1)} de 5 estrellas">`;
  for (let i = 1; i <= 5; i++) {
    const pct = Math.max(0, Math.min(1, r - i + 1)) * 100;
    html += `<span class="star"><span class="star-bg">${starSvg(size)}</span><span class="star-fill" style="width:${pct.toFixed(1)}%">${starSvg(size)}</span></span>`;
  }
  return `${html}</span>`;
}

// ── Toasts ──
export function toast(message, type = 'success', { duration = 3800 } = {}) {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const ic = { success: 'checkCircle', error: 'alert', warning: 'alert', info: 'info' }[type] || 'info';
  el.innerHTML = `${icon(ic, 19)}<span>${escapeHtml(message)}</span><button type="button" class="toast-x" aria-label="Cerrar aviso">${icon('x', 15)}</button>`;
  const remove = () => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 260);
  };
  el.querySelector('.toast-x').addEventListener('click', remove);
  stack.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(remove, duration);
}

// ── Modales ──
let modalLastFocus = null;
let onModalClose = null;
let modalOpenFrame = 0;

export function openModal({ title, body, size = '', onMount = null, onClose = null }) {
  const root = document.getElementById('modalRoot');
  const panel = root.querySelector('.modal-panel');
  panel.className = `modal-panel${size === 'lg' ? ' modal-lg' : size === 'sm' ? ' modal-sm' : ''}`;
  document.getElementById('modalTitle').textContent = title;
  const bodyEl = document.getElementById('modalBody');
  bodyEl.innerHTML = body;
  bodyEl.scrollTop = 0;
  modalLastFocus = document.activeElement;
  onModalClose = onClose || null;
  if (modalOpenFrame) cancelAnimationFrame(modalOpenFrame);
  root.hidden = false;
  document.body.classList.add('no-scroll');
  modalOpenFrame = requestAnimationFrame(() => {
    modalOpenFrame = 0;
    root.classList.add('open');
  });
  setTimeout(() => {
    const target = bodyEl.querySelector('[autofocus], input:not([type=hidden]):not([type=checkbox]), select, textarea') || panel.querySelector('[data-modal-close]');
    target?.focus?.();
  }, 50);
  if (onMount) onMount(bodyEl, { close: closeModal });
}

export function closeModal() {
  const root = document.getElementById('modalRoot');
  if (modalOpenFrame) {
    cancelAnimationFrame(modalOpenFrame);
    modalOpenFrame = 0;
  }
  if (root.hidden) return;
  root.classList.remove('open');
  document.body.classList.remove('no-scroll');
  const cb = onModalClose;
  onModalClose = null;
  if (cb) cb();
  setTimeout(() => {
    // Si mientras tanto se abrió otro modal, no lo ocultamos
    if (!root.classList.contains('open') && !modalOpenFrame) {
      root.hidden = true;
      document.getElementById('modalBody').innerHTML = '';
    }
  }, 190);
  modalLastFocus?.focus?.();
}

export function isModalOpen() {
  const root = document.getElementById('modalRoot');
  return root && !root.hidden;
}

export function confirmDialog({ title = '¿Estás seguro?', message = '', confirmText = 'Confirmar', cancelText = 'Cancelar', danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    openModal({
      title,
      size: 'sm',
      body: `<p class="confirm-text">${escapeHtml(message)}</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" data-confirm="0">${escapeHtml(cancelText)}</button>
          <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm="1">${escapeHtml(confirmText)}</button>
        </div>`,
      onClose: () => done(false),
      onMount: (body) => {
        body.querySelectorAll('[data-confirm]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const val = btn.dataset.confirm === '1';
            settled = true;
            onModalClose = null;
            closeModal();
            resolve(val);
          });
        });
      },
    });
  });
}

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-modal-close]')) closeModal();
});

// ── Tarjetas de producto ──
export function productCard(p) {
  const wished = isWished(p.id);
  const href = `#/producto/${encodeURIComponent(p.slug)}`;
  const threshold = state.config?.lowStockThreshold ?? 5;
  const freeFrom = state.config?.shipping?.freeFrom ?? 50;
  const lowStock = p.stock > 0 && p.stock <= threshold;
  const soldOut = p.stock <= 0;
  const badges = [];
  if (p.discount > 0) badges.push(`<span class="badge badge-sale">-${p.discount}%</span>`);
  if (p.badge) badges.push(`<span class="badge ${p.badge === 'Nuevo' ? 'badge-new' : 'badge-top'}">${escapeHtml(p.badge)}</span>`);
  const note = soldOut ? 'Agotado' : lowStock ? `Últimas ${p.stock} piezas` : p.price >= freeFrom ? 'Envío gratis' : 'En existencia';
  return `<article class="pcard${soldOut ? ' is-soldout' : ''}" data-product="${p.id}">
    <div class="pcard-media">
      <a href="${href}" class="pcard-img" aria-label="${escapeHtml(p.name)}" tabindex="-1">
        <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" loading="lazy" width="600" height="600">
      </a>
      ${badges.length ? `<div class="pcard-badges">${badges.join('')}</div>` : ''}
      <button type="button" class="wish-btn${wished ? ' active' : ''}" data-wish="${p.id}" aria-label="${wished ? 'Quitar de favoritos' : 'Añadir a favoritos'}" aria-pressed="${wished}">${icon('heart', 18)}</button>
    </div>
    <div class="pcard-body">
      <a class="pcard-cat" href="#/tienda?cat=${encodeURIComponent(p.category.slug)}">${escapeHtml(p.category.name)}</a>
      <h3 class="pcard-title"><a href="${href}">${escapeHtml(p.name)}</a></h3>
      <div class="pcard-rating">
        ${starsHtml(p.rating, 13)}
        <span class="rating-val">${p.rating ? p.rating.toFixed(1) : 'Nuevo'}</span>
        ${p.reviewCount ? `<span class="rating-count">(${p.reviewCount})</span>` : ''}
      </div>
      <div class="pcard-price">
        <span class="price">${money(p.price)}</span>
        ${p.comparePrice ? `<span class="compare">${money(p.comparePrice)}</span>` : ''}
      </div>
      <div class="pcard-foot">
        <span class="stock-note${lowStock ? ' low' : ''}">${note}</span>
        <button type="button" class="btn btn-soft btn-sm pcard-add" data-add="${p.id}" ${soldOut ? 'disabled' : ''}>${icon(soldOut ? 'x' : 'plus', 15)} ${soldOut ? 'Agotado' : 'Añadir'}</button>
      </div>
    </div>
  </article>`;
}

export function productGrid(items) {
  return `<div class="product-grid">${items.map(productCard).join('')}</div>`;
}

export function skeletonCards(n = 8) {
  return `<div class="product-grid" aria-hidden="true">${Array.from({ length: n }, () => `
    <div class="pcard pcard-skeleton">
      <div class="sk sk-media"></div>
      <div class="pcard-body">
        <div class="sk sk-line" style="width:35%"></div>
        <div class="sk sk-line" style="width:90%"></div>
        <div class="sk sk-line" style="width:65%"></div>
        <div class="sk sk-line" style="width:45%;height:22px"></div>
      </div>
    </div>`).join('')}</div>`;
}

export function emptyState({ iconName = 'box', title, text = '', actionHtml = '' }) {
  return `<div class="empty-state">
    <div class="empty-ic">${icon(iconName, 30)}</div>
    <h3>${escapeHtml(title)}</h3>
    ${text ? `<p>${escapeHtml(text)}</p>` : ''}
    ${actionHtml ? `<div class="empty-action">${actionHtml}</div>` : ''}
  </div>`;
}

export function breadcrumbs(items) {
  return `<nav class="breadcrumbs" aria-label="Ruta de navegación">${items
    .map((it, i) => {
      const sep = i > 0 ? `<span class="bc-sep">${icon('chevronRight', 13)}</span>` : '';
      return it.href ? `${sep}<a href="${it.href}">${escapeHtml(it.label)}</a>` : `${sep}<span aria-current="page">${escapeHtml(it.label)}</span>`;
    })
    .join('')}</nav>`;
}

// ── Pedidos ──
export const ORDER_STATUS = { pendiente: 'Pendiente', preparando: 'En preparación', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado' };
export const PAYMENT_METHOD = { card: 'Tarjeta', cod: 'Contra entrega', transfer: 'Transferencia' };
export const PAYMENT_STATUS = { pendiente: 'Pago pendiente', pagado: 'Pagado', reembolsado: 'Reembolsado' };

export function statusBadge(status) {
  return `<span class="status-pill st-${status}">${ORDER_STATUS[status] || escapeHtml(status)}</span>`;
}
export function paymentBadge(status) {
  return `<span class="status-pill pay-${status}">${PAYMENT_STATUS[status] || escapeHtml(status)}</span>`;
}

export function orderItemsHtml(order) {
  return `<ul class="order-items">${order.items.map((it) => {
    const name = it.slug ? `<a href="#/producto/${encodeURIComponent(it.slug)}">${escapeHtml(it.name)}</a>` : escapeHtml(it.name);
    return `<li class="order-item">
      <span class="oi-img"><img src="${escapeHtml(it.image)}" alt="" width="56" height="56" loading="lazy"></span>
      <span class="oi-info"><span class="oi-name">${name}</span><span class="oi-meta">${it.qty} × ${money(it.price)}</span></span>
      <span class="oi-total">${money(it.lineTotal)}</span>
    </li>`;
  }).join('')}</ul>`;
}

export function orderTotalsHtml(order) {
  return `<dl class="totals">
    <div><dt>Subtotal</dt><dd>${money(order.subtotal)}</dd></div>
    ${order.discount > 0 ? `<div class="totals-discount"><dt>Descuento${order.couponCode ? ` (${escapeHtml(order.couponCode)})` : ''}</dt><dd>−${money(order.discount)}</dd></div>` : ''}
    <div><dt>Envío</dt><dd>${order.shipping === 0 ? '<span class="free-tag">Gratis</span>' : money(order.shipping)}</dd></div>
    <div class="totals-grand"><dt>Total</dt><dd>${money(order.total)}</dd></div>
  </dl>`;
}

/** Bloque de seguimiento del pedido (para la vista de pedido y el panel admin). */
export function orderTimelineHtml(order) {
  if (order.status === 'cancelado') {
    return `<div class="order-cancelled">${icon('alert', 18)} Este pedido fue cancelado${order.paymentStatus === 'reembolsado' ? ' y el pago fue reembolsado' : ''}.</div>`;
  }
  const steps = ['pendiente', 'preparando', 'enviado', 'entregado'];
  const current = steps.indexOf(order.status);
  return `<ol class="timeline">${steps.map((s, i) => `
    <li class="timeline-step${i <= current ? ' done' : ''}${i === current ? ' current' : ''}">
      <span class="tl-dot">${i <= current ? icon('check', 13) : i + 1}</span>
      <span class="tl-label">${ORDER_STATUS[s]}</span>
    </li>`).join('')}</ol>`;
}
