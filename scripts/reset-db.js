// Borra la base de datos y la vuelve a crear con el catálogo de src/seed-data.js.
// Uso: npm run reset-db   (¡se pierden pedidos, usuarios y productos creados después!)
import fs from 'node:fs';
import path from 'node:path';
import { config, dbPath } from '../src/config.js';

for (const suffix of ['', '-wal', '-shm']) {
  const file = dbPath + suffix;
  if (fs.existsSync(file)) fs.rmSync(file);
}
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

await import('../src/db.js');
console.log(`Base de datos regenerada en ${path.relative(process.cwd(), config.dataDir)}\\store.db`);
