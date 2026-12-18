// Vista de catálogo con filtros, ordenación y paginación.
import { api } from '../api.js';
import { state } from '../store.js';
import { icon } from '../icons.js';
import { productGrid, skeletonCards, emptyState, breadcrumbs, escapeHtml, starsHtml, toQueryString, money } from '../ui.js';

const PAGE_SIZE = 12;

const SORT_OPTIONS = [
  ['relevance', 'Relevancia'],
  ['popular', 'Más vendidos'],
  ['price_asc', 'Precio: menor a mayor'],
  ['price_desc', 'Precio: mayor a menor'],
  ['rating', 'Mejor valorados'],
  ['newest', 'Novedades'],
  ['discount', 'Mayor descuento'],
];

const RATING_OPTIONS = [4, 3, 2];

export async function renderCatalog(root, ctx) {
  const q0 = ctx.query;
  const params = {
    cat: q0.get('cat') || '',
    q: (q0.get('q') || '').trim(),
    onSale: q0.get('onSale') === '1' || q0.get('onSale') === 'true',
    inStock: q0.get('inStock') === '1' || q0.get('inStock') === 'true',
    rating: Math.max(0, Math.min(5, Math.round(Number(q0.get('rating')) || 0))),
    min: q0.get('min') || '',
    max: q0.get('max') || '',
    sort: q0.get('sort') || 'relevance',
    page: Math.max(1, Math.floor(Number(q0.get('page')) || 1)),
  };
  if (!SORT_OPTIONS.some(([v]) => v === params.sort)) params.sort = 'relevance';
  if (!RATING_OPTIONS.includes(params.rating)) params.rating = 0;

  const cats = state.categories || [];
  const catBySlug = new Map(cats.map((c) => [c.slug, c]));
  let requestSeq = 0;
  let controller = null;
  let lastData = null;

  root.innerHTML = `<div class="view-inner">
    <div class="catalog-head">
      <div class="container">
        ${breadcrumbs([{ label: 'Inicio', href: '#/' }, { label: 'Tienda', ...(params.cat || params.q || params.onSale ? { href: '#/tienda' } : {}) }, ...(params.cat || params.q || params.onSale ? [{ label: headingText() }] : [])])}
        <h1 class="catalog-title" id="catalogTitle">${escapeHtml(headingText())}</h1>
        <p class="catalog-sub" id="catalogSub">${escapeHtml(subText())}</p>
      </div>
    </div>

    <div class="container catalog-layout">
      <div class="filters-overlay" id="filtersOverlay"></div>
      <aside class="filters" id="filtersPanel" aria-label="Filtros del catálogo">
        <div class="filters-head">
          <strong>Filtros</strong>
          <button type="button" class="icon-btn" id="filtersClose" aria-label="Cerrar filtros">${icon('x', 20)}</button>
        </div>
        <div class="filters-body">
          <div class="filter-group">
            <div class="filter-title">Categorías</div>
            <label class="filter-opt">
              <input type="radio" name="fCat" value="" ${params.cat === '' ? 'checked' : ''}>
              <span class="filter-radio"></span>
              <span class="filter-label">Todas</span>
            </label>
            ${cats
              .map(
                (c) => `<label class="filter-opt">
                  <input type="radio" name="fCat" value="${escapeHtml(c.slug)}" ${params.cat === c.slug ? 'checked' : ''}>
                  <span class="filter-radio"></span>
                  <span class="filter-label">${escapeHtml(c.name)}</span>
                  <span class="filter-count">${c.count}</span>
                </label>`
              )
              .join('')}
          </div>

          <div class="filter-group">
            <div class="filter-title">Precio (USD)</div>
            <div class="price-inputs">
              <input class="input" type="number" id="fMin" inputmode="decimal" min="0" step="1" placeholder="Mín." aria-label="Precio mínimo" value="${escapeHtml(params.min)}">
              <input class="input" type="number" id="fMax" inputmode="decimal" min="0" step="1" placeholder="Máx." aria-label="Precio máximo" value="${escapeHtml(params.max)}">
            </div>
            <button type="button" class="btn btn-outline btn-sm price-apply" id="applyPrice">Aplicar precio</button>
          </div>

          <div class="filter-group">
            <div class="filter-title">Valoración</div>
            ${RATING_OPTIONS.map(
              (r) => `<label class="filter-opt">
                <input type="radio" name="fRating" value="${r}" ${params.rating === r ? 'checked' : ''}>
                <span class="filter-radio"></span>
                ${starsHtml(r, 13)}
                <span class="filter-label">o más</span>
              </label>`
            ).join('')}
            <label class="filter-opt">
              <input type="radio" name="fRating" value="0" ${params.rating === 0 ? 'checked' : ''}>
              <span class="filter-radio"></span>
              <span class="filter-label">Cualquier valoración</span>
            </label>
          </div>

          <div class="filter-group">
            <div class="filter-title">Disponibilidad</div>
            <label class="filter-opt">
              <input type="checkbox" id="fOnSale" ${params.onSale ? 'checked' : ''}>
              <span class="filter-check">${icon('check', 12)}</span>
              <span class="filter-label">Solo productos en oferta</span>
            </label>
            <label class="filter-opt">
              <input type="checkbox" id="fInStock" ${params.inStock ? 'checked' : ''}>
              <span class="filter-check">${icon('check', 12)}</span>
              <span class="filter-label">Solo disponibles</span>
            </label>
          </div>

          <button type="button" class="btn btn-ghost btn-sm filters-clear" id="clearFilters">${icon('x', 14)} Limpiar filtros</button>
          <button type="button" class="btn btn-primary btn-block filters-apply-mobile" id="filtersApply">Ver resultados</button>
        </div>
      </aside>

      <section class="catalog-main" aria-label="Resultados">
        <div class="catalog-mobile-bar">
          <button type="button" class="btn btn-outline btn-sm" id="openFilters">${icon('sliders', 16)} Filtros <span class="pill-count" id="filterCount"></span></button>
          <span class="result-count" id="mobileCount"></span>
        </div>
        <div class="cat-toolbar">
          <div class="result-count" id="resultCount" aria-live="polite">Cargando productos…</div>
          <label class="sort-box">
            <span>Ordenar por</span>
            <select class="select" id="sortSelect" aria-label="Ordenar productos">
              ${SORT_OPTIONS.map(([v, label]) => `<option value="${v}" ${params.sort === v ? 'selected' : ''}>${label}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="active-chips" id="activeChips"></div>
        <div id="gridWrap">${skeletonCards(PAGE_SIZE)}</div>
        <div class="pagination" id="pagination"></div>
      </section>
    </div>
  </div>`;

  const $ = (sel) => root.querySelector(sel);
  const panel = $('#filtersPanel');
  const overlay = $('#filtersOverlay');

  function headingText() {
    if (params.q) return `Resultados para “${params.q}”`;
    if (params.cat) return catBySlug.get(params.cat)?.name || 'Catálogo';
    if (params.onSale) return 'Ofertas del día';
    return 'Todo el catálogo';
  }

  function subText() {
    if (params.q) return 'Estos son los productos que coinciden con tu búsqueda.';
    if (params.cat) return catBySlug.get(params.cat)?.description || 'Explora los productos de esta categoría.';
    if (params.onSale) return 'Precios rebajados por tiempo limitado. Aprovecha antes de que se agoten.';
    return 'Explora todo nuestro catálogo: tecnología, hogar, moda, belleza, deportes, juguetes, mascotas y supermercado.';
  }

  function apiQuery() {
    return toQueryString({
      q: params.q,
      category: params.cat,
      min: params.min,
      max: params.max,
      rating: params.rating || '',
      inStock: params.inStock,
      onSale: params.onSale,
      sort: params.sort !== 'relevance' ? params.sort : '',
      page: params.page > 1 ? params.page : '',
      limit: PAGE_SIZE,
    });
  }

  function hashQuery() {
    return (
      toQueryString({
        cat: params.cat,
        q: params.q,
        onSale: params.onSale,
        inStock: params.inStock,
        rating: params.rating || '',
        min: params.min,
        max: params.max,
        sort: params.sort !== 'relevance' ? params.sort : '',
        page: params.page > 1 ? params.page : '',
      }) || ''
    );
  }

  function syncUrl() {
    const target = `#/tienda${hashQuery()}`;
    history.replaceState(null, '', target);
    // Avisa al encabezado para que resalte la categoría activa y sincronice la búsqueda
    window.dispatchEvent(new CustomEvent('nv:locationchange'));
    $('#catalogTitle').textContent = headingText();
    $('#catalogSub').textContent = subText();
    const bc = root.querySelector('.breadcrumbs');
    if (bc) {
      bc.outerHTML = breadcrumbs([
        { label: 'Inicio', href: '#/' },
        { label: 'Tienda', ...(params.cat || params.q || params.onSale ? { href: '#/tienda' } : {}) },
        ...(params.cat || params.q || params.onSale ? [{ label: headingText() }] : []),
      ]);
    }
  }

  function countActiveFilters() {
    let n = 0;
    if (params.cat) n++;
    if (params.q) n++;
    if (params.onSale) n++;
    if (params.inStock) n++;
    if (params.rating) n++;
    if (params.min !== '' || params.max !== '') n++;
    return n;
  }

  function renderChips() {
    const chips = [];
    if (params.q) chips.push({ key: 'q', label: `Búsqueda: “${params.q}”` });
    if (params.cat) chips.push({ key: 'cat', label: catBySlug.get(params.cat)?.name || params.cat });
    if (params.onSale) chips.push({ key: 'onSale', label: 'En oferta' });
    if (params.inStock) chips.push({ key: 'inStock', label: 'Disponibles' });
    if (params.rating) chips.push({ key: 'rating', label: `${params.rating}★ o más` });
    if (params.min !== '' || params.max !== '') {
      const label =
        params.min !== '' && params.max !== ''
          ? `${money(params.min)} – ${money(params.max)}`
          : params.min !== ''
            ? `Desde ${money(params.min)}`
            : `Hasta ${money(params.max)}`;
      chips.push({ key: 'price', label });
    }
    $('#activeChips').innerHTML = chips.length
      ? chips
          .map(
            (c) => `<span class="chip">${escapeHtml(c.label)}<button type="button" data-chip="${c.key}" aria-label="Quitar filtro ${escapeHtml(c.label)}">${icon('x', 12)}</button></span>`
          )
          .join('') + `<button type="button" class="link" id="chipClear" style="font-size:12.5px;padding:0 6px">Limpiar todo</button>`
      : '';
    $('#filterCount').innerHTML = countActiveFilters() ? `<span class="pill-count-n">${countActiveFilters()}</span>` : '';
  }

  function syncFilterControls() {
    panel.querySelectorAll('input[name="fCat"]').forEach((inp) => {
      inp.checked = inp.value === params.cat;
    });
    panel.querySelectorAll('input[name="fRating"]').forEach((inp) => {
      inp.checked = Number(inp.value) === params.rating;
    });
    $('#fOnSale').checked = params.onSale;
    $('#fInStock').checked = params.inStock;
    $('#fMin').value = params.min;
    $('#fMax').value = params.max;
    $('#sortSelect').value = params.sort;
  }

  function renderPagination(data) {
    const wrap = $('#pagination');
    const { page, pages } = data;
    if (pages <= 1) {
      wrap.innerHTML = '';
      return;
    }
    const nums = [];
    for (let i = 1; i <= pages; i++) {
      if (i === 1 || i === pages || Math.abs(i - page) <= 1) nums.push(i);
      else if (nums[nums.length - 1] !== '…') nums.push('…');
    }
    wrap.innerHTML =
      `<button type="button" class="page-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''} aria-label="Página anterior">${icon('chevronLeft', 16)}</button>` +
      nums
        .map((n) =>
          n === '…'
            ? `<span class="page-dots">…</span>`
            : `<button type="button" class="page-btn${n === page ? ' active' : ''}" data-page="${n}" ${n === page ? 'aria-current="page"' : ''}>${n}</button>`
        )
        .join('') +
      `<button type="button" class="page-btn" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''} aria-label="Página siguiente">${icon('chevronRight', 16)}</button>`;
  }

  async function load({ scroll = false } = {}) {
    const seq = ++requestSeq;
    if (controller) controller.abort();
    controller = new AbortController();
    $('#gridWrap').innerHTML = skeletonCards(PAGE_SIZE);
    $('#pagination').innerHTML = '';
    $('#resultCount').textContent = 'Cargando productos…';
    $('#mobileCount').textContent = '';
    try {
      const data = await api(`/api/products${apiQuery()}`, { signal: controller.signal });
      if (!ctx.isCurrent() || seq !== requestSeq) return;
      lastData = data;
      renderChips();
      const start = data.total ? (data.page - 1) * data.limit + 1 : 0;
      const end = Math.min(data.total, data.page * data.limit);
      $('#resultCount').innerHTML = data.total
        ? `Mostrando <strong>${start}–${end}</strong> de <strong>${data.total}</strong> ${data.total === 1 ? 'producto' : 'productos'}`
        : 'Sin resultados';
      $('#mobileCount').innerHTML = data.total ? `<strong>${data.total}</strong> ${data.total === 1 ? 'producto' : 'productos'}` : 'Sin resultados';
      $('#gridWrap').innerHTML = data.items.length
        ? productGrid(data.items)
        : emptyState({
            iconName: 'search',
            title: 'No encontramos productos con esos filtros',
            text: 'Prueba con otras palabras clave o quita algunos filtros para ampliar la búsqueda.',
            actionHtml: `<button type="button" class="btn btn-primary" id="emptyClear">${icon('refresh', 15)} Limpiar filtros</button>`,
          });
      renderPagination(data);
      if (scroll) {
        const top = root.querySelector('.catalog-layout');
        window.scrollTo({ top: Math.max(0, top.getBoundingClientRect().top + window.scrollY - 130), behavior: 'smooth' });
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (!ctx.isCurrent() || seq !== requestSeq) return;
      $('#gridWrap').innerHTML = emptyState({
        iconName: 'alert',
        title: 'No pudimos cargar los productos',
        text: err?.message || 'Inténtalo de nuevo en unos segundos.',
        actionHtml: `<button type="button" class="btn btn-primary" id="gridRetry">Reintentar</button>`,
      });
      $('#resultCount').textContent = '';
    }
  }

  function update(patch, { scroll = false } = {}) {
    Object.assign(params, patch);
    if (!('page' in patch)) params.page = 1;
    syncUrl();
    closeFilters();
    load({ scroll });
  }

  function applyPrice() {
    let min = $('#fMin').value.trim();
    let max = $('#fMax').value.trim();
    let minN = min === '' ? null : Number(min);
    let maxN = max === '' ? null : Number(max);
    if (minN !== null && (!Number.isFinite(minN) || minN < 0)) minN = null;
    if (maxN !== null && (!Number.isFinite(maxN) || maxN < 0)) maxN = null;
    if (minN !== null && maxN !== null && minN > maxN) {
      [minN, maxN] = [maxN, minN];
    }
    min = minN === null ? '' : String(minN);
    max = maxN === null ? '' : String(maxN);
    $('#fMin').value = min;
    $('#fMax').value = max;
    update({ min, max });
  }

  function openFilters() {
    panel.classList.add('open');
    overlay.classList.add('show');
    document.body.classList.add('no-scroll');
  }
  function closeFilters() {
    if (!panel.classList.contains('open')) return;
    panel.classList.remove('open');
    overlay.classList.remove('show');
    document.body.classList.remove('no-scroll');
  }

  // ── Eventos ──
  panel.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'fCat') update({ cat: t.value });
    else if (t.name === 'fRating') update({ rating: Number(t.value) || 0 });
    else if (t.id === 'fOnSale') update({ onSale: t.checked });
    else if (t.id === 'fInStock') update({ inStock: t.checked });
  });
  $('#applyPrice').addEventListener('click', applyPrice);
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target.id === 'fMin' || e.target.id === 'fMax')) {
      e.preventDefault();
      applyPrice();
    }
  });
  const clearAll = () => {
    const keepSort = params.sort;
    update({ cat: '', q: '', onSale: false, inStock: false, rating: 0, min: '', max: '', sort: keepSort });
  };
  $('#clearFilters').addEventListener('click', clearAll);
  $('#filtersApply').addEventListener('click', closeFilters);
  $('#openFilters').addEventListener('click', openFilters);
  $('#filtersClose').addEventListener('click', closeFilters);
  overlay.addEventListener('click', closeFilters);

  $('#sortSelect').addEventListener('change', (e) => update({ sort: e.target.value }));

  root.querySelector('.view-inner').addEventListener('click', (e) => {
    if (!ctx.isCurrent()) return;
    const chipBtn = e.target.closest('[data-chip]');
    if (chipBtn) {
      const key = chipBtn.dataset.chip;
      if (key === 'price') update({ min: '', max: '' });
      else if (key === 'q') update({ q: '' });
      else if (key === 'cat') update({ cat: '' });
      else if (key === 'onSale') update({ onSale: false });
      else if (key === 'inStock') update({ inStock: false });
      else if (key === 'rating') update({ rating: 0 });
      return;
    }
    if (e.target.closest('#chipClear')) return clearAll();
    if (e.target.closest('#emptyClear')) return clearAll();
    if (e.target.closest('#gridRetry')) return load();
    const pageBtn = e.target.closest('[data-page]');
    if (pageBtn && !pageBtn.disabled) {
      const page = Number(pageBtn.dataset.page);
      if (page >= 1 && page !== params.page) update({ page }, { scroll: true });
    }
  });

  const onKey = (e) => {
    if (e.key === 'Escape') closeFilters();
  };
  document.addEventListener('keydown', onKey);

  await load();
  return () => {
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('no-scroll');
    controller?.abort();
  };
}
