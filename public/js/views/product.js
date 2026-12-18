// Vista de detalle de producto: información, pestañas y reseñas.
import { api } from '../api.js';
import { state, isWished } from '../store.js';
import { icon } from '../icons.js';
import {
  money, escapeHtml, formatDate, starsHtml, toast, productGrid, skeletonCards, emptyState,
  breadcrumbs, initials,
} from '../ui.js';

const TABS = { desc: 'desc', features: 'features', reviews: 'reviews' };
const TAB_TO_QUERY = { reviews: 'resenas', features: 'caracteristicas' };

function tabFromQuery(q) {
  const t = q.get('tab');
  if (t === 'resenas' || t === TAB_TO_QUERY.reviews) return 'reviews';
  if (t === 'caracteristicas' || t === TAB_TO_QUERY.features) return 'features';
  return 'desc';
}

export async function renderProduct(root, ctx) {
  const slug = ctx.params.slug;
  let activeTab = tabFromQuery(ctx.query);
  let data = null;
  let reviewRating = 0;

  root.innerHTML = `<div class="container pd">
    <div class="sk sk-line" style="width:260px;height:16px;margin-top:22px"></div>
    <div class="product-layout">
      <div class="sk" style="aspect-ratio:1/1;border-radius:24px"></div>
      <div style="display:flex;flex-direction:column;gap:14px;padding-top:6px">
        <div class="sk sk-line" style="width:30%;height:24px;border-radius:999px"></div>
        <div class="sk sk-line" style="width:88%;height:34px;margin-top:8px"></div>
        <div class="sk sk-line" style="width:55%;height:18px"></div>
        <div class="sk sk-line" style="width:38%;height:40px;margin-top:10px"></div>
        <div class="sk sk-line" style="width:100%;height:15px;margin-top:10px"></div>
        <div class="sk sk-line" style="width:94%"></div>
        <div class="sk sk-line" style="width:70%"></div>
        <div class="sk sk-line" style="width:100%;height:52px;margin-top:18px;border-radius:14px"></div>
      </div>
    </div>
  </div>`;

  async function load() {
    try {
      data = await api(`/api/products/${encodeURIComponent(slug)}`);
      if (!ctx.isCurrent()) return;
      paint();
    } catch (err) {
      if (!ctx.isCurrent()) return;
      if (err.status === 404) {
        ctx.setTitle('Producto no encontrado');
        root.innerHTML = `<div class="container"><div class="notfound">
          <div class="empty-ic">${icon('box', 30)}</div>
          <h1>Este producto no está disponible</h1>
          <p>Puede que se haya agotado o que ya no formemos parte del catálogo. Te invitamos a descubrir productos similares.</p>
          <a class="btn btn-primary btn-lg" href="#/tienda">${icon('arrowLeft', 17)} Volver a la tienda</a>
        </div></div>`;
      } else {
        root.innerHTML = `<div class="container"><div class="empty-state" style="margin:48px auto;max-width:620px">
          <div class="empty-ic">${icon('alert', 30)}</div>
          <h3>No pudimos cargar el producto</h3>
          <p>${escapeHtml(err?.message || 'Inténtalo de nuevo.')}</p>
          <div class="empty-action"><button type="button" class="btn btn-primary" id="pdRetry">Reintentar</button></div>
        </div></div>`;
        root.querySelector('#pdRetry')?.addEventListener('click', load);
      }
    }
  }

  function paint() {
    const { product: p, reviews, breakdown, related } = data;
    ctx.setTitle(p.name);
    const low = state.config?.lowStockThreshold ?? 5;
    const freeFrom = state.config?.shipping?.freeFrom ?? 50;
    const flat = state.config?.shipping?.flat ?? 6.9;
    const soldOut = p.stock <= 0;
    const lowStock = !soldOut && p.stock <= low;
    const wished = isWished(p.id);
    const totalReviews = Object.values(breakdown || {}).reduce((a, b) => a + b, 0) || reviews.length;
    const mine = reviews.some((r) => r.mine);
    const save = p.comparePrice ? p.comparePrice - p.price : 0;
    const loginNext = encodeURIComponent(`/producto/${p.slug}?tab=resenas`);
    const descParas = String(p.description || '').split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const stockText = soldOut
      ? 'Agotado por el momento'
      : lowStock
        ? `¡Apúrate! Solo quedan ${p.stock} piezas`
        : 'En existencia · listo para enviar';
    const stockCls = soldOut ? ' out' : lowStock ? ' low' : '';

    root.innerHTML = `<div class="container pd">
      ${breadcrumbs([
        { label: 'Inicio', href: '#/' },
        { label: 'Tienda', href: '#/tienda' },
        { label: p.category.name, href: `#/tienda?cat=${encodeURIComponent(p.category.slug)}` },
        { label: p.name },
      ])}

      <div class="product-layout">
        <div class="pd-gallery">
          <div class="pd-main-img">
            <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" width="900" height="900" fetchpriority="high">
            <div class="pd-badges">
              ${p.discount > 0 ? `<span class="badge badge-sale">-${p.discount}%</span>` : ''}
              ${p.badge ? `<span class="badge ${p.badge === 'Nuevo' ? 'badge-new' : 'badge-top'}">${escapeHtml(p.badge)}</span>` : ''}
            </div>
            <button type="button" class="wish-btn${wished ? ' active' : ''}" data-wish="${p.id}" aria-label="${wished ? 'Quitar de favoritos' : 'Añadir a favoritos'}" aria-pressed="${wished}">${icon('heart', 20)}</button>
          </div>
        </div>

        <div class="pd-info">
          <a class="pd-cat" href="#/tienda?cat=${encodeURIComponent(p.category.slug)}"><span aria-hidden="true">${escapeHtml(p.category.emoji)}</span> ${escapeHtml(p.category.name)}</a>
          <h1 class="pd-title">${escapeHtml(p.name)}</h1>
          <div class="pd-meta">
            <span class="pd-meta-item">
              ${starsHtml(p.rating, 15)}
              <a href="#" data-tab-link="reviews"><strong>${p.rating ? p.rating.toFixed(1) : 'Nuevo'}</strong>${p.reviewCount ? ` (${p.reviewCount} ${p.reviewCount === 1 ? 'reseña' : 'reseñas'})` : ''}</a>
            </span>
            <span class="pd-meta-item">${icon('trending', 15)} ${p.soldCount} vendidos</span>
            <span class="pd-meta-item">${icon('checkCircle', 15)} ${p.stock > 0 ? 'Disponible' : 'No disponible'}</span>
          </div>

          <div class="pd-price-row">
            <span class="pd-price">${money(p.price)}</span>
            ${p.comparePrice ? `<span class="pd-compare">${money(p.comparePrice)}</span>` : ''}
            ${save > 0 ? `<span class="pd-save">Ahorras ${money(save)}</span>` : ''}
          </div>

          <p class="pd-desc">${escapeHtml(descParas[0] || '')}</p>
          ${p.features?.length ? `<ul class="pd-features">${p.features.slice(0, 4).map((f) => `<li>${icon('check', 16)}<span>${escapeHtml(f)}</span></li>`).join('')}</ul>` : ''}

          <div class="pd-stock">
            <span class="stock-dot${stockCls}"></span>
            <span>${stockText}</span>
          </div>

          <div class="buy-row">
            <div class="qty-stepper lg" role="group" aria-label="Cantidad">
              <button type="button" class="qty-btn" id="qtyMinus" aria-label="Quitar una unidad" ${soldOut ? 'disabled' : ''}>${icon('minus', 16)}</button>
              <input class="qty-input" type="number" id="pdQty" inputmode="numeric" min="1" max="${Math.max(1, p.stock)}" value="1" aria-label="Cantidad" ${soldOut ? 'disabled' : ''}>
              <button type="button" class="qty-btn" id="qtyPlus" aria-label="Añadir una unidad" ${soldOut ? 'disabled' : ''}>${icon('plus', 16)}</button>
            </div>
            <button type="button" class="btn btn-primary btn-lg" data-add="${p.id}" data-qty-from="#pdQty" data-open="cart" data-name="${escapeHtml(p.name)}" ${soldOut ? 'disabled' : ''}>
              ${icon('bag', 18)} ${soldOut ? 'Agotado' : 'Agregar al carrito'}
            </button>
            <button type="button" class="icon-btn bordered pd-wish${wished ? ' active' : ''}" data-wish="${p.id}" aria-label="${wished ? 'Quitar de favoritos' : 'Añadir a favoritos'}" aria-pressed="${wished}" title="Guardar en favoritos">${icon('heart', 21)}</button>
          </div>
          <button type="button" class="btn btn-dark btn-lg btn-block buy-now" data-buy-now="${p.id}" data-qty-from="#pdQty" ${soldOut ? 'disabled' : ''}>${icon('sparkles', 17)} Comprar ahora</button>

          <div class="pd-perks">
            <div class="perk">${icon('truck', 19)}<div>Envío ${p.price >= freeFrom ? 'gratis' : money(flat)}<small>${p.price >= freeFrom ? `Este producto supera los ${money(freeFrom)}` : `Gratis en pedidos desde ${money(freeFrom)}`}</small></div></div>
            <div class="perk">${icon('refresh', 19)}<div>Devolución 30 días<small>Sin preguntas incómodas</small></div></div>
            <div class="perk">${icon('shield', 19)}<div>Pago protegido<small>Tarjeta, transferencia o efectivo</small></div></div>
          </div>
        </div>
      </div>

      <div class="pd-tabs">
        <div class="tab-head" role="tablist" aria-label="Información del producto">
          <button type="button" class="tab-btn${activeTab === 'desc' ? ' active' : ''}" role="tab" data-tab="desc" aria-selected="${activeTab === 'desc'}">Descripción</button>
          <button type="button" class="tab-btn${activeTab === 'features' ? ' active' : ''}" role="tab" data-tab="features" aria-selected="${activeTab === 'features'}">Características</button>
          <button type="button" class="tab-btn${activeTab === 'reviews' ? ' active' : ''}" role="tab" data-tab="reviews" aria-selected="${activeTab === 'reviews'}">Reseñas (${totalReviews})</button>
        </div>

        <div class="tab-panel${activeTab === 'desc' ? ' active' : ''}" data-panel="desc" role="tabpanel">
          <h3>Acerca de ${escapeHtml(p.name)}</h3>
          ${descParas.map((t) => `<p>${escapeHtml(t)}</p>`).join('') || '<p>Sin descripción disponible.</p>'}
          <div class="info-grid">
            <div class="info-tile"><strong>${icon('truck', 17)} Envío y entrega</strong><span>Preparamos tu pedido el mismo día. Envío gratis en compras desde ${money(freeFrom)}; si no, solo ${money(flat)}.</span></div>
            <div class="info-tile"><strong>${icon('refresh', 17)} Devoluciones</strong><span>Tienes hasta 30 días naturales desde la entrega para solicitar un cambio o devolución.</span></div>
            <div class="info-tile"><strong>${icon('shield', 17)} Compra protegida</strong><span>Tus datos viajan cifrados. Si algo no sale como esperabas, te ayudamos 24/7.</span></div>
          </div>
        </div>

        <div class="tab-panel${activeTab === 'features' ? ' active' : ''}" data-panel="features" role="tabpanel">
          <h3>Especificaciones y características</h3>
          ${p.features?.length
            ? `<ul class="tab-cols">${p.features.map((f) => `<li>${icon('checkCircle', 17)}<span>${escapeHtml(f)}</span></li>`).join('')}</ul>`
            : '<p>Este producto aún no tiene características detalladas.</p>'}
          <div class="info-grid">
            <div class="info-tile"><strong>${icon('box', 17)} Categoría</strong><span>${escapeHtml(p.category.name)}</span></div>
            <div class="info-tile"><strong>${icon('grid', 17)} Código</strong><span>NV-${String(p.id).padStart(5, '0')}</span></div>
            <div class="info-tile"><strong>${icon('star', 17)} Valoración</strong><span>${p.rating ? `${p.rating.toFixed(1)} / 5` : 'Aún sin valoraciones'} · ${p.reviewCount} ${p.reviewCount === 1 ? 'reseña' : 'reseñas'}</span></div>
          </div>
        </div>

        <div class="tab-panel${activeTab === 'reviews' ? ' active' : ''}" data-panel="reviews" role="tabpanel">
          <div class="reviews-layout">
            <div>
              <div class="rev-score">${p.rating ? p.rating.toFixed(1) : '—'}<span style="font-size:18px;color:var(--muted);font-weight:600"> / 5</span></div>
              <div class="rev-score-sub">
                ${starsHtml(p.rating, 16)}
                <span>Basado en ${totalReviews} ${totalReviews === 1 ? 'reseña' : 'reseñas'}</span>
              </div>
              <div class="rev-bars">
                ${[5, 4, 3, 2, 1]
                  .map((r) => {
                    const n = breakdown?.[r] || breakdown?.[String(r)] || 0;
                    const pct = totalReviews ? (n / totalReviews) * 100 : 0;
                    return `<div class="rev-bar-row"><span>${r} ★</span><span class="rev-bar"><span class="rev-bar-fill" style="width:${pct.toFixed(1)}%"></span></span><span>${n}</span></div>`;
                  })
                  .join('')}
              </div>
            </div>

            <div>
              ${reviewFormHtml({ mine, user: state.user, loginNext, totalReviews })}
              <div class="rev-list">
                ${reviews.length
                  ? reviews
                      .map(
                        (r) => `<article class="rev-item">
                          <div class="rev-head">
                            <span class="rev-avatar" aria-hidden="true">${escapeHtml(initials(r.authorName))}</span>
                            <div>
                              <div class="rev-name">${escapeHtml(r.authorName)}${r.mine ? '<span class="rev-badge-you">Tu reseña</span>' : ''}${r.verifiedPurchase ? `<span class="rev-badge-verified">${icon('checkCircle', 12)} Compra verificada</span>` : ''}</div>
                              <div class="rev-date">${formatDate(r.createdAt)}</div>
                            </div>
                            ${starsHtml(r.rating, 14)}
                          </div>
                          <p class="rev-comment">${escapeHtml(r.comment)}</p>
                        </article>`
                      )
                      .join('')
                  : `<div class="empty-state" style="padding:34px 20px"><div class="empty-ic">${icon('chat', 26)}</div><h3>Aún no hay reseñas</h3><p>Sé la primera persona en compartir su experiencia con este producto.</p></div>`}
              </div>
            </div>
          </div>
        </div>
      </div>

      ${related.length ? `<section class="related-section">
        <div class="section-head">
          <div>
            <div class="section-eyebrow">También te puede interesar</div>
            <h2 class="section-title">Productos similares</h2>
          </div>
          <a class="link" href="#/tienda?cat=${encodeURIComponent(p.category.slug)}">Ver todo en ${escapeHtml(p.category.name)} ${icon('arrowRight', 15)}</a>
        </div>
        ${productGrid(related)}
      </section>` : ''}
    </div>`;

    bind(p, reviews);
  }

  function reviewFormHtml({ mine, user, loginNext, totalReviews }) {
    if (!user) {
      return `<div class="rev-cta">
        <span>${icon('chat', 17)} ¿Ya usaste este producto? Comparte tu opinión con la comunidad.</span>
        <a class="btn btn-primary btn-sm" href="#/acceso?next=${loginNext}">Iniciar sesión para reseñar</a>
      </div>`;
    }
    if (mine) {
      return `<div class="rev-cta" style="background:var(--brand-tint);border:1px solid #d9eee3">
        <span>${icon('checkCircle', 17)} Ya publicaste tu reseña para este producto. ¡Gracias por compartir tu experiencia!</span>
      </div>`;
    }
    return `<div class="rev-form" id="revFormWrap">
      <h4>Escribe tu reseña</h4>
      <div class="star-picker" id="starPicker" role="radiogroup" aria-label="Tu calificación">
        ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-star="${n}" role="radio" aria-checked="false" aria-label="${n} ${n === 1 ? 'estrella' : 'estrellas'}" title="${n} ${n === 1 ? 'estrella' : 'estrellas'}">${icon('star', 26)}</button>`).join('')}
      </div>
      <textarea class="textarea" id="revComment" maxlength="700" placeholder="¿Qué te pareció el producto? Cuenta tu experiencia (mínimo 5 caracteres)." aria-label="Comentario de la reseña"></textarea>
      <div class="rev-form-foot">
        <span id="revCount">0 / 700</span>
        <button type="button" class="btn btn-primary btn-sm" id="revSubmit">${icon('chat', 15)} Publicar reseña</button>
      </div>
    </div>`;
  }

  function bind(p, reviews) {
    // Pestañas
    const setTab = (tab, { push = true } = {}) => {
      activeTab = TAB_TO_QUERY[tab] ? tab : 'desc';
      root.querySelectorAll('.tab-btn').forEach((b) => {
        const on = b.dataset.tab === activeTab;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', String(on));
      });
      root.querySelectorAll('.tab-panel').forEach((pn) => pn.classList.toggle('active', pn.dataset.panel === activeTab));
      if (push) {
        const qs = TAB_TO_QUERY[activeTab] ? `?tab=${TAB_TO_QUERY[activeTab]}` : '';
        history.replaceState(null, '', `#/producto/${encodeURIComponent(p.slug)}${qs}`);
      }
    };
    root.querySelectorAll('.tab-btn').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
    root.querySelectorAll('[data-tab-link]').forEach((a) =>
      a.addEventListener('click', (e) => {
        e.preventDefault();
        setTab(a.dataset.tabLink);
        root.querySelector('.pd-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      })
    );

    // Cantidad
    const qty = root.querySelector('#pdQty');
    if (qty) {
      const sync = (v) => {
        const max = Math.max(1, p.stock);
        const n = Math.min(max, Math.max(1, Math.floor(Number(v) || 1)));
        qty.value = String(n);
        const minus = root.querySelector('#qtyMinus');
        const plus = root.querySelector('#qtyPlus');
        if (minus) minus.disabled = n <= 1;
        if (plus) plus.disabled = n >= max;
      };
      root.querySelector('#qtyMinus')?.addEventListener('click', () => sync(Number(qty.value) - 1));
      root.querySelector('#qtyPlus')?.addEventListener('click', () => sync(Number(qty.value) + 1));
      qty.addEventListener('change', () => sync(qty.value));
      qty.addEventListener('input', () => {
        const raw = Number(qty.value);
        if (Number.isFinite(raw) && raw >= 1) {
          root.querySelector('#qtyMinus').disabled = raw <= 1;
          root.querySelector('#qtyPlus').disabled = raw >= p.stock;
        }
      });
      sync(1);
    }
    const addBtn = root.querySelector('[data-add]');
    if (addBtn) addBtn.dataset.qtyFrom = '#pdQty';
    const buyBtn = root.querySelector('[data-buy-now]');
    if (buyBtn) buyBtn.dataset.qtyFrom = '#pdQty';

    // Reseñas
    const picker = root.querySelector('#starPicker');
    if (!picker) return;
    reviewRating = 0;
    const stars = [...picker.querySelectorAll('button')];
    const setRating = (n) => {
      reviewRating = n;
      stars.forEach((b) => {
        const on = Number(b.dataset.star) <= n;
        b.classList.toggle('on', on);
        b.setAttribute('aria-checked', String(Number(b.dataset.star) === n));
        b.tabIndex = Number(b.dataset.star) === Math.max(1, n || 1) ? 0 : -1;
      });
    };
    setRating(0);
    stars.forEach((b) => {
      b.addEventListener('click', () => setRating(Number(b.dataset.star)));
      b.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          const n = Math.min(5, (reviewRating || 0) + 1);
          setRating(n);
          stars[n - 1].focus();
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          const n = Math.max(1, (reviewRating || 5) - 1);
          setRating(n);
          stars[n - 1].focus();
        }
      });
    });

    const comment = root.querySelector('#revComment');
    const counter = root.querySelector('#revCount');
    const submit = root.querySelector('#revSubmit');
    comment.addEventListener('input', () => {
      counter.textContent = `${comment.value.length} / 700`;
      comment.classList.remove('invalid');
    });
    comment.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') submit.click();
    });
    submit.addEventListener('click', async () => {
      const text = comment.value.trim();
      if (!reviewRating) {
        toast('Selecciona una calificación de 1 a 5 estrellas.', 'error');
        picker.querySelector('button')?.focus();
        return;
      }
      if (text.length < 5) {
        toast('Escribe un comentario de al menos 5 caracteres.', 'error');
        comment.classList.add('invalid');
        comment.focus();
        return;
      }
      submit.disabled = true;
      submit.textContent = 'Publicando…';
      try {
        await api(`/api/products/${encodeURIComponent(p.slug)}/reviews`, { method: 'POST', body: { rating: reviewRating, comment: text } });
        if (!ctx.isCurrent()) return;
        toast('¡Gracias! Tu reseña se publicó correctamente.', 'success');
        activeTab = 'reviews';
        const fresh = await api(`/api/products/${encodeURIComponent(p.slug)}`);
        if (!ctx.isCurrent()) return;
        data = fresh;
        paint();
        root.querySelector('.pd-tabs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (err) {
        if (!ctx.isCurrent()) return;
        toast(err.message || 'No se pudo publicar la reseña.', 'error');
        submit.disabled = false;
        submit.innerHTML = `${icon('chat', 15)} Publicar reseña`;
        if (err.status === 409 || err.status === 401) {
          try {
            const fresh = await api(`/api/products/${encodeURIComponent(p.slug)}`);
            if (ctx.isCurrent()) {
              data = fresh;
              paint();
            }
          } catch {
            /* conservar vista actual */
          }
        }
      }
    });
  }

  await load();
}
