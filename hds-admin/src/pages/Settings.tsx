import { DEMO } from '../lib/demo';
import { useState } from 'react';
import { api, downloadPrivate, invalidate, useApi } from '../lib/api';
import { useApp } from '../lib/app';
import { fmtDateTime } from '../lib/format';
import { PageHead } from '../components/Layout';
import { Badge, Confirm, ErrorBox, Loading, useToast } from '../components/ui';
import { quickUpdate } from '../components/RecordForm';
import { Icon } from '../components/Icon';

const TABLE_LABEL: Record<string, string> = {
  bookings: 'booking', expenses: 'expense', tasks: 'task', listings: 'listing', partners: 'partner', research: 'research source', media: 'media', quotes: 'quote',
  payments: 'payment', budget_lines: 'budget line', settings: 'pricing settings', packages: 'package', members: 'admin', acceptances: 'price acceptance',
  listing_prices: 'listing price', decisions: 'decision', app_meta: 'setting', scenarios: 'scenario', delivery_links: 'delivery link',
};

export default function Settings({ onSignOut }: { onSignOut: () => void }) {
  const { me, members, meta, mode } = useApp();
  const toast = useToast();
  const activity = useApi<any[]>('/api/activity');
  const [names, setNames] = useState<Record<string, string>>({});
  const [deactivate, setDeactivate] = useState<any>(null);
  const [resetAsk, setResetAsk] = useState(false);
  const cutover = meta.cutover ?? { source_of_truth: 'workbook', verified_by: [] };
  const verified: string[] = cutover.verified_by ?? [];
  const policies: string[] = meta.policies ?? [];
  const lifecycle: { stage: string; rule: string }[] = meta.lifecycle ?? [];

  async function verify() {
    try {
      await api('/api/cutover/verify', { method: 'POST' });
      invalidate();
      toast('Your check is recorded');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }

  return (
    <>
      <PageHead title="Settings" intro="Admins, the move off the workbook, backups and house rules." />
      <div className="grid-2">
        <section className="card" aria-labelledby="adm">
          <div className="card-head">
            <h3 id="adm">Admins</h3>
          </div>
          <p className="small muted">Each admin has their own account. Display names can be changed here; sign-in details are managed outside the app.</p>
          <div className="stack">
            {members.map((m) => (
              <div key={m.id} className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <input
                  aria-label={`Display name for ${m.display_name}`}
                  value={names[m.id] ?? m.display_name}
                  onChange={(e) => setNames((n) => ({ ...n, [m.id]: e.target.value }))}
                  style={{ flex: 1, minWidth: 140 }}
                />
                {(names[m.id] ?? m.display_name) !== m.display_name && (
                  <button
                    className="btn-sm btn-primary"
                    onClick={async () => {
                      const v = (names[m.id] ?? '').trim();
                      if (!v) return toast('Name cannot be empty', 'error');
                      if (await quickUpdate('members', m, { display_name: v }, toast, 'Name saved')) setNames((n) => ({ ...n, [m.id]: undefined as any }));
                    }}
                  >
                    Save
                  </button>
                )}
                {m.id === me.id ? <Badge tone="green">You</Badge> : m.active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Removed</Badge>}
                {m.id !== me.id && (
                  <button className="btn-sm" onClick={() => (m.active ? setDeactivate(m) : quickUpdate('members', m, { active: true }, toast, 'Access restored'))}>
                    {m.active ? 'Remove access' : 'Restore access'}
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="notice" style={{ marginTop: 12 }}>
            {DEMO ? (
              <>
                <strong>Demo with made-up data.</strong> Everything runs inside this browser. Nothing is sent anywhere, and each person who opens the demo has their own copy. The real version uses
                invited accounts with two-step verification.
              </>
            ) : mode === 'local' ? (
              <>
                <strong>Local demo mode.</strong> This copy runs only on this computer, with no passwords and no multifactor sign-in. It is not secure shared access. For real use, connect the hosted
                database with separate invited accounts and multifactor authentication (see the README).
              </>
            ) : (
              <>Connected mode: each admin signs in with their invited account and an authenticator app. Open signup is off.</>
            )}
          </div>
        </section>

        <section className="card" aria-labelledby="cut">
          <div className="card-head">
            <h3 id="cut">Workbook or website?</h3>
            {cutover.source_of_truth === 'site' ? <Badge tone="green">Website is the main copy</Badge> : <Badge tone="amber">Workbook is still the main copy</Badge>}
          </div>
          <p className="small">
            The spreadsheet stays authoritative until <strong>both</strong> admins compare the imported numbers with it and confirm here. There is no automatic two‑way sync — after the switch,
            update only the website.
          </p>
          <ul className="checklist">
            {members
              .filter((m) => m.active)
              .map((m) => (
                <li key={m.id} className={verified.includes(m.id) ? 'done' : ''}>
                  <Icon name={verified.includes(m.id) ? 'check' : 'alert'} size={16} /> {m.display_name} {verified.includes(m.id) ? 'checked the imported copy' : 'has not checked yet'}
                </li>
              ))}
          </ul>
          {!verified.includes(me.id) && (
            <button className="btn-primary" onClick={verify} style={{ marginTop: 8 }}>
              I compared the totals with the workbook
            </button>
          )}
          {cutover.switched_at && <p className="small muted">Switched {fmtDateTime(cutover.switched_at)}.</p>}
        </section>

        {DEMO && (
          <section className="card" aria-labelledby="demo-reset">
            <div className="card-head">
              <h3 id="demo-reset">Demo copy</h3>
            </div>
            <p className="small">Start over with fresh sample data. This clears everything you added in this browser, including uploaded files.</p>
            <button className="btn-danger" onClick={() => setResetAsk(true)}>
              Reset demo
            </button>
          </section>
        )}
        <section className="card" aria-labelledby="bk">
          <div className="card-head">
            <h3 id="bk">Backups</h3>
          </div>
          <p className="small">Download a dated copy of every record. Photos and recordings are backed up separately on the computer that runs the app with <code>npm run backup</code>.</p>
          <button
            onClick={() =>
              downloadPrivate('/api/backup', `hds-backup-${new Date().toISOString().slice(0, 10)}.json`).catch((e) => toast((e as Error).message, 'error'))
            }
          >
            <Icon name="download" size={16} /> Download records backup
          </button>
          <p className="small muted" style={{ marginTop: 8 }}>
            Restore steps are in the README. Records and file contents restore separately, so one booking, receipt or recording can be recovered on its own.
          </p>
        </section>

        <section className="card" aria-labelledby="act">
          <div className="card-head">
            <h3 id="act">Recent activity</h3>
          </div>
          {activity.error ? (
            <ErrorBox error={activity.error} retry={activity.reload} />
          ) : !activity.data ? (
            <Loading />
          ) : activity.data.length === 0 ? (
            <p className="small muted">No changes yet.</p>
          ) : (
            <ul className="activity">
              {activity.data.map((a) => (
                <li key={a.id}>
                  <strong>{a.actor}</strong> {a.action === 'insert' ? 'added' : a.action === 'archive' ? 'archived' : 'changed'} {TABLE_LABEL[a.record_type] ?? a.record_type}{' '}
                  <span className="muted">{a.record_id}</span>
                  <div className="small muted">{fmtDateTime(a.at)}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {lifecycle.length > 0 && (
        <section className="card" style={{ marginTop: 16 }} aria-labelledby="lc">
          <h3 id="lc">Booking rules</h3>
          <dl className="details">
            {lifecycle.map((l) => (
              <div key={l.stage} style={{ display: 'contents' }}>
                <dt>{l.stage}</dt>
                <dd>{l.rule}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {policies.length > 0 && (
        <section className="card" style={{ marginTop: 16 }} aria-labelledby="pol">
          <h3 id="pol">Data and privacy rules</h3>
          <ul className="small" style={{ paddingLeft: 18, margin: 0, display: 'grid', gap: 6 }}>
            {policies.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        </section>
      )}

      <div style={{ marginTop: 20 }}>
        <button onClick={onSignOut}>
          <Icon name="logout" size={16} /> Sign out
        </button>
      </div>

      {resetAsk && (
        <Confirm
          title="Reset the demo?"
          body="Everything you added or changed in this browser is removed and the sample data comes back."
          confirmLabel="Reset demo"
          danger
          onClose={() => setResetAsk(false)}
          onConfirm={async () => {
            const { resetDemo } = await import('../demo/backend');
            await resetDemo();
          }}
        />
      )}
      {deactivate && (
        <Confirm
          title={`Remove ${deactivate.display_name}'s access?`}
          body="They will be signed out of every request right away and lose access to records and files. Their past changes stay in the history. You can restore access later."
          confirmLabel="Remove access"
          danger
          onClose={() => setDeactivate(null)}
          onConfirm={async () => {
            await quickUpdate('members', deactivate, { active: false }, toast, 'Access removed');
            setDeactivate(null);
          }}
        />
      )}
    </>
  );
}
