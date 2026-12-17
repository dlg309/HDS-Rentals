import { decode, verify, verifyWithJwks } from 'hono/jwt';

/**
 * Verifies a Supabase access token on our server.
 * Supports both Supabase signing setups:
 *  - current asymmetric signing keys (ES256/RS256), fetched from the project's public JWKS and cached;
 *  - the legacy shared secret (HS256), only if SUPABASE_JWT_SECRET is set.
 * Also checks issuer, audience and expiry. Returns null for any invalid token.
 */
export function createSupabaseVerifier(opts: { url: string; jwtSecret?: string; fetchImpl?: typeof fetch }) {
  const issuer = `${opts.url.replace(/\/$/, '')}/auth/v1`;
  const jwksUri = `${issuer}/.well-known/jwks.json`;
  let cache: { keys: any[]; at: number } | null = null;

  async function keys(force = false) {
    if (!force && cache && Date.now() - cache.at < 10 * 60_000) return cache.keys;
    const res = await (opts.fetchImpl ?? fetch)(jwksUri);
    if (!res.ok) throw new Error(`JWKS request failed (${res.status})`);
    const body = (await res.json()) as { keys?: any[] };
    cache = { keys: body.keys ?? [], at: Date.now() };
    return cache.keys;
  }

  return async function verifyToken(token: string): Promise<{ sub: string; aal?: string } | null> {
    let alg: string | undefined;
    try {
      alg = decode(token).header.alg;
    } catch {
      return null;
    }
    const checks = { iss: issuer, aud: 'authenticated' } as const;
    try {
      let payload: any;
      if (alg === 'HS256') {
        if (!opts.jwtSecret) return null;
        payload = await verify(token, opts.jwtSecret, { alg: 'HS256', ...checks } as any);
      } else if (alg === 'ES256' || alg === 'RS256') {
        try {
          payload = await verifyWithJwks(token, { keys: await keys(), allowedAlgorithms: ['ES256', 'RS256'], verification: checks as any });
        } catch {
          // Keys may have rotated: refresh once.
          payload = await verifyWithJwks(token, { keys: await keys(true), allowedAlgorithms: ['ES256', 'RS256'], verification: checks as any });
        }
      } else return null;
      if (typeof payload?.sub !== 'string' || payload.role !== 'authenticated') return null;
      return { sub: payload.sub, aal: payload.aal };
    } catch {
      return null;
    }
  };
}
