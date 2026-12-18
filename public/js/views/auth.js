// Vista de acceso: inicio de sesión, registro, recuperación de contraseña y verificación de correo.
import { api } from '../api.js';
import { state, setUser, clearPrivateData } from '../store.js';
import { icon } from '../icons.js';
import { escapeHtml, toast, initials } from '../ui.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function safeNext(raw) {
  const next = String(raw || '');
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '';
  return next;
}

export function renderAuth(root, ctx) {
  if (state.user) {
    const u = state.user;
    ctx.setTitle('Mi cuenta');
    root.innerHTML = `<div class="container">
      <div class="auth-layout" style="grid-template-columns:1fr;max-width:560px">
        <div class="auth-main" style="text-align:center;align-items:center">
          <div class="avatar-lg" style="margin-bottom:14px">${escapeHtml(initials(u.name))}</div>
          <h3 style="font-size:21px;font-weight:800;letter-spacing:-0.025em">Hola de nuevo, ${escapeHtml(u.name.split(/\s+/)[0])}</h3>
          <p style="margin-top:6px;color:var(--muted);font-size:14px">Ya iniciaste sesión con <strong>${escapeHtml(u.email)}</strong>.</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:center;margin-top:22px;width:100%">
            <a class="btn btn-primary" href="#/cuenta">${icon('user', 16)} Ir a mi cuenta</a>
            ${u.role === 'admin' ? `<a class="btn btn-outline" href="#/admin">${icon('dashboard', 16)} Panel de administración</a>` : `<a class="btn btn-outline" href="#/tienda">${icon('bag', 16)} Seguir comprando</a>`}
          </div>
          <button type="button" class="btn btn-ghost" id="authLogout" style="margin-top:10px">${icon('logout', 16)} Cerrar sesión</button>
        </div>
      </div>
    </div>`;
    root.querySelector('#authLogout')?.addEventListener('click', async () => {
      try {
        await api('/api/auth/logout', { method: 'POST' });
      } catch {
        /* la sesión local se limpia igualmente */
      }
      setUser(null);
      clearPrivateData();
      toast('Cerraste sesión. ¡Hasta pronto!', 'info');
      ctx.navigate('#/');
    });
    return;
  }

  const next = safeNext(ctx.query.get('next'));
  const resetToken = String(ctx.query.get('reset') || '').trim();
  const verifyToken = String(ctx.query.get('verificar') || '').trim();
  let mode = ctx.query.get('tab') === 'registro' ? 'registro' : 'login';
  if (resetToken) mode = 'reset';
  let busy = false;
  const demoAccounts = state.config?.demo || null;

  root.innerHTML = `<div class="container">
    <div class="auth-layout">
      <aside class="auth-side">
        <div>
          <a class="logo logo-light" href="#/" aria-label="Ir al inicio">
            <span class="logo-mark" aria-hidden="true">
              <svg viewBox="0 0 32 32" width="34" height="34"><rect width="32" height="32" rx="9" fill="currentColor"/><path d="M9.5 22.5v-13l13 13v-13" fill="none" stroke="#fff" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24.5" cy="8" r="2.6" fill="#ffb020"/></svg>
            </span>
            <span class="logo-text">nuvora</span>
          </a>
          <h2 style="margin-top:34px">Tu cuenta, tus pedidos y tus favoritos en un solo lugar.</h2>
          <p>Crea tu cuenta gratis y disfruta de una experiencia de compra más rápida y cómoda.</p>
          <ul class="auth-benefits">
            <li><span class="ben-ic">${icon('box', 16)}</span> Consulta y da seguimiento a tus pedidos</li>
            <li><span class="ben-ic">${icon('heart', 16)}</span> Guarda tus productos favoritos</li>
            <li><span class="ben-ic">${icon('truck', 16)}</span> Compra más rápido con tus datos guardados</li>
            <li><span class="ben-ic">${icon('chat', 16)}</span> Comparte reseñas con la comunidad</li>
          </ul>
        </div>
        <div class="auth-quote">
          “Pedí un viernes por la tarde y el sábado ya lo tenía en casa. Todo original y muy bien empacado.”
          <strong>— Laura Méndez, clienta verificada</strong>
        </div>
      </aside>

      <div class="auth-main">
        <div class="auth-tabs" role="tablist" aria-label="Acceso">
          <button type="button" class="auth-tab" role="tab" id="tabLogin" data-mode="login">Iniciar sesión</button>
          <button type="button" class="auth-tab" role="tab" id="tabRegister" data-mode="registro">Crear cuenta</button>
        </div>
        <div id="authPanel"></div>
        ${demoAccounts
          ? `<div class="demo-box" id="demoBox">
              <strong>${icon('sparkles', 15)} Cuentas de demostración</strong>
              Cliente: <code>${escapeHtml(demoAccounts.customer.email)}</code> / <code>${escapeHtml(demoAccounts.customer.password)}</code><br>
              Administrador: <code>${escapeHtml(demoAccounts.admin.email)}</code> / <code>${escapeHtml(demoAccounts.admin.password)}</code>
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:9px">
                <button type="button" class="btn btn-outline btn-sm" data-demo="cliente">Probar como cliente</button>
                <button type="button" class="btn btn-outline btn-sm" data-demo="admin">Probar como admin</button>
              </div>
            </div>`
          : ''}
      </div>
    </div>
  </div>`;

  const panel = root.querySelector('#authPanel');
  const demoBox = root.querySelector('#demoBox');

  function setMode(nextMode, { push = true } = {}) {
    mode = nextMode === 'registro' ? 'registro' : nextMode === 'olvido' ? 'olvido' : nextMode === 'reset' ? 'reset' : 'login';
    root.querySelector('#tabLogin').classList.toggle('active', mode === 'login');
    root.querySelector('#tabRegister').classList.toggle('active', mode === 'registro');
    root.querySelector('#tabLogin').setAttribute('aria-selected', String(mode === 'login'));
    root.querySelector('#tabRegister').setAttribute('aria-selected', String(mode === 'registro'));
    if (demoBox) demoBox.hidden = mode !== 'login';
    if (push) {
      const qs = new URLSearchParams();
      if (mode === 'registro') qs.set('tab', 'registro');
      if (next) qs.set('next', next);
      if (mode === 'reset' && resetToken) qs.set('reset', resetToken);
      const q = qs.toString();
      history.replaceState(null, '', `#/acceso${q ? `?${q}` : ''}`);
      if (ctx.isCurrent()) ctx.setTitle(titleFor(mode));
    }
    paintForm();
  }

  function titleFor(m) {
    if (m === 'registro') return 'Crear cuenta';
    if (m === 'olvido') return 'Recuperar contraseña';
    if (m === 'reset') return 'Nueva contraseña';
    return 'Iniciar sesión';
  }

  function passToggleHtml(id) {
    return `<button type="button" class="pass-toggle" data-pass-toggle="${id}" aria-label="Mostrar contraseña" title="Mostrar contraseña">${icon('eye', 18)}</button>`;
  }

  function paintForm() {
    if (mode === 'login') {
      panel.innerHTML = `<form class="auth-form" id="loginForm" novalidate>
        <h3>Bienvenido de nuevo</h3>
        <p>Ingresa con tu correo y contraseña para continuar.</p>
        <div class="form-error-box" id="loginError" role="alert">${icon('alert', 16)}<span></span></div>
        <div class="field">
          <label for="loginEmail">Correo electrónico</label>
          <input class="input" id="loginEmail" name="email" type="email" autocomplete="email" placeholder="tucorreo@ejemplo.com" maxlength="254" required autofocus>
        </div>
        <div class="field">
          <label for="loginPassword">Contraseña</label>
          <div class="pass-wrap">
            <input class="input" id="loginPassword" name="password" type="password" autocomplete="current-password" placeholder="Tu contraseña" maxlength="100" required>
            ${passToggleHtml('loginPassword')}
          </div>
        </div>
        <div class="field" id="totpField" hidden>
          <label for="loginCode">Código de verificación</label>
          <input class="input" id="loginCode" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="000000" maxlength="6" pattern="[0-9]*">
          <p class="field-hint">Escribe el código de 6 dígitos de tu app de autenticación.</p>
        </div>
        <button type="submit" class="btn btn-primary btn-lg btn-block" id="loginSubmit" style="margin-top:6px">Iniciar sesión ${icon('arrowRight', 17)}</button>
      </form>
      <p class="auth-switch"><button type="button" class="link" data-mode="olvido">¿Olvidaste tu contraseña?</button></p>
      <p class="auth-switch">¿Aún no tienes cuenta? <button type="button" class="link" data-mode="registro">Créala gratis</button></p>`;
    } else if (mode === 'olvido') {
      panel.innerHTML = `<form class="auth-form" id="forgotForm" novalidate>
        <h3>Recupera tu contraseña</h3>
        <p>Escribe tu correo y te enviaremos un enlace para crear una contraseña nueva.</p>
        <div class="form-error-box" id="forgotError" role="alert">${icon('alert', 16)}<span></span></div>
        <div class="form-success-box" id="forgotSuccess" role="status">${icon('checkCircle', 16)}<span></span></div>
        <div class="field">
          <label for="forgotEmail">Correo electrónico</label>
          <input class="input" id="forgotEmail" name="email" type="email" autocomplete="email" placeholder="tucorreo@ejemplo.com" maxlength="254" required autofocus>
        </div>
        <button type="submit" class="btn btn-primary btn-lg btn-block" id="forgotSubmit">Enviar enlace ${icon('arrowRight', 17)}</button>
      </form>
      <p class="auth-switch"><button type="button" class="link" data-mode="login">${icon('arrowLeft', 15)} Volver a iniciar sesión</button></p>`;
    } else if (mode === 'reset') {
      panel.innerHTML = `<form class="auth-form" id="resetForm" novalidate>
        <h3>Crea una contraseña nueva</h3>
        <p>Tu enlace es válido durante 60 minutos. Elige una contraseña de al menos 8 caracteres.</p>
        <div class="form-error-box" id="resetError" role="alert">${icon('alert', 16)}<span></span></div>
        <div class="field">
          <label for="resetPassword">Nueva contraseña</label>
          <div class="pass-wrap">
            <input class="input" id="resetPassword" name="password" type="password" autocomplete="new-password" placeholder="Mínimo 8 caracteres" maxlength="100" required autofocus>
            ${passToggleHtml('resetPassword')}
          </div>
        </div>
        <div class="field">
          <label for="resetConfirm">Repite la contraseña</label>
          <div class="pass-wrap">
            <input class="input" id="resetConfirm" name="confirm" type="password" autocomplete="new-password" placeholder="Escríbela de nuevo" maxlength="100" required>
            ${passToggleHtml('resetConfirm')}
          </div>
        </div>
        <button type="submit" class="btn btn-primary btn-lg btn-block" id="resetSubmit">Guardar contraseña ${icon('arrowRight', 17)}</button>
      </form>
      <p class="auth-switch"><button type="button" class="link" data-mode="login">${icon('arrowLeft', 15)} Volver a iniciar sesión</button></p>`;
    } else {
      panel.innerHTML = `<form class="auth-form" id="registerForm" novalidate>
        <h3>Crea tu cuenta</h3>
        <p>Es rápido, gratis y te toma menos de un minuto.</p>
        <div class="form-error-box" id="registerError" role="alert">${icon('alert', 16)}<span></span></div>
        <div class="field">
          <label for="regName">Nombre completo</label>
          <input class="input" id="regName" name="name" autocomplete="name" placeholder="Ej. María Fernández" maxlength="70" required autofocus>
        </div>
        <div class="field">
          <label for="regEmail">Correo electrónico</label>
          <input class="input" id="regEmail" name="email" type="email" autocomplete="email" placeholder="tucorreo@ejemplo.com" maxlength="254" required>
        </div>
        <div class="form-grid">
          <div class="field">
            <label for="regPassword">Contraseña</label>
            <div class="pass-wrap">
              <input class="input" id="regPassword" name="password" type="password" autocomplete="new-password" placeholder="Mínimo 8 caracteres" maxlength="100" required>
              ${passToggleHtml('regPassword')}
            </div>
          </div>
          <div class="field">
            <label for="regConfirm">Repite la contraseña</label>
            <div class="pass-wrap">
              <input class="input" id="regConfirm" name="confirm" type="password" autocomplete="new-password" placeholder="Escríbela de nuevo" maxlength="100" required>
              ${passToggleHtml('regConfirm')}
            </div>
          </div>
        </div>
        <p class="field-hint" id="passHint">Usa al menos 8 caracteres. Una frase fácil de recordar funciona muy bien.</p>
        <label class="check-field" style="margin-top:2px">
          <input type="checkbox" id="regAccept">
          <span class="switch"><span class="switch-track"></span></span>
          <span>Acepto los términos del servicio y la política de privacidad.</span>
        </label>
        <button type="submit" class="btn btn-primary btn-lg btn-block" id="registerSubmit" style="margin-top:6px">Crear mi cuenta ${icon('arrowRight', 17)}</button>
      </form>
      <p class="auth-switch">¿Ya tienes cuenta? <button type="button" class="link" data-mode="login">Inicia sesión</button></p>`;
    }
    bindForm();
  }

  function setBusy(btn, busyState, label) {
    busy = busyState;
    btn.disabled = busyState;
    btn.innerHTML = busyState ? `${label}…` : label;
  }

  function showFormError(id, msg) {
    const box = panel.querySelector(`#${id}`);
    if (!box) return;
    box.querySelector('span').textContent = msg || '';
    box.classList.toggle('show', !!msg);
  }

  function showSuccess(id, msg) {
    const box = panel.querySelector(`#${id}`);
    if (!box) return;
    box.querySelector('span').textContent = msg || '';
    box.classList.toggle('show', !!msg);
  }

  async function finishLogin(res, successMsg) {
    // Si había otra sesión activa, se borran los datos privados guardados en el navegador.
    if (state.user) clearPrivateData();
    setUser(res.user);
    toast(successMsg || `¡Bienvenido de nuevo, ${res.user.name.split(/\s+/)[0]}!`, 'success');
    const target = next || (res.user.role === 'admin' ? '/admin' : '/');
    ctx.navigate(`#${target}`);
  }

  function bindForm() {
    // Mostrar / ocultar contraseña
    panel.querySelectorAll('[data-pass-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = panel.querySelector(`#${btn.dataset.passToggle}`);
        if (!input) return;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.innerHTML = icon(show ? 'eyeOff' : 'eye', 18);
        btn.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
        btn.title = show ? 'Ocultar contraseña' : 'Mostrar contraseña';
      });
    });

    const loginForm = panel.querySelector('#loginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        showFormError('loginError', '');
        const email = panel.querySelector('#loginEmail').value.trim().toLowerCase();
        const password = panel.querySelector('#loginPassword').value;
        const code = panel.querySelector('#loginCode')?.value.trim() || '';
        if (!EMAIL_RE.test(email)) {
          showFormError('loginError', 'Escribe un correo electrónico válido.');
          panel.querySelector('#loginEmail').focus();
          return;
        }
        if (!password) {
          showFormError('loginError', 'Escribe tu contraseña.');
          panel.querySelector('#loginPassword').focus();
          return;
        }
        const btn = panel.querySelector('#loginSubmit');
        setBusy(btn, true, 'Iniciando sesión');
        try {
          const res = await api('/api/auth/login', { method: 'POST', body: { email, password, ...(code ? { code } : {}) } });
          if (!ctx.isCurrent()) return;
          await finishLogin(res, `¡Bienvenido de nuevo, ${res.user.name.split(/\s+/)[0]}!`);
        } catch (err) {
          if (!ctx.isCurrent()) return;
          setBusy(btn, false, `Iniciar sesión ${icon('arrowRight', 17)}`);
          // La cuenta tiene verificación en dos pasos: mostramos el campo del código.
          if (err?.data?.requiresTotp) {
            const field = panel.querySelector('#totpField');
            if (field) field.hidden = false;
            showFormError('loginError', 'Introduce el código de verificación de tu app de autenticación.');
            panel.querySelector('#loginCode')?.focus();
            return;
          }
          if (err?.data?.verificationRequired) {
            showFormError('loginError', 'Debes verificar tu correo antes de entrar. Revisa el mensaje que te enviamos.');
            return;
          }
          showFormError('loginError', err?.message || 'No se pudo iniciar sesión.');
        }
      });
      return;
    }

    const forgotForm = panel.querySelector('#forgotForm');
    if (forgotForm) {
      forgotForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        showFormError('forgotError', '');
        showSuccess('forgotSuccess', '');
        const email = panel.querySelector('#forgotEmail').value.trim().toLowerCase();
        if (!EMAIL_RE.test(email)) {
          showFormError('forgotError', 'Escribe un correo electrónico válido.');
          panel.querySelector('#forgotEmail').focus();
          return;
        }
        const btn = panel.querySelector('#forgotSubmit');
        setBusy(btn, true, 'Enviando');
        try {
          const res = await api('/api/auth/password/forgot', { method: 'POST', body: { email } });
          if (!ctx.isCurrent()) return;
          setBusy(btn, false, `Enviar enlace ${icon('arrowRight', 17)}`);
          showSuccess('forgotSuccess', res?.message || 'Si el correo está registrado, te enviamos un enlace.');
          // Solo en desarrollo (sin proveedor de correo) la API devuelve el enlace directo.
          if (res?.devLink) {
            const box = panel.querySelector('#forgotSuccess');
            if (box) {
              box.insertAdjacentHTML(
                'beforeend',
                `<a class="link" style="display:block;margin-top:6px" href="${escapeHtml(res.devLink)}">Abrir enlace de ejemplo</a>`
              );
            }
          }
        } catch (err) {
          if (!ctx.isCurrent()) return;
          setBusy(btn, false, `Enviar enlace ${icon('arrowRight', 17)}`);
          showFormError('forgotError', err?.message || 'No se pudo enviar el enlace.');
        }
      });
      return;
    }

    const resetForm = panel.querySelector('#resetForm');
    if (resetForm) {
      resetForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        showFormError('resetError', '');
        const password = panel.querySelector('#resetPassword').value;
        const confirm = panel.querySelector('#resetConfirm').value;
        if (password.length < 8) {
          showFormError('resetError', 'La contraseña debe tener al menos 8 caracteres.');
          panel.querySelector('#resetPassword').focus();
          return;
        }
        if (password !== confirm) {
          showFormError('resetError', 'Las contraseñas no coinciden.');
          panel.querySelector('#resetConfirm').focus();
          return;
        }
        const btn = panel.querySelector('#resetSubmit');
        setBusy(btn, true, 'Guardando');
        try {
          const res = await api('/api/auth/password/reset', { method: 'POST', body: { token: resetToken, password } });
          if (!ctx.isCurrent()) return;
          toast(res?.message || 'Contraseña actualizada.', 'success');
          setMode('login');
        } catch (err) {
          if (!ctx.isCurrent()) return;
          setBusy(btn, false, `Guardar contraseña ${icon('arrowRight', 17)}`);
          showFormError('resetError', err?.message || 'No se pudo actualizar la contraseña.');
        }
      });
      return;
    }

    const registerForm = panel.querySelector('#registerForm');
    if (registerForm) {
      registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        showFormError('registerError', '');
        const name = panel.querySelector('#regName').value.trim();
        const email = panel.querySelector('#regEmail').value.trim().toLowerCase();
        const password = panel.querySelector('#regPassword').value;
        const confirm = panel.querySelector('#regConfirm').value;
        const accept = panel.querySelector('#regAccept').checked;
        const invalid = [];
        const mark = (sel, bad) => {
          const el = panel.querySelector(sel);
          el.classList.toggle('invalid', bad);
          if (bad) invalid.push(el);
        };
        mark('#regName', name.length < 2);
        mark('#regEmail', !EMAIL_RE.test(email));
        mark('#regPassword', password.length < 8);
        mark('#regConfirm', confirm !== password || !confirm);
        if (invalid.length) {
          showFormError(
            'registerError',
            !EMAIL_RE.test(email) && email
              ? 'Escribe un correo electrónico válido.'
              : password.length > 0 && password.length < 8
                ? 'La contraseña debe tener al menos 8 caracteres.'
                : confirm !== password
                  ? 'Las contraseñas no coinciden.'
                  : 'Revisa los campos marcados para continuar.'
          );
          invalid[0].focus();
          return;
        }
        if (!accept) {
          showFormError('registerError', 'Debes aceptar los términos del servicio y la política de privacidad.');
          return;
        }
        const btn = panel.querySelector('#registerSubmit');
        setBusy(btn, true, 'Creando tu cuenta');
        try {
          const res = await api('/api/auth/register', { method: 'POST', body: { name, email, password } });
          if (!ctx.isCurrent()) return;
          if (res?.verificationRequired) {
            toast('Revisa tu correo para verificar la cuenta antes de entrar.', 'info');
            setMode('login');
            return;
          }
          await finishLogin(res, `¡Todo listo, ${res.user.name.split(/\s+/)[0]}! Tu cuenta fue creada.`);
        } catch (err) {
          if (!ctx.isCurrent()) return;
          setBusy(btn, false, `Crear mi cuenta ${icon('arrowRight', 17)}`);
          if (/correo/i.test(err?.message || '')) panel.querySelector('#regEmail').classList.add('invalid');
          showFormError('registerError', err?.message || 'No se pudo crear la cuenta.');
        }
      });
    }
  }

  root.querySelectorAll('.auth-tab').forEach((tab) => tab.addEventListener('click', () => setMode(tab.dataset.mode)));
  root.addEventListener('click', (e) => {
    const switcher = e.target.closest('[data-mode]');
    if (switcher && !switcher.classList.contains('auth-tab')) setMode(switcher.dataset.mode);
    const demo = e.target.closest('[data-demo]');
    if (demo && demoAccounts) {
      if (mode !== 'login') setMode('login');
      const isAdmin = demo.dataset.demo === 'admin';
      const account = isAdmin ? demoAccounts.admin : demoAccounts.customer;
      panel.querySelector('#loginEmail').value = account.email;
      panel.querySelector('#loginPassword').value = account.password;
      panel.querySelector('#loginSubmit').focus();
    }
  });

  setMode(mode, { push: false });
  ctx.setTitle(titleFor(mode));

  // Verificación de correo: el enlace llega por email y confirma la cuenta.
  if (verifyToken) {
    (async () => {
      try {
        const res = await api('/api/auth/verify-email', { method: 'POST', body: { token: verifyToken } });
        if (!ctx.isCurrent()) return;
        toast(res?.message || '¡Correo verificado!', 'success');
        history.replaceState(null, '', '#/acceso');
      } catch (err) {
        if (!ctx.isCurrent()) return;
        toast(err?.message || 'El enlace de verificación no es válido o ya caducó.', 'error');
      }
    })();
  }
}
