// Vista de portada.
import { api } from '../api.js';
import { state } from '../store.js';
import { icon } from '../icons.js';
import { productGrid, skeletonCards, emptyState, toast, escapeHtml } from '../ui.js';

function heroCard(p, cls) {
  return `<div class="hv-card ${cls}">
    <div class="hv-img"><img src="${escapeHtml(p.image)}" alt="" width="300" height="300"></div>
    <div class="hv-meta"><span>${escapeHtml(p.name)}</span><strong>${'$' + p.price.toFixed(2)}</strong></div>
  </div>`;
}

const HERO_CHIPS = `
  <div class="hv-chip hv-chip-1">
    <span class="chip-ic">${icon('truck', 16)}</span>
    <span>Envío gratis<small>en pedidos desde ${state.config?.shipping?.freeFrom ?? 50} USD</small></span>
  </div>
  <div class="hv-chip hv-chip-2">
    <span class="chip-ic">${icon('star', 15)}</span>
    <span>4.8 / 5<small>+2,400 reseñas verificadas</small></span>
  </div>`;

export async function renderHome(root, ctx) {
  const cats = state.categories || [];
  const freeFrom = state.config?.shipping?.freeFrom ?? 50;

  root.innerHTML = `<div class="view-inner">
    <section class="hero">
      <div class="container hero-inner">
        <div class="hero-copy">
          <span class="eyebrow"><span class="eyebrow-dot"></span> Nueva temporada · Ofertas hasta <strong>-40%</strong></span>
          <h1>Todo lo que buscas, <span class="hl">en un solo lugar.</span></h1>
          <p class="hero-lead">Tecnología, hogar, moda, mascotas y mucho más. Productos originales, precios justos y envío gratis en pedidos mayores a $${freeFrom}.</p>
          <div class="hero-cta">
            <a class="btn btn-primary btn-lg" href="#/tienda">Explorar la tienda ${icon('arrowRight', 18)}</a>
            <a class="btn btn-outline btn-lg" href="#/tienda?onSale=1">${icon('percent', 17)} Ver ofertas</a>
          </div>
          <div class="hero-stats">
            <div class="hero-stat"><strong>+2,400</strong><span>reseñas verificadas</span></div>
            <div class="hero-stat"><strong>4.8 / 5</strong><span>valoración promedio</span></div>
            <div class="hero-stat"><strong>24/7</strong><span>atención al cliente</span></div>
          </div>
        </div>
        <div class="hero-visual" id="heroVisual" aria-hidden="true">
          <div class="hv-card hv-main"><div class="hv-img sk" style="border-radius:14px"></div></div>
          <div class="hv-card hv-second"><div class="hv-img sk" style="border-radius:14px"></div></div>
        </div>
      </div>
    </section>

    <section class="trust-bar" aria-label="Beneficios de comprar en Nuvora">
      <div class="container trust-grid">
        <div class="trust-item"><span class="trust-ic">${icon('truck', 21)}</span><div><strong>Envío gratis</strong><span>En pedidos desde $${freeFrom}</span></div></div>
        <div class="trust-item"><span class="trust-ic">${icon('refresh', 21)}</span><div><strong>Devoluciones fáciles</strong><span>Hasta 30 días naturales</span></div></div>
        <div class="trust-item"><span class="trust-ic">${icon('shield', 21)}</span><div><strong>Pago 100% seguro</strong><span>Tarjeta, transferencia o efectivo</span></div></div>
        <div class="trust-item"><span class="trust-ic">${icon('headset', 21)}</span><div><strong>Atención 24/7</strong><span>Estamos para ayudarte siempre</span></div></div>
      </div>
    </section>

    <section class="section container">
      <div class="section-head">
        <div>
          <div class="section-eyebrow">Explora</div>
          <h2 class="section-title">Compra por categoría</h2>
          <p class="section-sub">Encuentra justo lo que necesitas, de un vistazo.</p>
        </div>
        <a class="link" href="#/tienda">Ver todo ${icon('arrowRight', 15)}</a>
      </div>
      <div class="cat-grid">
        ${cats.map((c) => `<a class="cat-card" href="#/tienda?cat=${encodeURIComponent(c.slug)}" style="--cat:${escapeHtml(c.color)}">
          <span class="cat-ic" aria-hidden="true">${escapeHtml(c.emoji)}</span>
          <span class="cat-info"><span class="cat-name">${escapeHtml(c.name)}</span><span class="cat-count">${c.count} ${c.count === 1 ? 'producto' : 'productos'}</span></span>
          <span class="cat-arrow">${icon('chevronRight', 18)}</span>
        </a>`).join('')}
      </div>
    </section>

    <section class="section-white">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="section-eyebrow">Aprovecha hoy</div>
            <h2 class="section-title">Ofertas del día</h2>
            <p class="section-sub">Precios rebajados por tiempo limitado. Se agotan rápido.</p>
          </div>
          <div class="section-tools">
            <span class="countdown" id="dealCountdown">${icon('clock', 15)} Termina en <span class="cd-num" id="cdH">00</span>:<span class="cd-num" id="cdM">00</span>:<span class="cd-num" id="cdS">00</span></span>
            <a class="link" href="#/tienda?onSale=1">Ver todas ${icon('arrowRight', 15)}</a>
          </div>
        </div>
        <div id="dealsGrid">${skeletonCards(8)}</div>

        <div class="promo-grid">
          <a class="promo promo-1" href="#/tienda?cat=tecnologia">
            <div class="promo-copy">
              <div class="promo-kicker">Tecnología</div>
              <h3 class="promo-title">Gadgets que hacen tu día más fácil</h3>
              <p class="promo-text">Audio, wearables y accesorios con hasta 30% de descuento.</p>
              <span class="promo-link">Ver tecnología ${icon('arrowRight', 15)}</span>
            </div>
            <div class="promo-img"><img src="/img/products/audifonos-inalambricos-pro.jpg" alt="" loading="lazy"></div>
          </a>
          <a class="promo promo-2" href="#/tienda?cat=hogar">
            <div class="promo-copy">
              <div class="promo-kicker">Hogar y cocina</div>
              <h3 class="promo-title">Renueva tu hogar sin gastar de más</h3>
              <p class="promo-text">Freidoras, cafeteras y esenciales para toda la familia.</p>
              <span class="promo-link">Ver hogar ${icon('arrowRight', 15)}</span>
            </div>
            <div class="promo-img"><img src="/img/products/freidora-de-aire-5l.jpg" alt="" loading="lazy"></div>
          </a>
        </div>
      </div>
    </section>

    <section class="section container">
      <div class="section-head">
        <div>
          <div class="section-eyebrow">Favoritos de la comunidad</div>
          <h2 class="section-title">Los más vendidos</h2>
        </div>
        <a class="link" href="#/tienda?sort=popular">Ver todos ${icon('arrowRight', 15)}</a>
      </div>
      <div id="popularGrid">${skeletonCards(4)}</div>
    </section>

    <section class="section container">
      <div class="section-head">
        <div>
          <div class="section-eyebrow">Recién llegados</div>
          <h2 class="section-title">Novedades que te van a encantar</h2>
        </div>
        <a class="link" href="#/tienda?sort=newest">Ver novedades ${icon('arrowRight', 15)}</a>
      </div>
      <div id="newestGrid">${skeletonCards(4)}</div>
    </section>

    <section class="newsletter-wrap container">
      <div class="newsletter">
        <div class="newsletter-copy">
          <div class="newsletter-kicker">Únete al club Nuvora</div>
          <h2>Ofertas exclusivas directo en tu correo</h2>
          <p>Suscríbete y recibe un 10% de descuento en tu primera compra, además de lanzamientos y promociones antes que nadie.</p>
        </div>
        <div>
          <div id="nlFormWrap">
            <form class="newsletter-form" id="newsletterForm" novalidate>
              <input class="input" type="email" id="nlEmail" name="email" placeholder="tucorreo@ejemplo.com" aria-label="Correo electrónico" required maxlength="254">
              <button class="btn btn-light btn-lg" type="submit">Quiero mi 10% ${icon('arrowRight', 16)}</button>
            </form>
            <p class="newsletter-note">Sin spam. Puedes darte de baja cuando quieras.</p>
          </div>
        </div>
      </div>
    </section>
  </div>`;

  // Cuenta regresiva hasta la medianoche
  const cdH = root.querySelector('#cdH');
  const cdM = root.querySelector('#cdM');
  const cdS = root.querySelector('#cdS');
  const tick = () => {
    const now = new Date();
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0);
    let diff = Math.max(0, Math.floor((end - now) / 1000));
    const h = Math.floor(diff / 3600);
    const m = Math.floor((diff % 3600) / 60);
    const s = diff % 60;
    cdH.textContent = String(h).padStart(2, '0');
    cdM.textContent = String(m).padStart(2, '0');
    cdS.textContent = String(s).padStart(2, '0');
  };
  tick();
  const timer = setInterval(tick, 1000);

  // Boletín
  const nlForm = root.querySelector('#newsletterForm');
  nlForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = root.querySelector('#nlEmail');
    const email = input.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      toast('Escribe un correo electrónico válido.', 'error');
      input.focus();
      return;
    }
    const btn = nlForm.querySelector('button');
    btn.disabled = true;
    btn.textContent = 'Enviando…';
    try {
      await api('/api/newsletter', { method: 'POST', body: { email } });
      if (!ctx.isCurrent()) return;
      root.querySelector('#nlFormWrap').innerHTML = `<div class="nl-success">${icon('checkCircle', 22)}<span>¡Listo! Revisa tu correo: te enviamos el cupón <strong>BIENVENIDA10</strong>.</span></div>`;
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false;
      btn.textContent = 'Quiero mi 10%';
    }
  });

  const fill = async (selector, url, transform, emptyText) => {
    const el = root.querySelector(selector);
    try {
      const data = await api(url);
      if (!ctx.isCurrent()) return;
      const items = transform ? transform(data.items) : data.items;
      el.innerHTML = items.length ? productGrid(items) : emptyState({ iconName: 'box', title: 'Aún no hay productos aquí', text: emptyText });
    } catch (err) {
      if (!ctx.isCurrent()) return;
      el.innerHTML = emptyState({ iconName: 'alert', title: 'No pudimos cargar esta sección', text: err.message || 'Inténtalo de nuevo en unos segundos.' });
    }
  };

  // Carga en paralelo de las secciones dinámicas
  Promise.all([
    api('/api/products?featured=1&sort=discount&limit=3').then((data) => {
      if (!ctx.isCurrent()) return;
      const items = data.items.slice(0, 3);
      const visual = root.querySelector('#heroVisual');
      if (!items.length) {
        visual.innerHTML = `<div class="hv-card hv-main"><div class="hv-img"><img src="/img/products/placeholder.svg" alt=""></div></div>`;
        return;
      }
      visual.innerHTML =
        (items[2] ? heroCard(items[2], 'hv-third') : '') +
        heroCard(items[0], 'hv-main') +
        (items[1] ? heroCard(items[1], 'hv-second') : '') +
        HERO_CHIPS;
    }).catch(() => {
      if (ctx.isCurrent()) root.querySelector('#heroVisual').innerHTML = HERO_CHIPS;
    }),
    fill('#dealsGrid', '/api/products?onSale=1&sort=discount&limit=8'),
    fill('#popularGrid', '/api/products?sort=popular&limit=4'),
    fill('#newestGrid', '/api/products?sort=newest&limit=4'),
  ]);

  return () => clearInterval(timer);
}
