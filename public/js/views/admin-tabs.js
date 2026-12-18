// Pestañas de administración: Productos y Pedidos (con sus modales).
import { api } from '../api.js';
import { state } from '../store.js';
import { icon } from '../icons.js';
import {
  money, escapeHtml, formatDateTime, toast, openModal,
  statusBadge, paymentBadge, orderItemsHtml, orderTotalsHtml, orderTimelineHtml,
  initials,
} from '../ui.js';

const PAY_LABEL = { card: 'Tarjeta', cod: 'Contra entrega', transfer: 'Transferencia' };
const PAGE_SIZE_OPTIONS = [10, 25, 50];

function paginationHtml({ page, pages, limit, total, count, noun = 'elementos' }) {
  if (!total) return '';
  const from = (page - 1) * limit + 1;
  const to = Math.min(total, from + Math.max(0, count - 1));
  return `<div class="pagination" aria-label="Paginación">
    <button type="button" class="page-btn" data-page-action="prev" ${page <= 1 ? 'disabled' : ''}>Anterior</button>
    <span class="panel-sub">Página ${page} de ${pages}</span>
    <button type="button" class="page-btn" data-page-action="next" ${page >= pages ? 'disabled' : ''}>Siguiente</button>
    <label class="panel-sub" style="display:flex;align-items:center;gap:7px">Por página
      <select class="select" data-page-limit aria-label="Elementos por página" style="width:auto;height:36px;padding-top:0;padding-bottom:0;font-size:12.5px">
        ${PAGE_SIZE_OPTIONS.map((size) => `<option value="${size}" ${size === limit ? 'selected' : ''}>${size}</option>`).join('')}
      </select>
    </label>
    <span class="panel-sub">Mostrando ${from}–${to} de ${total} ${noun}</span>
  </div>`;
}

// ════════════════════════════════════════════════════════════════════════
//  PRODUCTOS
// ════════════════════════════════════════════════════════════════════════

function productPayload(p, overrides = {}) {
  return {
    name: p.name,
    slug: p.slug,
    category: p.category?.slug || p.category,
    description: p.description,
    features: p.features || [],
    price: p.price,
    comparePrice: p.comparePrice ?? '',
    stock: p.stock,
    image: p.image,
    badge: p.badge || '',
    isFeatured: !!p.isFeatured,
    isActive: p.isActive !== false,
    ...overrides,
  };
}

function fileToSquareDataUrl(file, size = 900, quality = 0.86) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const c = canvas.getContext('2d');
        c.fillStyle = '#ffffff';
        c.fillRect(0, 0, size, size);
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        c.imageSmoothingQuality = 'high';
        c.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen seleccionada.'));
    };
    img.src = url;
  });
}

export async function mountProductsTab(panel, ctx, hooks) {
  let products = [];
  let query = '';
  let page = 1;
  let pages = 1;
  let total = 0;
  let limit = 25;
  let loading = true;
  let errorMsg = '';
  let requestSeq = 0;
  let disposed = false;
  let searchTimer = null;
  const generation = hooks.tabGeneration?.();
  const isCurrent = () =>
    !disposed &&
    ctx.isCurrent() &&
    hooks.isTabActive?.('productos') &&
    (!hooks.tabGeneration || hooks.tabGeneration() === generation);
  const lowThreshold = state.config?.lowStockThreshold ?? 5;
  const cats = state.categories || [];

  panel.innerHTML = `<div class="toolbar">
      <div class="toolbar-search">
        ${icon('search', 17)}
        <input class="input" id="prodSearch" type="search" placeholder="Buscar por nombre, slug o categoría…" aria-label="Buscar productos" maxlength="80">
      </div>
      <button type="button" class="btn btn-primary btn-sm" id="newProductBtn" style="margin-left:auto">${icon('plus', 16)} Nuevo producto</button>
    </div>
    <div id="prodTableWrap"></div>`;

  const wrap = panel.querySelector('#prodTableWrap');
  const searchInput = panel.querySelector('#prodSearch');

  function stockPill(stock) {
    const quantity = Number(stock) || 0;
    if (quantity <= 0) return `<span class="stock-pill out">Agotado</span>`;
    if (quantity <= lowThreshold) return `<span class="stock-pill">${escapeHtml(String(quantity))} pzs · bajo</span>`;
    return `<span class="stock-pill ok">${escapeHtml(String(quantity))} pzs</span>`;
  }

  function renderTable() {
    if (loading) {
      wrap.innerHTML = `<div class="loading-block"><div class="spinner"></div></div>`;
      return;
    }
    if (errorMsg) {
      wrap.innerHTML = `<div class="empty-state"><div class="empty-ic">${icon('alert', 28)}</div><h3>No pudimos cargar los productos</h3><p>${escapeHtml(errorMsg)}</p><div class="empty-action"><button type="button" class="btn btn-primary" id="prodRetry">Reintentar</button></div></div>`;
      wrap.querySelector('#prodRetry')?.addEventListener('click', () => load());
      return;
    }
    const hasQuery = !!query.trim();
    if (!products.length) {
      wrap.innerHTML = `<div class="table-wrap"><table class="data-table"><tbody><tr><td><div class="empty-state" style="border:0;padding:36px 12px;background:transparent">
        <div class="empty-ic">${icon('box', 28)}</div><h3>${hasQuery ? 'Sin resultados' : 'Aún no hay productos'}</h3>
        <p>${hasQuery ? 'Prueba con otra búsqueda.' : 'Crea tu primer producto para empezar a vender.'}</p>
        ${hasQuery ? '' : `<div class="empty-action"><button type="button" class="btn btn-primary btn-sm" id="emptyNewProduct">${icon('plus', 15)} Nuevo producto</button></div>`}
      </div></td></tr></tbody></table></div>`;
      wrap.querySelector('#emptyNewProduct')?.addEventListener('click', () => openProductModal(null));
      return;
    }
    wrap.innerHTML = `<div class="table-wrap">
      <table class="data-table" style="min-width:820px">
        <thead><tr>
          <th>Producto</th><th>Categoría</th><th>Precio</th><th>Stock</th><th>Activo</th><th class="right">Acciones</th>
        </tr></thead>
        <tbody>
          ${products
            .map(
              (p) => `<tr data-row="${escapeHtml(String(p.id))}"${p.isActive ? '' : ' style="opacity:.62"'}>
              <td>
                <div class="t-prod">
                  <span class="t-prod-img"><img src="${escapeHtml(p.image)}" alt="" width="44" height="44" loading="lazy"></span>
                  <div>
                    <div class="t-prod-name">${escapeHtml(p.name)}${p.isFeatured ? ` <span title="Destacado" style="color:var(--star)">★</span>` : ''}</div>
                    <div class="t-prod-slug">/${escapeHtml(p.slug)}</div>
                  </div>
                </div>
              </td>
              <td>${escapeHtml(p.category.name)}</td>
              <td class="num"><span class="strong">${money(p.price)}</span>${p.comparePrice ? `<br><span class="muted" style="font-size:12px;text-decoration:line-through">${money(p.comparePrice)}</span>` : ''}</td>
              <td>${stockPill(p.stock)}</td>
              <td>
                <label class="switch" title="${p.isActive ? 'Visible en la tienda' : 'Oculto en la tienda'}">
                  <input type="checkbox" data-toggle-active="${escapeHtml(String(p.id))}" ${p.isActive ? 'checked' : ''} aria-label="Activar o desactivar ${escapeHtml(p.name)}">
                  <span class="switch-track"></span>
                </label>
              </td>
              <td>
                <div class="t-actions">
                  <button type="button" class="icon-btn" data-edit="${escapeHtml(String(p.id))}" aria-label="Editar ${escapeHtml(p.name)}" title="Editar">${icon('edit', 17)}</button>
                  <button type="button" class="icon-btn danger" data-delete="${escapeHtml(String(p.id))}" aria-label="Eliminar ${escapeHtml(p.name)}" title="Eliminar">${icon('trash', 17)}</button>
                </div>
              </td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
    </div>
    ${paginationHtml({ page, pages, limit, total, count: products.length, noun: 'productos' })}`;

    wrap.querySelector('[data-page-action="prev"]')?.addEventListener('click', () => {
      if (page <= 1) return;
      page -= 1;
      load();
    });
    wrap.querySelector('[data-page-action="next"]')?.addEventListener('click', () => {
      if (page >= pages) return;
      page += 1;
      load();
    });
    wrap.querySelector('[data-page-limit]')?.addEventListener('change', (e) => {
      limit = Number(e.target.value) || 25;
      page = 1;
      load();
    });
  }

  async function load() {
    const request = ++requestSeq;
    loading = true;
    errorMsg = '';
    renderTable();
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (query.trim()) params.set('q', query.trim());
      const res = await api(`/api/admin/products?${params.toString()}`);
      if (disposed || request !== requestSeq || !isCurrent()) return;
      products = res.products || [];
      page = Number(res.page) || page;
      pages = Number(res.pages) || 1;
      total = Number(res.total) || 0;
      limit = Number(res.limit) || limit;
      if (page > pages) {
        page = pages;
        return load();
      }
    } catch (err) {
      if (disposed || request !== requestSeq || !isCurrent()) return;
      errorMsg = err?.message || 'Inténtalo de nuevo.';
    }
    if (disposed || request !== requestSeq || !isCurrent()) return;
    loading = false;
    renderTable();
  }

  // ── Modal crear / editar ──
  function openProductModal(product, preset = {}) {
    const isEdit = !!product;
    const p = product || {
      name: '', slug: '', category: { slug: cats[0]?.slug || '' }, description: '', features: [],
      price: '', comparePrice: null, stock: 10, image: '/img/products/placeholder.svg', badge: '', isFeatured: false, isActive: true,
    };
    const catSlug = product?.category?.slug || preset.category || cats[0]?.slug || '';
    const body = `<form class="prod-form" id="pfForm" novalidate>
      <div class="form-error" id="pfError" role="alert"></div>
      <div class="form-grid">
        <div class="field span-2">
          <label for="pfName">Nombre del producto</label>
          <input class="input" id="pfName" maxlength="140" placeholder="Ej. Audífonos inalámbricos Pro" value="${escapeHtml(p.name)}" autofocus>
        </div>
        <div class="field">
          <label for="pfCategory">Categoría</label>
          <select class="select" id="pfCategory">
            ${cats.map((c) => `<option value="${escapeHtml(c.slug)}" ${c.slug === catSlug ? 'selected' : ''}>${escapeHtml(c.emoji)} ${escapeHtml(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="pfSlug">Slug (URL) <span class="opt">opcional</span></label>
          <input class="input" id="pfSlug" maxlength="120" placeholder="se genera del nombre" value="${escapeHtml(p.slug)}">
        </div>
        <div class="field">
          <label for="pfPrice">Precio de venta (USD)</label>
          <input class="input" id="pfPrice" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" value="${p.price === '' ? '' : escapeHtml(String(p.price))}">
        </div>
        <div class="field">
          <label for="pfCompare">Precio anterior <span class="opt">(opcional)</span></label>
          <input class="input" id="pfCompare" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Para mostrar descuento" value="${escapeHtml(String(p.comparePrice ?? ''))}">
        </div>
        <div class="field">
          <label for="pfStock">Stock disponible</label>
          <input class="input" id="pfStock" type="number" inputmode="numeric" min="0" step="1" value="${escapeHtml(String(p.stock ?? 0))}">
        </div>
        <div class="field">
          <label for="pfBadge">Etiqueta <span class="opt">(opcional)</span></label>
          <select class="select" id="pfBadge">
            ${['', 'Nuevo', 'Más vendido', 'Oferta', 'Edición limitada'].map((b) => `<option value="${escapeHtml(b)}" ${b === (p.badge || '') ? 'selected' : ''}>${escapeHtml(b || 'Sin etiqueta')}</option>`).join('')}
          </select>
        </div>

        <div class="field span-2">
          <span class="field-label">Imagen del producto</span>
          <div class="img-upload">
            <div class="img-preview" id="pfPreview"><img src="${escapeHtml(p.image || '/img/products/placeholder.svg')}" alt="Vista previa"></div>
            <div class="img-upload-fields">
              <input class="input" id="pfImage" maxlength="600" placeholder="/img/products/mi-producto.jpg o https://…" value="${escapeHtml(p.image || '')}" aria-label="URL de la imagen">
              <div class="img-upload-btns">
                <input type="file" id="pfFile" accept="image/jpeg,image/png,image/webp" hidden>
                <button type="button" class="btn btn-outline btn-sm" id="pfUploadBtn">${icon('upload', 15)} Subir imagen</button>
                <span class="field-hint" id="pfUploadHint">JPG, PNG o WebP · se recorta a 900×900</span>
              </div>
            </div>
          </div>
        </div>

        <div class="field span-2">
          <label for="pfDescription">Descripción</label>
          <textarea class="textarea" id="pfDescription" maxlength="3000" rows="3" placeholder="Describe el producto, para qué sirve y por qué es una buena compra…">${escapeHtml(p.description)}</textarea>
        </div>
        <div class="field span-2">
          <label for="pfFeatures">Características <span class="opt">(una por línea)</span></label>
          <textarea class="textarea" id="pfFeatures" rows="3" placeholder="Ej. Batería de 30 horas&#10;Cancelación activa de ruido">${escapeHtml((p.features || []).join('\n'))}</textarea>
        </div>
      </div>

      <div class="check-row-inline">
        <label class="check-field">
          <input type="checkbox" id="pfFeatured" ${p.isFeatured ? 'checked' : ''}>
          <span class="switch"><span class="switch-track"></span></span>
          <span>Destacado en la portada</span>
        </label>
        <label class="check-field">
          <input type="checkbox" id="pfActive" ${p.isActive !== false ? 'checked' : ''}>
          <span class="switch"><span class="switch-track"></span></span>
          <span>Visible en la tienda</span>
        </label>
      </div>

      <div class="modal-actions" style="margin-top:4px">
        <button type="button" class="btn btn-ghost" id="pfCancel">Cancelar</button>
        <button type="submit" class="btn btn-primary" id="pfSubmit">${icon(isEdit ? 'check' : 'plus', 17)} ${isEdit ? 'Guardar cambios' : 'Crear producto'}</button>
      </div>
    </form>`;

    openModal({
      title: isEdit ? 'Editar producto' : 'Nuevo producto',
      body,
      size: 'lg',
      onMount: (bodyEl, { close }) => {
        const $ = (sel) => bodyEl.querySelector(sel);
        const imageInput = $('#pfImage');
        const preview = $('#pfPreview img');
        const errorBox = $('#pfError');

        const showError = (msg) => {
          errorBox.innerHTML = msg ? `${icon('alert', 17)}<span>${escapeHtml(msg)}</span>` : '';
        };

        const PLACEHOLDER = '/img/products/placeholder.svg';
        preview.addEventListener('error', () => {
          if (!preview.getAttribute('src')?.endsWith('placeholder.svg')) preview.src = PLACEHOLDER;
        });
        const refreshPreview = () => {
          const v = imageInput.value.trim();
          preview.src = v || PLACEHOLDER;
        };
        imageInput.addEventListener('input', refreshPreview);
        imageInput.addEventListener('change', refreshPreview);

        // Subida de imagen: recorte cuadrado en el navegador y envío como dataURL
        const fileInput = $('#pfFile');
        const uploadBtn = $('#pfUploadBtn');
        const hint = $('#pfUploadHint');
        uploadBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', async () => {
          const file = fileInput.files?.[0];
          if (!file) return;
          if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
            toast('Formato no válido. Usa JPG, PNG o WebP.', 'error');
            fileInput.value = '';
            return;
          }
          if (file.size > 10 * 1024 * 1024) {
            toast('La imagen es demasiado grande (máximo 10 MB).', 'error');
            fileInput.value = '';
            return;
          }
          uploadBtn.disabled = true;
          uploadBtn.innerHTML = `${icon('upload', 15)} Procesando…`;
          hint.textContent = 'Optimizando imagen…';
          try {
            let dataUrl = await fileToSquareDataUrl(file, 900, 0.86);
            // Si el archivo resultara mayor de 3 MB, recomprimimos con más compresión
            if (dataUrl.length > 3.6 * 1024 * 1024) dataUrl = await fileToSquareDataUrl(file, 800, 0.72);
            hint.textContent = 'Subiendo imagen…';
            const res = await api('/api/admin/upload', { method: 'POST', body: { dataUrl } });
            if (!isCurrent()) return;
            imageInput.value = res.url;
            refreshPreview();
            hint.textContent = 'Imagen subida correctamente.';
            toast('Imagen subida.', 'success');
          } catch (err) {
            if (!isCurrent()) return;
            hint.textContent = 'No se pudo subir la imagen.';
            toast(err?.message || 'No se pudo subir la imagen.', 'error');
          } finally {
            uploadBtn.disabled = false;
            uploadBtn.innerHTML = `${icon('upload', 15)} Subir imagen`;
            fileInput.value = '';
          }
        });

        $('#pfCancel').addEventListener('click', close);

        $('#pfForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          showError('');
          const payload = {
            name: $('#pfName').value.trim(),
            slug: $('#pfSlug').value.trim(),
            category: $('#pfCategory').value,
            description: $('#pfDescription').value.trim(),
            features: $('#pfFeatures').value.split('\n').map((s) => s.trim()).filter(Boolean),
            price: $('#pfPrice').value === '' ? NaN : Number($('#pfPrice').value),
            comparePrice: $('#pfCompare').value === '' ? '' : Number($('#pfCompare').value),
            stock: $('#pfStock').value === '' ? NaN : Number($('#pfStock').value),
            image: imageInput.value.trim(),
            badge: $('#pfBadge').value,
            isFeatured: $('#pfFeatured').checked,
            isActive: $('#pfActive').checked,
          };
          // Validaciones rápidas en cliente (el servidor vuelve a validar todo)
          let problem = '';
          if (payload.name.length < 3) problem = 'El nombre debe tener al menos 3 caracteres.';
          else if (!Number.isFinite(payload.price) || payload.price <= 0) problem = 'Escribe un precio de venta mayor que 0.';
          else if (payload.comparePrice !== '' && (!Number.isFinite(payload.comparePrice) || payload.comparePrice <= payload.price)) problem = 'El precio anterior debe ser mayor que el precio de venta.';
          else if (!Number.isInteger(payload.stock) || payload.stock < 0) problem = 'El stock debe ser un número entero mayor o igual a 0.';
          else if (payload.description.length < 15) problem = 'La descripción debe tener al menos 15 caracteres.';
          if (problem) {
            showError(problem);
            bodyEl.scrollTop = 0;
            return;
          }
          if (Number.isNaN(payload.price)) payload.price = '';
          const submit = $('#pfSubmit');
          submit.disabled = true;
          submit.innerHTML = `${icon('clock', 16)} Guardando…`;
          try {
            await (isEdit
              ? api(`/api/admin/products/${encodeURIComponent(String(product.id))}`, { method: 'PUT', body: payload })
              : api('/api/admin/products', { method: 'POST', body: payload }));
            if (!isCurrent()) return;
            close();
            toast(isEdit ? 'Producto actualizado.' : 'Producto creado y publicado.', 'success');
            await load();
            hooks.refreshCounts?.();
          } catch (err) {
            if (!isCurrent()) return;
            showError(err?.message || 'No se pudo guardar el producto.');
            bodyEl.scrollTop = 0;
            submit.disabled = false;
            submit.innerHTML = `${icon(isEdit ? 'check' : 'plus', 17)} ${isEdit ? 'Guardar cambios' : 'Crear producto'}`;
          }
        });
      },
    });
  }

  async function deleteProduct(id) {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    // Confirmación con modal propio (no usamos confirmDialog para no perder el contexto)
    openModal({
      title: 'Eliminar producto',
      size: 'sm',
      body: `<p class="confirm-text">¿Seguro que quieres eliminar <strong>${escapeHtml(p.name)}</strong>?<br><br>Esta acción no se puede deshacer. Los pedidos ya realizados conservarán su registro, pero el producto desaparecerá del catálogo y del carrito de los clientes.</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost" id="delCancel">Cancelar</button>
          <button type="button" class="btn btn-danger" id="delConfirm">${icon('trash', 16)} Eliminar producto</button>
        </div>`,
      onMount: (bodyEl, { close }) => {
        bodyEl.querySelector('#delCancel').addEventListener('click', close);
        const btn = bodyEl.querySelector('#delConfirm');
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          btn.innerHTML = `${icon('clock', 16)} Eliminando…`;
          try {
            await api(`/api/admin/products/${encodeURIComponent(String(id))}`, { method: 'DELETE' });
            if (!isCurrent()) return;
            close();
            toast('Producto eliminado.', 'success');
            await load();
            hooks.refreshCounts?.();
          } catch (err) {
            if (!isCurrent()) return;
            toast(err?.message || 'No se pudo eliminar el producto.', 'error');
            btn.disabled = false;
            btn.innerHTML = `${icon('trash', 16)} Eliminar producto`;
          }
        });
      },
    });
  }

  wrap.addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const p = products.find((x) => x.id === Number(editBtn.dataset.edit));
      if (p) openProductModal(p);
      return;
    }
    const delBtn = e.target.closest('[data-delete]');
    if (delBtn) deleteProduct(Number(delBtn.dataset.delete));
  });

  wrap.addEventListener('change', async (e) => {
    const input = e.target.closest('[data-toggle-active]');
    if (!input) return;
    const id = Number(input.dataset.toggleActive);
    const p = products.find((x) => x.id === id);
    if (!p) return;
    const nextActive = input.checked;
    input.disabled = true;
    try {
      const res = await api(`/api/admin/products/${encodeURIComponent(String(id))}`, { method: 'PUT', body: productPayload(p, { isActive: nextActive }) });
      if (!isCurrent()) return;
      const saved = res.product;
      products = products.map((x) => (x.id === id ? saved : x));
      toast(nextActive ? 'Producto visible en la tienda.' : 'Producto oculto en la tienda.', 'info', { duration: 2400 });
      renderTable();
    } catch (err) {
      if (!isCurrent()) return;
      input.checked = !nextActive;
      input.disabled = false;
      toast(err?.message || 'No se pudo cambiar la visibilidad.', 'error');
    }
  });

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    page = 1;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => load(), 300);
  });
  panel.querySelector('#newProductBtn').addEventListener('click', () => openProductModal(null));

  await load();

  // Controlador para abrir un producto concreto (enlace directo desde el resumen)
  return {
    async openProductById(id) {
      const wantedId = Number(id);
      let product = products.find((item) => item.id === wantedId);
      if (!product) {
        try {
          let currentPage = 1;
          let totalPages = 1;
          do {
            const params = new URLSearchParams({ page: String(currentPage), limit: '100' });
            const res = await api(`/api/admin/products?${params.toString()}`);
            if (!isCurrent()) return false;
            product = (res.products || []).find((item) => item.id === wantedId);
            totalPages = Number(res.pages) || 1;
            currentPage += 1;
            if (product) break;
          } while (currentPage <= totalPages);
        } catch {
          return false;
        }
      }
      if (!product) return false;
      openProductModal(product);
      return true;
    },
    cleanup() {
      disposed = true;
      clearTimeout(searchTimer);
    },
  };
}

// ════════════════════════════════════════════════════════════════════════
//  PEDIDOS
// ════════════════════════════════════════════════════════════════════════

const ORDER_FILTERS = [
  ['', 'Todos'],
  ['pendiente', 'Pendientes'],
  ['preparando', 'En preparación'],
  ['enviado', 'Enviados'],
  ['entregado', 'Entregados'],
  ['cancelado', 'Cancelados'],
];
const ALL_STATUSES = ['pendiente', 'preparando', 'enviado', 'entregado', 'cancelado'];
const STATUS_LABEL = { pendiente: 'Pendiente', preparando: 'En preparación', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado' };

export async function mountOrdersTab(panel, ctx, hooks) {
  let orders = [];
  let filter = '';
  let query = '';
  let page = 1;
  let pages = 1;
  let total = 0;
  let limit = 25;
  let loading = true;
  let errorMsg = '';
  let requestSeq = 0;
  let disposed = false;
  let searchTimer = null;
  const generation = hooks.tabGeneration?.();
  const isCurrent = () =>
    !disposed &&
    ctx.isCurrent() &&
    hooks.isTabActive?.('pedidos') &&
    (!hooks.tabGeneration || hooks.tabGeneration() === generation);

  panel.innerHTML = `<div class="toolbar">
      <div class="toolbar-search">
        ${icon('search', 17)}
        <input class="input" id="orderSearch" type="search" placeholder="Buscar por código, cliente o correo…" aria-label="Buscar pedidos" maxlength="80">
      </div>
      <div class="filter-pills" id="orderPills" role="group" aria-label="Filtrar por estado"></div>
    </div>
    <div id="ordersTableWrap"></div>`;

  const wrap = panel.querySelector('#ordersTableWrap');
  const pillsEl = panel.querySelector('#orderPills');
  const searchInput = panel.querySelector('#orderSearch');

  function renderPills() {
    pillsEl.innerHTML = ORDER_FILTERS.map(([value, label]) =>
      `<button type="button" class="pill-btn${filter === value ? ' active' : ''}" data-order-filter="${value}">${label}</button>`
    ).join('');
  }

  function renderTable() {
    if (loading) {
      wrap.innerHTML = `<div class="loading-block"><div class="spinner"></div></div>`;
      return;
    }
    if (errorMsg) {
      wrap.innerHTML = `<div class="empty-state"><div class="empty-ic">${icon('alert', 28)}</div><h3>No pudimos cargar los pedidos</h3><p>${escapeHtml(errorMsg)}</p><div class="empty-action"><button type="button" class="btn btn-primary" id="ordersReload">Reintentar</button></div></div>`;
      wrap.querySelector('#ordersReload')?.addEventListener('click', () => load());
      return;
    }
    const hasQuery = !!query.trim();
    if (!orders.length) {
      wrap.innerHTML = `<div class="table-wrap"><table class="data-table"><tbody><tr><td><div class="empty-state" style="border:0;padding:36px 12px;background:transparent">
        <div class="empty-ic">${icon('box', 28)}</div><h3>${hasQuery || filter ? 'Sin pedidos que mostrar' : 'Aún no hay pedidos'}</h3>
        <p>${hasQuery || filter ? 'Prueba con otro filtro o término de búsqueda.' : 'Cuando los clientes realicen compras, aparecerán aquí.'}</p>
      </div></td></tr></tbody></table></div>`;
      return;
    }
    wrap.innerHTML = `<div class="table-wrap">
      <table class="data-table" style="min-width:920px">
        <thead><tr>
          <th>Pedido</th><th>Cliente</th><th>Artículos</th><th>Total</th><th>Pago</th><th>Estado</th><th class="right">Acciones</th>
        </tr></thead>
        <tbody>
          ${orders
            .map((o) => {
              const qty = (o.items || []).reduce((s, i) => s + Number(i.qty || 0), 0);
              return `<tr>
                <td><div class="strong" style="letter-spacing:.02em">${escapeHtml(o.code)}</div><div class="t-prod-slug">${formatDateTime(o.createdAt)}</div></td>
                <td>
                  <div class="t-customer">
                    <span class="t-avatar" aria-hidden="true">${escapeHtml(initials(o.customer.name))}</span>
                    <div>
                      <div class="t-customer-name">${escapeHtml(o.customer.name)}</div>
                      <div class="t-customer-sub">${escapeHtml(o.customer.email)}</div>
                    </div>
                  </div>
                </td>
                <td class="num">${qty} ${qty === 1 ? 'artículo' : 'artículos'}</td>
                <td class="num strong">${money(o.total)}</td>
                <td><div style="font-size:13px;font-weight:600">${escapeHtml(PAY_LABEL[o.paymentMethod] || o.paymentMethod)}</div><div style="margin-top:3px">${paymentBadge(o.paymentStatus)}</div></td>
                <td>${statusBadge(o.status)}</td>
                <td>
                  <div class="t-actions">
                    <button type="button" class="btn btn-outline btn-sm" data-order="${escapeHtml(String(o.id))}">${icon('eye', 15)} Gestionar</button>
                  </div>
                </td>
              </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>
    ${paginationHtml({ page, pages, limit, total, count: orders.length, noun: 'pedidos' })}`;

    wrap.querySelector('[data-page-action="prev"]')?.addEventListener('click', () => {
      if (page <= 1) return;
      page -= 1;
      load();
    });
    wrap.querySelector('[data-page-action="next"]')?.addEventListener('click', () => {
      if (page >= pages) return;
      page += 1;
      load();
    });
    wrap.querySelector('[data-page-limit]')?.addEventListener('change', (e) => {
      limit = Number(e.target.value) || 25;
      page = 1;
      load();
    });
  }

  async function load() {
    const request = ++requestSeq;
    loading = true;
    errorMsg = '';
    renderTable();
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (filter) params.set('status', filter);
      if (query.trim()) params.set('q', query.trim());
      const res = await api(`/api/admin/orders?${params.toString()}`);
      if (disposed || request !== requestSeq || !isCurrent()) return;
      orders = res.orders || [];
      page = Number(res.page) || page;
      pages = Number(res.pages) || 1;
      total = Number(res.total) || 0;
      limit = Number(res.limit) || limit;
      if (page > pages) {
        page = pages;
        return load();
      }
    } catch (err) {
      if (disposed || request !== requestSeq || !isCurrent()) return;
      errorMsg = err?.message || 'Inténtalo de nuevo.';
    }
    if (disposed || request !== requestSeq || !isCurrent()) return;
    loading = false;
    renderPills();
    renderTable();
  }

  function openOrderModal(order) {
    const isCancelled = order.status === 'cancelado';
    const isDelivered = order.status === 'entregado';
    const options = isCancelled
      ? [order.status]
      : isDelivered
        ? ['entregado', 'cancelado']
        : ALL_STATUSES;
    const hint = isCancelled
      ? `Un pedido cancelado ya no se puede modificar.${order.cancelReason ? ` Motivo: ${order.cancelReason}` : ''}`
      : isDelivered
        ? 'Un pedido entregado solo puede marcarse como cancelado (devolución). Se repondrá el stock y, si estaba pagado, se marcará como reembolsado.'
        : 'Cancelar repone el stock y, si estaba pagado, marca el pago como reembolsado. Marcar como entregado un pedido contra entrega lo marca como pagado.';

    const body = `<div class="oc-head">
        <h3 style="font-size:16px;font-weight:800">Pedido <span style="letter-spacing:.03em">${escapeHtml(order.code)}</span></h3>
        <div class="oc-badges">${statusBadge(order.status)} ${paymentBadge(order.paymentStatus)}</div>
      </div>
      ${orderTimelineHtml(order)}

      <div class="admin-status-row" style="margin-top:16px">
        <label class="field-label" for="omStatus" style="margin:0">Estado del pedido</label>
        <select class="select" id="omStatus" ${isCancelled ? 'disabled' : ''}>
          ${options.map((s) => `<option value="${s}" ${s === order.status ? 'selected' : ''}>${STATUS_LABEL[s]}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-primary btn-sm" id="omApply" ${isCancelled ? 'disabled' : ''}>${icon('check', 15)} Actualizar estado</button>
      </div>
      <p class="field-hint" id="omHint" style="margin-bottom:14px">${hint}</p>

      <div class="field" id="omCancelBox" hidden style="margin-bottom:14px">
        <label class="field-label" for="omReason" style="margin:0 0 6px">Motivo de la cancelación</label>
        <textarea class="textarea" id="omReason" maxlength="300" rows="2" placeholder="Ej. El cliente pidió cancelar por un color incorrecto."></textarea>
        <span class="field-hint">El cliente ve este motivo en la página de su pedido.</span>
      </div>

      <div class="admin-order-meta">
        <div class="admin-meta-box">
          <h4>${icon('user', 13)} Cliente</h4>
          <p><strong>${escapeHtml(order.customer.name)}</strong><br>${escapeHtml(order.customer.email)}<br>${escapeHtml(order.customer.phone)}</p>
        </div>
        <div class="admin-meta-box">
          <h4>${icon('mapPin', 13)} Envío</h4>
          <p>${escapeHtml(order.customer.address)}<br>${escapeHtml(order.customer.city)}${order.customer.region ? `, ${escapeHtml(order.customer.region)}` : ''}${order.customer.postalCode ? ` · CP ${escapeHtml(order.customer.postalCode)}` : ''}${order.customer.notes ? `<br><strong>Notas:</strong> ${escapeHtml(order.customer.notes)}` : ''}</p>
        </div>
      </div>

      <div class="admin-order-items">${orderItemsHtml(order)}</div>
      <div style="max-width:330px;margin-left:auto">${orderTotalsHtml(order)}</div>

      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--line)">
        <a class="btn btn-ghost btn-sm" href="#/pedido/${encodeURIComponent(order.code)}" data-modal-close>${icon('external', 14)} Ver página del cliente</a>
        <span class="order-print-code">Creado ${formatDateTime(order.createdAt)} · Pago: <strong>${escapeHtml(PAY_LABEL[order.paymentMethod] || order.paymentMethod)}</strong></span>
      </div>`;

    openModal({
      title: 'Gestionar pedido',
      body,
      size: 'lg',
      onMount: (bodyEl, { close }) => {
        const select = bodyEl.querySelector('#omStatus');
        const apply = bodyEl.querySelector('#omApply');
        const hintEl = bodyEl.querySelector('#omHint');
        const cancelBox = bodyEl.querySelector('#omCancelBox');
        const reasonEl = bodyEl.querySelector('#omReason');
        let confirmCancel = false;

        const resetApply = () => {
          confirmCancel = false;
          const changed = select.value !== order.status;
          apply.disabled = !changed;
          apply.classList.toggle('btn-danger', false);
          apply.classList.toggle('btn-primary', true);
          apply.innerHTML = `${icon('check', 15)} Actualizar estado`;
          hintEl.textContent = hint;
          hintEl.style.color = '';
        };
        select.addEventListener('change', () => {
          const changed = select.value !== order.status;
          confirmCancel = false;
          apply.disabled = !changed;
          apply.classList.remove('btn-danger');
          apply.classList.add('btn-primary');
          apply.innerHTML = `${icon('check', 15)} Actualizar estado`;
          if (changed && select.value === 'cancelado') {
            hintEl.textContent = 'Al cancelar se repondrá el stock de los productos y el pago se marcará como reembolsado si estaba pagado. Pulsa “Cancelar pedido” para confirmar.';
            hintEl.style.color = 'var(--danger)';
            apply.classList.remove('btn-primary');
            apply.classList.add('btn-danger');
            apply.innerHTML = `${icon('alert', 15)} Cancelar pedido`;
            if (cancelBox) cancelBox.hidden = false;
          } else {
            hintEl.textContent = hint;
            hintEl.style.color = '';
            if (cancelBox) cancelBox.hidden = true;
          }
        });

        apply.addEventListener('click', async () => {
          const newStatus = select.value;
          if (newStatus === order.status) return;
          if (newStatus === 'cancelado' && !confirmCancel) {
            confirmCancel = true;
            hintEl.textContent = 'Pulsa de nuevo “Cancelar pedido” para confirmar la cancelación. Esta acción no se puede deshacer.';
            hintEl.style.color = 'var(--danger)';
            reasonEl?.focus();
            return;
          }
          apply.disabled = true;
          apply.innerHTML = `${icon('clock', 15)} Actualizando…`;
          try {
            const body = { status: newStatus };
            if (newStatus === 'cancelado') {
              const reason = (reasonEl?.value || '').trim();
              if (reason) body.reason = reason;
            }
            const res = await api(`/api/admin/orders/${encodeURIComponent(String(order.id))}/status`, { method: 'PUT', body });
            if (!isCurrent()) return;
            const updated = res.order;
            orders = orders.map((o) => (o.id === updated.id ? updated : o));
            toast(`Pedido ${updated.code} actualizado a “${STATUS_LABEL[updated.status]}”.`, 'success');
            renderPills();
            renderTable();
            hooks.refreshCounts?.();
            close();
            openOrderModal(updated);
          } catch (err) {
            if (!isCurrent()) return;
            toast(err?.message || 'No se pudo actualizar el pedido.', 'error');
            resetApply();
          }
        });
      },
    });
  }

  wrap.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-order]');
    if (!btn) return;
    const order = orders.find((o) => o.id === Number(btn.dataset.order));
    if (order) openOrderModal(order);
  });

  pillsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-order-filter]');
    if (!btn) return;
    filter = btn.dataset.orderFilter;
    page = 1;
    renderPills();
    load();
  });

  searchInput.addEventListener('input', () => {
    query = searchInput.value;
    page = 1;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => load(), 300);
  });

  await load();

  // Controlador para abrir un pedido concreto (enlace directo desde el resumen)
  return {
    async openOrderByCode(code) {
      const wanted = String(code || '').trim().toUpperCase();
      let order = orders.find((item) => item.code.toUpperCase() === wanted);
      if (!order) {
        try {
          const params = new URLSearchParams({ page: '1', limit: '50', q: wanted });
          const res = await api(`/api/admin/orders?${params.toString()}`);
          if (!isCurrent()) return false;
          order = (res.orders || []).find((item) => item.code.toUpperCase() === wanted);
        } catch {
          return false;
        }
      }
      if (!order) return false;
      openOrderModal(order);
      return true;
    },
    cleanup() {
      disposed = true;
      clearTimeout(searchTimer);
    },
  };
}
