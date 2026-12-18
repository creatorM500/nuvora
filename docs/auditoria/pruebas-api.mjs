const BASE = 'http://127.0.0.1:3000';
let pass = 0, fail = 0;
const ok = (cond, label) => { if (cond) { pass++; } else { fail++; console.log('  ✗ FALLO:', label); } };

function client() {
  let cookie = '';
  return async (method, path, body) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { Origin: BASE, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const setC = res.headers.get('set-cookie');
    if (setC) cookie = setC.split(';')[0];
    let data = null;
    const text = await res.text();
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data };
  };
}

const anon = client();
const customer = client();
const admin = client();

// 1. Config y catálogo
let r = await anon('GET', '/api/config');
ok(r.status === 200 && r.data.categories.length === 8, 'config 8 categorías');
ok(r.data.categories.every((c) => c.count > 0), 'cada categoría tiene productos');
r = await anon('GET', '/api/products?limit=12');
ok(r.status === 200 && r.data.total === 42 && r.data.items.length === 12 && r.data.pages === 4, `catálogo total/pages (${r.data.total}/${r.data.pages})`);
r = await anon('GET', '/api/products?q=freidora');
ok(r.data.total === 1 && r.data.items[0].slug === 'freidora-de-aire-5l', 'búsqueda q=freidora');
r = await anon('GET', '/api/products?category=moda&sort=price_asc');
ok(r.data.total === 5 && r.data.items[0].price <= r.data.items[4].price, 'filtro categoría + orden precio');
r = await anon('GET', '/api/products?onSale=1&sort=discount');
ok(r.data.items.every((p) => p.discount > 0) && r.data.items[0].discount >= r.data.items[1].discount, 'onSale + sort discount');
r = await anon('GET', '/api/products?min=20&max=40&rating=4');
ok(r.data.items.every((p) => p.price >= 20 && p.price <= 40 && p.rating >= 4), 'filtros precio/rating');

// 2. Detalle
r = await anon('GET', '/api/products/audifonos-inalambricos-pro');
ok(r.status === 200 && r.data.product.id && r.data.reviews.length >= 2 && r.data.related.length === 4, 'detalle + reseñas + relacionados');
const prod = r.data.product;
ok(prod.discount === Math.round((1 - 79.99 / 119.99) * 100), 'descuento calculado');
r = await anon('GET', '/api/products/no-existe');
ok(r.status === 404, 'producto inexistente 404');

// 3. Carrito servidor
r = await anon('POST', '/api/cart', { items: [{ id: prod.id, qty: 2 }, { id: 99999, qty: 1 }] });
ok(r.status === 200 && r.data.items.length === 1 && r.data.subtotal === 159.98 && r.data.issues.length === 1, `carrito (${r.data.subtotal})`);
r = await anon('POST', '/api/cart', { items: [{ id: prod.id, qty: 999 }] });
ok(r.data.items[0].qty === prod.stock && r.data.issues[0].type === 'adjusted', 'ajuste por stock');

// 4. Cupones
r = await anon('POST', '/api/coupons/validate', { code: 'BIENVENIDA10', subtotal: 100 });
ok(r.status === 200 && r.data.discount === 10, 'cupón 10%');
r = await anon('POST', '/api/coupons/validate', { code: 'NOPE', subtotal: 100 });
ok(r.status === 400, 'cupón inválido 400');

// 5. Registro / login / me
const email = `test${Date.now()}@example.com`;
r = await customer('POST', '/api/auth/register', { name: 'Test Usuario', email, password: 'Password123' });
ok(r.status === 200 && r.data.user.email === email && r.data.user.role === 'customer', 'registro');
r = await customer('GET', '/api/auth/me');
ok(r.data.user?.email === email, 'me tras registro');
r = await anon('POST', '/api/auth/register', { name: 'X', email: 'mal', password: '123' });
ok(r.status === 400, 'validación registro');
r = await anon('POST', '/api/auth/register', { name: 'Otro', email, password: 'Password123' });
ok(r.status === 409, 'correo duplicado 409');
r = await anon('POST', '/api/auth/login', { email, password: 'incorrecta' });
ok(r.status === 401, 'login incorrecto 401');

// 6. Reseña
r = await customer('POST', '/api/products/audifonos-inalambricos-pro/reviews', { rating: 5, comment: 'Excelente sonido y muy cómodos.' });
ok(r.status === 200 && r.data.reviewCount === prod.reviewCount + 1, 'crear reseña');
r = await customer('POST', '/api/products/audifonos-inalambricos-pro/reviews', { rating: 4, comment: 'Otra vez reseña duplicada.' });
ok(r.status === 409, 'reseña duplicada 409');
r = await anon('POST', '/api/products/audifonos-inalambricos-pro/reviews', { rating: 5, comment: 'Sin sesión no se puede.' });
ok(r.status === 401, 'reseña sin sesión 401');

// 7. Pedido como cliente (contra entrega) con cupón
const cafe = (await anon('GET', '/api/products/cafe-grano-especialidad')).data.product;
const stockBefore = cafe.stock;
r = await customer('POST', '/api/orders', {
  items: [{ id: cafe.id, qty: 2 }],
  customer: { name: 'Test Usuario', email, phone: '+1 555 123 4567', address: 'Calle Prueba 123', city: 'Ciudad Demo', region: 'Centro', postalCode: '01010' },
  payment: { method: 'cod' },
  coupon: 'BIENVENIDA10',
});
ok(r.status === 200 && r.data.order.code.startsWith('NV-') && r.data.order.status === 'pendiente' && r.data.order.paymentStatus === 'pendiente', `pedido COD creado ${r.data.order?.code || JSON.stringify(r.data)}`);
const orderCode = r.data.order.code;
// Verificar totales: 2 x 24.90 = 49.80; -10% = 4.98; subtotal con desc 44.82 < 50 => envío 6.90; total 51.72
ok(Math.abs(r.data.order.total - 51.72) < 0.001, `totales del pedido (${r.data.order.total})`);
const stockAfter = (await anon('GET', '/api/products/cafe-grano-especialidad')).data.product.stock;
ok(stockAfter === stockBefore - 2, 'stock descontado');
r = await customer('GET', '/api/orders/mine');
ok(r.data.orders.some((o) => o.code === orderCode), 'mis pedidos incluye el nuevo');
r = await anon('GET', `/api/orders/${orderCode}`);
ok(r.status === 200 && r.data.order.items[0].name.includes('Café'), 'pedido por código');
r = await anon('GET', '/api/orders/NV-NOEXIS');
ok(r.status === 404, 'pedido inexistente 404');

// 8. Pedido con tarjeta (inválida y válida)
r = await anon('POST', '/api/orders', {
  items: [{ id: cafe.id, qty: 1 }],
  customer: { name: 'Ana Prueba', email: 'ana@example.com', phone: '5551234567', address: 'Calle 1 #2-3', city: 'Demo' },
  payment: { method: 'card', card: { number: '4111111111111111', holder: 'ANA PRUEBA', expiry: '01/20', cvv: '123' } },
});
ok(r.status === 400, 'tarjeta vencida 400');
r = await anon('POST', '/api/orders', {
  items: [{ id: cafe.id, qty: 1 }],
  customer: { name: 'Ana Prueba', email: 'ana@example.com', phone: '5551234567', address: 'Calle 1 #2-3', city: 'Demo' },
  payment: { method: 'card', card: { number: '4111 1111 1111 1111', holder: 'ANA PRUEBA', expiry: '12/30', cvv: '123' } },
});
ok(r.status === 200 && r.data.order.paymentStatus === 'pagado' && r.data.order.status === 'preparando', 'pedido tarjeta pagado');
r = await anon('POST', '/api/orders', {
  items: [],
  customer: { name: 'Ana Prueba', email: 'ana@example.com', phone: '5551234567', address: 'Calle 1 #2-3', city: 'Demo' },
  payment: { method: 'cod' },
});
ok(r.status === 400, 'pedido vacío 400');

// 9. Newsletter
r = await anon('POST', '/api/newsletter', { email: 'news@example.com' });
ok(r.status === 200, 'newsletter');

// 10. Admin
r = await customer('GET', '/api/admin/stats');
ok(r.status === 403, 'cliente no puede ver admin (403)');
r = await anon('GET', '/api/admin/stats');
ok(r.status === 401, 'anónimo no puede ver admin (401)');
r = await admin('POST', '/api/auth/login', { email: 'admin@nuvora.shop', password: 'Admin123!' });
ok(r.status === 200 && r.data.user.role === 'admin', 'login admin');
r = await admin('GET', '/api/admin/stats');
ok(r.status === 200 && r.data.revenue > 0 && r.data.ordersCount >= 10 && r.data.salesByDay.length === 7 && r.data.lowStock.length > 0, `stats admin (rev ${r.data.revenue}, pedidos ${r.data.ordersCount})`);
r = await admin('GET', '/api/admin/products');
ok(r.data.products.length === 42, 'admin lista productos');
r = await admin('POST', '/api/admin/products', { name: 'Producto de Prueba', category: 'tecnologia', description: 'Descripción de prueba suficientemente larga.', price: 25, comparePrice: 30, stock: 7, features: 'Una\nDos', image: '' });
ok(r.status === 201 && r.data.product.slug === 'producto-de-prueba' && r.data.product.discount === 17 && r.data.product.image.includes('placeholder'), 'crear producto');
const newId = r.data.product.id;
r = await admin('PUT', `/api/admin/products/${newId}`, { name: 'Producto de Prueba Editado', category: 'hogar', description: 'Descripción editada de prueba suficientemente larga.', price: 20, comparePrice: '', stock: 3, isFeatured: true, isActive: true });
ok(r.status === 200 && r.data.product.name.endsWith('Editado') && r.data.product.category.slug === 'hogar' && r.data.product.isFeatured, 'editar producto');
r = await admin('PUT', `/api/admin/products/${newId}`, { name: 'Prod', category: 'hogar', description: 'Descripción editada de prueba suficientemente larga.', price: 20, comparePrice: 10, stock: 3 });
ok(r.status === 400, 'comparePrice <= price rechazado');
r = await admin('POST', '/api/admin/upload', { dataUrl: 'data:image/png;base64,iVBORw0KGgo=' });
ok(r.status === 200 && r.data.url.startsWith('/img/products/upload-'), 'subir imagen');
r = await admin('DELETE', `/api/admin/products/${newId}`);
ok(r.status === 200, 'eliminar producto');
r = await admin('GET', '/api/admin/orders');
const target = r.data.orders.find((o) => o.code === orderCode);
ok(!!target, 'admin ve pedidos');
r = await admin('PUT', `/api/admin/orders/${target.id}/status`, { status: 'entregado' });
ok(r.status === 200 && r.data.order.status === 'entregado' && r.data.order.paymentStatus === 'pagado', 'marcar entregado (COD -> pagado)');
const stockPreCancel = (await anon('GET', '/api/products/cafe-grano-especialidad')).data.product.stock;
r = await admin('PUT', `/api/admin/orders/${target.id}/status`, { status: 'cancelado' });
ok(r.status === 200 && r.data.order.status === 'cancelado' && r.data.order.paymentStatus === 'reembolsado', 'entregado -> cancelado (reembolso si pagado)');
const stockPostCancel = (await anon('GET', '/api/products/cafe-grano-especialidad')).data.product.stock;
ok(stockPostCancel === stockPreCancel + 2, 'stock restaurado al cancelar');
r = await admin('PUT', `/api/admin/orders/${target.id}/status`, { status: 'pendiente' });
ok(r.status === 409, 'no reabrir cancelado');
r = await admin('GET', '/api/admin/customers');
ok(r.data.customers.length >= 6 && r.data.customers.some((c) => c.email === 'admin@nuvora.shop'), 'admin clientes');

// 11. Logout
r = await customer('POST', '/api/auth/logout');
r = await customer('GET', '/api/auth/me');
ok(r.data.user === null, 'logout limpia sesión');

// 12. Seguridad básica
r = await anon('GET', '/api/config');
ok(r.status === 200, 'config sigue viva');
const res = await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify({ email: 'a@b.com', password: 'x' }) });
ok(res.status === 403, 'origen cruzado rechazado');

console.log(`\nResultados: ${pass} OK, ${fail} fallos`);
process.exit(fail ? 1 : 0);
