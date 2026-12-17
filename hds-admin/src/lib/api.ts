import { useCallback, useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  constructor(public status: number, message: string, public body: any) {
    super(message);
  }
}

const DEMO_KEY = 'hds-demo-token';
let authToken: string | null = null;
if (import.meta.env.VITE_DEMO === '1') {
  try {
    authToken = sessionStorage.getItem(DEMO_KEY);
  } catch {
    /* storage unavailable */
  }
}
/** Connected mode: the admin's access token. Browser demo: the demo session token. */
export function setAuthToken(t: string | null) {
  authToken = t;
  if (import.meta.env.VITE_DEMO === '1') {
    try {
      if (t) sessionStorage.setItem(DEMO_KEY, t);
      else sessionStorage.removeItem(DEMO_KEY);
    } catch {
      /* storage unavailable */
    }
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-hds-request': '1' };
  if (authToken) headers.authorization = `Bearer ${authToken}`;
  let body: BodyInit | undefined;
  if (opts.body instanceof FormData) body = opts.body;
  else if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(path, { method: opts.method ?? 'GET', headers, body, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'Cannot reach the HDS server. Check that it is running, then try again.', null);
  }
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    // A signed-in session ran out: tell the app once. The sign-in check itself never triggers this.
    if (res.status === 401 && path !== '/api/me') window.dispatchEvent(new CustomEvent('hds:signed-out'));
    throw new ApiError(res.status, json?.error ?? `Request failed (${res.status})`, json);
  }
  return json as T;
}

// ---------- tiny shared cache: every mutation refreshes what is on screen ----------
const listeners = new Set<() => void>();
export function invalidate() {
  listeners.forEach((l) => l());
}

export function useApi<T = any>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) {
      setLoading(false);
      return;
    }
    const n = ++seq.current;
    try {
      const d = await api<T>(path);
      if (n === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (n === seq.current) setError(e as ApiError);
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    setLoading(true);
    load();
    listeners.add(load);
    return () => {
      listeners.delete(load);
    };
  }, [load]);
  return { data, error, loading, reload: load, setData };
}

export const save = {
  create: (table: string, values: Record<string, unknown>) => api(`/api/t/${table}`, { method: 'POST', body: values }),
  update: (table: string, id: string, version: number, changes: Record<string, unknown>) =>
    api(`/api/t/${table}/${encodeURIComponent(id)}`, { method: 'PATCH', body: { version, changes } }),
};

/** Fetch a private file as a blob with the admin's credentials (no public links). */
export async function fetchPrivateBlob(path: string): Promise<Blob> {
  const headers: Record<string, string> = { 'x-hds-request': '1' };
  if (authToken) headers.authorization = `Bearer ${authToken}`;
  const res = await fetch(path, { headers, credentials: 'same-origin' });
  if (!res.ok) throw new ApiError(res.status, `File request failed (${res.status})`, null);
  return res.blob();
}

/** Download a private file through the authenticated fetch, then save it locally. */
export async function downloadPrivate(path: string, filename: string) {
  const b = await fetchPrivateBlob(path);
  const u = URL.createObjectURL(b);
  const a = document.createElement('a');
  a.href = u;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 2000);
}
