import { DEMO } from '../lib/demo';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useNavigate, Link } from 'react-router-dom';
import { Icon } from './Icon';
import { api, useApi } from '../lib/api';
import { useApp } from '../lib/app';
import { initials } from '../lib/format';

export const NAV: { group: string; items: { to: string; label: string; icon: string }[] }[] = [
  { group: 'Today', items: [{ to: '/', label: 'Overview', icon: 'overview' }, { to: '/pilot', label: 'Demand test', icon: 'pilot' }] },
  { group: 'Operations', items: [{ to: '/bookings', label: 'Bookings', icon: 'calendar' }, { to: '/launch', label: 'Launch tasks', icon: 'tasks' }, { to: '/partners', label: 'Partners', icon: 'partners' }] },
  { group: 'Money', items: [{ to: '/budget', label: 'Budget', icon: 'budget' }, { to: '/pricing', label: 'Pricing & quotes', icon: 'pricing' }, { to: '/expenses', label: 'Expenses', icon: 'expenses' }] },
  { group: 'Library', items: [{ to: '/listings', label: 'Listings', icon: 'listings' }, { to: '/research', label: 'Research', icon: 'research' }, { to: '/media', label: 'Media', icon: 'media' }] },
];

export const NEW_ITEMS = [
  { to: '/bookings?new=1', label: 'Add inquiry', hint: 'A customer asked about a date', icon: 'calendar' },
  { to: '/expenses?new=1', label: 'Log expense', hint: 'A bill or receipt', icon: 'expenses' },
  { to: '/listings?new=1', label: 'Save listing', hint: 'Supplier or competitor link', icon: 'listings' },
  { to: '/media?new=1', label: 'Upload media', hint: 'Photo, audio, video or PDF', icon: 'upload' },
  { to: '/pricing?quote=1', label: 'Create quote', hint: 'Dated price for a customer', icon: 'pricing' },
  { to: '/partners?new=1', label: 'Add partner or lead', hint: 'Venue, DJ, planner, printer, host', icon: 'partners' },
  { to: '/research?new=1', label: 'Add research source', hint: 'A finding with its link', icon: 'research' },
  { to: '/pilot?new=1', label: 'Record price acceptance', hint: 'Written yes to a rate', icon: 'pilot' },
];

const ROUTE_FOR: Record<string, (id: string) => string> = {
  research: (id) => `/research?open=${id}`,
  listings: (id) => `/listings?open=${id}`,
  tasks: (id) => `/launch?open=${id}`,
  partners: (id) => `/partners?open=${id}`,
  bookings: (id) => `/bookings/${id}`,
  expenses: (id) => `/expenses?open=${id}`,
  budget: (id) => `/budget?open=${encodeURIComponent(id)}`,
  media: (id) => `/media?open=${id}`,
  decisions: (id) => `/research?tab=decisions&open=${id}`,
};

function Search() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState<any[] | null>(null);
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (q.trim().length < 2) {
      setResults(null);
      return;
    }
    const t = setTimeout(async () => {
      try {
        setResults(await api(`/api/search?q=${encodeURIComponent(q.trim())}`));
      } catch {
        setResults([]);
      }
    }, 180);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const h = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  return (
    <div className="search" ref={box} role="search">
      <Icon name="search" size={16} />
      <label className="sr-only" htmlFor="global-search">
        Search everything
      </label>
      <input
        id="global-search"
        type="search"
        placeholder="Search research, listings, bookings, IDs…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
          if (e.key === 'Enter' && results?.[0]) {
            nav(ROUTE_FOR[results[0].type](results[0].id));
            setOpen(false);
          }
        }}
        autoComplete="off"
      />
      {open && results && (
        <div className="search-results" role="listbox" aria-label="Search results">
          {results.length === 0 && <div className="muted" style={{ padding: 10 }}>No matches for “{q}”.</div>}
          {results.map((r) => (
            <Link key={r.type + r.id} to={ROUTE_FOR[r.type](r.id)} onClick={() => setOpen(false)} role="option">
              <span className="search-type">{r.type}</span>
              <span>
                {r.title} <span className="muted small">{r.sub}</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function NewMenu({ compact }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const nav = useNavigate();
  useEffect(() => {
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
    };
  }, []);
  return (
    <div style={{ position: 'relative' }} ref={ref}>
      <button className="btn-primary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="plus" size={16} /> {compact ? '' : 'New'}
        {compact && <span className="sr-only">New</span>}
      </button>
      {open && (
        <div className="menu" role="menu" style={{ right: 0, top: 'calc(100% + 6px)' }}>
          {NEW_ITEMS.map((i) => (
            <button
              key={i.to}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                nav(i.to);
              }}
            >
              <Icon name={i.icon} size={16} />
              <span>
                {i.label}
                <span className="menu-hint">{i.hint}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function AddSheet({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  return (
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Add something">
        <div className="drawer-head">
          <h2>Add</h2>
          <button className="btn-ghost" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="drawer-body menu" style={{ position: 'static', boxShadow: 'none', border: 0 }}>
          {NEW_ITEMS.map((i) => (
            <button
              key={i.to}
              onClick={() => {
                onClose();
                nav(i.to);
              }}
            >
              <Icon name={i.icon} size={18} />
              <span>
                {i.label}
                <span className="menu-hint">{i.hint}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Layout({ children, onSignOut }: { children: ReactNode; onSignOut: () => void }) {
  const { me, mode } = useApp();
  const [addOpen, setAddOpen] = useState(false);
  const counts = useApi<any>('/api/overview');
  const pendingBills = counts.data?.unpaid?.length ?? 0;
  const followups = counts.data?.followups?.length ?? 0;
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <div className="brand-mark" aria-hidden>
            HDS
          </div>
          <div>
            <div className="brand-name">HDS Rentals</div>
            <div className="brand-sub">Private admin · Belleville, NJ</div>
          </div>
        </div>
        {NAV.map((g) => (
          <div className="nav-group" key={g.group}>
            <div className="nav-group-label">{g.group}</div>
            {g.items.map((i) => (
              <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                <Icon name={i.icon} size={17} />
                {i.label}
                {i.to === '/expenses' && pendingBills > 0 && <span className="nav-count" title="Unpaid bills">{pendingBills}</span>}
                {i.to === '/bookings' && followups > 0 && <span className="nav-count" title="Follow-ups due">{followups}</span>}
              </NavLink>
            ))}
          </div>
        ))}
        <div className="nav-group">
          <NavLink to="/settings" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <Icon name="settings" size={17} />
            Settings & backup
          </NavLink>
        </div>
        <div className="sidebar-foot">{DEMO ? 'Demo with made-up data. Saved only in this browser.' : mode === 'local' ? 'Local demo on this computer. Not secure shared access.' : 'Connected · private'}</div>
      </nav>

      <div className="main">
        <header className="topbar">
          <Search />
          <NewMenu />
          <div className="who">
            {mode === 'local' && <span className="badge badge-amber" title={DEMO ? 'Made-up data, saved only in this browser' : 'Sign-in on this local copy is a simple picker'}>{DEMO ? 'Demo data' : 'Local demo'}</span>}
            <div className="avatar" aria-hidden>
              {initials(me.display_name)}
            </div>
            <span>
              <span className="sr-only">Signed in as </span>
              {me.display_name}
            </span>
            <button className="btn-ghost btn-sm" onClick={onSignOut}>
              <Icon name="logout" size={15} /> Sign out
            </button>
          </div>
        </header>
        <header className="mobile-head">
          <div className="brand-mark" aria-hidden style={{ width: 30, height: 30, fontSize: 12 }}>
            HDS
          </div>
          <Search />
          <Link to="/settings" className="avatar" aria-label={`Signed in as ${me.display_name}. Settings`} style={{ textDecoration: 'none' }}>
            {initials(me.display_name)}
          </Link>
        </header>
        <main id="main" className="content" tabIndex={-1}>
          {children}
        </main>
      </div>

      <nav className="mobile-bar" aria-label="Quick">
        <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>
          <Icon name="overview" size={22} />
          Overview
        </NavLink>
        <NavLink to="/bookings" className={({ isActive }) => (isActive ? 'active' : '')}>
          <Icon name="calendar" size={22} />
          Bookings
        </NavLink>
        <button className="add-btn" onClick={() => setAddOpen(true)}>
          <span className="plus">
            <Icon name="plus" size={20} />
          </span>
          Add
        </button>
        <NavLink to="/library" className={({ isActive }) => (isActive ? 'active' : '')}>
          <Icon name="library" size={22} />
          Library
        </NavLink>
        <NavLink to="/more" className={({ isActive }) => (isActive ? 'active' : '')}>
          <Icon name="more" size={22} />
          More
        </NavLink>
      </nav>
      {addOpen && <AddSheet onClose={() => setAddOpen(false)} />}
    </div>
  );
}

export function PageHead({ title, intro, actions }: { title: string; intro?: ReactNode; actions?: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · HDS Rentals`;
  }, [title]);
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {intro && <p>{intro}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export { NewMenu };
