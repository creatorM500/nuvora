// Vista de favoritos (lista guardada en el navegador).
import { api } from '../api.js';
import { state, on } from '../store.js';
import { icon } from '../icons.js';
import { productGrid, skeletonCards, emptyState, breadcrumbs, toQueryString } from '../ui.js';

/** Descarga todo el catálogo activo (la tienda tiene decenas de productos; se pagina por si crece). */
async function fetchAllProducts() {
  const first = await api(`/api/products${toQueryString({ limit: 48, page: 1 })}`);
  let pool = first.items || [];
  for (let page = 2; page <= (first.pages || 1); page++) {
    const more = await api(`/api/products${toQueryString({ limit: 48, page })}`);
    pool = pool.concat(more.items || []);
  }
  return pool;
}

/**
 * Carga los productos favoritos y los pinta dentro de `container`.
 * Devuelve una función de limpieza para desuscribirse de los eventos.
 */
export async function mountFavorites(container, ctx) {
  let cancelled = false;

  const updateTitleCount = () => {
    const el = document.querySelector('#favTitleCount');
    if (el) el.textContent = state.wishlist.length ? `(${state.wishlist.length})` : '';
  };

  const paint = async () => {
    const ids = [...state.wishlist];
    updateTitleCount();
    if (!ids.length) {
      container.innerHTML = emptyState({
        iconName: 'heart',
        title: 'Todavía no tienes favoritos',
        text: 'Toca el corazón en cualquier producto para guardarlo aquí y encontrarlo fácilmente más tarde.',
        actionHtml: `<a class="btn btn-primary btn-lg" href="#/tienda">${icon('bag', 17)} Descubrir productos</a>`,
      });
      return;
    }
    container.innerHTML = skeletonCards(Math.min(8, ids.length));
    try {
      const pool = await fetchAllProducts();
      if (cancelled) return;
      const ordered = ids.map((id) => pool.find((p) => p.id === id)).filter(Boolean);
      if (!ordered.length) {
        container.innerHTML = emptyState({
          iconName: 'heart',
          title: 'Tus favoritos ya no están disponibles',
          text: 'Los productos que guardaste ya no forman parte del catálogo.',
          actionHtml: `<a class="btn btn-primary" href="#/tienda">Explorar la tienda</a>`,
        });
        return;
      }
      container.innerHTML = productGrid(ordered);
    } catch (err) {
      if (cancelled) return;
      container.innerHTML = emptyState({
        iconName: 'alert',
        title: 'No pudimos cargar tus favoritos',
        text: err?.message || 'Inténtalo de nuevo en unos segundos.',
        actionHtml: `<button type="button" class="btn btn-primary" id="favRetry">Reintentar</button>`,
      });
      container.querySelector('#favRetry')?.addEventListener('click', () => paint());
    }
  };

  const off = on('wish:changed', ({ id, wished }) => {
    if (cancelled) return;
    if (!wished) {
      const card = container.querySelector(`.pcard[data-product="${id}"]`);
      if (card) {
        card.style.transition = 'opacity .2s, transform .2s';
        card.style.opacity = '0';
        card.style.transform = 'scale(.96)';
        setTimeout(() => card.remove(), 180);
      }
      updateTitleCount();
      if (!state.wishlist.length) {
        setTimeout(() => {
          if (!cancelled && !state.wishlist.length) paint();
        }, 210);
      }
    } else if (!container.querySelector(`.pcard[data-product="${id}"]`)) {
      paint();
    }
  });

  await paint();
  return () => {
    cancelled = true;
    off();
  };
}

export async function renderFavorites(root, ctx) {
  ctx.setTitle('Mis favoritos');
  root.innerHTML = `<div class="view-inner">
    <div class="page-head">
      <div class="container">
        ${breadcrumbs([{ label: 'Inicio', href: '#/' }, { label: 'Mis favoritos' }])}
        <h1 class="page-title">Mis favoritos <span id="favTitleCount" style="color:var(--muted);font-weight:600;font-size:.7em"></span></h1>
        <p class="page-sub">Los productos que guardaste con el corazón quedan aquí, en este navegador.</p>
      </div>
    </div>
    <div class="container page-wrap">
      <div id="favWrap"></div>
    </div>
  </div>`;
  return mountFavorites(root.querySelector('#favWrap'), ctx);
}
