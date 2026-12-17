// Private import: npm run import -- --file "C:\path\to\HDS-Research.json" [--dry-run]
// The source file stays outside this project and outside source control.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { openDatabase, ROOT } from '../server/db.js';
import { runImport, reconcile } from '../server/importer.js';
import { loadEnv } from '../server/env.js';
import { ensureLocalAdmins } from '../server/index.js';

loadEnv();
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const fileArg = args[args.indexOf('--file') + 1];
const file = resolve(args.includes('--file') && fileArg ? fileArg : process.env.HDS_SEED_FILE ?? join(ROOT, '..', '..', 'hds-private', 'HDS-Research.json'));

if (!existsSync(file)) {
  console.error(`Source file not found. Pass --file <path> or set HDS_SEED_FILE in .env.`);
  process.exit(1);
}
if (resolve(file).startsWith(resolve(ROOT) + (process.platform === 'win32' ? '\\' : '/'))) {
  console.warn('Warning: the source file is inside the project folder. Move it outside so it is never committed or served.');
}
const raw = readFileSync(file, 'utf8');
const db = await openDatabase();
if (process.env.HDS_AUTH_MODE !== 'supabase') await ensureLocalAdmins(db);
// Optional private decision log kept beside the snapshot (never in this project).
const decisionsFile = join(dirname(file), 'HDS-Decisions.json');
let decisions: any[] = [];
if (existsSync(decisionsFile)) {
  try {
    decisions = JSON.parse(readFileSync(decisionsFile, 'utf8'));
  } catch {
    console.error('HDS-Decisions.json is not valid JSON; decisions were skipped.');
  }
} else console.log('No HDS-Decisions.json beside the snapshot; the decision log starts empty.');
const report = await runImport(db, raw, { dryRun, decisions });
console.log(dryRun ? 'DRY RUN — nothing was saved.' : 'Import finished.');
console.log(`Source fingerprint: ${report.sourceHash.slice(0, 12)}…`);
console.table(Object.fromEntries(Object.entries(report.tables).map(([k, v]) => [k, v])));
if (report.errors.length) {
  console.error('Problems (row IDs only):');
  for (const e of report.errors) console.error(' - ' + e);
}
if (!dryRun && !report.errors.length) {
  const r = await reconcile(db, JSON.parse(raw));
  console.log('Reconciliation:');
  console.table(r.checks.map((c) => ({ check: c.check, expected: c.expected, actual: c.actual, result: c.ok ? 'OK' : 'CHECK' })));
}
await db.close();
process.exit(report.errors.length ? 1 : 0);
