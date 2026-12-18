# Auditoría de seguridad backend/API — Nuvora

- **Alcance:** `server.js`, `src/config.js`, `src/auth.js`, `src/db.js`, `src/seed-data.js`, esquema SQLite y pruebas contra `http://127.0.0.1:3000`.
- **Fuera de alcance:** auditoría profunda del frontend (otro auditor). Solo se muestrearon cabeceras de estáticos.
- **Método:** revisión de código completa del backend + pruebas dinámicas no destructivas. No se modificó ningún archivo de `nuvora`; no se crearon usuarios, pedidos, productos, reseñas ni subidas; no se reinició el servidor; los scripts temporales se eliminaron.
- **Fecha de las pruebas:** servidor local en ejecución durante la auditoría.

---

## 1. Resumen ejecutivo y veredicto

La base técnica es sorprendentemente cuidada para una tienda sin dependencias: SQL parametrizado, precios/stock/totales recalculados en servidor con transacción, control de rol admin en servidor, cookies `HttpOnly`/`SameSite=Lax`, CSP en estáticos, límites de body y validación de subidas por bytes mágicos. Las pruebas dinámicas **no** encontraron inyección SQL, ni price manipulation en `/api/cart`, ni path traversal, ni acceso admin sin sesión.

Sin embargo, **no es segura para producción en su estado actual** si se expone a Internet con datos/cuentas reales. Los bloqueantes son de despliegue y lógica de negocio, no de inyección clásica:

1. Credenciales semilla conocidas por defecto (admin y clientes demo) en código.
2. Consulta pública de pedidos por código corto (`NV-XXXXXX`, ~30 bits) sin autenticación ni rate-limit, devolviendo PII completa.
3. "Pago con tarjeta" simulado: cualquier número de 13–19 dígitos sin Luhn ni pasarela marca el pedido como **pagado**.
4. Transporte/cookie `Secure` dependientes de la cabecera no autenticada `X-Forwarded-Proto` si se despliega sin un proxy TLS bien configurado.

**Veredicto:** aceptable como demo local con datos ficticios en `127.0.0.1`. **No lista para producción** hasta corregir C-01 y los hallazgos Altos, y endurecer los Medios.

## 2. Tabla de hallazgos

| ID | Señal | Severidad | Título | Verificado dinámicamente |
|----|-------|-----------|--------|--------------------------|
| C-01 | CWE-798/1392 | **Crítico** (condicional) | Credenciales semilla conocidas (admin/cliente/fake) | No (código; sin login) |
| A-01 | CWE-754/807 | **Alto** (condicional) | Tarjeta simulada: pedido auto-marcado pagado sin Luhn/pasarela | No (orden no creada) |
| A-02 | CWE-862/359/639 | **Alto** | Pedido público por código corto y sin rate-limit expone PII | Parcial |
| A-03 | CWE-311/614 | **Alto** (condicional) | `Secure` según `X-Forwarded-Proto` no confiable; HTTP sin HSTS | Parcial |
| M-01 | CWE-203/208 | Medio | Enumeración de cuentas: registro 409 + timing de login | Sí |
| M-02 | CWE-307/770/400 | Medio | Fuerza bruta distribuida y DoS CPU por `scryptSync`; rate-limit solo por IP | Parcial |
| M-03 | CWE-922/613 | Medio | Tokens de sesión en texto plano, 30 días, sin rotación/revocación global | Parcial |
| M-04 | CWE-837/400 | Medio | Cupones reutilizables sin expiración/uso único; validate sin rate-limit | Parcial |
| M-05 | CWE-400/841 | Medio | Pedidos fantasma/inventario: checkout invitado, pago no verificado, sin TTL | No (orden no creada) |
| B-01 | CWE-693 | Bajo | Sin cabeceras de seguridad en respuestas API de éxito | Sí |
| B-02 | CWE-352 | Bajo | CSRF: mutaciones sin `Origin` aceptadas (sin token CSRF) | Sí |
| B-03 | CWE-400/20 | Bajo | Bordes de validación: `page` sin cota → 500; 413 con reset; coerciones laxas | Sí |
| B-04 | CWE-837 | Bajo | Reseñas sin compra verificada; unicidad solo en aplicación | Parcial |
| B-05 | CWE-778 | Bajo | Sin logging/auditoría de seguridad ni de acciones admin | No (código) |
| B-06 | CWE-841/770 | Bajo | Transiciones de pedido admin laxas; listados admin sin paginar | Parcial (401 anónimo) |
| B-07 | CWE-434/400 | Bajo | Subida: sin re-encode, límites de píxeles ni cuota; imagen externa `http` | Parcial (401 anónimo) |
| I-01 | CWE-521 | Informativo | Solo mínimo 8 en contraseñas; sin MFA/reset/verificación de email | No (código) |

---

## 3. Hallazgos detallados

### C-01 — Credenciales semilla conocidas permiten tomar el panel admin
- **Severidad:** Crítico si la BD se creó sin `ADMIN_PASSWORD` (fallback por defecto); Alto en cualquier caso por la cuenta cliente demo.
- **CWE / OWASP:** CWE-798 (hard-coded credentials), CWE-1392 (use of default credentials); OWASP A07:2021.
- **Evidencia:**
  - `src/config.js:33-42`: `ADMIN_EMAIL||'admin@nuvora.shop'`, `ADMIN_PASSWORD||'Admin123!'` y `seedCustomer` con `Cliente123!` **sin** variable de entorno.
  - `src/db.js:212-222`: se crean el admin, el cliente demo y 4 clientes ficticios, todos con `Cliente123!`.
  - `server.js:1001`: al arrancar imprime el email admin. El README documenta las cuentas demo.
- **Escenario:** si el primer arranque en producción no define `ADMIN_PASSWORD`, cualquier persona en Internet entra como `admin@nuvora.shop / Admin123!`: productos, pedidos con PII, clientes y subida de imágenes (`/api/admin/*`). Aun con `ADMIN_PASSWORD` fuerte, persisten `cliente@nuvora.shop` y las cuentas falsas con contraseña conocida.
- **Impacto:** compromiso total de confidencialidad/integridad de la tienda.
- **Recomendación:** en producción, fallar si no hay `ADMIN_PASSWORD` (o generar una aleatoria de un solo uso y forzar cambio en primer login); retirar semilla de clientes/fake en perfil productivo; rotar todas las credenciales semilla e invalidar sesiones existentes; MFA para admin.
- **Verificado dinámicamente:** No. No se inició sesión con credenciales semilla para no crear filas de sesión. Confirmado por código; se desconoce si el operador definió el entorno al crear la BD actual.

### A-01 — "Pago con tarjeta" simulado marca el pedido como pagado sin verificar el pago
- **Severidad:** Alto en comercio real; nulo como demo declarada.
- **CWE / OWASP:** CWE-754 (improper check of unreliable input), CWE-807; OWASP A04:2021 (insecure design).
- **Evidencia:** `server.js:514-526` `validateCard` solo comprueba 13–19 dígitos, titular, caducidad futura y CVV de 3–4 dígitos — **sin Luhn** y sin pasarela. `server.js:556,574-575`: se descarta el retorno (últimos 4) y `method==='card' → paymentStatus='pagado', status='preparando'`.
- **Escenario:** un atacante envía cualquier secuencia de 13–19 dígitos, un titular cualquiera, fecha futura y CVV `999`; obtiene un pedido "pagado" que la tienda puede preparar/enviar y stock descontado, sin pago real.
- **Impacto:** fraude, pérdida de inventario/dinero, y alcance PCI innecesario al recibir PAN/CVV en este servidor (aunque no se persisten; positivo: el código no guarda ni el `last4` que la documentación afirma guardar).
- **Recomendación:** integrar una PSP con tokenización/redirect y webhook firmado; el servidor nunca debe ver el PAN/CVV; crear el pedido como `pendiente` hasta confirmación de la PSP; Luhn solo como sanity check, nunca como prueba de pago.
- **Verificado dinámicamente:** No. Confirmar el flujo exige crear un pedido, expresamente fuera del alcance seguro de esta auditoría.

### A-02 — Consulta pública de pedidos por código corto expone PII completa
- **Severidad:** Alto.
- **CWE / OWASP:** CWE-862 (missing authorization), CWE-359 (exposure of PII), CWE-639 (IDOR); OWASP A01:2021.
- **Evidencia:**
  - `server.js:614-618`: `GET /api/orders/:code` sin `auth` ni `rateLimit`.
  - `server.js:139-174` (`serializeOrder`): devuelve nombre, email, teléfono, dirección, ciudad, región, CP, notas, método/estado de pago, totales, `userId` e ítems.
  - `src/db.js:146-153` + `src/auth.js:54-60`: código `NV-` + 6 caracteres de un alfabeto de 31 → 31⁶ ≈ 8,9×10⁸ posibilidades (~29,7 bits), con leve sesgo por módulo (`256 % 31`: las 8 primeras letras son ligeramente más probables).
- **Escenario:** el código actúa como contraseña única. Se filtra en confirmaciones, capturas, emails, soporte o se adivina por fuerza bruta distribuida a largo plazo (sin rate-limit ni alertas). Con él se reconstruye dónde vive el cliente, su teléfono/email y qué compró.
- **Impacto:** fuga masiva de privacidad; objetivo para estafas dirigidas.
- **Recomendación:** exigir sesión del dueño (o email/teléfono + código) para ver datos completos; para invitados devolver solo estado e ítems mínimos; códigos equivalentes a ≥128 bits o token firmado; rate-limit por IP y por código con backoff; no reutilizar el código de seguimiento como credencial.
- **Verificado dinámicamente:** Parcial. `GET /api/orders/NV-AAAAAA → 404 {"error":"No encontramos ese pedido…"}` confirma la ruta pública sin tocar un pedido real. No se consultó un código válido para no exponer datos de muestra.

### A-03 — Cookie `Secure` y transporte dependen de `X-Forwarded-Proto` no autenticada; sin HSTS
- **Severidad:** Alto si se sirve por HTTP directo (p. ej. `HOST=0.0.0.0`); Medio si hay proxy TLS correcto que sobrescribe la cabecera.
- **CWE / OWASP:** CWE-311 (missing encryption), CWE-614 (sensitive cookie insecure flag); OWASP A02:2021 / A07:2021.
- **Evidencia:** `server.js:962` `http.createServer` (sin TLS propio); `server.js:307-310`: `secure = req.headers['x-forwarded-proto']==='https'`; `src/auth.js:42-52`: `Secure` solo si ese flag; `server.js:880-887`: conjunto de cabeceras sin `Strict-Transport-Security`.
- **Escenario:** en HTTP directo, credenciales, datos de tarjeta y sesión viajan en claro (MITM). Tras un proxy mal configurado (no sobrescribe `X-Forwarded-Proto`, lo concatena, o confía en el valor del cliente), la cookie puede emitirse sin `Secure` o con comportamiento incoherente.
- **Impacto:** robo de sesión/credenciales en tránsito; degradación silenciosa de la protección.
- **Recomendación:** `Secure` siempre en producción (idealmente prefijo `__Host-`), HSTS con `max-age` adecuado, HTTPS obligatorio y redirección HTTP→HTTPS en el borde, y solo honrar `X-Forwarded-Proto` si `TRUST_PROXY` está activado y el peer es el proxy esperado.
- **Verificado dinámicamente:** Parcial. Las respuestas muestreadas no incluyen HSTS. `Set-Cookie` con login correcto no se observó (habría requerido crear sesión).

### M-01 — Enumeración de cuentas por registro y por timing de login
- **Severidad:** Medio.
- **CWE / OWASP:** CWE-203 (observable discrepancy), CWE-208 (timing discrepancy); OWASP A07:2021.
- **Evidencia:**
  - `server.js:476`: registro responde `409 "Ya existe una cuenta con ese correo."` antes de insertar.
  - `server.js:494-495`: `if (!row || !verifyPassword(...))` — con cortocircuito: si el usuario no existe **no se ejecuta scrypt**.
- **Escenario / prueba:** `POST /api/auth/register` con el correo semilla conocido → `409 Ya existe…` (sin crear usuario: el chequeo precede al INSERT). Login con password errónea: usuario inexistente ≈ **2 ms**, usuario existente ≈ **365 ms** (un intento de cada uno, en local). El mensaje 401 es el mismo, pero el tiempo delata la existencia.
- **Impacto:** enumeración de clientes/admins para phishing, credential stuffing dirigido y reconocimiento.
- **Recomendación:** verificar siempre contra un hash dummy con coste equivalente cuando no hay usuario; respuesta genérica en registro (flujo "si existe, te escribimos"); igualar tiempos; mantener rate-limit.
- **Verificado dinámicamente:** Sí (1 registro duplicado, 2 logins fallidos).

### M-02 — Fuerza bruta distribuida y DoS de CPU: `scryptSync` + rate-limit solo por IP de socket
- **Severidad:** Medio.
- **CWE / OWASP:** CWE-307 (excessive authentication attempts), CWE-770/CWE-400 (resource exhaustion); OWASP A07:2021 / A04:2021.
- **Evidencia:**
  - `src/auth.js:7,15`: `scryptSync` bloquea el event loop en cada registro/login.
  - `server.js:468,491,533,622,427`: límites por IP (register 10/30 min, login 15/10 min, order 30/10 min, newsletter 10/10 min, review 12/10 min) en un `Map` en memoria (`server.js:72-88`), que se reinicia al reiniciar el proceso.
  - `server.js:963`: IP = `req.socket.remoteAddress` (ignora `X-Forwarded-For`): tras un proxy, todos comparten la IP del proxy (15 logins/10 min **globales**) y, en acceso directo, rotar IPs/IPv6 elude el límite. Sin bloqueo por cuenta.
  - Sin rate-limit en `/api/coupons/validate`, `/api/cart`, `GET /api/orders/:code`, catálogo ni `/api/auth/me` (este último hace 2 consultas por request en `currentUser`, `server.js:285-298`).
- **Escenario:** botnet con muchas IPs prueba contraseñas contra cuentas conocidas; cada intento sobre usuario existente ocupó ~0,37 s de CPU bloqueante en esta máquina, retrasando a todos los clientes (head-of-line). Una sola IP tras NAT/proxy corporativo agota el bucket de login de todos.
- **Impacto:** credential stuffing viable y degradación/DoS de disponibilidad del proceso único.
- **Recomendación:** scrypt async con límite de concurrencia/cola; retardo progresivo y/o bloqueo por **cuenta+IP** y CAPTCHA de riesgo; rate-limit compartido (Redis/BD) si hay >1 instancia y parsing de `X-Forwarded-For` solo desde proxies confiables; límite global blando para endpoints públicos.
- **Verificado dinámicamente:** Parcial. El coste por intento quedó medido (M-01). No se ejecutó fuerza bruta ni carga.

### M-03 — Sesiones: token en texto plano en BD, 30 días sin idle ni revocación
- **Severidad:** Medio.
- **CWE / OWASP:** CWE-922 (insecure storage of sensitive data), CWE-613 (insufficient session expiration); OWASP A07:2021.
- **Evidencia:** `src/db.js:24-29` tabla `sessions(token PK,…)` en claro; `server.js:300-305` inserta el token tal cual; `src/config.js:13` 30 días; login/registro (`server.js:481,496`) crean sesión nueva **sin invalidar** la presentada ni las demás; logout (`server.js:502-506`) borra solo la actual. Generación correcta: 32 bytes aleatorios (`src/auth.js:20-22`).
- **Escenario:** fuga de `store.db`/backup/WAL (o de cualquier copia) = secuestro inmediato de todas las sesiones, incluida la de admin, durante hasta 30 días, sin necesidad de romper contraseñas. Un token robado no expira por inactividad ni por volver a iniciar sesión.
- **Impacto:** persistencia del compromiso más allá de un cambio de contraseña (no existe endpoint de cambio, ver I-01).
- **Recomendación:** guardar hash (SHA-256/HMAC) del token y buscar por hash; timeout de inactividad + absoluto menor para admin; rotar al hacer login/cambiar privilegios; "cerrar todas las sesiones"; limpieza periódica de expiradas.
- **Verificado dinámicamente:** Parcial. Token basura → `/api/auth/me {"user":null}` y admin → 401 (los tokens inventados no se aceptan). El almacenamiento se verificó por código, sin leer la BD.

### M-04 — Cupones: reutilizables indefinidamente; validación pública sin rate-limit
- **Severidad:** Medio (integridad financiera); el validate en sí es Bajo.
- **CWE / OWASP:** CWE-837 (business logic) / CWE-307; OWASP A04:2021.
- **Evidencia:** `src/seed-data.js:15-18` `BIENVENIDA10` = "10% en tu **primera** compra"; `src/db.js:103-110` la tabla `coupons` no tiene expiración, usos máximos ni usos por usuario; `server.js:571` aplica el cupón en cada pedido sin consultar redenciones previas; `server.js:453-461` validate público, sin auth ni `rateLimit`.
- **Escenario:** invitados o el mismo usuario repiten el 10% en cada compra para siempre; los códigos se comparten. Sin throttle se pueden enumerar códigos internos por diccionario.
- **Matiz importante (control correcto):** `POST /api/orders` recalcula el descuento desde el carrito del servidor (`computeDiscount` además topa en el subtotal, `src/db.js:135-140`). Inflar el subtotal en validate **no** descuenta de más al pagar: solo revela qué descuento "habría" con ese subtotal ficticio.
- **Impacto:** erosión de margen; fuga de existencia/vigencia de cupones.
- **Recomendación:** libro de redenciones con unicidad cupón+usuario/email/número de uso, expiración y usos máximos; validate autenticado o ligado a un carrito recalculado en servidor y con rate-limit; códigos de alta entropía.
- **Verificado dinámicamente:** Sí para validate: `BIENVENIDA10` con `subtotal=100000` → `discount=10000` (sobre subtotal del cliente); código falso → 400 genérico. La reutilización en checkout quedó en código (no se creó pedido).

### M-05 — Pedidos fantasma e inventario: checkout invitado con pago no verificado y sin expiración de reserva
- **Severidad:** Medio.
- **CWE / OWASP:** CWE-400/CWE-841 (workflow); OWASP A04:2021.
- **Evidencia:** `POST /api/orders` es público (`server.js:529-606`); el stock se descuenta al crear el pedido para los 3 métodos (`server.js:590-594`), incluidos contra entrega/transferencia sin prueba de pago; el esquema de pedidos (`src/db.js:69-91`) no tiene TTL de reserva; solo el admin puede liberar stock cancelando (`server.js:825-829`); límite 30/10 min por IP.
- **Escenario:** rotando IPs, un atacante reserva todo el stock con pedidos COD/transferencia falsos (o "tarjeta" inventada, ver A-01); el catálogo queda agotado y la administración inundada de pedidos ficticios hasta que alguien cancele uno a uno.
- **Impacto:** denegación de inventario (DoS comercial) y carga operativa.
- **Recomendación:** autorizar el pago antes de reservar o reserva con TTL y liberación automática; verificación (email/teléfono OTP) para invitados y límites por email/teléfono/IP/dispositivo; revisión manual para cantidades altas; CAPTCHA adaptativo.
- **Verificado dinámicamente:** No. Exigiría crear pedidos reales. El comportamiento (descuento de stock en transacción) se confirmó por código.

### B-01 — Las respuestas API de éxito no llevan cabeceras de seguridad
- **Severidad:** Bajo.
- **CWE / OWASP:** CWE-693 (protection mechanism failure); OWASP A05:2021.
- **Evidencia:** `sendJson` (`server.js:30-39`) solo pone content-type/longitud/`no-store`; el éxito en `server.js:952` no pasa cabeceras, mientras que los errores sí (`server.js:989`) y los estáticos sí (`server.js:911-916`). Los 403/404 estáticos tampoco las llevan (`server.js:894,905`).
- **Prueba:** `GET /api/products?limit=1 → 200` solo con `content-type` y `cache-control`; el 404 de `/api/nope` sí trae CSP/`nosniff`/`X-Frame-Options`.
- **Impacto:** defensa en profundidad inconsistente (sniffing/clickjacking sobre JSON: bajo por el content-type declarado). La CSP estática además permite `style-src 'unsafe-inline'` e `img-src https:` (seguimiento por píxeles externos) — residual menor.
- **Recomendación:** aplicar `SECURITY_HEADERS` centralmente a toda respuesta (API: CSP `default-src 'none'` sería suficiente) y a los errores estáticos.
- **Verificado dinámicamente:** Sí.

### B-02 — CSRF: la protección solo actúa si llega `Origin`; no hay token CSRF
- **Severidad:** Bajo (mitigada por navegadores modernos + `SameSite=Lax`).
- **CWE / OWASP:** CWE-352; OWASP A01:2021.
- **Evidencia:** `server.js:931-935`: si no hay `Origin`, la mutación continúa. Cookie `SameSite=Lax` en `src/auth.js:47`.
- **Prueba:** `POST /api/newsletter` y `POST /api/auth/logout` con `Origin: http://evil.example` → `403 Origen no permitido` (antes de tocar BD). Con email inválido y **sin** `Origin`, la petición llega a validación (400 de email), confirmando que la rama sin Origin pasa.
- **Escenario residual:** clientes/navegadores/proxies que omitan `Origin` en un POST cross-site; en navegadores actuales el POST siempre lo envía y `Lax` retiene la cookie en POST cross-site, por lo que la explotación práctica es limitada. Un subdominio comprometido queda bloqueado por el chequeo de host cuando `Origin` está presente.
- **Recomendación:** exigir `Origin`/`Referer` coherente en toda mutación con cookie (o token CSRF en endpoints autenticados/admin); valorar `SameSite=Strict` para la cookie de sesión.
- **Verificado dinámicamente:** Sí.

### B-03 — Bordes de validación: `page` sin cota (500), 413 con corte de conexión y coerciones laxas de tipos
- **Severidad:** Bajo.
- **CWE / OWASP:** CWE-20 (improper input validation), CWE-400; OWASP A03/A08.
- **Evidencia y pruebas:**
  - `server.js:385-394`: `limit` está capado a 48, pero `page` no tiene máximo; el OFFSET puede desbordar int64 de SQLite. Prueba: `GET /api/products?page=9999999999999999999 → 500` genérico.
  - `server.js:41-57`: al superar el límite hace `reject + req.destroy()`. Prueba con body de 1,1 MB a `/api/cart`: el cliente recibe `RemoteDisconnected` sin respuesta (no un 413 JSON utilizable); el servidor siguió vivo (`GET` posterior → 200).
  - Coerciones `String(...)`/`Number(...)` en la entrada: `code:["BIENVENIDA10"]` fue aceptado como cupón válido en `/api/coupons/validate`; en `/api/cart` un `items` objeto y cantidades no numéricas se normalizan sin error (200 con carrito vacío/ajustado, seguro pero permisivo).
- **Impacto:** robustez/observabilidad: 500 evitables, scripting de clientes frágil, semánticas ambiguas. Sin impacto en integridad observado (los totales se recalculan).
- **Recomendación:** validar `page` como entero seguro con cota (p. ej. ≤10000 o validar OFFSET seguro) y devolver 400; no destruir el socket antes de responder 413 (descartar bytes y responder); validadores estrictos de tipo (`typeof string/number`, rechazar arrays/objetos donde no apliquen) con esquema compartido.
- **Verificado dinámicamente:** Sí (las tres conductas).

### B-04 — Reseñas sin compra verificada y unicidad solo en aplicación
- **Severidad:** Bajo.
- **CWE / OWASP:** CWE-837; OWASP A04:2021 / API8:2023 (security misconfiguration en integridad de contenido).
- **Evidencia:** `server.js:423-445` exige sesión, rating 1–5, unicidad por consulta (`server.js:435-436`) y recalcula la media, pero no comprueba compra del producto; `src/db.js:59-67` no define `UNIQUE(product_id,user_id)`. El handler es síncrono tras leer el body, lo que limita la carrera intra-proceso, pero no sustituye la restricción.
- **Escenario:** cuentas gratuitas (con rotación de IP frente al rate-limit de registro) publican una reseña falsa por producto y mueven la valoración media.
- **Impacto:** manipulación de reputación/ventas.
- **Recomendación:** etiquetar o exigir compra verificada para influir en la media; añadir `UNIQUE(product_id,user_id)` (con `NULL`s de reseñas semilla), moderación y límites por cuenta.
- **Verificado dinámicamente:** Parcial. Anónimo → `401` en `POST /api/products/:slug/reviews`. No se publicó reseña alguna.

### B-05 — Sin logging de seguridad ni auditoría de acciones admin
- **Severidad:** Bajo.
- **CWE / OWASP:** CWE-778 (insufficient logging); OWASP A09:2021.
- **Evidencia:** en todo el backend solo hay `console.log` de arranque (`server.js:997-1002`, que además imprime el email admin) y `console.error` en 500 (`server.js:991`). No se registran logins fallidos, accesos admin, cambios de estado, borrados, subidas ni intentos a `/api/orders/:code`; no hay log de accesos ni rastro actor→acción. Positivo: tampoco se loguea el body (sin PAN/contraseñas en claro en logs por diseño).
- **Escenario:** con una cuenta admin comprometida (C-01) no hay forma de reconstruir qué pedidos/clientes se tocaron ni detectar enumeración (A-02/M-01).
- **Recomendación:** logging estructurado y rotado (sin secretos: IP, actor, ruta, resultado, flags de rate-limit; PII minimizada/hasheada), auditoría append-only de mutaciones admin y alertas por anomalías.
- **Verificado dinámicamente:** No (revisión de código; no se inspeccionaron logs del host).

### B-06 — Administración: transiciones de pedido demasiado laxas y listados sin paginar
- **Severidad:** Bajo (requiere rol admin).
- **CWE / OWASP:** CWE-841 (improper enforcement of workflow); OWASP A04:2021.
- **Evidencia:** `server.js:809-840`: cualquier salto de estado es válido salvo cancelado-terminal y entregado→solo-cancelado; p. ej. `pendiente→entregado` o `enviado→pendiente`. Al cancelar se repone stock y se marca `reembolsado` sin vincular una devolución real de PSP. Listados sin límite: `GET /api/admin/orders` (`server.js:800-807`), productos (`732-742`) y clientes (`842-860`) devuelven **todo**; también `/api/orders/mine` sin paginar. Si el volumen crece, `itemsForOrders` (`server.js:176-191`) genera un `IN (…)` con miles de placeholders.
- **Escenario:** error operativo o admin comprometido altera el ciclo de vida y la tesorería contable sin freno ni rastro (ver B-05); crecimiento de datos degrada memoria/tiempos del panel.
- **Recomendación:** máquina de estados explícita con confirmación para cancelar/devolver y motivo obligatorio; pago/reembolso ligados a PSP; paginación y topes en todos los listados.
- **Verificado dinámicamente:** Parcial. Todas las rutas admin sin sesión → `401` (incl. `PUT …/status`, `DELETE`, `POST`). Las transiciones no se ejercitaron sin admin.

### B-07 — Subida de imágenes: sólida contra SVG/ejecución, pero sin re-encode ni cuotas
- **Severidad:** Bajo (solo admin).
- **CWE / OWASP:** CWE-434 (unrestricted upload), CWE-400; OWASP A03/A04.
- **Evidencia:** `server.js:784-798` exige admin, regex estricta `data:image/(jpeg|png|webp);base64,…`, ≤3 MB decodificados (body ≤6 MB), tipo por **bytes mágicos** (`server.js:777-782`, no por MIME declarado), nombre y extensión generados en servidor, escritura en `public/img/products/`. **SVG no se acepta** por esta vía (no hay magic ni regex para SVG); el `placeholder.svg` servido es un archivo confiable del repo. Los estáticos salen con `nosniff` y CSP. **Residuos:** no hay re-encode/limpieza de metadatos (un JPEG políglota con HTML añadido sigue siendo "JPEG válido" para el magic check; lo contiene `nosniff` + content-type por extensión), ni límite de dimensiones/píxeles (bomba de descompresión para navegadores), ni rate-limit/cuota de disco; y el campo `image` de producto (`server.js:656-661`) permite URLs `http://` externas (las de subida, no; `javascript:` queda bloqueado por el prefijo).
- **Escenario:** admin comprometido o malicioso llena el disco con subidas de 3 MB o sirve imágenes externas `http://` (tracking/mixto) / con dimensiones abusivas al resto de clientes.
- **Recomendación:** re-encodear con un decodificador en sandbox (o servicio) eliminando metadatos y políglotas, cap de píxeles/dimensiones, cuota y rate-limit por admin, forzar `https://` o rutas locales para la imagen de producto.
- **Verificado dinámicamente:** Parcial. `POST /api/admin/upload` anónimo → `401`. No se subió ningún archivo (habría requerido sesión admin y escribir en disco).

### I-01 — Ciclo de vida de cuentas incompleto: política mínima y sin MFA/reset/verificación
- **Severidad:** Informativo.
- **CWE / OWASP:** CWE-521 (weak password requirements); OWASP A07:2021.
- **Evidencia:** `server.js:474-475` solo exige 8–100 caracteres (sin lista de breached ni fortaleza); no existen rutas de cambio/recuperación de contraseña, verificación de email ni MFA (19 rutas revisadas, ninguna de este tipo), coherente con el README ("no envía correos transaccionales").
- **Impacto:** cuentas solo-secreto-de-usuario; un admin depende únicamente de su contraseña (la semilla `Admin123!` cumple la política, ver C-01). Sin recuperación, el soporte debe actuar fuera de banda.
- **Recomendación:** mínimo 12 en admin (o passphrases con screening tipo NIST SP 800-63B), MFA para rol admin, y flujo de reset con token de un solo uso y expiración cuando se integre correo.
- **Verificado dinámicamente:** No (ausencia confirmada por enumeración de rutas).

---

## 4. Controles revisados que SÍ están bien implementados

**Inyección y acceso a datos**
- SQL 100% parametrizado (`prepare(...).get/all/run` con `?`), incluidos placeholders generados solo como `?` en `itemsForOrders`. `ORDER BY` sale de un mapa whitelist (`SORTS`, `server.js:210-218`): el parámetro `sort` inyectado cayó a *relevance*. Pruebas SQLi en `q` (→0 resultados), slug (→404), `category` (→0) sin efecto.
- `LIKE`: se eliminan `%`/`_` del término antes de envolver en `%…%` (`server.js:356,736`); el resto es parámetro. (`q=%` equivale a buscar vacío: devuelve el catálogo público, sin fuga adicional.)
- Path traversal en estáticos: `normalize(join(publicDir, rel))` + guarda de prefijo (`server.js:892-897`). Variantes probadas (`/../server.js`, `%2e%2e%2f`, `..%2f`, `%5c`, `/../../data/store.db`, `/C:/Windows/win.ini`) → 403/404, sin contenido. `GET /data/store.db` → 404. Residuo teórico: un symlink dentro de `public/` apuntando fuera no se detecta (la guarda es léxica); ninguna ruta de subida crea symlinks.
- Sin `Access-Control-Allow-*` (no hay CORS emisivo) y `OPTIONS` → 405. Sin redirecciones en backend (no hay superficie open-redirect en servidor).

**Autorización e integridad de negocio**
- Admin gate en servidor antes del handler (`server.js:942-944`), con 401 anónimo / 403 rol incorrecto por diseño; verificado anónimo en stats/products/orders/customers/upload/DELETE/status. `orders/mine` y reseñas exigen sesión y filtran por `user_id` de la sesión.
- Sin mass-assignment de privilegios: el registro fija `role='customer'` ignorando el body (`server.js:478-479`); productos/pedidos construyen payloads explícitos campo a campo.
- Serializadores con whitelist de campos: nunca se exponen `password_hash` ni el token (el `_sessionToken` interno queda fuera al serializar).
- Precios/stock/totales **siempre** del servidor: `priceCart` ignora `price/total` del cliente (prueba: cliente declaró 0,01 → servidor respondió 79,99 y subtotal 377,99). Cantidades: floor, tope 99/producto, máx. 60 líneas, ajuste/aviso por stock y descarte de inactivos/agotados.
- Checkout transaccional (`BEGIN IMMEDIATE` + `UPDATE … WHERE stock>=?` + rollback, `server.js:561-600`); el descuento va topado al subtotal y el envío se calcula tras el descuento, por lo que el total no baja de cero. Cancelación admin con reposición, también transaccional; un pedido cancelado es terminal (sin doble reposición por esa vía).
- PAN/CVV no se persisten (el `last4` calculado ni siquiera se guarda).

**Autenticación y sesiones**
- scrypt con sal aleatoria de 16 bytes por usuario, clave de 64 bytes y `timingSafeEqual` (`src/auth.js:5-18`). Token de sesión de 32 bytes criptográficos, expiración comprobada y borrado al expirar; tokens inventados rechazados.
- Cookie `HttpOnly; SameSite=Lax; Path=/` con `Max-Age` alineado a la expiración en BD.
- Mensaje de login genérico ("Correo o contraseña incorrectos") — correcto en texto, débil en tiempo (M-01).

**CSRF, cabeceras y exposición**
- `Origin` cruzado → 403 antes de leer el body (verificado en newsletter y logout). En navegadores actuales esto + `SameSite=Lax` cubre el CSRF clásico de cookies.
- CSP razonable en estáticos (`script-src 'self'`, sin inline salvo estilos), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`, `Referrer-Policy`, `Permissions-Policy` sin cámara/micro/geo. API con `Cache-Control: no-store`. Sin cabecera `Server` observable. Errores 500 genéricos sin stack/SQL al cliente; 400/401/403/404/405/409/429 con mensajes controlados.
- Host por defecto `127.0.0.1` (lazo local seguro si no se cambia). Sin dependencias npm (superficie de supply-chain mínima). `.gitignore` excluye `data/`.

**Límites y validación**
- Body ≤1 MB (6 MB en upload) con corte en streaming; JSON malformado y no-objeto → 400; strings con longitudes acotadas en registro/pedido/producto/reseña/newsletter; enums de método de pago/estado validados en servidor y en BD (`CHECK`), FK activadas, `PRAGMA WAL`.
- Rate-limit en memoria presente en login/registro/pedidos/reseñas/newsletter (con las limitaciones de M-02). Rec-contadores fijos, no deslizantes: un atacante conoce la ventana exacta solo si la observa.
- Productos inactivos invisibles en catálogo público; favoritos/cookies no aplican a esta capa.

## 5. Pruebas dinámicas realizadas (resumen)

| Prueba | Resultado |
|--------|-----------|
| `GET /`, `GET /api/products` | 200; estáticos con CSP/nosniff/XFO; API éxito **sin** esas cabeceras (B-01) |
| SQLi en `q`, `sort`, slug, `category` | Sin efecto (0 resultados / 404 / fallback a relevance) |
| Traversal ×11 variantes + `/data/store.db` | 403/404, sin contenido |
| `GET /api/orders/NV-AAAAAA` | 404 genérico (ruta pública sin auth) |
| Admin anónimo ×8 (GET/POST/PUT/DELETE/upload) | 401 en todos |
| Reseña anónima, `orders/mine` anónimo | 401 |
| Token basura en `/api/auth/me` y admin | `user:null` / 401 |
| `POST /api/cart` precios falsos | Ignorados; precios/stock del servidor |
| `POST /api/coupons/validate` subtotal inflado / falso / array | Descuento sobre subtotal cliente (solo validate) / 400 / acepta array (B-03) |
| Registro con correo existente | 409 enumeración, sin insertar (M-01) |
| Login inexistente vs existente (password errónea) | 401 en ~2 ms vs ~365 ms (M-01/M-02) |
| CSRF Origin malicioso / mismo origen / sin Origin | 403 / llega a validación / llega a validación (B-02) |
| JSON malformado, body array | 400 limpios |
| Body 1,1 MB | Corte de conexión sin 413; servidor vivo después (B-03) |
| `page=9999999999999999999` | 500 genérico (B-03) |
| `OPTIONS`, `DELETE` producto público, `PUT /api/config`, `POST /` | 405; sin cabeceras CORS |
| `POST /api/orders {}` | 400 de validación, sin crear pedido |

Total: unas pocas decenas de peticiones, con 2 intentos de login y 1 de registro (todos fallidos, sin datos creados). No se ejecutaron fuerza bruta, carga ni enumeración masiva.

## 6. Suposiciones y limitaciones

- **Despliegue desconocido:** no se inspeccionaron variables de entorno, proxy ni la BD. La severidad de C-01/A-03 depende de si se definió `ADMIN_PASSWORD` al crear la BD y de si hay un proxy TLS que sobrescriba `X-Forwarded-Proto`. Por código, el fallback existe y las cuentas demo de cliente/ficticias se crean siempre al sembrar.
- **Sin datos vivos:** no se leyeron `data/store.db` (contiene hashes y tokens), ni logs del host, ni se usaron credenciales semilla para iniciar sesión. Lo autenticado (403 con rol cliente, `Set-Cookie` real, cookie Secure, fijación de sesión, reuso de cupón en checkout, carrera de stock bajo concurrencia, subida válida/políglota) quedó **no verificado dinámicamente** y se indica por hallazgo.
- **Pagos simulados:** el README declara pagos de demostración. A-01/A-03/M-05 se valoran para el supuesto de puesta en producción con comercio real; en demo local su impacto práctico es nulo.
- **Single-instance:** rate-limit en memoria, SQLite local y `scryptSync` se asumen de una sola instancia en `127.0.0.1`. Con múltiples réplicas o un proxy, cambian M-02 (IP compartida) y la propia noción de `Host`/`Origin`.
- **Frontend fuera de alcance:** la ausencia de sanitización HTML en servidor se compensa (o no) con el escape en frontend y la CSP; eso lo audita el otro informe. A nivel API no se encontró XSS reflejado (content-type JSON fijo, mensajes de error no reflejan entrada cruda; el único eco es el código de cupón desde BD).
- **No exhaustivo en tiempo de ejecución:** sin fuzzing, concurrencia ni análisis sobre la BD real; los contadores de rate-limit quedaron ejercitados solo en memoria durante las pruebas.
