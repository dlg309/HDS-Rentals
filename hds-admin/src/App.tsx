import { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { DEMO } from './lib/demo';
import { api, setAuthToken } from './lib/api';
import { AppDataProvider, type Member } from './lib/app';
import { Layout } from './components/Layout';
import { ToastProvider, Loading } from './components/ui';
import Overview from './pages/Overview';
import Pilot from './pages/Pilot';
import Bookings from './pages/Bookings';
import BookingDetail from './pages/BookingDetail';
import Launch from './pages/Launch';
import Partners from './pages/Partners';
import Budget from './pages/Budget';
import Pricing from './pages/Pricing';
import QuotePrint from './pages/QuotePrint';
import Expenses from './pages/Expenses';
import Listings from './pages/Listings';
import Research from './pages/Research';
import Media from './pages/Media';
import Settings from './pages/Settings';
import { Library, More } from './pages/Hubs';

const Router = DEMO ? HashRouter : BrowserRouter;
const SupabaseSignIn = lazy(() => import('./pages/SupabaseSignIn'));

type AuthState = { status: 'loading' } | { status: 'signed-out'; options: any; error?: string } | { status: 'signed-in'; me: Member; mode: 'local' | 'supabase' };

function LocalSignIn({ options, onDone, error }: { options: any; onDone: () => void; error?: string }) {
  const [err, setErr] = useState(error ?? '');
  const active = (options.members ?? []).filter((m: any) => m.active);
  return (
    <div className="signin">
      <div className="card stack">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-mark">HDS</div>
          <div>
            <h1 style={{ fontSize: 24 }}>HDS Rentals</h1>
            <div className="muted small">Private admin</div>
          </div>
        </div>
        <div className="notice" role="note">
          <div>
            {DEMO ? (
              <>
                <strong>Demo with made-up data.</strong> Everything runs inside this browser and nothing is sent anywhere. Your changes are saved only in this browser. Try anything; you can reset it from Settings.
              </>
            ) : (
              <>
                <strong>Local demo mode.</strong> Anyone using this computer can open this copy. It is not secure shared access. The connected version uses invited accounts with two-step verification.
              </>
            )}
          </div>
        </div>
        {err && <div className="notice error" role="alert">{err}</div>}
        <div>
          <h2 style={{ fontSize: 17, marginBottom: 8 }}>Who is working?</h2>
          <div className="stack" style={{ gap: 8 }}>
            {active.length === 0 && <p className="muted">No active admins. Start the server once to create the two local admins.</p>}
            {active.map((m: any) => (
              <button
                key={m.id}
                className="btn-primary"
                style={{ justifyContent: 'center', minHeight: 44 }}
                onClick={async () => {
                  try {
                    const r = await api<{ token?: string }>('/api/auth/local/login', { method: 'POST', body: { member_id: m.id } });
                    if (r.token) setAuthToken(r.token);
                    onDone();
                  } catch (e) {
                    setErr((e as Error).message);
                  }
                }}
              >
                Continue as {m.display_name}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ member: Member; mode: 'local' | 'supabase' }>('/api/me');
      setAuth({ status: 'signed-in', me: r.member, mode: r.mode });
    } catch (e: any) {
      const options = await api('/api/auth/options').catch(() => ({ mode: 'local', members: [] }));
      setAuth({ status: 'signed-out', options, error: e.status === 403 ? e.message : undefined });
    }
  }, []);

  const signedIn = useRef(false);
  signedIn.current = auth.status === 'signed-in';
  useEffect(() => {
    refresh();
    // Only react to an expired session while signed in, so a signed-out screen never loops.
    const h = () => signedIn.current && refresh();
    window.addEventListener('hds:signed-out', h);
    return () => window.removeEventListener('hds:signed-out', h);
  }, [refresh]);

  const signOut = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    window.dispatchEvent(new CustomEvent('hds:supabase-signout'));
    refresh();
  };

  if (auth.status === 'loading') return <Loading />;
  if (auth.status === 'signed-out') {
    if (auth.options.mode === 'supabase')
      return (
        <Suspense fallback={<Loading />}>
          <SupabaseSignIn options={auth.options} onDone={refresh} />
        </Suspense>
      );
    return <LocalSignIn options={auth.options} onDone={refresh} error={auth.error} />;
  }

  return (
    <ToastProvider>
      <Router>
        <AppDataProvider me={auth.me} mode={auth.mode}>
          <Routes>
            <Route path="/quotes/:id/print" element={<QuotePrint />} />
            <Route
              path="*"
              element={
                <Layout onSignOut={signOut}>
                  <Routes>
                    <Route path="/" element={<Overview />} />
                    <Route path="/pilot" element={<Pilot />} />
                    <Route path="/bookings" element={<Bookings />} />
                    <Route path="/bookings/:id" element={<BookingDetail />} />
                    <Route path="/launch" element={<Launch />} />
                    <Route path="/partners" element={<Partners />} />
                    <Route path="/budget" element={<Budget />} />
                    <Route path="/pricing" element={<Pricing />} />
                    <Route path="/expenses" element={<Expenses />} />
                    <Route path="/listings" element={<Listings />} />
                    <Route path="/research" element={<Research />} />
                    <Route path="/media" element={<Media />} />
                    <Route path="/settings" element={<Settings onSignOut={signOut} />} />
                    <Route path="/library" element={<Library />} />
                    <Route path="/more" element={<More />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Layout>
              }
            />
          </Routes>
        </AppDataProvider>
      </Router>
    </ToastProvider>
  );
}
