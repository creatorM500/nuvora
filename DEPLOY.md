# Desplegar en Render — Nuvora

Render es una plataforma gratuita que soporta Node.js y te da HTTPS automático, deploy continuo y logs en tiempo real.

## Requisitos

- Cuenta en [render.com](https://render.com)
- Tu código en Git (GitHub, GitLab o Bitbucket)
- Node.js 24+ (Render lo detecta con `.node-version`)

## Opción 1: Blueprint automático (recomendado)

1. **Sube tu código a Git:**
   ```bash
   cd nuvora
   git init
   git add .
   git commit -m "Tienda lista para producción"
   git remote add origin https://github.com/tu-usuario/nuvora.git
   git push -u origin main
   ```

2. **Crea un Blueprint en Render:**
   - Ve a [dashboard.render.com](https://dashboard.render.com)
   - Clic en **New +** → **Blueprint**
   - Conecta tu repositorio
   - Render detectará `render.yaml` y creará el servicio automáticamente

3. **Configura las variables sensibles:**
   En el dashboard de Render, ve a tu servicio → **Environment** y agrega:
   - `ADMIN_EMAIL`: tu correo (ej. `admin@tutienda.com`)
   - `ADMIN_PASSWORD`: una contraseña segura (no uses `Admin123!`)
   - `PUBLIC_URL`: Render lo genera automáticamente (`https://nuvora.onrender.com`)

4. **Despliega:**
   - Render instala dependencias (ninguna en tu caso) y ejecuta `node server.js`
   - Espera 2–3 minutos a que esté listo
   - Abre la URL que te da Render

## Opción 2: Manual (sin Blueprint)

1. **Crea un Web Service:**
   - Dashboard → **New +** → **Web Service**
   - Conecta tu repositorio

2. **Configuración básica:**
   - **Name:** `nuvora`
   - **Runtime:** Node
   - **Build Command:** `echo "Sin dependencias"`
   - **Start Command:** `node server.js`
   - **Plan:** Free

3. **Variables de entorno obligatorias:**
   ```
   NODE_ENV=production
   DEMO_MODE=0
   ADMIN_EMAIL=admin@tutienda.com
   ADMIN_PASSWORD=TuClaveSegura123!
   ```

4. **Disco persistente:**
   - En **Disks**, agrega un disco:
     - **Name:** `nuvora-data`
     - **Mount Path:** `/opt/render/project/src/data`
     - **Size:** 1 GB

5. **Despliega** y verifica los logs

## Verificar que funciona

Una vez desplegado, comprueba:

1. **La página principal** carga sin errores
2. **Puedes iniciar sesión** como admin con las credenciales que configuraste
3. **Los logs en Render** muestran:
   ```
   Nuvora está en marcha
   ➜  https://tu-app.onrender.com
   ```

## Configurar Stripe (pagos reales)

Si quieres cobrar con tarjeta:

1. **Crea una cuenta en Stripe** y obtén tus claves
2. **Agrega las variables en Render:**
   ```
   STRIPE_SECRET_KEY=sk_live_...
   STRIPE_WEBHOOK_SECRET=whsec_...
   PUBLIC_URL=https://tu-app.onrender.com
   ```

3. **Configura el webhook en Stripe:**
   - Ve a [dashboard.stripe.com/webhooks](https://dashboard.stripe.com/webhooks)
   - Agrega endpoint: `https://tu-app.onrender.com/api/payments/webhook`
   - Selecciona los 6 eventos:
     - `checkout.session.completed`
     - `checkout.session.async_payment_succeeded`
     - `checkout.session.async_payment_failed`
     - `checkout.session.expired`
     - `payment_intent.payment_failed`
     - `charge.refunded`
   - Copia el **Signing secret** y ponlo en `STRIPE_WEBHOOK_SECRET`

## Configurar Resend (correos reales)

Para que los correos salgan de verdad:

1. **Crea cuenta en Resend** y verifica tu dominio
2. **Agrega en Render:**
   ```
   RESEND_API_KEY=re_...
   MAIL_FROM=Nuvora <no-reply@tutienda.com>
   ```

3. **Prueba desde el panel:**
   - Panel admin → pestaña **Integraciones**
   - Envía un correo de prueba

## Limitaciones del plan gratuito

| Carácteristica | Plan Free | Plan Starter ($7/mes) |
|---|---|---|
| Precio | $0 | $7 |
| Sleep | Sí (15 min sin tráfico) | No |
| Disco | 1 GB (se reinicia semanalmente) | Permanente |
| HTTPS | ✅ Automático | ✅ Automático |
| Deploy automático | ✅ | ✅ |
| Logs | ✅ 1 día | ✅ 7 días |

**Importante:** En el plan gratuito, el disco se reinicia cada semana y el servicio se duerme después de 15 minutos sin tráfico (el primer acceso tarda ~30 s en despertarlo).

Para producción seria con ventas reales, considera el plan Starter.

## Dominio propio

Para usar tu propio dominio (ej. `tutienda.com`):

1. En Render: **Settings** → **Custom Domains**
2. Agrega tu dominio
3. Configura los registros DNS según las instrucciones
4. Render genera el certificado TLS automáticamente

## Solución de problemas

**El servicio no arranca:**
- Revisa los logs en Render
- Verifica que `ADMIN_PASSWORD` no sea `Admin123!`
- Asegúrate de que `NODE_ENV=production` y `DEMO_MODE=0`

**La base de datos se pierde cada semana:**
- Normal en el plan gratuito
- Para producción, usa el plan Starter o una base de datos externa (PostgreSQL de Render, Supabase, etc.)

**"Cannot find module" al arrancar:**
- Verifica que todos los archivos están en Git (revisa `.gitignore`)
- Asegúrate de que `package.json` está en la raíz

**El sitio tarda mucho en la primera carga:**
- El servicio está dormido, tarda ~30 s en despertar
- Es normal en el plan gratuito

## Próximos pasos

Cuando tu tienda crezca:

1. **Actualiza a plan Starter** ($7/mes) para evitar el sleep
2. **Migra a PostgreSQL** si esperas mucho tráfico (Render ofrece una gratuita por 30 días)
3. **Configura monitoreo** con Sentry o similar
4. **Agrega CDN** para las imágenes de productos

---

**¿Listo?** Sube tu código a Git y sigue la Opción 1. Render hace todo el trabajo pesado.
