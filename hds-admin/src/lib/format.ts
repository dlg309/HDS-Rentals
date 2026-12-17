export { formatUSD as usd, parseUSD } from '../../shared/calc';

const TZ = 'America/New_York';

export function todayNY(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: TZ });
}

export function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function fmtDate(iso: string | null | undefined, opts: { weekday?: boolean; year?: boolean } = {}): string {
  if (!iso) return '—';
  const d = new Date(iso.length <= 10 ? iso + 'T12:00:00Z' : iso);
  return d.toLocaleDateString('en-US', {
    timeZone: iso.length <= 10 ? 'UTC' : TZ,
    month: 'short',
    day: 'numeric',
    ...(opts.weekday ? { weekday: 'short' } : {}),
    ...(opts.year === false ? {} : { year: 'numeric' }),
  });
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function fmtTime(t: string | null | undefined): string {
  if (!t) return '—';
  const [h, m] = t.split(':').map(Number);
  const ap = h >= 12 ? 'pm' : 'am';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`;
}

export function relDays(iso: string | null | undefined): string {
  if (!iso) return '';
  const t = todayNY();
  const diff = Math.round((Date.parse(iso.slice(0, 10)) - Date.parse(t)) / 86400000);
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  return diff > 0 ? `in ${diff} days` : `${-diff} days ago`;
}

export function pct(rate: number | null | undefined, digits = 3): string {
  if (rate === null || rate === undefined) return '—';
  return `${+(rate * 100).toFixed(digits)}%`;
}

export function initials(name: string | undefined) {
  return (name ?? '?').split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
}

export function bytes(n: number | null | undefined) {
  if (!n) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** CSV export of whatever rows are currently filtered on screen. */
export function downloadCSV(filename: string, rows: Record<string, unknown>[], columns?: { key: string; label: string; format?: (r: any) => unknown }[]) {
  const cols: { key: string; label: string; format?: (r: any) => unknown }[] = columns ?? Object.keys(rows[0] ?? {}).map((k) => ({ key: k, label: k }));
  const cell = (v: unknown) => {
    if (v === null || v === undefined) return '';
    let s = Array.isArray(v) ? v.join('; ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
    // Guard against spreadsheet formula injection from imported text.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.map((c) => cell(c.label)).join(','), ...rows.map((r) => cols.map((c) => cell(c.format ? c.format(r) : (r as any)[c.key])).join(','))];
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const safeUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);
