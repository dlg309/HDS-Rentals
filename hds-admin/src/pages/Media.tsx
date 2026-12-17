import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, downloadPrivate, fetchPrivateBlob, invalidate, useApi } from '../lib/api';
import { useApp, PACKAGE_LABEL } from '../lib/app';
import { bytes, downloadCSV, fmtDate, todayNY } from '../lib/format';
import { PageHead } from '../components/Layout';
import { useOpenParam } from '../components/DataTable';
import { Badge, Empty, ErrorBox, ExternalLink, Field, Loading, Modal, Tabs, useToast } from '../components/ui';
import { RecordDrawer, type FieldDef } from '../components/RecordForm';
import { Icon } from '../components/Icon';

const CATEGORIES = [
  { value: 'Original', label: 'Originals', help: 'Photos and recordings we made and own' },
  { value: 'Proof', label: 'Approved proofs', help: 'Cover designs and greetings for approval' },
  { value: 'Delivery', label: 'Private deliveries', help: 'Files for a client, shared only by expiring link' },
  { value: 'Inspiration', label: 'Inspiration links', help: 'Links to other people’s work — never copied' },
  { value: 'Receipt', label: 'Receipts', help: 'Bills and receipts for expenses' },
  { value: 'Reference', label: 'Reference documents', help: 'Terms, certificates, manuals' },
] as const;
const USES = ['Internal', 'Client delivery', 'Marketing'];
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/heic,audio/mpeg,audio/wav,audio/mp4,audio/x-m4a,video/mp4,video/quicktime,video/webm,application/pdf';

/** Fetch a private file with the admin's credentials and show it from memory (no public links). */
export function useFileUrl(id: string | null, enabled = true) {
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    if (!id || !enabled) return;
    let revoked = false;
    let u: string | null = null;
    fetchPrivateBlob(`/api/files/${id}`)
      .then((b) => {
        if (revoked) return;
        u = URL.createObjectURL(b);
        setUrl(u);
      })
      .catch(() => setErr(true));
    return () => {
      revoked = true;
      if (u) URL.revokeObjectURL(u);
    };
  }, [id, enabled]);
  return { url, err };
}

export function MediaThumb({ m }: { m: any }) {
  const isPhoto = m.kind === 'Photo' && m.mime !== 'image/heic';
  const { url } = useFileUrl(m.id, isPhoto && !!m.storage_key);
  return (
    <div className="thumb">
      {isPhoto && url ? <img src={url} alt="" loading="lazy" /> : <Icon name={m.kind === 'Audio' ? 'audio' : m.kind === 'Video' ? 'video' : m.kind === 'Link' ? 'link' : 'file'} size={34} />}
    </div>
  );
}

function Preview({ m }: { m: any }) {
  const { url, err } = useFileUrl(m.id, !!m.storage_key);
  if (m.kind === 'Link')
    return (
      <div className="card">
        <ExternalLink href={m.url}>Open the original page</ExternalLink>
        <p className="small muted" style={{ marginTop: 6 }}>
          Inspiration stays a link. We do not store copies of other people’s photos.
        </p>
      </div>
    );
  if (err) return <div className="notice error">The file could not be loaded. If it was deleted, restore it from the file backup.</div>;
  if (!url) return <div className="preview" style={{ color: '#fff' }}>Loading preview…</div>;
  return (
    <div className="preview">
      {m.kind === 'Photo' && m.mime !== 'image/heic' && <img src={url} alt={m.title} />}
      {m.kind === 'Audio' && <audio controls src={url} />}
      {m.kind === 'Video' && <video controls src={url} />}
      {m.kind === 'PDF' && <iframe src={url} title={m.title} sandbox="" />}
      {m.mime === 'image/heic' && <p style={{ color: '#fff' }}>HEIC preview is not supported in most browsers. Download to view.</p>}
    </div>
  );
}

export function UploadDialog({ preset, expenseId, onClose }: { preset?: Record<string, any>; expenseId?: string; onClose: () => void }) {
  const toast = useToast();
  const bookings = useApi<any[]>('/api/t/bookings');
  const listings = useApi<any[]>('/api/t/listings');
  const { meta } = useApp();
  const [files, setFiles] = useState<File[]>([]);
  const [mode, setMode] = useState<'file' | 'link'>(preset?.category === 'Inspiration' ? 'link' : 'file');
  const [v, setV] = useState<any>({ category: 'Original', rights_status: 'Owned', permitted_uses: ['Internal'], approval: 'Pending', ...preset });
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: string, val: any) => setV((x: any) => ({ ...x, [k]: val }));
  const shots: string[] = meta.media_shot_list ?? [];

  async function submit() {
    setErr('');
    if (mode === 'link') {
      if (!/^https?:\/\//.test(url)) return setErr('Enter the full link starting with https://');
      setBusy(true);
      try {
        await api('/api/media/link', { method: 'POST', body: { ...v, url, category: v.category === 'Inspiration' || v.category === 'Reference' ? v.category : 'Inspiration' } });
        invalidate();
        toast('Link saved');
        onClose();
      } catch (e) {
        setErr((e as Error).message);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!files.length) return setErr('Choose a file.');
    setBusy(true);
    let ok = 0;
    for (const f of files) {
      const fd = new FormData();
      fd.append('file', f);
      for (const [k, val] of Object.entries(v)) {
        if (val === null || val === undefined || val === '') continue;
        if (k === 'title' && files.length > 1) continue;
        fd.append(k, Array.isArray(val) ? val.join(',') : String(val));
      }
      if (expenseId) fd.append('expense_id', expenseId);
      try {
        await api('/api/media/upload', { method: 'POST', body: fd });
        ok++;
      } catch (e) {
        setErr(`${f.name}: ${(e as Error).message}`);
      }
    }
    setBusy(false);
    invalidate();
    if (ok) toast(`${ok} file${ok > 1 ? 's' : ''} uploaded privately`);
    if (ok === files.length) onClose();
  }

  return (
    <Modal
      title={expenseId ? 'Attach receipt' : 'Upload media'}
      onClose={onClose}
      footer={
        <>
          <button className="btn-primary" disabled={busy} onClick={submit}>
            {busy ? 'Uploading…' : mode === 'link' ? 'Save link' : 'Upload'}
          </button>
          <button onClick={onClose}>Cancel</button>
        </>
      }
    >
      <div className="form-grid">
        {err && (
          <div className="notice error span-2" role="alert">
            {err}
          </div>
        )}
        {!expenseId && (
          <div className="span-2 segmented" role="group" aria-label="What are you adding">
            <button aria-pressed={mode === 'file'} onClick={() => setMode('file')}>
              Our file
            </button>
            <button
              aria-pressed={mode === 'link'}
              onClick={() => {
                setMode('link');
                set('category', 'Inspiration');
              }}
            >
              Inspiration link
            </button>
          </div>
        )}
        {mode === 'file' ? (
          <Field label="File" htmlFor="up-f" span help="Photos, audio, video or PDF. Files are stored privately under a random name. Size limits: photos and PDFs 25 MB, MP3/M4A 100 MB, WAV and video 200 MB.">
            <input id="up-f" type="file" multiple={!expenseId} accept={ACCEPT} onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
          </Field>
        ) : (
          <Field label="Link to the original" htmlFor="up-u" span>
            <input id="up-u" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
          </Field>
        )}
        {files.length <= 1 && (
          <Field label="Title" htmlFor="up-t" span>
            <input id="up-t" value={v.title ?? ''} onChange={(e) => set('title', e.target.value)} placeholder={files[0]?.name ?? 'Short description'} />
          </Field>
        )}
        {mode === 'file' && !expenseId && (
          <Field label="Collection" htmlFor="up-c">
            <select id="up-c" value={v.category} onChange={(e) => set('category', e.target.value)}>
              {CATEGORIES.filter((c) => c.value !== 'Inspiration').map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Product" htmlFor="up-p">
          <select id="up-p" value={v.product ?? ''} onChange={(e) => set('product', e.target.value || null)}>
            <option value="">— None —</option>
            {Object.entries(PACKAGE_LABEL).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Event" htmlFor="up-b">
          <select id="up-b" value={v.booking_id ?? ''} onChange={(e) => set('booking_id', e.target.value || null)}>
            <option value="">— None —</option>
            {(bookings.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.customer_name} · {b.event_date ?? 'no date'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Listing" htmlFor="up-l">
          <select id="up-l" value={v.listing_id ?? ''} onChange={(e) => set('listing_id', e.target.value || null)}>
            <option value="">— None —</option>
            {(listings.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.id} · {l.name} {l.offer}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Theme" htmlFor="up-th">
          <input id="up-th" value={v.theme ?? ''} onChange={(e) => set('theme', e.target.value)} placeholder="Wedding, sweet 16…" />
        </Field>
        {mode === 'file' && v.category === 'Original' && (
          <Field label="Fills needed shot" htmlFor="up-s">
            <select id="up-s" value={v.shot_index ?? ''} onChange={(e) => set('shot_index', e.target.value || null)}>
              <option value="">— None —</option>
              {shots.map((s, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}. {s}
                </option>
              ))}
            </select>
          </Field>
        )}
        {mode === 'file' && (
          <>
            <Field label="Who owns the rights" htmlFor="up-r" help="Needed before any public use.">
              <select id="up-r" value={v.rights_status} onChange={(e) => set('rights_status', e.target.value)}>
                {['Owned', 'Client consent', 'Licensed', 'Unknown'].map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </Field>
            <fieldset className="span-2" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="small" style={{ fontWeight: 500, color: 'var(--ink-2)' }}>
                Allowed use
              </legend>
              <div className="row">
                {USES.map((u) => (
                  <label key={u} className="row small" style={{ gap: 6 }}>
                    <input type="checkbox" checked={v.permitted_uses.includes(u)} onChange={(e) => set('permitted_uses', e.target.checked ? [...v.permitted_uses, u] : v.permitted_uses.filter((x: string) => x !== u))} />
                    {u}
                  </label>
                ))}
              </div>
            </fieldset>
            <Field label="Delete after" htmlFor="up-da" help="Agreed deletion date for client files.">
              <input id="up-da" type="date" value={v.delete_after ?? ''} onChange={(e) => set('delete_after', e.target.value || null)} />
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}

const DETAIL_FIELDS: FieldDef[] = [
  { key: 'title', label: 'Title', type: 'text', required: true, span: true },
  { key: 'category', label: 'Collection', type: 'select', options: CATEGORIES.map((c) => ({ value: c.value, label: c.label })), required: true },
  { key: 'approval', label: 'Approval', type: 'select', options: ['Pending', 'Approved', 'Rejected'], required: true },
  { key: 'booking_id', label: 'Event', type: 'ref', ref: { table: 'bookings', label: (r) => `${r.customer_name} · ${r.event_date ?? 'no date'}` } },
  { key: 'listing_id', label: 'Listing', type: 'ref', ref: { table: 'listings', label: (r) => `${r.id} · ${r.name}` } },
  { key: 'product', label: 'Product', type: 'select', options: ['Magazine', 'Audio', 'Duo'] },
  { key: 'theme', label: 'Theme', type: 'text' },
  { key: 'shot_index', label: 'Needed shot number (1–8)', type: 'number' },
  { key: 'version_label', label: 'Version', type: 'text', placeholder: 'Proof 2' },
  { key: 'sec', label: 'Rights and privacy', type: 'section' },
  { key: 'rights_status', label: 'Rights', type: 'select', options: ['Unknown', 'Owned', 'Licensed', 'Client consent', 'Denied', 'Expired'], required: true },
  { key: 'creator', label: 'Creator', type: 'text' },
  { key: 'permitted_uses', label: 'Allowed uses', type: 'tags', placeholder: 'Internal, Client delivery, Marketing' },
  { key: 'expires_at', label: 'Permission expires', type: 'date' },
  { key: 'delete_after', label: 'Delete after', type: 'date' },
  { key: 'rights_note', label: 'Rights record', type: 'textarea', span: true, help: 'Who gave permission, when, and for what.' },
  { key: 'public_collection', label: 'Include in public collection (marketing)', type: 'checkbox', span: true, help: 'Requires owned or licensed rights, Marketing use, approval and client permission. Nothing is ever published automatically.' },
];

export default function Media() {
  const [params, setParams] = useSearchParams();
  const [openId, setOpenId] = useOpenParam();
  const [archived, setArchived] = useState(false);
  const { data, error, reload } = useApi<any[]>(`/api/t/media${archived ? '?archived=1' : ''}`);
  const bookings = useApi<any[]>('/api/t/bookings?archived=all');
  const { meta } = useApp();
  const [cat, setCat] = useState<string>(params.get('cat') ?? 'Original');
  const [product, setProduct] = useState('');
  const [booking, setBooking] = useState('');
  const [use, setUse] = useState('');
  const [theme, setTheme] = useState('');
  const [uploadPreset, setUploadPreset] = useState<Record<string, any> | null>(params.get('new') === '1' ? {} : null);
  useEffect(() => {
    if (params.get('new') === '1') setUploadPreset({ category: cat === 'Inspiration' ? 'Inspiration' : cat });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  const shots: string[] = meta.media_shot_list ?? [];
  const rows = useMemo(
    () =>
      (data ?? []).filter(
        (m) => m.category === cat && (!product || m.product === product) && (!booking || m.booking_id === booking) && (!use || m.permitted_uses?.includes(use)) && (!theme || (m.theme ?? '').toLowerCase().includes(theme.toLowerCase())),
      ),
    [data, cat, product, booking, use, theme],
  );
  if (error) return <ErrorBox error={error} retry={reload} />;
  const open = openId ? data?.find((m) => m.id === openId) : null;
  const shotDone = (i: number) => (data ?? []).find((m) => m.shot_index === i + 1 && m.kind !== 'Link');
  const allShots = shots.every((_, i) => shotDone(i));
  const meta1 = CATEGORIES.find((c) => c.value === cat);

  return (
    <>
      <PageHead
        title="Media"
        intro="Private photos, recordings, videos and PDFs. Inspiration links, our originals, approved proofs and client deliveries are kept apart. Nothing is shared or published automatically."
        actions={
          <button className="btn-primary" onClick={() => setUploadPreset({ category: cat })}>
            <Icon name="upload" size={16} /> Upload media
          </button>
        }
      />
      {!allShots && shots.length > 0 && (
        <section className="card" style={{ marginBottom: 16 }} aria-labelledby="shots">
          <div className="card-head">
            <h3 id="shots">Eight shots we still need</h3>
            <span className="small muted">
              {shots.filter((_, i) => shotDone(i)).length} of {shots.length} taken
            </span>
          </div>
          <div className="gallery" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
            {shots.map((s, i) => {
              const d = shotDone(i);
              return (
                <div key={i} className={`shot ${d ? 'done' : ''}`}>
                  <strong className="small">Shot {i + 1}</strong>
                  <span>{s}</span>
                  {d ? (
                    <button className="btn-link small" style={{ alignSelf: 'flex-start' }} aria-label={`View photo for shot ${i + 1}`} onClick={() => setOpenId(d.id)}>
                      View photo
                    </button>
                  ) : (
                    <button className="btn-sm" style={{ alignSelf: 'flex-start' }} aria-label={`Upload shot ${i + 1}`} onClick={() => setUploadPreset({ category: 'Original', shot_index: i + 1, rights_status: 'Owned', title: s })}>
                      Upload
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
      <Tabs label="Collections" value={cat} onChange={setCat} items={CATEGORIES.map((c) => ({ value: c.value, label: c.label, count: data?.filter((m) => m.category === c.value).length }))} />
      <p className="small muted" style={{ marginTop: -6 }}>
        {meta1?.help}
      </p>
      <div className="toolbar">
        <select value={product} onChange={(e) => setProduct(e.target.value)} aria-label="Product">
          <option value="">Any product</option>
          {Object.entries(PACKAGE_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select value={booking} onChange={(e) => setBooking(e.target.value)} aria-label="Event">
          <option value="">Any event</option>
          {(bookings.data ?? []).map((b) => (
            <option key={b.id} value={b.id}>
              {b.customer_name}
            </option>
          ))}
        </select>
        <select value={use} onChange={(e) => setUse(e.target.value)} aria-label="Allowed use">
          <option value="">Any allowed use</option>
          {USES.map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
        <input className="grow" placeholder="Theme" value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme" />
        <label className="row small">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Archived
        </label>
        <span className="spacer" />
        <button
          className="btn-sm"
          disabled={!rows.length}
          onClick={() =>
            downloadCSV(`hds-media-${todayNY()}.csv`, rows, [
              { key: 'id', label: 'ID' },
              { key: 'title', label: 'Title' },
              { key: 'category', label: 'Collection' },
              { key: 'kind', label: 'Kind' },
              { key: 'product', label: 'Product' },
              { key: 'theme', label: 'Theme' },
              { key: 'booking_id', label: 'Event' },
              { key: 'listing_id', label: 'Listing' },
              { key: 'rights_status', label: 'Rights' },
              { key: 'permitted_uses', label: 'Allowed uses' },
              { key: 'approval', label: 'Approval' },
              { key: 'delete_after', label: 'Delete after' },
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
          <Empty title={`No ${meta1?.label.toLowerCase()} yet`} actions={<button className="btn-primary" onClick={() => setUploadPreset({ category: cat })}>{cat === 'Inspiration' ? 'Save a link' : 'Upload'}</button>}>
            {meta1?.help}.
          </Empty>
        </div>
      ) : (
        <div className="gallery">
          {rows.map((m) => (
            <button key={m.id} className="tile" onClick={() => setOpenId(m.id)}>
              <MediaThumb m={m} />
              <div className="tile-body">
                <div className="tile-title">{m.title}</div>
                <div className="small muted">
                  {m.kind} · {m.kind === 'Link' ? 'link' : bytes(m.size_bytes)}
                </div>
                <div className="row" style={{ gap: 4, marginTop: 4 }}>
                  {m.approval === 'Approved' && <Badge tone="green">Approved</Badge>}
                  {m.public_collection && <Badge tone="blue">Public</Badge>}
                  {m.rights_status === 'Unknown' && <Badge tone="amber">Rights?</Badge>}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
      {open && (
        <RecordDrawer
          table="media"
          record={open}
          fields={DETAIL_FIELDS}
          title={open.title}
          wide
          onClose={() => setOpenId(null)}
          extra={(row) => (
            <div className="stack">
              <Preview m={row} />
              <dl className="details">
                <dt>File</dt>
                <dd>
                  {row.kind} · {row.mime ?? 'link'} · {bytes(row.size_bytes)} · uploaded {fmtDate(row.created_at)}
                </dd>
                {row.checksum && (
                  <>
                    <dt>Checksum</dt>
                    <dd className="small" style={{ wordBreak: 'break-all' }}>
                      {row.checksum}
                    </dd>
                  </>
                )}
                {row.booking_id && (
                  <>
                    <dt>Event</dt>
                    <dd>
                      <Link to={`/bookings/${row.booking_id}`}>Open booking</Link>
                    </dd>
                  </>
                )}
                {row.listing_id && (
                  <>
                    <dt>Listing</dt>
                    <dd>
                      <Link to={`/listings?open=${row.listing_id}`}>{row.listing_id}</Link>
                    </dd>
                  </>
                )}
              </dl>
              {row.storage_key && (
                <button className="btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => downloadPrivate(`/api/files/${row.id}?download=1`, `${row.title}.${String(row.storage_key).split('.').pop()}`)}>
                  <Icon name="download" size={15} /> Download original
                </button>
              )}
            </div>
          )}
        />
      )}
      {uploadPreset && (
        <UploadDialog
          preset={uploadPreset}
          onClose={() => {
            setUploadPreset(null);
            if (params.get('new')) setParams({});
          }}
        />
      )}
    </>
  );
}
