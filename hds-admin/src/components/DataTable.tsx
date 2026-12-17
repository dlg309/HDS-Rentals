import { Fragment, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from './Icon';

export interface Column<T> {
  key: string;
  label: string;
  render?: (row: T) => ReactNode;
  money?: boolean;
  /** Hidden on phones (shown in the expanded details instead). */
  hideSm?: boolean;
  /** The row's title on phones. */
  primary?: boolean;
  width?: number | string;
}

export function DataTable<T extends { id: string }>({
  rows,
  columns,
  onRowClick,
  expand,
  selected,
  onToggleSelect,
  footer,
  caption,
  rowClass,
}: {
  rows: T[];
  columns: Column<T>[];
  onRowClick?: (row: T) => void;
  expand?: (row: T) => ReactNode;
  selected?: Set<string>;
  onToggleSelect?: (row: T) => void;
  footer?: ReactNode;
  caption: string;
  rowClass?: (row: T) => string;
}) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((s) => {
    const n = new Set(s);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });
  const span = columns.length + (expand ? 1 : 0) + (onToggleSelect ? 1 : 0);
  return (
    <div className="table-wrap">
      <div className="table-scroll">
        <table className="data responsive">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {onToggleSelect && <th style={{ width: 36 }}><span className="sr-only">Select</span></th>}
              {expand && <th style={{ width: 36 }}><span className="sr-only">Expand</span></th>}
              {columns.map((c) => (
                <th key={c.key} className={c.money ? 'money' : ''} style={{ width: c.width }} scope="col">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isOpen = open.has(r.id);
              return (
                <Fragment key={r.id}>
                  <tr
                    className={`${onRowClick ? 'clickable' : ''} ${selected?.has(r.id) ? 'selected' : ''} ${rowClass?.(r) ?? ''}`}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('button, a, input, select, label')) return;
                      onRowClick?.(r);
                    }}
                  >
                    {onToggleSelect && (
                      <td className="hide-sm-no">
                        <input type="checkbox" aria-label={`Select ${r.id}`} checked={selected?.has(r.id) ?? false} onChange={() => onToggleSelect(r)} />
                      </td>
                    )}
                    {expand && (
                      <td>
                        <button className="expand-btn" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} details for ${r.id}`} onClick={() => toggle(r.id)}>
                          <span style={{ display: 'inline-block', transform: isOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>
                            <Icon name="chevron" size={16} />
                          </span>
                        </button>
                      </td>
                    )}
                    {columns.map((c) => (
                      <td key={c.key} data-label={c.label} className={`${c.money ? 'money' : ''} ${c.hideSm ? 'hide-sm' : ''} ${c.primary ? 'primary-cell' : ''}`}>
                        {c.render ? c.render(r) : ((r as any)[c.key] ?? <span className="muted">—</span>)}
                      </td>
                    ))}
                  </tr>
                  {expand && isOpen && (
                    <tr className="expanded-row">
                      <td colSpan={span}>{expand(r)}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          {footer && <tfoot>{footer}</tfoot>}
        </table>
      </div>
    </div>
  );
}

/** Opens a record from ?open=<id> in the URL (used by search and cross-links). */
export function useOpenParam(): [string | null, (id: string | null) => void] {
  const [params, setParams] = useSearchParams();
  const id = params.get('open');
  const set = (v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set('open', v);
    else p.delete('open');
    setParams(p, { replace: true });
  };
  return [id, set];
}
