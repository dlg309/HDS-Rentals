import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { parseUSD, usd, safeUrl } from '../lib/format';

// ---------- toasts ----------
type Toast = { id: number; text: string; kind: 'ok' | 'error' };
const ToastCtx = createContext<(text: string, kind?: 'ok' | 'error') => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: 'ok' | 'error' = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, kind }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), kind === 'error' ? 7000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-area" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.kind === 'error' ? 'error' : ''}`}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

// ---------- drawer & modal ----------
function useEscape(onClose: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
}

function useFocusTrap(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, button:not(.drawer-close)') ?? el;
    first?.focus();
    return () => prev?.focus?.();
  }, [ref]);
}

export function Drawer({ title, sub, onClose, children, footer, wide }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEscape(onClose);
  useFocusTrap(ref);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`drawer ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-labelledby={id} ref={ref}>
        <div className="drawer-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 id={id}>{title}</h2>
            {sub && <div className="muted small" style={{ marginTop: 2 }}>{sub}</div>}
          </div>
          <button className="btn-ghost drawer-close" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  useEscape(onClose);
  useFocusTrap(ref);
  return (
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby={id} ref={ref}>
        <div className="drawer-head">
          <h2 id={id}>{title}</h2>
          <button className="btn-ghost drawer-close" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </div>
    </div>
  );
}

// ---------- form fields ----------
export function Field({ label, help, error, children, span, htmlFor }: { label: ReactNode; help?: ReactNode; error?: string | null; children: ReactNode; span?: boolean; htmlFor?: string }) {
  return (
    <div className={`field ${span ? 'span-2' : ''}`}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {help && !error && <div className="help">{help}</div>}
      {error && (
        <div className="err" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

/** Dollar input that stores integer cents. Blank stays blank (unknown), never zero. */
export function MoneyInput({ id, value, onChange, invalid, placeholder, ariaLabel }: { id?: string; value: number | null | undefined; onChange: (cents: number | null) => void; invalid?: boolean; placeholder?: string; ariaLabel?: string }) {
  const [text, setText] = useState(value === null || value === undefined ? '' : (value / 100).toFixed(2));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    const cur = parseUSD(text);
    if (cur !== value) setText(value === null || value === undefined ? '' : (value / 100).toFixed(2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <div className="money-input">
      <span aria-hidden>$</span>
      <input
        id={id}
        inputMode="decimal"
        value={text}
        placeholder={placeholder ?? '0.00'}
        aria-label={ariaLabel}
        aria-invalid={invalid || bad}
        onChange={(e) => {
          setText(e.target.value);
          const c = parseUSD(e.target.value);
          if (Number.isNaN(c)) setBad(true);
          else {
            setBad(false);
            onChange(c);
          }
        }}
        onBlur={() => {
          const c = parseUSD(text);
          if (c !== null && !Number.isNaN(c)) setText((c / 100).toFixed(2));
        }}
      />
    </div>
  );
}

export function Badge({ children, tone }: { children: ReactNode; tone?: 'green' | 'amber' | 'red' | 'blue' | 'ink' }) {
  return <span className={`badge ${tone ? 'badge-' + tone : ''}`}>{children}</span>;
}

const STAGE_TONE: Record<string, 'green' | 'amber' | 'red' | 'blue' | 'ink' | undefined> = {
  Inquiry: undefined,
  Quoted: 'blue',
  Interested: 'amber',
  Confirmed: 'green',
  Completed: 'ink',
  Lost: 'red',
  Canceled: 'red',
  'Not started': undefined,
  'In progress': 'blue',
  Blocked: 'amber',
  Done: 'green',
  Pending: 'amber',
  Paid: 'green',
  Uncontacted: 'amber',
  Contacted: 'blue',
  Replied: 'blue',
  'Not interested': 'red',
  Open: 'amber',
  Decided: 'green',
  Revisit: 'blue',
  Superseded: undefined,
  Draft: undefined,
  Sent: 'blue',
  Accepted: 'green',
  Declined: 'red',
  Expired: 'red',
  Approved: 'green',
  Rejected: 'red',
  Unknown: 'amber',
  OK: 'green',
  Problem: 'red',
};
export function StatusBadge({ value }: { value: string | null | undefined }) {
  if (!value) return null;
  return <Badge tone={STAGE_TONE[value]}>{value}</Badge>;
}

export function ExternalLink({ href, children }: { href: string | null | undefined; children?: ReactNode }) {
  const u = safeUrl(href);
  if (!u) return <span className="muted">—</span>;
  return (
    <a href={u} target="_blank" rel="noopener noreferrer nofollow" className="row" style={{ display: 'inline-flex', gap: 4 }}>
      {children ?? new URL(u).hostname.replace(/^www\./, '')}
      <Icon name="external" size={13} />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

export function Empty({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

export function Loading() {
  return (
    <div className="empty" aria-busy="true">
      Loading…
    </div>
  );
}

export function ErrorBox({ error, retry }: { error: { message: string } | null; retry?: () => void }) {
  if (!error) return null;
  return (
    <div className="notice error" role="alert">
      <Icon name="alert" />
      <div>{error.message}</div>
      {retry && (
        <button className="btn-sm" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Money({ cents, blank }: { cents: number | null | undefined; blank?: string }) {
  return <span className="num">{usd(cents, { blank })}</span>;
}

export function Progress({ value, max, tone, label }: { value: number; max: number; tone?: 'amber'; label: string }) {
  const p = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className={`progress ${tone ?? ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label}>
      <span style={{ width: `${p}%` }} />
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode; count?: number }[]; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((it) => (
        <button key={it.value} role="tab" aria-selected={value === it.value} onClick={() => onChange(it.value)}>
          {it.label}
          {it.count !== undefined && <span className="count">{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: { value: T; label: string }[]; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {items.map((it) => (
        <button key={it.value} aria-pressed={value === it.value} onClick={() => onChange(it.value)}>
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function Confirm({ title, body, confirmLabel, onConfirm, onClose, danger }: { title: string; body: ReactNode; confirmLabel: string; onConfirm: () => void | Promise<void>; onClose: () => void; danger?: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button
            className={danger ? 'btn-danger' : 'btn-primary'}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </button>
          <button onClick={onClose}>Cancel</button>
        </>
      }
    >
      {body}
    </Modal>
  );
}
