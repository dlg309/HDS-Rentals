import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, invalidate, useApi } from '../lib/api';
import { useApp, DUO_HELP, PACKAGE_LABEL } from '../lib/app';
import { downloadCSV, fmtDate, todayNY, usd } from '../lib/format';
import { PageHead } from '../components/Layout';
import { DataTable, useOpenParam } from '../components/DataTable';
import { Badge, Drawer, Empty, ErrorBox, ExternalLink, Field, Loading, Modal, MoneyInput, StatusBadge, Tabs, useToast } from '../components/ui';
import { RecordDrawer, quickUpdate, type FieldDef } from '../components/RecordForm';
import { UploadDialog, MediaThumb } from './Media';
import { Icon } from '../components/Icon';

const FLAG_OPTS = ['Unknown', 'OK', 'Problem'];
const FIELDS: FieldDef[] = [
  { key: 'kind', label: 'Type', type: 'select', options: [{ value: 'Supplier', label: 'Equipment to buy (supplier)' }, { value: 'Competitor', label: "Competitor's rental" }], required: true },
  { key: 'name', label: 'Seller or company', type: 'text', required: true },
  { key: 'offer', label: 'Product or offer', type: 'text' },
  { key: 'url', label: 'Listing link', type: 'url', span: true },
  { key: 'status', label: 'Status', type: 'select', options: ['Researching', 'Watching', 'Quote requested', 'Quote received', 'Accepted', 'Purchased', 'Rejected'], required: true },
  { key: 'last_checked', label: 'Last checked', type: 'date' },
  { key: 'sec1', label: 'Price', type: 'section' },
  { key: 'price_cents', label: 'Advertised price', type: 'money', help: 'Record written quotes in the price history below.' },
  { key: 'delivery_cents', label: 'Delivery / shipping', type: 'money', placeholder: 'Unknown', help: 'Leave blank if unknown. Unknown is never treated as free.' },
  { key: 'duration_hours', label: 'Rental hours (competitors)', type: 'number' },
  { key: 'basis', label: 'Price basis', type: 'text', placeholder: '4 hours, delivery extra…' },
  { key: 'lead_time', label: 'Lead time', type: 'text', placeholder: '2–3 weeks' },
  { key: 'sec2', label: 'Product details', type: 'section' },
  { key: 'dimensions', label: 'Dimensions (assembled / packed)', type: 'text', span: true },
  { key: 'parts', label: 'Parts included', type: 'textarea', span: true },
  { key: 'flag_supports', label: 'Rigid supports included', type: 'select', options: FLAG_OPTS, required: true },
  { key: 'flag_transport', label: 'Fits our car and doorways', type: 'select', options: FLAG_OPTS, required: true },
  { key: 'flag_lettering', label: 'Lettering cost per event known', type: 'select', options: FLAG_OPTS, required: true },
  { key: 'flag_reuse', label: 'Display reusable many times', type: 'select', options: FLAG_OPTS, required: true },
  { key: 'sec3', label: 'Links', type: 'section' },
  { key: 'budget_id', label: 'Budget line', type: 'ref', ref: { table: 'budget_lines', label: (r) => `${r.id} · ${r.name}` } },
  { key: 'source_id', label: 'Research ID', type: 'text', placeholder: 'R10' },
  { key: 'notes', label: 'Notes', type: 'textarea', span: true },
];

const FLAG_LABELS: [string, string][] = [
  ['flag_supports', 'Supports'],
  ['flag_transport', 'Transport fit'],
  ['flag_lettering', 'Lettering cost'],
  ['flag_reuse', 'Reusable'],
];

export function delivered(l: any) {
  if (l.price_cents === null) return null;
  if (l.delivery_cents === null) return null;
  return l.price_cents + l.delivery_cents;
}

function PriceHistory({ listing }: { listing: any }) {
  const { data } = useApi<any[]>(`/api/t/listing_prices`);
  const { meta } = useApp();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState<any>({ observed_on: todayNY(), price_type: 'Written quote', price_cents: null, delivery_cents: null, status: 'Received', note: '' });
  const rows = (data ?? []).filter((p) => p.listing_id === listing.id);
  const err = adding && v.status !== 'Requested' && v.price_cents === null ? 'Enter the price, or choose Requested.' : '';
  return (
    <div className="card">
      <div className="card-head">
        <h3>Dated price history</h3>
        <div className="row">
          <button
            className="btn-sm"
            onClick={async () => {
              try {
                await api('/api/t/listing_prices', { method: 'POST', body: { listing_id: listing.id, observed_on: todayNY(), price_type: 'Written quote', status: 'Requested', note: 'Quote requested manually' } });
                await quickUpdate('listings', listing, { status: 'Quote requested' }, toast, 'Marked as quote requested. Send the request yourself.');
              } catch (e) {
                toast((e as Error).message, 'error');
              }
            }}
          >
            Quote requested
          </button>
          <button className="btn-sm" onClick={() => setAdding(true)}>
            Add price
          </button>
        </div>
      </div>
      {meta.pilot?.supplier_request && listing.kind === 'Supplier' && (
        <details className="small" style={{ marginBottom: 8 }}>
          <summary>Supplier request text</summary>
          <p style={{ marginTop: 6 }}>{meta.pilot.supplier_request}</p>
        </details>
      )}
      {rows.length === 0 ? (
        <p className="muted">No prices recorded.</p>
      ) : (
        <table className="data">
          <tbody>
            {rows.map((p) => (
              <tr key={p.id}>
                <td>
                  {fmtDate(p.observed_on)}
                  <div className="small muted">{p.note}</div>
                </td>
                <td>
                  <Badge tone={p.price_type === 'Written quote' ? 'blue' : undefined}>{p.price_type}</Badge>
                </td>
                <td className="money">
                  {usd(p.price_cents, { blank: '—' })}
                  <div className="small muted">{p.delivery_cents === null ? 'delivery unknown' : `+ ${usd(p.delivery_cents)} delivery`}</div>
                </td>
                <td>
                  <StatusBadge value={p.status === 'Recorded' ? undefined : p.status} />
                  {p.price_type === 'Written quote' && p.status === 'Received' && (
                    <button
                      className="btn-sm"
                      onClick={async () => {
                        if (await quickUpdate('listing_prices', p, { status: 'Accepted', accepted_at: todayNY() }, toast, 'Quote accepted. No money is logged until you enter the actual bill.')) await quickUpdate('listings', listing, { status: 'Accepted' }, () => {});
                      }}
                    >
                      Accept
                    </button>
                  )}
                  {p.status === 'Accepted' && (
                    <Link className="btn btn-sm" to="/expenses?new=1">
                      Log the bill
                    </Link>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {adding && (
        <Modal
          title="Add a dated price"
          onClose={() => setAdding(false)}
          footer={
            <>
              <button
                className="btn-primary"
                disabled={!!err}
                onClick={async () => {
                  try {
                    await api('/api/t/listing_prices', { method: 'POST', body: { ...v, listing_id: listing.id, note: v.note || null } });
                    invalidate();
                    toast('Price saved');
                    setAdding(false);
                  } catch (e) {
                    toast((e as Error).message, 'error');
                  }
                }}
              >
                Save price
              </button>
              <button onClick={() => setAdding(false)}>Cancel</button>
            </>
          }
        >
          <div className="form-grid">
            {err && <div className="notice error span-2">{err}</div>}
            <Field label="Date" htmlFor="ph-d">
              <input id="ph-d" type="date" value={v.observed_on} onChange={(e) => setV({ ...v, observed_on: e.target.value })} />
            </Field>
            <Field label="Type" htmlFor="ph-t" help="Advertised = public listing. Written quote = sent to us in writing.">
              <select id="ph-t" value={v.price_type} onChange={(e) => setV({ ...v, price_type: e.target.value, status: e.target.value === 'Advertised' ? 'Recorded' : 'Received' })}>
                <option>Advertised</option>
                <option>Written quote</option>
              </select>
            </Field>
            <Field label="Price" htmlFor="ph-p">
              <MoneyInput id="ph-p" value={v.price_cents} onChange={(c) => setV({ ...v, price_cents: c })} />
            </Field>
            <Field label="Delivery" htmlFor="ph-del" help="Blank = unknown">
              <MoneyInput id="ph-del" value={v.delivery_cents} onChange={(c) => setV({ ...v, delivery_cents: c })} placeholder="Unknown" />
            </Field>
            {v.price_type === 'Written quote' && (
              <Field label="Status" htmlFor="ph-s">
                <select id="ph-s" value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}>
                  <option>Requested</option>
                  <option>Received</option>
                  <option>Declined</option>
                </select>
              </Field>
            )}
            <Field label="Note" htmlFor="ph-n" span>
              <input id="ph-n" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} placeholder="Who sent it, what it includes" />
            </Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ListingExtras({ row }: { row: any }) {
  const media = useApi<any[]>('/api/t/media');
  const research = useApi<any>(row.source_id ? `/api/t/research/${row.source_id}` : null);
  const [upload, setUpload] = useState(false);
  const photos = (media.data ?? []).filter((m) => m.listing_id === row.id);
  return (
    <>
      <PriceHistory listing={row} />
      <div className="card">
        <div className="card-head">
          <h3>Photos we own</h3>
          <button className="btn-sm" onClick={() => setUpload(true)}>
            <Icon name="upload" size={15} /> Add photo
          </button>
        </div>
        {photos.length === 0 ? (
          <p className="muted small">No photos yet. Add your own photos only; link to supplier images instead of copying them.</p>
        ) : (
          <div className="gallery" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))' }}>
            {photos.map((m) => (
              <Link key={m.id} to={`/media?open=${m.id}`} className="tile" style={{ textDecoration: 'none', color: 'inherit' }}>
                <MediaThumb m={m} />
                <div className="tile-body small">{m.title}</div>
              </Link>
            ))}
          </div>
        )}
      </div>
      <div className="card">
        <h3 style={{ marginBottom: 6 }}>Linked records</h3>
        <dl className="details">
          <dt>Research</dt>
          <dd>{research.data ? <Link to={`/research?open=${research.data.id}`}>{research.data.id} · {research.data.title}</Link> : row.source_id ?? '—'}</dd>
          <dt>Budget line</dt>
          <dd>{row.budget_id ? <Link to={`/budget?open=${encodeURIComponent(row.budget_id)}`}>{row.budget_id}</Link> : '—'}</dd>
          <dt>Listing link</dt>
          <dd>
            <ExternalLink href={row.url} />
          </dd>
        </dl>
      </div>
      {upload && <UploadDialog preset={{ listing_id: row.id, category: 'Original', rights_status: 'Owned', title: `${row.name} ${row.offer ?? ''}`.trim() }} onClose={() => setUpload(false)} />}
    </>
  );
}

function Compare({ rows, onClose }: { rows: any[]; onClose: () => void }) {
  const lines: [string, (l: any) => React.ReactNode][] = [
    ['Type', (l) => (l.kind === 'Supplier' ? 'Equipment to buy' : 'Competitor rental')],
    ['Offer', (l) => l.offer],
    ['Price', (l) => <>{usd(l.price_cents)} <Badge tone={l.verified_quote ? 'blue' : undefined}>{l.verified_quote ? 'Written quote' : 'Advertised'}</Badge></>],
    ['Delivery', (l) => (l.delivery_cents === null ? <Badge tone="amber">Unknown</Badge> : usd(l.delivery_cents))],
    ['Delivered total', (l) => (delivered(l) === null ? <span className="muted">Unknown until delivery is quoted</span> : <strong>{usd(delivered(l))}</strong>)],
    ['Hours / basis', (l) => [l.duration_hours && `${l.duration_hours} h`, l.basis].filter(Boolean).join(' · ') || '—'],
    ['Lead time', (l) => l.lead_time || '—'],
    ['Dimensions', (l) => l.dimensions || '—'],
    ['Parts', (l) => l.parts || '—'],
    ...FLAG_LABELS.map(([k, lab]) => [lab, (l: any) => <StatusBadge value={l[k]} />] as [string, (l: any) => React.ReactNode]),
    ['Status', (l) => <StatusBadge value={l.status} />],
    ['Last checked', (l) => fmtDate(l.last_checked)],
    ['Source', (l) => <ExternalLink href={l.url} />],
    ['Research', (l) => (l.source_id ? <Link to={`/research?open=${l.source_id}`}>{l.source_id}</Link> : '—')],
  ];
  return (
    <Drawer title="Compare listings" onClose={onClose} wide>
      <div className="table-wrap compare">
        <div className="table-scroll">
          <table className="data">
            <thead>
              <tr>
                <th></th>
                {rows.map((l) => (
                  <th key={l.id}>
                    {l.name}
                    <div className="small muted">{l.id}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map(([label, f]) => (
                <tr key={label}>
                  <td>{label}</td>
                  {rows.map((l) => (
                    <td key={l.id}>{f(l)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Drawer>
  );
}

export default function Listings() {
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useOpenParam();
  const [archived, setArchived] = useState(false);
  const { data, error, reload } = useApi<any[]>(`/api/t/listings${archived ? '?archived=1' : ''}`);
  const packages = useApi<any[]>('/api/t/packages');
  const [tab, setTab] = useState<'Supplier' | 'Competitor' | 'Ours'>((params.get('tab') as any) ?? 'Supplier');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [comparing, setComparing] = useState(false);
  const toast = useToast();
  const creating = params.get('new') === '1';
  const open = openId ? data?.find((l) => l.id === openId) : null;
  const rows = useMemo(() => (data ?? []).filter((l) => l.kind === tab && (!q || [l.id, l.name, l.offer, l.basis, l.notes, l.source_id].join(' ').toLowerCase().includes(q.toLowerCase()))), [data, tab, q]);
  if (error) return <ErrorBox error={error} retry={reload} />;
  const toggle = (r: any) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(r.id)) n.delete(r.id);
      else if (n.size >= 3) toast('Compare up to three at a time.', 'error');
      else n.add(r.id);
      return n;
    });

  return (
    <>
      <PageHead
        title="Listings"
        intro="Equipment to buy, competitors’ rentals and our own draft offers. Advertised prices and written quotes are labeled separately. Unknown shipping stays unknown."
        actions={
          <>
            <button disabled={selected.size < 2} onClick={() => setComparing(true)}>
              Compare {selected.size ? `(${selected.size})` : ''}
            </button>
            <button className="btn-primary" onClick={() => setParams({ new: '1' })}>
              <Icon name="plus" size={16} /> Save listing
            </button>
          </>
        }
      />
      <Tabs
        label="Listing type"
        value={tab}
        onChange={(t) => {
          setTab(t);
          setSelected(new Set());
        }}
        items={[
          { value: 'Supplier', label: 'Equipment to buy', count: data?.filter((l) => l.kind === 'Supplier').length },
          { value: 'Competitor', label: 'Competitor rentals', count: data?.filter((l) => l.kind === 'Competitor').length },
          { value: 'Ours', label: 'Our draft offers', count: packages.data?.length },
        ]}
      />
      {tab === 'Ours' ? (
        <div className="grid grid-3">
          {(packages.data ?? []).map((p) => (
            <div className="card" key={p.id}>
              <div className="card-head">
                <h3>{PACKAGE_LABEL[p.id] ?? p.name}</h3>
                <Badge tone="amber">Draft price</Badge>
              </div>
              <div className="figure-value">{usd(p.price_cents)}</div>
              <div className="small muted">{p.duration_hours} hours · pre-tax · local delivery, setup and pickup included</div>
              <p style={{ marginTop: 8 }}>{p.scope}</p>
              {p.id === 'Duo' && <p className="small muted">{DUO_HELP} Saves {usd((packages.data ?? []).filter((x) => x.id !== 'Duo').reduce((s, x) => s + (x.price_cents ?? 0), 0) - p.price_cents)} versus booking both separately.</p>}
              <Link to="/pricing" className="small">
                Edit price and costs in Pricing
              </Link>
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="toolbar">
            <input type="search" placeholder="Search name, offer, ID" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search listings" />
            <label className="row small">
              <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archived
            </label>
            <span className="small muted">Tick up to three to compare.</span>
            <span className="spacer" />
            <button
              className="btn-sm"
              onClick={() =>
                downloadCSV(`hds-listings-${tab.toLowerCase()}-${todayNY()}.csv`, rows, [
                  { key: 'id', label: 'ID' },
                  { key: 'name', label: 'Name' },
                  { key: 'offer', label: 'Offer' },
                  { key: 'price', label: 'Price (USD)', format: (r) => (r.price_cents === null ? '' : r.price_cents / 100) },
                  { key: 'price_type', label: 'Price type', format: (r) => (r.verified_quote ? 'Written quote' : 'Advertised') },
                  { key: 'delivery', label: 'Delivery (USD)', format: (r) => (r.delivery_cents === null ? 'Unknown' : r.delivery_cents / 100) },
                  { key: 'basis', label: 'Basis' },
                  { key: 'status', label: 'Status' },
                  { key: 'budget_id', label: 'Budget ID' },
                  { key: 'source_id', label: 'Research ID' },
                  { key: 'url', label: 'Link' },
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
              <Empty title="No listings here yet" actions={<button className="btn-primary" onClick={() => setParams({ new: '1' })}>Save listing</button>} />
            </div>
          ) : (
            <DataTable
              caption="Listings"
              rows={rows}
              selected={selected}
              onToggleSelect={toggle}
              onRowClick={(r) => setOpenId(r.id)}
              columns={[
                { key: 'id', label: 'ID', hideSm: true },
                { key: 'name', label: 'Name', primary: true, render: (r) => <span className="row-title">{r.name} <span className="muted">· {r.offer}</span></span> },
                { key: 'price_cents', label: 'Price', money: true, render: (r) => usd(r.price_cents) },
                { key: 'type', label: 'Price type', render: (r) => <Badge tone={r.verified_quote ? 'blue' : undefined}>{r.verified_quote ? 'Written quote' : 'Advertised'}</Badge> },
                { key: 'delivery_cents', label: 'Delivery', money: true, render: (r) => (r.delivery_cents === null ? <span className="muted">Unknown</span> : usd(r.delivery_cents)) },
                { key: 'basis', label: 'Basis', hideSm: true, render: (r) => <span className="cell-clip">{r.basis}</span> },
                ...(tab === 'Supplier'
                  ? [
                      {
                        key: 'flags',
                        label: 'Checks',
                        render: (r: any) => {
                          const open = FLAG_LABELS.filter(([k]) => r[k] !== 'OK');
                          return open.length ? <span className="badge badge-amber" title={open.map(([, l]) => l).join(', ')}>{open.length} to verify</span> : <Badge tone="green">Verified</Badge>;
                        },
                      },
                      { key: 'budget_id', label: 'Budget', hideSm: true },
                    ]
                  : []),
                { key: 'status', label: 'Status', render: (r) => <StatusBadge value={r.status} /> },
              ]}
            />
          )}
        </>
      )}
      {comparing && <Compare rows={(data ?? []).filter((l) => selected.has(l.id))} onClose={() => setComparing(false)} />}
      {(creating || open) && (
        <RecordDrawer
          table="listings"
          record={open ?? null}
          fields={FIELDS}
          title={open ? `${open.name} · ${open.offer ?? ''}` : 'Save listing'}
          defaults={{ kind: tab === 'Competitor' ? 'Competitor' : 'Supplier', status: 'Researching', last_checked: todayNY(), flag_supports: 'Unknown', flag_transport: 'Unknown', flag_lettering: 'Unknown', flag_reuse: 'Unknown' }}
          onClose={() => {
            setOpenId(null);
            setParams(tab !== 'Supplier' ? { tab } : {});
          }}
          onSaved={(row) => !open && setOpenId(row.id)}
          wide
          extra={(row) => <ListingExtras row={row} />}
        />
      )}
    </>
  );
}
