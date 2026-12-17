// Restore from a backup folder made by `npm run backup`.
//   npm run restore -- --from backups/<stamp> --rows              restore missing database rows (existing rows are kept)
//   npm run restore -- --from backups/<stamp> --files             restore missing file contents for media rows
//   npm run restore -- --from backups/<stamp> --booking B-XXXXXX  one booking with its quotes, payments, receipts and files
// Rows and files are restored separately because database backups never include file contents.
// Deletion and expiry rules are checked first: files past their agreed deletion date are not brought back,
// and client delivery links are never restored (issue a new link instead).
import { existsSync, readFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import type { Database, Tx } from '../server/db.js';

const ORDER = ['members', 'settings', 'packages', 'scenarios', 'budget_lines', 'partners', 'research', 'decisions', 'tasks', 'listings', 'listing_prices',
  'acceptances', 'bookings', 'quotes', 'media', 'expenses', 'reservations', 'payments', 'app_meta'];

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

function pastDeletion(m: any) {
  return m.delete_after && m.delete_after < today();
}

async function insertRow(tx: Tx, table: string, row: Record<string, any>, deferred: Record<string, any>[]) {
  const r = { ...row };
  if (table === 'bookings' && r.accepted_quote_id) {
    deferred.push({ id: r.id, accepted_quote_id: r.accepted_quote_id, stage: r.stage });
    r.accepted_quote_id = null;
  }
  const cols = Object.keys(r);
  const vals = cols.map((c) => (r[c] !== null && typeof r[c] === 'object' && !Array.isArray(r[c]) ? JSON.stringify(r[c]) : r[c]));
  const key = table === 'app_meta' ? 'key' : 'id';
  const res = await tx.query(
    `insert into public.${table} (${cols.map((c) => `"${c}"`).join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) on conflict (${key}) do nothing returning 1 as ok`,
    vals,
  );
  return res.length;
}

export interface RestoreResult {
  restored: Record<string, number>;
  skipped: string[];
  files: number;
}

export async function restoreRows(db: Database, backupDir: string, opts: { booking?: string } = {}): Promise<RestoreResult> {
  const dump = JSON.parse(readFileSync(join(backupDir, 'db.json'), 'utf8'));
  if (dump.format !== 'hds-backup-v1') throw new Error('Unknown backup format');
  const t: Record<string, any[]> = dump.tables;
  let pick: Record<string, any[]> = t;
  const skipped: string[] = [];
  if (opts.booking) {
    const b = t.bookings.find((x) => x.id === opts.booking);
    if (!b) throw new Error(`Booking ${opts.booking} is not in this backup`);
    const expenses = t.expenses.filter((e) => e.booking_id === b.id);
    const mediaIds = new Set([...t.media.filter((m) => m.booking_id === b.id).map((m) => m.id), ...expenses.map((e) => e.receipt_media_id).filter(Boolean)]);
    pick = {
      partners: t.partners.filter((p) => p.id === b.partner_id),
      bookings: [b],
      quotes: t.quotes.filter((q) => q.booking_id === b.id),
      media: t.media.filter((m) => mediaIds.has(m.id)),
      expenses,
      reservations: t.reservations.filter((r) => r.booking_id === b.id),
      payments: t.payments.filter((p) => p.booking_id === b.id),
    };
  }
  const restored: Record<string, number> = {};
  await db.asOwner(async (tx) => {
    const deferred: Record<string, any>[] = [];
    for (const table of ORDER) {
      let rows = pick[table] ?? [];
      if (table === 'media') {
        for (const m of rows.filter(pastDeletion)) skipped.push(`media ${m.id}: past its agreed deletion date, not restored`);
        rows = rows.filter((m) => !pastDeletion(m));
      }
      if (table === 'expenses') {
        const ok = new Set((pick.media ?? []).filter((m: any) => !pastDeletion(m)).map((m: any) => m.id));
        rows = rows.map((e) => (e.receipt_media_id && !ok.has(e.receipt_media_id) && !(t.media ?? []).some((m) => m.id === e.receipt_media_id && !pastDeletion(m)) ? { ...e, receipt_media_id: null } : e));
      }
      if (table === 'payments') rows = [...rows].sort((a, b) => Number(!!a.refund_of_id) - Number(!!b.refund_of_id));
      if (table === 'reservations') {
        let n = 0;
        for (const r of rows) {
          try {
            await tx.query('savepoint r');
            n += await insertRow(tx, table, r, deferred);
            await tx.query('release savepoint r');
          } catch {
            await tx.query('rollback to savepoint r');
            skipped.push(`reservation ${r.id}: overlaps a newer reservation, not restored`);
          }
        }
        restored[table] = n;
        continue;
      }
      let n = 0;
      for (const r of rows) n += await insertRow(tx, table, r, deferred);
      if (rows.length) restored[table] = n;
    }
    for (const d of deferred) await tx.query(`update public.bookings set accepted_quote_id = $2 where id = $1 and accepted_quote_id is null`, [d.id, d.accepted_quote_id]);
  });
  if ((t.delivery_links ?? []).length) skipped.push('delivery links are never restored; issue a new private link after checking expiry');
  return { restored, skipped, files: 0 };
}

export async function restoreFiles(db: Database, backupDir: string, filesDir: string, opts: { booking?: string } = {}) {
  const manifest: Record<string, string> = existsSync(join(backupDir, 'files-manifest.json')) ? JSON.parse(readFileSync(join(backupDir, 'files-manifest.json'), 'utf8')) : {};
  const media = await db.asOwner((tx) =>
    tx.query<any>(
      `select m.id, m.storage_key, m.checksum, m.delete_after from public.media m
        where m.storage_key is not null and ($1::text is null or m.booking_id = $1 or m.id in (select receipt_media_id from public.expenses where booking_id = $1))`,
      [opts.booking ?? null],
    ),
  );
  let files = 0;
  const skipped: string[] = [];
  for (const m of media) {
    if (pastDeletion(m)) {
      skipped.push(`file for ${m.id}: past its deletion date`);
      continue;
    }
    const dest = join(filesDir, m.storage_key);
    if (existsSync(dest)) continue;
    const src = join(backupDir, 'files', m.storage_key);
    if (!existsSync(src)) {
      skipped.push(`file for ${m.id}: not in this backup`);
      continue;
    }
    const sum = createHash('sha256').update(readFileSync(src)).digest('hex');
    if (sum !== m.checksum || (manifest[m.storage_key] && manifest[m.storage_key] !== sum)) {
      skipped.push(`file for ${m.id}: checksum mismatch, not restored`);
      continue;
    }
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(src, dest);
    files++;
  }
  return { files, skipped };
}

if (process.argv[1]?.includes('restore')) {
  const { openDatabase, ROOT } = await import('../server/db.js');
  const { loadEnv } = await import('../server/env.js');
  loadEnv();
  const args = process.argv.slice(2);
  const from = args.includes('--from') ? resolve(args[args.indexOf('--from') + 1]) : '';
  const booking = args.includes('--booking') ? args[args.indexOf('--booking') + 1] : undefined;
  if (!from || !existsSync(join(from, 'db.json'))) {
    console.error('Pass --from <backup folder> (it must contain db.json).');
    process.exit(1);
  }
  const doRows = args.includes('--rows') || !!booking;
  const doFiles = args.includes('--files') || !!booking;
  if (!doRows && !doFiles) {
    console.error('Choose --rows, --files or --booking <id>.');
    process.exit(1);
  }
  const db = await openDatabase();
  if (doRows) {
    const r = await restoreRows(db, from, { booking });
    console.log('Rows restored:', r.restored);
    r.skipped.forEach((s) => console.log(' - ' + s));
  }
  if (doFiles) {
    const r = await restoreFiles(db, from, process.env.HDS_FILES_DIR ?? join(ROOT, '.data', 'files'), { booking });
    console.log(`Files restored: ${r.files}`);
    r.skipped.forEach((s) => console.log(' - ' + s));
  }
  await db.close();
}
