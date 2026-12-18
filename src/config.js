import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

const isProduction = process.env.NODE_ENV === 'production';
const envFlag = (name, fallback = false) => {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

// Configuración de la tienda. Cambia aquí la marca, el envío o los umbrales.
export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '127.0.0.1',
  dataDir: process.env.DATA_DIR || path.join(ROOT_DIR, 'data'),
  publicDir: path.join(ROOT_DIR, 'public'),
  isProduction,
  // En producción se desactiva el modo demo (cuentas y datos de ejemplo visibles).
  demoMode: envFlag('DEMO_MODE', !isProduction),
  // Solo activar TRUST_PROXY si el proxy inverso SOBRESCRIBE X-Forwarded-Proto.
  trustProxy: envFlag('TRUST_PROXY', false),
  // En producción la cookie se marca Secure por defecto (requiere HTTPS).
  cookieSecure: envFlag('COOKIE_SECURE', isProduction),
  hsts: envFlag('HSTS', isProduction),
  sessionDays: 30,
  cookieName: 'nv_session',
  // Datos de marca que el frontend consume desde /api/config
  brand: {
    name: 'Nuvora',
    tagline: 'Todo lo que buscas, en un solo lugar.',
    email: 'hola@nuvora.shop',
    phone: '+1 (555) 012-3456',
    address: 'Av. Central 245, Ciudad Demo',
    instagram: '@nuvora.shop',
  },
  currency: 'USD',
  locale: 'es-MX',
  shipping: {
    flat: 6.9,
    freeFrom: 50,
  },
  lowStockThreshold: 5,
  featuredLimit: 8,
  // URL pública de la tienda (se usa en los enlaces de correo y en las URLs de retorno de la pasarela).
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  // Pagos: en producción NO se marca como pagado un cargo de tarjeta sin pasarela real.
  // SIMULATE_PAYMENTS=1 mantiene el comportamiento de demo (solo para desarrollo).
  simulatePayments: envFlag('SIMULATE_PAYMENTS', !isProduction),
  // Pasarela genérica: secreto compartido para validar webhooks (HMAC-SHA256, cabecera X-Payment-Signature).
  paymentWebhookSecret: process.env.PAYMENT_WEBHOOK_SECRET || '',
  // Nombre de la pasarela genérica (solo informativo; con Stripe se muestra "stripe").
  paymentProvider: process.env.PAYMENT_PROVIDER || 'pasarela',
  // Stripe Checkout (opcional). Con STRIPE_SECRET_KEY y STRIPE_WEBHOOK_SECRET definidos:
  //  · el checkout con tarjeta crea una sesión de pago alojada en Stripe y redirige al cliente;
  //  · el webhook firmado (Stripe-Signature) confirma el cobro, el fallo, la expiración o el reembolso.
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || '',
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
    apiBase: (process.env.STRIPE_API_BASE || 'https://api.stripe.com').replace(/\/+$/, ''),
    webhookToleranceSeconds: Math.max(0, Number(process.env.STRIPE_WEBHOOK_TOLERANCE_SECONDS || 300)),
    // Minutos que vive la sesión de pago (entre 30 y 1439; Stripe admite de 30 min a 24 h).
    sessionMinutes: Math.min(1439, Math.max(30, Number(process.env.STRIPE_SESSION_MINUTES || 60))),
  },
  // Datos para transferencias bancarias (se incluyen en el correo de confirmación y en la vista del pedido).
  bankTransfer: {
    bank: process.env.BANK_NAME || 'Banco Demo',
    holder: process.env.BANK_HOLDER || 'Nuvora Store S.A.',
    account: process.env.BANK_ACCOUNT || '0000 0000 0000 0000',
    clabe: process.env.BANK_CLABE || '000000000000000000',
  },
  // Tamaño de página por defecto en los listados del panel.
  adminPageSize: Math.min(100, Math.max(5, Number(process.env.ADMIN_PAGE_SIZE || 50))),
  // Correo transaccional (opcional). Con RESEND_API_KEY el envío es real; sin ella el
  // mensaje se registra por consola (solo útil en desarrollo).
  mailApiKey: process.env.RESEND_API_KEY || '',
  mailFrom: process.env.MAIL_FROM || 'Nuvora <no-reply@nuvora.shop>',
  mailReplyTo: process.env.MAIL_REPLY_TO || '',
  mailApiBase: (process.env.RESEND_API_BASE || 'https://api.resend.com').replace(/\/+$/, ''),
  mailTimeoutMs: Math.min(30000, Math.max(1000, Number(process.env.MAIL_TIMEOUT_MS || 8000))),
  // Copia oculta de los pedidos (avisos internos de nuevo pedido y pago confirmado). Vacío = desactivado.
  orderNotifyEmail: process.env.ORDER_NOTIFY_EMAIL || '',
  // Verificación de correo al registrarse (requiere un proveedor de correo configurado).
  requireEmailVerification: envFlag('REQUIRE_EMAIL_VERIFICATION', false),
  // Reserva de stock para pedidos sin pago verificado (contra entrega / transferencia).
  reservationHours: Number(process.env.RESERVATION_HOURS || 48),
  maxUnpaidOrdersPerEmail: Number(process.env.MAX_UNPAID_ORDERS || 3),
  // Respaldos automáticos de la base de datos.
  backupKeep: Number(process.env.BACKUP_KEEP || 7),
  backupIntervalHours: Number(process.env.BACKUP_INTERVAL_HOURS || 24),
  // Credenciales que se crean la primera vez que se inicializa la base de datos.
  seedAdmin: {
    name: 'Administrador',
    email: process.env.ADMIN_EMAIL || 'admin@nuvora.shop',
    password: process.env.ADMIN_PASSWORD || 'Admin123!',
  },
  seedCustomer: {
    name: 'Diego Cliente',
    email: 'cliente@nuvora.shop',
    password: 'Cliente123!',
  },
};

export const dbPath = path.join(config.dataDir, 'store.db');
