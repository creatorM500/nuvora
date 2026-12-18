// Respaldos automáticos de la base de datos SQLite.
// Usa VACUUM INTO (copia consistente en caliente, sin bloquear escrituras).
import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.js';
import { config } from './config.js';

export function backupDir() {
  return path.join(config.dataDir, 'backups');
}

function stamp() {
  return new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
}

export function listBackups() {
  const dir = backupDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.db'))
    .map((name) => {
      const full = path.join(dir, name);
      let size = 0;
      let mtime = null;
      try {
        const stat = fs.statSync(full);
        size = stat.size;
        mtime = stat.mtime.toISOString();
      } catch {
        /* archivo inaccesible */
      }
      return { name, size, createdAt: mtime };
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export function pruneBackups(keep = config.backupKeep) {
  const all = listBackups();
  const extra = all.slice(Math.max(1, keep));
  for (const file of extra) {
    try {
      fs.rmSync(path.join(backupDir(), file.name));
    } catch {
      /* ignore */
    }
  }
  return all.length - extra.length;
}

export function createBackup() {
  fs.mkdirSync(backupDir(), { recursive: true });
  const name = `store-${stamp()}.db`;
  const file = path.join(backupDir(), name);
  if (fs.existsSync(file)) fs.rmSync(file);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  pruneBackups();
  const stat = fs.statSync(file);
  return { name, size: stat.size, createdAt: stat.mtime.toISOString() };
}

export function backupFilePath(name) {
  const safe = String(name || '').replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safe.endsWith('.db')) return null;
  const full = path.join(backupDir(), safe);
  const dir = path.resolve(backupDir());
  if (!path.resolve(full).startsWith(dir + path.sep)) return null;
  return fs.existsSync(full) ? full : null;
}

// Crea un respaldo si el último es más antiguo que el intervalo configurado.
export function maybeAutoBackup() {
  const all = listBackups();
  const last = all[0];
  const maxAge = config.backupIntervalHours * 60 * 60 * 1000;
  if (last && Date.now() - new Date(last.createdAt).getTime() < maxAge) return null;
  try {
    return createBackup();
  } catch (err) {
    console.error('[respaldos] No se pudo crear el respaldo automático:', err.message);
    return null;
  }
}
