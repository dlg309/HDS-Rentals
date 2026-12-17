import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, useApi } from '../lib/api';
import { useApp, PACKAGE_LABEL, DUO_HELP } from '../lib/app';
import { fmtDate, fmtDateTime, relDays, usd, todayNY } from '../lib/format';
import { PageHead } from '../components/Layout';
import { Badge, ErrorBox, Loading, Money, Progress, Segmented, StatusBadge, useToast } from '../components/ui';
import { Icon } from '../components/Icon';
import { quickUpdate } from '../components/RecordForm';
import { forecast, budgetTotals, type Assumptions } from '../../shared/calc';

function Figure({ label, value, note, to }: { label: string; value: React.ReactNode; note?: React.ReactNode; to?: string }) {
  const inner = (
    <>
      <div className="figure-label">{label}</div>
      <div className="figure-value">{value}</div>
      {note && <div className="figure-note">{note}</div>}
    </>
  );
  return to ? (
    <Link className="figure" to={to} aria-label={`${label}: open the records`}>
      {inner}
    </Link>
  ) : (
    <div className="figure">{inner}</div>
  );
}

export function useForecastInputs() {
  const pk = useApi<any[]>('/api/t/packages');
  const st = useApi<any>('/api/t/settings/1');
  const bl = useApi<any[]>('/api/t/budget_lines');
  const ex = useApi<any[]>('/api/t/expenses');
  const ready = pk.data && st.data && bl.data && ex.data;
  const totals = ready ? budgetTotals(bl.data!, ex.data!) : null;
  return { packages: pk.data, settings: st.data as Assumptions | null, totals, ready: !!ready };
}

export default function Overview() {
  const { me, memberName, meta } = useApp();
  const { data, error, loading, reload } = useApi<any>('/api/overview');
  const fc = useForecastInputs();
  const [view, setView] = useState<'actual' | 'estimate'>('actual');
  const toast = useToast();
  const nav = useNavigate();
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} retry={reload} />;
  const d = data!;
  const net = d.money.received - d.money.refunded;
  const dueTotal = d.due.reduce((s: number, r: any) => s + (r.total_cents - r.net_cents), 0);
  const pilotTargets = meta.pilot?.prospect_targets ?? { venues: 5, 'DJs or planners': 5, 'prospective hosts': 10 };
  const f = fc.ready && fc.packages && fc.settings && fc.totals ? forecast(fc.packages, fc.settings, fc.totals.fixed_cents) : null;

  return (
    <>
      <PageHead
        title="HDS Rentals"
        intro={
          <>
            Good to see you, {me.display_name}. Today is {fmtDate(todayNY(), { weekday: true })}. Decide what to do today and what still needs checking before buying gear.
          </>
        }
      />

      {d.cutover && d.cutover.source_of_truth !== 'site' && (
        <div className="notice" style={{ marginBottom: 14 }}>
          <Icon name="alert" />
          <div>
            <strong>The workbook is still the live financial record.</strong> Both admins should check this imported copy, then confirm it in Settings. Until then, enter new money in the workbook too.
          </div>
          <Link className="btn btn-sm" to="/settings">
            Review
          </Link>
        </div>
      )}

      <div className="row" style={{ marginBottom: 16 }}>
        <Link className="btn btn-primary" to="/bookings?new=1">
          <Icon name="plus" size={16} /> Add inquiry
        </Link>
        <Link className="btn" to="/expenses?new=1">
          Log expense
        </Link>
        <Link className="btn" to="/listings?new=1">
          Save listing
        </Link>
        <Link className="btn" to="/media?new=1">
          Upload media
        </Link>
      </div>

      <div className="grid grid-2">
        <section className="card" aria-labelledby="next-event">
          <div className="card-head">
            <h3 id="next-event">Next event</h3>
            <Link to="/bookings?view=calendar" className="small">
              Calendar
            </Link>
          </div>
          {d.nextEvent ? (
            <div>
              <Link to={`/bookings/${d.nextEvent.id}`} className="row-title" style={{ fontSize: 16, fontWeight: 600 }}>
                {d.nextEvent.customer_name}
              </Link>
              <div className="muted">
                {fmtDate(d.nextEvent.event_date, { weekday: true })} ({relDays(d.nextEvent.event_date)}) · {PACKAGE_LABEL[d.nextEvent.package_id] ?? 'Package not chosen'} · {d.nextEvent.venue_name || d.nextEvent.town || 'Venue not set'}
              </div>
              <div style={{ marginTop: 6 }}>
                <StatusBadge value={d.nextEvent.stage} />
              </div>
            </div>
          ) : (
            <div>
              <p style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>No bookings yet</p>
              <p className="muted">
                Your first step is the demand test: contact venues, planners and hosts, then record written price acceptances. When someone asks about a date, add it as an inquiry.
              </p>
              <div className="row">
                <Link className="btn btn-sm btn-primary" to="/pilot">
                  Open the demand test
                </Link>
                <Link className="btn btn-sm" to="/bookings?new=1">
                  Add inquiry
                </Link>
              </div>
            </div>
          )}
        </section>

        <section className={`card ${d.nextTask?.status === 'Blocked' ? 'attention' : ''}`} aria-labelledby="next-task">
          <div className="card-head">
            <h3 id="next-task">Next launch task</h3>
            <Link to="/launch" className="small">
              All {d.tasks.total} tasks
            </Link>
          </div>
          {d.nextTask ? (
            <div>
              <Link to={`/launch?open=${d.nextTask.id}`} style={{ fontWeight: 600, fontSize: 16 }}>
                {d.nextTask.id} · {d.nextTask.task}
              </Link>
              <div className="muted">
                {d.nextTask.when_label} · Owner: {memberName(d.nextTask.owner_id)} · {d.nextTask.due_date ? `Due ${fmtDate(d.nextTask.due_date)}` : 'No due date'}
              </div>
              {d.nextTask.blocker && <div className="notice" style={{ marginTop: 8 }}>Blocked: {d.nextTask.blocker}</div>}
              <div className="row" style={{ marginTop: 10 }}>
                {!d.nextTask.owner_id && (
                  <button
                    className="btn-sm"
                    onClick={async () => {
                      const t = await api(`/api/t/tasks/${d.nextTask.id}`);
                      await quickUpdate('tasks', t, { owner_id: me.id, status: t.status === 'Not started' ? 'In progress' : t.status }, toast, 'Assigned to you');
                    }}
                  >
                    Take it
                  </button>
                )}
                <button className="btn-sm" onClick={() => nav(`/launch?open=${d.nextTask.id}`)}>
                  Open task
                </button>
              </div>
            </div>
          ) : (
            <p className="muted">All launch tasks are done.</p>
          )}
          <div style={{ marginTop: 12 }}>
            <div className="row between small muted">
              <span>
                {d.tasks.done} of {d.tasks.total} done
                {d.tasks.blocked > 0 && <> · {d.tasks.blocked} blocked</>}
                {d.tasks.overdue > 0 && <> · {d.tasks.overdue} overdue</>}
              </span>
            </div>
            <Progress value={d.tasks.done} max={d.tasks.total} label="Launch progress" />
          </div>
        </section>

        <section className={`card ${d.followups.length ? 'attention' : ''}`} aria-labelledby="followups">
          <div className="card-head">
            <h3 id="followups">Follow-ups due</h3>
            <span className="badge">{d.followups.length}</span>
          </div>
          {d.followups.length === 0 ? (
            <p className="muted">Nothing due today. Set a follow-up date on an inquiry or partner and it shows up here.</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {d.followups.slice(0, 6).map((x: any) => (
                <li key={x.type + x.id}>
                  <Link to={x.type === 'bookings' ? `/bookings/${x.id}` : `/partners?open=${x.id}`}>{x.name}</Link>{' '}
                  <span className="muted small">
                    · {relDays(x.due)}
                    {x.next_action ? ` · ${x.next_action}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={`card ${d.unpaid.length ? 'attention' : ''}`} aria-labelledby="unpaid">
          <div className="card-head">
            <h3 id="unpaid">Unpaid bills</h3>
            <Link to="/expenses?status=Pending" className="small">
              Open
            </Link>
          </div>
          {d.unpaid.length === 0 ? (
            <p className="muted">No pending bills.</p>
          ) : (
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {d.unpaid.map((e: any) => (
                <li key={e.id}>
                  <Link to={`/expenses?open=${e.id}`}>{e.item}</Link> <span className="muted small">· {e.vendor ?? 'No vendor'} · {e.budget_id ?? e.booking_id ?? 'Unlinked'}</span>{' '}
                  <strong className="num">{usd(e.amount_cents)}</strong>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="section-title">
        <h2>Money</h2>
        <Segmented
          label="Money view"
          value={view}
          onChange={setView}
          items={[
            { value: 'actual', label: 'Actual' },
            { value: 'estimate', label: 'Estimates' },
          ]}
        />
      </div>
      {view === 'actual' ? (
        <>
          <div className="figures">
            <Figure label="Money received (net of refunds)" value={<Money cents={net} />} note={`${d.money.payments} payment records · sales tax included`} to="/bookings?view=list&money=1" />
            <Figure label="Money due from customers" value={<Money cents={dueTotal} />} note={`${d.due.length} booking${d.due.length === 1 ? '' : 's'} with a balance`} to="/bookings?view=list&due=1" />
            <Figure label="Spending logged" value={<Money cents={d.spending.logged} />} note={`${usd(d.spending.paid)} paid · ${usd(d.spending.pending)} pending`} to="/expenses" />
            <Figure label="Reimbursements owed" value={<Money cents={d.spending.reimbursements_owed} />} note="Owed to an admin who paid personally" to="/expenses?reimb=Owed" />
          </div>
          <p className="small muted" style={{ marginTop: 6 }}>
            Actual figures only: recorded payments and logged bills. Forecasts never mix in here.
          </p>
        </>
      ) : (
        <div className="card estimate">
          <div className="card-head">
            <h3>Forecast — estimates only, not sales</h3>
            <Badge tone="amber">Estimate</Badge>
          </div>
          {f ? (
            <>
              <div className="figures" style={{ background: 'transparent' }}>
                <Figure label="Forecast pre-tax sales" value={<Money cents={f.revenue_cents} />} note={f.rows.map((r) => `${r.count} ${r.id}`).join(' · ')} to="/pricing" />
                <Figure label="Left after owner time and fixed costs" value={<Money cents={f.surplus_cents} />} note="Owner time valued, not paid out" to="/pricing" />
                <Figure label="First-year fixed costs" value={<Money cents={fc.totals!.fixed_cents} />} note={`${usd(fc.totals!.remaining_cents)} still to fund`} to="/budget" />
              </div>
              <p className="small muted" style={{ marginTop: 8 }}>
                Planning example with no confirmed demand. {DUO_HELP} Change the assumptions in Pricing.
              </p>
            </>
          ) : (
            <p className="muted">Loading forecast inputs…</p>
          )}
        </div>
      )}

      <div className="grid grid-2" style={{ marginTop: 14 }}>
        <section className={`card ${d.conflicts.length ? 'attention' : ''}`} aria-labelledby="schedule">
          <div className="card-head">
            <h3 id="schedule">Schedule</h3>
            <Link to="/bookings?view=calendar" className="small">
              Calendar
            </Link>
          </div>
          {d.conflicts.length === 0 && d.holds.length === 0 && <p className="muted">No schedule conflicts and no temporary holds. One event per day is allowed for the shared crew.</p>}
          {d.conflicts.map((c: any) => (
            <div key={c.id + c.other_id} className="notice" style={{ marginBottom: 6 }}>
              <Icon name="alert" />
              <div>
                <Link to={`/bookings/${c.id}`}>{c.customer_name}</Link> asked for {fmtDate(c.event_date)}, which is already {c.other_status === 'hold' ? 'held' : 'confirmed'} for <Link to={`/bookings/${c.other_id}`}>{c.other_name}</Link>.
              </div>
            </div>
          ))}
          {d.holds.map((h: any) => (
            <div key={h.id} className="small">
              Hold for <Link to={`/bookings/${h.id}`}>{h.customer_name}</Link> releases {fmtDateTime(h.hold_expires_at)}
            </div>
          ))}
        </section>

        <section className="card" aria-labelledby="pilot">
          <div className="card-head">
            <h3 id="pilot">Demand test results</h3>
            <Link to="/pilot" className="small">
              Open
            </Link>
          </div>
          <table className="data" style={{ fontSize: 13 }}>
            <tbody>
              <tr>
                <td>Venue teams contacted</td>
                <td className="money">
                  {d.pilot.venues} / {pilotTargets.venues}
                </td>
              </tr>
              <tr>
                <td>Planners or DJs contacted</td>
                <td className="money">
                  {d.pilot.djs_planners} / {pilotTargets['DJs or planners']}
                </td>
              </tr>
              <tr>
                <td>Potential hosts contacted</td>
                <td className="money">
                  {d.pilot.hosts} / {pilotTargets['prospective hosts']}
                </td>
              </tr>
              <tr>
                <td>
                  <strong>Written price acceptances</strong>
                  <div className="small muted">Goal: 2 from different buyers on different dates</div>
                </td>
                <td className="money">
                  <strong>{d.acceptances.total}</strong> {d.acceptances.goal_met ? <Badge tone="green">Goal met</Badge> : <Badge tone="amber">Not yet</Badge>}
                </td>
              </tr>
              <tr>
                <td>Paid bookings</td>
                <td className="money">{d.bookings.paid}</td>
              </tr>
              <tr>
                <td>Completed jobs</td>
                <td className="money">{d.bookings.completed}</td>
              </tr>
            </tbody>
          </table>
          <p className="small muted" style={{ marginTop: 6 }}>
            Contacts, acceptances, paid bookings and completed jobs are counted separately. Venues saved in the database are not demand.
          </p>
        </section>
      </div>
    </>
  );
}
