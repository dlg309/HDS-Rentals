import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useApi } from '../lib/api';
import { useApp } from '../lib/app';
import { downloadCSV, fmtDate, todayNY, usd } from '../lib/format';
import { PageHead } from '../components/Layout';
import { DataTable, useOpenParam } from '../components/DataTable';
import { Empty, ErrorBox, Loading, StatusBadge, useToast } from '../components/ui';
import { RecordDrawer, quickUpdate, type FieldDef } from '../components/RecordForm';
import { UploadDialog } from './Media';
import { Icon } from '../components/Icon';

export const expenseFields = (names: string[]): FieldDef[] => [
  { key: 'item', label: 'What was bought', type: 'text', required: true, span: true },
  { key: 'amount_cents', label: 'Amount (full bill)', type: 'money', required: true, help: 'Enter each bill once. Mark it paid in place later.' },
  { key: 'expense_date', label: 'Bill date', type: 'date', required: true },
  { key: 'vendor', label: 'Vendor or payee', type: 'text' },
  { key: 'category', label: 'Category', type: 'select', options: ['Equipment', 'Supplies', 'Advertising & Legal', 'Insurance', 'Software & web', 'Travel', 'Repairs', 'Fees', 'Other'] },
  { key: 'status', label: 'Status', type: 'select', required: true, options: ['Pending', 'Paid'] },
  { key: 'paid_at', label: 'Paid on', type: 'date' },
  { key: 'sec1', label: 'Link it', type: 'section' },
  { key: 'budget_id', label: 'Budget line (fixed purchase)', type: 'ref', ref: { table: 'budget_lines', label: (r) => `${r.id} · ${r.name}` }, help: 'For equipment, setup and annual costs.' },
  { key: 'booking_id', label: 'Event (job cost)', type: 'ref', ref: { table: 'bookings', label: (r) => `${r.customer_name} · ${r.event_date ?? 'no date'}` }, help: 'Job costs stay out of the fixed budget.' },
  { key: 'sec2', label: 'Who paid', type: 'section' },
  { key: 'paid_by', label: 'Paid by', type: 'select', options: ['Business account', ...names.map((n) => `${n} (personal card)`), 'Other'] },
  { key: 'payment_method', label: 'Method', type: 'text', placeholder: 'Card ending, Zelle…' },
  { key: 'reimbursement_status', label: 'Reimbursement', type: 'select', required: true, options: ['Not needed', 'Owed', 'Reimbursed'], help: 'Reimbursing an admin never adds a second expense.' },
  { key: 'reimbursed_at', label: 'Reimbursed on', type: 'date' },
  { key: 'reimbursement_ref', label: 'Reimbursement reference', type: 'text' },
  { key: 'notes', label: 'Notes', type: 'textarea', span: true },
];

export default function Expenses() {
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useOpenParam();
  const [archived, setArchived] = useState(false);
  const { data, error, reload } = useApi<any[]>(`/api/t/expenses${archived ? '?archived=1' : ''}`);
  const budget = useApi<any[]>('/api/t/budget_lines');
  const bookings = useApi<any[]>('/api/t/bookings?archived=all');
  const toast = useToast();
  const { members } = useApp();
  const EXPENSE_FIELDS = expenseFields(members.map((m) => m.display_name));
  const [q, setQ] = useState('');
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [link, setLink] = useState('');
  const [reimb, setReimb] = useState(params.get('reimb') ?? '');
  const [receiptFor, setReceiptFor] = useState<any | null>(null);
  const creating = params.get('new') === '1';
  const bookingName = (id: string) => bookings.data?.find((b) => b.id === id)?.customer_name ?? id;

  const rows = useMemo(() => {
    let r = data ?? [];
    if (status) r = r.filter((e) => e.status === status);
    if (reimb) r = r.filter((e) => e.reimbursement_status === reimb);
    if (link === 'fixed') r = r.filter((e) => !e.booking_id);
    else if (link === 'job') r = r.filter((e) => e.booking_id);
    else if (link) r = r.filter((e) => e.budget_id === link);
    if (q) {
      const t = q.toLowerCase();
      r = r.filter((e) => [e.id, e.item, e.vendor, e.category, e.notes, e.paid_by].join(' ').toLowerCase().includes(t));
    }
    return r;
  }, [data, status, link, q, reimb]);

  if (error) return <ErrorBox error={error} retry={reload} />;
  const open = openId ? data?.find((e) => e.id === openId) : null;
  const sum = (f: (e: any) => boolean) => rows.filter(f).reduce((s, e) => s + e.amount_cents, 0);

  return (
    <>
      <PageHead
        title="Expenses"
        intro="Every bill once. Pending bills are marked paid in place. Link fixed purchases to a budget line and event costs to the booking."
        actions={
          <button className="btn-primary" onClick={() => setParams({ new: '1' })}>
            <Icon name="plus" size={16} /> Log expense
          </button>
        }
      />
      <div className="toolbar">
        <input type="search" placeholder="Search item, vendor, ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search expenses" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          <option>Pending</option>
          <option>Paid</option>
        </select>
        <select value={link} onChange={(e) => setLink(e.target.value)} aria-label="Linked to">
          <option value="">Any link</option>
          <option value="fixed">Fixed costs only</option>
          <option value="job">Job costs only</option>
          {(budget.data ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              Budget: {b.id}
            </option>
          ))}
        </select>
        <select value={reimb} onChange={(e) => setReimb(e.target.value)} aria-label="Reimbursement">
          <option value="">Any reimbursement</option>
          <option>Owed</option>
          <option>Reimbursed</option>
          <option>Not needed</option>
        </select>
        <label className="row small">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archived
        </label>
        <span className="spacer" />
        <button
          className="btn-sm"
          disabled={!rows.length}
          onClick={() =>
            downloadCSV(`hds-expenses-${todayNY()}.csv`, rows, [
              { key: 'id', label: 'ID' },
              { key: 'expense_date', label: 'Date' },
              { key: 'item', label: 'Item' },
              { key: 'vendor', label: 'Vendor' },
              { key: 'category', label: 'Category' },
              { key: 'amount', label: 'Amount (USD)', format: (r) => (r.amount_cents / 100).toFixed(2) },
              { key: 'status', label: 'Status' },
              { key: 'paid_at', label: 'Paid on' },
              { key: 'paid_by', label: 'Paid by' },
              { key: 'budget_id', label: 'Budget ID' },
              { key: 'booking_id', label: 'Booking' },
              { key: 'reimbursement_status', label: 'Reimbursement' },
              { key: 'receipt_media_id', label: 'Receipt' },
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
          <Empty title={data.length ? 'Nothing matches these filters' : 'No expenses yet'} actions={<button className="btn-primary" onClick={() => setParams({ new: '1' })}>Log expense</button>} />
        </div>
      ) : (
        <DataTable
          caption="Expenses"
          rows={rows}
          onRowClick={(r) => setOpenId(r.id)}
          columns={[
            { key: 'item', label: 'Item', primary: true, render: (r) => <span className="row-title">{r.item}</span> },
            { key: 'expense_date', label: 'Date', render: (r) => fmtDate(r.expense_date) },
            { key: 'vendor', label: 'Vendor', hideSm: true },
            {
              key: 'link',
              label: 'Linked to',
              render: (r) => (r.booking_id ? <Link to={`/bookings/${r.booking_id}`}>Event: {bookingName(r.booking_id)}</Link> : r.budget_id ? <Link to={`/budget?open=${encodeURIComponent(r.budget_id)}`}>{r.budget_id}</Link> : <span className="muted">Unlinked</span>),
            },
            { key: 'paid_by', label: 'Paid by', hideSm: true, render: (r) => r.paid_by ?? <span className="muted">Not recorded</span> },
            { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
            { key: 'receipt', label: 'Receipt', hideSm: true, render: (r) => (r.receipt_media_id ? <Link to={`/media?open=${r.receipt_media_id}`}>View</Link> : <button className="btn-link small" onClick={() => setReceiptFor(r)}>Attach</button>) },
            { key: 'amount_cents', label: 'Amount', money: true, render: (r) => usd(r.amount_cents) },
            {
              key: 'act',
              label: '',
              render: (r) =>
                r.status === 'Pending' ? (
                  <button className="btn-sm" onClick={() => quickUpdate('expenses', r, { status: 'Paid' }, toast, `${r.item} marked paid`)}>
                    Mark paid
                  </button>
                ) : r.reimbursement_status === 'Owed' ? (
                  <button className="btn-sm" onClick={() => quickUpdate('expenses', r, { reimbursement_status: 'Reimbursed' }, toast, 'Reimbursement recorded')}>
                    Reimbursed
                  </button>
                ) : null,
            },
          ]}
          footer={
            <tr>
              <td colSpan={8} data-label="">
                {rows.length} bills · Paid {usd(sum((e) => e.status === 'Paid'))} · Pending {usd(sum((e) => e.status === 'Pending'))}
              </td>
              <td className="money">{usd(sum(() => true))}</td>
              <td></td>
            </tr>
          }
        />
      )}
      {(creating || open) && (
        <RecordDrawer
          table="expenses"
          record={open ?? null}
          fields={EXPENSE_FIELDS}
          title={open ? open.item : 'Log expense'}
          defaults={{ expense_date: todayNY(), status: 'Pending', reimbursement_status: 'Not needed' }}
          onClose={() => {
            setOpenId(null);
            setParams({});
          }}
          onSaved={(row) => !open && setOpenId(row.id)}
          extra={(row) => (
            <div className="card">
              <div className="card-head">
                <h3>Receipt</h3>
                {row.receipt_media_id ? (
                  <Link to={`/media?open=${row.receipt_media_id}`}>Open receipt</Link>
                ) : (
                  <button className="btn-sm" onClick={() => setReceiptFor(row)}>
                    <Icon name="upload" size={15} /> Attach receipt
                  </button>
                )}
              </div>
              <p className="small muted">Receipts are stored privately and only admins can open them.</p>
            </div>
          )}
        />
      )}
      {receiptFor && <UploadDialog preset={{ category: 'Receipt', booking_id: receiptFor.booking_id ?? undefined, title: `Receipt · ${receiptFor.item}` }} expenseId={receiptFor.id} onClose={() => setReceiptFor(null)} />}
    </>
  );
}
