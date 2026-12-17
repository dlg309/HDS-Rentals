import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, '..');

export type { Tx, Claims, Database, Migration } from './db-core.js';
import { migrate, openPGliteWith, OID, type Database, type Migration, type Tx } from './db-core.js';

function migrationFiles(includeLocalStub: boolean): Migration[] {
  const out: Migration[] = [];
  if (includeLocalStub) {
    const dir = join(ROOT, 'db', 'local');
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) out.push({ name: 'local/' + f, sql: readFileSync(join(dir, f), 'utf8') });
  }
  const dir = join(ROOT, 'db', 'migrations');
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) out.push({ name: f, sql: readFileSync(join(dir, f), 'utf8') });
  return out;
}

export async function openPGlite(dataDir?: string): Promise<Database> {
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  return openPGliteWith(migrationFiles(true), dataDir);
}

// ---------- connected: PostgreSQL / Supabase through node-postgres ----------
export async function openPostgres(connectionString: string, opts: { applyMigrations?: boolean; localStub?: boolean } = {}): Promise<Database> {
  const pg = (await import('pg')).default;
  pg.types.setTypeParser(OID.INT8, (v: string) => Number(v));
  pg.types.setTypeParser(OID.NUMERIC, (v: string) => Number(v));
  pg.types.setTypeParser(OID.DATE, (v: string) => v);
  pg.types.setTypeParser(OID.TIME, (v: string) => v.slice(0, 5));
  pg.types.setTypeParser(OID.TIMESTAMPTZ, (v: string) => new Date(v).toISOString());
  pg.types.setTypeParser(OID.TIMESTAMP, (v: string) => v);
  const pool = new pg.Pool({ connectionString, max: 10 });
  pool.on('connect', (c: any) => c.query(`set timezone = 'America/New_York'`));
  if (opts.applyMigrations) {
    const c = await pool.connect();
    try {
      await migrate((s) => c.query(s), async (s, p) => (await c.query(s, p as any[])).rows, migrationFiles(!!opts.localStub));
    } finally {
      c.release();
    }
  }
  async function run<T>(setup: ((c: any) => Promise<void>) | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const c = await pool.connect();
    try {
      await c.query('begin');
      if (setup) await setup(c);
      const out = await fn({ query: async (s, p) => (await c.query(s, p as any[])).rows });
      await c.query('commit');
      return out;
    } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
  return {
    kind: 'postgres',
    asUser(claims, fn) {
      return run(async (c) => {
        await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims ? { role: 'authenticated', ...claims } : {})]);
        await c.query(claims ? 'set local role authenticated' : 'set local role anon');
      }, fn);
    },
    asOwner(fn) {
      return run(null, fn);
    },
    async close() {
      await pool.end();
    },
  };
}

export async function openDatabase(): Promise<Database> {
  if (process.env.DATABASE_URL) {
    return openPostgres(process.env.DATABASE_URL, { applyMigrations: process.env.HDS_APPLY_MIGRATIONS === '1', localStub: process.env.HDS_LOCAL_AUTH_STUB === '1' });
  }
  return openPGlite(process.env.HDS_DATA_DIR ?? join(ROOT, '.data', 'db'));
}
