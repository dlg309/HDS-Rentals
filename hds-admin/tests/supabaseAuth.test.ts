import { describe, expect, it } from 'vitest';
import { sign } from 'hono/jwt';
import { createSupabaseVerifier } from '../server/supabaseAuth';

const url = 'https://example-project.supabase.co';
const now = () => Math.floor(Date.now() / 1000);

async function es256() {
  const kp = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const pub = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
  const priv = { ...(await crypto.subtle.exportKey('jwk', kp.privateKey)), kid: 'k1', alg: 'ES256' };
  return { pub, priv };
}
const jwksFetch = (keys: any[]) => (async () => new Response(JSON.stringify({ keys }), { status: 200 })) as unknown as typeof fetch;
const base = () => ({ sub: 'user-1', role: 'authenticated', aud: 'authenticated', iss: `${url}/auth/v1`, aal: 'aal2', exp: now() + 600, iat: now() });

describe('Supabase token check', () => {
  it('accepts a valid ES256 token from the project keys', async () => {
    const { pub, priv } = await es256();
    const v = createSupabaseVerifier({ url, fetchImpl: jwksFetch([pub]) });
    const t = await sign(base(), priv as any, 'ES256');
    expect(await v(t)).toEqual({ sub: 'user-1', aal: 'aal2' });
  });
  it('rejects wrong issuer, wrong audience, expired, or another key', async () => {
    const { pub, priv } = await es256();
    const other = await es256();
    const v = createSupabaseVerifier({ url, fetchImpl: jwksFetch([pub]) });
    expect(await v(await sign({ ...base(), iss: 'https://evil.example/auth/v1' }, priv as any, 'ES256'))).toBeNull();
    expect(await v(await sign({ ...base(), aud: 'anon' }, priv as any, 'ES256'))).toBeNull();
    expect(await v(await sign({ ...base(), exp: now() - 10 }, priv as any, 'ES256'))).toBeNull();
    expect(await v(await sign(base(), other.priv as any, 'ES256'))).toBeNull();
    expect(await v('not-a-token')).toBeNull();
  });
  it('uses the legacy HS256 secret only when configured', async () => {
    const t = await sign(base(), 'legacy-secret', 'HS256');
    expect(await createSupabaseVerifier({ url, jwtSecret: 'legacy-secret', fetchImpl: jwksFetch([]) })(t)).toEqual({ sub: 'user-1', aal: 'aal2' });
    expect(await createSupabaseVerifier({ url, fetchImpl: jwksFetch([]) })(t)).toBeNull();
    expect(await createSupabaseVerifier({ url, jwtSecret: 'other', fetchImpl: jwksFetch([]) })(t)).toBeNull();
  });
});
