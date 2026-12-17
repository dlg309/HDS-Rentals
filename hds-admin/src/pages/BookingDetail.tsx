import { DEMO } from '../lib/demo';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, invalidate, useApi } from '../lib/api';
import { useApp, PACKAGE_LABEL, STAGES, DUO_HELP } from '../lib/app';
import { addDays, fmtDate, fmtDateTime, fmtTime, todayNY, usd } from '../lib/format';
import { Badge, Confirm, Empty, ErrorBox, Field, Loading, Modal, MoneyInput, StatusBadge, useToast } from '../components/ui';
import { History, RecordDrawer, action, quickUpdate, type FieldDef } from '../components/RecordForm';
import { BOOKING_FIELDS, PACKAGE_OPTIONS } from './Bookings';
import { expenseFields } from './Expenses';
import { UploadDialog, MediaThumb } from './Media';
import { Icon } from '../components/Icon';

const RESOURCE_LABEL: Record<string, string> = { crew: 'Shared crew (whole day)', 'magazine-kit': 'Magazine booth kit', 'audio-kit': 'Audio guestbook kit' };

function Stepper({ stage }: { stage: string }) {
  const main = ['Inquiry', 'Quoted', 'Interested', 'Confirmed', 'Completed'];
  const idx = main.indexOf(stage);
  return (
    <div className="stepper" aria-label={`Stage: ${stage}`}>
      {main.map((s, i) => (
        <span key={s} className={`step ${i < idx ? 'done' : ''} ${s === stage ? 'current' : ''}`}>
          {s}
        </span>
      ))}
      {['Lost', 'Canceled'].includes(stage) && <span className="step off current">{stage}</span>}
    </div>
  );
}

function QuoteBuilder({ booking, onClose }: { booking: any; onClose: () => void }) {
  const toast = useToast();
  const [pkg, setPkg] = useState(booking.package_id ?? 'Duo');
  const [extras, setExtras] = useState<{ label: string; cents: number | null }[]>([]);
  const [discount, setDiscount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title="Create a dated quote"
      onClose={onClose}
      footer={
        <>
          <button
            className="btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const r = await action('/api/quotes', { booking_id: booking.id, package_id: pkg, extras: extras.filter((e) => e.label && e.cents !== null), discount_cents: discount ?? 0 }, toast, 'Quote saved. Prices in it are now fixed.');
              setBusy(false);
              if (r) onClose();
            }}
          >
            Save quote
          </button>
          <button onClick={onClose}>Cancel</button>
        </>
      }
    >
      <div className="stack">
        <p className="small muted">The quote copies today’s package price, tax rate and deposit rule. Later edits to defaults never change it.</p>
        <Field label="Package" htmlFor="qpkg" help={DUO_HELP}>
          <select id="qpkg" value={pkg} onChange={(e) => setPkg(e.target.value)}>
            {PACKAGE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
        <div>
          <label>Extra charges (distance, stairs, late pickup)</label>
          {extras.map((e, i) => (
            <div className="row" key={i} style={{ marginTop: 6 }}>
              <input aria-label="Extra description" style={{ flex: 2 }} value={e.label} onChange={(ev) => setExtras((x) => x.map((y, j) => (j === i ? { ...y, label: ev.target.value } : y)))} placeholder="Extra 12 road miles" />
              <div style={{ flex: 1 }}>
                <MoneyInput ariaLabel="Extra amount" value={e.cents} onChange={(c) => setExtras((x) => x.map((y, j) => (j === i ? { ...y, cents: c } : y)))} />
              </div>
              <button className="btn-ghost" aria-label="Remove extra" onClick={() => setExtras((x) => x.filter((_, j) => j !== i))}>
                <Icon name="close" size={16} />
              </button>
            </div>
          ))}
          <button className="btn-sm" style={{ marginTop: 6 }} onClick={() => setExtras((x) => [...x, { label: '', cents: null }])}>
            Add extra
          </button>
        </div>
        <Field label="Discount" htmlFor="qdisc">
          <MoneyInput id="qdisc" value={discount} onChange={setDiscount} />
        </Field>
      </div>
    </Modal>
  );
}

function PaymentForm({ booking, money, payments, onClose }: { booking: any; money: any; payments: any[]; onClose: () => void }) {
  const toast = useToast();
  const net = (money?.received_cents ?? 0) - (money?.refunded_cents ?? 0);
  const suggested = money?.total_cents ? (net < money.deposit_cents ? money.deposit_cents - net : money.total_cents - net) : null;
  const [v, setV] = useState<any>({ kind: net < (money?.deposit_cents ?? 0) ? 'Deposit' : 'Balance', amount_cents: suggested && suggested > 0 ? suggested : null, received_at: todayNY(), status: 'Cleared', external_reference: '', fee_cents: null, method: '', refund_of_id: '' });
  const [err, setErr] = useState('');
  const set = (k: string, val: any) => setV((x: any) => ({ ...x, [k]: val }));
  return (
    <Modal
      title="Record a payment"
      onClose={onClose}
      footer={
        <>
          <button
            className="btn-primary"
            onClick={async () => {
              if (!v.external_reference.trim()) return setErr('Enter the processor or bank reference so the same payment can never be counted twice.');
              if (!v.amount_cents) return setErr('Enter the amount.');
              if (v.kind === 'Refund' && !v.refund_of_id) return setErr('Choose which payment is being refunded.');
              try {
                const r = await api('/api/payments', { method: 'POST', body: { ...v, booking_id: booking.id } });
                invalidate();
                toast(r.duplicate ? 'That reference was already recorded. Nothing was added.' : 'Payment recorded');
                onClose();
              } catch (e) {
                setErr((e as Error).message);
              }
            }}
          >
            Save payment
          </button>
          <button onClick={onClose}>Cancel</button>
        </>
      }
    >
      <div className="form-grid">
        {err && (
          <div className="notice error span-2" role="alert">
            {err}
          </div>
        )}
        <p className="small muted span-2">Record money you actually received, including tax. Never enter card numbers — only the processor’s reference.</p>
        <Field label="Type" htmlFor="pk">
          <select id="pk" value={v.kind} onChange={(e) => set('kind', e.target.value)}>
            {['Deposit', 'Balance', 'Other', 'Refund'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </Field>
        <Field label="Transaction reference *" htmlFor="pref" help="Unique ID from Stripe, Square, Zelle or the bank.">
          <input id="pref" value={v.external_reference} onChange={(e) => set('external_reference', e.target.value)} />
        </Field>
        {v.kind === 'Refund' && (
          <Field label="Refund of" htmlFor="pro" span>
            <select id="pro" value={v.refund_of_id} onChange={(e) => set('refund_of_id', e.target.value)}>
              <option value="">Choose payment</option>
              {payments
                .filter((p) => p.kind !== 'Refund')
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.kind} {usd(p.amount_cents)} · {p.external_reference}
                  </option>
                ))}
            </select>
          </Field>
        )}
        <Field label="Amount *" htmlFor="pamt">
          <MoneyInput id="pamt" value={v.amount_cents} onChange={(c) => set('amount_cents', c)} />
        </Field>
        <Field label="Actual processing fee" htmlFor="pfee" help="Leave blank if not known yet.">
          <MoneyInput id="pfee" value={v.fee_cents} onChange={(c) => set('fee_cents', c)} />
        </Field>
        <Field label="Received on" htmlFor="pdate">
          <input id="pdate" type="date" value={v.received_at} onChange={(e) => set('received_at', e.target.value)} />
        </Field>
        <Field label="Status" htmlFor="pst" help="Only cleared money counts toward the deposit.">
          <select id="pst" value={v.status} onChange={(e) => set('status', e.target.value)}>
            <option>Cleared</option>
            <option>Pending</option>
            <option>Failed</option>
          </select>
        </Field>
        <Field label="Method" htmlFor="pm">
          <input id="pm" value={v.method} onChange={(e) => set('method', e.target.value)} placeholder="Card, Zelle, check…" />
        </Field>
      </div>
    </Modal>
  );
}

function DeliveryLinkDialog({ booking, media, onClose }: { booking: any; media: any[]; onClose: () => void }) {
  const ready = media.filter((m) => m.category === 'Delivery' && m.approval === 'Approved' && m.storage_key);
  const [ids, setIds] = useState<string[]>(ready.map((m) => m.id));
  const [days, setDays] = useState(7);
  const [result, setResult] = useState<any>(null);
  const [err, setErr] = useState('');
  return (
    <Modal title="Private download link" onClose={onClose} footer={!result ? (
      <>
        <button className="btn-primary" disabled={!ids.length} onClick={async () => {
          try {
            const r = await api('/api/delivery-links', { method: 'POST', body: { booking_id: booking.id, media_ids: ids, days } });
            setResult(r);
            invalidate();
          } catch (e) { setErr((e as Error).message); }
        }}>Create link</button>
        <button onClick={onClose}>Cancel</button>
      </>
    ) : <button onClick={onClose}>Done</button>}>
      {err && <div className="notice error" role="alert">{err}</div>}
      {!result ? (
        <div className="stack">
          {ready.length === 0 ? <p>Upload the client files to this booking as <strong>Delivery</strong> and mark them <strong>Approved</strong> first.</p> : (
            <fieldset style={{ border: 0, padding: 0 }}>
              <legend className="small muted">Approved delivery files</legend>
              {ready.map((m) => (
                <label key={m.id} className="row" style={{ padding: '4px 0' }}>
                  <input type="checkbox" checked={ids.includes(m.id)} onChange={(e) => setIds((x) => e.target.checked ? [...x, m.id] : x.filter((y) => y !== m.id))} /> {m.title}
                </label>
              ))}
            </fieldset>
          )}
          <Field label="Link stays valid for" htmlFor="ldays">
            <select id="ldays" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} day{d > 1 ? 's' : ''}</option>)}
            </select>
          </Field>
          <p className="small muted">You send this link yourself. It only opens these files, stops working at expiry, and you can turn it off early. In the connected version, a download that already started may finish.</p>
        </div>
      ) : (
        <div className="stack">
          <div className="notice ok">Link created. Copy it now — for privacy it is not shown again.</div>
          <input readOnly value={window.location.origin + result.path} onFocus={(e) => e.target.select()} aria-label="Private link" />
          <button className="btn-sm" onClick={() => navigator.clipboard?.writeText(window.location.origin + result.path)}>Copy link</button>
          <p className="small muted">Expires {fmtDateTime(result.expires_at)}.</p>
          {DEMO && <p className="small muted">Demo: client links only open inside this browser, because nothing is hosted online.</p>}
        </div>
      )}
    </Modal>
  );
}

const DELIVERY_FIELDS: FieldDef[] = [
  { key: 'artwork_approved_at', label: 'Artwork approved in writing on', type: 'date' },
  { key: 'equipment_checked', label: 'Equipment checked and packed', type: 'checkbox' },
  { key: 'playback_verified', label: 'Playback verified', type: 'checkbox' },
  { key: 'backup_copies', label: 'Backup copies made', type: 'number', help: 'Two secure copies before sending.' },
  { key: 'delivery_due_at', label: 'Delivery due by', type: 'date', help: 'Within 72 hours of the event.' },
  { key: 'delivery_sent_at', label: 'Private link sent on', type: 'date' },
  { key: 'delivery_received_at', label: 'Client confirmed receipt on', type: 'date' },
  { key: 'deletion_date', label: 'Agreed deletion date', type: 'date' },
  { key: 'marketing_consent', label: 'Marketing permission (separate)', type: 'select', options: ['Not asked', 'Granted', 'Denied'], required: true },
];

const CLOSE_FIELDS: FieldDef[] = [
  { key: 'actual_hours', label: 'Actual combined person-hours', type: 'number', help: 'Both admins together, including travel and editing.' },
  { key: 'damage_notes', label: 'Equipment damage', type: 'textarea', span: true },
  { key: 'closeout_notes', label: 'Close-out notes (refunds, reconciliation)', type: 'textarea', span: true },
];

export default function BookingDetail() {
  const { id } = useParams();
  const { data, error, loading, reload } = useApi<any>(`/api/bookings/${id}/full`);
  const settings = useApi<any>('/api/t/settings/1');
  const toast = useToast();
  const { memberName, members } = useApp();
  const [dialog, setDialog] = useState<null | 'edit' | 'quote' | 'payment' | 'delivery' | 'close' | 'link' | 'upload' | 'expense' | 'lost' | 'cancel' | 'confirm'>(null);
  const [holdUntil, setHoldUntil] = useState('');
  const [reason, setReason] = useState('');

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const { booking: b, money, quotes, payments, reservations, expenses, media, links, conflicts, partner } = data;
  const accepted = quotes.find((q: any) => q.id === b.accepted_quote_id);
  const net = (money?.received_cents ?? 0) - (money?.refunded_cents ?? 0);
  const due = accepted ? accepted.total_cents - net : null;
  const active = reservations.filter((r: any) => r.status !== 'released');
  const held = active.some((r: any) => r.status === 'hold');
  const isConfirmed = b.stage === 'Confirmed';
  const closed = ['Completed', 'Lost', 'Canceled'].includes(b.stage);
  const checks = [
    { ok: !!b.event_date && !!b.package_id, label: 'Date and package set' },
    { ok: b.signed_terms, label: `Signed terms${b.signed_terms_ref ? ` (${b.signed_terms_ref})` : ''}` },
    { ok: !!accepted, label: accepted ? `Quote v${accepted.version_no} accepted` : 'Quote accepted' },
    { ok: !!accepted && net >= accepted.deposit_cents, label: accepted ? `Deposit cleared (${usd(Math.max(net, 0))} of ${usd(accepted.deposit_cents)})` : 'Deposit cleared' },
    { ok: conflicts.length === 0, label: conflicts.length ? `Date available — conflict with ${conflicts[0].other_customer}` : 'Date available' },
  ];
  const jobCost = expenses.reduce((s: number, e: any) => s + e.amount_cents, 0);
  const quotedCosts = accepted ? ['travel_cents', 'materials_cents', 'repairs_cents', 'acquisition_cents'].reduce((s, k) => s + (accepted.inputs.package[k] ?? 0), 0) : null;
  const quotedHours = accepted?.inputs.package.person_hours ?? null;
  const actualFees = payments.reduce((s: number, p: any) => s + (p.fee_cents ?? 0), 0);
  const hasFees = payments.some((p: any) => p.fee_cents !== null);

  const editFields: FieldDef[] = [
    { key: 'stage', label: 'Stage', type: 'select', required: true, options: STAGES.filter((s) => s === b.stage || ['Inquiry', 'Quoted', 'Interested'].includes(s)), help: 'Confirm, complete, lose or cancel with the buttons on the booking page.' },
    ...BOOKING_FIELDS,
    { key: 'sec4', label: 'Terms', type: 'section' },
    { key: 'signed_terms', label: 'Signed terms received', type: 'checkbox' },
    { key: 'signed_terms_ref', label: 'Where the signed terms are saved', type: 'text', placeholder: 'File name or Media ID' },
  ];

  return (
    <>
      <div className="row" style={{ marginBottom: 6 }}>
        <Link to="/bookings" className="small">
          ← Bookings
        </Link>
      </div>
      <div className="page-head">
        <div>
          <h1>{b.customer_name}</h1>
          <p>
            {b.id} · {b.event_date ? fmtDate(b.event_date, { weekday: true }) : 'No date yet'} · {PACKAGE_LABEL[b.package_id] ?? 'No package'} · {b.venue_name || partner?.name || b.town || 'Venue not set'}
          </p>
          <Stepper stage={b.stage} />
        </div>
        <div className="page-actions">
          <button onClick={() => setDialog('edit')}>Edit details</button>
          {!closed && (
            <>
              <button className="btn-ghost" onClick={() => setDialog('lost')}>
                Mark lost
              </button>
              <button className="btn-ghost btn-danger" onClick={() => setDialog('cancel')}>
                Cancel booking
              </button>
            </>
          )}
        </div>
      </div>
      {b.package_id === 'Duo' && <p className="small muted">{DUO_HELP}</p>}

      <div className="card attention" style={{ marginBottom: 14 }}>
        <div className="row between">
          <div>
            <div className="small muted">Next action</div>
            <strong>{b.next_action || 'No next action set'}</strong>
            {b.followup_date && <span className="muted"> · follow up {fmtDate(b.followup_date)}</span>}
            <span className="muted"> · {memberName(b.owner_id)}</span>
          </div>
          <button className="btn-sm" onClick={() => setDialog('edit')}>
            Update
          </button>
        </div>
      </div>

      <div className="grid grid-2">
        <section className="card">
          <div className="card-head">
            <h3>Customer, venue and access</h3>
          </div>
          <dl className="details">
            <dt>Contact</dt>
            <dd>{b.contact || '—'}</dd>
            <dt>Source</dt>
            <dd>{b.source || '—'}</dd>
            <dt>Venue</dt>
            <dd>{partner ? <Link to={`/partners?open=${partner.id}`}>{partner.name}</Link> : b.venue_name || '—'} {b.town && <span className="muted">· {b.town}</span>}</dd>
            {partner && (
              <>
                <dt>Venue rules</dt>
                <dd className="small">{[partner.access_window && `Access: ${partner.access_window}`, partner.loading && `Loading: ${partner.loading}`, partner.insurance_wording && `Insurance: ${partner.insurance_wording}`].filter(Boolean).join(' · ') || 'None recorded yet'}</dd>
              </>
            )}
            <dt>Times</dt>
            <dd>
              Setup {fmtTime(b.setup_time)} · Event {fmtTime(b.start_time)}–{fmtTime(b.end_time)} · Pickup {fmtTime(b.pickup_time)}
            </dd>
            <dt>Guests / theme</dt>
            <dd>
              {b.guest_count ?? '—'} · {b.theme || '—'}
            </dd>
            <dt>Notes</dt>
            <dd style={{ whiteSpace: 'pre-wrap' }}>{b.notes || '—'}</dd>
          </dl>
        </section>

        <section className={`card ${!isConfirmed && !closed ? 'attention' : ''}`}>
          <div className="card-head">
            <h3>Reservation</h3>
            {isConfirmed ? <Badge tone="green">Confirmed</Badge> : held ? <Badge tone="amber">Held</Badge> : <Badge>Not reserved</Badge>}
          </div>
          {!isConfirmed && !closed && (
            <>
              <ul className="checklist" style={{ gap: 4 }}>
                {checks.map((c) => (
                  <li key={c.label} style={{ border: 0 }}>
                    <span className="row" style={{ padding: '2px 0' }}>
                      <span style={{ color: c.ok ? 'var(--green)' : 'var(--amber)' }}>{c.ok ? <Icon name="check" size={16} /> : <Icon name="alert" size={16} />}</span>
                      {c.label}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn-primary" disabled={!checks.every((c) => c.ok)} onClick={() => setDialog('confirm')}>
                  Confirm booking
                </button>
                {!b.signed_terms && (
                  <button className="btn-sm" onClick={() => setDialog('edit')}>
                    Record signed terms
                  </button>
                )}
              </div>
              {b.stage === 'Interested' && (
                <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
                  <div className="small muted" style={{ marginBottom: 6 }}>
                    Optional temporary hold (releases automatically at expiry)
                  </div>
                  {held ? (
                    <div className="row">
                      <span>Held until {fmtDateTime(b.hold_expires_at)}</span>
                      <button className="btn-sm" onClick={() => action(`/api/bookings/${b.id}/release-hold`, {}, toast, 'Hold released')}>
                        Release hold
                      </button>
                    </div>
                  ) : (
                    <div className="row">
                      <label className="sr-only" htmlFor="holdu">
                        Hold until
                      </label>
                      <input id="holdu" type="datetime-local" style={{ width: 'auto' }} value={holdUntil || `${addDays(todayNY(), settings.data?.default_hold_days ?? 3)}T18:00`} onChange={(e) => setHoldUntil(e.target.value)} />
                      <button
                        className="btn-sm btn-amber"
                        onClick={() => {
                          const local = holdUntil || `${addDays(todayNY(), settings.data?.default_hold_days ?? 3)}T18:00`;
                          action(`/api/bookings/${b.id}/hold`, { until: new Date(local).toISOString() }, toast, 'Date held');
                        }}
                      >
                        Place hold
                      </button>
                    </div>
                  )}
                </div>
              )}
              {b.stage !== 'Interested' && !closed && <p className="small muted" style={{ marginTop: 10 }}>Inquiries and quotes do not hold the date. Accepting a quote moves the booking to Interested, where a temporary hold is possible.</p>}
            </>
          )}
          {active.length > 0 && (
            <table className="data" style={{ marginTop: 10 }}>
              <tbody>
                {active.map((r: any) => (
                  <tr key={r.id}>
                    <td>{RESOURCE_LABEL[r.resource_id] ?? r.resource_id}</td>
                    <td className="small">
                      {fmtDateTime(r.starts_at)} → {fmtDateTime(r.ends_at)}
                    </td>
                    <td>
                      <Badge tone={r.status === 'hold' ? 'amber' : 'green'}>{r.status === 'hold' ? 'Held' : 'Confirmed'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {isConfirmed && <p className="small muted">Equipment and crew are reserved including setup, travel and pickup. Changing the date or times moves the reservation and is refused if it would overlap.</p>}
          {closed && active.length === 0 && <p className="muted small">Nothing is reserved. {reservations.length > 0 && `${reservations.length} released reservation record(s) kept.`}</p>}
        </section>
      </div>

      <div className="section-title">
        <h2>Quote and money</h2>
        <div className="row">
          {!closed && (
            <button className="btn-sm" onClick={() => setDialog('quote')}>
              Create quote
            </button>
          )}
          <button className="btn-sm btn-primary" onClick={() => setDialog('payment')}>
            Record payment
          </button>
        </div>
      </div>
      <div className="figures" style={{ marginBottom: 10 }}>
        <div className="figure">
          <div className="figure-label">Invoice total (with tax)</div>
          <div className="figure-value">{usd(accepted?.total_cents)}</div>
          <div className="figure-note">{accepted ? `${usd(accepted.price_cents)} + ${usd(accepted.tax_cents)} est. tax` : 'No accepted quote'}</div>
        </div>
        <div className="figure">
          <div className="figure-label">Deposit (30%)</div>
          <div className="figure-value">{usd(accepted?.deposit_cents)}</div>
        </div>
        <div className="figure">
          <div className="figure-label">Received, net of refunds</div>
          <div className="figure-value">{usd(net)}</div>
          <div className="figure-note">{money?.pending_cents ? `${usd(money.pending_cents)} pending` : ' '}</div>
        </div>
        <div className="figure">
          <div className="figure-label">Still due</div>
          <div className="figure-value">{usd(due)}</div>
          <div className="figure-note">{accepted?.balance_due_on ? `Balance due ${fmtDate(accepted.balance_due_on)}` : ''}</div>
        </div>
      </div>
      <div className="grid grid-2">
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Quotes</h3>
          {quotes.length === 0 ? (
            <p className="muted">No quote yet. Create one to lock in today’s price.</p>
          ) : (
            <table className="data">
              <tbody>
                {quotes.map((q: any) => (
                  <tr key={q.id}>
                    <td>
                      <strong>v{q.version_no}</strong> {q.package_id}
                      <div className="small muted">
                        {fmtDate(q.quote_date)} · valid to {fmtDate(q.expires_on)}
                      </div>
                    </td>
                    <td className="money">{usd(q.total_cents)}</td>
                    <td>
                      <StatusBadge value={q.status} />
                    </td>
                    <td className="right">
                      <div className="row" style={{ justifyContent: 'flex-end', gap: 4 }}>
                        <Link className="btn btn-sm btn-ghost" to={`/quotes/${q.id}/print`} target="_blank" aria-label={`Print quote v${q.version_no}`}>
                          <Icon name="print" size={15} />
                        </Link>
                        {q.status === 'Draft' && (
                          <button className="btn-sm" onClick={() => action(`/api/quotes/${q.id}/status`, { status: 'Sent' }, toast, 'Marked as sent')}>
                            Sent
                          </button>
                        )}
                        {['Draft', 'Sent'].includes(q.status) && (
                          <>
                            <button className="btn-sm btn-primary" onClick={() => action(`/api/quotes/${q.id}/status`, { status: 'Accepted' }, toast, 'Quote accepted and locked')}>
                              Accept
                            </button>
                            <button className="btn-sm btn-ghost" onClick={() => action(`/api/quotes/${q.id}/status`, { status: 'Declined' }, toast, 'Marked declined')}>
                              Decline
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Payments</h3>
          {payments.length === 0 ? (
            <p className="muted">No payments recorded.</p>
          ) : (
            <table className="data">
              <tbody>
                {payments.map((p: any) => (
                  <tr key={p.id}>
                    <td>
                      {p.kind}
                      <div className="small muted">
                        {fmtDate(p.received_at)} · {p.external_reference}
                      </div>
                    </td>
                    <td className="money">{p.kind === 'Refund' ? `−${usd(p.amount_cents)}` : usd(p.amount_cents)}</td>
                    <td>
                      <Badge tone={p.status === 'Cleared' ? 'green' : p.status === 'Failed' ? 'red' : 'amber'}>{p.status}</Badge>
                    </td>
                    <td className="small muted">{p.fee_cents !== null ? `fee ${usd(p.fee_cents)}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="section-title">
        <h2>Designs, recordings and delivery</h2>
        <div className="row">
          <button className="btn-sm" onClick={() => setDialog('upload')}>
            <Icon name="upload" size={15} /> Upload file
          </button>
          <button className="btn-sm" onClick={() => setDialog('link')}>
            <Icon name="link" size={15} /> Private link
          </button>
          <button className="btn-sm" onClick={() => setDialog('delivery')}>
            Update checklist
          </button>
        </div>
      </div>
      <div className="grid grid-2">
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Delivery checklist</h3>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }} className="stack small">
            {[
              [!!b.artwork_approved_at, `Artwork approved${b.artwork_approved_at ? ' ' + fmtDate(b.artwork_approved_at) : ''}`],
              [b.equipment_checked, 'Equipment checked'],
              [b.playback_verified, 'Playback verified'],
              [b.backup_copies >= 2, `Backup copies: ${b.backup_copies} of 2`],
              [!!b.delivery_sent_at, `Private link sent${b.delivery_sent_at ? ' ' + fmtDate(b.delivery_sent_at) : ''}`],
              [!!b.delivery_received_at, `Receipt confirmed${b.delivery_received_at ? ' ' + fmtDate(b.delivery_received_at) : ''}`],
              [!!b.deletion_date, `Deletion date agreed${b.deletion_date ? ': ' + fmtDate(b.deletion_date) : ''}`],
              [b.marketing_consent === 'Granted', `Marketing permission: ${b.marketing_consent}`],
            ].map(([ok, label]) => (
              <li key={label as string} className="row" style={{ gap: 8 }}>
                <span style={{ color: ok ? 'var(--green)' : 'var(--muted)' }}>{ok ? <Icon name="check" size={16} /> : '○'}</span>
                {label as string}
              </li>
            ))}
          </ul>
          {links.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div className="small muted">Private links</div>
              {links.map((l: any) => {
                const live = !l.revoked_at && new Date(l.expires_at) > new Date();
                return (
                  <div key={l.id} className="row small" style={{ justifyContent: 'space-between' }}>
                    <span>
                      {l.media_ids.length} file(s) · {live ? `expires ${fmtDateTime(l.expires_at)}` : l.revoked_at ? 'turned off' : 'expired'}
                      {l.last_used_at && ` · opened ${fmtDateTime(l.last_used_at)}`}
                    </span>
                    {live && (
                      <button className="btn-sm btn-ghost" onClick={() => action(`/api/delivery-links/${l.id}/revoke`, {}, toast, 'Link turned off')}>
                        Turn off
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Files for this event</h3>
          {media.length === 0 ? (
            <Empty title="No files yet" actions={<button className="btn-sm" onClick={() => setDialog('upload')}>Upload proof or recording</button>}>
              Approved proofs, original recordings and private deliveries for this event live here.
            </Empty>
          ) : (
            <div className="gallery" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))' }}>
              {media.map((m: any) => (
                <Link key={m.id} to={`/media?open=${m.id}`} className="tile" style={{ textDecoration: 'none', color: 'inherit' }}>
                  <MediaThumb m={m} />
                  <div className="tile-body">
                    <div className="tile-title">{m.title}</div>
                    <div className="small muted">
                      {m.category} · {m.approval}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="section-title">
        <h2>Job costs and close-out</h2>
        <div className="row">
          <button className="btn-sm" onClick={() => setDialog('expense')}>
            Add job cost
          </button>
          {isConfirmed && (
            <button className="btn-sm" onClick={() => setDialog('close')}>
              Close-out details
            </button>
          )}
          {isConfirmed && (
            <button
              className="btn-sm btn-primary"
              onClick={async () => {
                if (b.actual_hours === null) {
                  toast('Enter the actual combined hours in Close-out details first.', 'error');
                  return setDialog('close');
                }
                await quickUpdate('bookings', b, { stage: 'Completed' }, toast, 'Marked completed');
              }}
            >
              Mark completed
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-2">
        <div className="card">
          <table className="data">
            <thead>
              <tr>
                <th></th>
                <th className="money">Quoted</th>
                <th className="money">Actual</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Direct costs</td>
                <td className="money">{usd(quotedCosts)}</td>
                <td className="money">{usd(jobCost)}</td>
              </tr>
              <tr>
                <td>Combined person-hours</td>
                <td className="money">{quotedHours ?? '—'}</td>
                <td className="money">{b.actual_hours ?? '—'}</td>
              </tr>
              <tr>
                <td>Processing fees</td>
                <td className="money">{usd(accepted?.fees_est_cents)}</td>
                <td className="money">{hasFees ? usd(actualFees) : 'Not entered'}</td>
              </tr>
            </tbody>
          </table>
          {b.damage_notes && <div className="notice" style={{ marginTop: 10 }}>Damage: {b.damage_notes}</div>}
          {b.closeout_notes && <p className="small" style={{ marginTop: 8 }}>{b.closeout_notes}</p>}
        </div>
        <div className="card">
          <h3 style={{ marginBottom: 8 }}>Receipts for this event</h3>
          {expenses.length === 0 ? (
            <p className="muted">No job costs logged. Fixed purchases belong to a budget line instead.</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {expenses.map((e: any) => (
                <li key={e.id}>
                  <Link to={`/expenses?open=${e.id}`}>{e.item}</Link> {usd(e.amount_cents)} <StatusBadge value={e.status} /> {e.receipt_media_id ? <Link to={`/media?open=${e.receipt_media_id}`} className="small">receipt</Link> : <span className="small muted">no receipt</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <details className="card" style={{ marginTop: 14 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Change history</summary>
        <div style={{ marginTop: 10 }}>
          <History table="bookings" id={b.id} />
        </div>
      </details>

      {dialog === 'edit' && <RecordDrawer table="bookings" record={b} fields={editFields} title={`Edit ${b.customer_name}`} onClose={() => setDialog(null)} canArchive />}
      {dialog === 'delivery' && <RecordDrawer table="bookings" record={b} fields={DELIVERY_FIELDS} title="Delivery checklist" onClose={() => setDialog(null)} canArchive={false} />}
      {dialog === 'close' && <RecordDrawer table="bookings" record={b} fields={CLOSE_FIELDS} title="Close-out details" onClose={() => setDialog(null)} canArchive={false} />}
      {dialog === 'quote' && <QuoteBuilder booking={b} onClose={() => setDialog(null)} />}
      {dialog === 'payment' && <PaymentForm booking={b} money={money} payments={payments} onClose={() => setDialog(null)} />}
      {dialog === 'link' && <DeliveryLinkDialog booking={b} media={media} onClose={() => setDialog(null)} />}
      {dialog === 'upload' && <UploadDialog preset={{ booking_id: b.id, category: 'Proof', product: b.package_id }} onClose={() => setDialog(null)} />}
      {dialog === 'expense' && <RecordDrawer table="expenses" record={null} fields={expenseFields(members.map((m) => m.display_name))} title="Add job cost" defaults={{ booking_id: b.id, expense_date: todayNY(), status: 'Paid' }} onClose={() => setDialog(null)} />}
      {dialog === 'confirm' && (
        <Confirm
          title="Confirm this booking?"
          body={<p>This reserves the crew for {fmtDate(b.event_date)} and the {b.package_id === 'Duo' ? 'magazine and audio kits' : PACKAGE_LABEL[b.package_id]?.toLowerCase() + ' kit'}, including setup, travel and pickup. If the other admin confirmed an overlapping booking a moment ago, this will be refused.</p>}
          confirmLabel="Confirm booking"
          onConfirm={async () => {
            await action(`/api/bookings/${b.id}/confirm`, {}, toast, 'Booking confirmed and date reserved');
            setDialog(null);
          }}
          onClose={() => setDialog(null)}
        />
      )}
      {(dialog === 'lost' || dialog === 'cancel') && (
        <Confirm
          title={dialog === 'lost' ? 'Mark as lost?' : 'Cancel this booking?'}
          danger={dialog === 'cancel'}
          body={
            <div className="stack">
              <p>{dialog === 'lost' ? 'Any hold is released. The quote is kept for conversion reporting.' : 'Reserved equipment and crew are released. Payments stay on record; record any approved refund as a Refund payment.'}</p>
              <Field label={dialog === 'lost' ? 'Reason (required)' : 'Cancellation terms and outstanding amounts'} htmlFor="reason">
                <textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} />
              </Field>
            </div>
          }
          confirmLabel={dialog === 'lost' ? 'Mark lost' : 'Cancel booking'}
          onConfirm={async () => {
            if (dialog === 'lost' && !reason.trim()) return toast('Enter a reason.', 'error');
            await quickUpdate('bookings', b, dialog === 'lost' ? { stage: 'Lost', lost_reason: reason } : { stage: 'Canceled', cancel_terms: reason || null }, toast, dialog === 'lost' ? 'Marked lost' : 'Booking canceled');
            setDialog(null);
            setReason('');
          }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
