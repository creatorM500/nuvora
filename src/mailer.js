// Envío de correo transaccional (opcional).
// Con RESEND_API_KEY configurado usa la API de Resend; sin ella, en desarrollo
// el mensaje se imprime por consola para poder probar el flujo completo.
// Cualquier fallo (red, timeout, respuesta del proveedor) se devuelve como resultado,
// nunca lanza una excepción para no romper la operación que originó el correo.
import { config } from './config.js';

export function mailEnabled() {
  return Boolean(config.mailApiKey && config.mailFrom);
}

export function mailProviderLabel() {
  return mailEnabled() ? 'resend' : 'console';
}

export async function sendMail({ to, subject, text, html, replyTo }) {
  const payload = { from: config.mailFrom, to: [to], subject, text, html: html || text };
  const reply = replyTo || config.mailReplyTo;
  if (reply) payload.reply_to = reply;
  if (!mailEnabled()) {
    console.log(`\n[correo simulado] Para: ${to}\n  Asunto: ${subject}\n${text}\n`);
    return { delivered: false, simulated: true };
  }
  let res;
  try {
    res = await fetch(`${config.mailApiBase}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.mailApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(config.mailTimeoutMs),
    });
  } catch (err) {
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    console.error('[correo] No se pudo conectar con el proveedor:', err?.name || err?.message || err);
    return {
      delivered: false,
      simulated: false,
      error: timeout ? 'El proveedor de correo tardó demasiado en responder.' : 'No se pudo conectar con el proveedor de correo.',
    };
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const detail = data?.message || data?.error?.message || data?.error || '';
    console.error('[correo] Error del proveedor:', res.status, String(detail).slice(0, 200));
    return { delivered: false, simulated: false, error: `El proveedor de correo respondió con error (${res.status}).` };
  }
  return { delivered: true, simulated: false, id: data?.id ? String(data.id) : null };
}
