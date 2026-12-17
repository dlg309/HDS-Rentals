import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../lib/api';
import { downloadCSV, todayNY, usd } from '../lib/format';
import { PageHead } from '../components/Layout';
import { DataTable, useOpenParam } from '../components/DataTable';
import { Badge, ErrorBox, Loading, Progress, StatusBadge } from '../components/ui';
import { RecordDrawer, type FieldDef } from '../components/RecordForm';
import { Icon } from '../components/Icon';

const FIELDS: FieldDef[] = [
  { key: 'name', label: 'Name', type: 'text', required: true },
  { key: 'plan_cents', label: 'Planned amount', type: 'money', required: true, help: 'Replace allowances with full quotes as they arrive.' },
  { key: 'is_equipment', label: 'Counts toward the equipment target', type: 'checkbox' },
  { key: 'source_ids', label: 'Research IDs', type: 'tags', placeholder: 'R10, R32' },
  { key: 'note', label: 'Basis and purchase checks', type: 'textarea', span: true },
];

export default function Budget() {
  const { data, error, reload } = useApi<any>('/api/budget');
  const lines = useApi<any[]>('/api/t/budget_lines');
  const expenses = useApi<any[]>('/api/t/expenses');
  const listings = useApi<any[]>('/api/t/listings');
  const [openId, setOpenId] = useOpenParam();

  const calc = useMemo(() => {
    if (!data) return null;
    const ls = data.lines.filter((l: any) => !l.archived);
    const equipment = ls.filter((l: any) => l.is_equipment).reduce((s: number, l: any) => s + l.cost_cents, 0);
    const fixed = ls.reduce((s: number, l: any) => s + l.cost_cents, 0);
    const paid = ls.reduce((s: number, l: any) => s + l.paid_cents, 0);
    const logged = ls.reduce((s: number, l: any) => s + l.logged_cents, 0);
    return { ls, equipment, fixed, paid, logged, remaining: fixed - paid };
  }, [data]);

  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!data || !calc) return <Loading />;
  const target = data.settings?.equipment_target_cents ?? 150000;
  const jobCosts = (expenses.data ?? []).filter((e) => e.booking_id).reduce((s, e) => s + e.amount_cents, 0);
  const quotesFor = (id: string) => data.quotes.filter((q: any) => q.budget_id === id);
  const bestQuote = (id: string) => {
    const w = quotesFor(id).filter((q: any) => q.price_type === 'Written quote' && ['Received', 'Accepted'].includes(q.status));
    const acc = w.find((q: any) => q.status === 'Accepted');
    return acc ?? w.sort((a: any, b: any) => a.price_cents + (a.delivery_cents ?? 0) - (b.price_cents + (b.delivery_cents ?? 0)))[0];
  };
  const open = openId ? lines.data?.find((l) => l.id === openId) : null;

  return (
    <>
      <PageHead
        title="Budget"
        intro="Each fixed line costs the greater of its plan and the bills logged against it. Only paid bills reduce the money still to fund. Accepted supplier quotes are commitments, not spending."
        actions={
          <button
            className="btn-sm"
            onClick={() =>
              downloadCSV(
                `hds-budget-${todayNY()}.csv`,
                calc.ls,
                [
                  { key: 'id', label: 'Budget ID' },
                  { key: 'name', label: 'Item' },
                  { key: 'plan', label: 'Plan (USD)', format: (r) => r.plan_cents / 100 },
                  { key: 'logged', label: 'Logged (USD)', format: (r) => r.logged_cents / 100 },
                  { key: 'paid', label: 'Paid (USD)', format: (r) => r.paid_cents / 100 },
                  { key: 'cost', label: 'Cost used (USD)', format: (r) => r.cost_cents / 100 },
                  { key: 'note', label: 'Basis' },
                ],
              )
            }
          >
            <Icon name="download" size={15} /> CSV
          </button>
        }
      />
      <div className="grid grid-2">
        <div className="card">
          <div className="card-head">
            <h3>Original equipment target</h3>
            <Badge tone={calc.equipment > target ? 'red' : 'green'}>{calc.equipment > target ? 'Over target' : 'Within target'}</Badge>
          </div>
          <div className="row between">
            <span>Expected equipment and delivery</span>
            <strong className="num">{usd(calc.equipment)}</strong>
          </div>
          <div className="row between muted">
            <span>Target</span>
            <span className="num">{usd(target)}</span>
          </div>
          <Progress value={calc.equipment} max={target} tone={calc.equipment > target ? 'amber' : undefined} label="Equipment against target" />
          <p className="small muted" style={{ marginTop: 8 }}>
            Gear only: display, phone, stand, tripod, lights and spares, freight and purchase tax. Get delivered quotes to replace the allowances.
          </p>
        </div>
        <div className="card">
          <div className="card-head">
            <h3>Full first-year fixed budget</h3>
          </div>
          <table className="data" style={{ fontSize: 14 }}>
            <tbody>
              <tr>
                <td>First-year fixed costs</td>
                <td className="money">
                  <strong>{usd(calc.fixed)}</strong>
                </td>
              </tr>
              <tr>
                <td>Bills logged against fixed lines</td>
                <td className="money">{usd(calc.logged)}</td>
              </tr>
              <tr>
                <td>Paid so far</td>
                <td className="money">{usd(calc.paid)}</td>
              </tr>
              <tr>
                <td>
                  <strong>Still to fund</strong>
                </td>
                <td className="money">
                  <strong>{usd(calc.remaining)}</strong>
                </td>
              </tr>
              <tr>
                <td className="muted">Job costs (kept separate)</td>
                <td className="money muted">
                  <Link to="/expenses?">{usd(jobCosts)}</Link>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="section-title">
        <h2>By Budget ID</h2>
      </div>
      <DataTable<any>
        caption="Budget lines"
        rows={calc.ls}
        onRowClick={(r) => setOpenId(r.id)}
        expand={(r) => {
          const qs = quotesFor(r.id);
          const ex = (expenses.data ?? []).filter((e) => e.budget_id === r.id && !e.booking_id);
          const lst = (listings.data ?? []).filter((l) => l.budget_id === r.id);
          return (
            <div className="grid grid-3 small">
              <div>
                <strong>Listings and quotes</strong>
                {lst.length === 0 && <p className="muted">No listings linked.</p>}
                <ul style={{ paddingLeft: 16, margin: '4px 0' }}>
                  {lst.map((l) => (
                    <li key={l.id}>
                      <Link to={`/listings?open=${l.id}`}>
                        {l.id} {l.name}
                      </Link>{' '}
                      · {l.offer}
                    </li>
                  ))}
                </ul>
                {qs
                  .filter((q: any) => q.price_type === 'Written quote')
                  .map((q: any) => (
                    <div key={q.id}>
                      Written quote {q.listing_name}: {usd(q.price_cents)} + {q.delivery_cents === null ? 'delivery unknown' : usd(q.delivery_cents) + ' delivery'} <StatusBadge value={q.status} />
                    </div>
                  ))}
              </div>
              <div>
                <strong>Bills</strong>
                {ex.length === 0 && <p className="muted">No bills logged.</p>}
                <ul style={{ paddingLeft: 16, margin: '4px 0' }}>
                  {ex.map((e) => (
                    <li key={e.id}>
                      <Link to={`/expenses?open=${e.id}`}>{e.item}</Link> {usd(e.amount_cents)} <StatusBadge value={e.status} />
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <strong>Basis</strong>
                <p>{r.note}</p>
                {r.source_ids?.length > 0 && (
                  <div className="chips">
                    {r.source_ids.map((s: string) => (
                      <Link key={s} className="chip" to={`/research?open=${s}`} style={{ textDecoration: 'none' }}>
                        {s}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        }}
        columns={[
          { key: 'id', label: 'ID', render: (r) => <strong>{r.id}</strong> },
          { key: 'name', label: 'Item', primary: true },
          { key: 'plan_cents', label: 'Plan', money: true, render: (r) => usd(r.plan_cents) },
          {
            key: 'quote',
            label: 'Best supplier quote',
            money: true,
            render: (r) => {
              const q = bestQuote(r.id);
              return q ? (
                <span title={q.delivery_cents === null ? 'Delivery not quoted' : ''}>
                  {usd(q.price_cents + (q.delivery_cents ?? 0))}
                  {q.delivery_cents === null && '*'} {q.status === 'Accepted' && <Badge tone="green">Accepted</Badge>}
                </span>
              ) : (
                <span className="muted">None yet</span>
              );
            },
          },
          { key: 'logged_cents', label: 'Bills logged', money: true, render: (r) => usd(r.logged_cents) },
          { key: 'paid_cents', label: 'Paid', money: true, render: (r) => usd(r.paid_cents) },
          { key: 'cost_cents', label: 'Cost used', money: true, render: (r) => <strong>{usd(r.cost_cents)}</strong> },
          { key: 'rem', label: 'Left to fund', money: true, render: (r) => usd(r.cost_cents - r.paid_cents) },
        ]}
        footer={
          <tr>
            <td></td>
            <td colSpan={2}>Total</td>
            <td className="money">{usd(calc.ls.reduce((s: number, l: any) => s + l.plan_cents, 0))}</td>
            <td></td>
            <td className="money">{usd(calc.logged)}</td>
            <td className="money">{usd(calc.paid)}</td>
            <td className="money">{usd(calc.fixed)}</td>
            <td className="money">{usd(calc.remaining)}</td>
          </tr>
        }
      />
      <p className="small muted" style={{ marginTop: 6 }}>
        * Delivery not included in the quote yet, so the delivered cost is unknown.
      </p>
      {open && (
        <RecordDrawer table="budget_lines" record={open} fields={FIELDS} title={`${open.id} · ${open.name}`} onClose={() => setOpenId(null)} />
      )}
    </>
  );
}
