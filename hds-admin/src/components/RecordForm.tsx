import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, invalidate, save, useApi } from '../lib/api';
import { useApp } from '../lib/app';
import { fmtDateTime, usd } from '../lib/format';
import { Drawer, Field, MoneyInput, useToast, Confirm, Tabs } from './ui';
import { Icon } from './Icon';

export type FieldType = 'text' | 'textarea' | 'money' | 'date' | 'time' | 'datetime' | 'number' | 'select' | 'checkbox' | 'url' | 'member' | 'ref' | 'tags' | 'percent' | 'section';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  options?: (string | { value: string; label: string })[];
  required?: boolean;
  help?: ReactNode;
  span?: boolean;
  ref?: { table: string; label: (r: any) => string; filter?: (r: any) => boolean };
  placeholder?: string;
  readOnly?: boolean;
  step?: string;
}

type Values = Record<string, any>;

function isEmpty(v: unknown) {
  return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
}

function RefSelect({ id, def, value, onChange, invalid }: { id: string; def: FieldDef; value: any; onChange: (v: any) => void; invalid?: boolean }) {
  const { data } = useApi<any[]>(`/api/t/${def.ref!.table}`);
  const rows = (data ?? []).filter((r) => (def.ref!.filter ? def.ref!.filter(r) : true) || r.id === value);
  return (
    <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} aria-invalid={invalid}>
      <option value="">— None —</option>
      {rows.map((r) => (
        <option key={r.id} value={r.id}>
          {def.ref!.label(r)}
        </option>
      ))}
    </select>
  );
}

export function FieldInput({ def, value, onChange, invalid }: { def: FieldDef; value: any; onChange: (v: any) => void; invalid?: boolean }) {
  const id = useId();
  const { members } = useApp();
  let input: ReactNode;
  switch (def.type) {
    case 'textarea':
      input = <textarea id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} placeholder={def.placeholder} readOnly={def.readOnly} />;
      break;
    case 'money':
      input = <MoneyInput id={id} value={value} onChange={onChange} invalid={invalid} placeholder={def.placeholder} />;
      break;
    case 'percent':
      input = (
        <div className="inline-input">
          <input id={id} inputMode="decimal" value={value === null || value === undefined ? '' : +(value * 100).toFixed(4)} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value) / 100)} aria-invalid={invalid} />
          <span>%</span>
        </div>
      );
      break;
    case 'number':
      input = <input id={id} type="number" step={def.step ?? 'any'} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} aria-invalid={invalid} />;
      break;
    case 'date':
      input = <input id={id} type="date" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} aria-invalid={invalid} />;
      break;
    case 'time':
      input = <input id={id} type="time" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} aria-invalid={invalid} />;
      break;
    case 'url':
      input = <input id={id} type="url" value={value ?? ''} placeholder="https://" onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} />;
      break;
    case 'checkbox':
      return (
        <div className={`field field-check ${def.span ? 'span-2' : ''}`}>
          <input id={id} type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
          <label htmlFor={id}>{def.label}</label>
          {def.help && <span className="help muted small">{def.help}</span>}
        </div>
      );
    case 'select':
      input = (
        <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} aria-invalid={invalid}>
          {!def.required && <option value="">— None —</option>}
          {(def.options ?? []).map((o) => {
            const v = typeof o === 'string' ? o : o.value;
            const l = typeof o === 'string' ? o : o.label;
            return (
              <option key={v} value={v}>
                {l}
              </option>
            );
          })}
        </select>
      );
      break;
    case 'member':
      input = (
        <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Unassigned</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.display_name}
              {!m.active ? ' (removed)' : ''}
            </option>
          ))}
        </select>
      );
      break;
    case 'ref':
      input = <RefSelect id={id} def={def} value={value} onChange={onChange} invalid={invalid} />;
      break;
    case 'tags':
      input = (
        <input
          id={id}
          value={Array.isArray(value) ? value.join(', ') : value ?? ''}
          onChange={(e) => onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))}
          placeholder={def.placeholder ?? 'Comma separated'}
        />
      );
      break;
    default:
      input = <input id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid} placeholder={def.placeholder} readOnly={def.readOnly} />;
  }
  return (
    <Field label={<>{def.label}{def.required && <span aria-hidden> *</span>}</>} help={def.help} error={invalid ? `${def.label} is required.` : null} span={def.span} htmlFor={id}>
      {input}
    </Field>
  );
}

const display = (v: unknown) => {
  if (v === null || v === undefined || v === '') return 'empty';
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

export function History({ table, id }: { table: string; id: string }) {
  const { data, error } = useApi<any[]>(`/api/audit/${table}/${encodeURIComponent(id)}`);
  if (error) return <div className="notice error">{error.message}</div>;
  if (!data) return <div className="muted">Loading history…</div>;
  if (!data.length) return <div className="muted">No changes recorded yet.</div>;
  return (
    <ul className="history">
      {data.map((h) => (
        <li key={h.id}>
          <strong>{h.actor}</strong> {h.action === 'create' ? 'created this record' : h.action === 'archive' ? 'archived this record' : 'changed'} <span className="muted">· {fmtDateTime(h.at)}</span>
          {h.changed && (
            <div className="changes">
              {Object.entries(h.changed as Record<string, { from: unknown; to: unknown }>)
                .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${k.endsWith('_cents') ? usd(v.from as number, { blank: 'empty' }) : display(v.from)} → ${k.endsWith('_cents') ? usd(v.to as number, { blank: 'empty' }) : display(v.to)}`)
                .join(' · ')}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

export interface RecordDrawerProps {
  table: string;
  record: Values | null;
  fields: FieldDef[];
  title: string;
  sub?: ReactNode;
  defaults?: Values;
  onClose: () => void;
  onSaved?: (row: Values) => void;
  /** Extra panels shown under the form for existing records (links, photos, price history...). */
  extra?: (row: Values) => ReactNode;
  wide?: boolean;
  canArchive?: boolean;
  saveLabel?: string;
}

export function RecordDrawer({ table, record, fields, title, sub, defaults, onClose, onSaved, extra, wide, canArchive = true, saveLabel }: RecordDrawerProps) {
  const toast = useToast();
  const { memberName } = useApp();
  const [row, setRow] = useState<Values | null>(record);
  const [values, setValues] = useState<Values>(() => ({ ...(defaults ?? {}), ...(record ?? {}) }));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Values | null>(null);
  const [tab, setTab] = useState<'details' | 'history'>('details');
  const [askArchive, setAskArchive] = useState(false);
  // When a newer copy arrives while the form is open (for example a quote was just accepted),
  // fields the admin has not touched take the new values. If the newer copy changed a field the
  // admin is editing, the form keeps its starting version so saving shows the conflict screen.
  const edited = useRef(new Set<string>());
  const rowRef = useRef<Values | null>(record);
  useEffect(() => {
    const prev = rowRef.current;
    if (!record) return;
    if (prev && prev.id === record.id && edited.current.size) {
      const same = (k: string) => JSON.stringify(prev[k] ?? null) === JSON.stringify(record[k] ?? null);
      if (![...edited.current].every(same)) return;
      setValues((v) => ({ ...(defaults ?? {}), ...record, ...Object.fromEntries([...edited.current].map((k) => [k, v[k]])) }));
    } else {
      setValues({ ...(defaults ?? {}), ...record });
    }
    rowRef.current = record;
    setRow(record);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record]);

  const changed = useMemo(() => {
    const out: Values = {};
    for (const f of fields) {
      if (f.type === 'section' || f.readOnly) continue;
      const a = values[f.key];
      const b = row?.[f.key];
      if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) out[f.key] = a ?? null;
    }
    return out;
  }, [values, row, fields]);

  const missing = fields.filter((f) => f.required && isEmpty(values[f.key])).map((f) => f.key);
  const dirty = Object.keys(changed).length > 0;

  async function submit(overwriteVersion?: number) {
    setTouched(true);
    if (missing.length) {
      setError('Fill in the required fields marked with *.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      let saved: Values;
      if (!row) {
        const payload: Values = {};
        for (const f of fields) if (f.type !== 'section' && !isEmpty(values[f.key])) payload[f.key] = values[f.key];
        for (const [k, v] of Object.entries(defaults ?? {})) if (payload[k] === undefined) payload[k] = v;
        saved = await save.create(table, payload);
      } else {
        saved = await save.update(table, row.id, overwriteVersion ?? row.version, changed);
      }
      setRow(saved);
      edited.current.clear();
      rowRef.current = saved;
      setValues({ ...saved });
      setConflict(null);
      invalidate();
      toast(row ? 'Changes saved' : 'Saved');
      onSaved?.(saved);
    } catch (e) {
      const err = e as ApiError;
      if (err.status === 409 && err.body?.reason === 'version_conflict') {
        const current: Values = err.body.current;
        const theirs = fields.filter((f) => f.type !== 'section' && JSON.stringify(current[f.key] ?? null) !== JSON.stringify(row?.[f.key] ?? null)).map((f) => f.key);
        const overlap = theirs.some((k) => k in changed);
        if (row && overwriteVersion === undefined && !overlap) {
          // The newer copy changed other fields only: apply these edits on top of it.
          try {
            const saved = await save.update(table, row.id, current.version, changed);
            setRow(saved);
            edited.current.clear();
            rowRef.current = saved;
            setValues({ ...saved });
            setConflict(null);
            invalidate();
            toast('Changes saved');
            onSaved?.(saved);
            return;
          } catch (e2) {
            const err2 = e2 as ApiError;
            if (err2.status === 409 && err2.body?.current) setConflict(err2.body.current);
            else setError(err2.message);
            return;
          }
        }
        setConflict(current);
      } else setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function setArchived(archived: boolean) {
    if (!row) return;
    try {
      const saved = await save.update(table, row.id, row.version, { archived });
      setRow(saved);
      edited.current.clear();
      rowRef.current = saved;
      setValues({ ...saved });
      invalidate();
      toast(archived ? 'Archived. Find it again with the Archived filter.' : 'Restored');
      if (archived) onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const conflictFields = conflict ? fields.filter((f) => f.type !== 'section' && JSON.stringify(conflict[f.key] ?? null) !== JSON.stringify(row?.[f.key] ?? null)) : [];

  return (
    <Drawer
      title={title}
      sub={
        sub ??
        (row?.updated_at ? (
          <>
            {row.id} · Last changed by {memberName(row.updated_by)} · {fmtDateTime(row.updated_at)}
            {row.archived && <strong> · Archived</strong>}
          </>
        ) : null)
      }
      onClose={() => {
        if (dirty && !window.confirm('Discard unsaved changes?')) return;
        onClose();
      }}
      wide={wide}
      footer={
        tab === 'details' ? (
          <>
            <button className="btn-primary" disabled={busy || (!!row && !dirty)} onClick={() => submit()}>
              {busy ? 'Saving…' : saveLabel ?? (row ? 'Save changes' : 'Save')}
            </button>
            <button onClick={onClose}>{row && !dirty ? 'Close' : 'Cancel'}</button>
            <span className="spacer" style={{ flex: 1 }} />
            {row && canArchive && 'archived' in row && (
              <button className="btn-ghost" onClick={() => (row.archived ? setArchived(false) : setAskArchive(true))}>
                <Icon name="archive" size={16} /> {row.archived ? 'Restore' : 'Archive'}
              </button>
            )}
          </>
        ) : undefined
      }
    >
      {row && (
        <Tabs
          label="Record views"
          value={tab}
          onChange={setTab}
          items={[
            { value: 'details', label: 'Details' },
            { value: 'history', label: 'Change history' },
          ]}
        />
      )}
      {tab === 'history' && row ? (
        <History table={table} id={row.id} />
      ) : (
        <div className="stack">
          {error && (
            <div className="notice error" role="alert">
              <Icon name="alert" />
              <div>{error}</div>
            </div>
          )}
          {conflict && (
            <div className="notice" role="alert">
              <Icon name="alert" />
              <div>
                <strong>{memberName(conflict.updated_by)} saved a newer version</strong> at {fmtDateTime(conflict.updated_at)}.
                {conflictFields.length > 0 && <> Their changes: {conflictFields.map((f) => f.label).join(', ')}.</>} Your unsaved edits: {Object.keys(changed).map((k) => fields.find((f) => f.key === k)?.label ?? k).join(', ') || 'none'}.
                <div className="row" style={{ marginTop: 8 }}>
                  <button
                    className="btn-sm"
                    onClick={() => {
                      setRow(conflict);
                      edited.current.clear();
                      rowRef.current = conflict;
                      setValues({ ...conflict });
                      setConflict(null);
                    }}
                  >
                    Load their version
                  </button>
                  <button className="btn-sm btn-amber" onClick={() => submit(conflict.version)}>
                    Overwrite with mine
                  </button>
                </div>
              </div>
            </div>
          )}
          <div className="form-grid">
            {fields.map((f) =>
              f.type === 'section' ? (
                <div className="form-section-title" key={f.key}>
                  {f.label}
                </div>
              ) : (
                <FieldInput key={f.key} def={f} value={values[f.key]} invalid={touched && missing.includes(f.key)} onChange={(v) => {
                  edited.current.add(f.key);
                  setValues((x) => ({ ...x, [f.key]: v }));
                }} />
              ),
            )}
          </div>
          {row && extra?.(row)}
        </div>
      )}
      {askArchive && (
        <Confirm
          title="Archive this record?"
          body={<p>It disappears from normal lists but is kept with its history. You can restore it from the Archived filter.</p>}
          confirmLabel="Archive"
          onConfirm={async () => {
            setAskArchive(false);
            await setArchived(true);
          }}
          onClose={() => setAskArchive(false)}
        />
      )}
    </Drawer>
  );
}

/** Small helper for one-click updates (status changes, mark paid) with conflict handling. */
export async function quickUpdate(table: string, row: Values, changes: Values, toast: (t: string, k?: 'ok' | 'error') => void, okText = 'Saved') {
  try {
    await save.update(table, row.id, row.version, changes);
    invalidate();
    toast(okText);
    return true;
  } catch (e) {
    const err = e as ApiError;
    toast(err.status === 409 ? 'Someone else just changed this record. It has been reloaded — try again.' : err.message, 'error');
    invalidate();
    return false;
  }
}

export async function action(path: string, body: unknown, toast: (t: string, k?: 'ok' | 'error') => void, okText?: string) {
  try {
    const r = await api(path, { method: 'POST', body });
    invalidate();
    if (okText) toast(okText);
    return r;
  } catch (e) {
    toast((e as Error).message, 'error');
    invalidate();
    return null;
  }
}
