// Browser demo: the real HDS server (same routes, same database rules) running inside the page.
// PostgreSQL runs as WebAssembly (PGlite) and keeps its data in this browser's IndexedDB.
// Nothing is sent to any server. Every visitor has a separate copy.
import { openPGliteWith, type Database, type Migration } from '../../server/db-core';
import { createApp } from '../../server/app';
import { runImport } from '../../server/importer';
import type { FileStore } from '../../server/storage';
import { storageKey } from '../../server/webcrypto';
import { demoSnapshot, demoBookings } from './seed';

const DB_NAME = 'hds-demo';
const FILES_DB = 'hds-demo-files';
const ADMINS = [
  { id: '00000000-0000-4000-8000-000000000001', name: 'Diego' },
  { id: '00000000-0000-4000-8000-000000000002', name: 'Hegel' },
];

function migrations(): Migration[] {
  const local = import.meta.glob('../../db/local/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const main = import.meta.glob('../../db/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const list = (rec: Record<string, string>, prefix: string) =>
    Object.keys(rec)
      .sort()
      .map((k) => ({ name: prefix + k.split('/').pop()!, sql: rec[k] }));
  return [...list(local, 'local/'), ...list(main, '')];
}

// ---------- private files in IndexedDB ----------
function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(FILES_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbDo<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await idb();
  return new Promise((res, rej) => {
    const req = fn(db.transaction('files', mode).objectStore('files'));
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}
class BrowserFileStore implements FileStore {
  kind = 'local' as const;
  async put(bytes: Uint8Array, ext: string) {
    const key = storageKey(ext);
    await idbDo('readwrite', (s) => s.add(bytes, key));
    return key;
  }
  async get(key: string) {
    const v = await idbDo<Uint8Array | undefined>('readonly', (s) => s.get(key));
    return v ? new Uint8Array(v) : null;
  }
  async getForDelivery(key: string) {
    return this.get(key);
  }
}

// ---------- start-up ----------
export type DemoStatus = (s: string) => void;

async function seed(db: Database, app: ReturnType<typeof createApp>, status: DemoStatus) {
  status('Adding sample data…');
  await runImport(db, JSON.stringify(demoSnapshot()));
  // Sample bookings go through the normal API, so every business rule applies.
  const login = await app.request('/api/auth/local/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-hds-request': '1' }, body: JSON.stringify({ member_id: ADMINS[0].id }) });
  const { token } = (await login.json()) as { token: string };
  const call = async (path: string, body: unknown) => {
    const r = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hds-request': '1', authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    return r.json() as Promise<any>;
  };
  for (const b of demoBookings) {
    const { confirm, quote, ref, ...fields } = b as any;
    const row = await call('/api/t/bookings', { ...fields, signed_terms: !!confirm, signed_terms_ref: confirm ? 'signed-terms-sample.pdf' : null });
    if (confirm || quote) {
      const q = await call('/api/quotes', { booking_id: row.id, package_id: fields.package_id });
      if (confirm) {
        await call(`/api/quotes/${q.id}/status`, { status: 'Accepted' });
        await call('/api/payments', { booking_id: row.id, external_reference: ref, kind: 'Deposit', amount_cents: q.deposit_cents, method: 'Card (sample)' });
        await call(`/api/bookings/${row.id}/confirm`, {});
      }
    }
  }
  await app.request('/api/auth/logout', { method: 'POST', headers: { 'x-hds-request': '1', authorization: `Bearer ${token}` } });
}

const fromBase64 = (b64: string) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** The database runtime files, unpacked from a script module (the page host serves only common file types). */
async function runtimeBundles() {
  const { fsBundleGz, btreeGistTarGz } = await import('virtual:hds-demo-bundles');
  const gz = new Blob([fromBase64(fsBundleGz)]);
  const fsBundle = await new Response(gz.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
  const btree = fromBase64(btreeGistTarGz);
  const extUrl = new URL('hds-demo-runtime/btree_gist.tar.gz', location.href);
  // The database fetches its extension by URL: answer that one request from memory.
  const realFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === extUrl.href) return Promise.resolve(new Response(btree, { headers: { 'content-type': 'application/octet-stream' } }));
    return realFetch(input as any, init);
  };
  return { fsBundle, btreeGist: { name: 'btree_gist', setup: async () => ({ bundlePath: extUrl }) } };
}

export async function startDemo(status: DemoStatus) {
  status('Starting the database in your browser…');
  const bundles = await runtimeBundles();
  let db: Database;
  try {
    db = await openPGliteWith(migrations(), `idb://${DB_NAME}`, bundles);
  } catch (e) {
    console.warn('Saving in this browser is unavailable; using a temporary copy.', e);
    db = await openPGliteWith(migrations(), undefined, bundles);
  }
  await db.asOwner(async (tx) => {
    for (const a of ADMINS) await tx.query(`insert into public.members(id, display_name) values ($1, $2) on conflict (id) do nothing`, [a.id, a.name]);
  });
  const app = createApp({ db, files: new BrowserFileStore(), authMode: 'local', demo: true, label: 'Demo with made-up data — saved only in this browser' });
  const [{ n }] = await db.asOwner((tx) => tx.query<{ n: number }>(`select count(*)::int as n from public.research`));
  if (n === 0) await seed(db, app, status);

  // Route the page's own /api and /share requests to the in-page server.
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
    if (url.origin === location.origin && /^\/(api|share)\//.test(url.pathname)) {
      const req = input instanceof Request ? input : new Request(url.pathname + url.search, init);
      return app.request(url.pathname + url.search, req.method === 'GET' || req.method === 'HEAD' ? { method: req.method, headers: req.headers } : { method: req.method, headers: req.headers, body: await req.arrayBuffer() });
    }
    return realFetch(input as any, init);
  };
}

/** Wipes this browser's demo copy and starts again with fresh sample data. */
export async function resetDemo() {
  const names = (await indexedDB.databases?.())?.map((d) => d.name ?? '') ?? [];
  const targets = new Set([FILES_DB, `/pglite/${DB_NAME}`, ...names.filter((n) => n.includes(DB_NAME))]);
  await Promise.all(
    [...targets].map(
      (n) =>
        new Promise<void>((res) => {
          const r = indexedDB.deleteDatabase(n);
          r.onsuccess = r.onerror = r.onblocked = () => res();
        }),
    ),
  );
  try {
    sessionStorage.removeItem('hds-demo-token');
  } catch {
    /* storage may be unavailable */
  }
  location.reload();
}
