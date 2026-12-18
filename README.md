# Nuvora — tienda en línea completa (frontend + backend + base de datos + panel de administración)

Tienda de catálogo general (estilo Amazon / eBay) con una interfaz limpia y clara, 100 % en español.
**Nuvora** es el nombre de marca de ejemplo: se puede cambiar en un solo archivo (ver [Personalización](#personalización-y-rebranding)).

- **Backend:** Node.js puro (sin dependencias externas, no hace falta `npm install`).
- **Base de datos:** SQLite integrado en Node (`node:sqlite`), persistida en `data/store.db`.
- **Frontend:** SPA en JavaScript vanilla (módulos ES) + CSS propio, sin frameworks ni CDN de scripts.
- **Panel de administración:** productos, pedidos, clientes, cupones, **integraciones** (pagos y correo), auditoría y respaldos.
- **Pagos:** **Stripe Checkout** (pago alojado) con webhook firmado, pasarela genérica por HMAC y simulación solo en desarrollo.
- **Correo transaccional:** envío real con **Resend** (plantillas HTML + texto), registro de los últimos 500 envíos en `email_log` y correo de prueba desde el panel.

---

## 1. Puesta en marcha

Requisitos: **Node.js 24 o superior** (recomendado; funciona desde 22.5, donde `node:sqlite` es experimental).
Comprueba tu versión con `node -v`.

```bash
cd nuvora
node server.js
```

Abre <http://127.0.0.1:3000>. La primera vez que arranca, crea la base de datos automáticamente con el catálogo de demostración (42 productos, 8 categorías, cupones, reseñas, clientes y pedidos de ejemplo).

También puedes usar los scripts de `package.json`:

| Comando | Qué hace |
| --- | --- |
| `npm start` | Igual que `node server.js`. |
| `npm run dev` | Arranca con recarga automática (`node --watch`). |
| `npm run reset-db` | **Borra** la base de datos y la regenera con los datos de ejemplo (detén el servidor antes). |
| `npm run fetch-images` | Vuelve a descargar las fotos de ejemplo desde Unsplash (requiere internet; solo es para desarrollo). |
| `npm run check` | Comprueba la sintaxis de todos los ficheros del servidor (incluye `emails.js` y `notifications.js`). |
| `npm run test:api` | Batería funcional de la API (51 comprobaciones; requiere el servidor en marcha). |
| `npm run test:seguridad` | Batería de seguridad (31 comprobaciones; requiere el servidor en marcha). |
| `npm run test:seguridad-2` | Batería de la segunda ronda (41 comprobaciones; requiere el servidor en marcha). |
| `npm run test:produccion` | Batería en modo producción (20 comprobaciones; levanta su propio servidor). |
| `npm run test:pasarela` | Batería del webhook de la pasarela genérica (12 comprobaciones; levanta su propio servidor). |
| `npm run test:integraciones` | Batería de integraciones (93 comprobaciones; levanta su propio servidor y servidores falsos locales de Stripe y Resend, sin salir a Internet). |

Las baterías que levantan su propio servidor usan los puertos `3100` (producción), `3102` (pasarela) y `3104`/`3194`/`3195` (integraciones); si están ocupados, detén lo que los use o cámbialos con `TEST_PORT`, `TEST_STRIPE_PORT` y `TEST_RESEND_PORT`.

### Variables de entorno

| Variable | Por defecto | Descripción |
| --- | --- | --- |
| `PORT` | `3000` | Puerto HTTP. |
| `HOST` | `127.0.0.1` | Interfaz de escucha. Usa `0.0.0.0` en un servidor para aceptar conexiones externas. |
| `DATA_DIR` | `./data` | Carpeta donde se guarda `store.db`. |
| `ADMIN_EMAIL` | `admin@nuvora.shop` | Correo del administrador que se crea **la primera vez** (base de datos nueva). |
| `ADMIN_PASSWORD` | `Admin123!` | Contraseña del administrador que se crea la primera vez. |
| `NODE_ENV` | *(sin valor)* | Con `production` se activan las medidas estrictas: cookie `Secure`, HSTS, sin cuentas demo, pagos simulados desactivados y arranque bloqueado si el admin conserva la contraseña por defecto. |
| `DEMO_MODE` | `1` (desarrollo) / `0` (producción) | Muestra las cuentas de prueba en la pantalla de acceso y siembra datos ficticios (clientes, reseñas y pedidos de ejemplo). |
| `COOKIE_SECURE` | `1` en producción | Fuerza la marca `Secure` en la cookie de sesión (requiere HTTPS). |
| `TRUST_PROXY` | `0` | Actívalo **solo** si tu proxy inverso sobrescribe `X-Forwarded-Proto` y `X-Forwarded-For`; es lo que permite reconocer HTTPS y la IP real del cliente. |
| `HSTS` | `1` en producción | Envía `Strict-Transport-Security` cuando la conexión es HTTPS. |
| `PUBLIC_URL` | *(se deduce del host)* | URL pública de la tienda (sin barra final). Se usa en los enlaces de los correos, en las URLs de retorno de Stripe Checkout y para mostrar la URL del webhook en el panel. **Muy recomendable en producción** (sobre todo con Stripe y correo): si falta, se deduce del host de cada petición, que detrás de un proxy puede no ser el dominio público. |
| `STRIPE_SECRET_KEY` | *(vacío)* | Clave secreta de Stripe (`sk_live_…` / `sk_test_…`). Junto con `STRIPE_WEBHOOK_SECRET` activa **Stripe Checkout** (pago alojado). Si solo defines una de las dos, la tarjeta queda desactivada y el arranque avisa. |
| `STRIPE_WEBHOOK_SECRET` | *(vacío)* | Secreto de firma del webhook de Stripe (`whsec_…`). Valida la cabecera `Stripe-Signature` (HMAC-SHA256 + marca de tiempo). |
| `STRIPE_SESSION_MINUTES` | `60` | Duración de la sesión de Checkout en minutos (Stripe admite de 30 a 1439). |
| `STRIPE_WEBHOOK_TOLERANCE_SECONDS` | `300` | Tolerancia máxima (segundos) entre la marca de tiempo firmada y la hora del servidor. |
| `STRIPE_API_BASE` | `https://api.stripe.com` | URL base de la API de Stripe. Solo se cambia en pruebas (la batería de integraciones apunta a un servidor falso local). |
| `RESEND_API_KEY` | *(vacío)* | Clave de la API de Resend (`re_…`). Con ella los correos salen de verdad; sin ella se **simulan** (se guardan en `email_log` como `simulado` y se imprimen por consola; solo útil en desarrollo). |
| `MAIL_FROM` | `Nuvora <no-reply@nuvora.shop>` | Remitente de los correos transaccionales (debe ser un dominio verificado en Resend). |
| `MAIL_REPLY_TO` | *(vacío → correo de marca)* | Cabecera «Responder a» de los correos (`reply_to` en Resend). |
| `MAIL_TIMEOUT_MS` | `8000` | Tiempo límite por envío al proveedor (1000–30000 ms). Al vencer, el correo queda como `error` y no bloquea la petición. |
| `RESEND_API_BASE` | `https://api.resend.com` | URL base de Resend. Solo se cambia en pruebas. |
| `ORDER_NOTIFY_EMAIL` | *(vacío)* | Correo interno que recibe un aviso con cada pedido nuevo y cada pago confirmado (`admin_pedido` / `admin_pago`). Vacío = desactivado. |
| `BANK_NAME` · `BANK_HOLDER` · `BANK_ACCOUNT` · `BANK_CLABE` | `Banco Demo` · `Nuvora Store S.A.` · `0000 0000 0000 0000` · `000000000000000000` | Datos bancarios para pedidos por transferencia: se muestran en la página del pedido, en el correo de confirmación y en la pestaña Integraciones. |
| `REQUIRE_EMAIL_VERIFICATION` | `0` | Si vale `1` (y hay proveedor de correo), las cuentas nuevas deben verificar su correo antes de poder entrar. |
| `SIMULATE_PAYMENTS` | `1` (desarrollo) / `0` (producción) | En `0`, la tarjeta **nunca** marca un pedido como pagado sin una pasarela real configurada. |
| `PAYMENT_WEBHOOK_SECRET` | *(vacío)* | Secreto compartido con una pasarela **genérica** (HMAC-SHA256 en `X-Payment-Signature` / `X-Signature`). Si está vacío, ese webhook devuelve `503`. |
| `PAYMENT_PROVIDER` | `pasarela` | Nombre informativo de la pasarela genérica (en los logs y el panel). Con Stripe se muestra `stripe`. |
| `RESERVATION_HOURS` | `48` | Horas que se reserva el stock de un pedido cuyo pago no está confirmado (contra entrega, transferencia o tarjeta a la espera del webhook). |
| `MAX_UNPAID_ORDERS` | `3` | Pedidos sin pago simultáneos por correo (evita agotar el inventario con pedidos falsos). |
| `BACKUP_KEEP` | `7` | Número de copias de seguridad de la base de datos que se conservan. |
| `BACKUP_INTERVAL_HOURS` | `24` | Cada cuánto se crea una copia automática. |
| `ADMIN_PAGE_SIZE` | `50` | Registros por página en los listados del panel. |

Ejemplo en Linux/macOS:
`NODE_ENV=production DEMO_MODE=0 PORT=8080 HOST=0.0.0.0 ADMIN_PASSWORD='UnaClaveMuySegura!' PUBLIC_URL=https://tienda.example.com TRUST_PROXY=1 RESEND_API_KEY=re_xxx MAIL_FROM='Nuvora <no-reply@tienda.example.com>' ORDER_NOTIFY_EMAIL=pedidos@tienda.example.com STRIPE_SECRET_KEY=sk_live_xxx STRIPE_WEBHOOK_SECRET=whsec_xxx node server.js`
En Windows (cmd): `set NODE_ENV=production && set DEMO_MODE=0 && set ADMIN_PASSWORD=... && node server.js`; en PowerShell: `$env:NODE_ENV='production'; node server.js`.

> **Arranque en producción:** si `NODE_ENV=production` y el administrador conserva `Admin123!`, el servidor **no arranca** y avisa por consola. Define `ADMIN_PASSWORD` y regenera la base de datos (`npm run reset-db` con el servidor detenido) antes de publicar.

## 2. Cuentas de demostración

Solo existen cuando el **modo demo está activo** (`DEMO_MODE=1`, valor por defecto fuera de producción).

| Rol | Correo | Contraseña |
| --- | --- | --- |
| Administrador | `admin@nuvora.shop` | `Admin123!` |
| Cliente | `cliente@nuvora.shop` | `Cliente123!` |

En modo demo la pantalla de acceso muestra un aviso con esas credenciales y botones para rellenarlas automáticamente.

> **Importante antes de entregar a producción:** arranca con `NODE_ENV=production` y `DEMO_MODE=0`. En ese modo **no** se crean cuentas de cliente, reseñas ni pedidos de ejemplo, la pantalla de acceso no muestra credenciales y el servidor se niega a arrancar si el admin conserva la contraseña por defecto. `ADMIN_EMAIL` / `ADMIN_PASSWORD` solo se aplican al crear la base de datos desde cero; si ya existe, usa `npm run reset-db` con las variables ya definidas o crea una base nueva.

Los clientes adicionales (`jorge.vargas@example.com`, `camila.rios@example.com`, etc.) y los 9 pedidos de ejemplo son datos ficticios para que el panel y el historial de la cuenta tengan contenido. No son cuentas reales.

## 3. Qué incluye

### Tienda (cliente)

- **Inicio:** hero, barra de confianza, categorías, ofertas del día con contador, más vendidos, novedades, promociones por categoría, testimonios y boletín.
- **Catálogo (`#/tienda`):** búsqueda, filtros por categoría, precio mínimo/máximo, valoración, disponibilidad y ofertas, ordenación (relevancia, precio, valoración, novedades, más vendidos), paginación, chips de filtros activos y filtros sincronizados con la URL. En escritorio los filtros son una barra lateral; en móvil/tablet se abren en un panel deslizante.
- **Ficha de producto (`#/producto/:slug`):** galería, precio y descuento, stock, valoraciones, pestañas de descripción / características / reseñas, productos relacionados, favorito, cantidad, «Agregar al carrito» y «Comprar ahora».
- **Reseñas:** los clientes con sesión pueden publicar una reseña por producto (1–5 estrellas + comentario). Las reseñas de clientes que compraron el producto se marcan como **«Compra verificada»**. La valoración media se recalcula automáticamente.
- **Carrito lateral:** persistente (localStorage), precios y stock siempre recalculados en el servidor, aviso de cuánto falta para el envío gratis, control de cantidades, eliminación y sincronización con la ficha del producto.
- **Favoritos (`#/favoritos`):** lista guardada en el navegador, accesible también desde «Mi cuenta».
- **Checkout (`#/checkout`):** datos de contacto y envío, métodos de pago (tarjeta —solo si hay Stripe Checkout, pasarela o simulación—, contra entrega y transferencia), cupones, resumen en vivo, validación en cliente y servidor, y gestión de conflictos si el stock o el precio cambian mientras compras. **No se guardan datos personales en el navegador** (se eliminó el borrador automático de dirección y teléfono). Con **Stripe Checkout** los campos de tarjeta desaparecen: al confirmar se guarda el token del pedido, se vacía el carrito y se redirige a la página segura de Stripe; al volver, el pedido se abre en `#/pedido/:code?token=…`.
- **Pedido (`#/pedido/:code`):** confirmación, código de seguimiento copiable, línea de tiempo del estado, datos de envío y pago, artículos y totales. Se puede consultar con el código sin iniciar sesión: quien solo tiene el código ve una **vista pública** (estado, artículos y totales, sin datos personales); el titular de la cuenta o el enlace de confirmación de la compra (que lleva `?token=…`, se guarda en `sessionStorage` y no se expone en la vista pública) muestran el pedido completo. Si el pago sigue pendiente se muestra la **fecha límite de reserva de stock**, el botón **«Pagar ahora»** (cuando hay sesión de Stripe) y, en transferencias, los **datos bancarios** con la referencia del pedido. Al volver de Stripe con `?nuevo=1` la página consulta el estado cada 3 s (hasta 20 intentos) y se actualiza sola cuando el webhook confirma el pago; con `?pago=cancelado` avisa de que no hubo cargo y permite reintentar.
- **Cuenta (`#/cuenta`):** perfil, métricas (pedidos, total comprado, favoritos), historial de pedidos, favoritos y pestaña **Seguridad** (cambiar contraseña, activar/desactivar la verificación en dos pasos y reenviar la verificación de correo).
- **Acceso (`#/acceso`):** iniciar sesión / crear cuenta, validaciones, botones de demostración, **código de verificación en dos pasos**, **«¿olvvidaste tu contraseña?»**, formulario de contraseña nueva y confirmación del enlace de verificación de correo; redirección segura (`next` solo acepta rutas internas).
- **Boletín:** alta de correos desde el pie de página (se guarda en la tabla `newsletter`).

### Panel de administración (`#/admin`, solo rol `admin`)

- **Resumen:** ingresos (sin cancelados), pedidos, clientes, productos activos, gráfico de ventas de los últimos 7 días, pedidos recientes, stock bajo, productos más vendidos y accesos directos a cada pedido/producto.
- **Productos:** búsqueda, creación, edición, eliminación (con confirmación), activar/ocultar de la tienda, stock, precios, categoría, características, etiqueta y **subida de imagen** (se recorta y comprime en el navegador a 900×900 JPEG).
- **Pedidos:** búsqueda por código, cliente o correo, filtros por estado, detalle completo y cambio de estado con las reglas de negocio:
  - `pendiente → preparando → enviado → entregado`.
  - Al **cancelar** se repone el stock y, si el pedido estaba pagado, el pago pasa a **reembolsado**.
  - Al marcar como **entregado** un pedido contra entrega, el pago pasa a **pagado**.
  - Un pedido cancelado ya no se puede modificar; uno entregado solo puede pasar a cancelado (devolución). Cancelar pide doble confirmación.
- **Clientes:** listado de cuentas registradas con número de pedidos, total gastado, última compra y búsqueda.
- **Cupones:** alta, edición y activación/desactivación de códigos promocionales, con tipo (porcentaje o importe fijo), compra mínima, **límite de usos totales**, **límite de usos por cliente** y **fecha de caducidad** (el cupón queda activo hasta el final del día indicado).
- **Pedidos:** al cancelar un pedido, el administrador puede escribir el **motivo**, que ve el cliente en su página de pedido.
- **Integraciones (8.ª pestaña):** estado real de la configuración en tres tarjetas —**pagos con tarjeta** (modo efectivo, proveedor, Stripe configurado, URL del webhook, eventos admitidos, pedidos pendientes de pago y pagos confirmados en 24 h), **correo transaccional** (proveedor, remitente, «responder a», avisos internos, verificación obligatoria, tiempo límite y contadores de envíos/simulados/errores), **transferencias bancarias** y **últimos eventos de pago** (sesiones creadas, webhooks recibidos, ignorados o inválidos y pedidos expirados)—, formulario de **correo de prueba** (valida el destino, responde si se envió o se simuló y muestra el error del proveedor si falla) y **registro de correos** con búsqueda, filtro por estado (enviados / simulados / con error), paginación y recarga.
- **Auditoría:** registro de acciones sensibles (inicios de sesión, cambios de contraseña, activación de 2FA, creación de pedidos, cambios de estado, cupones, respaldos, correos de prueba y todos los eventos de pago: sesión creada, webhook válido/ignorado/inválido, pago fallido y pedido expirado) con actor, fecha e IP.
- **Respaldos:** listado de copias de seguridad de la base de datos, descarga y creación manual de una copia nueva. El servidor crea además una copia automática cada `BACKUP_INTERVAL_HOURS` y conserva las últimas `BACKUP_KEEP`.
- **Paginación:** los listados de productos, pedidos y clientes se paginan en el servidor (`page`, `limit`), sin cargar miles de registros en memoria.

### Reglas de negocio de ejemplo

| Concepto | Valor inicial | Dónde se cambia |
| --- | --- | --- |
| Envío plano | `$6.90` | `src/config.js` → `shipping.flat` |
| Envío gratis desde | `$50.00` | `src/config.js` → `shipping.freeFrom` |
| Umbral de stock bajo | `5` unidades | `src/config.js` → `lowStockThreshold` |
| Moneda / formato | USD, `$1,234.56` | `src/config.js` → `currency`, `locale` |

**Cupones de ejemplo** (tabla `coupons`, se crean desde `src/seed-data.js`):

| Código | Efecto | Mínimo de compra | Usos | Límite por cliente |
| --- | --- | --- | --- | --- |
| `BIENVENIDA10` | 10 % de descuento | `$30.00` | 500 | 1 |
| `ENVIOGRATIS` | `$6.90` de descuento (envío gratis) | `$20.00` | sin límite | sin límite |

El descuento se calcula sobre el subtotal, el envío se calcula sobre el subtotal menos el descuento y el total nunca baja de cero. Todo se recalcula en el servidor al confirmar el pedido. Cada canje queda registrado en `coupon_redemptions`, de modo que los límites por cliente se aplican también a los invitados (por correo).

### Pagos

El modo efectivo se elige solo, por variables de entorno:

| Modo | Cuándo | Comportamiento |
| --- | --- | --- |
| **Stripe Checkout** | `STRIPE_SECRET_KEY` **y** `STRIPE_WEBHOOK_SECRET` definidos (con `PUBLIC_URL` apuntando a tu dominio público) | La tarjeta usa el **pago alojado de Stripe**: `POST /api/orders` crea una sesión `mode=payment` y devuelve `checkoutUrl`; el pedido queda `pendiente` / `pendiente` y el webhook firmado decide el resto. |
| **Pasarela genérica** | `PAYMENT_WEBHOOK_SECRET` definido (sin Stripe) | El pedido con tarjeta queda `pendiente`; el estado final lo decide el webhook `POST /api/payments/webhook` firmado con HMAC-SHA256. |
| **Simulación** | `SIMULATE_PAYMENTS=1` (por defecto fuera de producción) | La tarjeta se valida en el servidor y el pedido pasa a `pagado` / `preparando` al instante. **Solo para desarrollo y demos.** |
| **Sin pasarela** | Producción sin Stripe, sin secreto genérico y sin simulación | El pago con tarjeta **se rechaza** (`503`): nunca se marca un pedido como pagado sin cobrar. |

- **Tarjeta (simulación):** se validan número (13–19 dígitos), titular, vencimiento `MM/AA` (no vencida) y CVV en el servidor. **No se almacena ningún dato de tarjeta** (tampoco los 4 últimos dígitos). Con Stripe Checkout esos campos ni siquiera se piden en la tienda: la tarjeta se introduce en la página de Stripe.
- **Contra entrega:** el pedido queda `pendiente` / `pendiente` y el pago se cobra al marcar «entregado».
- **Transferencia:** el pedido queda `pendiente` / `pendiente` hasta que el administrador lo marque como pagado. Los datos bancarios (`BANK_*`) se muestran en la página del pedido y en el correo de confirmación.
- **Reserva de stock:** todo pedido sin pago confirmado (contra entrega, transferencia o tarjeta a la espera del webhook) **reserva** el inventario `RESERVATION_HOURS` horas. Si no se confirma el pago, el pedido se cancela solo y el stock vuelve al catálogo. Además, un mismo correo no puede dejar más de `MAX_UNPAID_ORDERS` pedidos pendientes al día.

#### Stripe Checkout (recomendado)

1. Crea una cuenta en Stripe y copia tu **clave secreta** (`STRIPE_SECRET_KEY`).
2. Define `PUBLIC_URL` con tu dominio público (`https://tienda.example.com`), la clave secreta y `STRIPE_WEBHOOK_SECRET` (lo obtienes en el paso 4).
3. En el panel de Stripe → **Developers → Webhooks**, añade un endpoint `https://tu-dominio/api/payments/webhook`.
4. Selecciona estos **6 eventos**: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `payment_intent.payment_failed` y `charge.refunded`. Copia el **signing secret** (`whsec_…`) a `STRIPE_WEBHOOK_SECRET`.
5. Opcional: ajusta `STRIPE_SESSION_MINUTES` (60 por defecto) y `STRIPE_WEBHOOK_TOLERANCE_SECONDS` (300 por defecto).

**Qué hace la tienda con cada evento:**

| Evento | Efecto |
| --- | --- |
| `checkout.session.completed` / `checkout.session.async_payment_succeeded` | Si `payment_status` es `paid` o `no_payment_required`, marca el pedido **pagado** y en **preparando**, libera la reserva, guarda el `payment_intent` como referencia y envía el correo de pago confirmado. Si aún no está pagado (método diferido), lo ignora. |
| `checkout.session.async_payment_failed` / `payment_intent.payment_failed` | Deja el pedido pendiente y guarda el motivo del rechazo (`cancel_reason`); el cliente puede reintentar con «Pagar ahora». |
| `checkout.session.expired` | Cancela el pedido pendiente, repone el stock, limpia el enlace de pago y envía el correo de cancelación («La sesión de pago expiró sin completarse.»). |
| `charge.refunded` | Si el reembolso es total (`refunded: true`), pasa el pago a **reembolsado**. Los reembolsos parciales se ignoran. |
| Cualquier otro evento o pedido inexistente | Responde `200 { ok: true, ignored }` (para que Stripe no reintente) y lo registra en auditoría como ignorado o desconocido. |

- **Creación de la sesión:** `POST /api/orders` con `payment.method = "card"` envía a Stripe el importe total (en centavos), moneda `usd`, `client_reference_id`, `metadata[order_code]`, `payment_intent_data[metadata][order_code]`, `expires_at` y las URLs de retorno `success_url` (`/#/pedido/CODE?token=…&nuevo=1`) y `cancel_url` (`/#/pedido/CODE?token=…&pago=cancelado`). Se guarda `payment_ref` (id de la sesión) y `payment_url`.
- **Si Stripe falla al crear la sesión:** se hace **rollback completo** (se borra el pedido, se repone el stock y no se envía ningún correo) y se responde `502` con un mensaje claro; no se realiza ningún cargo.
- **Seguridad del webhook:** se verifica `Stripe-Signature` con HMAC-SHA256 sobre `${t}.${cuerpoCrudo}`, comparación en tiempo constante, tolerancia de 300 s (`STRIPE_WEBHOOK_TOLERANCE_SECONDS`) y rechazo `401` si falta o no coincide. Es idempotente: un evento repetido no duplica correos ni stock.
- **Cancelar desde el panel:** si el pedido pendiente tiene una sesión `cs_…` abierta, el servidor pide a Stripe **expirarla** (`POST /v1/checkout/sessions/:id/expire`, best-effort) además de reponer el stock y avisar al cliente.
- **Privacidad:** `checkoutUrl` viaja en la respuesta de creación y en la vista completa del pedido (con token), pero **nunca** en la vista pública ni en la API pública de productos.

#### Pasarela genérica (Mercado Pago, PayPal, etc.)

1. Define `PAYMENT_WEBHOOK_SECRET` y `PAYMENT_PROVIDER` (sin `STRIPE_SECRET_KEY`).
2. Configura la pasarela para que notifique a `POST /api/payments/webhook` con la cabecera `X-Payment-Signature: sha256=<HMAC-SHA256 del cuerpo con el secreto>` (también se acepta `X-Signature`). El cuerpo esperado es `{ "orderCode": "NV-XXXXXX", "status": "paid|failed|refunded|expired|pending", "transactionId": "..." }`.
3. En `POST /api/orders` (`server.js`), antes de insertar el pedido, crea la intención de pago con la pasarela y redirige al cliente. El resto del flujo (stock, cupones, envío, panel, correos) no necesita cambios.

El webhook rechaza firmas inválidas (`401`), no marca pedidos cancelados y libera la reserva al confirmar el pago. Si envías `Stripe-Signature` y Stripe no está configurado, se usa la rama de Stripe; sin esa cabecera se usa la pasarela genérica.

### Correo transaccional

Con `RESEND_API_KEY` los correos se envían de verdad a través de [Resend](https://resend.com) (`POST /emails`); sin la clave se **simulan** (se imprimen por consola y quedan en el registro como `simulado`). El remitente es `MAIL_FROM` (debe ser un dominio verificado en Resend) y «responder a» es `MAIL_REPLY_TO` o el correo de marca.

**Correos implementados** (plantillas HTML con diseño de marca + versión en texto plano en `src/emails.js`; todos los datos dinámicos se escapan):

| Tipo (`kind`) | Cuándo se envía |
| --- | --- |
| `verificacion` | Registro con `REQUIRE_EMAIL_VERIFICATION=1` o reenvío de verificación. |
| `reset_password` | Solicitud de recuperación de contraseña (enlace con token de un solo uso). |
| `password_cambiado` | Aviso tras cambiar o restablecer la contraseña. |
| `bienvenida` | Al crear una cuenta (si no se exige verificación). |
| `boletin` | Alta nueva en el boletín (solo la primera vez; repetir no duplica). |
| `pedido_confirmacion` | Al crear un pedido (incluye enlace de pago si usa Stripe Checkout, o los datos bancarios si es transferencia). |
| `admin_pedido` | Aviso interno a `ORDER_NOTIFY_EMAIL` con cada pedido nuevo. |
| `pago_confirmado` | Cuando el webhook confirma el cobro; `admin_pago` avisa también al correo interno (una sola vez por pedido). |
| `pedido_preparando` · `pedido_enviado` · `pedido_entregado` · `pedido_cancelado` | Cambios de estado desde el panel (incluye el motivo si se cancela). |
| `prueba` | Correo de prueba lanzado desde el panel (pestaña Integraciones). |

- **Registro `email_log`:** cada envío (real, simulado o fallido) se guarda con destinatario, tipo, asunto, estado (`enviado` / `simulado` / `error`), proveedor, id del proveedor, error y fecha. Se conservan los **últimos 500**; se consulta desde la pestaña **Integraciones** y en `GET /api/admin/emails`.
- **Sin bloqueos:** los envíos son best-effort y nunca tumban la petición que los origina. Con proveedor, un fallo de red o un código de error HTTP dejan el registro en `error` con el detalle. Tiempo límite por envío: `MAIL_TIMEOUT_MS`.
- **Ajustes del panel:** en **Integraciones** puedes ver el estado del proveedor, los contadores y el registro, y enviar un correo de prueba (máximo 5 cada 10 minutos por administrador; destino inválido `400`; fallo del proveedor `502`; queda en auditoría como `integration.test_email`).

## 4. Personalización y rebranding

### Marca, contacto y envíos — `src/config.js`

```js
brand: {
  name: 'Nuvora',
  tagline: 'Todo lo que buscas, en un solo lugar.',
  email: 'hola@nuvora.shop',
  phone: '+1 (555) 012-3456',
  address: 'Av. Central 245, Ciudad Demo',
  instagram: '@nuvora.shop',
},
```

El frontend lee estos datos de `GET /api/config`, así que el nombre, el lema y el contacto se actualizan en toda la tienda (cabecera, pie, títulos de página, correo del boletín, etc.) sin tocar el HTML. Algunos textos fijos del pie (la línea de copyright «© Nuvora…» y la lista «Compra con confianza») están directamente en `public/index.html`; ahí también están el `<title>` inicial y el icono de la pestaña es `public/favicon.svg`.

### Colores y tipografía — `public/css/base.css`

Las variables CSS globales están al inicio de `public/css/base.css` (`:root`), por ejemplo `--brand`, `--ink`, `--bg`. La tipografía usa la **pila de fuentes del sistema** (`ui-sans-serif`, `system-ui`, `Segoe UI`, `Roboto`…): no se carga ninguna fuente externa, así que la tienda funciona sin CDN de terceros y sin riesgo de SRI. Si prefieres una tipografía de marca, aloja los archivos `.woff2` en `public/fonts/` y declara un `@font-face` local.

### Catálogo y datos de ejemplo — `src/seed-data.js`

Ahí están las 8 categorías, los 42 productos (nombre, slug, categoría, precio, precio anterior, stock, etiqueta, descripción, características e imagen), los cupones, las plantillas de reseñas y los pedidos de ejemplo. Para **vaciar la tienda y empezar con tu catálogo real**, edita `src/seed-data.js` y ejecuta `npm run reset-db` (detén el servidor antes), o crea/edita productos directamente desde el panel.

Las fotos de producto están en `public/img/products/<slug>.jpg` (900×900). Puedes reemplazarlas por las tuyas con el mismo nombre o subirlas desde el panel (se guardan como `upload-<marca-de-tiempo>-<código>.<ext>` en la misma carpeta).

### Datos bancarios, marca y textos de correo

Los datos de transferencia se cambian con `BANK_NAME`, `BANK_HOLDER`, `BANK_ACCOUNT` y `BANK_CLABE` (se muestran en la página del pedido, en el correo de confirmación y en la pestaña **Integraciones**). Los textos de marca de los correos (nombre, lema, URL de la tienda, correo de contacto) se toman de `src/config.js` y de `PUBLIC_URL`; las plantillas están en `src/emails.js`.

### Base de datos — `src/db.js`

Esquema SQLite creado automáticamente: `users`, `sessions`, `categories`, `products`, `reviews`, `orders`, `order_items`, `coupons`, `coupon_redemptions`, `newsletter`, `audit_log`, `rate_limits`, `password_resets`, `email_tokens` y `email_log`. En `orders` se añadieron `payment_ref` (id de la sesión de Stripe o del `payment_intent`) y `payment_url` (enlace de pago mientras está pendiente). Las migraciones son innecesarias en una instalación nueva: si cambias el esquema, borra `data/` (o usa `DATA_DIR`) y deja que se regenere. Si actualizas desde una versión anterior, el servidor añade las columnas y tablas nuevas automáticamente y invalida las sesiones antiguas (sus tokens estaban en claro).

## 5. Estructura del proyecto

```text
nuvora/
├── server.js                # Servidor HTTP + API REST + estáticos + cabeceras de seguridad
├── package.json
├── README.md
├── SECURITY.md              # Informe de auditoría de seguridad y correcciones aplicadas
├── .gitignore
├── data/
│   ├── store.db             # Base de datos SQLite (se crea sola; no versionar)
│   └── backups/             # Copias de seguridad automáticas de la base de datos
├── docs/auditoria/          # Informes de los auditores y 6 baterías de prueba
├── scripts/
│   ├── reset-db.js          # Regenera la base de datos con los datos de ejemplo
│   └── fetch-images.mjs     # Descarga fotos de ejemplo desde Unsplash (solo desarrollo)
├── src/
│   ├── config.js            # Marca, envíos, umbrales, variables de entorno y credenciales semilla
│   ├── auth.js              # scrypt, tokens de sesión, cookies, utilidades
│   ├── db.js                # Conexión SQLite, esquema, siembra y cálculos (envío, cupones)
│   ├── errors.js            # Error HTTP compartido
│   ├── rate-limit.js        # Límite de peticiones persistente en SQLite
│   ├── totp.js              # Verificación en dos pasos (TOTP, RFC 6238) sin dependencias
│   ├── mailer.js            # Envío de correo (Resend) con tiempo límite, modo simulado y consola
│   ├── emails.js            # Plantillas HTML + texto de todos los correos transaccionales
│   ├── notifications.js     # Orquestación de correos, registro en email_log y poda (500)
│   ├── backup.js            # Copias de seguridad automáticas de la base de datos
│   ├── payments.js          # Pagos: Stripe Checkout, webhook firmado, pasarela genérica y simulación
│   └── seed-data.js         # Categorías, productos, cupones, reseñas y pedidos de ejemplo
└── public/
    ├── index.html           # Shell de la SPA
    ├── favicon.svg
    ├── css/
    │   ├── base.css         # Variables, resets, cabecera, botones, modales, toasts
    │   ├── shop.css         # Inicio, catálogo, ficha de producto, carrito
    │   ├── pages.css        # Checkout, pedido, acceso, cuenta, favoritos
    │   └── admin.css        # Panel de administración + reglas responsive globales
    ├── img/products/        # 42 fotos + placeholder.svg + imágenes subidas desde el panel
    └── js/
        ├── main.js          # Enrutador hash, navegación, búsqueda, menú móvil
        ├── api.js           # Cliente fetch con manejo de errores
        ├── store.js         # Estado global (usuario, config, carrito, favoritos) y eventos
        ├── cart.js          # Carrito lateral y contador
        ├── ui.js            # Helpers DOM, toasts, modales, formato, render de pedidos
        ├── icons.js         # Iconos SVG propios
        └── views/
            ├── home.js      ├── catalog.js   ├── product.js   ├── checkout.js
            ├── order.js     ├── auth.js      ├── account.js   ├── favorites.js
            ├── admin.js     └── admin-tabs.js  (Productos, Pedidos y Clientes del panel)
```

## 6. API (resumen)

Todas las respuestas son JSON. Los errores devuelven `{ "error": "mensaje" }` con el código HTTP adecuado (`400`, `401`, `403`, `404`, `409`, `413`, `429`, `500`).

| Método y ruta | Acceso | Descripción |
| --- | --- | --- |
| `GET /api/config` | público | Marca, moneda, envíos, umbrales y categorías con conteo. |
| `GET /api/products` | público | Catálogo con `q`, `category`, `min`, `max`, `rating`, `inStock`, `onSale`, `featured`, `sort`, `page`, `limit`. |
| `GET /api/products/:slug` | público | Ficha, reseñas (marcando `mine`), desglose de estrellas y relacionados. |
| `POST /api/products/:slug/reviews` | cliente | Publica una reseña (`rating` 1–5, `comment` 5–700). |
| `POST /api/cart` | público | Recalcula precios, stock y totales; devuelve `issues` e `items` normalizados. |
| `POST /api/coupons/validate` | público | Valida un cupón contra un subtotal. |
| `POST /api/auth/register` · `login` · `logout` · `GET /api/auth/me` | — | Sesiones con cookie `nv_session`. `login` acepta `code` (TOTP) si la cuenta tiene 2FA. |
| `POST /api/auth/password/forgot` · `password/reset` · `password/change` | — | Recuperación de contraseña por correo (token de un solo uso, 60 min) y cambio con la sesión activa. |
| `POST /api/auth/verify-email` · `resend-verification` | — | Confirmación del correo de una cuenta nueva. |
| `POST /api/auth/totp/setup` · `totp/enable` · `totp/disable` | cliente | Verificación en dos pasos (TOTP). |
| `POST /api/orders` | público | Crea el pedido (transacción: valida stock, cupón, descuenta inventario). Con Stripe Checkout crea la sesión de pago y devuelve `order.checkoutUrl`; si Stripe falla hace rollback y responde `502`. Devuelve `409` con `issues` si algo cambió y un `publicToken` de seguimiento. |
| `GET /api/orders/mine` | cliente | Pedidos de la cuenta. |
| `GET /api/orders/:code` | público | Seguimiento por código (`NV-XXXXXX`). Con el `publicToken` (cabecera `X-Order-Token` o `?token=`) o con sesión del titular/admin devuelve el pedido completo (incluido `checkoutUrl` mientras está pendiente); sin ellos, una vista pública sin datos personales ni URL de pago. |
| `POST /api/payments/webhook` | pasarela | Webhook de pagos. Con `Stripe-Signature` valida la firma de Stripe (HMAC-SHA256, tolerancia de 300 s) y procesa los 6 eventos de Checkout; sin ella usa la pasarela genérica (`X-Payment-Signature` / `X-Signature`). Responde `200 { ok: true, ignored }` a eventos no gestionados o pedidos inexistentes y `401` a firmas inválidas. |
| `POST /api/newsletter` | público | Alta en el boletín. |
| `GET /api/admin/stats` | admin | Métricas del panel. |
| `GET/POST /api/admin/products`, `PUT/DELETE /api/admin/products/:id` | admin | Gestión de productos (listado paginado). |
| `POST /api/admin/upload` | admin | Sube una imagen (JPG/PNG/WebP en base64, máx. 3 MB, cuota de 250 MB) y devuelve `{ url }`. |
| `GET /api/admin/orders` · `PUT /api/admin/orders/:id/status` | admin | Pedidos paginados (filtros `status`, `q`) y cambio de estado con reposición de stock y reembolso. |
| `GET /api/admin/customers` | admin | Clientes con métricas de compra (paginado, filtro `q`). |
| `GET/POST /api/admin/coupons`, `PATCH /api/admin/coupons/:code` | admin | Gestión de cupones (límites de uso y caducidad). |
| `GET /api/admin/integrations` | admin | Estado de integraciones: modo de pago, proveedor, Stripe, URL del webhook, eventos, contadores de pagos, estado del correo con estadísticas, datos bancarios, URL pública y últimos 20 eventos de pago. |
| `GET /api/admin/emails` | admin | Registro de correos paginado (`page`, `limit`, `status`, `q`) con estadísticas. |
| `POST /api/admin/integrations/test-email` | admin | Envía un correo de prueba a `{ to }` (rate limit 5/10 min por admin; `400` destino inválido; `502` si el proveedor falla; queda en auditoría). |
| `GET /api/admin/audit` | admin | Registro de auditoría paginado. |
| `GET/POST /api/admin/backups`, `GET /api/admin/backups/:name` | admin | Copias de seguridad: listado, creación manual y descarga. |

## 7. Seguridad

**Implementado y verificado**

- **Contraseñas:** `scrypt` con sal aleatoria por usuario y comparación en tiempo constante (`timingSafeEqual`). El hash se calcula de forma **asíncrona** (no bloquea el event loop) y un login con correo inexistente verifica contra un hash señuelo para no revelar por tiempo qué correos existen.
- **Sesiones:** token aleatorio de 32 bytes; en la base de datos se guarda **solo su hash SHA-256** (una copia de `store.db` no permite suplantar sesiones). Cookie `nv_session` `HttpOnly`, `SameSite=Lax`, `Path=/`, 30 días y `Secure` en producción. Sesiones caducadas se limpian solas.
- **CSRF:** las peticiones mutantes deben traer `Origin` (o `Referer`) del mismo host; si además hay cookie de sesión y no llega ninguno de los dos, la petición se rechaza con `403`.
- **Privacidad de los pedidos:** el código `NV-XXXXXX` da acceso a una **vista pública** (estado, artículos y totales). Los datos personales (nombre, correo, teléfono, dirección) solo se entregan al titular de la cuenta, al administrador o con el token de seguimiento que se devuelve al confirmar la compra.
- **XSS:** el frontend escapa todo el contenido dinámico (`escapeHtml`); el servidor envía una política CSP estricta (`script-src 'self'`, sin scripts inline, `object-src 'none'`) **en todas las respuestas** (HTML, API y errores) junto con `X-Content-Type-Options`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy` y `Permissions-Policy`.
- **SQL:** consultas parametrizadas en todo el backend; los `ORDER BY` salen de una lista blanca.
- **Validación:** todas las entradas se validan en servidor (registros, pedidos, productos, imágenes, códigos, cupones, límites de tamaño). Las peticiones con cuerpo mayor al límite responden `413` con JSON en vez de cortar la conexión.
- **Límite de peticiones:** **persistente en SQLite** (`rate_limits`), por lo que sobrevive a reinicios y se comparte entre instancias que usen la misma base de datos. Se aplica a login (por IP **y** por cuenta), registro, pedidos, consultas de pedido, cupones, reseñas, boletín, subidas, recuperación de contraseña, códigos de 2FA y correo de prueba del panel (5 cada 10 minutos por administrador).
- **Roles:** las rutas `/api/admin/*` exigen sesión con rol `admin`; la vista `#/admin` muestra «Acceso restringido» a clientes.
- **Subidas:** solo el administrador puede subir imágenes; se aceptan JPG, PNG y WebP reales (se comprueba por bytes mágicos, no por el MIME declarado), máximo 3 MB, nombre aleatorio, cuota de disco y límite de subidas por hora.
- **Datos en el navegador:** no se guardan direcciones, teléfonos ni correos (se eliminó el borrador del checkout). Los tokens de seguimiento de pedidos viven en `sessionStorage` y se borran al cerrar sesión.
- **Modo producción:** con `NODE_ENV=production` se desactiva el modo demo (sin cuentas ni datos de prueba visibles), se fuerza la cookie `Secure`, se envía HSTS y **el servidor no arranca si el administrador conserva la contraseña por defecto**.
- **Verificación en dos pasos (TOTP):** cada cuenta puede activar un secreto TOTP (compatible con Google Authenticator, 1Password, Authy). El código se valida en tiempo constante con una ventana de ±30 s y tiene su propio límite de intentos. Para desactivarlo se exige la contraseña y, si está activo, un código válido.
- **Recuperación de contraseña:** token aleatorio de un solo uso, guardado **hasheado** y con caducidad de 60 minutos. Al cambiarla se cierran **todas** las sesiones de la cuenta. La respuesta del endpoint es idéntica exista o no el correo (no enumera cuentas).
- **Verificación de correo:** token de un solo uso (hasheado, 60 min). Es opcional; se activa con `REQUIRE_EMAIL_VERIFICATION=1` y un proveedor de correo configurado.
- **Pagos honestos:** en producción la tienda **nunca** marca un pedido con tarjeta como pagado si no hay una pasarela real configurada (se rechaza con `503`). Con Stripe, la tienda no ve ni almacena datos de tarjeta (el pago ocurre en la página de Stripe) y solo el webhook firmado confirma el cobro.
- **Webhook de Stripe:** firma `Stripe-Signature` verificada con HMAC-SHA256 sobre `${t}.${cuerpoCrudo}` y `crypto.timingSafeEqual`, tolerancia de 300 s configurable, rechazo `401` si falta, está caducada o no coincide; los eventos desconocidos o de pedidos inexistentes responden `200` ignorado y quedan en auditoría. El procesamiento es idempotente (no duplica correos ni descuenta stock dos veces) y `checkoutUrl` nunca se expone en la vista pública del pedido.
- **Correo seguro:** las plantillas escapan todos los datos dinámicos; las claves de API viven solo en el servidor y nunca se devuelven al panel (solo se muestra el proveedor y si está habilitado). El correo de prueba exige sesión de administrador, CSRF y límite de intentos; los envíos tienen tiempo límite y no bloquean la petición.
- **Reserva de stock:** los pedidos sin pago confirmado reservan el inventario `RESERVATION_HOURS` horas; al expirar se cancelan solos y devuelven el stock al catálogo. Además se limita el número de pedidos pendientes por correo.
- **Cupones con límites:** caducidad, límite de usos totales y límite por cliente (registrado en `coupon_redemptions`, también para invitados). Todo se comprueba en el servidor al validar y al confirmar el pedido.
- **Reseñas:** una reseña por usuario y producto (índice único en base de datos) y distintivo **«Compra verificada»** para quien compró el producto.
- **Auditoría:** tabla `audit_log` con actor, acción, entidad, detalles, IP y fecha para accesos, cambios de contraseña, 2FA, pedidos, cupones, respaldos y webhooks. Visible en el panel.
- **Copias de seguridad:** el servidor crea un respaldo automático de la base de datos (`VACUUM INTO`, consistente en caliente) cada `BACKUP_INTERVAL_HOURS` y conserva las últimas `BACKUP_KEEP`; también se pueden crear y descargar desde el panel.
- **Sin CDN de terceros:** no se carga ninguna fuente ni script externo. La tipografía usa la pila de fuentes del sistema, así que la CSP no necesita permitir orígenes de terceros.

**Limitaciones conocidas (léelo antes de venderlo como “producción”)**

1. **Pagos reales:** **Stripe Checkout** está implementado de punta a punta (sesión, webhook firmado, correos, expiración, reembolsos); solo falta crear la cuenta de Stripe, definir `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` y `PUBLIC_URL`, y registrar el webhook. La pasarela genérica por HMAC requiere que tú crees la intención de pago en `POST /api/orders`. Sin Stripe (ni simulación) la tarjeta se rechaza en producción. No se han probado cobros reales contra la API en vivo de Stripe en esta entrega (las pruebas usan servidores falsos locales).
2. **HTTPS y HSTS:** el servidor habla HTTP; el TLS lo termina el proxy inverso. Actívalo y configura `TRUST_PROXY=1` solo si el proxy sobrescribe `X-Forwarded-Proto`.
3. **Correo:** usa [Resend](https://resend.com) (`RESEND_API_KEY` + dominio verificado en `MAIL_FROM`); sin clave el correo se **simula** (no sale a Internet). `email_log` guarda los últimos 500 envíos de la tienda, pero no procesa webhooks de Resend (rebotes, quejas o aperturas).
4. **Enumeración de cuentas:** el registro sigue devolviendo `409` si el correo ya existe. Si tu modelo de riesgo lo exige, cámbialo por un mensaje genérico (el login ya es genérico y de tiempo constante).
5. **Reseñas:** cualquiera con una cuenta puede reseñar; solo se marca «Compra verificada» si compró el producto, pero no se exige compra para publicar.
6. **Límite de peticiones:** vive en SQLite (sobrevive a reinicios y se comparte entre instancias con la misma base), pero no está distribuido entre bases distintas.
7. **Copias de seguridad:** las genera el propio servidor, pero **no hay copia externa**: descarga o replica `data/backups/` a otro sistema (S3, NAS, etc.).
8. **Sin 2FA obligatorio ni clave de recuperación para el 2FA:** si el usuario pierde su app, hay que desactivarlo desde la base de datos.
9. **Sin verificación de correo obligatoria por defecto:** activa `REQUIRE_EMAIL_VERIFICATION=1` en producción.
10. **Registro de auditoría sin exportación:** se consulta desde el panel y crece sin límite; conviene archivarlo periódicamente.

## 8. Notas de despliegue

**Guía rápida:** [DEPLOY.md](DEPLOY.md) — despliega en Render (gratis) con HTTPS automático y deploy continuo.

1. **Requisitos:** Node.js 24+ en el servidor. No hay dependencias que instalar.
2. **Proceso:** ejecuta `node server.js` con `NODE_ENV=production`, `DEMO_MODE=0`, `HOST=0.0.0.0` y el `PORT` que uses, preferiblemente bajo un gestor de procesos (systemd, pm2, Docker…) o una plataforma como Render, Railway, Fly.io, etc.
3. **HTTPS:** publica la app detrás de un proxy inverso (Nginx, Caddy, Traefik) con certificado TLS y activa `TRUST_PROXY=1` **solo si el proxy sobrescribe `X-Forwarded-Proto`**. La tienda no carga recursos de terceros, así que la CSP no necesita excepciones.
4. **Credenciales:** define `ADMIN_EMAIL` y `ADMIN_PASSWORD` **antes del primer arranque** (o ejecuta `npm run reset-db` con el servidor detenido y esas variables ya cargadas). El servidor se niega a arrancar en producción con la contraseña por defecto.
5. **Persistencia:** la base de datos vive en `data/store.db` y las copias de seguridad en `data/backups/`. Las imágenes subidas van a `public/img/products/upload-*`.
6. **Copias de seguridad:** el servidor ya crea una copia automática cada `BACKUP_INTERVAL_HOURS` y conserva las últimas `BACKUP_KEEP` (puedes descargarlas desde el panel). **Replica además `data/` fuera del servidor**: una copia en el mismo disco no protege de la pérdida de la máquina.
7. **Datos de ejemplo:** en producción no se siembran clientes, reseñas ni pedidos ficticios; el catálogo y los cupones de `src/seed-data.js` sí se crean. Sustituye el catálogo por el real y borra los cupones de prueba desde el panel.
8. **Correo:** define `RESEND_API_KEY`, `MAIL_FROM` (dominio verificado en Resend) y, si quieres copia interna de pedidos, `ORDER_NOTIFY_EMAIL`. Sin clave los correos se simulan y quedan en el registro. Prueba el envío real desde **Panel → Integraciones → Enviar correo de prueba**.
9. **Pasarela de pago:** para cobrar con tarjeta con Stripe define `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` y `PUBLIC_URL`, registra el webhook en Stripe con los 6 eventos y comprueba el estado en **Panel → Integraciones**. Hasta entonces, en producción la tarjeta se rechaza (`503`).
10. **`npm run reset-db` es destructivo:** borra pedidos, usuarios, productos creados, cambios de stock, registro de correos y auditoría. Úsalo solo en desarrollo o para volver a los datos de ejemplo. En Windows, detén el servidor antes de ejecutarlo (el archivo de base de datos está bloqueado mientras corre).

## 9. Pruebas manuales sugeridas

- Navega el catálogo, filtra por categoría/precio/valoración, ordena y pagina; recarga la página y comprueba que los filtros siguen en la URL.
- Añade productos al carrito, cambia cantidades y comprueba el aviso de envío gratis a partir de `$50`.
- Compra con `BIENVENIDA10` y tarjeta (`4242 4242 4242 4242`, cualquier fecha futura `MM/AA`, CVV de 3 dígitos): en modo demo el pedido queda «En preparación» y «Pagado» al instante. Con Stripe en modo de pruebas, al confirmar se abre la página de Stripe: paga con la tarjeta de prueba `4242 4242 4242 4242` y comprueba que al volver la página del pedido se actualiza sola a «En preparación» / «Pagado». El cupón de bienvenida es de **un solo uso por cliente**: si ya lo gastaste, usa `ENVIOGRATIS` o quítalo.
- Compra con **transferencia** y comprueba que la página del pedido muestra los datos bancarios (`BANK_*`) con la referencia del pedido, y que el correo de confirmación también los incluye.
- Con Stripe en pruebas, cancela el pago en la página de Stripe: al volver a la tienda debe verse el aviso de que no hubo cargo, con el botón «Pagar ahora» para reintentar. Si dejas expirar la sesión (o cancelas el pedido desde el panel), el stock vuelve al catálogo.
- Entra en **Panel → Integraciones**: revisa el estado de pagos y correo, envía un **correo de prueba** a tu dirección (con `RESEND_API_KEY` debe llegar de verdad; sin ella se registra como simulado), busca y filtra en el **registro de correos** y mira los **últimos eventos de pago** después de un webhook.
- Compra como invitado con «Contra entrega»: queda «Pendiente» y «Pago pendiente», con aviso de la fecha límite de reserva de stock; luego entra como administrador y márcalo «Entregado» para ver cómo el pago pasa a «Pagado».
- Entra como cliente (`cliente@nuvora.shop`), revisa «Mi cuenta», publica una reseña y prueba «Comprar ahora».
- En «Mi cuenta → Seguridad»: cambia la contraseña, activa la **verificación en dos pasos**, inicia sesión otra vez con el código de 6 dígitos y desactívala. En «Acceso» prueba «¿Olvidaste tu contraseña?» (en desarrollo te muestra el enlace de ejemplo).
- Entra como administrador y crea un producto con imagen, edítalo, actívalo/desactívalo, y en Pedidos prueba cambiar estado y cancelar (verás la reposición de stock y el reembolso).
- En el panel, crea un cupón con límite de usos, desactívalo y comprueba que el checkout lo rechaza; revisa las pestañas **Auditoría** y **Respaldos**.
- Prueba a entrar a `#/admin` con la cuenta de cliente: debe mostrar «Acceso restringido».
- Compra como invitado, anota el código `NV-XXXXXX` y ábrelo en **otro navegador o ventana incógnita**: debe verse la «vista pública» (sin nombre, correo, teléfono ni dirección). En la misma pestaña, donde se confirmó la compra, sí aparecen los datos de envío.
- Comprueba que, al cerrar sesión, el checkout no conserva dirección ni teléfono (no se guardan en el navegador).
- Arranca con `NODE_ENV=production DEMO_MODE=0`: la pantalla de acceso **no** debe mostrar credenciales de prueba, y con la contraseña de admin por defecto el servidor debe negarse a arrancar.

---

© Nuvora (marca de ejemplo). Proyecto entregado como base lista para personalizar y publicar.
