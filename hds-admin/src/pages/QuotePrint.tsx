import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApi } from '../lib/api';
import { fmtDate, pct, usd } from '../lib/format';
import { ErrorBox, Loading } from '../components/ui';
import { PACKAGE_LABEL, DUO_HELP } from '../lib/app';

/** Client copy of a quote. Shows prices, tax, deposit and dates only — never internal costs or margins. */
export default function QuotePrint() {
  const { id } = useParams();
  const { data: q, error } = useApi<any>(`/api/t/quotes/${id}`);
  const booking = useApi<any>(q?.booking_id ? `/api/t/bookings/${q.booking_id}` : null);
  useEffect(() => {
    document.title = q ? `Quote ${q.id} · HDS Rentals` : 'Quote';
  }, [q]);
  if (error) return <div className="print-page"><ErrorBox error={error} /></div>;
  if (!q) return <Loading />;
  const b = booking.data;
  const pkg = q.inputs.package;
  return (
    <div className="print-page">
      <div className="no-print row" style={{ marginBottom: 20 }}>
        <button className="btn-primary" onClick={() => window.print()}>
          Print or save as PDF
        </button>
        <Link className="btn" to={q.booking_id ? `/bookings/${q.booking_id}` : '/pricing'}>
          Back
        </Link>
        {q.status === 'Draft' && <span className="badge badge-amber">Draft — not yet sent</span>}
      </div>
      <div className="row between" style={{ alignItems: 'flex-start' }}>
        <div>
          <h1 style={{ fontSize: 30 }}>HDS Rentals</h1>
          <div className="muted">Event rentals · North Jersey</div>
        </div>
        <div className="right">
          <div style={{ fontFamily: 'var(--serif)', fontSize: 22 }}>Quote</div>
          <div className="small">
            {q.id} · version {q.version_no}
          </div>
          <div className="small">Date: {fmtDate(q.quote_date)}</div>
          <div className="small">Valid until: {fmtDate(q.expires_on)}</div>
        </div>
      </div>
      <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '24px 0' }} />
      <div className="grid grid-2" style={{ marginBottom: 20 }}>
        <div>
          <div className="small muted">Prepared for</div>
          <div style={{ fontWeight: 600 }}>{q.client_name ?? b?.customer_name ?? '—'}</div>
        </div>
        <div>
          <div className="small muted">Event</div>
          <div>{q.event_date ? fmtDate(q.event_date, { weekday: true }) : 'Date to be confirmed'}</div>
          {b && <div className="small">{[b.venue_name, b.town].filter(Boolean).join(', ')}</div>}
        </div>
      </div>
      <table>
        <tbody>
          <tr>
            <td>
              <strong>{PACKAGE_LABEL[pkg.id] ?? pkg.name}</strong> · {pkg.duration_hours} hours
              <div className="small muted">{q.inclusions ?? pkg.scope}</div>
              {pkg.id === 'Duo' && <div className="small muted">{DUO_HELP}</div>}
              <div className="small muted">Includes local setup and pickup.</div>
            </td>
            <td className="money">{usd(pkg.price_cents)}</td>
          </tr>
          {q.inputs.extras.map((e: any, i: number) => (
            <tr key={i}>
              <td>{e.label}</td>
              <td className="money">{usd(e.cents)}</td>
            </tr>
          ))}
          {q.inputs.discount_cents > 0 && (
            <tr>
              <td>Discount</td>
              <td className="money">−{usd(q.inputs.discount_cents)}</td>
            </tr>
          )}
          <tr>
            <td>Subtotal</td>
            <td className="money">{usd(q.price_cents)}</td>
          </tr>
          <tr>
            <td>Estimated NJ sales tax ({pct(q.inputs.assumptions.tax_rate)})</td>
            <td className="money">{usd(q.tax_cents)}</td>
          </tr>
          <tr>
            <td>
              <strong>Total</strong>
            </td>
            <td className="money">
              <strong>{usd(q.total_cents)}</strong>
            </td>
          </tr>
          <tr>
            <td>Deposit to reserve the date ({pct(q.inputs.assumptions.deposit_rate, 0)})</td>
            <td className="money">{usd(q.deposit_cents)}</td>
          </tr>
          <tr>
            <td>Balance due {q.balance_due_on ? `by ${fmtDate(q.balance_due_on)}` : `${q.inputs.assumptions.balance_due_days} days before the event`}</td>
            <td className="money">{usd(q.balance_cents)}</td>
          </tr>
        </tbody>
      </table>
      <p className="small muted" style={{ marginTop: 20 }}>
        Your date is reserved only after the signed rental terms and the deposit have both been received and the date is confirmed in writing. Sales tax shown is an estimate.
      </p>
    </div>
  );
}
