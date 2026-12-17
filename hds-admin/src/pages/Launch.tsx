import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../lib/api';
import { useApp, TASK_STATUS } from '../lib/app';
import { downloadCSV, fmtDate, todayNY } from '../lib/format';
import { PageHead } from '../components/Layout';
import { DataTable, useOpenParam } from '../components/DataTable';
import { ErrorBox, Loading, Progress, Segmented, StatusBadge, useToast } from '../components/ui';
import { RecordDrawer, quickUpdate, type FieldDef } from '../components/RecordForm';
import { Icon } from '../components/Icon';

const FIELDS: FieldDef[] = [
  { key: 'task', label: 'Task', type: 'text', required: true, span: true },
  { key: 'status', label: 'Status', type: 'select', options: TASK_STATUS, required: true },
  { key: 'owner_id', label: 'Owner', type: 'member' },
  { key: 'due_date', label: 'Due date', type: 'date' },
  { key: 'when_label', label: 'Planned window', type: 'text' },
  { key: 'completion', label: 'Done when', type: 'textarea', span: true },
  { key: 'blocker', label: 'Blocked by', type: 'textarea', span: true, help: 'What has to happen first. Shown as a warning until cleared.' },
  { key: 'evidence', label: 'Evidence', type: 'textarea', span: true, help: 'Link the proof: file name in Media, email subject, filing number.' },
  { key: 'source_ids', label: 'Research IDs', type: 'tags', placeholder: 'R17, R19' },
  { key: 'sort', label: 'Order', type: 'number' },
];

export default function Launch() {
  const { data, error, reload } = useApi<any[]>('/api/t/tasks');
  const { memberName, me, members } = useApp();
  const toast = useToast();
  const [openId, setOpenId] = useOpenParam();
  const [view, setView] = useState<'table' | 'checklist'>(window.matchMedia?.('(max-width: 760px)').matches ? 'checklist' : 'table');
  const [owner, setOwner] = useState('');
  const [status, setStatus] = useState('');
  const [creating, setCreating] = useState(false);
  const rows = useMemo(() => (data ?? []).filter((t) => (!owner || (owner === 'none' ? !t.owner_id : t.owner_id === owner)) && (!status || t.status === status)), [data, owner, status]);
  if (error) return <ErrorBox error={error} retry={reload} />;
  if (!data) return <Loading />;
  const done = data.filter((t) => t.status === 'Done').length;
  const next = data.find((t) => t.status !== 'Done');
  const open = openId ? data.find((t) => t.id === openId) : null;
  const today = todayNY();

  return (
    <>
      <PageHead
        title="Launch tasks"
        intro="The 18-step plan. Registration, insurance and equipment checks come before taking bookings. Assign owners and dates together."
        actions={
          <>
            <Segmented
              label="View"
              value={view}
              onChange={setView}
              items={[
                { value: 'table', label: 'Table' },
                { value: 'checklist', label: 'Checklist' },
              ]}
            />
            <button className="btn-primary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={16} /> Add task
            </button>
          </>
        }
      />
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row between">
          <strong>
            {done} of {data.length} done
          </strong>
          <span className="small muted">
            {data.filter((t) => t.status === 'Blocked').length} blocked · {data.filter((t) => !t.owner_id).length} without an owner · {data.filter((t) => t.status !== 'Done' && t.due_date && t.due_date < today).length} overdue
          </span>
        </div>
        <Progress value={done} max={data.length} label="Launch progress" />
        {next && (
          <p className="small" style={{ marginTop: 8 }}>
            Next unfinished: <button className="btn-link" onClick={() => setOpenId(next.id)}>{next.id} · {next.task}</button>
            {next.blocker && <span className="badge badge-amber" style={{ marginLeft: 6 }}>Blocked</span>}
          </p>
        )}
      </div>
      <div className="toolbar">
        <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Owner">
          <option value="">Any owner</option>
          <option value="none">No owner yet</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.display_name}
            </option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          {TASK_STATUS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <span className="spacer" />
        <button
          className="btn-sm"
          onClick={() =>
            downloadCSV(`hds-launch-${today}.csv`, rows, [
              { key: 'id', label: 'ID' },
              { key: 'when_label', label: 'When' },
              { key: 'task', label: 'Task' },
              { key: 'status', label: 'Status' },
              { key: 'owner', label: 'Owner', format: (r) => memberName(r.owner_id) },
              { key: 'due_date', label: 'Due' },
              { key: 'blocker', label: 'Blocker' },
              { key: 'evidence', label: 'Evidence' },
              { key: 'completion', label: 'Done when' },
            ])
          }
        >
          <Icon name="download" size={15} /> CSV
        </button>
      </div>

      {view === 'checklist' ? (
        <ul className="checklist">
          {rows.map((t) => (
            <li key={t.id}>
              <label>
                <input type="checkbox" checked={t.status === 'Done'} onChange={(e) => quickUpdate('tasks', t, { status: e.target.checked ? 'Done' : 'In progress', owner_id: t.owner_id ?? me.id }, toast, e.target.checked ? `${t.id} done` : `${t.id} reopened`)} />
                <span>
                  <span className={t.status === 'Done' ? 'done-text' : ''}>
                    <strong>{t.id}</strong> {t.task}
                  </span>
                  <span className="small muted" style={{ display: 'block' }}>
                    {t.when_label} · {memberName(t.owner_id)}
                    {t.due_date && ` · due ${fmtDate(t.due_date)}`}
                  </span>
                  {t.blocker && <span className="badge badge-amber">Blocked: {t.blocker}</span>}
                </span>
              </label>
              <div style={{ padding: '0 14px 10px 50px' }}>
                <button className="btn-link small" onClick={() => setOpenId(t.id)}>
                  Details and evidence
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <DataTable
          caption="Launch tasks"
          rows={rows}
          onRowClick={(r) => setOpenId(r.id)}
          rowClass={(r) => (r.id === next?.id ? 'selected' : '')}
          expand={(r) => (
            <dl className="details">
              <dt>Done when</dt>
              <dd>{r.completion}</dd>
              <dt>Blocked by</dt>
              <dd>{r.blocker || '—'}</dd>
              <dt>Evidence</dt>
              <dd>{r.evidence || '—'}</dd>
              <dt>Research</dt>
              <dd>
                {r.source_ids?.length ? (
                  <span className="chips">
                    {r.source_ids.map((s: string) => (
                      <Link key={s} className="chip" style={{ textDecoration: 'none' }} to={`/research?open=${s}`}>
                        {s}
                      </Link>
                    ))}
                  </span>
                ) : (
                  '—'
                )}
              </dd>
            </dl>
          )}
          columns={[
            { key: 'id', label: 'ID', render: (r) => <strong>{r.id}</strong> },
            { key: 'task', label: 'Task', primary: true, render: (r) => <span className="row-title">{r.task}</span> },
            { key: 'when_label', label: 'When', hideSm: true },
            {
              key: 'owner_id',
              label: 'Owner',
              render: (r) => (
                <select aria-label={`Owner for ${r.id}`} value={r.owner_id ?? ''} onChange={(e) => quickUpdate('tasks', r, { owner_id: e.target.value || null }, toast, 'Owner updated')} style={{ minWidth: 120 }}>
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.display_name}
                    </option>
                  ))}
                </select>
              ),
            },
            { key: 'due_date', label: 'Due', render: (r) => (r.due_date ? <span className={r.status !== 'Done' && r.due_date < today ? 'badge badge-red' : ''}>{fmtDate(r.due_date)}</span> : <span className="muted">—</span>) },
            {
              key: 'status',
              label: 'Status',
              render: (r) => (
                <span className="row" style={{ gap: 6 }}>
                  <StatusBadge value={r.status} />
                  {r.blocker && r.status !== 'Done' && <span title={r.blocker}><Icon name="alert" size={15} /></span>}
                </span>
              ),
            },
          ]}
        />
      )}
      {(open || creating) && (
        <RecordDrawer
          table="tasks"
          record={open ?? null}
          fields={FIELDS}
          title={open ? `${open.id} · ${open.task}` : 'Add task'}
          defaults={{ status: 'Not started', sort: (data.at(-1)?.sort ?? 18) + 1 }}
          onClose={() => {
            setOpenId(null);
            setCreating(false);
          }}
        />
      )}
    </>
  );
}
