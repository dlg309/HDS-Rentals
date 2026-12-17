import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openDatabase, ROOT, type Database } from './db.js';
import { createApp } from './app.js';
import { SupabaseFileStore } from './storage.js';
import { LocalFileStore } from './localFiles.js';
import { loadEnv } from './env.js';

loadEnv();

/** Local demo admins. Display names come from .env; no emails or passwords are created. */
export const LOCAL_ADMIN_IDS = ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002'];

export async function ensureLocalAdmins(db: Database) {
  const names = [process.env.HDS_ADMIN_1_NAME || 'Diego', process.env.HDS_ADMIN_2_NAME || 'Hegel'];
  await db.asOwner(async (tx) => {
    for (let i = 0; i < 2; i++) {
      await tx.query(`insert into public.members(id, display_name) values ($1, $2) on conflict (id) do nothing`, [LOCAL_ADMIN_IDS[i], names[i]]);
    }
  });
}

async function main() {
  const authMode = process.env.HDS_AUTH_MODE === 'supabase' ? 'supabase' : 'local';
  const db = await openDatabase();
  let files;
  if (authMode === 'supabase') {
    // SUPABASE_JWT_SECRET is optional: only for projects still on the legacy shared signing secret.
    const need = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'DATABASE_URL'];
    const missing = need.filter((k) => !process.env[k]);
    if (missing.length) {
      console.error(`Connected mode needs: ${missing.join(', ')}. See .env.example.`);
      process.exit(1);
    }
    files = new SupabaseFileStore(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  } else {
    await ensureLocalAdmins(db);
    files = new LocalFileStore(process.env.HDS_FILES_DIR ?? join(ROOT, '.data', 'files'));
  }
  const app = createApp({
    db,
    files,
    authMode,
    supabase: authMode === 'supabase' ? { url: process.env.SUPABASE_URL!, anonKey: process.env.SUPABASE_ANON_KEY!, jwtSecret: process.env.SUPABASE_JWT_SECRET || undefined } : undefined,
    label: 'Local demo — anyone using this computer can open it',
  });

  const dist = join(ROOT, 'dist');
  if (existsSync(dist)) {
    app.use('/assets/*', serveStatic({ root: './dist' }));
    app.use('/fonts/*', serveStatic({ root: './dist' }));
    app.get('/favicon.svg', serveStatic({ path: './dist/favicon.svg' }));
    const index = readFileSync(join(dist, 'index.html'), 'utf8');
    app.get('*', (c) => {
      if (c.req.path.startsWith('/api') || c.req.path.startsWith('/share')) return c.notFound();
      c.header('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self' " + (process.env.SUPABASE_URL ?? '') + "; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      return c.html(index);
    });
  }

  const port = Number(process.env.PORT ?? 8787);
  // Local mode listens on this computer only.
  const hostname = authMode === 'local' ? '127.0.0.1' : process.env.HOST ?? '0.0.0.0';
  serve({ fetch: app.fetch, port, hostname }, () => {
    console.log(`HDS Rentals admin (${authMode} mode) running at http://localhost:${port}`);
    if (authMode === 'local') console.log('Local demo: sign-in is a simple admin picker and is NOT secure shared access.');
  });
}

if (process.argv[1] && (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'))) {
  main().catch((e) => {
    console.error(e?.message ?? e);
    process.exit(1);
  });
}
