// Vista de finalización de compra.
import { api } from '../api.js';
import { state, on, syncCart, clearCart, saveOrderToken } from '../store.js';
import { icon } from '../icons.js';
import { money, escapeHtml, toast, emptyState, breadcrumbs } from '../ui.js';

// El checkout ya no guarda datos personales en el navegador.
try {
  localStorage.removeItem('nv_checkout_draft_v1');
} catch {
  /* almacenamiento no disponible */
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function renderCheckout(root, ctx) {
  if (!state.cart.length) {
    root.innerHTML = renderEmpty();
    return;
  }

  root.innerHTML = `<div class="container">
    ${headerHtml()}
    <div class="loading-block"><div class="spinner"></div></div>
  </div>`;

  // Validar carrito contra el servidor antes de mostrar el formulario
  const synced = await syncCart();
  if (!ctx.isCurrent()) return;
  if (!state.cart.length || !synced?.items?.length) {
    root.innerHTML = renderEmpty();
    return;
  }

  const user = state.user;
  // Estado real de los medios de pago publicado por el servidor.
  const cardAvailable = state.config?.payments?.cardAvailable !== false;
  const paymentsSimulated = !!state.config?.payments?.simulated;
  // Con Stripe Checkout la tarjeta se introduce en la página segura de Stripe (pago alojado).
  const hostedCheckout = !!state.config?.payments?.hostedCheckout;
  const reservationHours = state.config?.payments?.reservationHours ?? 48;
  const cardCopy = hostedCheckout
    ? 'Pago seguro en la página de Stripe. Te redirigimos para introducir tu tarjeta.'
    : paymentsSimulated
      ? 'Pago aprobado al instante. Aceptamos Visa, Mastercard y American Express.'
      : 'Pago seguro procesado por la pasarela de la tienda. Confirmamos el cargo al recibir la notificación.';
  const cardNote = paymentsSimulated
    ? 'Estos datos se validan en el servidor y <strong>nunca se almacenan</strong>. El cargo es una <strong>simulación</strong> con fines de demostración.'
    : 'Estos datos se validan en el servidor y <strong>nunca se almacenan</strong>. El cargo lo confirma la pasarela de pago.';
  const prefill = {
    name: user?.name || '',
    email: user?.email || '',
    phone: user?.phone || '',
    address: '',
    city: '',
    region: '',
    postalCode: '',
    notes: '',
  };

  let coupon = null; // { code, discount, description }
  let submitting = false;
  let lastSubtotal = null;
  let couponSeq = 0;

  root.innerHTML = `<div class="container">
    ${headerHtml()}
    <div class="checkout-layout">
      <form class="checkout-main" id="checkoutForm" novalidate autocomplete="on">
        <div class="form-error" id="checkoutError" role="alert"></div>

        <section class="co-card" aria-labelledby="coContactTitle">
          <h2 class="co-title" id="coContactTitle"><span class="co-ic">${icon('user', 18)}</span> Datos de contacto y envío</h2>
          ${!user ? `<div class="rev-cta" style="margin-bottom:16px">
            <span>${icon('sparkles', 16)} ¿Ya tienes cuenta? Inicia sesión para no escribir tus datos.</span>
            <a class="btn btn-outline btn-sm" href="#/acceso?next=${encodeURIComponent('/checkout')}">Iniciar sesión</a>
          </div>` : ''}
          <div class="form-grid">
            <div class="field span-2">
              <label for="coName">Nombre completo</label>
              <input class="input" id="coName" name="name" autocomplete="name" maxlength="100" placeholder="Ej. María Fernández" value="${escapeHtml(prefill.name)}" required>
              <p class="field-error" data-err="name"></p>
            </div>
            <div class="field">
              <label for="coEmail">Correo electrónico</label>
              <input class="input" id="coEmail" name="email" type="email" autocomplete="email" maxlength="254" placeholder="tucorreo@ejemplo.com" value="${escapeHtml(prefill.email)}" required>
              <p class="field-error" data-err="email"></p>
            </div>
            <div class="field">
              <label for="coPhone">Teléfono de contacto</label>
              <input class="input" id="coPhone" name="phone" type="tel" autocomplete="tel" maxlength="30" placeholder="+1 (555) 000-0000" value="${escapeHtml(prefill.phone)}" required>
              <p class="field-error" data-err="phone"></p>
            </div>
            <div class="field span-2">
              <label for="coAddress">Dirección de envío</label>
              <input class="input" id="coAddress" name="address" autocomplete="street-address" maxlength="220" placeholder="Calle, número, departamento, referencias" value="${escapeHtml(prefill.address)}" required>
              <p class="field-error" data-err="address"></p>
            </div>
            <div class="field">
              <label for="coCity">Ciudad</label>
              <input class="input" id="coCity" name="city" autocomplete="address-level2" maxlength="90" placeholder="Ej. Ciudad de México" value="${escapeHtml(prefill.city)}" required>
              <p class="field-error" data-err="city"></p>
            </div>
            <div class="field">
              <label for="coRegion">Estado / provincia <span class="opt">(opcional)</span></label>
              <input class="input" id="coRegion" name="region" autocomplete="address-level1" maxlength="90" placeholder="Ej. CDMX" value="${escapeHtml(prefill.region)}">
              <p class="field-error" data-err="region"></p>
            </div>
            <div class="field">
              <label for="coPostal">Código postal <span class="opt">(opcional)</span></label>
              <input class="input" id="coPostal" name="postalCode" autocomplete="postal-code" maxlength="15" placeholder="Ej. 06000" value="${escapeHtml(prefill.postalCode)}">
              <p class="field-error" data-err="postalCode"></p>
            </div>
            <div class="field">
              <label for="coNotes">Notas de entrega <span class="opt">(opcional)</span></label>
              <input class="input" id="coNotes" name="notes" maxlength="500" placeholder="Ej. Entregar por la tarde">
              <p class="field-error" data-err="notes"></p>
            </div>
          </div>
        </section>

        <section class="co-card" aria-labelledby="coPayTitle">
          <h2 class="co-title" id="coPayTitle"><span class="co-ic">${icon('card', 18)}</span> Método de pago</h2>
          <div class="pay-options">
            ${cardAvailable
              ? `<label class="pay-option">
              <input type="radio" name="payMethod" value="card" checked>
              <span class="pay-option-ic">${icon('card', 19)}</span>
              <span class="pay-option-body"><strong>Tarjeta de crédito o débito</strong><span>${cardCopy}</span></span>
            </label>`
              : ''}
            <label class="pay-option">
              <input type="radio" name="payMethod" value="cod"${cardAvailable ? '' : ' checked'}>
              <span class="pay-option-ic">${icon('cash', 19)}</span>
              <span class="pay-option-body"><strong>Pago contra entrega</strong><span>Paga en efectivo cuando recibas tu pedido en la puerta de tu casa.</span></span>
            </label>
            <label class="pay-option">
              <input type="radio" name="payMethod" value="transfer">
              <span class="pay-option-ic">${icon('bank', 19)}</span>
              <span class="pay-option-body"><strong>Transferencia bancaria</strong><span>Te enviamos los datos bancarios por correo. Preparamos tu pedido al confirmar el pago.</span></span>
            </label>
          </div>
          ${cardAvailable ? '' : `<div class="pay-note" style="margin-bottom:14px">${icon('alert', 16)}<span>El pago con tarjeta no está disponible en este momento. Puedes pagar contra entrega o por transferencia.</span></div>`}

          ${hostedCheckout
            ? `<div class="pay-fields" id="hostedNote">
                <div class="pay-note" style="margin-top:0">${icon('shield', 16)}<span>Al confirmar el pedido te redirigimos a la <strong>página segura de Stripe</strong> para pagar con tarjeta u otros métodos disponibles. Tus datos de tarjeta nunca pasan por esta tienda. Si cancelas el pago, podrás retomarlo desde la página del pedido.</span></div>
              </div>`
            : `<div class="pay-fields" id="cardFields">
            <div class="form-grid">
              <div class="field span-2">
                <label for="ccNumber">Número de tarjeta</label>
                <input class="input" id="ccNumber" inputmode="numeric" autocomplete="cc-number" maxlength="23" placeholder="4242 4242 4242 4242">
                <p class="field-error" data-err="cardNumber"></p>
              </div>
              <div class="field span-2">
                <label for="ccHolder">Nombre como aparece en la tarjeta</label>
                <input class="input" id="ccHolder" autocomplete="cc-name" maxlength="80" placeholder="Ej. MARÍA FERNÁNDEZ">
                <p class="field-error" data-err="cardHolder"></p>
              </div>
              <div class="field">
                <label for="ccExpiry">Vencimiento (MM/AA)</label>
                <input class="input" id="ccExpiry" inputmode="numeric" autocomplete="cc-exp" maxlength="5" placeholder="MM/AA">
                <p class="field-error" data-err="cardExpiry"></p>
              </div>
              <div class="field">
                <label for="ccCvv">Código CVV</label>
                <input class="input" id="ccCvv" type="password" inputmode="numeric" autocomplete="cc-csc" maxlength="4" placeholder="123">
                <p class="field-error" data-err="cardCvv"></p>
              </div>
            </div>
            <div class="pay-note">${icon('info', 16)}<span>${cardNote}</span></div>
          </div>`}
          <div class="pay-fields" id="codNote" hidden>
            <div class="pay-note" style="margin-top:0;background:var(--brand-tint);color:var(--ink-2)">${icon('cash', 16)}<span>Prepara el monto exacto: <strong id="codAmount"></strong>. El pedido se marca como pagado cuando lo entregamos. Reservamos tu stock ${reservationHours} h mientras confirmas el pago.</span></div>
          </div>
          <div class="pay-fields" id="transferNote" hidden>
            <div class="pay-note">${icon('bank', 16)}<span>Al confirmar recibirás un correo con los datos bancarios. Tu pedido queda <strong>pendiente de pago</strong> hasta que recibamos la transferencia; reservamos tu stock ${reservationHours} h.</span></div>
          </div>
        </section>
      </form>

      <aside class="checkout-aside" aria-label="Resumen del pedido">
        <div class="summary-card" id="summaryCard"></div>
      </aside>
    </div>
  </div>`;

  const form = root.querySelector('#checkoutForm');
  const $ = (sel) => root.querySelector(sel);
  const summaryEl = $('#summaryCard');
  const errorBox = $('#checkoutError');

  function showError(msg) {
    errorBox.innerHTML = msg ? `${icon('alert', 17)}<span>${escapeHtml(msg)}</span>` : '';
  }

  // ── Resumen ──
  function computeTotals() {
    const data = state.cartData;
    const subtotal = data?.subtotal ?? 0;
    const discount = coupon ? Math.min(coupon.discount, subtotal) : 0;
    const freeFrom = state.config?.shipping?.freeFrom ?? 50;
    const flat = state.config?.shipping?.flat ?? 6.9;
    const shipping = subtotal <= 0 ? 0 : subtotal - discount >= freeFrom ? 0 : flat;
    return { subtotal, discount, shipping, total: Math.max(0, subtotal - discount + shipping), freeFrom };
  }

  function renderSummary() {
    const data = state.cartData;
    const items = data?.items || [];
    const { subtotal, discount, shipping, total, freeFrom } = computeTotals();
    const remaining = Math.max(0, freeFrom - (subtotal - discount));
    summaryEl.innerHTML = `
      <div class="summary-title">Resumen del pedido <span>${data?.count || 0} ${data?.count === 1 ? 'artículo' : 'artículos'}</span></div>
      <div class="sum-items">
        ${items
          .map(
            (it) => `<div class="sum-item">
              <div class="sum-item-img"><img src="${escapeHtml(it.image)}" alt="${escapeHtml(it.name)}" width="54" height="54"><span class="sum-item-qty">${it.qty}</span></div>
              <div class="sum-item-name">${escapeHtml(it.name)}</div>
              <div class="sum-item-price">${money(it.lineTotal)}</div>
            </div>`
          )
          .join('')}
      </div>
      <div class="coupon-row">
        <input class="input" id="couponInput" placeholder="Código de cupón" maxlength="24" aria-label="Código de cupón" value="${coupon ? escapeHtml(coupon.code) : ''}" ${coupon ? 'disabled' : ''} autocomplete="off">
        <button type="button" class="btn ${coupon ? 'btn-ghost' : 'btn-dark'}" id="couponBtn">${coupon ? 'Quitar' : 'Aplicar'}</button>
      </div>
      <div class="coupon-msg ${couponMsg.cls}" id="couponMsg">${escapeHtml(couponMsg.text)}</div>
      <dl class="totals">
        <div><dt>Subtotal</dt><dd>${money(subtotal)}</dd></div>
        ${discount > 0 ? `<div class="totals-discount"><dt>Descuento (${escapeHtml(coupon.code)})</dt><dd>−${money(discount)}</dd></div>` : ''}
        <div><dt>Envío</dt><dd>${shipping === 0 ? '<span class="free-tag">Gratis</span>' : money(shipping)}</dd></div>
        ${remaining > 0 && subtotal > 0 ? `<div class="totals-grand" style="border:0;margin:0;padding:0;display:block"><span class="ship-hint" style="margin:0">Te faltan <strong>${money(remaining)}</strong> para el envío gratis.</span></div>` : subtotal > 0 ? `<div style="display:block"><span class="ship-hint" style="margin:0;color:var(--brand-700);font-weight:700">${icon('truck', 13)} ¡Tu pedido tiene envío gratis!</span></div>` : ''}
        <div class="totals-grand"><dt>Total</dt><dd>${money(total)}</dd></div>
      </dl>
      <button type="submit" form="checkoutForm" class="btn btn-primary btn-lg btn-block confirm-btn" id="confirmBtn" ${submitting ? 'disabled' : ''}>
        ${icon('lock', 17)} ${submitting ? 'Procesando…' : `Confirmar pedido · ${money(total)}`}
      </button>
      <p class="secure-note">${icon('shield', 14)} Compra protegida · Datos cifrados · Sin cargos ocultos</p>`;

    const codEl = $('#codAmount');
    if (codEl) codEl.textContent = money(total);

    summaryEl.querySelector('#couponBtn')?.addEventListener('click', onCouponClick);
    summaryEl.querySelector('#couponInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onCouponClick();
      }
    });
  }

  let couponMsg = { text: '', cls: '' };
  function setCouponMsg(text, cls = '') {
    couponMsg = { text, cls };
    const el = $('#couponMsg');
    if (el) {
      el.textContent = text;
      el.className = `coupon-msg ${cls}`;
    }
  }

  async function applyCoupon(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) {
      setCouponMsg('Escribe un código de cupón.', 'err');
      return;
    }
    const subtotal = state.cartData?.subtotal ?? 0;
    const btn = $('#couponBtn');
    if (btn) btn.disabled = true;
    setCouponMsg('Validando cupón…', '');
    try {
      const res = await api('/api/coupons/validate', { method: 'POST', body: { code, subtotal } });
      if (!ctx.isCurrent()) return;
      coupon = { code: res.code, discount: res.discount, description: res.description };
      setCouponMsg(`Cupón ${res.code} aplicado: ${res.description.replace(/\.\s*$/, '')}. Ahorras ${money(res.discount)}.`, 'ok');
      renderSummary();
    } catch (err) {
      if (!ctx.isCurrent()) return;
      coupon = null;
      setCouponMsg(err?.message || 'El cupón no es válido.', 'err');
      renderSummary();
    }
  }

  function onCouponClick() {
    if (coupon) {
      coupon = null;
      setCouponMsg('Cupón quitado.', '');
      renderSummary();
      return;
    }
    applyCoupon($('#couponInput')?.value || '');
  }

  async function refreshCouponIfNeeded() {
    if (!coupon) return;
    const subtotal = state.cartData?.subtotal ?? 0;
    const seq = ++couponSeq;
    try {
      const res = await api('/api/coupons/validate', { method: 'POST', body: { code: coupon.code, subtotal } });
      if (!ctx.isCurrent() || seq !== couponSeq) return;
      coupon = { code: res.code, discount: res.discount, description: res.description };
      setCouponMsg(`Cupón ${res.code} aplicado: ${res.description.replace(/\.\s*$/, '')}. Ahorras ${money(res.discount)}.`, 'ok');
    } catch (err) {
      if (!ctx.isCurrent() || seq !== couponSeq) return;
      const code = coupon.code;
      coupon = null;
      setCouponMsg(`El cupón ${code} ya no aplica: ${err.message}`, 'err');
    }
    renderSummary();
  }

  // ── Eventos de carrito ──
  const offSynced = on('cart:synced', (data) => {
    if (!ctx.isCurrent()) return;
    if (!state.cart.length || !data?.items?.length) {
      root.innerHTML = renderEmpty();
      return;
    }
    const subtotal = data.subtotal;
    const changed = lastSubtotal !== null && lastSubtotal !== subtotal;
    lastSubtotal = subtotal;
    renderSummary();
    if (changed) refreshCouponIfNeeded();
  });

  // ── Pago: mostrar campos según método ──
  const payRadios = [...form.querySelectorAll('input[name="payMethod"]')];
  function syncPayMethod() {
    const method = payRadios.find((r) => r.checked)?.value || (cardAvailable ? 'card' : 'cod');
    const cardBox = $('#cardFields');
    if (cardBox) cardBox.hidden = method !== 'card';
    const hostedBox = $('#hostedNote');
    if (hostedBox) hostedBox.hidden = method !== 'card';
    $('#codNote').hidden = method !== 'cod';
    $('#transferNote').hidden = method !== 'transfer';
  }
  payRadios.forEach((r) => r.addEventListener('change', syncPayMethod));
  syncPayMethod();

  // ── Formato de tarjeta (solo cuando la tienda recoge los datos; con Stripe no hay campos) ──
  const ccNumber = $('#ccNumber');
  const ccExpiry = $('#ccExpiry');
  const ccCvv = $('#ccCvv');
  if (ccNumber) {
    ccNumber.addEventListener('input', () => {
      const digits = ccNumber.value.replace(/\D/g, '').slice(0, 19);
      ccNumber.value = digits.replace(/(\d{4})(?=\d)/g, '$1 ');
      clearFieldError('cardNumber');
    });
  }
  if (ccExpiry) {
    ccExpiry.addEventListener('input', (e) => {
      let digits = ccExpiry.value.replace(/\D/g, '').slice(0, 4);
      const deleting = e.inputType === 'deleteContentBackward';
      if (digits.length >= 3 && !deleting) digits = `${digits.slice(0, 2)}/${digits.slice(2)}`;
      else if (digits.length === 2 && !deleting) digits = `${digits}/`;
      ccExpiry.value = digits;
      clearFieldError('cardExpiry');
    });
    ccExpiry.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && ccExpiry.value.length === 3 && ccExpiry.value.endsWith('/')) {
        ccExpiry.value = ccExpiry.value.slice(0, 1);
        e.preventDefault();
      }
    });
  }
  if (ccCvv) {
    ccCvv.addEventListener('input', () => {
      ccCvv.value = ccCvv.value.replace(/\D/g, '').slice(0, 4);
      clearFieldError('cardCvv');
    });
  }

  // ── Errores de campo ──
  const fieldEls = {
    name: $('#coName'), email: $('#coEmail'), phone: $('#coPhone'), address: $('#coAddress'), city: $('#coCity'),
    region: $('#coRegion'), postalCode: $('#coPostal'), notes: $('#coNotes'),
    cardNumber: ccNumber, cardHolder: $('#ccHolder'), cardExpiry: ccExpiry, cardCvv: ccCvv,
  };
  function setFieldError(key, msg) {
    const input = fieldEls[key];
    if (input) input.classList.toggle('invalid', !!msg);
    const err = form.querySelector(`[data-err="${key}"]`);
    if (err) err.textContent = msg || '';
  }
  function clearFieldError(key) {
    setFieldError(key, '');
  }
  Object.entries(fieldEls).forEach(([key, input]) => {
    if (input) input.addEventListener('input', () => clearFieldError(key));
  });

  function collectAndValidate() {
    const customer = {
      name: $('#coName').value.trim(),
      email: $('#coEmail').value.trim().toLowerCase(),
      phone: $('#coPhone').value.trim(),
      address: $('#coAddress').value.trim(),
      city: $('#coCity').value.trim(),
      region: $('#coRegion').value.trim(),
      postalCode: $('#coPostal').value.trim(),
      notes: $('#coNotes').value.trim(),
    };
    const errors = {};
    if (customer.name.length < 2) errors.name = 'Escribe el nombre completo de quien recibe.';
    if (customer.name.length > 100) errors.name = 'El nombre es demasiado largo.';
    if (!EMAIL_RE.test(customer.email)) errors.email = 'Escribe un correo electrónico válido.';
    if (customer.phone.replace(/\D/g, '').length < 7) errors.phone = 'Escribe un teléfono de contacto válido (mínimo 7 dígitos).';
    if (customer.address.length < 5) errors.address = 'Escribe la dirección de envío completa (calle, número, referencias).';
    if (customer.city.length < 2) errors.city = 'Escribe la ciudad de envío.';
    if (customer.notes.length > 500) errors.notes = 'Máximo 500 caracteres.';

    const method = payRadios.find((r) => r.checked)?.value || 'card';
    let card;
    // Con Stripe Checkout (pago alojado) los datos de tarjeta se piden en la página de Stripe.
    if (method === 'card' && !hostedCheckout) {
      const number = ccNumber.value.replace(/\s|-/g, '');
      const holder = $('#ccHolder').value.trim();
      const expiry = ccExpiry.value.trim();
      const cvv = ccCvv.value.trim();
      card = { number, holder, expiry, cvv };
      if (!/^\d{13,19}$/.test(number)) errors.cardNumber = 'El número de tarjeta debe tener entre 13 y 19 dígitos.';
      if (holder.length < 3) errors.cardHolder = 'Escribe el nombre tal como aparece en la tarjeta.';
      const m = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(expiry);
      if (!m) errors.cardExpiry = 'Usa el formato MM/AA.';
      else {
        const exp = new Date(2000 + Number(m[2]), Number(m[1]), 0, 23, 59, 59);
        if (exp < new Date()) errors.cardExpiry = 'La tarjeta está vencida.';
      }
      if (!/^\d{3,4}$/.test(cvv)) errors.cardCvv = 'El CVV tiene 3 o 4 dígitos.';
    }
    return { customer, method, card, errors };
  }

  // ── Envío del pedido ──
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitting) return;
    showError('');
    const { customer, method, card, errors } = collectAndValidate();
    let firstKey = null;
    for (const key of Object.keys(fieldEls)) {
      const msg = errors[key] || '';
      setFieldError(key, msg);
      if (msg && !firstKey) firstKey = key;
    }
    if (firstKey) {
      const order = ['name', 'email', 'phone', 'address', 'city', 'cardNumber', 'cardHolder', 'cardExpiry', 'cardCvv'];
      const first = order.find((k) => errors[k]);
      fieldEls[first]?.focus();
      fieldEls[first]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showError('Revisa los campos marcados en rojo antes de confirmar tu pedido.');
      return;
    }

    const payload = {
      customer,
      payment: method === 'card' && !hostedCheckout ? { method, card } : { method },
      coupon: coupon?.code || '',
      items: state.cart.map((i) => ({ id: i.id, qty: i.qty })),
    };

    submitting = true;
    renderSummary();
    try {
      const res = await api('/api/orders', { method: 'POST', body: payload });
      if (!ctx.isCurrent()) return;
      const code = res.order.code;
      if (res.publicToken) saveOrderToken(code, res.publicToken);
      clearCart();
      // Pago alojado (Stripe Checkout): salimos a la pasarela segura; al volver se abre el pedido.
      if (res.order.checkoutUrl) {
        toast('Redirigiendo a la pasarela de pago segura…', 'info');
        window.location.assign(res.order.checkoutUrl);
        return;
      }
      ctx.navigate(`#/pedido/${encodeURIComponent(code)}?nuevo=1`);
    } catch (err) {
      submitting = false;
      if (!ctx.isCurrent()) return;
      if (err.status === 409 && err.data?.issues) {
        showError('Algunos productos cambiaron de precio o disponibilidad. Ajustamos tu carrito; revisa el resumen y vuelve a confirmar.');
        toast('Tu carrito se actualizó por cambios de stock. Revísalo antes de confirmar.', 'warning');
        await syncCart();
        if (ctx.isCurrent() && state.cart.length) renderSummary();
      } else {
        showError(err?.message || 'No se pudo procesar tu pedido. Inténtalo de nuevo.');
        toast(err?.message || 'No se pudo procesar tu pedido.', 'error');
        errorBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        renderSummary();
      }
    }
  });

  lastSubtotal = state.cartData?.subtotal ?? 0;
  renderSummary();

  return () => {
    offSynced();
  };
}

function headerHtml() {
  return `<div class="page-head">
    <div>
      ${breadcrumbs([{ label: 'Inicio', href: '#/' }, { label: 'Finalizar compra' }])}
      <h1 class="page-title">Finalizar compra</h1>
      <ol class="steps" aria-label="Pasos de la compra">
        <li class="step done"><span class="step-num">${icon('check', 13)}</span> Carrito</li>
        <li class="step-line" aria-hidden="true"></li>
        <li class="step active"><span class="step-num">2</span> Datos y pago</li>
        <li class="step-line" aria-hidden="true"></li>
        <li class="step"><span class="step-num">3</span> Confirmación</li>
      </ol>
    </div>
  </div>`;
}

function renderEmpty() {
  return `<div class="container"><div class="page-head">
      ${breadcrumbs([{ label: 'Inicio', href: '#/' }, { label: 'Finalizar compra' }])}
      <h1 class="page-title">Finalizar compra</h1>
    </div>
    <div class="page-wrap" style="max-width:640px;margin:0 auto">
      ${emptyState({
        iconName: 'bag',
        title: 'Tu carrito está vacío',
        text: 'Agrega productos al carrito para poder finalizar tu compra.',
        actionHtml: `<a class="btn btn-primary btn-lg" href="#/tienda">${icon('bag', 17)} Explorar la tienda</a>`,
      })}
    </div>
  </div>`;
}
