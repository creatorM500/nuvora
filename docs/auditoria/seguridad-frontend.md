# Auditoría de seguridad — Frontend y configuración de Nuvora

**Proyecto:** `C:\Users\Diego\Desktop\HTMLs\nuvora` · **Servidor auditado:** `http://127.0.0.1:3000` (en ejecución, no reiniciado)
**Alcance:** frontend SPA (`public/js/**`, `public/index.html`, `public/css`), y configuración de despliegue/cliente relevante (`server.js` solo en cabeceras/cookies/estáticos, `src/config.js`, `src/auth.js` en cookie). El backend a fondo lo cubre otro auditor.
**Método:** revisión estática exhaustiva de sumideros (`innerHTML`, `href`/`src`, `location`/`history`, `eval`/`Function`, `localStorage`, `postMessage`, `target=_blank`, inline handlers) + pruebas dinámicas no destructivas en navegador y por HTTP (sin crear pedidos, usuarios, productos ni reseñas; solo lectura con cuentas demo).
**Fecha:** 15-dic-2026. **Sin modificaciones** en ningún archivo de `nuvora`.

---

## Resumen ejecutivo y veredicto

**Veredicto: APROBADO CON OBSERVACIONES para el entorno demo local; NO listo para producción pública sin corregir F-01 a F-04.**

El frontend está, en lo esencial, bien construido desde el punto de vista defensivo:

- **No se encontró XSS explotable** (ni reflejado, ni almacenado, ni DOM) en los flujos actuales: todo dato dinámico (reseñas, nombres, direcciones, productos, categorías, mensajes de error, parámetros de URL) se inserta con `escapeHtml()` (`public/js/ui.js:7-9`, escapa `& < > " '`) o vía `textContent`/propiedades DOM, y la CSP con `script-src 'self'` (sin `'unsafe-inline'` ni `'unsafe-eval'`) bloquearía igualmente handlers inline y `javascript:`.
- La redirección `next` tras login está correctamente limitada a rutas internas (verificado dinámicamente con `next=//evil.example/phish` → aterriza en `#/` sin salir del origen).
- El panel admin no es solo cosmético: el servidor devuelve **403** a un cliente sobre `/api/admin/*` (verificado).

Los riesgos reales son de **despliegue y de datos en el cliente**: credenciales demo/admin conocidas y expuestas en la propia UI de login, consulta pública de pedidos con PII completa usando un código-portador corto sin límite de intentos, persistencia indefinida y compartida entre usuarios de datos personales en `localStorage`, y ausencia de HTTPS/HSTS con cookie `Secure` condicionada a una cabecera de proxy falsificable. Ninguno es un XSS, pero son los que condicionan salir a producción.

---

## Tabla de hallazgos

| ID | Severidad | Título | CWE / OWASP | ¿Verificado dinámicamente? |
|----|-----------|--------|-------------|----------------------------|
| F-01 | **Alto** (Crítico si se despliega tal cual) | Credenciales demo y de administrador conocidas, por defecto y visibles en la UI de login | CWE-798 · A07 Identification & Authentication Failures | Sí (UI + login demo) |
| F-02 | **Medio** | Pedido consultable por cualquiera que tenga el código `NV-XXXXXX` (sin auth ni rate-limit), con PII completa | CWE-639 · A01 Broken Access Control | Parcial (endpoint y formato; no se usó código real ajeno) |
| F-03 | **Medio** | `localStorage` guarda PII y estado por navegador, no por usuario; persiste tras logout y se hereda entre usuarios del mismo equipo | CWE-312 / CWE-922 · A04 Insecure Design | Sí (persistencia tras logout) |
| F-04 | **Medio** (despliegue) | Sin HTTPS/HSTS en la app; cookie de sesión `Secure` solo si llega `X-Forwarded-Proto: https` | CWE-319 / CWE-614 · A02 Cryptographic Failures | Sí (cabecera `Set-Cookie` sin `Secure` en HTTP) |
| F-05 | Bajo | Cabeceras de seguridad inconsistentes: faltan en JSON de éxito y en respuestas estáticas de error (403/404/405) | CWE-693 | Sí (peticiones HTTP) |
| F-06 | Bajo | CSP permite imágenes desde cualquier `https:`; fuentes de Google sin SRI ni autoalojamiento | CWE-693 / CWE-829 | Sí (cabecera CSP) |
| F-07 | Bajo | Oráculos de enumeración: registro (correo existente) y validación de cupones (válido/mínimo), sin rate-limit en cupones | CWE-204 | Sí (cupón); registro por código |
| F-08 | Bajo | Campo CVV sin `type="password"` (visible en pantalla) | CWE-522 | No (estático) |
| F-09 | Bajo | Sumideros frágiles no escapados en su contexto (defensa en profundidad; no explotables hoy) | CWE-79 (potencial) | No (estático; payloads reflejados sí inertes) |
| F-10 | Informativo | Caché de imágenes 7 días, sin `robots.txt`/`security.txt`, modal sin focus-trap, favoritos descarga todo el catálogo | — | Parcial |

**Sin hallazgos Críticos explotables en el alcance local auditado.**

---

## Detalle de hallazgos

### F-01 · Alto — Credenciales demo/admin conocidas y mostradas en la pantalla de acceso
- **Evidencia:** `public/js/views/auth.js:81-89` (caja “Cuentas de demostración” con correo y contraseña en claro) y `auth.js:304-314` (botones que rellenan las credenciales). Semilla por defecto: `src/config.js:33-42` (`admin@nuvora.shop` / `Admin123!`, `cliente@nuvora.shop` / `Cliente123!`, sobrescribible por env solo para el admin la primera vez). Además, 4 clientes semilla comparten `Cliente123!` (`src/db.js:221`) y el README documenta todo (`README.md:47-58`, despliegue en `README.md:229`).
- **Escenario:** si la tienda se publica sin rotar la semilla (el propio README sugiere `HOST=0.0.0.0`, `README.md:225`), cualquier visitante abre `#/acceso`, usa “Probar como admin” y entra al panel completo (productos, pedidos con PII, clientes).
- **Impacto:** compromiso total de la administración en despliegues descuidados. En el demo local actual el impacto es contenido (bind `127.0.0.1`, datos ficticios).
- **Recomendación:** eliminar la caja demo y los botones del bundle de producción (flag `VITE/demo` o env `DEMO_MODE` del lado servidor); exigir `ADMIN_PASSWORD` fuerte por entorno y fallar al arrancar si se usa el default fuera de desarrollo; no sembrar clientes con contraseña conocida reutilizada.
- **Verificado:** Sí — la UI de login muestra las credenciales y el acceso demo funciona (login como cliente verificado en navegador).

### F-02 · Medio — Consulta pública de pedidos por código portador corto, con PII y sin rate-limit
- **Evidencia:** `GET /api/orders/:code` sin auth ni `rateLimit` (`server.js:614-618`); devuelve el pedido completo vía `serializeOrder` (`server.js:139-174`: nombre, correo, teléfono, dirección, notas, ítems y totales). Código: `NV-` + 6 caracteres de alfabeto de 31 símbolos (`src/db.js:146-153`, `src/auth.js:54-60`) ≈ 31⁶ ≈ 8,9×10⁸ (≈29,7 bits). El frontend lo muestra tras comprar y acepta el enlace `#/pedido/:code` sin sesión (`public/js/views/order.js:32-54,70-112`).
- **Escenario:** quien obtenga un código (captura de pantalla, correo reenviado, historial en un equipo compartido, hombro) ve toda la PII del pedido sin acreditar identidad; un atacante en línea puede además probar códigos sin freno (el endpoint no tiene rate-limit), con éxito probabilístico creciente según el volumen de pedidos.
- **Impacto:** fuga de datos personales y de compras de terceros. El fragmento `#` no se envía en `Referer` ni al servidor, lo cual mitiga la fuga accidental por enlaces, pero no la posesión del código.
- **Recomendación:** vista pública mínima (solo estado, sin PII) y detalle completo solo con sesión del titular o código + correo/teléfono; token de seguimiento largo (≥128 bits) independiente del código visible; rate-limit por IP en el lookup; expiración/revocación del enlace público.
- **Verificado:** Parcial — formato y ausencia de auth/rate-limit por código; respuesta 404 genérica ante código falso confirmada por HTTP. No se consultó ningún pedido real (por alcance).

### F-03 · Medio — PII y estado en `localStorage` por navegador: persiste tras logout y se comparte entre usuarios
- **Evidencia:** claves `nv_cart_v1` y `nv_wish_v1` (`public/js/store.js:4-5,42-48`) y borrador de checkout `nv_checkout_draft_v1` con nombre, correo, teléfono, dirección, ciudad, región y CP (`public/js/views/checkout.js:7-23,455`), sin TTL ni asociación al usuario. El logout solo hace `setUser(null)` (`auth.js:33-42`, `account.js:148-157`, `admin.js:374-384`): **no borra ninguna clave**.
- **Escenario (verificado):** con datos sintéticos sembrados en el navegador, tras iniciar y cerrar sesión las tres claves permanecen intactas; la siguiente persona que compre en ese equipo hereda el borrador (checkout precarga dirección/ciudad/CP del anterior usuario, `checkout.js:46-57`) y el carrito/favoritos ajenos. XSS en otra página del mismo origen o acceso físico leería el borrador en claro.
- **Impacto:** fuga cruzada de PII en equipos compartidos y retención indefinida (minimización y RGPD/leyes de datos personales).
- **Recomendación:** no persistir dirección/teléfono en `localStorage` (o cifrarlos y acotar TTL); en su defecto, ligar el borrador al `userId`/sesión, borrarlo al cerrar sesión y tras N días; avisar en UI si el equipo es compartido. Carrito/favoritos de invitado pueden persistir, pero conviene separarlos por usuario al iniciar sesión.
- **Verificado:** Sí — persistencia tras logout comprobada en navegador (las 3 claves sobrevivieron; `/api/auth/me` devolvió `null` y `document.cookie` vacío).

### F-04 · Medio (despliegue) — Sin HTTPS/HSTS; `Secure` de la cookie decidido por cabecera de proxy falsificable
- **Evidencia:** la app escucha HTTP plano (`server.js:997`); no hay `Strict-Transport-Security` en `SECURITY_HEADERS` (`server.js:880-887`). La cookie se marca `Secure` solo si `x-forwarded-proto === 'https'` (`server.js:307-310`, `src/auth.js:42-52`). Login real por HTTP devolvió: `nv_session=…; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` (**sin `Secure`**).
- **Escenario:** desplegado sin proxy TLS (o con proxy que no sobrescribe `X-Forwarded-Proto`), la sesión viaja en claro y es secuestrable por red; un cliente directo puede falsear la cabecera en ambos sentidos. Sin HSTS, tampoco hay defensa frente a downgrade/ssl-stripping en el primer acceso.
- **Impacto:** robo de sesión y de datos de checkout (incl. tarjeta simulada) en tránsito. En `127.0.0.1` actual no aplica.
- **Recomendación:** TLS obligatorio en producción (terminación en proxy de confianza que **sobrescriba** `X-Forwarded-*`), `Secure` forzado por configuración de entorno (no por cabecera del cliente), HSTS (`max-age≥1 año`, con cautela en preload), redirección HTTP→HTTPS en el borde, cookie `__Host-` si el despliegue lo permite.
- **Verificado:** Sí — cabecera `Set-Cookie` capturada en login real; ausencia de HSTS en todas las respuestas muestreadas.

### F-05 · Bajo — Cabeceras de seguridad inconsistentes según el tipo de respuesta
- **Evidencia:** `sendJson` solo incluye `Cache-Control: no-store`; las cabeceras de seguridad se añaden únicamente en la rama de error (`server.js:989,992`) y en estáticos correctos (`server.js:880-887,915`). Los JSON de éxito salen sin CSP/`X-Frame-Options`/`nosniff`/`Referrer-Policy`/`Permissions-Policy`, y los 403/404/405 de texto plano tampoco.
- **Verificado por HTTP:** `/` sí lleva el juego completo; `/api/config`, `/api/auth/me` (200) **no**; `/robots.txt` (404) tampoco. Impacto práctico bajo (JSON con `Content-Type: application/json`, texto plano en errores estáticos), pero la inconsistencia rompe la expectativa “toda respuesta lleva cabeceras” y deja sin `nosniff` respuestas cuyo cuerpo podría influirse.
- **Recomendación:** aplicar `SECURITY_HEADERS` en un único punto para toda respuesta (helper de envío), incluidos errores estáticos.

### F-06 · Bajo — CSP permisiva con imágenes externas y dependencia de Google Fonts
- **Evidencia:** CSP en `server.js:885-886`: `img-src 'self' data: https:` (cualquier origen HTTPS), `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`, `font-src …fonts.gstatic.com`. Fuentes cargadas sin SRI en `public/index.html:10-12`. El servidor acepta imágenes de producto `http(s)://` arbitrarias (`server.js:656-661`), aunque luego CSP bloquea las `http:`.
- **Escenario/impacto:** una imagen externa fijada por un admin (o un futuro campo editable) actúa como píxel de seguimiento (IP/UA y origen referrer salen hacia terceros); la CSS de Google Fonts es cadena de suministro sin integridad (solo puede inyectar estilos, no script, por `script-src`). Fuga de metadatos a Google en cada visita.
- **Recomendación:** autoalojar fuente y CSS (elimina ambas cosas) o, si se mantiene el CDN, aceptar el riesgo documentándolo; restringir `img-src` a `'self' data:` más allowlist de dominios de imagen; añadir `object-src 'none'`, `worker-src 'self'`, `upgrade-insecure-requests` (en HTTPS) y, si se quiere telemetría, `report-uri`. Mantener `script-src 'self'` tal cual: es el control fuerte.
- **Nota:** `style-src 'unsafe-inline'` hoy es necesario por los `style="…"` generados en JS; endurecerlo exige mover estilos a clases.

### F-07 · Bajo — Oráculos de enumeración (correo y cupones)
- **Evidencia:** registro devuelve 409 “Ya existe una cuenta con ese correo” (`server.js:476`), mostrado tal cual en el formulario (`auth.js:296-297`). `POST /api/coupons/validate` distingue cupón inexistente de válido-con-mínimo y revela el mínimo (`server.js:453-461`), sin `rateLimit` en esa ruta. Verificado por HTTP: `BIENVENIDA10` con subtotal $1 → *“requiere una compra mínima de $30.00”*; código falso → *“no existe o ya no está vigente”*.
- **Impacto:** enumeración de cuentas registradas y descubrimiento/fuerza bruta de cupones vigentes (el de bienvenida es público, pero el patrón vale para cupones futuros privados). El login sí es genérico (“Correo o contraseña incorrectos”, `server.js:495`): correcto.
- **Recomendación:** mensaje genérico en registro (“si el correo no está registrado, recibirás un correo…”), mismo texto genérico para cupón inválido/no aplicable al cliente, y rate-limit/CAPTCHA en validación de cupones.

### F-08 · Bajo — CVV visible en pantalla
- **Evidencia:** `public/js/views/checkout.js:159` crea el input CVV sin `type="password"` (queda `type=text`, como el número en `:144`). Los datos de tarjeta no se guardan en `localStorage` ni se persisten tras el pedido (solo viajan en el `POST /api/orders`, `checkout.js:443-453`; el borrador excluye tarjeta y notas, `:455`) — eso está bien.
- **Impacto:** hombro-pantalla/compartir pantalla expone el CVV; en producción real la tarjeta debería capturarse con campos hospedados del procesador (PCI), nunca contra el servidor propio.
- **Recomendación:** `type="password"` + `autocomplete="cc-csc"` en CVV; a medio plazo, PSP con iframes/tokenización.

### F-09 · Bajo — Sumideros correctos hoy, frágiles por contexto (endurecimiento)
No se halló explotación actual, pero estos puntos dependen de que los datos sigan siendo enums/estáticos/semilla; conviene cerrarlos antes de que crezcan fuentes de datos:

| Punto | Problema | Hoy |
|---|---|---|
| `public/js/ui.js:230` `breadcrumbs` | `href="${it.href}"` sin escapar ni validar esquema (`javascript:` ejecutaría al clic) | Todos los callers pasan `#/…` internos, con `encodeURIComponent` en lo dinámico |
| `public/js/ui.js:241,244` `statusBadge`/`paymentBadge` | Estado sin escapar dentro de `class="…st-${status}"` | Estados son enum del servidor (`server.js:512,526`) |
| `public/js/views/home.js:71` | `style="--cat:${escapeHtml(c.color)}"`: `escapeHtml` no filtra `;{}()`, permite inyectar declaraciones CSS | Color es semilla (`seed-data`), sin UI de categorías |
| `public/js/icons.js:57,61` | `cls`/`size` interpolados sin escapar | Callers con literales internos |
| `public/js/ui.js:73-79,217-223` | `openModal({body})` y `emptyState({actionHtml})` son sinks HTML crudos por diseño | Todos los callers escapan lo dinámico (verificado en `admin-tabs.js`, `product.js`, `order.js`…) |
| `src="${escapeHtml(image)}"` (múltiples) | Escapa comillas pero no valida esquema de URL | El servidor solo admite `/img/` o `http(s)://` (`server.js:659-661`); la vista previa admin asigna `preview.src` con el valor tecleado (`admin-tabs.js:281`), carga arbitraria en el navegador del admin |

- **Recomendación:** helpers por contexto — `safeHref` (solo `#/` o `/…` internos), clase de estado por mapa allowlist, regex de color CSS (`^#[0-9a-fA-F]{3,8}$`/hsl), y `safeImageUrl` central ( `/img/…`, `data:image/…`, `https:` allowlist). CSP `script-src 'self'` ya bloquea handlers inline si algo escapara, pero no debe ser la única línea.

### F-10 · Informativo — Higiene menor
- **Caché de imágenes:** `Cache-Control: public, max-age=604800` (`server.js:914`) — reemplazar una foto servida por la misma URL tardaría 7 días en verse; nombres `upload-*` aleatorios lo mitigan en subidas. HTML/CSS/JS con `no-cache` y API con `no-store`: correctos.
- **Sin `robots.txt` ni `security.txt`** (404 verificado): sin impacto en SPA por hash, pero conviene publicar un `security.txt` y decidir indexación de rutas de cuenta/admin.
- **Modal sin focus-trap** (`ui.js:73-95`): enfoca el primer campo y `Escape` cierra, pero Tab puede salir al fondo; endurecer con `inert`/trap. En el drawer del carrito se alterna `aria-hidden` con elementos focuseables dentro (accesibilidad, no seguridad dura).
- **Favoritos descarga todo el catálogo** paginado (`favorites.js:8-16`) para resolver IDs locales: exposición/perf innecesarias si el catálogo crece; un endpoint por IDs sería mejor.
- `console.error(err)` en `main.js:125,189` y `store.js:63`: solo errores, sin volcado de datos sensibles (sin hallazgo).

---

## Controles revisados que SÍ están bien implementados

**XSS (sin hallazgos explotables):**
- `escapeHtml` único y consistente (`ui.js:7-9`) aplicado a reseñas (`product.js:214-221`: autor y comentario), nombres de producto/categoría/badge/descripción/features (`product.js:102-181`, `ui.js:163-196`), datos de pedido/cliente en cuenta, pedido y admin (`order.js:81-116`, `account.js:44-47,105-110`, `admin-tabs.js:553-635`), mensajes de error del servidor en toasts y cajas de error (`ui.js:57`, `checkout.js:186`, `auth.js:190` vía `textContent`), y `value="…"` de formularios (`checkout.js:79-109`, `admin-tabs.js:186-238`).
- `document.title`, `textContent`, `.value` (buscador) y `setAttribute` usados donde el dato es texto/atributo (p. ej. `main.js:64-66,130,150-161`).
- Sin `eval`/`Function`/`document.write`/`insertAdjacentHTML` (grep sin resultados); sin handlers inline; `data:`/SVG de imágenes se sirven como `<img>` (script no ejecutable) y el servidor rechaza subidas SVG (magic bytes JPG/PNG/WebP, `server.js:784-798`).
- CSP de documento: `script-src 'self'` sin `'unsafe-inline'`/`'unsafe-eval'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'self'`, `connect-src 'self'` (limita exfiltración por fetch/beacon). Verificado por cabecera.

**Reflejado (dinámico):** payloads en `q`, `cat`, `min` (atributos de filtros), slug de producto y código de pedido se mostraron como texto literal escapado, sin elementos inyectados ni handlers ejecutables (ver Anexo).

**Navegación:**
- `next` validado: debe empezar por `/`, no `//` ni contener `\` (`auth.js:9-13`), y se navega como `#${target}` (hash ⇒ sin open-redirect externo posible). Verificado con `//evil.example/phish` → `#/`.
- Router por hash con rutas ancladas (`main.js:19-29,45-54`); parámetros con `decodeURIComponent` protegido; desconocido → 404 estático. Búsqueda construye la URL con `encodeURIComponent` (`main.js:204`).
- Sin `target="_blank"` en todo el frontend ⇒ sin tabnabbing; únicos enlaces externos: `mailto:`/`tel:` estáticos del footer.

**Sesión/credenciales en cliente:**
- Token **solo** en cookie `HttpOnly` (verificado: `document.cookie` vacío con sesión activa); nada de tokens en `localStorage`. `SameSite=Lax`, `Path=/`, 30 días.
- Login con error genérico; contraseñas con mostrar/ocultar voluntario y `autocomplete` correcto (`current-password`/`new-password`).

**Lógica de cliente no saltable:**
- Precios, stock, cantidades, envío y cupón se recalculan en servidor al confirmar (`priceCart`/`couponDiscountOrThrow`/`computeShipping`, `server.js:222-281,563-573`); manipular carrito/`localStorage`/subtotal de cupón solo afecta a lo mostrado, el pedido se rehace. Cantidades acotadas cliente (≤99) y servidor (stock).
- Admin UI: puerta por rol en cliente (`admin.js:39-48`) **y** `401/403` en servidor para `/api/admin/*` — verificado como cliente (403 en `stats` y `products`).
- Reseñas exigen sesión y una por usuario en servidor; el formulario solo se muestra si procede.

**Cabeceras/servido:**
- En HTML y estáticos 200: CSP, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(),microphone=(),geolocation=()` (ver F-05 para las lagunas). Anti-clickjacking correcto.
- Traversal: `/../` y `%2e%2e` → 404; solo se sirve `public/`; `package.json` no expuesto (404). Sin cabecera `Server` reveladora. Favicon y `placeholder.svg` sin script.

**Suministro:**
- Cero dependencias npm (`package.json:5-16`, sin `dependencies`) y cero scripts/CDN de terceros: todo el JS es propio; iconos SVG embebidos (`icons.js`). Único recurso remoto: Google Fonts (F-06). CSS propio sin `@import`; único `url(data:…)` es un chevron estático.

---

## Anexo — Pruebas dinámicas realizadas (no destructivas)

| # | Prueba | Resultado |
|---|--------|-----------|
| 1 | Cabeceras en `/`, `/api/config`, `/api/auth/me`, `/robots.txt`, `.well-known/security.txt`, `/package.json`, `/%2e%2e/server.js`, SVG | Juego completo en HTML/estáticos; ausente en JSON 200 y en 404 (F-05); sin HSTS (F-04); traversal y manifiesto no expuestos |
| 2 | Reflejado DOM: `q="><svg id=xssprobe1 onload=…>`, `cat="><img … onerror>`, `min="><img …>`, slug `"><svg …>`, código de pedido `"><svg …>` | Sin elementos probe ni handlers en el DOM; el payload aparece solo como texto escapado en el encabezado de resultados |
| 3 | Login demo con `next=//evil.example/phish` | Aterriza en `#/` (origen intacto): `safeNext` rechaza |
| 4 | Cliente demo → `#/admin` y `fetch /api/admin/stats|products` | Vista “Acceso restringido” y **403** del servidor |
| 5 | `localStorage` con datos sintéticos → login → logout | Las 3 claves `nv_*` persisten tras logout; `me=null`, cookie no visible por JS (F-03) |
| 6 | Login por HTTP | `Set-Cookie` sin `Secure`, con `HttpOnly; SameSite=Lax; Max-Age=2592000` (F-04) |
| 7 | Oráculo de cupones y lookup de pedido falso | Distinción válido/mínimo vs inexistente (F-07); pedido falso → 404 genérico |

No se crearon pedidos, usuarios, productos ni reseñas; no se modificó ningún archivo de `nuvora`; el servidor no se reinició.

## Suposiciones y limitaciones

- Entorno local HTTP en `127.0.0.1` con datos semilla demo: la severidad de F-01/F-04 está tasada para ese escenario y se indica su agravamiento en producción.
- **XSS almacenado:** por alcance (prohibido crear reseñas/productos), se evaluó por revisión exhaustiva de todos los puntos de renderizado de datos almacenados, no mediante payloads persistidos.
- La pestaña del navegador de pruebas se desconectó al final de la sesión; los datos sintéticos de `localStorage` residían solo en esa pestaña efímera de agente.
- Backend (CSRF por `Origin`, SQL parametrizado, hash scrypt, rate-limits existentes) solo se rozó donde afecta al cliente; su auditoría profunda es de otro informe. Si ambos informes discrepan en severidades compartidas (F-02/F-04), prevalecen las del análisis de servidor.
- No se auditó la disponibilidad/privacidad real de Google Fonts (sin red dependiente) ni lectores de pantalla; lo de accesibilidad es revisión de código.
