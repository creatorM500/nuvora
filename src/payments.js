// Capa de pagos: Stripe Checkout, pasarela genérica por webhook HMAC y simulación de desarrollo.
//
// La tienda NO marca nunca un pedido como pagado por sí sola en producción:
//  · Con Stripe configurado (STRIPE_SECRET_KEY + STRIPE_WEBHOOK_SECRET) se crea una sesión de
//    Checkout alojada en Stripe y solo su webhook firmado (Stripe-Signature) confirma el cobro.
//  · Con una pasarela genérica (PAYMENT_WEBHOOK_SECRET) el pedido queda pendiente y el estado
//    final lo decide el webhook con firma HMAC-SHA256 (X-Payment-Signature).
//  · En modo simulación (solo desarrollo/demo) el cargo con tarjeta se aprueba al instante.
//  · Sin pasarela y sin simulación, el pago con tarjeta se rechaza con un error claro.
import crypto from 'node:crypto';
import { config } from './config.js';

// ── Estado de la configuración ──

export function stripeConfigured() {
  return Boolean(config.stripe.secretKey && config.stripe.webhookSecret);
}

// True cuando solo una de las dos claves de Stripe está definida (configuración a medias).
export function stripePartial() {
  return Boolean(config.stripe.secretKey) !== Boolean(config.stripe.webhookSecret);
}

export function genericGatewayConfigured() {
  return Boolean(config.paymentWebhookSecret);
}

export function gatewayConfigured() {
  return stripeConfigured() || genericGatewayConfigured();
}

// Proveedor activo que se muestra en /api/config y en el panel: 'stripe', el nombre de la
// pasarela genérica (PAYMENT_PROVIDER) o null si no hay ninguna configurada.
export function paymentProvider() {
  if (stripeConfigured()) return 'stripe';
  if (genericGatewayConfigured()) return config.paymentProvider;
  return null;
}

// Modo efectivo de cobro con tarjeta: stripe | gateway | simulated | disabled.
export function paymentMode() {
  if (stripeConfigured()) return 'stripe';
  if (genericGatewayConfigured()) return 'gateway';
  if (config.simulatePayments) return 'simulated';
  return 'disabled';
}

// Con Stripe el cliente paga en la página alojada de Stripe (no se piden datos de tarjeta en la tienda).
export function hostedCheckout() {
  return stripeConfigured();
}

export function cardPaymentsAvailable() {
  return config.simulatePayments || gatewayConfigured();
}

export function simulatedMode() {
  return config.simulatePayments && !gatewayConfigured();
}

// ── Pasarela genérica: firma HMAC-SHA256 ──
// La pasarela debe enviar X-Payment-Signature: sha256=<HMAC-SHA256 del cuerpo con el secreto>.

export function signPayload(rawBody, secret = config.paymentWebhookSecret) {
  if (!secret) return '';
  return `sha256=${crypto.createHmac('sha256', secret).update(rawBody).digest('hex')}`;
}

export function verifySignature(rawBody, signature, secret = config.paymentWebhookSecret) {
  if (!secret || !signature) return false;
  const expected = signPayload(rawBody, secret);
  const a = Buffer.from(String(expected));
  const b = Buffer.from(String(signature).trim());
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// ── Stripe: firma del webhook ──
// Cabecera Stripe-Signature: t=<timestamp>,v1=<hex>[,v1=<hex>...]
// Firma = HMAC-SHA256(secreto, "<timestamp>.<cuerpo>"). Se rechazan firmas con más de
// STRIPE_WEBHOOK_TOLERANCE_SECONDS de antigüedad (por defecto 300 s) para evitar repeticiones.

export function signStripePayload(rawBody, timestamp, secret = config.stripe.webhookSecret) {
  if (!secret) return '';
  return crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
}

export function verifyStripeSignature(rawBody, header, opts = {}) {
  const secret = opts.secret ?? config.stripe.webhookSecret;
  const tolerance = opts.toleranceSeconds ?? config.stripe.webhookToleranceSeconds;
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  if (!secret || !header) return false;
  let timestamp = null;
  const signatures = [];
  for (const part of String(header).split(',')) {
    const item = part.trim();
    const eq = item.indexOf('=');
    if (eq <= 0) continue;
    const key = item.slice(0, eq).trim();
    const value = item.slice(eq + 1).trim();
    if (key === 't') timestamp = value;
    else if (key === 'v1' && value) signatures.push(value);
  }
  if (!timestamp || !/^\d+$/.test(timestamp) || !signatures.length) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return false;
  if (tolerance > 0 && Math.abs(now - ts) > tolerance) return false;
  const expected = Buffer.from(signStripePayload(rawBody, timestamp, secret), 'utf8');
  let valid = false;
  for (const sig of signatures) {
    const candidate = Buffer.from(sig, 'utf8');
    if (candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected)) valid = true;
  }
  return valid;
}

// Normaliza estados de la pasarela genérica a los que entiende la tienda.
export function normalizeWebhookStatus(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (['expired', 'expirado', 'expired_session'].includes(s)) return 'expirado';
  if (['paid', 'approved', 'completed', 'succeeded', 'success', 'pagado'].includes(s)) return 'pagado';
  if (['failed', 'declined', 'rejected', 'error', 'canceled', 'cancelled', 'fallido'].includes(s)) return 'fallido';
  if (['refunded', 'reversed', 'reembolsado', 'reverted'].includes(s)) return 'reembolsado';
  if (['pending', 'processing', 'pendiente'].includes(s)) return 'pendiente';
  return null;
}

// ── Stripe: creación de la sesión de Checkout ──

export async function createStripeCheckoutSession({
  orderCode,
  amount,
  currency = config.currency,
  customerEmail = '',
  description = '',
  successUrl,
  cancelUrl,
  metadata = {},
}) {
  if (!stripeConfigured()) return { ok: false, error: 'stripe_not_configured' };
  const cents = Math.round(Number(amount) * 100);
  if (!Number.isFinite(cents) || cents <= 0) return { ok: false, error: 'invalid_amount' };
  const expiresAt = Math.floor(Date.now() / 1000) + config.stripe.sessionMinutes * 60;
  const params = new URLSearchParams();
  params.set('mode', 'payment');
  params.set('success_url', successUrl);
  params.set('cancel_url', cancelUrl);
  params.set('client_reference_id', orderCode);
  if (customerEmail) params.set('customer_email', customerEmail);
  params.set('line_items[0][quantity]', '1');
  params.set('line_items[0][price_data][currency]', String(currency || 'USD').toLowerCase());
  params.set('line_items[0][price_data][unit_amount]', String(cents));
  params.set('line_items[0][price_data][product_data][name]', `Pedido ${orderCode}`);
  if (description) params.set('line_items[0][price_data][product_data][description]', String(description).slice(0, 300));
  params.set('metadata[order_code]', orderCode);
  for (const [key, value] of Object.entries(metadata || {})) {
    if (value !== undefined && value !== null && value !== '') params.set(`metadata[${key}]`, String(value).slice(0, 200));
  }
  params.set('payment_intent_data[metadata][order_code]', orderCode);
  params.set('locale', 'es');
  params.set('expires_at', String(expiresAt));

  let res;
  try {
    res = await fetch(`${config.stripe.apiBase}/v1/checkout/sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.stripe.secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': `nv-${orderCode}-${Date.now()}`,
      },
      body: params.toString(),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    const reason = err?.name === 'TimeoutError' ? 'timeout' : 'network_error';
    return { ok: false, error: reason, detail: String(err?.message || err).slice(0, 200) };
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || typeof data.url !== 'string' || !/^https?:\/\//i.test(data.url)) {
    const detail = data?.error?.message || data?.message || `HTTP ${res.status}`;
    return {
      ok: false,
      error: String(data?.error?.code || data?.error?.type || `http_${res.status}`).slice(0, 60),
      detail: String(detail).slice(0, 200),
      status: res.status,
    };
  }
  return { ok: true, id: String(data.id || ''), url: data.url, expiresAt: data.expires_at || expiresAt };
}

// Expira una sesión de Checkout abierta (al cancelar el pedido desde el panel o por caducidad).
// Best-effort: si Stripe no responde o la sesión ya no está abierta, devuelve { ok:false }.
export async function expireStripeCheckoutSession(sessionId) {
  const id = String(sessionId || '').trim();
  if (!stripeConfigured() || !/^cs_[A-Za-z0-9_]+$/.test(id)) return { ok: false, error: 'not_applicable' };
  try {
    const res = await fetch(`${config.stripe.apiBase}/v1/checkout/sessions/${encodeURIComponent(id)}/expire`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.stripe.secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: '',
      signal: AbortSignal.timeout(5000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: String(data?.error?.code || `http_${res.status}`).slice(0, 60) };
    return { ok: true, status: String(data?.status || '') };
  } catch (err) {
    return { ok: false, error: err?.name === 'TimeoutError' ? 'timeout' : 'network_error' };
  }
}

// Traduce un evento de Stripe a la operación interna de la tienda.
// Devuelve null si el evento no afecta a ningún pedido (se responde 200 para que Stripe no reintente).
export function parseStripeEvent(event) {
  const type = String(event?.type || '');
  const obj = event?.data?.object || {};
  const orderCode = String(obj.client_reference_id || obj.metadata?.order_code || '').trim().toUpperCase();
  const paymentRef = String(obj.payment_intent || (type.startsWith('checkout.session.') ? obj.id : '') || '').trim();
  switch (type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const paid = ['paid', 'no_payment_required'].includes(String(obj.payment_status || '').toLowerCase());
      return { orderCode, status: paid ? 'pagado' : null, paymentRef };
    }
    case 'checkout.session.async_payment_failed':
      return { orderCode, status: 'fallido', reason: 'El pago con tarjeta fue rechazado.', paymentRef };
    case 'checkout.session.expired':
      return { orderCode, status: 'expirado', reason: 'La sesión de pago expiró sin completarse.', paymentRef };
    case 'payment_intent.payment_failed':
      return { orderCode, status: 'fallido', reason: 'El pago con tarjeta fue rechazado.', paymentRef };
    case 'charge.refunded': {
      // Solo el reembolso total cambia el estado del pedido; los parciales se ignoran.
      if (obj.refunded !== true) return { orderCode, status: null, paymentRef };
      return { orderCode, status: 'reembolsado', paymentRef };
    }
    default:
      return null;
  }
}
