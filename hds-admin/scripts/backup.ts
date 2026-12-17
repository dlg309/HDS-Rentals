// npm run backup -- [--out <folder>]
// Writes two separate parts: database rows (db.json) and file contents (files/). Restore them separately.
import { mkdirSync, writeFileSync, copyFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { openDatabase, ROOT } from '../server/db.js';
import { loadEnv } from '../server/env.js';

loadEnv();
export const BACKUP_TABLES = ['members', 'settings', 'packages', 'scenarios', 'budget_lines', 'partners', 'bookings', 'research', 'decisions', 'tasks', 'listings',
  'listing_prices', 'acceptances', 'quotes', 'media', 'expenses', 'reservations', 'payments', 'delivery_links', 'app_meta', 'audit_log'];

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]));
}

export async function backup(outDir: string, filesDir: string) {
  const db = await openDatabase();
  const tables: Record<string, unknown[]> = {};
  await db.asOwner(async (tx) => {
    for (const t of BACKUP_TABLES) tables[t] = await tx.query(`select * from public.${t}`);
  });
  await db.close();
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'db.json'), JSON.stringify({ format: 'hds-backup-v1', exported_at: new Date().toISOString(), tables }, null, 1));
  const manifest: Record<string, string> = {};
  for (const f of walk(filesDir)) {
    const rel = relative(filesDir, f).split('\\').join('/');
    const dest = join(outDir, 'files', rel);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(f, dest);
    manifest[rel] = createHash('sha256').update(readFileSync(f)).digest('hex');
  }
  writeFileSync(join(outDir, 'files-manifest.json'), JSON.stringify(manifest, null, 1));
  return { rows: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length])), files: Object.keys(manifest).length };
}

if (process.argv[1]?.includes('backup')) {
  const args = process.argv.slice(2);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const out = resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : join(ROOT, 'backups', stamp));
  const r = await backup(out, process.env.HDS_FILES_DIR ?? join(ROOT, '.data', 'files'));
  console.log(`Backup written to ${out}`);
  console.log(`Rows: ${JSON.stringify(r.rows)}`);
  console.log(`Files: ${r.files}`);
}
