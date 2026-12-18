// Descarga fotos de producto desde Unsplash (búsqueda pública) a public/img/products.
// Uso: npm run fetch-images
// Solo se ejecuta una vez; la tienda funciona sin conexión con las imágenes locales.

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { products } from '../src/seed-data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/img/products');
const STOP = new Set(['product', 'set', 'kit', 'for', 'with', 'and', 'the', 'a', 'of', 'on', 'in', 'de', 'la']);

const only = process.argv.slice(2);
const list = only.length ? products.filter((p) => only.includes(p.slug)) : products;

async function search(query) {
  const url = `https://unsplash.com/napi/search/photos?query=${encodeURIComponent(query)}&per_page=20&page=1`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Unsplash respondió ${res.status}`);
  const data = await res.json();
  return data.results || [];
}

function tokenize(text) {
  return (text || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((t) => t && !STOP.has(t));
}

function scorePhoto(photo, query, used) {
  if (used.has(photo.id)) return -1;
  const raw = photo.urls?.raw || '';
  if (!raw.startsWith('https://images.unsplash.com/')) return -1; // fuera fotos premium (Unsplash+)
  if (photo.premium || photo.plus) return -1;
  const tokens = tokenize(query);
  const alt = (photo.alt_description || '').toLowerCase();
  const desc = (photo.description || '').toLowerCase();
  const tags = (photo.tags || []).map((t) => (t.title || '').toLowerCase()).join(' ');
  const hay = `${alt} ${desc} ${tags}`;
  let score = 0;
  for (const t of tokens) {
    const stem = t.length > 4 ? t.slice(0, -1) : t;
    if (hay.includes(stem)) score += 3;
  }
  if (photo.width >= 1200) score += 1;
  if (photo.width >= photo.height) score += 0.5; // preferimos horizontales (mejor recorte cuadrado)
  return score;
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const used = new Set();
  const credits = [];
  const failures = [];

  for (const product of list) {
    let chosen = null;
    let candidates = [];
    try {
      await new Promise((r) => setTimeout(r, 350));
      candidates = await search(product.query);
      const ranked = candidates
        .map((p) => ({ p, s: scorePhoto(p, product.query, used) }))
        .filter((x) => x.s > 0)
        .sort((a, b) => b.s - a.s);
      chosen = ranked[0]?.p || null;

      // Segundo intento con una consulta más corta si no hubo buenos resultados
      if (!chosen) {
        const shorter = product.query.split(' ').slice(0, 2).join(' ');
        const more = await search(shorter);
        candidates = [...candidates, ...more];
        const ranked2 = candidates
          .map((p) => ({ p, s: scorePhoto(p, shorter, used) + 1 }))
          .filter((x) => x.s > 0)
          .sort((a, b) => b.s - a.s);
        chosen = ranked2[0]?.p || null;
      }
    } catch (err) {
      console.error(`✗ ${product.slug}: ${err.message}`);
      failures.push(product.slug);
      continue;
    }

    if (!chosen) {
      console.error(`✗ ${product.slug}: sin resultados para "${product.query}"`);
      failures.push(product.slug);
      continue;
    }

    used.add(chosen.id);
    const base = chosen.urls.raw.split('?')[0];
    const imgUrl = `${base}?ixlib=rb-4.1.0&auto=format&fit=crop&crop=entropy&w=900&h=900&q=80&fm=jpg`;
    const dest = path.join(OUT_DIR, `${product.slug}.jpg`);
    try {
      const res = await fetch(imgUrl);
      if (!res.ok) throw new Error(`descarga ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      await writeFile(dest, buf);
      credits.push({
        slug: product.slug,
        unsplash_id: chosen.id,
        author: chosen.user?.name || '',
        author_url: chosen.user?.links?.html || '',
        photo_url: chosen.links?.html || '',
        alt: chosen.alt_description || '',
      });
      console.log(`✓ ${product.slug} (${Math.round(buf.length / 1024)} KB) — ${chosen.alt_description || 'sin descripción'}`);
    } catch (err) {
      console.error(`✗ ${product.slug}: ${err.message}`);
      failures.push(product.slug);
    }
  }

  if (!only.length) {
    await writeFile(path.join(OUT_DIR, 'CREDITS.json'), JSON.stringify(credits, null, 2));
  }
  console.log(`\nListo: ${credits.length} imágenes, ${failures.length} fallos.`);
  if (failures.length) {
    console.log('Fallos:', failures.join(', '));
    process.exitCode = 1;
  }
}

main();
