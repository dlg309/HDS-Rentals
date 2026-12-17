import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openPGlite, ROOT, type Database } from '../server/db.js';
import { createApp } from '../server/app.js';
import { LocalFileStore } from '../server/localFiles.js';
import { runImport } from '../server/importer.js';
import { ensureLocalAdmins, LOCAL_ADMIN_IDS } from '../server/index.js';
import { syntheticSnapshot } from './fixtures.js';

export const PRIVATE_SNAPSHOT = process.env.HDS_SEED_FILE ?? join(ROOT, '..', '..', 'hds-private', 'HDS-Research.json');
export const hasPrivateSnapshot = existsSync(PRIVATE_SNAPSHOT);

/** Snapshot used by tests: the private file when present on this computer, otherwise an isolated synthetic copy. */
export function snapshotText(): string {
  return hasPrivateSnapshot ? readFileSync(PRIVATE_SNAPSHOT, 'utf8') : JSON.stringify(syntheticSnapshot());
}

export interface TestEnv {
  db: Database;
  app: ReturnType<typeof createApp>;
  filesDir: string;
  admin1: string;
  admin2: string;
  login(memberId: string): Promise<string>;
  req(cookie: string | null, method: string, path: string, body?: unknown): Promise<{ status: number; json: any; res: Response }>;
}

export async function setup(opts: { importData?: boolean } = {}): Promise<TestEnv> {
  // Isolated in-memory database and temporary file folder: test records never touch the normal data.
  const db = await openPGlite();
  await ensureLocalAdmins(db);
  if (opts.importData !== false) {
    const r = await runImport(db, snapshotText());
    if (r.errors.length) throw new Error('fixture import failed: ' + r.errors.join('; '));
  }
  const filesDir = mkdtempSync(join(tmpdir(), 'hds-files-'));
  const app = createApp({ db, files: new LocalFileStore(filesDir), authMode: 'local' });
  const env: TestEnv = {
    db,
    app,
    filesDir,
    admin1: LOCAL_ADMIN_IDS[0],
    admin2: LOCAL_ADMIN_IDS[1],
    async login(memberId) {
      const res = await app.request('/api/auth/local/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ member_id: memberId }) });
      if (res.status !== 200) throw new Error('login failed ' + res.status);
      const cookie = res.headers.get('set-cookie') ?? '';
      return cookie.split(';')[0];
    },
    async req(cookie, method, path, body) {
      const headers: Record<string, string> = { 'x-hds-request': '1' };
      if (cookie) headers.cookie = cookie;
      let payload: BodyInit | undefined;
      if (body instanceof FormData) payload = body;
      else if (body !== undefined) {
        headers['content-type'] = 'application/json';
        payload = JSON.stringify(body);
      }
      const res = await app.request(path, { method, headers, body: payload });
      const text = await res.clone().text();
      let json: any = null;
      try {
        json = JSON.parse(text);
      } catch {
        json = text;
      }
      return { status: res.status, json, res };
    },
  };
  return env;
}

/** Create a booking that is ready to confirm: accepted quote, signed terms and cleared deposit. */
export async function readyBooking(env: TestEnv, cookie: string, opts: { date: string; pkg: string; name: string; ref: string }) {
  const b = await env.req(cookie, 'POST', '/api/t/bookings', {
    customer_name: opts.name,
    event_date: opts.date,
    package_id: opts.pkg,
    setup_time: '14:00',
    start_time: '16:00',
    end_time: '20:00',
    pickup_time: '21:00',
    signed_terms: true,
  });
  if (b.status !== 201) throw new Error('booking ' + JSON.stringify(b.json));
  const q = await env.req(cookie, 'POST', '/api/quotes', { booking_id: b.json.id, package_id: opts.pkg });
  if (q.status !== 201) throw new Error('quote ' + JSON.stringify(q.json));
  const a = await env.req(cookie, 'POST', `/api/quotes/${q.json.id}/status`, { status: 'Accepted' });
  if (a.status !== 200) throw new Error('accept ' + JSON.stringify(a.json));
  const p = await env.req(cookie, 'POST', '/api/payments', { booking_id: b.json.id, external_reference: opts.ref, kind: 'Deposit', amount_cents: q.json.deposit_cents });
  if (p.status !== 201) throw new Error('payment ' + JSON.stringify(p.json));
  return { booking: b.json, quote: q.json };
}

// 1x1 transparent PNG
export const PNG_BYTES = Uint8Array.from(
  Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
);
// Minimal WAV header with a few silent samples
export function wavBytes(): Uint8Array {
  const samples = 16;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(8000, 24);
  buf.writeUInt32LE(16000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  return new Uint8Array(buf);
}
