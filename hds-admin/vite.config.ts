/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

// Browser demo: the page host only serves common file types, so the database runtime's
// filesystem bundle and its btree_gist extension are shipped inside a script module.
function demoBundles() {
  const id = 'virtual:hds-demo-bundles';
  return {
    name: 'hds-demo-bundles',
    resolveId: (s: string) => (s === id ? '\0' + id : null),
    load(s: string) {
      if (s !== '\0' + id) return null;
      const dist = dirname(createRequire(import.meta.url).resolve('@electric-sql/pglite'));
      const fsGz = gzipSync(readFileSync(join(dist, 'pglite.data')), { level: 9 }).toString('base64');
      const btree = readFileSync(join(dist, 'btree_gist.tar.gz')).toString('base64');
      return `export const fsBundleGz = ${JSON.stringify(fsGz)};\nexport const btreeGistTarGz = ${JSON.stringify(btree)};`;
    },
  };
}

// `--mode demo` builds the browser-only demo (made-up data, no server) into dist-demo/.
export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  return {
    plugins: demo ? [react(), demoBundles()] : [react()],
    base: demo ? './' : '/',
    define: demo ? { 'import.meta.env.VITE_DEMO': JSON.stringify('1') } : {},
    optimizeDeps: { exclude: ['@electric-sql/pglite'] },
    server: {
      host: '127.0.0.1',
      port: 5173,
      proxy: { '/api': 'http://127.0.0.1:8787', '/share': 'http://127.0.0.1:8787' },
    },
    build: { outDir: demo ? 'dist-demo' : 'dist', sourcemap: false, target: 'es2022' },
    test: {
      include: ['tests/**/*.test.ts'],
      testTimeout: 60_000,
      hookTimeout: 60_000,
      pool: 'forks' as const,
    },
  };
});
