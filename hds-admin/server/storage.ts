import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';

export interface FileStore {
  kind: 'local' | 'supabase';
  put(bytes: Uint8Array, ext: string, mime: string, userToken?: string): Promise<string>;
  get(key: string, userToken?: string): Promise<Uint8Array | null>;
  /** Privileged read used only for verified, unexpired client delivery links. */
  getForDelivery(key: string): Promise<Uint8Array | null>;
}

const ALLOWED: Record<string, { kind: 'Photo' | 'Audio' | 'Video' | 'PDF'; ext: string; maxMb: number }> = {
  'image/jpeg': { kind: 'Photo', ext: 'jpg', maxMb: 25 },
  'image/png': { kind: 'Photo', ext: 'png', maxMb: 25 },
  'image/webp': { kind: 'Photo', ext: 'webp', maxMb: 25 },
  'image/gif': { kind: 'Photo', ext: 'gif', maxMb: 25 },
  'image/heic': { kind: 'Photo', ext: 'heic', maxMb: 25 },
  'audio/mpeg': { kind: 'Audio', ext: 'mp3', maxMb: 100 },
  'audio/wav': { kind: 'Audio', ext: 'wav', maxMb: 200 },
  'audio/x-wav': { kind: 'Audio', ext: 'wav', maxMb: 200 },
  'audio/mp4': { kind: 'Audio', ext: 'm4a', maxMb: 100 },
  'audio/x-m4a': { kind: 'Audio', ext: 'm4a', maxMb: 100 },
  'video/mp4': { kind: 'Video', ext: 'mp4', maxMb: 200 },
  'video/quicktime': { kind: 'Video', ext: 'mov', maxMb: 200 },
  'video/webm': { kind: 'Video', ext: 'webm', maxMb: 200 },
  'application/pdf': { kind: 'PDF', ext: 'pdf', maxMb: 25 },
};

const ascii = (b: Uint8Array, start: number, len: number) => String.fromCharCode(...b.slice(start, start + len));

/** Identify a file from its first bytes. The browser-declared type alone is never trusted. */
export function sniff(b: Uint8Array): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return 'image/png';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WAVE') return 'audio/wav';
  if (ascii(b, 0, 4) === 'GIF8') return 'image/gif';
  if (ascii(b, 0, 5) === '%PDF-') return 'application/pdf';
  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  if (ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4);
    if (brand.startsWith('heic') || brand.startsWith('heix') || brand.startsWith('mif1')) return 'image/heic';
    if (brand.startsWith('M4A')) return 'audio/mp4';
    if (brand.startsWith('qt')) return 'video/quicktime';
    return 'video/mp4';
  }
  return null;
}

export interface ValidatedFile {
  mime: string;
  kind: 'Photo' | 'Audio' | 'Video' | 'PDF';
  ext: string;
  checksum: string;
}

export function validateUpload(bytes: Uint8Array, declared: string): ValidatedFile {
  const sniffed = sniff(bytes);
  if (!sniffed) throw Object.assign(new Error('This file type is not supported. Use JPG, PNG, WebP, HEIC, MP3, WAV, M4A, MP4, MOV, WebM or PDF.'), { status: 415 });
  const rule = ALLOWED[sniffed];
  const declaredRule = ALLOWED[declared];
  if (declaredRule && declaredRule.kind !== rule.kind) throw Object.assign(new Error('The file contents do not match its type.'), { status: 415 });
  const cap = Math.min(rule.maxMb, Number(process.env.HDS_MAX_UPLOAD_MB ?? rule.maxMb));
  if (bytes.byteLength > cap * 1024 * 1024) throw Object.assign(new Error(`File is larger than the ${cap} MB limit for ${rule.kind.toLowerCase()} files.`), { status: 413 });
  return { mime: sniffed, kind: rule.kind, ext: rule.ext, checksum: createHash('sha256').update(bytes).digest('hex') };
}

export class LocalFileStore implements FileStore {
  kind = 'local' as const;
  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true });
  }
  async put(bytes: Uint8Array, ext: string) {
    const d = new Date();
    const key = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${ext}`;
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

/**
 * Supabase Storage adapter (prepared for the connected version, not exercised locally).
 * Uploads and reads use the admin's own access token so storage policies apply.
 * Only delivery-link downloads use the server-side service key, after the link was verified.
 */
export class SupabaseFileStore implements FileStore {
  kind = 'supabase' as const;
  constructor(private url: string, private anonKey: string, private serviceKey: string, private bucket = 'hds-private') {}
  async put(bytes: Uint8Array, ext: string, mime: string, userToken?: string) {
    const d = new Date();
    const key = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${ext}`;
    const res = await fetch(`${this.url}/storage/v1/object/${this.bucket}/${key}`, {
      method: 'POST',
      headers: { apikey: this.anonKey, Authorization: `Bearer ${userToken}`, 'Content-Type': mime, 'x-upsert': 'false' },
      body: new Blob([bytes as Uint8Array<ArrayBuffer>]),
    });
    if (!res.ok) throw Object.assign(new Error('Storage upload failed'), { status: 502 });
    return key;
  }
  async get(key: string, userToken?: string) {
    const res = await fetch(`${this.url}/storage/v1/object/authenticated/${this.bucket}/${key}`, {
      headers: { apikey: this.anonKey, Authorization: `Bearer ${userToken}` },
    });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  }
  async getForDelivery(key: string) {
    const res = await fetch(`${this.url}/storage/v1/object/authenticated/${this.bucket}/${key}`, {
      headers: { apikey: this.serviceKey, Authorization: `Bearer ${this.serviceKey}` },
    });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  }
}
