// Vista de cuenta del cliente: pedidos y favoritos.
import { api } from '../api.js';
import { state, setUser, on, clearPrivateData } from '../store.js';
import { icon } from '../icons.js';
import {
  money, escapeHtml, formatDate, formatDateTime, breadcrumbs, toast, emptyState, initials,
  statusBadge, paymentBadge,
} from '../ui.js';
import { mountFavorites } from './favorites.js';

export function authGateHtml(message = 'Inicia sesión para ver tu cuenta, tus pedidos y tus favoritos.', next = '/cuenta') {
  return `<div class="container">
    <div class="page-wrap" style="max-width:620px;margin:0 auto">
      <div class="empty-state" style="background:#fff;border-style:solid">
        <div class="empty-ic">${icon('user', 30)}</div>
        <h3>Necesitas iniciar sesión</h3>
        <p>${escapeHtml(message)}</p>
        <div class="empty-action">
          <a class="btn btn-primary btn-lg" href="#/acceso?next=${encodeURIComponent(next)}">${icon('user', 17)} Iniciar sesión</a>
          ${next === '/cuenta' ? `<a class="btn btn-outline btn-lg" href="#/acceso?tab=registro&next=${encodeURIComponent(next)}">Crear cuenta</a>` : ''}
        </div>
      </div>
    </div>
  </div>`;
}

export async function renderAccount(root, ctx) {
  if (!state.user) {
    ctx.setTitle('Mi cuenta');
    root.innerHTML = authGateHtml();
    return;
  }
  const user = state.user;
  let activeTab = ctx.query.get('tab') === 'favoritos' ? 'favoritos' : ctx.query.get('tab') === 'seguridad' ? 'seguridad' : 'pedidos';
  let orders = [];
  let loaded = false;
  let favCleanup = null;

  ctx.setTitle('Mi cuenta');
  root.innerHTML = `<div class="container">
    <div class="account-page">
      ${breadcrumbs([{ label: 'Inicio', href: '#/' }, { label: 'Mi cuenta' }])}
      <div class="account-head" style="margin-top:14px">
        <div class="avatar-lg" aria-hidden="true">${escapeHtml(initials(user.name))}</div>
        <div class="account-info">
          <h1>${escapeHtml(user.name)} ${user.role === 'admin' ? '<span class="role-pill admin">Administrador</span>' : '<span class="role-pill">Cliente</span>'}</h1>
          <p>${escapeHtml(user.email)}${user.phone ? ` · ${escapeHtml(user.phone)}` : ''} · Miembro desde ${formatDate(user.createdAt)}</p>
        </div>
        <div class="account-head-actions">
          ${user.role === 'admin' ? `<a class="btn btn-dark btn-sm" href="#/admin">${icon('dashboard', 15)} Panel admin</a>` : ''}
          <button type="button" class="btn btn-outline btn-sm" id="accountLogout">${icon('logout', 15)} Cerrar sesión</button>
        </div>
      </div>

      <div class="kpi-grid account-stats" id="accountStats" style="margin-top:14px">
        <div class="kpi"><div class="kpi-label">${icon('box', 15)} Pedidos realizados</div><div class="kpi-value" id="statOrders">…</div></div>
        <div class="kpi"><div class="kpi-label">${icon('wallet', 15)} Total comprado</div><div class="kpi-value" id="statSpent">…</div></div>
        <div class="kpi"><div class="kpi-label">${icon('heart', 15)} Favoritos guardados</div><div class="kpi-value" id="statWish">${state.wishlist.length}</div></div>
      </div>

      <div class="tabs" role="tablist" aria-label="Secciones de mi cuenta">
        <button type="button" class="tab-btn-plain" role="tab" data-account-tab="pedidos">${icon('box', 16)} Mis pedidos <span class="count-tag" id="ordersCountTag">…</span></button>
        <button type="button" class="tab-btn-plain" role="tab" data-account-tab="favoritos">${icon('heart', 16)} Mis favoritos <span class="count-tag" id="wishCountTag">${state.wishlist.length}</span></button>
        <button type="button" class="tab-btn-plain" role="tab" data-account-tab="seguridad">${icon('shield', 16)} Seguridad</button>
      </div>

      <div id="accountPanel"></div>
    </div>
  </div>`;

  const panel = root.querySelector('#accountPanel');
  const statOrders = root.querySelector('#statOrders');
  const statSpent = root.querySelector('#statSpent');
  const statWish = root.querySelector('#statWish');
  const ordersCountTag = root.querySelector('#ordersCountTag');
  const wishCountTag = root.querySelector('#wishCountTag');

  const onWish = () => {
    if (!ctx.isCurrent()) return;
    statWish.textContent = String(state.wishlist.length);
    wishCountTag.textContent = String(state.wishlist.length);
  };
  const offWish = on('wish:changed', onWish);

  function renderOrders() {
    if (!loaded) {
      panel.innerHTML = `<div class="sk sk-line" style="height:120px;border-radius:18px;margin-bottom:12px"></div><div class="sk sk-line" style="height:120px;border-radius:18px"></div>`;
      return;
    }
    if (!orders.length) {
      panel.innerHTML = emptyState({
        iconName: 'box',
        title: 'Aún no tienes pedidos',
        text: 'Cuando realices tu primera compra podrás seguir su estado desde aquí.',
        actionHtml: `<a class="btn btn-primary btn-lg" href="#/tienda">${icon('bag', 17)} Empezar a comprar</a>`,
      });
      return;
    }
    panel.innerHTML = orders
      .map((o) => {
        const qty = o.items.reduce((s, i) => s + i.qty, 0);
        const thumbs = o.items.slice(0, 5);
        const extra = o.items.length - thumbs.length;
        return `<article class="order-card">
          <div class="order-card-head">
            <span class="order-code">${escapeHtml(o.code)}</span>
            <span class="order-date">${formatDateTime(o.createdAt)}</span>
            <span class="status-pill-group" style="margin-left:auto;display:flex;gap:6px;flex-wrap:wrap">${statusBadge(o.status)} ${paymentBadge(o.paymentStatus)}</span>
          </div>
          <div class="order-thumbs">
            ${thumbs.map((it) => `<span class="order-thumb"><img src="${escapeHtml(it.image)}" alt="${escapeHtml(it.name)}" loading="lazy" width="46" height="46"></span>`).join('')}
            ${extra > 0 ? `<span class="order-thumb more">+${extra}</span>` : ''}
          </div>
          <div class="order-card-foot">
            <span class="oc-total">${qty} ${qty === 1 ? 'artículo' : 'artículos'} · Total <strong>${money(o.total)}</strong></span>
            <a class="btn btn-outline btn-sm" href="#/pedido/${encodeURIComponent(o.code)}">Ver detalle ${icon('arrowRight', 14)}</a>
          </div>
        </article>`;
      })
      .join('');
  }

  async function mountTab(tab) {
    if (favCleanup) {
      favCleanup();
      favCleanup = null;
    }
    root.querySelectorAll('[data-account-tab]').forEach((b) => {
      const on = b.dataset.accountTab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    if (tab === 'favoritos') {
      panel.innerHTML = `<div id="favWrap"></div>`;
      favCleanup = await mountFavorites(panel.querySelector('#favWrap'), ctx);
    } else if (tab === 'seguridad') {
      renderSecurity();
    } else {
      renderOrders();
    }
  }

  // ── Seguridad de la cuenta ──
  function renderSecurity() {
    const u = state.user || user;
    panel.innerHTML = `<div class="sec-grid">
      <section class="sec-card">
        <div class="sec-card-head">
          <h3>${icon('lock', 17)} Contraseña</h3>
          <span class="sec-state">${icon('checkCircle', 14)} Activa</span>
        </div>
        <p class="sec-text">Cambia tu contraseña y cierra el resto de sesiones abiertas en tu cuenta.</p>
        <form class="sec-form" id="passForm" novalidate>
          <div class="field">
            <label for="curPass">Contraseña actual</label>
            <input class="input" id="curPass" type="password" autocomplete="current-password" maxlength="100" required>
          </div>
          <div class="field">
            <label for="newPass">Nueva contraseña</label>
            <input class="input" id="newPass" type="password" autocomplete="new-password" placeholder="Mínimo 8 caracteres" maxlength="100" required>
          </div>
          <div class="field">
            <label for="newPass2">Repite la nueva contraseña</label>
            <input class="input" id="newPass2" type="password" autocomplete="new-password" maxlength="100" required>
          </div>
          <div class="form-error-box" id="passError" role="alert">${icon('alert', 16)}<span></span></div>
          <button type="submit" class="btn btn-primary btn-sm" id="passSubmit">Actualizar contraseña</button>
        </form>
      </section>

      <section class="sec-card">
        <div class="sec-card-head">
          <h3>${icon('shield', 17)} Verificación en dos pasos</h3>
          <span class="sec-state ${u.totpEnabled ? 'ok' : ''}">${u.totpEnabled ? `${icon('checkCircle', 14)} Activada` : 'Desactivada'}</span>
        </div>
        <p class="sec-text">Añade un código de 6 dígitos de tu app de autenticación (Google Authenticator, 1Password, Authy…) al iniciar sesión.</p>
        <div id="totpBox"></div>
      </section>

      <section class="sec-card">
        <div class="sec-card-head">
          <h3>${icon('mail', 17)} Correo electrónico</h3>
          <span class="sec-state ${u.emailVerified ? 'ok' : ''}">${u.emailVerified ? `${icon('checkCircle', 14)} Verificado` : 'Sin verificar'}</span>
        </div>
        <p class="sec-text">${u.emailVerified
          ? 'Tu correo está verificado. Lo usamos para avisarte de tus pedidos.'
          : 'Verifica tu correo para poder recuperar la contraseña y recibir avisos de tus pedidos.'}</p>
        <div class="form-success-box" id="verifySuccess" role="status">${icon('checkCircle', 16)}<span></span></div>
        ${u.emailVerified ? '' : `<button type="button" class="btn btn-outline btn-sm" id="resendVerify">${icon('mail', 15)} Reenviar enlace de verificación</button>`}
      </section>
    </div>`;

    const showErr = (msg) => {
      const box = panel.querySelector('#passError');
      box.querySelector('span').textContent = msg || '';
      box.classList.toggle('show', !!msg);
    };

    // Cambio de contraseña
    panel.querySelector('#passForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = panel.querySelector('#passSubmit');
      const currentPassword = panel.querySelector('#curPass').value;
      const newPassword = panel.querySelector('#newPass').value;
      const confirm = panel.querySelector('#newPass2').value;
      showErr('');
      if (newPassword.length < 8) {
        showErr('La nueva contraseña debe tener al menos 8 caracteres.');
        return;
      }
      if (newPassword !== confirm) {
        showErr('Las contraseñas no coinciden.');
        return;
      }
      btn.disabled = true;
      try {
        const res = await api('/api/auth/password/change', { method: 'POST', body: { currentPassword, newPassword } });
        if (!ctx.isCurrent()) return;
        toast(res?.message || 'Contraseña actualizada.', 'success');
        panel.querySelector('#passForm').reset();
      } catch (err) {
        if (!ctx.isCurrent()) return;
        showErr(err?.message || 'No se pudo actualizar la contraseña.');
      } finally {
        btn.disabled = false;
      }
    });

    // Verificación en dos pasos
    const totpBox = panel.querySelector('#totpBox');
    if (u.totpEnabled) {
      totpBox.innerHTML = `<form class="sec-form" id="totpOffForm" novalidate>
        <div class="field">
          <label for="totpOffCode">Código de verificación actual</label>
          <input class="input" id="totpOffCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000">
        </div>
        <div class="field">
          <label for="totpOffPass">Tu contraseña</label>
          <input class="input" id="totpOffPass" type="password" autocomplete="current-password" maxlength="100">
        </div>
        <div class="form-error-box" id="totpOffError" role="alert">${icon('alert', 16)}<span></span></div>
        <button type="button" class="btn btn-outline btn-sm" id="totpOffBtn">Desactivar la verificación en dos pasos</button>
      </form>`;
      const showOffErr = (msg) => {
        const box = totpBox.querySelector('#totpOffError');
        box.querySelector('span').textContent = msg || '';
        box.classList.toggle('show', !!msg);
      };
      totpBox.querySelector('#totpOffBtn').addEventListener('click', async () => {
        const btn = totpBox.querySelector('#totpOffBtn');
        showOffErr('');
        btn.disabled = true;
        try {
          const res = await api('/api/auth/totp/disable', {
            method: 'POST',
            body: {
              code: totpBox.querySelector('#totpOffCode').value.trim(),
              password: totpBox.querySelector('#totpOffPass').value,
            },
          });
          if (!ctx.isCurrent()) return;
          setUser({ ...state.user, totpEnabled: false });
          toast(res?.message || 'Verificación en dos pasos desactivada.', 'success');
          renderSecurity();
        } catch (err) {
          if (!ctx.isCurrent()) return;
          showOffErr(err?.message || 'No se pudo desactivar.');
        } finally {
          btn.disabled = false;
        }
      });
    } else {
      totpBox.innerHTML = `<button type="button" class="btn btn-primary btn-sm" id="totpStart">${icon('shield', 15)} Activar la verificación en dos pasos</button>
        <div id="totpSetup" hidden style="margin-top:14px"></div>`;
      totpBox.querySelector('#totpStart').addEventListener('click', async () => {
        const btn = totpBox.querySelector('#totpStart');
        btn.disabled = true;
        try {
          const res = await api('/api/auth/totp/setup', { method: 'POST' });
          if (!ctx.isCurrent()) return;
          const box = totpBox.querySelector('#totpSetup');
          box.hidden = false;
          box.innerHTML = `<ol class="sec-steps">
            <li>Instala una app de autenticación (Google Authenticator, 1Password, Authy…).</li>
            <li>Añade este secret key a la app:
              <div class="totp-secret" id="totpSecret">${escapeHtml(res.secret)}</div>
              <button type="button" class="btn btn-outline btn-sm" id="copySecret">${icon('copy', 14)} Copiar</button>
            </li>
            <li>Escribe el código de 6 dígitos que muestre la app.</li>
          </ol>
          <form class="sec-form" id="totpOnForm" novalidate>
            <div class="field">
              <label for="totpOnCode">Código de 6 dígitos</label>
              <input class="input" id="totpOnCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" required>
            </div>
            <div class="form-error-box" id="totpOnError" role="alert">${icon('alert', 16)}<span></span></div>
            <button type="submit" class="btn btn-primary btn-sm">Confirmar y activar</button>
          </form>`;
          box.querySelector('#copySecret').addEventListener('click', async () => {
            try {
              await navigator.clipboard.writeText(res.secret);
              toast('Secret copiado al portapapeles.', 'success');
            } catch {
              toast('Copia el secret manualmente.', 'info');
            }
          });
          const showOnErr = (msg) => {
            const b = box.querySelector('#totpOnError');
            b.querySelector('span').textContent = msg || '';
            b.classList.toggle('show', !!msg);
          };
          box.querySelector('#totpOnForm').addEventListener('submit', async (ev) => {
            ev.preventDefault();
            showOnErr('');
            const submit = box.querySelector('#totpOnForm button[type="submit"]');
            submit.disabled = true;
            try {
              const done = await api('/api/auth/totp/enable', { method: 'POST', body: { code: box.querySelector('#totpOnCode').value.trim() } });
              if (!ctx.isCurrent()) return;
              setUser({ ...state.user, totpEnabled: true });
              toast(done?.message || 'Verificación en dos pasos activada.', 'success');
              renderSecurity();
            } catch (err) {
              if (!ctx.isCurrent()) return;
              showOnErr(err?.message || 'El código no es válido.');
            } finally {
              submit.disabled = false;
            }
          });
        } catch (err) {
          if (!ctx.isCurrent()) return;
          toast(err?.message || 'No se pudo iniciar la configuración.', 'error');
        } finally {
          btn.disabled = false;
        }
      });
    }

    // Reenviar verificación de correo
    panel.querySelector('#resendVerify')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const res = await api('/api/auth/resend-verification', { method: 'POST', body: { email: u.email } });
        if (!ctx.isCurrent()) return;
        const box = panel.querySelector('#verifySuccess');
        box.querySelector('span').textContent = res?.message || 'Si la cuenta existe, te enviamos un nuevo enlace.';
        box.classList.add('show');
        if (res?.devLink) {
          box.insertAdjacentHTML('beforeend', `<a class="link" style="display:block;margin-top:6px" href="${escapeHtml(res.devLink)}">Abrir enlace de ejemplo</a>`);
        }
      } catch (err) {
        if (!ctx.isCurrent()) return;
        toast(err?.message || 'No se pudo enviar el enlace.', 'error');
      } finally {
        btn.disabled = false;
      }
    });
  }

  root.querySelectorAll('[data-account-tab]').forEach((btn) =>
    btn.addEventListener('click', () => {
      activeTab = btn.dataset.accountTab;
      history.replaceState(null, '', activeTab === 'pedidos' ? '#/cuenta' : `#/cuenta?tab=${activeTab}`);
      mountTab(activeTab);
    })
  );

  root.querySelector('#accountLogout')?.addEventListener('click', async () => {
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {
      /* limpiar sesión local igualmente */
    }
    setUser(null);
    clearPrivateData();
    toast('Cerraste sesión. ¡Hasta pronto!', 'info');
    ctx.navigate('#/');
  });

  await mountTab(activeTab);

  // Cargar pedidos en paralelo (después de pintar la pestaña activa)
  (async () => {
    try {
      const res = await api('/api/orders/mine');
      if (!ctx.isCurrent()) return;
      orders = res.orders || [];
      loaded = true;
      const valid = orders.filter((o) => o.status !== 'cancelado');
      statOrders.textContent = String(valid.length);
      statSpent.textContent = money(valid.reduce((s, o) => s + o.total, 0));
      ordersCountTag.textContent = String(orders.length);
      if (activeTab === 'pedidos') renderOrders();
    } catch (err) {
      if (!ctx.isCurrent()) return;
      loaded = true;
      orders = [];
      statOrders.textContent = '—';
      statSpent.textContent = '—';
      ordersCountTag.textContent = '0';
      if (activeTab === 'pedidos') {
        panel.innerHTML = emptyState({
          iconName: 'alert',
          title: 'No pudimos cargar tus pedidos',
          text: err?.message || 'Inténtalo de nuevo en unos segundos.',
          actionHtml: `<button type="button" class="btn btn-primary" id="ordersRetry">Reintentar</button>`,
        });
        panel.querySelector('#ordersRetry')?.addEventListener('click', () => ctx.navigate('#/cuenta'));
      }
    }
  })();

  return () => {
    offWish();
    if (favCleanup) favCleanup();
  };
}
