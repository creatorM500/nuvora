// Vista de confirmación y seguimiento de un pedido.
import { api } from '../api.js';
import { state, getOrderToken, saveOrderToken } from '../store.js';
import { icon } from '../icons.js';
import {
  money, escapeHtml, formatDateTime, breadcrumbs, toast, emptyState,
  statusBadge, paymentBadge, orderItemsHtml, orderTotalsHtml, orderTimelineHtml, PAYMENT_METHOD,
} from '../ui.js';

function paymentCopy(order) {
  const total = money(order.total);
  if (order.status === 'cancelado') {
    if (order.cancelReason) return `El pedido fue cancelado: ${order.cancelReason}`;
    return order.paymentStatus === 'reembolsado'
      ? 'El pedido fue cancelado y el importe fue reembolsado a tu método de pago original.'
      : 'El pedido fue cancelado. No se realizó ningún cargo.';
  }
  if (order.paymentMethod === 'card') {
    if (order.paymentStatus === 'pagado') {
      return `Cargo aprobado por ${total} con tarjeta. No se almacenaron los datos de tu tarjeta.`;
    }
    if (order.checkoutUrl) {
      return `Pago con tarjeta pendiente por ${total}. Completa el pago en la pasarela segura (Stripe) para que empecemos a preparar tu pedido.`;
    }
    return `Pago con tarjeta pendiente por ${total}. Confirmamos el cargo al recibir la notificación de la pasarela.`;
  }
  if (order.paymentMethod === 'cod') {
    return order.paymentStatus === 'pagado'
      ? `Pago recibido en efectivo al momento de la entrega (${total}).`
      : `Paga en efectivo al recibir tu pedido: ${total}.`;
  }
  return order.paymentStatus === 'pagado'
    ? 'Transferencia bancaria confirmada. ¡Gracias!'
    : 'Los datos bancarios están aquí abajo y también te los enviamos por correo. Tu pedido se prepara al confirmar el pago.';
}

// Datos bancarios para pedidos por transferencia pendientes de pago (config.payments.bankTransfer).
function bankTransferHtml(order) {
  const b = state.config?.payments?.bankTransfer;
  if (!b) return '';
  const row = (label, value) =>
    `<tr><td style="padding:3px 12px 3px 0;color:var(--muted);font-size:13px;white-space:nowrap;vertical-align:top">${escapeHtml(label)}</td><td style="padding:3px 0;font-size:13px;font-weight:700;color:var(--ink);overflow-wrap:anywhere">${escapeHtml(value)}</td></tr>`;
  return `<div style="margin-top:12px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--surface-2)">
    <div style="font-size:11.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin-bottom:6px">Datos para la transferencia</div>
    <table style="border-collapse:collapse;width:100%">
      ${row('Banco', b.bank)}${row('Titular', b.holder)}${row('Cuenta', b.account)}${row('CLABE / IBAN', b.clabe)}${row('Referencia', order.code)}
    </table>
    <p style="margin:8px 0 0;font-size:12.5px;line-height:1.55;color:var(--muted)">Envía el comprobante respondiendo al correo de confirmación e indica tu código de pedido <strong>${escapeHtml(order.code)}</strong>.</p>
  </div>`;
}

// Aviso de reserva de stock para pedidos cuyo pago todavía no está confirmado.
function reservationNote(order) {
  if (!order.expiresAt) return '';
  if (order.paymentStatus !== 'pendiente' || order.status === 'cancelado') return '';
  const until = new Date(order.expiresAt);
  if (Number.isNaN(until.getTime()) || until.getTime() < Date.now()) return '';
  return `<div class="pay-note" style="margin-bottom:16px">${icon('clock', 16)}<span>Estamos reservando tu stock hasta el <strong>${formatDateTime(until.toISOString())}</strong> Si no confirmamos el pago antes de esa fecha, el pedido se cancela y el inventario vuelve a estar disponible.</span></div>`;
}

export async function renderOrder(root, ctx) {
  const code = String(ctx.params.code || '').toUpperCase();
  const isNew = ctx.query.get('nuevo') === '1';
  const canceledReturn = ctx.query.get('pago') === 'cancelado';
  // Enlaces con token (correos de seguimiento y retorno de Stripe): se guarda en esta pestaña
  // para que el pedido se muestre completo aunque se recargue la página.
  const urlToken = ctx.query.get('token');
  if (urlToken) saveOrderToken(code, urlToken);

  root.innerHTML = `<div class="container"><div class="loading-block"><div class="spinner"></div></div></div>`;

  let order;
  const token = urlToken || getOrderToken(code);
  const fetchOrder = () =>
    api(`/api/orders/${encodeURIComponent(code)}`, {
      headers: token ? { 'X-Order-Token': token } : undefined,
    });
  try {
    const res = await fetchOrder();
    order = res.order;
  } catch (err) {
    if (!ctx.isCurrent()) return;
    root.innerHTML = `<div class="container"><div class="notfound">
      <div class="empty-ic">${icon('box', 30)}</div>
      <h1>No encontramos ese pedido</h1>
      <p>${escapeHtml(err.status === 404 ? 'Verifica que el código sea correcto. Tiene el formato NV-XXXXXX y distingue mayúsculas.' : err.message || 'Inténtalo de nuevo en unos segundos.')}</p>
      <div class="empty-action">
        <a class="btn btn-primary btn-lg" href="#/tienda">${icon('bag', 17)} Ir a la tienda</a>
        ${state.user ? `<a class="btn btn-outline btn-lg" href="#/cuenta">Ver mis pedidos</a>` : ''}
      </div>
    </div></div>`;
    return;
  }
  if (!ctx.isCurrent()) return;

  ctx.setTitle(`Pedido ${order.code}`);
  const isPublic = !order.customer;
  const firstName = order.customer
    ? order.customer.name.split(/\s+/)[0] || ''
    : (state.user?.name?.split(/\s+/)[0] || '');
  const steps = isNew
    ? `<ol class="steps" aria-label="Pasos de la compra" style="justify-content:center">
        <li class="step done"><span class="step-num">${icon('check', 13)}</span> Carrito</li>
        <li class="step-line" aria-hidden="true"></li>
        <li class="step done"><span class="step-num">${icon('check', 13)}</span> Datos y pago</li>
        <li class="step-line" aria-hidden="true"></li>
        <li class="step active"><span class="step-num">3</span> Confirmación</li>
      </ol>`
    : '';
  const methodLabel = PAYMENT_METHOD[order.paymentMethod] || order.paymentMethod;
  const canPayNow = order.paymentMethod === 'card' && order.paymentStatus === 'pendiente' && order.status !== 'cancelado' && !!order.checkoutUrl;
  const awaitConfirm = isNew && !canceledReturn && canPayNow;
  const showBank = order.paymentMethod === 'transfer' && order.paymentStatus === 'pendiente' && order.status !== 'cancelado';

  root.innerHTML = `<div class="container">
    <div class="order-page">
      ${breadcrumbs([
        { label: 'Inicio', href: '#/' },
        ...(state.user ? [{ label: 'Mi cuenta', href: '#/cuenta' }] : []),
        { label: `Pedido ${order.code}` },
      ])}

      ${isPublic
        ? `<div class="pay-note" style="margin-bottom:16px">${icon('shield', 16)}<span>Estás viendo la <strong>vista pública</strong> del pedido. Los datos de envío solo se muestran al titular de la cuenta o desde el enlace de confirmación del pedido.</span></div>`
        : ''}
      ${canceledReturn && canPayNow
        ? `<div class="pay-note" style="margin-bottom:16px">${icon('alert', 16)}<span>El pago en la pasarela no se completó y <strong>no se realizó ningún cargo</strong>. Tu pedido sigue reservado: puedes retomarlo con el botón «Pagar ahora».</span></div>`
        : ''}
      ${awaitConfirm
        ? `<div class="pay-note" style="margin-bottom:16px">${icon('clock', 16)}<span><strong>Estamos confirmando tu pago con la pasarela.</strong> Esta página se actualizará automáticamente en cuanto se acredite el cargo.</span></div>`
        : ''}
      ${reservationNote(order)}

      ${isNew
        ? `<div class="success-banner">
            <div class="success-ic">${icon('checkCircle', 38)}</div>
            <h1>¡Gracias por tu compra${firstName ? `, ${escapeHtml(firstName)}` : ''}!</h1>
            <p>${order.paymentMethod === 'card'
              ? order.paymentStatus === 'pagado'
                ? 'Tu pago fue aprobado y ya estamos preparando tu pedido.'
                : canceledReturn
                  ? 'Tu pedido quedó registrado y sigue reservado. Completa el pago cuando quieras para que lo preparemos.'
                  : 'Recibimos tu pedido. Estamos confirmando el pago con la pasarela; en cuanto se acredite lo prepararemos.'
              : order.paymentMethod === 'cod'
                ? 'Recibimos tu pedido. Lo prepararemos y lo enviaremos a la brevedad.'
                : 'Recibimos tu pedido. En cuanto confirmemos la transferencia lo pondremos en marcha.'}
              Guarda tu código de seguimiento: lo necesitas para consultar el estado.</p>
            <div class="order-code-chip">${icon('box', 17)} Pedido <strong>${escapeHtml(order.code)}</strong>
              <button type="button" class="icon-btn" id="copyCode" aria-label="Copiar código de pedido" title="Copiar código" style="width:30px;height:30px">${icon('copy', 15)}</button>
            </div>
            ${steps}
          </div>`
        : `<div class="page-head" style="padding-top:6px">
            <h1 class="page-title">Pedido ${escapeHtml(order.code)}</h1>
            <p class="page-sub">Realizado el ${formatDateTime(order.createdAt)} · Última actualización ${formatDateTime(order.updatedAt)}</p>
          </div>`}

      <div class="order-card-box">
        <div class="oc-head">
          <h2>${isNew ? 'Sigue el estado de tu pedido' : 'Estado del pedido'}</h2>
          <div class="oc-badges">${statusBadge(order.status)} ${paymentBadge(order.paymentStatus)}</div>
        </div>
        ${orderTimelineHtml(order)}

        <div class="order-grid2">
          ${order.customer
            ? `<div class="info-block">
                <h4>${icon('truck', 15)} Datos de envío</h4>
                <p><strong>${escapeHtml(order.customer.name)}</strong><br>
                ${escapeHtml(order.customer.address)}<br>
                ${escapeHtml(order.customer.city)}${order.customer.region ? `, ${escapeHtml(order.customer.region)}` : ''}${order.customer.postalCode ? ` · CP ${escapeHtml(order.customer.postalCode)}` : ''}<br>
                ${escapeHtml(order.customer.phone)} · ${escapeHtml(order.customer.email)}</p>
                ${order.customer.notes ? `<p style="margin-top:8px"><strong>Notas:</strong> ${escapeHtml(order.customer.notes)}</p>` : ''}
              </div>`
            : `<div class="info-block">
                <h4>${icon('truck', 15)} Datos de envío</h4>
                <p>Por privacidad, los datos personales de envío solo se muestran al titular de la cuenta o a través del enlace de confirmación del pedido.</p>
              </div>`}
          <div class="info-block">
            <h4>${icon('card', 15)} Método de pago</h4>
            <p><strong>${escapeHtml(methodLabel)}</strong><br>${escapeHtml(paymentCopy(order))}</p>
            ${showBank ? bankTransferHtml(order) : ''}
          </div>
        </div>
      </div>

      <div class="order-card-box">
        <div class="oc-head">
          <h2>Artículos (${order.items.reduce((s, i) => s + i.qty, 0)})</h2>
          ${!isNew ? `<div class="oc-badges">${statusBadge(order.status)}</div>` : ''}
        </div>
        ${orderItemsHtml(order)}
        <div class="order-summary-box">${orderTotalsHtml(order)}</div>
      </div>

      <div class="order-actions">
        ${canPayNow ? `<a class="btn btn-primary btn-lg" href="${escapeHtml(order.checkoutUrl)}" rel="noopener">${icon('card', 17)} Pagar ahora${order.paymentStatus === 'pendiente' ? ` · ${money(order.total)}` : ''}</a>` : ''}
        <a class="btn ${canPayNow ? 'btn-outline' : 'btn-primary'} btn-lg" href="#/tienda">${icon('bag', 17)} Seguir comprando</a>
        ${state.user ? `<a class="btn btn-outline btn-lg" href="#/cuenta">${icon('user', 17)} Ver todos mis pedidos</a>` : `<a class="btn btn-outline btn-lg" href="#/acceso?next=${encodeURIComponent(`/pedido/${order.code}`)}">${icon('user', 17)} Iniciar sesión</a>`}
      </div>
      ${state.user?.role === 'admin' ? `<p class="secure-note" style="margin-top:16px"><a class="link" href="#/admin?tab=pedidos">${icon('dashboard', 15)} Gestionar este pedido en el panel de administración</a></p>` : ''}
    </div>
  </div>`;

  // Pago alojado: al volver de Stripe el webhook puede tardar unos segundos en confirmar.
  // Se consulta el pedido cada 3 s (máx. ~60 s) y se repinta en cuanto cambie el estado.
  if (awaitConfirm) {
    let attempts = 0;
    const poll = async () => {
      if (!ctx.isCurrent() || attempts++ >= 20) return;
      let next = null;
      try {
        next = (await fetchOrder()).order;
      } catch {
        /* reintentar en el siguiente ciclo */
      }
      if (!ctx.isCurrent()) return;
      if (next && (next.paymentStatus !== order.paymentStatus || next.status !== order.status)) {
        await renderOrder(root, ctx);
        return;
      }
      if (ctx.isCurrent()) setTimeout(poll, 3000);
    };
    setTimeout(poll, 3000);
  }

  if (isNew) {
    root.querySelector('#copyCode')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(order.code);
        toast(`Código ${order.code} copiado.`, 'success', { duration: 2200 });
      } catch {
        toast(`Tu código de pedido es ${order.code}.`, 'info');
      }
    });
  }
}
