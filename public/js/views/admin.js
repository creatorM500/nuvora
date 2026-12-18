// Panel de administración: resumen, catálogo, ventas, clientes y herramientas.
import { api } from '../api.js';
import { state, setUser, clearPrivateData } from '../store.js';
import { icon } from '../icons.js';
import { money, escapeHtml, formatDate, formatDateTime, toast, initials, statusBadge, emptyState, openModal } from '../ui.js';
import { mountProductsTab, mountOrdersTab } from './admin-tabs.js';
import { authGateHtml } from './account.js';

const TABS = [
  { id: 'resumen', label: 'Resumen', icon: 'dashboard', sub: 'Así va tu tienda en los últimos 7 días.' },
  { id: 'productos', label: 'Productos', icon: 'box', sub: 'Crea, edita y controla la visibilidad de tu catálogo.' },
  { id: 'pedidos', label: 'Pedidos', icon: 'bag', sub: 'Gestiona el estado de los pedidos y su pago.' },
  { id: 'clientes', label: 'Clientes', icon: 'users', sub: 'Compradores registrados y su historial de compras.' },
  { id: 'cupones', label: 'Cupones', icon: 'wallet', sub: 'Crea códigos promocionales y controla su uso.' },
  { id: 'integraciones', label: 'Integraciones', icon: 'sliders', sub: 'Pasarela de pago, correo transaccional y webhook.' },
  { id: 'auditoria', label: 'Auditoría', icon: 'shield', sub: 'Acciones sensibles registradas en el servidor.' },
  { id: 'respaldos', label: 'Respaldos', icon: 'box', sub: 'Copias de seguridad de la base de datos.' },
];

const PAGE_SIZE_OPTIONS = [10, 25, 50];
const AUDIT_ACTION_LABELS = {
  'auth.login': 'Inicio de sesión',
  'auth.logout': 'Cierre de sesión',
  'auth.register': 'Registro de cuenta',
  'auth.reset.request': 'Solicitud de restablecimiento',
  'auth.reset.done': 'Contraseña restablecida',
  'auth.password.change': 'Cambio de contraseña',
  'auth.totp.enable': 'Activó verificación en dos pasos',
  'auth.totp.disable': 'Desactivó verificación en dos pasos',
  'auth.verify': 'Verificó su correo',
  'order.create': 'Creó un pedido',
  'order.status': 'Cambió el estado de un pedido',
  'coupon.create': 'Creó un cupón',
  'coupon.update': 'Actualizó un cupón',
  'backup.create': 'Creó un respaldo',
  'payment.webhook': 'Notificación de la pasarela de pago',
  'payment.webhook.invalid': 'Notificación de pago con firma inválida',
  'payment.webhook.ignored': 'Notificación de pago ignorada',
  'payment.webhook.unknown': 'Notificación de pago de pedido desconocido',
  'order.payment.session': 'Sesión de pago creada',
  'order.payment.failed': 'Fallo al crear la sesión de pago',
  'order.expired': 'Pedido expirado sin pago',
  'integration.test_email': 'Correo de prueba enviado',
};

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

function shortMoney(n) {
  const v = Number(n) || 0;
  if (v >= 1000) return `$${(v / 1000).toFixed(1)}k`;
  return `$${Math.round(v)}`;
}

function formatBytes(bytes) {
  const size = Number(bytes) || 0;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function deniedHtml() {
  return `<div class="container">
    <div class="page-wrap" style="max-width:620px;margin:0 auto">
      <div class="empty-state" style="background:#fff;border-style:solid">
        <div class="empty-ic">${icon('lock', 30)}</div>
        <h3>Acceso restringido</h3>
        <p>Tu cuenta (${escapeHtml(state.user.email)}) no tiene permisos de administrador. Si crees que es un error, contacta al responsable de la tienda.</p>
        <div class="empty-action">
          <a class="btn btn-primary btn-lg" href="#/tienda">${icon('bag', 17)} Ir a la tienda</a>
          <a class="btn btn-outline btn-lg" href="#/cuenta">Mi cuenta</a>
        </div>
      </div>
    </div>
  </div>`;
}

export async function renderAdmin(root, ctx) {
  if (!state.user) {
    ctx.setTitle('Panel de administración');
    root.innerHTML = authGateHtml('Inicia sesión con una cuenta de administrador para gestionar productos, pedidos y clientes.', '/admin');
    return;
  }
  if (state.user.role !== 'admin') {
    ctx.setTitle('Acceso restringido');
    root.innerHTML = deniedHtml();
    return;
  }

  const requested = ctx.query.get('tab') || 'resumen';
  let activeTab = TABS.some((t) => t.id === requested) ? requested : 'resumen';
  const deepOrder = ctx.query.get('order') || '';
  const deepProduct = ctx.query.get('edit') || '';
  let tabSeq = 0;
  let tabGeneration = 0;
  let tabCleanup = null;
  let countsLoaded = false;

  ctx.setTitle('Panel de administración');
  const user = state.user;

  root.innerHTML = `<div class="container">
    <div class="admin-layout">
      <aside class="admin-side">
        <nav class="admin-nav" aria-label="Secciones del panel">
          <div class="admin-nav-title">Administración</div>
          ${TABS.map(
            (t) => `<a class="admin-link" href="#/admin?tab=${t.id}" data-admin-tab="${t.id}">${icon(t.icon, 18)} <span>${t.label}</span>${['productos', 'pedidos', 'clientes'].includes(t.id) ? `<span class="admin-count" data-count="${t.id}"></span>` : ''}</a>`
          ).join('')}
        </nav>
        <div class="admin-side-foot">
          <strong>${icon('shield', 15)} Sesión de administrador</strong>
          <p>${escapeHtml(user.name)}<br>${escapeHtml(user.email)}</p>
          <a href="#/">${icon('external', 14)} Ver la tienda</a><br>
          <a href="#" id="adminLogout">${icon('logout', 14)} Cerrar sesión</a>
        </div>
      </aside>
      <div class="admin-content">
        <div class="admin-head">
          <div>
            <h1 id="adminTitle">Resumen</h1>
            <p id="adminSub"></p>
          </div>
          <div id="adminHeadActions" style="display:flex;gap:8px;flex-wrap:wrap"></div>
        </div>
        <div id="adminPanel"></div>
      </div>
    </div>
  </div>`;

  const layoutEl = root.querySelector('.admin-layout');
  const panel = root.querySelector('#adminPanel');
  const titleEl = root.querySelector('#adminTitle');
  const subEl = root.querySelector('#adminSub');
  const actionsEl = root.querySelector('#adminHeadActions');
  const navLinks = [...root.querySelectorAll('[data-admin-tab]')];

  function setCounts(counts) {
    for (const [key, value] of Object.entries(counts || {})) {
      const el = root.querySelector(`[data-count="${key}"]`);
      if (el) el.textContent = value === null || value === undefined ? '' : String(value);
    }
  }

  async function refreshCounts() {
    try {
      const stats = await api('/api/admin/stats');
      if (!ctx.isCurrent()) return;
      setCounts({ productos: stats.productsTotal, pedidos: stats.ordersCount, clientes: stats.customers });
    } catch {
      /* los contadores son opcionales */
    }
  }
  const hooks = {
    refreshCounts,
    isTabActive: (tab) => activeTab === tab && ctx.isCurrent(),
    tabGeneration: () => tabGeneration,
  };

  // ── Resumen ──
  async function renderResumen() {
    const seq = ++tabSeq;
    panel.innerHTML = `<div class="loading-block"><div class="spinner"></div></div>`;
    let stats;
    try {
      stats = await api('/api/admin/stats');
    } catch (err) {
      if (!ctx.isCurrent() || seq !== tabSeq) return;
      panel.innerHTML = `<div class="empty-state"><div class="empty-ic">${icon('alert', 28)}</div><h3>No pudimos cargar las estadísticas</h3><p>${escapeHtml(err?.message || 'Inténtalo de nuevo.')}</p><div class="empty-action"><button type="button" class="btn btn-primary" id="resumenRetry">Reintentar</button></div></div>`;
      panel.querySelector('#resumenRetry')?.addEventListener('click', () => mountTab('resumen'));
      return;
    }
    if (!ctx.isCurrent() || seq !== tabSeq) return;
    setCounts({ productos: stats.productsTotal, pedidos: stats.ordersCount, clientes: stats.customers });

    const days = stats.salesByDay || [];
    const maxDay = Math.max(1, ...days.map((d) => d.total));
    const totalWeek = days.reduce((s, d) => s + d.total, 0);
    const ordersWeek = days.reduce((s, d) => s + d.orders, 0);

    panel.innerHTML = `<div class="kpi-grid">
        <div class="kpi">
          <div class="kpi-label">${icon('wallet', 15)} Ingresos totales</div>
          <div class="kpi-value">${money(stats.revenue)}</div>
          <div class="kpi-sub">Sin contar pedidos cancelados</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${icon('bag', 15)} Pedidos</div>
          <div class="kpi-value">${escapeHtml(String(stats.ordersCount || 0))}</div>
          <div class="kpi-sub">${stats.pendingOrders ? `${escapeHtml(String(stats.pendingOrders))} por atender` : 'Todo al día ✓'}</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${icon('users', 15)} Clientes</div>
          <div class="kpi-value">${stats.customers}</div>
          <div class="kpi-sub">Cuentas registradas</div>
        </div>
        <div class="kpi">
          <div class="kpi-label">${icon('box', 15)} Productos activos</div>
          <div class="kpi-value">${escapeHtml(String(stats.productsActive || 0))}</div>
          <div class="kpi-sub">de ${escapeHtml(String(stats.productsTotal || 0))} en el catálogo</div>
        </div>
      </div>

      <div class="dash-grid">
        <div class="dash-col">
          <section class="panel">
            <div class="panel-head">
              <h3>Ventas de los últimos 7 días</h3>
              <span class="panel-sub">${money(totalWeek)} · ${ordersWeek} ${ordersWeek === 1 ? 'pedido' : 'pedidos'}</span>
            </div>
            <div class="bars" role="img" aria-label="Gráfica de ventas de los últimos 7 días: ${escapeHtml(days.map((d) => `${d.label} ${money(d.total)}`).join(', '))}">
              ${days
                .map((d, i) => {
                  const isToday = i === days.length - 1;
                  const pct = d.total > 0 ? Math.max(4, Math.round((d.total / maxDay) * 100)) : 0;
                  return `<div class="bar-col" title="${escapeHtml(d.date)} · ${money(d.total)} · ${escapeHtml(String(d.orders || 0))} ${d.orders === 1 ? 'pedido' : 'pedidos'}">
                    <div class="bar-wrap"><div class="bar${isToday ? ' today' : ''}" style="height:${pct}%">${d.total > 0 ? `<span class="bar-val">${shortMoney(d.total)}</span>` : ''}</div></div>
                    <span class="bar-label${isToday ? ' today' : ''}">${escapeHtml(d.label)}</span>
                  </div>`;
                })
                .join('')}
            </div>
          </section>

          <section class="panel">
            <div class="panel-head">
              <h3>Pedidos recientes</h3>
              <a class="link" href="#/admin?tab=pedidos" data-admin-tab="pedidos">Ver todos ${icon('arrowRight', 14)}</a>
            </div>
            ${stats.recentOrders?.length
              ? `<div class="table-wrap" style="border:0;border-radius:0">
                  <table class="data-table" style="min-width:560px">
                    <thead><tr><th>Pedido</th><th>Cliente</th><th>Estado</th><th class="right">Total</th><th></th></tr></thead>
                    <tbody>
                      ${stats.recentOrders
                        .map(
                          (o) => `<tr>
                          <td><span class="strong" style="letter-spacing:.02em;white-space:nowrap">${escapeHtml(o.code)}</span><div class="t-prod-slug">${formatDateTime(o.createdAt)}</div></td>
                          <td>${escapeHtml(o.customer.name)}</td>
                          <td>${statusBadge(o.status)}</td>
                          <td class="right num strong">${money(o.total)}</td>
                          <td class="right"><a class="btn btn-ghost btn-sm" href="#/admin?tab=pedidos&order=${encodeURIComponent(o.code)}">Gestionar</a></td>
                        </tr>`
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>`
              : `<p class="mini-empty">Aún no hay pedidos registrados.</p>`}
          </section>
        </div>

        <div class="dash-col">
          <section class="panel">
            <div class="panel-head">
              <h3>Stock bajo</h3>
              <a class="link" href="#/admin?tab=productos" data-admin-tab="productos">Productos ${icon('arrowRight', 14)}</a>
            </div>
            ${stats.lowStock?.length
              ? `<div class="low-list">${stats.lowStock
                  .map(
                    (p) => `<a class="low-item" href="#/admin?tab=productos&edit=${encodeURIComponent(String(p.id))}" style="text-decoration:none;color:inherit">
                      <span class="low-thumb"><img src="${escapeHtml(p.image)}" alt="" width="42" height="42" loading="lazy"></span>
                      <span class="low-info"><span class="low-name" style="display:block">${escapeHtml(p.name)}</span><span class="low-cat">${escapeHtml(p.category.name)}</span></span>
                      <span class="stock-pill${p.stock <= 0 ? ' out' : ''}">${p.stock <= 0 ? 'Agotado' : `${escapeHtml(String(p.stock))} pzs`}</span>
                    </a>`
                  )
                  .join('')}</div>`
              : `<p class="mini-empty">Todo tu inventario tiene stock suficiente.</p>`}
          </section>

          <section class="panel">
            <div class="panel-head"><h3>Más vendidos</h3><span class="panel-sub">Histórico</span></div>
            ${stats.topProducts?.length
              ? `<div class="top-list">${stats.topProducts
                  .map(
                    (p, i) => `<div class="top-item">
                      <span class="top-rank">${i + 1}</span>
                      <span class="low-thumb"><img src="${escapeHtml(p.image)}" alt="" width="38" height="38" loading="lazy"></span>
                      <span class="low-info"><span class="low-name" style="display:block">${escapeHtml(p.name)}</span><span class="low-cat">${money(p.price)}</span></span>
                      <span class="top-sold">${escapeHtml(String(p.soldCount || 0))} vendidos</span>
                    </div>`
                  )
                  .join('')}</div>`
              : `<p class="mini-empty">Todavía no hay ventas registradas.</p>`}
          </section>
        </div>
      </div>`;
  }

  // ── Clientes ──
  async function renderClientes() {
    const seq = ++tabSeq;
    let customers = [];
    let page = 1;
    let pages = 1;
    let total = 0;
    let limit = 25;
    let query = '';
    let loading = true;
    let errorMsg = '';
    let requestSeq = 0;
    let disposed = false;
    let searchTimer = null;

    panel.innerHTML = `<div class="toolbar">
        <div class="toolbar-search">${icon('search', 17)}<input class="input" id="custSearch" type="search" placeholder="Buscar por nombre o correo…" aria-label="Buscar clientes" maxlength="80"></div>
      </div>
      <div id="custTableWrap"><div class="loading-block"><div class="spinner"></div></div></div>`;
    const wrap = panel.querySelector('#custTableWrap');
    const search = panel.querySelector('#custSearch');

    const draw = () => {
      if (loading) {
        wrap.innerHTML = `<div class="loading-block"><div class="spinner"></div></div>`;
        return;
      }
      if (errorMsg) {
        wrap.innerHTML = emptyState({
          iconName: 'alert',
          title: 'No pudimos cargar los clientes',
          text: errorMsg,
          actionHtml: '<button type="button" class="btn btn-primary" id="custRetry">Reintentar</button>',
        });
        wrap.querySelector('#custRetry')?.addEventListener('click', () => load());
        return;
      }
      if (!customers.length) {
        const hasQuery = !!query.trim();
        wrap.innerHTML = `<div class="table-wrap"><table class="data-table"><tbody><tr><td><div class="empty-state" style="border:0;padding:36px 12px;background:transparent">
          <div class="empty-ic">${icon('users', 28)}</div><h3>${hasQuery ? 'Sin resultados' : 'Aún no hay clientes'}</h3>
          <p>${hasQuery ? 'Prueba con otro nombre o correo.' : 'Las cuentas registradas aparecerán aquí.'}</p>
        </div></td></tr></tbody></table></div>`;
        return;
      }
      wrap.innerHTML = `<div class="table-wrap">
        <table class="data-table" style="min-width:820px">
          <thead><tr><th>Cliente</th><th>Rol</th><th>Teléfono</th><th>Registro</th><th class="right">Pedidos</th><th class="right">Total gastado</th><th>Último pedido</th></tr></thead>
          <tbody>
            ${customers
              .map(
                (c) => `<tr>
                <td>
                  <div class="t-customer">
                    <span class="t-avatar" aria-hidden="true">${escapeHtml(initials(c.name))}</span>
                    <div><div class="t-customer-name">${escapeHtml(c.name)}</div><div class="t-customer-sub">${escapeHtml(c.email)}</div></div>
                  </div>
                </td>
                <td>${c.role === 'admin' ? '<span class="role-pill admin" style="margin:0">Administrador</span>' : '<span class="role-pill" style="margin:0">Cliente</span>'}</td>
                <td class="num">${c.phone ? escapeHtml(c.phone) : '<span class="muted">—</span>'}</td>
                <td class="num">${formatDate(c.createdAt)}</td>
                <td class="right num">${Number(c.ordersCount || 0)}</td>
                <td class="right num strong">${money(c.totalSpent)}</td>
                <td class="num">${c.lastOrderAt ? formatDate(c.lastOrderAt) : '<span class="muted">—</span>'}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
      ${paginationHtml({ page, pages, limit, total, count: customers.length, noun: 'cuentas' })}`;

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
    };

    async function load() {
      const request = ++requestSeq;
      loading = true;
      errorMsg = '';
      draw();
      try {
        const params = new URLSearchParams({ page: String(page), limit: String(limit) });
        if (query.trim()) params.set('q', query.trim());
        const res = await api(`/api/admin/customers?${params.toString()}`);
        if (disposed || request !== requestSeq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('clientes')) return;
        customers = res.customers || [];
        page = Number(res.page) || page;
        pages = Number(res.pages) || 1;
        total = Number(res.total) || 0;
        limit = Number(res.limit) || limit;
        if (page > pages) {
          page = pages;
          return load();
        }
      } catch (err) {
        if (disposed || request !== requestSeq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('clientes')) return;
        errorMsg = err?.message || 'Inténtalo de nuevo.';
      }
      if (disposed || request !== requestSeq || !ctx.isCurrent() || !hooks.isTabActive?.('clientes')) return;
      loading = false;
      draw();
    }

    await load();
    if (disposed || !ctx.isCurrent() || !hooks.isTabActive?.('clientes')) return () => {};
    search.addEventListener('input', () => {
      query = search.value;
      page = 1;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => load(), 300);
    });

    return () => {
      disposed = true;
      clearTimeout(searchTimer);
    };
  }

  // ── Cupones ──
  async function renderCupones() {
    const seq = ++tabSeq;
    let coupons = [];
    let loading = true;
    let errorMsg = '';
    let requestSeq = 0;
    let disposed = false;

    panel.innerHTML = `<div class="toolbar">
          <button type="button" class="btn btn-primary btn-sm" id="newCouponBtn" style="margin-left:auto">${icon('plus', 16)} Nuevo cupón</button>
      </div>
      <div id="couponTableWrap"><div class="loading-block"><div class="spinner"></div></div></div>`;
    const wrap = panel.querySelector('#couponTableWrap');

    const couponStates = (coupon) => {
      const states = [];
      if (coupon.expired) states.push({ label: 'Expirada', cls: 'out' });
      if (coupon.exhausted) states.push({ label: 'Agotada', cls: 'out' });
      states.push(coupon.active ? { label: 'Activa', cls: 'ok' } : { label: 'Inactiva', cls: '' });
      return states;
    };

    const draw = () => {
      if (loading) {
        wrap.innerHTML = `<div class="loading-block"><div class="spinner"></div></div>`;
        return;
      }
      if (errorMsg) {
        wrap.innerHTML = emptyState({
          iconName: 'alert',
          title: 'No pudimos cargar los cupones',
          text: errorMsg,
          actionHtml: '<button type="button" class="btn btn-primary" id="couponRetry">Reintentar</button>',
        });
        wrap.querySelector('#couponRetry')?.addEventListener('click', () => load());
        return;
      }
      if (!coupons.length) {
        wrap.innerHTML = emptyState({
          iconName: 'wallet',
          title: 'Aún no hay cupones',
          text: 'Crea un código promocional para descuentos, envío gratis u otras promociones.',
        });
        return;
      }
      wrap.innerHTML = `<div class="table-wrap">
        <table class="data-table" style="min-width:1040px">
          <thead><tr>
            <th>Código</th><th>Tipo</th><th class="right">Valor</th><th class="right">Compra mínima</th><th>Usos</th><th>Límite por usuario</th><th>Estado</th><th class="right">Acciones</th>
          </tr></thead>
          <tbody>
            ${coupons
              .map((coupon) => {
                const states = couponStates(coupon);
                const maxUses = Number(coupon.maxUses || 0);
                const perUserLimit = Number(coupon.perUserLimit || 0);
                const value = coupon.type === 'percent'
                  ? `${escapeHtml(String(coupon.value))}%`
                  : money(coupon.value);
                return `<tr>
                  <td><div class="strong" style="letter-spacing:.04em">${escapeHtml(coupon.code)}</div>${coupon.description ? `<div class="t-prod-slug">${escapeHtml(coupon.description)}</div>` : ''}${coupon.expiresAt ? `<div class="t-prod-slug">Expira: ${formatDate(coupon.expiresAt)}</div>` : ''}</td>
                  <td>${coupon.type === 'percent' ? 'Porcentaje' : 'Monto fijo'}</td>
                  <td class="right num strong">${value}</td>
                  <td class="right num">${money(coupon.minSubtotal)}</td>
                  <td class="num">${Number(coupon.usedCount || 0)} / ${maxUses ? escapeHtml(String(maxUses)) : 'sin límite'}</td>
                  <td class="num">${perUserLimit ? escapeHtml(String(perUserLimit)) : 'sin límite'}</td>
                  <td><div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">${states.map((stateInfo) => `<span class="stock-pill ${stateInfo.cls}">${stateInfo.label}</span>`).join('')}</div></td>
                  <td>
                    <div class="t-actions">
                      <button type="button" class="btn btn-outline btn-sm" data-coupon-edit="${escapeHtml(coupon.code)}">Editar</button>
                      <button type="button" class="btn btn-outline btn-sm" data-coupon-toggle="${escapeHtml(coupon.code)}">${coupon.active ? 'Desactivar' : 'Activar'}</button>
                      <button type="button" class="btn btn-ghost btn-sm" data-coupon-delete="${escapeHtml(coupon.code)}" title="Desactivar y retirar de la tienda">Eliminar</button>
                    </div>
                  </td>
                </tr>`;
              })
              .join('')}
          </tbody>
        </table>
      </div>`;
    };

    async function load() {
      const request = ++requestSeq;
      loading = true;
      errorMsg = '';
      draw();
      try {
        const res = await api('/api/admin/coupons');
        if (disposed || request !== requestSeq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('cupones')) return;
        coupons = res.coupons || [];
      } catch (err) {
        if (disposed || request !== requestSeq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('cupones')) return;
        errorMsg = err?.message || 'Inténtalo de nuevo.';
      }
      if (disposed || request !== requestSeq || !ctx.isCurrent() || !hooks.isTabActive?.('cupones')) return;
      loading = false;
      draw();
    }

    function openCouponModal() {
      const body = `<form class="prod-form" id="couponForm" novalidate>
        <div class="form-error" id="couponError" role="alert"></div>
        <div class="form-grid">
          <div class="field">
            <label for="couponCode">Código</label>
            <input class="input" id="couponCode" maxlength="24" placeholder="EJEMPLO10" value="" autocomplete="off" autofocus>
            <span class="field-hint">3 a 24 caracteres: letras, números, guion o guion bajo.</span>
          </div>
          <div class="field">
            <label for="couponType">Tipo</label>
            <select class="select" id="couponType">
              <option value="percent">Porcentaje</option>
              <option value="fixed">Monto fijo</option>
            </select>
          </div>
          <div class="field">
            <label for="couponValue">Valor</label>
            <input class="input" id="couponValue" type="number" inputmode="decimal" min="0.01" step="0.01" placeholder="10">
            <span class="field-hint">Porcentaje o monto en USD, según el tipo.</span>
          </div>
          <div class="field">
            <label for="couponMin">Compra mínima (USD)</label>
            <input class="input" id="couponMin" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" value="0">
          </div>
          <div class="field">
            <label for="couponMaxUses">Usos máximos</label>
            <input class="input" id="couponMaxUses" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="0">
            <span class="field-hint">0 significa sin límite.</span>
          </div>
          <div class="field">
            <label for="couponPerUser">Límite por usuario</label>
            <input class="input" id="couponPerUser" type="number" inputmode="numeric" min="0" step="1" placeholder="0" value="1">
            <span class="field-hint">0 significa sin límite.</span>
          </div>
          <div class="field">
            <label for="couponExpires">Caduca el</label>
            <input class="input" id="couponExpires" type="date">
            <span class="field-hint">Déjalo vacío si el cupón no caduca.</span>
          </div>
          <div class="field span-2">
            <label for="couponDescription">Descripción</label>
            <textarea class="textarea" id="couponDescription" maxlength="200" rows="3" placeholder="Ej. Descuento de bienvenida"></textarea>
          </div>
        </div>
        <div class="modal-actions" style="margin-top:4px">
          <button type="button" class="btn btn-ghost" id="couponCancel">Cancelar</button>
          <button type="submit" class="btn btn-primary" id="couponSubmit">${icon('plus', 17)} Crear cupón</button>
        </div>
      </form>`;

      openModal({
        title: 'Nuevo cupón',
        body,
        onMount: (bodyEl, { close }) => {
          const $ = (selector) => bodyEl.querySelector(selector);
          const errorBox = $('#couponError');
          const submit = $('#couponSubmit');
          const showError = (message) => {
            errorBox.innerHTML = message ? `${icon('alert', 17)}<span>${escapeHtml(message)}</span>` : '';
          };

          $('#couponCancel').addEventListener('click', close);
          $('#couponForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            showError('');
            const code = $('#couponCode').value.trim().toUpperCase();
            const type = $('#couponType').value === 'fixed' ? 'fixed' : 'percent';
            const value = Number($('#couponValue').value);
            const minSubtotal = Number($('#couponMin').value || 0);
            const maxUses = Number($('#couponMaxUses').value || 0);
            const perUserLimit = Number($('#couponPerUser').value || 0);
            const description = $('#couponDescription').value.trim();
            const expiresAt = $('#couponExpires').value || '';

            let problem = '';
            if (!/^[A-Z0-9_-]{3,24}$/.test(code)) problem = 'El código debe tener 3 a 24 caracteres (A-Z, 0-9, guion o guion bajo).';
            else if (!Number.isFinite(value) || value <= 0) problem = 'El valor del cupón no es válido.';
            else if (type === 'percent' && value > 90) problem = 'El porcentaje no puede superar el 90 %.';
            else if (!Number.isFinite(minSubtotal) || minSubtotal < 0) problem = 'La compra mínima no es válida.';
            else if (!Number.isInteger(maxUses) || maxUses < 0) problem = 'Los usos máximos deben ser 0 o un número entero.';
            else if (!Number.isInteger(perUserLimit) || perUserLimit < 0) problem = 'El límite por usuario debe ser 0 o un número entero.';
            else if (expiresAt && Number.isNaN(Date.parse(`${expiresAt}T23:59:59`))) problem = 'La fecha de caducidad no es válida.';
            else if (expiresAt && Date.parse(`${expiresAt}T23:59:59`) < Date.now()) problem = 'La fecha de caducidad ya pasó.';
            if (problem) {
              showError(problem);
              return;
            }

            submit.disabled = true;
            submit.innerHTML = `${icon('clock', 16)} Guardando…`;
            try {
              await api('/api/admin/coupons', {
                method: 'POST',
                body: { code, type, value, minSubtotal, maxUses, perUserLimit, description, expiresAt: expiresAt || null },
              });
              if (!ctx.isCurrent() || !hooks.isTabActive?.('cupones')) return;
              close();
              toast('Cupón creado correctamente.', 'success');
              load();
            } catch (err) {
              if (!ctx.isCurrent() || !hooks.isTabActive?.('cupones')) return;
              showError(err?.message || 'No se pudo crear el cupón.');
              submit.disabled = false;
              submit.innerHTML = `${icon('plus', 17)} Crear cupón`;
            }
          });
        },
      });
    }

    function openCouponEditModal(coupon) {
      // El input type="date" solo admite YYYY-MM-DD, así que recortamos la ISO.
      const expiryInput = coupon.expiresAt ? String(coupon.expiresAt).slice(0, 10) : '';
      const body = `<form class="prod-form" id="couponEditForm" novalidate>
        <div class="form-error" id="couponEditError" role="alert"></div>
        <div class="form-grid">
          <div class="field">
            <label for="editMaxUses">Usos máximos</label>
            <input class="input" id="editMaxUses" type="number" inputmode="numeric" min="0" step="1" value="${Number(coupon.maxUses || 0)}">
            <span class="field-hint">0 significa sin límite.</span>
          </div>
          <div class="field">
            <label for="editPerUser">Límite por usuario</label>
            <input class="input" id="editPerUser" type="number" inputmode="numeric" min="0" step="1" value="${Number(coupon.perUserLimit || 0)}">
            <span class="field-hint">0 significa sin límite.</span>
          </div>
          <div class="field">
            <label for="editExpires">Caduca el</label>
            <input class="input" id="editExpires" type="date" value="${escapeHtml(expiryInput)}">
            <span class="field-hint">Déjalo vacío si el cupón no caduca.</span>
          </div>
          <div class="field">
            <label for="editActive">Estado</label>
            <select class="select" id="editActive">
              <option value="1" ${coupon.active ? 'selected' : ''}>Activo</option>
              <option value="0" ${coupon.active ? '' : 'selected'}>Inactivo</option>
            </select>
          </div>
          <div class="field span-2">
            <label for="editDescription">Descripción</label>
            <textarea class="textarea" id="editDescription" maxlength="200" rows="3" placeholder="Ej. Descuento de bienvenida">${escapeHtml(coupon.description || '')}</textarea>
          </div>
        </div>
        <div class="modal-actions" style="margin-top:4px">
          <button type="button" class="btn btn-ghost" id="couponEditCancel">Cancelar</button>
          <button type="submit" class="btn btn-primary" id="couponEditSubmit">${icon('check', 17)} Guardar cambios</button>
        </div>
      </form>`;

      openModal({
        title: `Editar ${coupon.code}`,
        body,
        onMount: (bodyEl, { close }) => {
          const $ = (selector) => bodyEl.querySelector(selector);
          const errorBox = $('#couponEditError');
          const submit = $('#couponEditSubmit');
          const showError = (message) => {
            errorBox.innerHTML = message ? `${icon('alert', 17)}<span>${escapeHtml(message)}</span>` : '';
          };

          $('#couponEditCancel').addEventListener('click', close);
          $('#couponEditForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            showError('');
            const maxUses = Number($('#editMaxUses').value || 0);
            const perUserLimit = Number($('#editPerUser').value || 0);
            const description = $('#editDescription').value.trim();
            const expiresAt = $('#editExpires').value || '';
            const active = $('#editActive').value === '1';

            let problem = '';
            if (!Number.isInteger(maxUses) || maxUses < 0) problem = 'Los usos máximos deben ser 0 o un número entero.';
            else if (!Number.isInteger(perUserLimit) || perUserLimit < 0) problem = 'El límite por usuario debe ser 0 o un número entero.';
            else if (expiresAt && Number.isNaN(Date.parse(`${expiresAt}T23:59:59`))) problem = 'La fecha de caducidad no es válida.';
            if (problem) {
              showError(problem);
              return;
            }

            submit.disabled = true;
            submit.innerHTML = `${icon('clock', 16)} Guardando…`;
            try {
              const res = await api(`/api/admin/coupons/${encodeURIComponent(coupon.code)}`, {
                method: 'PATCH',
                body: { active, maxUses, perUserLimit, description, expiresAt: expiresAt || null },
              });
              if (!ctx.isCurrent() || !hooks.isTabActive?.('cupones')) return;
              coupons = coupons.map((item) => (item.code === res.coupon.code ? res.coupon : item));
              close();
              toast('Cupón actualizado.', 'success');
              draw();
            } catch (err) {
              if (!ctx.isCurrent() || !hooks.isTabActive?.('cupones')) return;
              showError(err?.message || 'No se pudo actualizar el cupón.');
              submit.disabled = false;
              submit.innerHTML = `${icon('check', 17)} Guardar cambios`;
            }
          });
        },
      });
    }

    wrap.addEventListener('click', async (e) => {
      const edit = e.target.closest('[data-coupon-edit]');
      if (edit) {
        const target = coupons.find((item) => item.code === edit.dataset.couponEdit);
        if (target) openCouponEditModal(target);
        return;
      }
      const toggle = e.target.closest('[data-coupon-toggle]');
      const remove = e.target.closest('[data-coupon-delete]');
      const button = toggle || remove;
      if (!button) return;
      const code = button.dataset.couponToggle || button.dataset.couponDelete;
      const coupon = coupons.find((item) => item.code === code);
      if (!coupon) return;
      button.disabled = true;
      try {
        const res = await api(`/api/admin/coupons/${encodeURIComponent(code)}`, {
          method: 'PATCH',
          body: { active: remove ? false : !coupon.active },
        });
        if (!ctx.isCurrent() || !hooks.isTabActive?.('cupones')) return;
        coupons = coupons.map((item) => (item.code === res.coupon.code ? res.coupon : item));
        toast(remove ? 'Cupón desactivado y retirado de la tienda.' : res.coupon.active ? 'Cupón activado.' : 'Cupón desactivado.', 'success');
        draw();
      } catch (err) {
        if (!ctx.isCurrent() || !hooks.isTabActive?.('cupones')) return;
        toast(err?.message || 'No se pudo actualizar el cupón.', 'error');
        button.disabled = false;
      }
    });

    panel.querySelector('#newCouponBtn').addEventListener('click', openCouponModal);
    await load();
    return () => {
      disposed = true;
    };
  }

  // ── Auditoría ──
  async function renderAuditoria() {
    const seq = ++tabSeq;
    let entries = [];
    let page = 1;
    let pages = 1;
    let total = 0;
    let limit = 50;
    let loading = true;
    let errorMsg = '';
    let requestSeq = 0;
    let disposed = false;

    panel.innerHTML = `<div class="toolbar">
        <span class="panel-sub">Registro de acciones sensibles del panel.</span>
        <button type="button" class="btn btn-outline btn-sm" id="auditRefresh" style="margin-left:auto">${icon('refresh', 15)} Actualizar</button>
      </div>
      <div id="auditTableWrap"><div class="loading-block"><div class="spinner"></div></div></div>`;
    const wrap = panel.querySelector('#auditTableWrap');

    const draw = () => {
      if (loading) {
        wrap.innerHTML = `<div class="loading-block"><div class="spinner"></div></div>`;
        return;
      }
      if (errorMsg) {
        wrap.innerHTML = emptyState({
          iconName: 'alert',
          title: 'No pudimos cargar la auditoría',
          text: errorMsg,
          actionHtml: '<button type="button" class="btn btn-primary" id="auditRetry">Reintentar</button>',
        });
        wrap.querySelector('#auditRetry')?.addEventListener('click', () => load());
        return;
      }
      if (!entries.length) {
        wrap.innerHTML = emptyState({
          iconName: 'shield',
          title: 'Aún no hay acciones registradas',
          text: 'Las acciones sensibles aparecerán aquí.',
        });
        return;
      }
      wrap.innerHTML = `<div class="table-wrap">
        <table class="data-table" style="min-width:1060px">
          <thead><tr><th>Fecha</th><th>Actor</th><th>Acción</th><th>Entidad</th><th>Detalles</th><th>IP</th></tr></thead>
          <tbody>
            ${entries
              .map((entry) => `<tr>
                <td class="num">${formatDateTime(entry.createdAt)}</td>
                <td>${escapeHtml(entry.actor || 'sistema')}</td>
                <td><span class="strong">${escapeHtml(AUDIT_ACTION_LABELS[entry.action] || entry.action || 'Acción desconocida')}</span></td>
                <td>${escapeHtml(entry.entity || '—')}</td>
                <td>${escapeHtml(entry.details || '—')}</td>
                <td class="num">${escapeHtml(entry.ip || '—')}</td>
              </tr>`)
              .join('')}
          </tbody>
        </table>
      </div>
      ${paginationHtml({ page, pages, limit, total, count: entries.length, noun: 'acciones' })}`;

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
        limit = Number(e.target.value) || 50;
        page = 1;
        load();
      });
    };

    async function load() {
      const request = ++requestSeq;
      loading = true;
      errorMsg = '';
      draw();
      try {
        const params = new URLSearchParams({ page: String(page), limit: String(limit) });
        const res = await api(`/api/admin/audit?${params.toString()}`);
        if (disposed || request !== requestSeq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('auditoria')) return;
        entries = res.entries || [];
        page = Number(res.page) || page;
        pages = Number(res.pages) || 1;
        total = Number(res.total) || 0;
        limit = Number(res.limit) || limit;
        if (page > pages) {
          page = pages;
          return load();
        }
      } catch (err) {
        if (disposed || request !== requestSeq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('auditoria')) return;
        errorMsg = err?.message || 'Inténtalo de nuevo.';
      }
      if (disposed || request !== requestSeq || !ctx.isCurrent() || !hooks.isTabActive?.('auditoria')) return;
      loading = false;
      draw();
    }

    panel.querySelector('#auditRefresh').addEventListener('click', () => load());
    await load();
    return () => {
      disposed = true;
    };
  }

  // ── Respaldos ──
  async function renderRespaldos() {
    const seq = ++tabSeq;
    let backups = [];
    let keep = 0;
    let intervalHours = 0;
    let autoBackup = false;
    let loading = true;
    let errorMsg = '';
    let requestSeq = 0;
    let disposed = false;
    let creating = false;

    panel.innerHTML = `<div class="toolbar">
        <span class="panel-sub">Copias de seguridad de la base de datos.</span>
        <button type="button" class="btn btn-primary btn-sm" id="createBackupBtn" style="margin-left:auto">${icon('plus', 16)} Crear respaldo ahora</button>
      </div>
      <div id="backupTableWrap"><div class="loading-block"><div class="spinner"></div></div></div>`;
    const wrap = panel.querySelector('#backupTableWrap');
    const createBtn = panel.querySelector('#createBackupBtn');

    const draw = () => {
      if (loading) {
        wrap.innerHTML = `<div class="loading-block"><div class="spinner"></div></div>`;
        return;
      }
      if (errorMsg) {
        wrap.innerHTML = emptyState({
          iconName: 'alert',
          title: 'No pudimos cargar los respaldos',
          text: errorMsg,
          actionHtml: '<button type="button" class="btn btn-primary" id="backupRetry">Reintentar</button>',
        });
        wrap.querySelector('#backupRetry')?.addEventListener('click', () => load());
        return;
      }
      const keepNotice = `<section class="panel" style="padding:16px 18px;margin-bottom:14px">
          <div class="panel-head" style="margin:0">
            <div><h3>Copias disponibles</h3><span class="panel-sub">Se conservan las últimas ${Number(keep) || 0} copias.</span></div>
            ${autoBackup ? `<span class="panel-sub">Respaldo automático cada ${Number(intervalHours) || 0} h</span>` : ''}
          </div>
        </section>`;
      if (!backups.length) {
        wrap.innerHTML = `${keepNotice}${emptyState({
          iconName: 'box',
          title: 'Aún no hay respaldos',
          text: 'Crea el primer respaldo para proteger los datos de la tienda.',
        })}`;
        return;
      }
      wrap.innerHTML = `${keepNotice}
        <div class="table-wrap">
          <table class="data-table" style="min-width:720px">
            <thead><tr><th>Nombre</th><th>Fecha</th><th class="right">Tamaño</th><th class="right">Acciones</th></tr></thead>
            <tbody>
              ${backups
                .map((backup) => `<tr>
                  <td><span class="strong" style="letter-spacing:.02em">${escapeHtml(backup.name)}</span></td>
                  <td class="num">${formatDateTime(backup.createdAt)}</td>
                  <td class="right num">${formatBytes(backup.size)}</td>
                  <td><div class="t-actions"><button type="button" class="btn btn-outline btn-sm" data-backup-download="${escapeHtml(backup.name)}">${icon('external', 15)} Descargar</button></div></td>
                </tr>`)
                .join('')}
            </tbody>
          </table>
        </div>`;
    };

    async function load() {
      const request = ++requestSeq;
      loading = true;
      errorMsg = '';
      draw();
      try {
        const res = await api('/api/admin/backups');
        if (disposed || request !== requestSeq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('respaldos')) return;
        backups = res.backups || [];
        keep = Number(res.keep) || 0;
        intervalHours = Number(res.intervalHours) || 0;
        autoBackup = !!res.autoBackup;
      } catch (err) {
        if (disposed || request !== requestSeq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('respaldos')) return;
        errorMsg = err?.message || 'Inténtalo de nuevo.';
      }
      if (disposed || request !== requestSeq || !ctx.isCurrent() || !hooks.isTabActive?.('respaldos')) return;
      loading = false;
      draw();
    }

    createBtn.addEventListener('click', async () => {
      if (creating) return;
      creating = true;
      createBtn.disabled = true;
      createBtn.innerHTML = `${icon('clock', 16)} Creando…`;
      try {
        const res = await api('/api/admin/backups', { method: 'POST' });
        if (!ctx.isCurrent() || !hooks.isTabActive?.('respaldos')) return;
        if (Array.isArray(res.backups)) backups = res.backups;
        toast('Respaldo creado correctamente.', 'success');
        draw();
      } catch (err) {
        if (!ctx.isCurrent() || !hooks.isTabActive?.('respaldos')) return;
        toast(err?.message || 'No se pudo crear el respaldo.', 'error');
      } finally {
        creating = false;
        createBtn.disabled = false;
        createBtn.innerHTML = `${icon('plus', 16)} Crear respaldo ahora`;
      }
    });

    wrap.addEventListener('click', (e) => {
      const button = e.target.closest('[data-backup-download]');
      if (!button) return;
      const name = button.dataset.backupDownload;
      if (!name) return;
      window.location.href = `/api/admin/backups/${encodeURIComponent(name)}`;
    });

    await load();
    return () => {
      disposed = true;
    };
  }

  // ── Integraciones (pagos y correo) ──
  const PAYMENT_MODE_LABELS = {
    stripe: 'Stripe Checkout',
    gateway: 'Pasarela con webhook',
    simulated: 'Simulado (solo desarrollo)',
    disabled: 'Sin pasarela',
  };
  const EMAIL_STATUS_META = {
    enviado: ['Enviado', 'ok'],
    simulado: ['Simulado', 'warn'],
    error: ['Error', 'bad'],
  };
  const EMAIL_KIND_LABELS = {
    verificacion: 'Verificación de correo',
    reset_password: 'Restablecer contraseña',
    password_cambiado: 'Contraseña cambiada',
    bienvenida: 'Bienvenida',
    boletin: 'Boletín',
    pedido_confirmacion: 'Confirmación de pedido',
    pago_confirmado: 'Pago confirmado',
    pedido_preparando: 'Pedido en preparación',
    pedido_enviado: 'Pedido enviado',
    pedido_entregado: 'Pedido entregado',
    pedido_cancelado: 'Pedido cancelado',
    admin_pedido: 'Aviso interno: nuevo pedido',
    admin_pago: 'Aviso interno: pago confirmado',
    prueba: 'Correo de prueba',
  };

  async function renderIntegraciones() {
    const seq = ++tabSeq;
    let info = null;
    let loading = true;
    let errorMsg = '';
    let requestSeq = 0;
    let disposed = false;
    let testing = false;
    let searchTimer = null;
    const emailState = {
      rows: [],
      stats: null,
      page: 1,
      pages: 1,
      total: 0,
      limit: 25,
      status: '',
      q: '',
      loading: false,
      error: '',
      seq: 0,
    };

    panel.innerHTML = `<div class="toolbar">
        <span class="panel-sub">Pasarela de pago, correo transaccional, webhook y registro de envíos.</span>
        <button type="button" class="btn btn-outline btn-sm" id="intRefresh" style="margin-left:auto">${icon('refresh', 15)} Actualizar</button>
      </div>
      <div id="intBody"><div class="loading-block"><div class="spinner"></div></div></div>`;
    const body = panel.querySelector('#intBody');

    const tag = (text, tone = 'info') => `<span class="int-tag ${tone}">${escapeHtml(text)}</span>`;
    const row = (label, value) =>
      `<div class="int-row"><span class="int-row-label">${escapeHtml(label)}</span><span class="int-row-value">${value}</span></div>`;
    const statCell = (key, label) =>
      `<div class="int-stat"><strong data-int-stat="${key}">${escapeHtml(String(emailState.stats?.[key] ?? 0))}</strong><span>${escapeHtml(label)}</span></div>`;

    function drawEmails() {
      const host = body.querySelector('#intEmailLogWrap');
      if (!host) return;
      const es = emailState;
      const active = document.activeElement;
      const wasSearch = !!active && active.id === 'intEmailSearch';
      const caret = wasSearch ? active.selectionStart : null;

      const filters = `<div class="toolbar" style="margin-bottom:12px">
          <div class="toolbar-search">${icon('search', 16)}<input class="input" id="intEmailSearch" type="search" placeholder="Buscar destinatario, asunto o tipo…" maxlength="120" value="${escapeHtml(es.q)}" aria-label="Buscar correos" autocomplete="off"></div>
          <select class="select" id="intEmailStatus" aria-label="Filtrar por estado" style="width:auto;min-width:160px;height:42px">
            <option value="">Todos los estados</option>
            ${[['enviado', 'Enviados'], ['simulado', 'Simulados'], ['error', 'Con error']]
              .map(([value, label]) => `<option value="${value}" ${es.status === value ? 'selected' : ''}>${label}</option>`)
              .join('')}
          </select>
          <button type="button" class="btn btn-outline btn-sm" id="intEmailsRefresh">${icon('refresh', 15)} Recargar</button>
        </div>`;

      let content = '';
      if (es.error) {
        content = emptyState({
          iconName: 'alert',
          title: 'No pudimos cargar el registro de correos',
          text: es.error,
          actionHtml: '<button type="button" class="btn btn-primary" id="intEmailsRetry">Reintentar</button>',
        });
      } else if (es.loading && !es.rows.length) {
        content = `<div class="loading-block"><div class="spinner"></div></div>`;
      } else if (!es.rows.length) {
        content = emptyState({
          iconName: 'mail',
          title: es.q || es.status ? 'Sin resultados para estos filtros' : 'Aún no hay correos registrados',
          text: es.q || es.status
            ? 'Prueba con otro término de búsqueda o cambia el filtro de estado.'
            : 'Los correos de la tienda (verificación, pedidos, avisos) aparecerán aquí en cuanto se envíen.',
        });
      } else {
        const rowsHtml = es.rows
          .map((em) => {
            const [statusLabel, tone] = EMAIL_STATUS_META[em.status] || [em.status || '—', 'info'];
            const detail = em.error
              ? em.error
              : em.provider
                ? `${em.provider}${em.providerId ? ` · ${em.providerId}` : ''}`
                : '—';
            return `<tr>
              <td class="num" style="white-space:nowrap">${formatDateTime(em.createdAt)}</td>
              <td>${escapeHtml(em.recipient)}</td>
              <td><span class="strong">${escapeHtml(EMAIL_KIND_LABELS[em.kind] || em.kind || '—')}</span></td>
              <td>${escapeHtml(em.subject)}</td>
              <td>${tag(statusLabel, tone)}</td>
              <td style="max-width:260px;overflow-wrap:anywhere">${escapeHtml(detail)}</td>
            </tr>`;
          })
          .join('');
        content = `<div class="table-wrap">
            <table class="data-table" style="min-width:920px">
              <thead><tr><th>Fecha</th><th>Destinatario</th><th>Tipo</th><th>Asunto</th><th>Estado</th><th>Detalle</th></tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
          ${paginationHtml({ page: es.page, pages: es.pages, limit: es.limit, total: es.total, count: es.rows.length, noun: 'correos' })}`;
      }

      host.innerHTML = `${filters}${content}`;
      if (wasSearch) {
        const input = host.querySelector('#intEmailSearch');
        if (input) {
          input.focus();
          if (caret !== null) {
            try {
              input.setSelectionRange(caret, caret);
            } catch {
              /* el tipo search no admite selección en algunos navegadores */
            }
          }
        }
      }
    }

    async function loadEmails() {
      const request = ++emailState.seq;
      emailState.error = '';
      emailState.loading = true;
      drawEmails();
      try {
        const params = new URLSearchParams({ page: String(emailState.page), limit: String(emailState.limit) });
        if (emailState.status) params.set('status', emailState.status);
        if (emailState.q) params.set('q', emailState.q);
        const res = await api(`/api/admin/emails?${params.toString()}`);
        if (disposed || request !== emailState.seq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('integraciones')) return;
        emailState.rows = res.emails || [];
        emailState.stats = res.stats || emailState.stats;
        emailState.page = Number(res.page) || emailState.page;
        emailState.pages = Number(res.pages) || 1;
        emailState.total = Number(res.total) || 0;
        emailState.limit = Number(res.limit) || emailState.limit;
        if (emailState.page > emailState.pages) {
          emailState.page = emailState.pages;
          return loadEmails();
        }
        if (info?.mail) info.mail.stats = emailState.stats || info.mail.stats;
        body.querySelectorAll('[data-int-stat]').forEach((el) => {
          el.textContent = String(emailState.stats?.[el.dataset.intStat] ?? 0);
        });
      } catch (err) {
        if (disposed || request !== emailState.seq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('integraciones')) return;
        emailState.error = err?.message || 'Inténtalo de nuevo.';
      }
      if (disposed || request !== emailState.seq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('integraciones')) return;
      emailState.loading = false;
      drawEmails();
    }

    function draw() {
      if (loading) {
        body.innerHTML = `<div class="loading-block"><div class="spinner"></div></div>`;
        return;
      }
      if (errorMsg || !info) {
        body.innerHTML = emptyState({
          iconName: 'alert',
          title: 'No pudimos cargar las integraciones',
          text: errorMsg || 'Inténtalo de nuevo.',
          actionHtml: '<button type="button" class="btn btn-primary" id="intRetry">Reintentar</button>',
        });
        body.querySelector('#intRetry')?.addEventListener('click', () => load());
        return;
      }

      const p = info.payments || {};
      const m = info.mail || {};
      const b = info.bankTransfer || {};
      const payLabel = PAYMENT_MODE_LABELS[p.mode] || p.mode || 'Desconocido';
      const payTone = p.mode === 'stripe' || p.mode === 'gateway' ? 'ok' : p.mode === 'simulated' ? 'warn' : 'bad';
      let cardCopy = 'Desactivado';
      if (p.mode === 'stripe') cardCopy = 'Activo · pago alojado en Stripe';
      else if (p.mode === 'gateway') cardCopy = 'Activo · formulario de la tienda';
      else if (p.mode === 'simulated') cardCopy = 'Simulado (solo desarrollo)';
      const mailLabel = m.simulated ? 'Simulado (consola)' : m.provider || 'Resend';
      const events = (info.recentPayments || [])
        .map(
          (ev) => `<tr>
            <td class="num" style="white-space:nowrap">${formatDateTime(ev.createdAt)}</td>
            <td><span class="strong">${escapeHtml(AUDIT_ACTION_LABELS[ev.action] || ev.action || 'Evento')}</span></td>
            <td>${escapeHtml(ev.entity || '—')}</td>
            <td>${escapeHtml(ev.details || '—')}</td>
            <td class="num">${escapeHtml(ev.ip || '—')}</td>
          </tr>`
        )
        .join('');

      body.innerHTML = `<div class="int-grid">
          <section class="panel">
            <div class="panel-head">
              <h3>${icon('card', 17)} Pagos con tarjeta</h3>
              ${tag(payLabel, payTone)}
            </div>
            <div class="int-rows">
              ${row('Modo efectivo', escapeHtml(payLabel))}
              ${row('Cobro con tarjeta', escapeHtml(cardCopy))}
              ${row('Proveedor', p.provider ? `<code>${escapeHtml(p.provider)}</code>` : '—')}
              ${row('Pedidos pendientes de pago', escapeHtml(String(p.pendingPayments ?? 0)))}
              ${row('Pagos confirmados (24 h)', escapeHtml(String(p.paidLast24h ?? 0)))}
            </div>
            ${p.mode === 'stripe'
              ? `<div style="margin-top:14px">
                  <div class="kpi-label" style="margin-bottom:6px">${icon('sliders', 14)} Eventos del webhook de Stripe</div>
                  <div class="int-events">${(p.stripeEvents || []).map((ev) => `<span class="int-event">${escapeHtml(ev)}</span>`).join('')}</div>
                </div>
                <div class="int-note ok">
                  <strong>Stripe Checkout activo.</strong> El cliente paga en la página segura de Stripe y el pedido solo se marca como pagado cuando llega el webhook firmado. Tolerancia de firma: ${escapeHtml(String(p.stripeToleranceSeconds ?? 300))} s · Vigencia de la sesión: ${escapeHtml(String(p.stripeSessionMinutes ?? 60))} min.
                </div>`
              : ''}
            ${p.configured
              ? `<div style="margin-top:14px">
                  <div class="kpi-label" style="margin-bottom:6px">${icon('external', 14)} URL del webhook de pagos</div>
                  <div class="int-copy-row">
                    <code class="int-code" id="intWebhookUrl">${escapeHtml(p.webhookUrl || '')}</code>
                    <button type="button" class="btn btn-outline btn-sm" id="intCopyWebhook">${icon('copy', 15)} Copiar</button>
                  </div>
                  <p class="panel-sub" style="font-size:12px;margin:0">Método POST. ${p.mode === 'stripe' ? 'Configúrala en Stripe → Desarrolladores → Webhooks.' : 'Tus pagos deben notificar a esta URL con la firma HMAC.'}</p>
                </div>`
              : ''}
            ${p.stripePartial
              ? `<div class="int-note warn" style="margin-top:12px"><strong>Configuración de Stripe incompleta.</strong> Define <code>STRIPE_SECRET_KEY</code> y <code>STRIPE_WEBHOOK_SECRET</code> y reinicia el servidor para activar Stripe Checkout. Mientras falte una de las dos claves, los cobros con tarjeta no usan Stripe.</div>`
              : ''}
            ${p.mode === 'stripe' && p.genericConfigured
              ? `<div class="int-note warn" style="margin-top:12px"><strong>Stripe y pasarela genérica activos a la vez.</strong> Stripe tiene prioridad para los cobros con tarjeta; el webhook también acepta notificaciones firmadas con <code>PAYMENT_WEBHOOK_SECRET</code>.</div>`
              : ''}
            ${p.mode === 'gateway'
              ? `<div class="int-note ok"><strong>Pasarela «${escapeHtml(p.genericProvider || 'genérica')}» activa.</strong> Los pedidos con tarjeta quedan pendientes de pago hasta que el webhook firmado (HMAC-SHA256) confirme el cargo.</div>`
              : ''}
            ${p.mode === 'simulated'
              ? `<div class="int-note warn"><strong>Pagos simulados (solo desarrollo).</strong> Los cobros con tarjeta se aprueban al instante sin pasarela. En producción el cobro con tarjeta quedará desactivado mientras no configures Stripe.</div>`
              : ''}
            ${p.mode === 'disabled'
              ? `<div class="int-note bad"><strong>Sin pasarela de pago configurada.</strong> El cobro con tarjeta está desactivado; los clientes solo pueden pagar contra entrega o por transferencia. Define <code>STRIPE_SECRET_KEY</code> y <code>STRIPE_WEBHOOK_SECRET</code> (o <code>PAYMENT_WEBHOOK_SECRET</code> con una pasarela propia) y reinicia el servidor.</div>`
              : ''}
          </section>

          <section class="panel">
            <div class="panel-head">
              <h3>${icon('mail', 17)} Correo transaccional</h3>
              ${tag(mailLabel, m.enabled ? 'ok' : 'warn')}
            </div>
            <div class="int-rows">
              ${row('Proveedor', escapeHtml(m.provider || '—'))}
              ${row('Remitente', escapeHtml(m.from || '—'))}
              ${row('Responder a', escapeHtml(m.replyTo || '—'))}
              ${row('Avisos internos de pedidos', m.notifyEmail ? escapeHtml(m.notifyEmail) : 'Desactivados')}
              ${row('Verificación de correo obligatoria', m.requireVerification ? 'Sí' : 'No')}
              ${row('Tiempo límite por envío', `${escapeHtml(String(m.timeoutMs ?? 8000))} ms`)}
            </div>
            <div class="int-stats" aria-label="Resumen de correos">
              ${statCell('total', 'Registrados')}
              ${statCell('sent', 'Enviados')}
              ${statCell('simulated', 'Simulados')}
              ${statCell('errors', 'Con error')}
            </div>
            <form class="int-form" id="intTestForm" novalidate>
              <div class="field">
                <label for="intTestTo">Enviar correo de prueba a</label>
                <input class="input" id="intTestTo" name="to" type="email" autocomplete="off" maxlength="254" placeholder="tu@correo.com" required>
              </div>
              <button type="submit" class="btn btn-primary" id="intTestBtn">${icon('mail', 16)} Enviar correo de prueba</button>
            </form>
            <p class="panel-sub" style="font-size:12px;margin:8px 0 0">${
              m.simulated
                ? 'Sin <code>RESEND_API_KEY</code> el correo se simula: queda en el registro y en la consola del servidor, no sale a Internet.'
                : 'Se envía una plantilla de prueba real a la dirección indicada. Máximo 5 envíos cada 10 minutos.'
            }</p>
          </section>
        </div>

        <div class="int-grid" style="margin-top:16px">
          <section class="panel">
            <div class="panel-head">
              <h3>${icon('wallet', 17)} Transferencias bancarias</h3>
              <span class="panel-sub">Datos visibles en el pedido y en el correo</span>
            </div>
            <div class="int-rows">
              ${row('Banco', escapeHtml(b.bank || '—'))}
              ${row('Titular', escapeHtml(b.holder || '—'))}
              ${row('Cuenta', escapeHtml(b.account || '—'))}
              ${row('CLABE / IBAN', escapeHtml(b.clabe || '—'))}
            </div>
            <div class="int-note">Estos datos se muestran al cliente cuando elige transferencia y se incluyen en el correo de confirmación. Puedes cambiarlos con <code>BANK_NAME</code>, <code>BANK_HOLDER</code>, <code>BANK_ACCOUNT</code> y <code>BANK_CLABE</code>.</div>
          </section>

          <section class="panel">
            <div class="panel-head">
              <h3>${icon('shield', 17)} Últimos eventos de pago</h3>
              <span class="panel-sub">Webhooks y sesiones de pago</span>
            </div>
            ${
              events
                ? `<div class="table-wrap" style="margin-top:4px">
                    <table class="data-table" style="min-width:640px">
                      <thead><tr><th>Fecha</th><th>Evento</th><th>Entidad</th><th>Detalles</th><th>IP</th></tr></thead>
                      <tbody>${events}</tbody>
                    </table>
                  </div>`
                : `<p class="mini-empty">Aún no hay eventos de pago registrados. Las sesiones de pago y los webhooks recibidos aparecerán aquí.</p>`
            }
          </section>
        </div>

        <section class="panel" style="margin-top:16px">
          <div class="panel-head">
            <h3>${icon('mail', 17)} Registro de correos</h3>
            <span class="panel-sub">Se conservan los últimos 500 envíos</span>
          </div>
          <div id="intEmailLogWrap"><div class="loading-block"><div class="spinner"></div></div></div>
        </section>`;

      // URL del webhook: copiar al portapapeles.
      body.querySelector('#intCopyWebhook')?.addEventListener('click', async () => {
        const url = info?.payments?.webhookUrl || '';
        if (!url) return;
        try {
          await navigator.clipboard.writeText(url);
          toast('URL del webhook copiada.', 'success', { duration: 2200 });
        } catch {
          toast('No se pudo copiar. Selecciona la URL manualmente.', 'info');
        }
      });

      // Correo de prueba.
      const testForm = body.querySelector('#intTestForm');
      testForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (testing) return;
        const input = testForm.querySelector('#intTestTo');
        const btn = testForm.querySelector('#intTestBtn');
        const to = String(input?.value || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) {
          toast('Escribe un correo de destino válido.', 'error');
          input?.focus();
          return;
        }
        testing = true;
        if (btn) {
          btn.disabled = true;
          btn.innerHTML = `${icon('clock', 16)} Enviando…`;
        }
        try {
          const res = await api('/api/admin/integrations/test-email', { method: 'POST', body: { to } });
          if (!ctx.isCurrent() || !hooks.isTabActive?.('integraciones')) return;
          toast(res.message || 'Correo de prueba procesado.', res.simulated ? 'info' : 'success');
          if (input) input.value = '';
          emailState.page = 1;
          emailState.rows = [];
          loadEmails();
        } catch (err) {
          if (!ctx.isCurrent() || !hooks.isTabActive?.('integraciones')) return;
          toast(err?.message || 'No se pudo enviar el correo de prueba.', 'error');
        } finally {
          testing = false;
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = `${icon('mail', 16)} Enviar correo de prueba`;
          }
        }
      });

      // Registro de correos: filtros, búsqueda y paginación (delegación sobre el contenedor fijo).
      const emailWrap = body.querySelector('#intEmailLogWrap');
      emailWrap.addEventListener('click', (e) => {
        const target = e.target.closest('button');
        if (!target) return;
        if (target.id === 'intEmailsRefresh') {
          emailState.rows = [];
          loadEmails();
          return;
        }
        if (target.id === 'intEmailsRetry') {
          loadEmails();
          return;
        }
        const action = target.dataset.pageAction;
        if (action === 'prev' && emailState.page > 1) {
          emailState.page -= 1;
          loadEmails();
        } else if (action === 'next' && emailState.page < emailState.pages) {
          emailState.page += 1;
          loadEmails();
        }
      });
      emailWrap.addEventListener('change', (e) => {
        if (e.target.id === 'intEmailStatus') {
          emailState.status = e.target.value;
          emailState.page = 1;
          loadEmails();
          return;
        }
        if (e.target.matches?.('[data-page-limit]')) {
          emailState.limit = Number(e.target.value) || 25;
          emailState.page = 1;
          loadEmails();
        }
      });
      emailWrap.addEventListener('input', (e) => {
        if (e.target.id !== 'intEmailSearch') return;
        const value = e.target.value;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          if (disposed) return;
          emailState.q = value.trim().slice(0, 120);
          emailState.page = 1;
          loadEmails();
        }, 350);
      });
    }

    async function load() {
      const request = ++requestSeq;
      loading = true;
      errorMsg = '';
      draw();
      try {
        const res = await api('/api/admin/integrations');
        if (disposed || request !== requestSeq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('integraciones')) return;
        info = res;
      } catch (err) {
        if (disposed || request !== requestSeq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('integraciones')) return;
        errorMsg = err?.message || 'Inténtalo de nuevo.';
      }
      if (disposed || request !== requestSeq || !ctx.isCurrent() || seq !== tabSeq || !hooks.isTabActive?.('integraciones')) return;
      loading = false;
      draw();
      if (info) loadEmails();
    }

    panel.querySelector('#intRefresh').addEventListener('click', () => {
      emailState.rows = [];
      load();
    });

    await load();
    return () => {
      disposed = true;
      clearTimeout(searchTimer);
    };
  }

  // ── Cambio de pestaña ──
  async function mountTab(tab, { deep = false } = {}) {
    tabGeneration += 1;
    if (tabCleanup) {
      try {
        tabCleanup();
      } catch {
        /* ignorar */
      }
      tabCleanup = null;
    }
    activeTab = tab;
    const t = TABS.find((x) => x.id === tab) || TABS[0];
    navLinks.forEach((a) => {
      const on = a.dataset.adminTab === tab;
      a.classList.toggle('active', on);
      if (a.closest('.admin-nav')) {
        if (on) a.setAttribute('aria-current', 'page');
        else a.removeAttribute('aria-current');
      }
    });
    titleEl.textContent = t.label;
    subEl.textContent = t.sub;

    actionsEl.innerHTML =
      tab === 'resumen'
        ? `<button type="button" class="btn btn-outline btn-sm" id="resumenRefresh">${icon('refresh', 15)} Actualizar</button>`
        : '';
    root.querySelector('#resumenRefresh')?.addEventListener('click', () => mountTab('resumen'));

    if (tab === 'resumen') {
      await renderResumen();
    } else if (tab === 'productos') {
      const ctrl = await mountProductsTab(panel, ctx, hooks);
      if (ctx.isCurrent() && activeTab === 'productos') {
        tabCleanup = typeof ctrl === 'function' ? ctrl : ctrl?.cleanup || null;
        if (deep && deepProduct) ctrl?.openProductById?.(Number(deepProduct));
      }
    } else if (tab === 'pedidos') {
      const ctrl = await mountOrdersTab(panel, ctx, hooks);
      if (ctx.isCurrent() && activeTab === 'pedidos') {
        tabCleanup = typeof ctrl === 'function' ? ctrl : ctrl?.cleanup || null;
        if (deep && deepOrder) ctrl?.openOrderByCode?.(deepOrder);
      }
    } else if (tab === 'clientes') {
      const ctrl = await renderClientes();
      if (ctx.isCurrent() && activeTab === 'clientes') {
        tabCleanup = typeof ctrl === 'function' ? ctrl : ctrl?.cleanup || null;
      }
    } else if (tab === 'cupones') {
      const ctrl = await renderCupones();
      if (ctx.isCurrent() && activeTab === 'cupones') {
        tabCleanup = typeof ctrl === 'function' ? ctrl : ctrl?.cleanup || null;
      }
    } else if (tab === 'integraciones') {
      const ctrl = await renderIntegraciones();
      if (ctx.isCurrent() && activeTab === 'integraciones') {
        tabCleanup = typeof ctrl === 'function' ? ctrl : ctrl?.cleanup || null;
      }
    } else if (tab === 'auditoria') {
      const ctrl = await renderAuditoria();
      if (ctx.isCurrent() && activeTab === 'auditoria') {
        tabCleanup = typeof ctrl === 'function' ? ctrl : ctrl?.cleanup || null;
      }
    } else if (tab === 'respaldos') {
      const ctrl = await renderRespaldos();
      if (ctx.isCurrent() && activeTab === 'respaldos') {
        tabCleanup = typeof ctrl === 'function' ? ctrl : ctrl?.cleanup || null;
      }
    }
  }

  // Navegación interna entre pestañas (sin recargar la vista)
  layoutEl.addEventListener('click', (e) => {
    const link = e.target.closest('[data-admin-tab]');
    if (!link) return;
    if (link.closest('.dash-grid') || link.closest('.low-list')) return; // enlaces con parámetros extra (enlace directo)
    e.preventDefault();
    const tab = link.dataset.adminTab;
    if (!TABS.some((t) => t.id === tab)) return;
    const target = tab === 'resumen' ? '#/admin' : `#/admin?tab=${tab}`;
    history.replaceState(null, '', target);
    mountTab(tab);
  });

  layoutEl.querySelector('#adminLogout')?.addEventListener('click', async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      /* cerramos sesión local igualmente */
    }
    setUser(null);
    clearPrivateData();
    toast('Cerraste sesión.', 'info');
    ctx.navigate('#/');
  });

  if (!countsLoaded) {
    countsLoaded = true;
    refreshCounts();
  }

  await mountTab(activeTab, { deep: true });

  return () => {
    tabSeq++;
    if (tabCleanup) {
      try {
        tabCleanup();
      } catch {
        /* ignorar */
      }
    }
  };
}
