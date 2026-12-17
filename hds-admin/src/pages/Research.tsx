import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi } from '../lib/api';
import { useApp } from '../lib/app';
import { downloadCSV, fmtDate, todayNY } from '../lib/format';
import { PageHead } from '../components/Layout';
import { DataTable, useOpenParam } from '../components/DataTable';
import { Empty, ErrorBox, ExternalLink, Loading, StatusBadge, Tabs } from '../components/ui';
import { RecordDrawer, type FieldDef } from '../components/RecordForm';
import { Icon } from '../components/Icon';

const FIELDS: FieldDef[] = [
  { key: 'id', label: 'ID', type: 'text', help: 'Leave blank for an automatic ID.', placeholder: 'R64' },
  { key: 'topic', label: 'Topic', type: 'text', required: true },
  { key: 'title', label: 'Source title', type: 'text', required: true, span: true },
  { key: 'url', label: 'Link', type: 'url', span: true },
  { key: 'finding', label: 'What it says (finding)', type: 'textarea', span: true },
  { key: 'next', label: 'Implication or next question', type: 'textarea', span: true },
  { key: 'decision', label: 'Decision it changes', type: 'textarea', span: true },
  { key: 'town', label: 'Town', type: 'text' },
  { key: 'reviewed', label: 'Last reviewed', type: 'date' },
  { key: 'next_check', label: 'Check again on', type: 'date' },
  { key: 'owner_id', label: 'Owner', type: 'member' },
  { key: 'basis', label: 'Basis', type: 'text' },
  { key: 'notes', label: 'Our notes', type: 'textarea', span: true },
];

const DECISION_FIELDS: FieldDef[] = [
  { key: 'question', label: 'Question', type: 'text', required: true, span: true },
  { key: 'alternatives', label: 'Options considered', type: 'textarea', span: true },
  { key: 'status', label: 'Status', type: 'select', options: ['Open', 'Decided', 'Revisit', 'Superseded'], required: true },
  { key: 'owner_id', label: 'Owner', type: 'member' },
  { key: 'review_date', label: 'Review on', type: 'date' },
  { key: 'source_ids', label: 'Evidence (research IDs)', type: 'tags', placeholder: 'R10, R32' },
  { key: 'reason', label: 'Decision and reason', type: 'textarea', span: true },
  { key: 'supersedes_id', label: 'Replaces decision', type: 'ref', ref: { table: 'decisions', label: (r) => `${r.id} · ${r.question}` } },
];

function Linked({ row }: { row: any }) {
  const tasks = useApi<any[]>('/api/t/tasks');
  const listings = useApi<any[]>('/api/t/listings');
  const budget = useApi<any[]>('/api/t/budget_lines');
  const partners = useApi<any[]>('/api/t/partners');
  const decisions = useApi<any[]>('/api/t/decisions');
  const t = (tasks.data ?? []).filter((x) => x.source_ids?.includes(row.id));
  const l = (listings.data ?? []).filter((x) => x.source_id === row.id);
  const b = (budget.data ?? []).filter((x) => x.source_ids?.includes(row.id));
  const p = (partners.data ?? []).filter((x) => x.source_id === row.id);
  const d = (decisions.data ?? []).filter((x) => x.source_ids?.includes(row.id));
  const none = !t.length && !l.length && !b.length && !p.length && !d.length;
  return (
    <div className="card">
      <h3 style={{ marginBottom: 6 }}>Used by</h3>
      {none && <p className="muted small">Not linked yet. Add {row.id} to a task’s or decision’s research IDs, or set it as a listing’s source.</p>}
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {t.map((x) => (
          <li key={x.id}>
            Task <Link to={`/launch?open=${x.id}`}>{x.id} · {x.task}</Link>
          </li>
        ))}
        {l.map((x) => (
          <li key={x.id}>
            Listing <Link to={`/listings?open=${x.id}`}>{x.id} · {x.name}</Link>
          </li>
        ))}
        {b.map((x) => (
          <li key={x.id}>
            Budget <Link to={`/budget?open=${encodeURIComponent(x.id)}`}>{x.id} · {x.name}</Link>
          </li>
        ))}
        {p.map((x) => (
          <li key={x.id}>
            Partner <Link to={`/partners?open=${x.id}`}>{x.name}</Link>
          </li>
        ))}
        {d.map((x) => (
          <li key={x.id}>
            Decision <Link to={`/research?tab=decisions&open=${x.id}`}>{x.question}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Research() {
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<'sources' | 'decisions'>(params.get('tab') === 'decisions' ? 'decisions' : 'sources');
  const [openId, setOpenId] = useOpenParam();
  const [archived, setArchived] = useState(false);
  const { data, error, reload } = useApi<any[]>(`/api/t/research${archived ? '?archived=1' : ''}`);
  const decisions = useApi<any[]>('/api/t/decisions');
  const { memberName } = useApp();
  const [q, setQ] = useState('');
  const [topic, setTopic] = useState('');
  const [town, setTown] = useState('');
  const creating = params.get('new') === '1';
  const topics = useMemo(() => Array.from(new Set((data ?? []).map((r) => r.topic))).sort(), [data]);
  const towns = useMemo(() => Array.from(new Set((data ?? []).map((r) => r.town).filter(Boolean))).sort(), [data]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data ?? []).filter(
      (r) => (!topic || r.topic === topic) && (!town || r.town === town || (r.finding ?? '').includes(town)) && (!t || [r.id, r.topic, r.title, r.finding, r.next, r.url, r.notes, r.decision, r.town].join(' ').toLowerCase().includes(t)),
    );
  }, [data, q, topic, town]);
  if (error) return <ErrorBox error={error} retry={reload} />;
  const openSource = tab === 'sources' && openId ? data?.find((r) => r.id === openId) : null;
  const openDecision = tab === 'decisions' && openId ? decisions.data?.find((r) => r.id === openId) : null;

  return (
    <>
      <PageHead
        title="Research"
        intro="Every source from the research snapshot, including repeated links, plus the decisions they change. Published prices can change — check the review date."
        actions={
          <button className="btn-primary" onClick={() => setParams(tab === 'decisions' ? { tab: 'decisions', new: '1' } : { new: '1' })}>
            <Icon name="plus" size={16} /> {tab === 'decisions' ? 'Log decision' : 'Add source'}
          </button>
        }
      />
      <Tabs
        label="Research views"
        value={tab}
        onChange={(t) => {
          setTab(t);
          setParams(t === 'decisions' ? { tab: 'decisions' } : {});
        }}
        items={[
          { value: 'sources', label: 'Sources', count: data?.length },
          { value: 'decisions', label: 'Decision log', count: decisions.data?.length },
        ]}
      />
      {tab === 'sources' ? (
        <>
          <div className="toolbar">
            <input type="search" placeholder="Search ID, topic, vendor, town or text" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search research" />
            <select value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Topic">
              <option value="">All topics</option>
              {topics.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <select value={town} onChange={(e) => setTown(e.target.value)} aria-label="Town">
              <option value="">All towns</option>
              {[...new Set([...towns, 'Belleville', 'Nutley', 'Newark', 'Montclair'])].sort().map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <label className="row small">
              <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archived
            </label>
            <span className="small muted">{rows.length} shown</span>
            <span className="spacer" />
            <button
              className="btn-sm"
              disabled={!rows.length}
              onClick={() =>
                downloadCSV(`hds-research-${todayNY()}.csv`, rows, [
                  { key: 'id', label: 'ID' },
                  { key: 'topic', label: 'Topic' },
                  { key: 'title', label: 'Source' },
                  { key: 'url', label: 'Link' },
                  { key: 'finding', label: 'Finding' },
                  { key: 'next', label: 'Implication' },
                  { key: 'decision', label: 'Decision' },
                  { key: 'reviewed', label: 'Reviewed' },
                  { key: 'next_check', label: 'Next check' },
                  { key: 'notes', label: 'Notes' },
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
              <Empty title="No sources match" />
            </div>
          ) : (
            <DataTable
              caption="Research sources"
              rows={rows}
              onRowClick={(r) => setOpenId(r.id)}
              expand={(r) => (
                <dl className="details">
                  <dt>Finding</dt>
                  <dd>{r.finding}</dd>
                  <dt>Implication</dt>
                  <dd>{r.next}</dd>
                  <dt>Link</dt>
                  <dd>
                    <ExternalLink href={r.url} />
                  </dd>
                  {r.decision && (
                    <>
                      <dt>Decision</dt>
                      <dd>{r.decision}</dd>
                    </>
                  )}
                  {r.notes && (
                    <>
                      <dt>Notes</dt>
                      <dd>{r.notes}</dd>
                    </>
                  )}
                </dl>
              )}
              columns={[
                { key: 'id', label: 'ID', width: 56, render: (r) => <strong>{r.id}</strong> },
                { key: 'topic', label: 'Topic', render: (r) => <span className="badge">{r.topic}</span> },
                { key: 'title', label: 'Source', primary: true, render: (r) => <span className="row-title">{r.title}</span> },
                { key: 'finding', label: 'Finding', hideSm: true, render: (r) => <span className="cell-clip">{r.finding}</span> },
                { key: 'reviewed', label: 'Reviewed', hideSm: true, render: (r) => fmtDate(r.reviewed) },
              ]}
            />
          )}
        </>
      ) : !decisions.data ? (
        <Loading />
      ) : decisions.data.length === 0 ? (
        <div className="card">
          <Empty title="No decisions logged" actions={<button className="btn-primary" onClick={() => setParams({ tab: 'decisions', new: '1' })}>Log decision</button>} />
        </div>
      ) : (
        <DataTable
          caption="Decision log"
          rows={decisions.data}
          onRowClick={(r) => setOpenId(r.id)}
          expand={(r) => (
            <dl className="details">
              <dt>Options</dt>
              <dd>{r.alternatives || '—'}</dd>
              <dt>Decision and reason</dt>
              <dd>{r.reason || '—'}</dd>
              <dt>Evidence</dt>
              <dd className="chips">
                {(r.source_ids ?? []).map((s: string) => (
                  <Link key={s} className="chip" style={{ textDecoration: 'none' }} to={`/research?open=${s}`} onClick={() => setTab('sources')}>
                    {s}
                  </Link>
                ))}
              </dd>
            </dl>
          )}
          columns={[
            { key: 'id', label: 'ID', render: (r) => <strong>{r.id}</strong> },
            { key: 'question', label: 'Question', primary: true, render: (r) => <span className="row-title">{r.question}</span> },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
            { key: 'owner', label: 'Owner', hideSm: true, render: (r) => memberName(r.owner_id) },
            { key: 'review_date', label: 'Review', render: (r) => fmtDate(r.review_date) },
          ]}
        />
      )}
      {tab === 'sources' && (creating || openSource) && (
        <RecordDrawer
          table="research"
          record={openSource ?? null}
          fields={openSource ? FIELDS.map((f) => (f.key === 'id' ? { ...f, readOnly: true, help: undefined } : f)) : FIELDS}
          title={openSource ? `${openSource.id} · ${openSource.title}` : 'Add research source'}
          defaults={{ reviewed: todayNY() }}
          wide
          onClose={() => {
            setOpenId(null);
            setParams({});
          }}
          onSaved={(r) => !openSource && setOpenId(r.id)}
          extra={(row) => <Linked row={row} />}
        />
      )}
      {tab === 'decisions' && (creating || openDecision) && (
        <RecordDrawer
          table="decisions"
          record={openDecision ?? null}
          fields={DECISION_FIELDS}
          title={openDecision ? openDecision.question : 'Log decision'}
          defaults={{ status: 'Open', review_date: todayNY() }}
          onClose={() => {
            setOpenId(null);
            setParams({ tab: 'decisions' });
          }}
        />
      )}
    </>
  );
}
