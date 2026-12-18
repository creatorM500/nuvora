// Plantillas de correo transaccional de Nuvora.
// Cada función devuelve { subject, text, html }. Todo dato dinámico se escapa con esc()
// antes de entrar en el HTML; las plantillas usan estilos en línea (compatibles con clientes de correo).
import { config } from './config.js';

const esc = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

const moneyFmt = new Intl.NumberFormat(config.locale || 'es-MX', { style: 'currency', currency: config.currency || 'USD' });
export const fmoney = (n) => moneyFmt.format(Number.isFinite(Number(n)) ? Number(n) : 0);

function toDate(value) {
  if (value instanceof Date) return value;
  if (typeof value === 'number') return new Date(value);
  const raw = String(value || '').trim();
  if (!raw) return null;
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(raw) ? `${raw.replace(' ', 'T')}Z` : raw;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function fdateLong(value) {
  const d = toDate(value) || new Date();
  const day = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
  const time = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' }).format(d);
  return `${day} · ${time} UTC`;
}

const brandName = () => config.brand.name;
const storeUrl = () => config.publicUrl || '';

const PAYMENT_METHOD_LABEL = {
  card: 'Tarjeta de crédito o débito',
  cod: 'Pago contra entrega',
  transfer: 'Transferencia bancaria',
};

// ── Piezas de HTML reutilizables ──

function ctaHtml(label, url) {
  if (!url) return '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 6px;"><tr><td style="border-radius:10px;background:#0f8a5f;">
    <a href="${esc(url)}" style="display:inline-block;padding:13px 24px;font-size:15px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">${esc(label)}</a>
  </td></tr></table>`;
}

function layout({ preheader, title, intro = '', blocks = '', cta = null, note = '' }) {
  const b = config.brand;
  const base = storeUrl();
  return `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1a1f2b;">
  <span style="display:none!important;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${esc(preheader)}</span>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f7;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e6e8ee;">
        <tr><td style="background:#0f1b2d;padding:20px 28px;color:#ffffff;font-size:20px;font-weight:700;letter-spacing:.02em;">
          ${esc(b.name)} <span style="font-weight:400;color:#b7c3d6;font-size:12.5px;letter-spacing:0;">· ${esc(b.tagline)}</span>
        </td></tr>
        <tr><td style="padding:28px 28px 24px;">
          <h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;color:#111827;">${esc(title)}</h1>
          ${intro ? `<p style="margin:0 0 18px;font-size:15px;line-height:1.65;color:#374151;">${intro}</p>` : ''}
          ${blocks}
          ${ctaHtml(cta?.label, cta?.url)}
          ${note ? `<p style="margin:18px 0 0;font-size:13px;line-height:1.65;color:#6b7280;">${note}</p>` : ''}
        </td></tr>
        <tr><td style="padding:16px 28px;background:#f9fafb;border-top:1px solid #e6e8ee;font-size:12px;line-height:1.7;color:#6b7280;">
          ${esc(b.name)} · ${esc(b.address)}<br>
          <a href="mailto:${esc(b.email)}" style="color:#0f8a5f;text-decoration:none;">${esc(b.email)}</a> · ${esc(b.phone)}${base ? ` · <a href="${esc(base)}" style="color:#0f8a5f;text-decoration:none;">${esc(base.replace(/^https?:\/\//, ''))}</a>` : ''}
          <br>Recibes este correo porque hiciste una compra o una gestión en ${esc(b.name)}.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function totalsRow(label, value, color = '#111827') {
  return `<tr><td style="padding:5px 0;color:#4b5563;font-size:13px;">${esc(label)}</td><td align="right" style="padding:5px 0;color:${color};font-size:13px;white-space:nowrap;">${esc(value)}</td></tr>`;
}

function itemsTableHtml(order) {
  const items = Array.isArray(order.items) ? order.items : [];
  const rows = items
    .map(
      (it) => `<tr>
        <td style="padding:9px 0;border-bottom:1px solid #eef0f4;color:#111827;font-size:14px;">${esc(it.name)} <span style="color:#6b7280;">× ${Number(it.qty) || 0}</span></td>
        <td align="right" style="padding:9px 0;border-bottom:1px solid #eef0f4;color:#111827;font-size:14px;white-space:nowrap;">${esc(fmoney(it.lineTotal))}</td>
      </tr>`
    )
    .join('');
  const discount = Number(order.discount) > 0;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:4px 0 16px;">
    ${rows}
    ${totalsRow('Subtotal', fmoney(order.subtotal))}
    ${discount ? totalsRow(`Descuento${order.couponCode ? ` (${order.couponCode})` : ''}`, `−${fmoney(order.discount)}`, '#0f8a5f') : ''}
    ${totalsRow('Envío', Number(order.shipping) <= 0 ? 'Gratis' : fmoney(order.shipping))}
    <tr>
      <td style="padding:10px 0 0;font-weight:700;font-size:15px;color:#111827;">Total</td>
      <td align="right" style="padding:10px 0 0;font-weight:700;font-size:15px;color:#111827;white-space:nowrap;">${esc(fmoney(order.total))}</td>
    </tr>
  </table>`;
}

function itemsTableText(order) {
  const lines = (order.items || []).map((it) => `  · ${it.name} × ${Number(it.qty) || 0} — ${fmoney(it.lineTotal)}`);
  lines.push(`  Subtotal: ${fmoney(order.subtotal)}`);
  if (Number(order.discount) > 0) lines.push(`  Descuento${order.couponCode ? ` (${order.couponCode})` : ''}: −${fmoney(order.discount)}`);
  lines.push(`  Envío: ${Number(order.shipping) <= 0 ? 'Gratis' : fmoney(order.shipping)}`);
  lines.push(`  Total: ${fmoney(order.total)}`);
  return lines.join('\n');
}

function bankBlockHtml(order) {
  const b = config.bankTransfer;
  const line = (label, value) =>
    `<tr><td style="padding:4px 0;color:#4b5563;font-size:13px;width:150px;vertical-align:top;">${esc(label)}</td><td style="padding:4px 0;color:#111827;font-size:13px;font-weight:600;">${esc(value)}</td></tr>`;
  return `<div style="background:#f3f9f6;border:1px solid #cfe7da;border-radius:12px;padding:14px 16px;margin:4px 0 16px;">
    <p style="margin:0 0 8px;font-size:14px;font-weight:700;color:#0b5f44;">Datos para la transferencia</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${line('Banco', b.bank)}
      ${line('Titular', b.holder)}
      ${line('Cuenta', b.account)}
      ${line('CLABE / IBAN', b.clabe)}
      ${line('Concepto / referencia', order.code)}
    </table>
    <p style="margin:10px 0 0;font-size:12px;line-height:1.6;color:#4b5563;">Envía el comprobante respondiendo a este correo e indica tu código de pedido <strong>${esc(order.code)}</strong>. Prepararemos tu pedido en cuanto se confirme el pago.</p>
  </div>`;
}

function bankBlockText(order) {
  const b = config.bankTransfer;
  return [
    'Datos para la transferencia:',
    `  Banco: ${b.bank}`,
    `  Titular: ${b.holder}`,
    `  Cuenta: ${b.account}`,
    `  CLABE / IBAN: ${b.clabe}`,
    `  Concepto / referencia: ${order.code}`,
    'Envía el comprobante respondiendo a este correo e indica tu código de pedido. Prepararemos tu pedido en cuanto se confirme el pago.',
  ].join('\n');
}

function cartSummaryHtml(order) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:2px 0 14px;font-size:13.5px;line-height:1.6;color:#374151;">
    <tr><td style="padding:6px 0;color:#6b7280;width:130px;vertical-align:top;">Código</td><td style="padding:6px 0;font-weight:700;color:#111827;">${esc(order.code)}</td></tr>
    <tr><td style="padding:6px 0;color:#6b7280;vertical-align:top;">Método de pago</td><td style="padding:6px 0;">${esc(PAYMENT_METHOD_LABEL[order.paymentMethod] || order.paymentMethod || '')}</td></tr>
    <tr><td style="padding:6px 0;color:#6b7280;vertical-align:top;">Estado del pago</td><td style="padding:6px 0;">${esc(order.paymentStatus || '')}</td></tr>
    <tr><td style="padding:6px 0;color:#6b7280;vertical-align:top;">Fecha</td><td style="padding:6px 0;">${esc(fdateLong(order.createdAt))}</td></tr>
  </table>`;
}

function shippingHtml(order) {
  const c = order.customer || {};
  const cityLine = [c.city, c.region].filter(Boolean).join(', ') + (c.postalCode ? ` · CP ${c.postalCode}` : '');
  return `<p style="margin:0 0 16px;font-size:13.5px;line-height:1.65;color:#374151;">
    <strong style="color:#111827;">Dirección de envío</strong><br>
    ${esc(c.name)}<br>
    ${esc(c.address)}<br>
    ${esc(cityLine)}<br>
    Tel. ${esc(c.phone)}${c.notes ? `<br><span style="color:#6b7280;">Notas: ${esc(c.notes)}</span>` : ''}
  </p>`;
}

function shippingText(order) {
  const c = order.customer || {};
  const cityLine = [c.city, c.region].filter(Boolean).join(', ') + (c.postalCode ? ` · CP ${c.postalCode}` : '');
  return ['Dirección de envío:', `  ${c.name}`, `  ${c.address}`, `  ${cityLine}`, `  Tel. ${c.phone}`, ...(c.notes ? [`  Notas: ${c.notes}`] : [])].join('\n');
}

function paymentInfo(order) {
  const total = fmoney(order.total);
  const method = order.paymentMethod;
  if (method === 'transfer') {
    return order.paymentStatus === 'pagado'
      ? { html: `<p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#374151;">Hemos confirmado tu transferencia bancaria. Tu pedido ya está en marcha.</p>`, text: 'Hemos confirmado tu transferencia bancaria. Tu pedido ya está en marcha.' }
      : {
          html: `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">Tu pedido queda <strong>pendiente de pago</strong> hasta que recibamos la transferencia de <strong>${esc(total)}</strong>.</p>${bankBlockHtml(order)}`,
          text: `Tu pedido queda pendiente de pago hasta que recibamos la transferencia de ${total}.\n${bankBlockText(order)}`,
        };
  }
  if (method === 'cod') {
    return order.paymentStatus === 'pagado'
      ? { html: `<p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#374151;">Pago recibido en efectivo al entregar tu pedido (<strong>${esc(total)}</strong>).</p>`, text: `Pago recibido en efectivo al entregar tu pedido (${total}).` }
      : { html: `<p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#374151;">Pagarás <strong>${esc(total)}</strong> en efectivo al recibir tu pedido. Prepara el monto exacto si te es posible.</p>`, text: `Pagarás ${total} en efectivo al recibir tu pedido. Prepara el monto exacto si te es posible.` };
  }
  if (order.paymentStatus === 'pagado') {
    return {
      html: `<p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#374151;">Pago con tarjeta aprobado por <strong>${esc(total)}</strong>. No almacenamos los datos de tu tarjeta.</p>`,
      text: `Pago con tarjeta aprobado por ${total}. No almacenamos los datos de tu tarjeta.`,
    };
  }
  return {
    html: `<p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#374151;">Tu pago con tarjeta por <strong>${esc(total)}</strong> está <strong>pendiente</strong>. Completa el pago en la pasarela segura para que podamos preparar tu pedido.</p>`,
    text: `Tu pago con tarjeta por ${total} está pendiente. Completa el pago en la pasarela segura desde la página de tu pedido.`,
  };
}

// ── Correos de cuenta y seguridad ──

export function verificationEmail({ user, link, minutes = 60 }) {
  const subject = `Verifica tu correo en ${brandName()}`;
  const blocks = `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">Hola <strong>${esc(user.name)}</strong>, confirma que este correo es tuyo para activar tu cuenta y poder recibir avisos de tus pedidos.</p>`;
  const note = `El enlace caduca en ${Number(minutes) || 60} minutos y solo puede usarse una vez. Si no creaste una cuenta, ignora este mensaje.`;
  return {
    subject,
    text: `Hola ${user.name},\n\nConfirma tu correo para activar tu cuenta en ${brandName()}:\n${link}\n\nEl enlace caduca en ${Number(minutes) || 60} minutos y solo puede usarse una vez. Si no creaste una cuenta, ignora este mensaje.`,
    html: layout({ preheader: `Confirma tu correo y activa tu cuenta en ${brandName()}.`, title: 'Verifica tu correo electrónico', intro: '', blocks, cta: { label: 'Verificar mi correo', url: link }, note }),
  };
}

export function passwordResetEmail({ user, link, minutes = 60 }) {
  const subject = `Restablece tu contraseña de ${brandName()}`;
  const blocks = `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">Hola <strong>${esc(user.name)}</strong>, recibimos una solicitud para restablecer la contraseña de tu cuenta (${esc(user.email)}).</p>`;
  const note = `El enlace caduca en ${Number(minutes) || 60} minutos y solo puede usarse una vez. Si no lo solicitaste, ignora este mensaje: tu contraseña no cambiará.`;
  return {
    subject,
    text: `Hola ${user.name},\n\nPara cambiar tu contraseña entra aquí:\n${link}\n\nSi no lo solicitaste, ignora este mensaje. El enlace caduca en ${Number(minutes) || 60} minutos y solo puede usarse una vez.`,
    html: layout({ preheader: 'Restablece la contraseña de tu cuenta.', title: 'Restablece tu contraseña', intro: '', blocks, cta: { label: 'Crear contraseña nueva', url: link }, note }),
  };
}

export function passwordChangedEmail({ user }) {
  const subject = `Tu contraseña de ${brandName()} se actualizó`;
  const when = fdateLong(new Date());
  const blocks = `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">Hola <strong>${esc(user.name)}</strong>, la contraseña de tu cuenta se actualizó el <strong>${esc(when)}</strong> y se cerraron las sesiones abiertas en otros dispositivos.</p>`;
  const note = 'Si no hiciste este cambio, restablece tu contraseña de inmediato desde «¿Olvidaste tu contraseña?» y escríbenos.';
  return {
    subject,
    text: `Hola ${user.name},\n\nLa contraseña de tu cuenta en ${brandName()} se actualizó el ${when} y se cerraron las sesiones abiertas en otros dispositivos.\n\nSi no hiciste este cambio, restablece tu contraseña de inmediato y escríbenos.`,
    html: layout({ preheader: 'Aviso de seguridad: tu contraseña cambió.', title: 'Tu contraseña se actualizó', intro: '', blocks, cta: { label: 'Ir a mi cuenta', url: storeUrl() ? `${storeUrl()}/#/acceso` : null }, note }),
  };
}

export function welcomeEmail({ user }) {
  const subject = `¡Te damos la bienvenida a ${brandName()}, ${user.name}!`;
  const blocks = `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">Tu cuenta con el correo <strong>${esc(user.email)}</strong> ya está lista. Con ella puedes seguir tus pedidos, guardar tus favoritos y completar tus compras más rápido.</p>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">En «Mi cuenta → Seguridad» también puedes activar la verificación en dos pasos para proteger tu cuenta.</p>`;
  return {
    subject,
    text: `Hola ${user.name},\n\nTe damos la bienvenida a ${brandName()}. Tu cuenta con el correo ${user.email} ya está lista.\n\n${storeUrl()}`,
    html: layout({ preheader: 'Tu cuenta ya está lista.', title: `¡Bienvenido, ${user.name}!`, intro: '', blocks, cta: { label: 'Explorar la tienda', url: storeUrl() || null } }),
  };
}

export function newsletterWelcomeEmail({ email }) {
  const subject = `¡Gracias por suscribirte al boletín de ${brandName()}!`;
  const blocks = `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">Registramos <strong>${esc(email)}</strong> en el boletín de ${esc(brandName())}. Te avisaremos de novedades, ofertas especiales y lanzamientos antes que a nadie.</p>`;
  const note = 'Sin spam: solo escribimos cuando tenemos algo bueno que contar.';
  return {
    subject,
    text: `¡Gracias por suscribirte al boletín de ${brandName()}!\n\nRegistramos ${email} en nuestra lista. Te avisaremos de novedades y ofertas especiales.\n\n${storeUrl()}`,
    html: layout({ preheader: 'Ya haces parte del boletín.', title: '¡Gracias por suscribirte!', intro: '', blocks, cta: { label: 'Visitar la tienda', url: storeUrl() || null }, note }),
  };
}

// ── Correos de pedidos ──

export function orderConfirmationEmail({ order, orderUrl = '', paymentLink = '' }) {
  const subject = `Confirmación de tu pedido ${order.code} · ${brandName()}`;
  const pay = paymentInfo(order);
  const expires = order.expiresAt
    ? `Reservamos tu stock hasta el ${fdateLong(order.expiresAt)}. Si el pago no se confirma antes de esa fecha, el pedido se cancelará y el inventario volverá a estar disponible.`
    : '';
  const cardPending = order.paymentMethod === 'card' && order.paymentStatus === 'pendiente';
  const cta = cardPending && paymentLink
    ? { label: 'Completar pago con tarjeta', url: paymentLink }
    : { label: 'Ver el estado de mi pedido', url: orderUrl || null };
  const note = [
    cardPending && paymentLink ? `También puedes pagar desde este enlace: ${esc(paymentLink)}` : '',
    `Guarda tu código de pedido: <strong>${esc(order.code)}</strong>.`,
    expires ? esc(expires) : '',
  ]
    .filter(Boolean)
    .join('<br>');
  const blocks = `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">Hola <strong>${esc(order.customer?.name || '')}</strong>, recibimos tu pedido. Este es el resumen:</p>
    ${itemsTableHtml(order)}
    ${pay.html}
    ${shippingHtml(order)}
    ${cartSummaryHtml(order)}`;
  const textParts = [
    `Hola ${order.customer?.name || ''},`,
    '',
    `Recibimos tu pedido ${order.code} del ${fdateLong(order.createdAt)}.`,
    '',
    'Artículos:',
    itemsTableText(order),
    '',
    pay.text,
    '',
    shippingText(order),
    '',
    `Método de pago: ${PAYMENT_METHOD_LABEL[order.paymentMethod] || order.paymentMethod}`,
    cardPending && paymentLink ? `Completa tu pago aquí: ${paymentLink}` : '',
    orderUrl ? `Sigue tu pedido: ${orderUrl}` : '',
    expires ? `\n${expires}` : '',
    '',
    `Guarda tu código de pedido: ${order.code}.`,
    '',
    `${brandName()} · ${config.brand.email}`,
  ];
  return {
    subject,
    text: textParts.filter((line, i, arr) => !(line === '' && arr[i - 1] === '')).join('\n'),
    html: layout({
      preheader: `Pedido ${order.code} recibido · Total ${fmoney(order.total)}`,
      title: `¡Gracias por tu compra, ${order.customer?.name?.split(/\s+/)[0] || ''}!`,
      intro: `Recibimos tu pedido <strong>${esc(order.code)}</strong> del ${esc(fdateLong(order.createdAt))}.`,
      blocks,
      cta,
      note,
    }),
  };
}

export function paymentConfirmedEmail({ order, orderUrl = '' }) {
  const subject = `Pago confirmado · Pedido ${order.code} · ${brandName()}`;
  const note = `Ya estamos preparando tu pedido. Te avisaremos cuando salga a camino.`;
  const blocks = `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">Hola <strong>${esc(order.customer?.name || '')}</strong>, confirmamos el pago de tu pedido <strong>${esc(order.code)}</strong> por <strong>${esc(fmoney(order.total))}</strong>.</p>
    ${itemsTableHtml(order)}
    ${shippingHtml(order)}`;
  return {
    subject,
    text: `Hola ${order.customer?.name || ''},\n\nConfirmamos el pago de tu pedido ${order.code} por ${fmoney(order.total)}. Ya estamos preparando tu envío.\n\nArtículos:\n${itemsTableText(order)}\n\n${shippingText(order)}\n\n${orderUrl ? `Sigue tu pedido: ${orderUrl}\n\n` : ''}${brandName()} · ${config.brand.email}`,
    html: layout({
      preheader: `Pago confirmado por ${fmoney(order.total)}.`,
      title: `Pago confirmado · Pedido ${order.code}`,
      intro: '',
      blocks,
      cta: { label: 'Ver el estado de mi pedido', url: orderUrl || null },
      note,
    }),
  };
}

const STATUS_COPY = {
  preparando: {
    subject: (o) => `Estamos preparando tu pedido ${o.code} · ${brandName()}`,
    title: (o) => `Estamos preparando tu pedido ${o.code}`,
    intro: () => 'Tu pedido ya está en preparación en nuestro almacén. Te avisaremos en cuanto salga a camino.',
    cta: 'Ver el estado de mi pedido',
  },
  enviado: {
    subject: (o) => `Tu pedido ${o.code} está en camino · ${brandName()}`,
    title: (o) => `Tu pedido ${o.code} está en camino`,
    intro: () => 'Tu pedido salió de nuestro almacén y va en camino a tu dirección de envío.',
    cta: 'Seguir mi pedido',
  },
  entregado: {
    subject: (o) => `Tu pedido ${o.code} fue entregado · ${brandName()}`,
    title: (o) => `Tu pedido ${o.code} fue entregado`,
    intro: () => 'Tu pedido fue entregado. ¡Gracias por comprar con nosotros!',
    cta: 'Volver a la tienda',
  },
  cancelado: {
    subject: (o) => `Tu pedido ${o.code} fue cancelado · ${brandName()}`,
    title: (o) => `Tu pedido ${o.code} fue cancelado`,
    intro: () => 'Tu pedido fue cancelado. Esto es lo que debes saber:',
    cta: 'Volver a la tienda',
  },
};

export function orderStatusEmail({ order, orderUrl = '', kind = 'preparando' }) {
  const copy = STATUS_COPY[kind] || STATUS_COPY.preparando;
  const subject = copy.subject(order);
  const title = copy.title(order);
  const intro = copy.intro(order);
  const blocksArr = [];
  const textLines = [`Hola ${order.customer?.name || ''},`, '', intro, ''];

  if (kind === 'cancelado') {
    const reason = order.cancelReason || 'El pedido fue cancelado por la tienda.';
    blocksArr.push(`<div style="background:#fdf3f2;border:1px solid #f2cfcb;border-radius:12px;padding:13px 16px;margin:0 0 16px;font-size:14px;line-height:1.6;color:#7f1d1d;"><strong>Motivo:</strong> ${esc(reason)}</div>`);
    textLines.push(`Motivo: ${reason}`, '');
    if (order.paymentStatus === 'reembolsado') {
      const refund = `El importe de ${fmoney(order.total)} fue reembolsado a tu método de pago original. Según tu banco, el reembolso puede tardar algunos días hábiles en reflejarse.`;
      blocksArr.push(`<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">${esc(refund)}</p>`);
      textLines.push(refund, '');
    } else {
      const noCharge = 'No se realizó ningún cargo por este pedido.';
      blocksArr.push(`<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">${esc(noCharge)}</p>`);
      textLines.push(noCharge, '');
    }
  } else if (kind === 'entregado' && order.paymentMethod === 'cod' && order.paymentStatus === 'pagado') {
    const paid = `Pago recibido en efectivo al entregar tu pedido (${fmoney(order.total)}).`;
    blocksArr.push(`<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">${esc(paid)}</p>`);
    textLines.push(paid, '');
  }

  if (kind !== 'entregado') {
    blocksArr.push(shippingHtml(order));
    textLines.push(shippingText(order), '');
  }
  blocksArr.push(itemsTableHtml(order));
  textLines.push('Resumen del pedido:', itemsTableText(order), '');
  if (orderUrl) textLines.push(`Consulta tu pedido: ${orderUrl}`, '');
  textLines.push(`${brandName()} · ${config.brand.email}`);

  const ctaUrl = kind === 'entregado' ? storeUrl() || orderUrl : orderUrl || storeUrl();
  return {
    subject,
    text: textLines.join('\n'),
    html: layout({
      preheader: `${title} · Total ${fmoney(order.total)}`,
      title,
      intro,
      blocks: blocksArr.join(''),
      cta: { label: copy.cta, url: ctaUrl || null },
    }),
  };
}

// ── Avisos internos (ORDER_NOTIFY_EMAIL) ──

export function adminNewOrderEmail({ order }) {
  const b = brandName();
  const subject = `[${b}] Nuevo pedido ${order.code} · ${fmoney(order.total)}`;
  const c = order.customer || {};
  const panelUrl = storeUrl() ? `${storeUrl()}/#/admin?tab=pedidos&order=${encodeURIComponent(order.code)}` : '';
  const blocks = `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">Entró un pedido nuevo en la tienda. Revísalo en el panel para gestionar el pago y el envío.</p>
    ${cartSummaryHtml(order)}
    ${itemsTableHtml(order)}
    <p style="margin:0 0 14px;font-size:13.5px;line-height:1.65;color:#374151;"><strong>Cliente:</strong> ${esc(c.name)} · ${esc(c.email)} · Tel. ${esc(c.phone)}</p>
    ${shippingHtml(order)}`;
  return {
    subject,
    text: `Nuevo pedido ${order.code} por ${fmoney(order.total)}.\n\nCliente: ${c.name} · ${c.email} · Tel. ${c.phone}\nPago: ${PAYMENT_METHOD_LABEL[order.paymentMethod] || order.paymentMethod} (${order.paymentStatus})\n\nArtículos:\n${itemsTableText(order)}\n\n${shippingText(order)}${panelUrl ? `\n\nPanel: ${panelUrl}` : ''}`,
    html: layout({
      preheader: `Pedido ${order.code} · ${fmoney(order.total)} · ${PAYMENT_METHOD_LABEL[order.paymentMethod] || order.paymentMethod}`,
      title: `Nuevo pedido ${order.code}`,
      intro: '',
      blocks,
      cta: { label: 'Gestionar en el panel', url: panelUrl || null },
      note: `Aviso automático para el equipo de ${esc(b)}.`,
    }),
  };
}

export function adminPaymentConfirmedEmail({ order }) {
  const b = brandName();
  const subject = `[${b}] Pago confirmado · ${order.code} · ${fmoney(order.total)}`;
  const c = order.customer || {};
  const panelUrl = storeUrl() ? `${storeUrl()}/#/admin?tab=pedidos&order=${encodeURIComponent(order.code)}` : '';
  const blocks = `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">La pasarela confirmó el pago del pedido <strong>${esc(order.code)}</strong> de <strong>${esc(c.name)}</strong> (${esc(c.email)}) por <strong>${esc(fmoney(order.total))}</strong>. El pedido pasó a preparación automáticamente.</p>
    ${cartSummaryHtml(order)}
    ${itemsTableHtml(order)}`;
  return {
    subject,
    text: `Pago confirmado del pedido ${order.code} de ${c.name} (${c.email}) por ${fmoney(order.total)}. El pedido pasó a preparación.${panelUrl ? `\n\nPanel: ${panelUrl}` : ''}`,
    html: layout({
      preheader: `Pago confirmado por ${fmoney(order.total)}.`,
      title: `Pago confirmado · ${order.code}`,
      intro: '',
      blocks,
      cta: { label: 'Gestionar en el panel', url: panelUrl || null },
      note: `Aviso automático para el equipo de ${esc(b)}.`,
    }),
  };
}

// ── Correo de prueba desde el panel ──

export function testEmail() {
  const subject = `Correo de prueba · ${brandName()}`;
  const blocks = `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#374151;">Si estás leyendo esto, el envío de correo transaccional de <strong>${esc(brandName())}</strong> está funcionando correctamente.</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 14px;font-size:13.5px;line-height:1.6;color:#374151;">
      <tr><td style="padding:5px 0;color:#6b7280;width:130px;">Remitente</td><td style="padding:5px 0;">${esc(config.mailFrom)}</td></tr>
      <tr><td style="padding:5px 0;color:#6b7280;">Responder a</td><td style="padding:5px 0;">${esc(config.mailReplyTo || config.brand.email)}</td></tr>
      <tr><td style="padding:5px 0;color:#6b7280;">Fecha</td><td style="padding:5px 0;">${esc(fdateLong(new Date()))}</td></tr>
    </table>`;
  return {
    subject,
    text: `Correo de prueba de ${brandName()}.\n\nSi estás leyendo esto, el envío de correo transaccional está funcionando correctamente.\n\nRemitente: ${config.mailFrom}\nResponder a: ${config.mailReplyTo || config.brand.email}\nFecha: ${fdateLong(new Date())}`,
    html: layout({
      preheader: 'Prueba de correo transaccional.',
      title: 'Correo de prueba',
      intro: '',
      blocks,
      cta: { label: 'Ir a la tienda', url: storeUrl() || null },
      note: 'Puedes repetir esta prueba desde el panel: Integraciones → Correo.',
    }),
  };
}
