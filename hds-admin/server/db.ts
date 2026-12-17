import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(here, '..');

export interface Tx {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface Claims {
  sub: string;
  role?: string;
  aal?: string;
}

export interface Database {
  kind: 'pglite' | 'postgres';
  /** Run as the signed-in admin. Row security applies exactly as it would for a direct API request. */
  asUser<T>(claims: Claims | null, fn: (tx: Tx) => Promise<T>): Promise<T>;
  /** Owner access for migrations, imports, sessions and backups. Never used for ordinary requests. */
  asOwner<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function migrationFiles(includeLocalStub: boolean) {
  const out: { name: string; sql: string }[] = [];
  if (includeLocalStub) {
    const dir = join(ROOT, 'db', 'local');
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) out.push({ name: 'local/' + f, sql: readFileSync(join(dir, f), 'utf8') });
  }
  const dir = join(ROOT, 'db', 'migrations');
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) out.push({ name: f, sql: readFileSync(join(dir, f), 'utf8') });
  return out;
}

async function migrate(exec: (sql: string) => Promise<unknown>, query: Tx['query'], includeLocalStub: boolean) {
  await exec(`create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await query<{ name: string }>('select name from public.schema_migrations')).map((r) => r.name));
  for (const m of migrationFiles(includeLocalStub)) {
    if (done.has(m.name)) continue;
    await exec(m.sql);
    await query('insert into public.schema_migrations(name) values ($1)', [m.name]);
  }
}

// ---------- local: PGlite (real PostgreSQL compiled to WebAssembly; no install needed) ----------
const OID = { INT8: 20, NUMERIC: 1700, DATE: 1082, TIME: 1083, TIMESTAMPTZ: 1184, TIMESTAMP: 1114, TSTZRANGE: 3910 };

export async function openPGlite(dataDir?: string): Promise<Database> {
  const { PGlite, types } = await import('@electric-sql/pglite');
  const { btree_gist } = await import('@electric-sql/pglite/contrib/btree_gist');
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const ident = (v: string) => v;
  const db = new PGlite({
    ...(dataDir ? { dataDir } : {}),
    extensions: { btree_gist },
    parsers: {
      [OID.INT8]: (v: string) => Number(v),
      [OID.NUMERIC]: (v: string) => Number(v),
      [OID.DATE]: ident,
      [OID.TIME]: (v: string) => v.slice(0, 5),
      [OID.TIMESTAMPTZ]: (v: string) => new Date(v).toISOString(),
      [OID.TIMESTAMP]: ident,
      [OID.TSTZRANGE]: ident,
    },
  });
  void types;
  await db.exec(`set timezone = 'America/New_York'`);
  await migrate((s) => db.exec(s), async (s, p) => (await db.query(s, p as any[])).rows as any[], true);

  const wrap = (tx: { query: (s: string, p?: any[]) => Promise<{ rows: any[] }> }): Tx => ({
    query: async (s, p) => (await tx.query(s, p as any[])).rows,
  });

  return {
    kind: 'pglite',
    async asUser(claims, fn) {
      return db.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims ? { role: 'authenticated', ...claims } : {})]);
        await tx.exec(claims ? 'set local role authenticated' : 'set local role anon');
        return fn(wrap(tx));
      }) as Promise<any>;
    },
    async asOwner(fn) {
      return db.transaction(async (tx) => fn(wrap(tx))) as Promise<any>;
    },
    async close() {
      await db.close();
    },
  };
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
      await migrate((s) => c.query(s), async (s, p) => (await c.query(s, p as any[])).rows, !!opts.localStub);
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
