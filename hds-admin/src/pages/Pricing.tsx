import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { DEMO } from '../lib/demo';
import { useApi } from '../lib/api';
import { DUO_HELP, PACKAGE_LABEL } from '../lib/app';
import { balanceDueOn, eventEconomics, forecast, invoice, paybackBookings, type PackageInputs } from '../../shared/calc';
import { fmtDate, pct, todayNY, usd } from '../lib/format';
import { PageHead } from '../components/Layout';
import { Badge, ErrorBox, Field, Loading, MoneyInput, StatusBadge, useToast } from '../components/ui';
import { RecordDrawer, action, type FieldDef } from '../components/RecordForm';
import { useForecastInputs } from './Overview';
import { Icon } from '../components/Icon';

const SETTINGS_FIELDS: FieldDef[] = [
  { key: 'tax_rate', label: 'Sales tax rate (estimate)', type: 'percent', required: true, help: 'NJ standard rate. Assumes the whole rental is taxable — confirm with a tax professional.' },
  { key: 'deposit_rate', label: 'Deposit', type: 'percent', required: true, help: 'Share of the tax-inclusive invoice.' },
  { key: 'balance_due_days', label: 'Balance due (days before event)', type: 'number', required: true },
  { key: 'card_rate', label: 'Card processing rate', type: 'percent', required: true },
  { key: 'per_charge_cents', label: 'Per-payment processing fee', type: 'money', required: true },
  { key: 'charges', label: 'Payments per booking', type: 'number', required: true },
  { key: 'hour_rate_cents', label: 'Value of one person-hour', type: 'money', required: true, help: 'Values owner time. Not cash paid out.' },
  { key: 'mileage_rate_cents', label: 'Mileage rate (per mile)', type: 'money', help: 'IRS business rate is a reference (R50).' },
  { key: 'travel_buffer_minutes', label: 'Travel buffer around setup and pickup (minutes)', type: 'number' },
  { key: 'equipment_target_cents', label: 'Original equipment target', type: 'money' },
  { key: 'default_hold_days', label: 'Default hold length (days)', type: 'number' },
  { key: 'quote_valid_days', label: 'Quotes valid for (days)', type: 'number' },
];

const PACKAGE_FIELDS: FieldDef[] = [
  { key: 'name', label: 'Name', type: 'text', required: true, span: true },
  { key: 'price_cents', label: 'Rental price (pre-tax)', type: 'money', required: true },
  { key: 'duration_hours', label: 'Hours included', type: 'number' },
  { key: 'travel_cents', label: 'Travel and parking', type: 'money', help: 'Two round trips, tolls, parking, wear. Blank means unknown.' },
  { key: 'materials_cents', label: 'Supplies (cover, prints, tape)', type: 'money' },
  { key: 'repairs_cents', label: 'Repair allowance', type: 'money' },
  { key: 'acquisition_cents', label: 'Marketing per booking', type: 'money' },
  { key: 'person_hours', label: 'Combined person-hours', type: 'number', help: 'Two admins at three hours each = 6.' },
  { key: 'planned_events', label: 'Forecast events per year', type: 'number' },
  { key: 'scope', label: 'What is included', type: 'textarea', span: true },
];

function QuoteBuilder({ packages, settings }: { packages: any[]; settings: any }) {
  const toast = useToast();
  const nav = useNavigate();
  const [pkg, setPkg] = useState('Duo');
  const [client, setClient] = useState('');
  const [date, setDate] = useState('');
  const [booking, setBooking] = useState('');
  const [extras, setExtras] = useState<{ label: string; cents: number | null }[]>([]);
  const [discount, setDiscount] = useState<number | null>(null);
  const bookings = useApi<any[]>('/api/t/bookings');
  const p = packages.find((x) => x.id === pkg);
  const price = (p?.price_cents ?? 0) + extras.reduce((s, e) => s + (e.cents ?? 0), 0) - (discount ?? 0);
  const inv = invoice(price, settings);
  return (
    <div className="card" id="quote-builder">
      <div className="card-head">
        <h3>Quote builder</h3>
        <span className="small muted">Saves a dated quote that never changes when defaults change</span>
      </div>
      <div className="grid grid-2">
        <div className="form-grid">
          <Field label="Package" htmlFor="qb-p" help={pkg === 'Duo' ? DUO_HELP : undefined}>
            <select id="qb-p" value={pkg} onChange={(e) => setPkg(e.target.value)}>
              {packages.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Link to booking (optional)" htmlFor="qb-b">
            <select id="qb-b" value={booking} onChange={(e) => setBooking(e.target.value)}>
              <option value="">— None (test or walk-in quote) —</option>
              {(bookings.data ?? []).filter((b) => !['Completed', 'Lost', 'Canceled'].includes(b.stage)).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.customer_name} · {b.event_date ?? 'no date'}
                </option>
              ))}
            </select>
          </Field>
          {!booking && (
            <>
              <Field label="Client name" htmlFor="qb-c">
                <input id="qb-c" value={client} onChange={(e) => setClient(e.target.value)} />
              </Field>
              <Field label="Event date" htmlFor="qb-d">
                <input id="qb-d" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
            </>
          )}
          <div className="span-2">
            <label>Extras</label>
            {extras.map((e, i) => (
              <div className="row" key={i} style={{ marginTop: 6 }}>
                <input aria-label="Extra description" style={{ flex: 2 }} value={e.label} placeholder="Stairs, extra miles, late pickup" onChange={(ev) => setExtras((x) => x.map((y, j) => (j === i ? { ...y, label: ev.target.value } : y)))} />
                <div style={{ flex: 1 }}>
                  <MoneyInput ariaLabel="Extra amount" value={e.cents} onChange={(c) => setExtras((x) => x.map((y, j) => (j === i ? { ...y, cents: c } : y)))} />
                </div>
                <button className="btn-ghost" aria-label="Remove" onClick={() => setExtras((x) => x.filter((_, j) => j !== i))}>
                  <Icon name="close" size={16} />
                </button>
              </div>
            ))}
            <button className="btn-sm" style={{ marginTop: 6 }} onClick={() => setExtras((x) => [...x, { label: '', cents: null }])}>
              Add extra
            </button>
          </div>
          <Field label="Discount" htmlFor="qb-disc">
            <MoneyInput id="qb-disc" value={discount} onChange={setDiscount} />
          </Field>
        </div>
        <div>
          <table className="data">
            <tbody>
              <tr>
                <td>Pre-tax price</td>
                <td className="money">{usd(price)}</td>
              </tr>
              <tr>
                <td>Estimated sales tax ({pct(settings.tax_rate)})</td>
                <td className="money">{usd(inv.tax_cents)}</td>
              </tr>
              <tr>
                <td>
                  <strong>Total</strong>
                </td>
                <td className="money">
                  <strong>{usd(inv.total_cents)}</strong>
                </td>
              </tr>
              <tr>
                <td>Deposit ({pct(settings.deposit_rate, 0)}) to reserve</td>
                <td className="money">{usd(inv.deposit_cents)}</td>
              </tr>
              <tr>
                <td>Balance {date ? `due ${fmtDate(balanceDueOn(date, settings.balance_due_days))}` : `due ${settings.balance_due_days} days before`}</td>
                <td className="money">{usd(inv.balance_cents)}</td>
              </tr>
              <tr className="muted">
                <td>Internal: estimated processing fees</td>
                <td className="money">{usd(inv.fees_est_cents)}</td>
              </tr>
            </tbody>
          </table>
          <button
            className="btn-primary"
            style={{ marginTop: 12 }}
            disabled={price < 0}
            onClick={async () => {
              const r: any = await action(
                '/api/quotes',
                { package_id: pkg, booking_id: booking || null, client_name: booking ? undefined : client || null, event_date: booking ? undefined : date || null, extras: extras.filter((e) => e.label && e.cents !== null), discount_cents: discount ?? 0 },
                toast,
                'Quote saved',
              );
              if (r) {
                if (DEMO) nav(`/quotes/${r.id}/print`);
                else window.open(`/quotes/${r.id}/print`, '_blank', 'noopener');
              }
            }}
          >
            Save dated quote
          </button>
          <p className="small muted" style={{ marginTop: 6 }}>
            Opens a printable client copy without internal costs.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function Pricing() {
  const fc = useForecastInputs();
  const scen = useApi<any[]>('/api/t/scenarios');
  const quotes = useApi<any[]>('/api/t/quotes');
  const [params] = useSearchParams();
  const [editPkg, setEditPkg] = useState<any | null>(null);
  const [editSettings, setEditSettings] = useState(false);
  const [custom, setCustom] = useState({ extra: 0, hours: 0, annual: 0, up: 0 });
  const qbRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (params.get('quote') === '1' && fc.ready) setTimeout(() => qbRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  }, [params, fc.ready]);
  if (!fc.ready || !fc.packages || !fc.settings || !fc.totals) return fc.ready === false && scen.error ? <ErrorBox error={scen.error} /> : <Loading />;
  const s = fc.settings as any;
  const pkgs = fc.packages as (PackageInputs & any)[];
  const fixed = fc.totals.fixed_cents;
  const econ = pkgs.map((p) => ({ p, e: eventEconomics(p, s), inv: p.price_cents !== null ? invoice(p.price_cents, s) : null }));
  const base = forecast(pkgs, s, fixed);
  const customResult = forecast(pkgs, s, fixed, custom);
  const rowsDef: { label: string; get: (x: (typeof econ)[number]) => React.ReactNode; strong?: boolean; muted?: boolean }[] = [
    { label: 'Rental price (pre-tax)', get: (x) => usd(x.p.price_cents, { blank: 'Missing' }), strong: true },
    { label: 'Estimated sales tax', get: (x) => usd(x.inv?.tax_cents) },
    { label: 'Total invoice', get: (x) => usd(x.inv?.total_cents) },
    { label: 'Deposit', get: (x) => usd(x.inv?.deposit_cents) },
    { label: 'Balance after deposit', get: (x) => usd(x.inv?.balance_cents) },
    { label: 'Travel and parking', get: (x) => usd(x.p.travel_cents, { blank: 'Missing' }), muted: true },
    { label: 'Supplies', get: (x) => usd(x.p.materials_cents, { blank: 'Missing' }), muted: true },
    { label: 'Repair allowance', get: (x) => usd(x.p.repairs_cents, { blank: 'Missing' }), muted: true },
    { label: 'Marketing per booking', get: (x) => usd(x.p.acquisition_cents, { blank: 'Missing' }), muted: true },
    { label: 'Estimated processing fees', get: (x) => usd(x.inv?.fees_est_cents), muted: true },
    { label: 'Combined person-hours', get: (x) => x.p.person_hours ?? 'Missing', muted: true },
    { label: `Owner time at ${usd(s.hour_rate_cents)}/hour`, get: (x) => usd(x.e.owner_time_cents), muted: true },
    {
      label: 'Left after owner time',
      strong: true,
      get: (x) =>
        x.e.ok ? (
          <>
            {usd(x.e.after_time_cents)} {x.p.expected_after_cents !== null && x.p.expected_after_cents === x.e.after_time_cents && <span title="Matches the workbook">✓</span>}
          </>
        ) : (
          <span className="badge badge-amber">Missing: {x.e.missing.join(', ')}</span>
        ),
    },
    { label: 'Bookings to recover fixed costs', strong: true, get: (x) => (x.e.ok ? (paybackBookings(fixed, x.e.after_time_cents!) ?? <span className="badge badge-red">No payback at this price</span>) : '—') },
    { label: 'Forecast events per year', get: (x) => x.p.planned_events },
  ];

  return (
    <>
      <PageHead
        title="Pricing & quotes"
        intro={<>Prices are proposed and pre-tax. Change any input to see the effect. Saved quotes keep the numbers they were created with. {DUO_HELP}</>}
        actions={
          <>
            <button onClick={() => setEditSettings(true)}>Edit assumptions</button>
            <button className="btn-primary" onClick={() => qbRef.current?.scrollIntoView({ behavior: 'smooth' })}>
              Create quote
            </button>
          </>
        }
      />
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row small" style={{ gap: 18 }}>
          <span>
            Tax <strong>{pct(s.tax_rate)}</strong> (estimate)
          </span>
          <span>
            Deposit <strong>{pct(s.deposit_rate, 0)}</strong>
          </span>
          <span>
            Balance <strong>{s.balance_due_days} days</strong> before
          </span>
          <span>
            Cards <strong>{pct(s.card_rate, 2)} + {usd(s.per_charge_cents)}</strong> × {s.charges}
          </span>
          <span>
            Person-hour <strong>{usd(s.hour_rate_cents)}</strong>
          </span>
          <span>
            Mileage <strong>{usd(s.mileage_rate_cents)}</strong>/mi
          </span>
          <span>
            Fixed costs <strong>{usd(fixed)}</strong> (<Link to="/budget">budget</Link>)
          </span>
        </div>
      </div>

      <div className="table-wrap">
        <div className="table-scroll">
          <table className="data">
            <caption className="sr-only">Package comparison per event</caption>
            <thead>
              <tr>
                <th>Per event</th>
                {econ.map((x) => (
                  <th key={x.p.id} className="money">
                    {PACKAGE_LABEL[x.p.id] ?? x.p.name}
                    <div>
                      <button className="btn-link small" onClick={() => setEditPkg(x.p)}>
                        Edit
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rowsDef.map((r) => (
                <tr key={r.label}>
                  <td className={r.muted ? 'muted' : ''} style={r.strong ? { fontWeight: 600 } : undefined}>
                    {r.label}
                  </td>
                  {econ.map((x) => (
                    <td key={x.p.id} className="money" style={r.strong ? { fontWeight: 600 } : undefined}>
                      {r.get(x)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="section-title">
        <h2>Scenarios</h2>
        <Badge tone="amber">Forecasts only</Badge>
      </div>
      <div className="card estimate" style={{ marginBottom: 10 }}>
        Base forecast: <strong>{usd(base.revenue_cents)}</strong> pre-tax sales from {base.rows.map((r) => `${r.count} ${r.id}`).join(', ')}. Left after owner time and first-year fixed costs: <strong>{usd(base.surplus_cents)}</strong>.
        {!base.ok && <div className="notice" style={{ marginTop: 6 }}>Missing inputs: {base.missing.join('; ')}</div>}
      </div>
      <div className="table-wrap">
        <table className="data responsive">
          <caption className="sr-only">Eight planning scenarios</caption>
          <thead>
            <tr>
              <th>Scenario</th>
              <th>Changes</th>
              <th className="money">Calculated now</th>
              <th className="money">Workbook value</th>
            </tr>
          </thead>
          <tbody>
            {(scen.data ?? []).map((sc) => {
              const r = forecast(pkgs, s, fixed, sc.changes);
              const match = r.surplus_cents === sc.expected_surplus_cents;
              return (
                <tr key={sc.id}>
                  <td className="primary-cell" data-label="Scenario">
                    {sc.description}
                  </td>
                  <td data-label="Changes" className="small muted">
                    {[
                      sc.changes.hours && `+${sc.changes.hours} combined hours/event`,
                      sc.changes.extra && `+$${sc.changes.extra} supplies per cover event`,
                      sc.changes.annual && `+$${sc.changes.annual}/year fixed`,
                      sc.changes.up && `+$${sc.changes.up} price per cover event`,
                      sc.changes.n && `${sc.changes.n.join(' / ')} Magazine / Audio / Duo`,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'None'}
                  </td>
                  <td data-label="Calculated now" className="money" style={{ color: r.surplus_cents < 0 ? 'var(--red)' : undefined, fontWeight: 600 }}>
                    {usd(r.surplus_cents)}
                  </td>
                  <td data-label="Workbook value" className="money muted">
                    {usd(sc.expected_surplus_cents)} {match ? <span title="Matches">✓</span> : <Badge tone="amber">inputs changed</Badge>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <h3>Try your own scenario</h3>
          <span className="num" style={{ fontWeight: 600, color: customResult.surplus_cents < 0 ? 'var(--red)' : 'var(--green)' }}>
            {usd(customResult.surplus_cents)} left
          </span>
        </div>
        <div className="grid grid-4">
          {(
            [
              ['hours', 'Extra combined hours per event'],
              ['extra', 'Extra supplies per cover event ($)'],
              ['up', 'Price increase per cover event ($)'],
              ['annual', 'Extra yearly fixed cost ($)'],
            ] as const
          ).map(([k, l]) => (
            <Field key={k} label={l} htmlFor={`cs-${k}`}>
              <input id={`cs-${k}`} type="number" value={custom[k]} onChange={(e) => setCustom((c) => ({ ...c, [k]: Number(e.target.value) || 0 }))} />
            </Field>
          ))}
        </div>
      </div>

      <div className="section-title" ref={qbRef}>
        <h2>Quotes</h2>
      </div>
      <QuoteBuilder packages={pkgs} settings={s} />
      <div className="table-wrap" style={{ marginTop: 12 }}>
        <table className="data responsive">
          <caption className="sr-only">Saved quotes</caption>
          <thead>
            <tr>
              <th>Quote</th>
              <th>Client</th>
              <th>Event</th>
              <th className="money">Total</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {(quotes.data ?? []).length === 0 && (
              <tr>
                <td colSpan={6} className="muted">
                  No quotes yet.
                </td>
              </tr>
            )}
            {(quotes.data ?? []).map((q) => (
              <tr key={q.id}>
                <td className="primary-cell" data-label="Quote">
                  {q.id} · v{q.version_no} {q.package_id}
                  <div className="small muted">{fmtDate(q.quote_date)}</div>
                </td>
                <td data-label="Client">{q.booking_id ? <Link to={`/bookings/${q.booking_id}`}>{q.client_name ?? q.booking_id}</Link> : q.client_name ?? '—'}</td>
                <td data-label="Event">{fmtDate(q.event_date)}</td>
                <td data-label="Total" className="money">
                  {usd(q.total_cents)}
                </td>
                <td data-label="Status">
                  <StatusBadge value={q.status} />
                </td>
                <td>
                  <Link className="btn btn-sm" to={`/quotes/${q.id}/print`} target="_blank">
                    <Icon name="print" size={15} /> Print
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted" style={{ marginTop: 6 }}>Today: {fmtDate(todayNY())}. Quotes are valid for {s.quote_valid_days} days.</p>

      {editPkg && <RecordDrawer table="packages" record={editPkg} fields={PACKAGE_FIELDS} title={`Edit ${editPkg.name}`} sub="Changes apply to new quotes only. Accepted quotes keep their numbers." onClose={() => setEditPkg(null)} canArchive={false} />}
      {editSettings && <RecordDrawer table="settings" record={s} fields={SETTINGS_FIELDS} title="Pricing assumptions" sub="Used for new quotes and forecasts. Existing quotes are never recalculated." onClose={() => setEditSettings(false)} canArchive={false} />}
    </>
  );
}
