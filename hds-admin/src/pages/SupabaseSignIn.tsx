// Connected version only (prepared, not exercised in the local demo).
// Admins are invited from the Supabase dashboard and choose their own password from the invite email.
// Open sign-up is disabled in Supabase. Every session must pass two-step verification (TOTP).
import { useEffect, useMemo, useState } from 'react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { setAuthToken } from '../lib/api';

export default function SupabaseSignIn({ options, onDone }: { options: { supabaseUrl: string; anonKey: string }; onDone: () => void }) {
  const sb: SupabaseClient = useMemo(() => createClient(options.supabaseUrl, options.anonKey, { auth: { persistSession: true } }), [options]);
  const [step, setStep] = useState<'password' | 'enroll' | 'verify'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [qr, setQr] = useState<string | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [err, setErr] = useState('');

  async function finish() {
    const { data } = await sb.auth.getSession();
    setAuthToken(data.session?.access_token ?? null);
    onDone();
  }

  async function afterPassword() {
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel === 'aal2') return finish();
    const { data: factors } = await sb.auth.mfa.listFactors();
    const totp = factors?.totp?.find((f) => f.status === 'verified');
    if (totp) {
      setFactorId(totp.id);
      setStep('verify');
    } else {
      const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp' });
      if (error) return setErr(error.message);
      setFactorId(data.id);
      setQr(data.totp.qr_code);
      setStep('enroll');
    }
  }

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => data.session && afterPassword());
    const off = () => sb.auth.signOut();
    window.addEventListener('hds:supabase-signout', off);
    return () => window.removeEventListener('hds:supabase-signout', off);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb]);

  return (
    <div className="signin">
      <form
        className="card stack"
        onSubmit={async (e) => {
          e.preventDefault();
          setErr('');
          if (step === 'password') {
            const { error } = await sb.auth.signInWithPassword({ email, password });
            if (error) return setErr('Sign-in failed. Check your email and password, or ask the other admin to resend your invite.');
            return afterPassword();
          }
          const { data: ch, error: ce } = await sb.auth.mfa.challenge({ factorId: factorId! });
          if (ce) return setErr(ce.message);
          const { error: ve } = await sb.auth.mfa.verify({ factorId: factorId!, challengeId: ch.id, code });
          if (ve) return setErr('That code did not work. Try the newest code from your authenticator app.');
          finish();
        }}
      >
        <h1 style={{ fontSize: 24 }}>HDS Rentals</h1>
        {err && <div className="notice error" role="alert">{err}</div>}
        {step === 'password' && (
          <>
            <div className="field">
              <label htmlFor="em">Email</label>
              <input id="em" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="pw">Password</label>
              <input id="pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
          </>
        )}
        {step === 'enroll' && (
          <>
            <p>Set up two-step verification. Scan this code with an authenticator app, then enter the 6-digit code.</p>
            {qr && <img src={qr} alt="Authenticator setup code" width={180} height={180} />}
          </>
        )}
        {step !== 'password' && (
          <div className="field">
            <label htmlFor="code">6-digit code</label>
            <input id="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" value={code} onChange={(e) => setCode(e.target.value)} required />
          </div>
        )}
        <button className="btn-primary" type="submit">
          {step === 'password' ? 'Continue' : 'Verify'}
        </button>
      </form>
    </div>
  );
}
