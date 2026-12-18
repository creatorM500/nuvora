# Auditoría de seguridad — Nuvora

**Fecha:** 15–16 de diciembre de 2026
**Alcance:** backend (`server.js`, `src/*.js`), frontend (`public/**`), configuración y despliegue.
**Método:** revisión estática completa + pruebas dinámicas no destructivas contra la aplicación en ejecución
(`http://127.0.0.1:3000`), realizadas por dos auditores independientes (perfil *red team* defensivo) y
verificadas de nuevo por el equipo de desarrollo antes de aplicar cada corrección. La tercera ronda
(integraciones de pago y correo) se añadió el 16 de diciembre con su propia batería automatizada.

---

## 1. Veredicto

| Escenario | Estado |
| --- | --- |
| Demo local (`127.0.0.1`, datos ficticios) | **Correcto** |
| Producción con `NODE_ENV=production` + `DEMO_MODE=0` + HTTPS con proxy bien configurado | **Apto**, con las limitaciones del punto 5 |
| Comercio real con pagos y datos personales | **Apto para vender**, configurando Stripe Checkout (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, webhook y `PUBLIC_URL`) y Resend (`RESEND_API_KEY` + dominio verificado); ambos están integrados y probados contra servidores locales |

No se encontró ninguna vulnerabilidad crítica explotable (XSS, SQL injection, path traversal, IDOR en el
panel ni bypass de autorización). Los problemas detectados eran de **despliegue, privacidad y lógica de
negocio**, y están corregidos.

---

## 2. Hallazgos corregidos

### 2.1 Primera ronda (14 hallazgos)

| # | Severidad original | Hallazgo | Corrección aplicada |
| --- | --- | --- | --- |
| 1 | Crítico (condicional) | Credenciales semilla conocidas y visibles en la pantalla de acceso | Modo `DEMO_MODE`; en producción no se siembran cuentas de ejemplo, la API no expone credenciales y el **servidor no arranca** si el admin conserva `Admin123!` |
| 2 | Alto | `GET /api/orders/:code` público devolvía PII completa | Vista pública sin datos personales + token de seguimiento (`publicToken`) que se entrega al comprar; rate limit por IP en las consultas |
| 3 | Alto (condicional) | Cookie `Secure` dependía de `X-Forwarded-Proto` falsificable | `COOKIE_SECURE`/`TRUST_PROXY` por configuración; `Secure` forzado en producción y HSTS cuando la conexión es HTTPS |
| 4 | Medio | Tokens de sesión guardados en claro en SQLite | Se guarda solo el **hash SHA-256** del token; las sesiones en claro se invalidan al migrar |
| 5 | Medio | Enumeración de cuentas por tiempo de respuesta (2 ms vs 365 ms) | Verificación contra un hash señuelo + `scrypt` asíncrono (deja de bloquear el event loop) + límite por cuenta además de por IP |
| 6 | Medio | PII (dirección, teléfono) persistida en `localStorage` y heredada entre usuarios | El checkout ya no guarda datos personales; los tokens de pedido viven en `sessionStorage` y se borran al cerrar sesión |
| 7 | Medio | Cupones sin límite de uso y validación sin throttle | Rate limit específico en `POST /api/coupons/validate` y validación estricta de tipos |
| 8 | Bajo | Cabeceras de seguridad ausentes en JSON de éxito y errores estáticos | Cabeceras aplicadas de forma central a **todas** las respuestas (HTML, API, 403/404/405) |
| 9 | Bajo | CSRF solo se comprobaba si llegaba `Origin` | Con cookie de sesión, `Origin` **o** `Referer` del mismo host es obligatorio |
| 10 | Bajo | `page` sin cota provoke error 500; cuerpos > 1 MB cortaban la conexión | `page` acotado a 10 000; cuerpos demasiado grandes responden `413` con JSON |
| 11 | Bajo | Transiciones de estado de pedido demasiado laxas | Solo se permite avanzar en el flujo (`pendiente → preparando → enviado → entregado`) o cancelar |
| 12 | Bajo | Sin restricción única de reseña por usuario | Índice único `(product_id, user_id)` en la base de datos |
| 13 | Bajo | Subidas de imagen sin límite de frecuencia ni de disco | Rate limit por hora, cuota de 250 MB y rechazo de URLs externas `http://` |
| 14 | Bajo | CVV visible en pantalla | El campo CVV es `type="password"` con `autocomplete="cc-csc"` |

### 2.2 Segunda ronda (riesgos residuales que quedaban abiertos)

| # | Severidad original | Riesgo | Corrección aplicada |
| --- | --- | --- | --- |
| 15 | Alto | **Pagos simulados**: cualquier tarjeta con formato válido marcaba el pedido como pagado | Capa `src/payments.js`: en producción la tarjeta se **rechaza** (`503`) si no hay pasarela; con `PAYMENT_WEBHOOK_SECRET` el pedido queda pendiente y solo el **webhook firmado** (HMAC-SHA256) confirma el cobro. `SIMULATE_PAYMENTS` queda explícito y solo para desarrollo |
| 16 | Medio | **Sin 2FA, verificación de correo ni recuperación de contraseña** | TOTP (RFC 6238) implementado sin dependencias con activación/desactivación desde «Mi cuenta → Seguridad»; recuperación de contraseña con token de un solo uso hasheado y 60 min; verificación de correo opcional (`REQUIRE_EMAIL_VERIFICATION`) |
| 17 | Medio | **Cupones reutilizables indefinidamente** | Caducidad, límite de usos totales y límite por cliente, con registro de canjes en `coupon_redemptions` (también para invitados) y gestión desde el panel |
| 18 | Medio | **Pedidos sin pago verificado agotaban stock sin caducidad** | Reserva de stock con caducidad (`RESERVATION_HOURS`), liberación automática con reposición, aviso en la vista del pedido y límite de pedidos pendientes por correo |
| 19 | Medio | **Rate limiting en memoria** (se perdía al reiniciar) | Migrado a SQLite (`rate_limits`): sobrevive a reinicios y se comparte entre instancias con la misma base de datos |
| 20 | Bajo | **Google Fonts desde CDN sin SRI** | Fuente eliminada: pila de fuentes del sistema, sin peticiones a terceros. La CSP ya no permite ningún origen externo |
| 21 | Bajo | **Sin registro de auditoría** | Tabla `audit_log` con actor, acción, entidad, detalles, IP y fecha; se registra el acceso, los cambios de contraseña, la 2FA, los pedidos, los cupones, los respaldos y los webhooks; visible en el panel |
| 22 | Bajo | **Sin copias de seguridad automáticas** | Módulo `src/backup.js` con `VACUUM INTO` (copia consistente en caliente), periodicidad configurable, rotación y descarga desde el panel |
| 23 | Bajo | **Listados del panel sin paginar** | Paginación en servidor (`page`, `limit`) para productos, pedidos y clientes, con controles de página en la interfaz |
| 24 | Bajo | **Reseñas sin compra verificada** | Se marca «Compra verificada» cuando el usuario tiene un pedido no cancelado del producto |
| 25 | Informativo | Doble serialización del usuario: `/api/auth/me` perdía `createdAt` y los flags de seguridad | `currentUser()` devuelve la fila cruda y cada endpoint la expone con `serializeUser()`, que solo expone campos concretos (nunca hash de contraseña ni secreto TOTP) |

### 2.3 Tercera ronda (integración de pagos y correo)

| # | Severidad original | Riesgo | Corrección aplicada |
| --- | --- | --- | --- |
| 26 | Alto | No había cobro real con tarjeta: la pasarela genérica exigía programar la creación de la intención de pago | **Stripe Checkout** integrado en `src/payments.js` y `POST /api/orders`: sesión `mode=payment` alojada en Stripe con importe, moneda, `metadata[order_code]`, `client_reference_id`, caducidad y URLs de retorno con token. Si Stripe falla al crear la sesión se hace **rollback completo** (pedido, stock y correos) y se responde `502`. `checkoutUrl` nunca se incluye en la vista pública ni en la API pública (`serializePublicOrder`) |
| 27 | Alto | El webhook de Stripe podía falsificarse o reproducirse | Rama Stripe separada cuando llega `Stripe-Signature`: HMAC-SHA256 sobre `${t}.${cuerpoCrudo}` con `crypto.timingSafeEqual`, tolerancia de 300 s configurable (`STRIPE_WEBHOOK_TOLERANCE_SECONDS`) y `401` si falta, está caducada, malformada o no coincide. La rama genérica mantiene su HMAC y devuelve `401` sin firma |
| 28 | Medio | Webhooks duplicados o fuera de orden podían duplicar stock, estados o correos | Procesamiento idempotente: solo el primer cobro confirmado (`paid` / `no_payment_required`) pasa el pedido a pagado/preparando y envía correos; eventos repetidos o sobre pedidos ya cancelados/pagados se responden `200 { ignored }`; `async_payment_failed` y `payment_intent.payment_failed` dejan el pedido pendiente con motivo; `charge.refunded` solo actúa con reembolso total; `checkout.session.expired` no vuelve a llamar a Stripe. Eventos desconocidos o pedidos inexistentes responden `200` (sin reintentos) y quedan en auditoría |
| 29 | Medio | Al cancelar desde el panel, la sesión de Checkout en Stripe seguía abierta y podía cobrarse | Al cancelar un pedido pendiente con `payment_ref` de sesión (`cs_…`), el servidor llama a `POST /v1/checkout/sessions/:id/expire` (best-effort, sin bloquear la cancelación) además de reponer stock y enviar el correo de cancelación |
| 30 | Medio | No existían correos transaccionales reales (solo consola) | `src/mailer.js` (Resend con `Bearer`, `reply_to`, tiempo límite `MAIL_TIMEOUT_MS` y modo simulado sin clave), `src/emails.js` (plantillas HTML + texto con datos escapados) y `src/notifications.js` (registro, bienvenida, boletín, confirmación de pedido, pago confirmado, cambios de estado, cancelación, avisos internos y prueba), todos best-effort |
| 31 | Medio | Sin trazabilidad de correos enviados, simulados o fallidos | Tabla `email_log` con destinatario, tipo, asunto, estado, proveedor, id y error; poda a los últimos 500; visible y filtrable en la pestaña Integraciones y en `GET /api/admin/emails` |
| 32 | Bajo | Un correo de prueba sin controles podía usarse para abusar del proveedor | `POST /api/admin/integrations/test-email`: solo admin + CSRF, rate limit 5/10 min por administrador, destino validado (`400`), `502` si el proveedor falla o tarda demasiado, y registro en auditoría (`integration.test_email`). Las claves de API nunca salen del servidor |
| 33 | Bajo | Estado de pagos y correo sin visibilidad para el administrador | Pestaña **Integraciones** + `GET /api/admin/integrations` (modo efectivo, proveedor, Stripe parcial, URL del webhook, eventos admitidos, contadores de pagos, estadísticas de correo, datos bancarios y últimos 20 eventos de pago) y `GET /api/admin/emails` paginado |
| 34 | Bajo | El webhook no toleraba bien eventos ajenos y la UI de pedido no reflejaba el pago diferido | La página del pedido lee `?token=` (lo guarda en `sessionStorage`), muestra aviso con `?pago=cancelado`, botón «Pagar ahora» mientras hay `checkoutUrl`, datos bancarios en transferencias y consulta el estado cada 3 s (hasta 20 intentos) tras volver de Stripe, por lo que refleja el cobro confirmado por webhook sin recargar |

---

## 3. Controles que ya estaban bien implementados

- **XSS:** escapado consistente (`escapeHtml`) en todos los renders; CSP `script-src 'self'` sin `unsafe-inline`
  ni `unsafe-eval`; sin `eval`, `innerHTML` con datos crudos, `target="_blank` ni CDN de scripts.
- **SQL injection:** todas las consultas parametrizadas; los `ORDER BY` salen de una lista blanca; los `LIKE`
  escapan `%` y `_`.
- **Path traversal:** normalización y comprobación de prefijo en el servidor de estáticos; la base de datos y
  el código fuente no son accesibles por HTTP.
- **Autorización:** todas las rutas `/api/admin/*` exigen rol `admin` en servidor (401 anónimo, 403 cliente);
  `POST /api/orders/:slug/reviews` y `/api/orders/mine` exigen sesión.
- **Integridad del negocio:** precios, stock, cupones, envío y totales se recalculan siempre en el servidor;
  el cliente no puede alterar importes; los pedidos y la reposición de stock van en transacciones SQLite.
- **No se persisten datos de tarjeta** (ni siquiera los 4 últimos dígitos).
- **Sin dependencias npm:** superficie de cadena de suministro mínima.
- **Encabezado de seguridad:** no hay `eval`, ni scripts inline, ni `innerHTML` con datos crudos.

---

## 4. Verificación tras las correcciones

| Batería | Resultado |
| --- | --- |
| Suite funcional de API (51 comprobaciones: catálogo, carrito, cupones, auth, reseñas, pedidos, panel) | **51/51 OK** |
| Batería específica de seguridad (31 comprobaciones: CSRF, token de sesión hasheado, privacidad del pedido, 413, cota de `page`, tiempos de login, rate limits, transiciones) | **31/31 OK** |
| Batería de la segunda ronda (41 comprobaciones: 2FA, recuperación de contraseña, verificación de correo, gestión de cupones, auditoría, respaldos, paginación del panel) | **41/41 OK** |
| Batería de modo producción (20 comprobaciones: sin datos demo, cookie `Secure`, tarjeta rechazada sin pasarela, COD con reserva, webhook deshabilitado, CSRF, rate limit persistente) | **20/20 OK** |
| Batería del webhook de pasarela (12 comprobaciones: firma inválida `401`, firma válida, transición a pagado y liberación de la reserva) | **12/12 OK** |
| Batería de integraciones (93 comprobaciones: Stripe Checkout y rollback, webhook Stripe firmado, expiración, pago diferido, reembolsos, cancelación con `/expire`, correos reales vía servidor falso de Resend, registro `email_log`, correo de prueba, rebote, timeout, rate limit, protección de endpoints y auditoría) | **93/93 OK** |
| Modo producción (`NODE_ENV=production`, `DEMO_MODE=0`): arranque bloqueado con contraseña por defecto | **OK** |
| QA en navegador (acceso, 2FA, recuperación de contraseña, compra completa, vista pública, cuenta, panel admin con las 8 pestañas, pestaña Integraciones con correo de prueba y filtros del registro, checkout con Stripe Checkout simulado localmente, retorno con `?nuevo=1` y actualización automática tras el webhook, retorno con `?pago=cancelado`, pedido por transferencia con datos bancarios) | Sin errores de consola |

**Total: 248 comprobaciones automáticas, 0 fallos** (155 de las rondas anteriores + 93 de integraciones).

---

## 5. Riesgos que siguen abiertos (documentados en el README)

1. **Pagos reales:** **Stripe Checkout** está integrado de punta a punta (sesión alojada, webhook firmado, expiración, reembolsos y correos). Falta crear la cuenta de Stripe, definir `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` y `PUBLIC_URL`, y registrar el webhook con los 6 eventos. La pasarela genérica por HMAC exige programar la creación de la intención de pago en `POST /api/orders`. Las pruebas de esta entrega usan servidores falsos locales de Stripe y Resend: **no se ha probado un cobro real contra la API en vivo**. Sin Stripe (ni simulación) la tarjeta se rechaza: no se puede marcar un pago falso.
2. **HTTPS y HSTS** los aporta el proxy inverso; la aplicación solo sirve HTTP.
3. **Correo:** funciona con Resend (`RESEND_API_KEY` + dominio verificado en `MAIL_FROM`); sin clave se simula y se registra en `email_log`. El registro conserva solo los últimos 500 envíos y no procesa webhooks de Resend (rebotes, quejas o aperturas).
4. **Enumeración de cuentas:** el registro sigue devolviendo `409` si el correo ya existe (el login ya es
   genérico y de tiempo constante).
5. **Reseñas:** cualquiera con una cuenta puede publicar; solo se marca «Compra verificada» si compró el producto.
6. **Límite de peticiones** en SQLite: sobrevive a reinicios y se comparte entre instancias con la misma base
   de datos, pero no está distribuido entre bases distintas.
7. **Copias de seguridad locales:** las genera el servidor, pero no hay réplica externa; hay que copiar
   `data/backups/` a otro sistema.
8. **Sin clave de recuperación de 2FA:** si el usuario pierde su app, hay que desactivarlo desde la base de datos.
9. **Verificación de correo no obligatoria por defecto:** activar `REQUIRE_EMAIL_VERIFICATION=1` en producción.
10. **Registro de auditoría sin exportación ni retención:** crece sin límite; conviene archivarlo.

---

## 6. Dónde está el resto de la información

- Informes originales de los dos auditores: `docs/auditoria/seguridad-backend.md` y
  `docs/auditoria/seguridad-frontend.md`.
- Baterías de prueba usadas en la verificación: `docs/auditoria/pruebas-seguridad.mjs` (31 comprobaciones de
  seguridad), `docs/auditoria/pruebas-seguridad-2.mjs` (41 comprobaciones de la segunda ronda),
  `docs/auditoria/pruebas-api.mjs` (51 comprobaciones funcionales),
  `docs/auditoria/pruebas-produccion.mjs` (20 comprobaciones en modo producción),
  `docs/auditoria/pruebas-pasarela.mjs` (12 comprobaciones del webhook genérico firmado) y
  `docs/auditoria/pruebas-integraciones.mjs` (93 comprobaciones de Stripe Checkout y correo).
  Las tres primeras se ejecutan con el servidor en marcha: `node docs/auditoria/pruebas-api.mjs`.
  Las tres últimas levantan su propio servidor de pruebas en un puerto y una carpeta de datos aparte (la de
  integraciones levanta además servidores falsos locales de Stripe y Resend, sin salir a Internet).
- La documentación para el cliente (arranque, variables de entorno, despliegue) está en `README.md`, secciones
  «Seguridad» y «Notas de despliegue».
