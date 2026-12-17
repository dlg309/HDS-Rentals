// Database pieces shared by the Node server and the in-browser demo (no Node-only imports here).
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

export interface Migration {
  name: string;
  sql: string;
}

export async function migrate(exec: (sql: string) => Promise<unknown>, query: Tx['query'], migrations: Migration[]) {
  await exec(`create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await query<{ name: string }>('select name from public.schema_migrations')).map((r) => r.name));
  for (const m of migrations) {
    if (done.has(m.name)) continue;
    await exec(m.sql);
    await query('insert into public.schema_migrations(name) values ($1)', [m.name]);
  }
}

export const OID = { INT8: 20, NUMERIC: 1700, DATE: 1082, TIME: 1083, TIMESTAMPTZ: 1184, TIMESTAMP: 1114, TSTZRANGE: 3910 };

/** Opens PGlite (Postgres in WebAssembly). dataDir: a folder in Node, or 'idb://name' in a browser. */
export async function openPGliteWith(
  migrations: Migration[],
  dataDir?: string,
  /** Browser demo only: the database runtime files supplied by the page instead of fetched. */
  bundles?: { fsBundle?: Blob; btreeGist?: { name: string; setup: (...a: any[]) => Promise<any> } },
): Promise<Database> {
  const { PGlite, types } = await import('@electric-sql/pglite');
  const btree_gist = bundles?.btreeGist ?? (await import('@electric-sql/pglite/contrib/btree_gist')).btree_gist;
  const ident = (v: string) => v;
  const db = new PGlite({
    ...(dataDir ? { dataDir } : {}),
    ...(bundles?.fsBundle ? { fsBundle: bundles.fsBundle } : {}),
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
  await migrate((s) => db.exec(s), async (s, p) => (await db.query(s, p as any[])).rows as any[], migrations);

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

