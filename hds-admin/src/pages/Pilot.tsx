import { useSearchParams, Link } from 'react-router-dom';
import { useApi } from '../lib/api';
import { useApp, PACKAGE_LABEL } from '../lib/app';
import { fmtDate, usd } from '../lib/format';
import { PageHead } from '../components/Layout';
import { Badge, Empty, ErrorBox, Loading, Progress, StatusBadge, useToast } from '../components/ui';
import { RecordDrawer, type FieldDef } from '../components/RecordForm';
import { DataTable } from '../components/DataTable';
import { useState } from 'react';

const ACCEPT_FIELDS: FieldDef[] = [
  { key: 'buyer_name', label: 'Buyer', type: 'text', required: true, help: 'The person or organization who accepted the rate.' },
  { key: 'partner_id', label: 'Linked partner (optional)', type: 'ref', ref: { table: 'partners', label: (r) => `${r.name} (${r.kind})` } },
  { key: 'event_date', label: 'Their event date', type: 'date', required: true },
  { key: 'package_id', label: 'Package', type: 'select', options: Object.entries(PACKAGE_LABEL).map(([value, label]) => ({ value, label })) },
  { key: 'price_cents', label: 'Accepted pre-tax price', type: 'money', required: true },
  { key: 'accepted_on', label: 'Accepted on', type: 'date', required: true },
  { key: 'evidence', label: 'Written evidence', type: 'textarea', required: true, span: true, help: 'Where the written acceptance lives (email subject, message screenshot in Media). No money is collected during the interest test.' },
  { key: 'notes', label: 'Notes or objections', type: 'textarea', span: true },
];

function CopyBlock({ title, text }: { title: string; text: string }) {
  const toast = useToast();
  if (!text) return null;
  return (
    <div className="card">
      <div className="card-head">
        <h3>{title}</h3>
        <button
          className="btn-sm"
          onClick={async () => {
            await navigator.clipboard?.writeText(text);
            toast('Copied. Send it yourself — this site never contacts anyone.');
          }}
        >
          Copy
        </button>
      </div>
      <p style={{ whiteSpace: 'pre-wrap' }}>{text}</p>
    </div>
  );
}

export default function Pilot() {
  const { meta } = useApp();
  const ov = useApi<any>('/api/overview');
  const acc = useApi<any[]>('/api/t/acceptances');
  const partners = useApi<any[]>('/api/t/partners');
  const tasks = useApi<any[]>('/api/t/tasks');
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<any | null>(null);
  const creating = params.get('new') === '1';
  if (!ov.data || !acc.data || !partners.data) return ov.error ? <ErrorBox error={ov.error} retry={ov.reload} /> : <Loading />;
  const pilot = meta.pilot ?? {};
  const targets = pilot.prospect_targets ?? { venues: 5, 'DJs or planners': 5, 'prospective hosts': 10 };
  const p = ov.data.pilot;
  const pitch = tasks.data?.find((t) => t.id === 'T05')?.completion ?? '';
  const groups = [
    { key: 'venues', label: 'Venue teams', target: targets.venues, contacted: p.venues, listed: p.venues_listed },
    { key: 'djs_planners', label: 'Planners or DJs', target: targets['DJs or planners'], contacted: p.djs_planners, listed: p.djs_planners_listed },
    { key: 'hosts', label: 'Potential hosts', target: targets['prospective hosts'], contacted: p.hosts, listed: p.hosts_listed },
  ];
  return (
    <>
      <PageHead
        title="Demand test"
        intro={`${pilot.days ?? 14}-day interest test before buying gear. Success: ${pilot.success ?? 'two written price acceptances from different buyers on different dates.'}`}
        actions={
          <>
            <Link className="btn" to="/partners?new=1">
              Add a prospect
            </Link>
            <button className="btn-primary" onClick={() => setParams({ new: '1' })}>
              Record price acceptance
            </button>
          </>
        }
      />
      <div className="grid grid-3">
        {groups.map((g) => (
          <div className="card" key={g.key}>
            <div className="card-head">
              <h3>{g.label}</h3>
              <span className="num">
                {g.contacted} / {g.target} contacted
              </span>
            </div>
            <Progress value={g.contacted} max={g.target} label={`${g.label} contacted`} />
            <p className="small muted" style={{ marginTop: 8 }}>
              {g.listed} saved in Partners. Only people you actually contacted count.{' '}
              <Link to={`/partners?group=${g.key}`}>Open list</Link>
            </p>
          </div>
        ))}
      </div>

      <div className="section-title">
        <h2>Written price acceptances</h2>
        {ov.data.acceptances.goal_met ? <Badge tone="green">Goal met: two buyers, two dates</Badge> : <Badge tone="amber">{ov.data.acceptances.buyers} buyer(s), {ov.data.acceptances.dates} date(s) so far — need 2 and 2</Badge>}
      </div>
      {acc.data.length === 0 ? (
        <div className="card">
          <Empty title="No acceptances yet" actions={<button className="btn-primary" onClick={() => setParams({ new: '1' })}>Record the first one</button>}>
            When a buyer agrees in writing to a specific rate for their date, record it here. Acceptances are not bookings and no money changes hands.
          </Empty>
        </div>
      ) : (
        <DataTable
          caption="Price acceptances"
          rows={acc.data}
          onRowClick={setEditing}
          columns={[
            { key: 'buyer_name', label: 'Buyer', primary: true },
            { key: 'event_date', label: 'Event date', render: (r) => fmtDate(r.event_date) },
            { key: 'package_id', label: 'Package', render: (r) => PACKAGE_LABEL[r.package_id] ?? '—' },
            { key: 'price_cents', label: 'Rate', money: true, render: (r) => usd(r.price_cents) },
            { key: 'accepted_on', label: 'Accepted', render: (r) => fmtDate(r.accepted_on) },
            { key: 'evidence', label: 'Evidence', hideSm: true, render: (r) => <span className="cell-clip">{r.evidence}</span> },
          ]}
        />
      )}

      <div className="section-title">
        <h2>Separate counts</h2>
      </div>
      <div className="figures">
        <div className="figure">
          <div className="figure-label">Contacts made</div>
          <div className="figure-value">{p.venues + p.djs_planners + p.hosts}</div>
        </div>
        <div className="figure">
          <div className="figure-label">Price acceptances</div>
          <div className="figure-value">{ov.data.acceptances.total}</div>
        </div>
        <div className="figure">
          <div className="figure-label">Paid bookings</div>
          <div className="figure-value">{ov.data.bookings.paid}</div>
        </div>
        <div className="figure">
          <div className="figure-label">Completed jobs</div>
          <div className="figure-value">{ov.data.bookings.completed}</div>
        </div>
      </div>

      <div className="section-title">
        <h2>Uncontacted leads</h2>
        <Link to="/partners?stage=Uncontacted" className="small">
          All partners
        </Link>
      </div>
      <div className="stack" style={{ gap: 8 }}>
        {partners.data.filter((x) => x.stage === 'Uncontacted').length === 0 && <p className="muted">Every saved lead has been contacted.</p>}
        {partners.data
          .filter((x) => x.stage === 'Uncontacted')
          .map((x) => (
            <div className="card row between" key={x.id} style={{ padding: '10px 14px' }}>
              <div style={{ flex: '1 1 300px' }}>
                <Link to={`/partners?open=${x.id}`} style={{ fontWeight: 600 }}>
                  {x.name}
                </Link>{' '}
                <span className="muted small">
                  {x.town} · {x.kind} · source {x.source_id}
                </span>
                <div className="small">First question: {x.first_question}</div>
              </div>
              <StatusBadge value={x.stage} />
            </div>
          ))}
      </div>

      <div className="section-title">
        <h2>Message templates</h2>
        <span className="small muted">Copy and send yourself. Nothing is sent from this site.</span>
      </div>
      <div className="grid grid-2">
        <CopyBlock title="Short pitch (T05)" text={pitch.match(/“([^”]+)”/)?.[1] ?? pitch} />
        <CopyBlock title="Supplier quote request" text={pilot.supplier_request ?? ''} />
        <CopyBlock title="Printer request" text={pilot.printer_request ?? ''} />
        <CopyBlock title="Rehearsal checklist" text={pilot.rehearsal ?? ''} />
      </div>

      {(creating || editing) && (
        <RecordDrawer
          table="acceptances"
          record={editing}
          fields={ACCEPT_FIELDS}
          title={editing ? `Acceptance: ${editing.buyer_name}` : 'Record a written price acceptance'}
          defaults={{ accepted_on: new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) }}
          onClose={() => {
            setEditing(null);
            setParams({});
          }}
        />
      )}
    </>
  );
}
