import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi } from '../lib/api';
import { downloadCSV, fmtDate, relDays, todayNY } from '../lib/format';
import { PageHead } from '../components/Layout';
import { DataTable, useOpenParam } from '../components/DataTable';
import { Empty, ErrorBox, ExternalLink, Loading, StatusBadge, useToast } from '../components/ui';
import { RecordDrawer, quickUpdate, type FieldDef } from '../components/RecordForm';
import { Icon } from '../components/Icon';

const KINDS = ['Venue', 'DJ', 'Planner', 'Printer', 'Supplier', 'Host', 'Campus', 'Other'];
const GROUP_LABEL: Record<string, string> = { venues: 'Venue team', djs_planners: 'Planner or DJ', hosts: 'Potential host' };

const FIELDS: FieldDef[] = [
  { key: 'name', label: 'Organization or person', type: 'text', required: true },
  { key: 'kind', label: 'Type', type: 'select', options: KINDS, required: true },
  { key: 'pilot_group', label: 'Counts in demand test as', type: 'select', options: Object.entries(GROUP_LABEL).map(([value, label]) => ({ value, label })), help: 'Only people you actually contact count toward the targets.' },
  { key: 'town', label: 'Town', type: 'text' },
  { key: 'stage', label: 'Contact stage', type: 'select', options: ['Uncontacted', 'Contacted', 'Replied', 'Interested', 'Not interested'], required: true },
  { key: 'source_id', label: 'Research ID', type: 'text', placeholder: 'R40' },
  { key: 'contact_page', label: 'Contact page or source link', type: 'url', span: true },
  { key: 'contact_channel', label: 'Best contact channel', type: 'text', placeholder: 'Phone, email, form' },
  { key: 'first_question', label: 'First question to ask', type: 'textarea', span: true },
  { key: 'sec1', label: 'Follow-up', type: 'section' },
  { key: 'last_contact', label: 'Last contact', type: 'date' },
  { key: 'next_followup', label: 'Next follow-up', type: 'date' },
  { key: 'next_action', label: 'Next action', type: 'text', span: true },
  { key: 'sec2', label: 'Venue rules', type: 'section' },
  { key: 'access_window', label: 'Access and load-in window', type: 'text' },
  { key: 'vendor_approval', label: 'Vendor approval steps', type: 'text' },
  { key: 'insurance_wording', label: 'Insurance requirements', type: 'textarea', span: true, help: 'Limits, certificate deadline, additional insured wording.' },
  { key: 'loading', label: 'Loading details', type: 'text' },
  { key: 'parking', label: 'Parking', type: 'text' },
  { key: 'stairs', label: 'Stairs or elevator', type: 'text' },
  { key: 'referral_terms', label: 'Referral terms', type: 'text', span: true },
  { key: 'notes', label: 'Notes', type: 'textarea', span: true },
];

export default function Partners() {
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useOpenParam();
  const [archived, setArchived] = useState(false);
  const { data, error, reload } = useApi<any[]>(`/api/t/partners${archived ? '?archived=1' : ''}`);
  const toast = useToast();
  const [kind, setKind] = useState('');
  const [stage, setStage] = useState(params.get('stage') ?? '');
  const [group, setGroup] = useState(params.get('group') ?? '');
  const [q, setQ] = useState('');
  const creating = params.get('new') === '1';
  const rows = useMemo(
    () =>
      (data ?? []).filter(
        (p) => (!kind || p.kind === kind) && (!stage || p.stage === stage) && (!group || p.pilot_group === group) && (!q || [p.name, p.town, p.notes, p.source_id, p.id].join(' ').toLowerCase().includes(q.toLowerCase())),
      ),
    [data, kind, stage, group, q],
  );
  if (error) return <ErrorBox error={error} retry={reload} />;
  const open = openId ? data?.find((p) => p.id === openId) : null;
  const today = todayNY();

  return (
    <>
      <PageHead
        title="Partners"
        intro="Venues, planners, DJs, printers and potential hosts. These are contacts, not paying clients. Nothing here sends messages — you contact people yourself and log it."
        actions={
          <button className="btn-primary" onClick={() => setParams({ new: '1' })}>
            <Icon name="plus" size={16} /> Add partner or lead
          </button>
        }
      />
      <div className="toolbar">
        <input type="search" placeholder="Search name, town, source ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search partners" />
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
          <option value="">Any type</option>
          {KINDS.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage">
          <option value="">Any stage</option>
          {['Uncontacted', 'Contacted', 'Replied', 'Interested', 'Not interested'].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Demand test group">
          <option value="">Any test group</option>
          {Object.entries(GROUP_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <label className="row small">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archived
        </label>
        <span className="spacer" />
        <button
          className="btn-sm"
          disabled={!rows.length}
          onClick={() =>
            downloadCSV(`hds-partners-${today}.csv`, rows, [
              { key: 'id', label: 'ID' },
              { key: 'name', label: 'Name' },
              { key: 'kind', label: 'Type' },
              { key: 'town', label: 'Town' },
              { key: 'stage', label: 'Stage' },
              { key: 'last_contact', label: 'Last contact' },
              { key: 'next_followup', label: 'Next follow-up' },
              { key: 'next_action', label: 'Next action' },
              { key: 'insurance_wording', label: 'Insurance' },
              { key: 'referral_terms', label: 'Referral terms' },
              { key: 'contact_page', label: 'Source' },
            ])
          }
        >
          <Icon name="download" size={15} /> CSV
        </button>
      </div>
      {!data ? (
        <Loading />
      ) : rows.length === 0 ? (
        <div className="card">
          <Empty title="No partners match" actions={<button className="btn-primary" onClick={() => setParams({ new: '1' })}>Add partner</button>} />
        </div>
      ) : (
        <DataTable
          caption="Partners"
          rows={rows}
          onRowClick={(r) => setOpenId(r.id)}
          expand={(r) => (
            <dl className="details">
              <dt>First question</dt>
              <dd>{r.first_question || '—'}</dd>
              <dt>Source</dt>
              <dd>
                <ExternalLink href={r.contact_page} /> {r.source_id && <Link to={`/research?open=${r.source_id}`}>Research {r.source_id}</Link>}
              </dd>
              <dt>Access / loading</dt>
              <dd>{[r.access_window, r.loading, r.parking, r.stairs].filter(Boolean).join(' · ') || '—'}</dd>
              <dt>Insurance</dt>
              <dd>{r.insurance_wording || '—'}</dd>
              <dt>Referral terms</dt>
              <dd>{r.referral_terms || '—'}</dd>
            </dl>
          )}
          columns={[
            { key: 'name', label: 'Name', primary: true, render: (r) => <span className="row-title">{r.name}</span> },
            { key: 'kind', label: 'Type' },
            { key: 'town', label: 'Town', hideSm: true },
            { key: 'stage', label: 'Stage', render: (r) => <StatusBadge value={r.stage} /> },
            { key: 'last_contact', label: 'Last contact', render: (r) => (r.last_contact ? fmtDate(r.last_contact) : <span className="muted">Never</span>) },
            { key: 'next_followup', label: 'Follow-up', hideSm: true, render: (r) => (r.next_followup ? <span className={r.next_followup <= today ? 'badge badge-amber' : ''}>{relDays(r.next_followup)}</span> : '—') },
            {
              key: 'act',
              label: '',
              render: (r) => (
                <span className="row" style={{ gap: 4 }}>
                  {r.contact_page && (
                    <a className="btn btn-sm btn-ghost" href={r.contact_page} target="_blank" rel="noopener noreferrer nofollow" aria-label={`Open source for ${r.name}`}>
                      <Icon name="external" size={15} />
                    </a>
                  )}
                  <button className="btn-sm" onClick={() => quickUpdate('partners', r, { last_contact: today, stage: r.stage === 'Uncontacted' ? 'Contacted' : r.stage, next_followup: r.next_followup && r.next_followup > today ? r.next_followup : new Date(Date.now() + 2 * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) }, toast, `Contact with ${r.name} logged. Follow-up in 48 hours.`)}>
                    Log contact
                  </button>
                </span>
              ),
            },
          ]}
        />
      )}
      {(creating || open) && (
        <RecordDrawer
          table="partners"
          record={open ?? null}
          fields={FIELDS}
          title={open ? open.name : 'Add partner or lead'}
          defaults={{ kind: 'Venue', stage: 'Uncontacted' }}
          onClose={() => {
            setOpenId(null);
            setParams({});
          }}
          extra={(row) =>
            row.contact_page || row.first_question ? (
              <div className="card">
                <h3 style={{ marginBottom: 6 }}>Before you reach out</h3>
                {row.first_question && <p>{row.first_question}</p>}
                <ExternalLink href={row.contact_page}>Open their page</ExternalLink>
              </div>
            ) : null
          }
        />
      )}
    </>
  );
}
