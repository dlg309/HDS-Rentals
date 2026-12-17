import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useApi } from '../lib/api';
import { useApp, PACKAGE_LABEL, STAGES, DUO_HELP } from '../lib/app';
import { addDays, downloadCSV, fmtDate, fmtTime, relDays, todayNY, usd } from '../lib/format';
import { PageHead } from '../components/Layout';
import { DataTable } from '../components/DataTable';
import { Empty, ErrorBox, Loading, Segmented, StatusBadge } from '../components/ui';
import { RecordDrawer, type FieldDef } from '../components/RecordForm';
import { Icon } from '../components/Icon';

export const PACKAGE_OPTIONS = Object.entries(PACKAGE_LABEL).map(([value, label]) => ({ value, label }));

export const BOOKING_FIELDS: FieldDef[] = [
  { key: 'customer_name', label: 'Customer or lead', type: 'text', required: true, placeholder: 'Name or lead ID' },
  { key: 'contact', label: 'Contact method', type: 'text', placeholder: 'Phone, email or Instagram' },
  { key: 'source', label: 'Where they found us', type: 'text', placeholder: 'Referral, venue, Instagram…' },
  { key: 'owner_id', label: 'Admin in charge', type: 'member' },
  { key: 'sec1', label: 'Event', type: 'section' },
  { key: 'event_date', label: 'Requested date', type: 'date', help: 'Local New York date.' },
  { key: 'package_id', label: 'Package', type: 'select', options: PACKAGE_OPTIONS, help: DUO_HELP },
  { key: 'partner_id', label: 'Venue (from Partners)', type: 'ref', ref: { table: 'partners', label: (r) => `${r.name}${r.town ? ' · ' + r.town : ''}` } },
  { key: 'venue_name', label: 'Venue name or address', type: 'text' },
  { key: 'town', label: 'Town', type: 'text' },
  { key: 'guest_count', label: 'Guests (estimate)', type: 'number' },
  { key: 'theme', label: 'Theme or occasion', type: 'text', placeholder: 'Wedding, sweet 16…' },
  { key: 'sec2', label: 'Access times (venue local time)', type: 'section' },
  { key: 'setup_time', label: 'Setup starts', type: 'time' },
  { key: 'start_time', label: 'Event starts', type: 'time' },
  { key: 'end_time', label: 'Event ends', type: 'time' },
  { key: 'pickup_time', label: 'Pickup by', type: 'time', help: 'If after midnight, the next day is assumed.' },
  { key: 'sec3', label: 'Next step', type: 'section' },
  { key: 'next_action', label: 'Next action', type: 'text', span: true },
  { key: 'followup_date', label: 'Follow up on', type: 'date' },
  { key: 'notes', label: 'Notes', type: 'textarea', span: true },
];

function monthGrid(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const start = new Date(first);
  start.setUTCDate(1 - first.getUTCDay());
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    return d.toISOString().slice(0, 10);
  });
}

function Calendar({ events }: { events: any[] }) {
  const [ym, setYm] = useState(() => {
    const next = events.find((e) => e.event_date >= todayNY());
    return (next?.event_date ?? todayNY()).slice(0, 7);
  });
  const nav = useNavigate();
  const days = monthGrid(ym);
  const today = todayNY();
  const [y, m] = ym.split('-').map(Number);
  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setYm(d.toISOString().slice(0, 7));
  };
  const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const inMonth = events.filter((e) => e.event_date.startsWith(ym));
  return (
    <div className="stack">
      <div className="row between">
        <div className="row">
          <button className="btn-sm" onClick={() => shift(-1)} aria-label="Previous month">
            ‹
          </button>
          <h2 style={{ fontSize: 18, minWidth: 150, textAlign: 'center' }} aria-live="polite">
            {label}
          </h2>
          <button className="btn-sm" onClick={() => shift(1)} aria-label="Next month">
            ›
          </button>
          <button className="btn-sm btn-ghost" onClick={() => setYm(today.slice(0, 7))}>
            Today
          </button>
        </div>
        <div className="row small">
          <span className="cal-event confirmed" style={{ width: 'auto' }}>Confirmed</span>
          <span className="cal-event hold" style={{ width: 'auto' }}>Held</span>
          <span className="cal-event" style={{ width: 'auto' }}>Requested</span>
        </div>
      </div>
      <div className="cal" role="grid" aria-label={label}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <div className="cal-dow" key={d} role="columnheader">
            {d}
          </div>
        ))}
        {days.map((d) => {
          const evs = events.filter((e) => e.event_date === d);
          return (
            <div key={d} className={`cal-day ${d.slice(0, 7) !== ym ? 'out' : ''} ${d === today ? 'today' : ''}`} role="gridcell" aria-label={fmtDate(d, { weekday: true })}>
              <span className="cal-num">{Number(d.slice(8))}</span>
              {evs.map((e) => (
                <button
                  key={e.id}
                  className={`cal-event ${e.reserved?.includes('confirmed') ? 'confirmed' : e.reserved?.includes('hold') ? 'hold' : ''} ${['Lost', 'Canceled'].includes(e.stage) ? 'off' : ''}`}
                  onClick={() => nav(`/bookings/${e.id}`)}
                  title={`${e.customer_name} · ${e.stage}`}
                >
                  {e.customer_name}
                </button>
              ))}
            </div>
          );
        })}
      </div>
      <div>
        <h3 style={{ marginBottom: 6 }}>This month</h3>
        {inMonth.length === 0 ? (
          <p className="muted">No requested or booked dates this month.</p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {inMonth.map((e) => (
              <li key={e.id}>
                <Link to={`/bookings/${e.id}`}>{e.customer_name}</Link> · {fmtDate(e.event_date, { weekday: true })} · {fmtTime(e.setup_time)}–{fmtTime(e.pickup_time)} · <StatusBadge value={e.stage} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function Bookings() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'calendar' ? 'calendar' : 'list';
  const [stage, setStage] = useState<string>(params.get('stage') ?? 'open');
  const [q, setQ] = useState('');
  const [archived, setArchived] = useState(false);
  const list = useApi<any[]>(`/api/t/bookings${archived ? '?archived=1' : ''}`);
  const money = useApi<any[]>('/api/t/booking_money');
  const cal = useApi<any[]>('/api/calendar');
  const { memberName } = useApp();
  const nav = useNavigate();
  const creating = params.get('new') === '1';
  const dueOnly = params.get('due') === '1';
  const moneyOnly = params.get('money') === '1';

  const moneyBy = useMemo(() => Object.fromEntries((money.data ?? []).map((m) => [m.booking_id, m])), [money.data]);
  const rows = useMemo(() => {
    let r = list.data ?? [];
    if (stage === 'open') r = r.filter((b) => ['Inquiry', 'Quoted', 'Interested', 'Confirmed'].includes(b.stage));
    else if (stage !== 'all') r = r.filter((b) => b.stage === stage);
    if (q) {
      const t = q.toLowerCase();
      r = r.filter((b) => [b.id, b.customer_name, b.venue_name, b.town, b.contact, b.notes].join(' ').toLowerCase().includes(t));
    }
    if (dueOnly) r = r.filter((b) => moneyBy[b.id]?.total_cents && moneyBy[b.id].total_cents > moneyBy[b.id].received_cents - moneyBy[b.id].refunded_cents);
    if (moneyOnly) r = r.filter((b) => moneyBy[b.id]?.received_cents > 0);
    return r;
  }, [list.data, stage, q, dueOnly, moneyOnly, moneyBy]);

  if (list.error) return <ErrorBox error={list.error} retry={list.reload} />;

  return (
    <>
      <PageHead
        title="Bookings"
        intro="Inquiry → Quoted → Interested → Confirmed → Completed. A date is only reserved after signed terms, a cleared deposit and an availability check. One event per day for the shared crew."
        actions={
          <>
            <Segmented
              label="View"
              value={view}
              onChange={(v) => setParams(v === 'calendar' ? { view: 'calendar' } : {})}
              items={[
                { value: 'list', label: 'List' },
                { value: 'calendar', label: 'Calendar' },
              ]}
            />
            <button className="btn-primary" onClick={() => setParams({ new: '1' })}>
              <Icon name="plus" size={16} /> Add inquiry
            </button>
          </>
        }
      />
      {view === 'calendar' ? (
        cal.data ? (
          <Calendar events={cal.data} />
        ) : (
          <Loading />
        )
      ) : (
        <>
          <div className="toolbar">
            <input type="search" placeholder="Search customer, venue, town, ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search bookings" />
            <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage">
              <option value="open">Open (not finished)</option>
              <option value="all">All stages</option>
              {STAGES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
            <label className="row small">
              <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archived
            </label>
            {(dueOnly || moneyOnly) && (
              <button className="btn-sm" onClick={() => setParams({})}>
                Clear money filter
              </button>
            )}
            <span className="spacer" />
            <button
              className="btn-sm"
              disabled={!rows.length}
              onClick={() =>
                downloadCSV(`hds-bookings-${todayNY()}.csv`, rows, [
                  { key: 'id', label: 'ID' },
                  { key: 'customer_name', label: 'Customer' },
                  { key: 'event_date', label: 'Event date' },
                  { key: 'venue_name', label: 'Venue' },
                  { key: 'town', label: 'Town' },
                  { key: 'package_id', label: 'Package' },
                  { key: 'stage', label: 'Stage' },
                  { key: 'total', label: 'Total (USD)', format: (r) => (moneyBy[r.id]?.total_cents ?? null) && moneyBy[r.id].total_cents / 100 },
                  { key: 'received', label: 'Received (USD)', format: (r) => (moneyBy[r.id]?.received_cents ?? 0) / 100 },
                  { key: 'followup_date', label: 'Follow-up' },
                  { key: 'next_action', label: 'Next action' },
                ])
              }
            >
              <Icon name="download" size={15} /> CSV
            </button>
          </div>
          {!list.data ? (
            <Loading />
          ) : rows.length === 0 ? (
            <div className="card">
              <Empty
                title={list.data.length === 0 ? 'No bookings yet' : 'Nothing matches these filters'}
                actions={
                  <>
                    <button className="btn-primary" onClick={() => setParams({ new: '1' })}>
                      Add the first inquiry
                    </button>
                    <Link className="btn" to="/pilot">
                      Demand test
                    </Link>
                  </>
                }
              >
                {list.data.length === 0 ? 'Add an inquiry when someone asks about a date. It starts without a hold, so nothing is reserved yet.' : 'Try another stage or clear the search.'}
              </Empty>
            </div>
          ) : (
            <DataTable
              caption="Bookings"
              rows={rows}
              onRowClick={(r) => nav(`/bookings/${r.id}`)}
              columns={[
                { key: 'customer_name', label: 'Customer', primary: true, render: (r) => <Link to={`/bookings/${r.id}`}>{r.customer_name}</Link> },
                { key: 'event_date', label: 'Date', render: (r) => (r.event_date ? `${fmtDate(r.event_date, { weekday: true })}` : <span className="muted">Not set</span>) },
                { key: 'package_id', label: 'Package', render: (r) => r.package_id ?? '—' },
                { key: 'venue', label: 'Venue', hideSm: true, render: (r) => r.venue_name || r.town || '—' },
                { key: 'stage', label: 'Stage', render: (r) => <StatusBadge value={r.stage} /> },
                { key: 'total', label: 'Total', money: true, render: (r) => usd(moneyBy[r.id]?.total_cents) },
                { key: 'due', label: 'Still due', money: true, render: (r) => (moneyBy[r.id]?.total_cents ? usd(moneyBy[r.id].total_cents - moneyBy[r.id].received_cents + moneyBy[r.id].refunded_cents) : '—') },
                {
                  key: 'followup_date',
                  label: 'Follow-up',
                  hideSm: true,
                  render: (r) => (r.followup_date ? <span className={r.followup_date <= todayNY() ? 'badge badge-amber' : ''}>{relDays(r.followup_date)}</span> : '—'),
                },
                { key: 'owner', label: 'Owner', hideSm: true, render: (r) => memberName(r.owner_id) },
              ]}
            />
          )}
        </>
      )}
      {creating && (
        <RecordDrawer
          table="bookings"
          record={null}
          fields={BOOKING_FIELDS}
          title="Add inquiry"
          sub="Captures the request. Nothing is reserved until the booking is confirmed."
          defaults={{ stage: 'Inquiry', followup_date: addDays(todayNY(), 1) }}
          onClose={() => setParams({})}
          onSaved={(row) => nav(`/bookings/${row.id}`)}
        />
      )}
    </>
  );
}
