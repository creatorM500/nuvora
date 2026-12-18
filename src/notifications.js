// Notificaciones de la tienda: correos transaccionales (plantillas + envío + registro).
// Todas las funciones capturan sus errores: un fallo de correo nunca debe romper un pedido,
// un pago ni una acción del panel. Cada envío queda registrado en la tabla email_log.
import { db } from './db.js';
import { config } from './config.js';
import { sendMail, mailEnabled } from './mailer.js';
import * as templates from './emails.js';

const EMAIL_LOG_LIMIT = 500;

function logEmail({ recipient, kind, subject, status, provider, providerId = '', error = '' }) {
  try {
    db.prepare(
      'INSERT INTO email_log (recipient, kind, subject, status, provider, provider_id, error) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(
      String(recipient).slice(0, 254),
      String(kind).slice(0, 40),
      String(subject).slice(0, 200),
      status,
      String(provider).slice(0, 20),
      String(providerId || '').slice(0, 120),
      String(error || '').slice(0, 240)
    );
    const maxId = db.prepare('SELECT MAX(id) AS m FROM email_log').get()?.m || 0;
    if (maxId > EMAIL_LOG_LIMIT) db.prepare('DELETE FROM email_log WHERE id <= ?').run(maxId - EMAIL_LOG_LIMIT);
  } catch {
    /* el registro nunca debe romper la operación */
  }
}

// Envía un mensaje ya construido ({ subject, text, html }) y lo registra en email_log.
export async function sendNotification(kind, to, message) {
  const recipient = String(to || '').trim();
  let result;
  if (!recipient) {
    result = { delivered: false, simulated: false, error: 'Sin destinatario.' };
  } else {
    try {
      result = await sendMail({ to: recipient, subject: message.subject, text: message.text, html: message.html });
    } catch (err) {
      console.error('[correo] Error inesperado al enviar:', err?.message || err);
      result = { delivered: false, simulated: false, error: 'Error inesperado al enviar el correo.' };
    }
  }
  const status = result.delivered ? 'enviado' : result.simulated ? 'simulado' : 'error';
  logEmail({
    recipient: recipient || '(vacío)',
    kind,
    subject: message.subject,
    status,
    provider: result.delivered ? 'resend' : result.simulated ? 'consola' : mailEnabled() ? 'resend' : 'consola',
    providerId: result.id || '',
    error: result.error || '',
  });
  return result;
}

async function safely(fn) {
  try {
    return await fn();
  } catch (err) {
    console.error('[correo] No se pudo preparar una notificación:', err?.message || err);
    return { delivered: false, simulated: false, error: 'No se pudo preparar la notificación.' };
  }
}

// ── Correos de cuenta (los construye server.js con el enlace) ──
export function sendVerification(user, link, minutes) {
  return sendNotification('verificacion', user.email, templates.verificationEmail({ user, link, minutes }));
}

export function sendPasswordReset(user, link, minutes) {
  return sendNotification('reset_password', user.email, templates.passwordResetEmail({ user, link, minutes }));
}

export function notifyPasswordChanged(user) {
  return safely(() => sendNotification('password_cambiado', user.email, templates.passwordChangedEmail({ user })));
}

export function notifyWelcome(user) {
  return safely(() => sendNotification('bienvenida', user.email, templates.welcomeEmail({ user })));
}

export function notifyNewsletterWelcome(email) {
  return safely(() => sendNotification('boletin', email, templates.newsletterWelcomeEmail({ email })));
}

// ── Pedidos ──
// order: pedido serializado (serializeOrder) con customer, items, totales y estado.
// orderUrl: enlace completo con token de seguimiento; paymentLink: URL de la pasarela si queda pendiente.

export function notifyOrderCreated({ order, orderUrl = '', paymentLink = '' }) {
  return safely(async () => {
    const customer = await sendNotification(
      'pedido_confirmacion',
      order.customer?.email,
      templates.orderConfirmationEmail({ order, orderUrl, paymentLink })
    );
    if (config.orderNotifyEmail) {
      await sendNotification('admin_pedido', config.orderNotifyEmail, templates.adminNewOrderEmail({ order }));
    }
    return customer;
  });
}

export function notifyPaymentConfirmed({ order, orderUrl = '', notifyAdmin = true }) {
  return safely(async () => {
    const customer = await sendNotification(
      'pago_confirmado',
      order.customer?.email,
      templates.paymentConfirmedEmail({ order, orderUrl })
    );
    if (notifyAdmin && config.orderNotifyEmail) {
      await sendNotification('admin_pago', config.orderNotifyEmail, templates.adminPaymentConfirmedEmail({ order }));
    }
    return customer;
  });
}

// kind: 'preparando' | 'enviado' | 'entregado' | 'cancelado'
export function notifyOrderStatus({ order, orderUrl = '', kind }) {
  return safely(() =>
    sendNotification(`pedido_${kind}`, order.customer?.email, templates.orderStatusEmail({ order, orderUrl, kind }))
  );
}

export function notifyTestEmail(to) {
  return sendNotification('prueba', to, templates.testEmail());
}
