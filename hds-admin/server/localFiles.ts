import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { storageKey } from './webcrypto.js';
import type { FileStore } from './storage.js';

/** Files on this computer's disk (local mode). Keys are random; paths outside the folder are refused. */
export class LocalFileStore implements FileStore {
  kind = 'local' as const;
  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true });
  }
  async put(bytes: Uint8Array, ext: string) {
    const key = storageKey(ext);
    const path = join(this.dir, key);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes, { flag: 'wx' });
    return key;
  }
  private path(key: string) {
    if (!/^[\w/.-]+$/.test(key) || key.includes('..')) return null;
    return join(this.dir, key);
  }
  async get(key: string) {
    const p = this.path(key);
    if (!p || !existsSync(p)) return null;
    return new Uint8Array(readFileSync(p));
  }
  async getForDelivery(key: string) {
    return this.get(key);
  }
}

