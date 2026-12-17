import { Hono, type Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { createSupabaseVerifier } from './supabaseAuth.js';
import { randomToken, sha256Hex } from './webcrypto.js';
import type { Database, Claims, Tx } from './db.js';
import { validateUpload, type FileStore } from './storage.js';
import { invoice, eventEconomics, balanceDueOn, type Assumptions } from '../shared/calc.js';

export interface AppOptions {
  db: Database;
  files: FileStore;
  authMode: 'local' | 'supabase';
  supabase?: { url: string; anonKey: string; jwtSecret?: string };
  /** Shown on the sign-in screen. Never implies real security in local mode. */
  label?: string;
  /** Browser demo: session token travels in a header because the in-page server cannot set cookies. */
  demo?: boolean;
}

type Vars = { claims: Claims; token?: string };
type C = Context<{ Variables: Vars }>;

const SYSTEM_COLS = new Set(['id', 'version', 'created_at', 'updated_at', 'updated_by']);
// Columns that can only change through a workflow endpoint (or never).
const LOCKED: Record<string, Set<string>> = {
  quotes: new Set(['inputs', 'price_cents', 'tax_cents', 'total_cents', 'deposit_cents', 'balance_cents', 'fees_est_cents', 'after_time_cents', 'version_no', 'accepted_at', 'booking_id', 'package_id', 'status']),
  bookings: new Set(['accepted_quote_id', 'hold_expires_at']),
  payments: new Set(['booking_id', 'external_reference', 'kind', 'amount_cents', 'refund_of_id']),
  media: new Set(['storage_key', 'checksum', 'size_bytes', 'mime', 'uploaded_by', 'kind']),
  members: new Set(['email']),
  settings: new Set([]),
};
const CREATABLE = new Set(['packages', 'budget_lines', 'bookings', 'expenses', 'research', 'decisions', 'tasks', 'listings', 'listing_prices', 'partners', 'acceptances', 'scenarios']);
const READABLE = new Set([...CREATABLE, 'settings', 'media', 'quotes', 'payments', 'reservations', 'members', 'delivery_links', 'app_meta', 'booking_money', 'budget_status']);
const UPDATABLE = new Set([...CREATABLE, 'settings', 'media', 'quotes', 'payments', 'members']);
const ORDER: Record<string, string> = {
  research: 'id',
  tasks: 'sort, id',
  listings: 'kind, id',
  budget_lines: 'sort, id',
  packages: 'sort, id',
  scenarios: 'sort, id',
  expenses: 'expense_date desc, id desc',
  bookings: 'event_date nulls last, created_at desc',
  partners: 'name',
  decisions: 'review_date desc nulls last, id',
  listing_prices: 'observed_on desc, created_at desc',
  quotes: 'created_at desc',
  payments: 'received_at desc, created_at desc',
  reservations: 'lower(during)',
  media: 'created_at desc',
  members: 'display_name',
  delivery_links: 'created_at desc',
  acceptances: 'accepted_on desc',
  app_meta: 'key',
  settings: 'id',
  booking_money: 'booking_id',
  budget_status: 'sort, id',
};

export class HttpError extends Error {
  constructor(public status: number, message: string, public body?: Record<string, unknown>) {
    super(message);
  }
}

/** Turn database errors into clear messages without leaking internals. */
export function mapDbError(e: any): HttpError {
  if (e instanceof HttpError) return e;
  if (e?.status && e?.message) return new HttpError(e.status, e.message);
  const code: string | undefined = e?.code;
  const msg: string = e?.message ?? 'Unexpected error';
  switch (code) {
    case '23P01':
      return new HttpError(409, msg.startsWith('Date conflict') ? msg : 'Date conflict: that equipment or crew is already reserved for an overlapping time.', { reason: 'reservation_conflict' });
    case '23505':
      return new HttpError(409, msg.includes('already used') ? msg : 'That record already exists.', { reason: 'duplicate' });
    case '23502':
      return new HttpError(400, e?.column ? `${humanize(e.column)} is required.` : msg);
    case '23503':
      return new HttpError(400, 'A linked record does not exist.');
    case '23514':
      return new HttpError(400, 'One of the values is not allowed.');
    case '22P02':
    case '22007':
    case '22008':
      return new HttpError(400, 'One of the values has the wrong format.');
    case '22023':
    case 'P0001':
      return new HttpError(400, msg);
    case 'P0002':
      return new HttpError(404, msg);
    case '42501':
      return new HttpError(403, 'You do not have access to this record.');
    default:
      console.error('[db]', code ?? '', msg.slice(0, 200));
      return new HttpError(500, 'The change could not be saved. Try again.');
  }
}

const humanize = (s: string) => s.replace(/_cents$/, '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const sha256 = (s: string) => sha256Hex(s);
const ident = (s: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new HttpError(400, 'Bad field name');
  return `"${s}"`;
};

export function createApp(opts: AppOptions) {
  const { db, files } = opts;
  const app = new Hono<{ Variables: Vars }>();
  let columnCache: Record<string, Set<string>> | null = null;
  const localSessionToken = (c: Context) => {
    const cookie = getCookie(c, 'hds_session');
    if (cookie) return cookie;
    const auth = c.req.header('authorization') ?? '';
    return opts.demo && auth.startsWith('Bearer ') ? auth.slice(7) : undefined;
  };
  const verifySupabase = opts.supabase ? createSupabaseVerifier({ url: opts.supabase.url, jwtSecret: opts.supabase.jwtSecret }) : null;

  async function columns(table: string) {
    if (!columnCache) {
      const rows = await db.asOwner((tx) =>
        tx.query<{ table_name: string; column_name: string }>(`select table_name, column_name from information_schema.columns where table_schema = 'public'`),
      );
      columnCache = {};
      for (const r of rows) (columnCache[r.table_name] ??= new Set()).add(r.column_name);
    }
    return columnCache[table] ?? new Set<string>();
  }

  const asUser = <T>(c: C, fn: (tx: Tx) => Promise<T>) => db.asUser(c.get('claims'), fn);

  app.onError((err, c) => {
    const h = mapDbError(err);
    return c.json({ error: h.message, ...(h.body ?? {}) }, h.status as any);
  });

  // ---------- security headers ----------
  app.use('*', async (c, next) => {
    await next();
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Frame-Options', 'DENY');
    if (c.req.path.startsWith('/api') || c.req.path.startsWith('/share')) c.header('Cache-Control', 'private, no-store');
  });

  // ---------- sign-in ----------
  app.get('/api/auth/options', async (c) => {
    if (opts.authMode === 'supabase') {
      return c.json({ mode: 'supabase', supabaseUrl: opts.supabase!.url, anonKey: opts.supabase!.anonKey });
    }
    const members = await db.asOwner((tx) => tx.query(`select id, display_name, active from public.members order by display_name`));
    return c.json({ mode: 'local', demo: !!opts.demo, label: opts.label ?? 'Local demo', members });
  });

  app.post('/api/auth/local/login', async (c) => {
    if (opts.authMode !== 'local') throw new HttpError(404, 'Not available');
    const body = await c.req.json<any>().catch(() => ({}));
    const id = String(body.member_id ?? '');
    const m = await db.asOwner((tx) => tx.query(`select id from public.members where id::text = $1 and active`, [id]));
    if (!m.length) throw new HttpError(403, 'That admin does not have access.');
    const token = randomToken(32);
    const th = await sha256(token);
    await db.asOwner((tx) =>
      tx.query(`insert into public.local_sessions(token_hash, member_id, expires_at) values ($1, $2, now() + interval '12 hours')`, [th, id]),
    );
    setCookie(c, 'hds_session', token, { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: 12 * 3600 });
    // Browser demo only: the in-page server cannot set cookies, so the page keeps the session token itself.
    return c.json(opts.demo ? { ok: true, token } : { ok: true });
  });

  app.post('/api/auth/logout', async (c) => {
    const token = localSessionToken(c);
    const th = token ? await sha256(token) : null;
    if (th) await db.asOwner((tx) => tx.query(`delete from public.local_sessions where token_hash = $1`, [th]));
    deleteCookie(c, 'hds_session', { path: '/' });
    return c.json({ ok: true });
  });

  // ---------- every other API route requires an active admin ----------
  app.use('/api/*', async (c, next) => {
    if (c.req.path.startsWith('/api/auth/options') || c.req.path.startsWith('/api/auth/local/login') || c.req.path.startsWith('/api/auth/logout')) return next();
    if (c.req.method !== 'GET' && c.req.header('x-hds-request') !== '1') throw new HttpError(403, 'Missing request header.');
    let claims: Claims | null = null;
    if (opts.authMode === 'local') {
      const token = localSessionToken(c);
      if (token) {
        const th = await sha256(token);
        const s = await db.asOwner((tx) =>
          tx.query<{ member_id: string }>(`select member_id from public.local_sessions where token_hash = $1 and expires_at > now()`, [th]),
        );
        if (s[0]) claims = { sub: s[0].member_id };
      }
    } else {
      const auth = c.req.header('authorization') ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      if (token) {
        const payload = await verifySupabase!(token);
        if (payload) {
          if (payload.aal !== 'aal2') throw new HttpError(403, 'Finish two-step verification to continue.', { reason: 'mfa_required' });
          claims = { sub: payload.sub, aal: payload.aal };
          c.set('token', token);
        }
      }
    }
    if (!claims) throw new HttpError(401, 'Please sign in.', { reason: 'signed_out' });
    // Membership is checked by the database itself, the same rule the row policies use.
    const ok = await db.asUser(claims, (tx) => tx.query<{ ok: boolean }>(`select public.is_active_member() as ok`));
    if (!ok[0]?.ok) throw new HttpError(403, 'This account is not an active HDS admin.', { reason: 'not_member' });
    c.set('claims', claims);
    return next();
  });

  app.get('/api/me', async (c) => {
    const me = await asUser(c, (tx) => tx.query(`select id, display_name, email from public.members where id = auth.uid()`));
    return c.json({ member: me[0], mode: opts.authMode });
  });

  // ---------- generic records ----------
  app.get('/api/t/:table', async (c) => {
    const table = c.req.param('table');
    if (!READABLE.has(table)) throw new HttpError(404, 'Unknown section');
    const cols = await columns(table);
    const archived = c.req.query('archived');
    const where = cols.has('archived') ? (archived === 'all' ? '' : archived === '1' ? 'where archived' : 'where not archived') : '';
    const select = table === 'delivery_links' ? 'id, booking_id, media_ids, expires_at, revoked_at, last_used_at, note, created_at, updated_by' : '*';
    const sel = table === 'reservations' ? `*, lower(during) as starts_at, upper(during) as ends_at` : select;
    const rows = await asUser(c, (tx) => tx.query(`select ${sel} from public.${ident(table)} ${where} order by ${ORDER[table] ?? 'id'}`));
    return c.json(rows);
  });

  app.get('/api/t/:table/:id', async (c) => {
    const table = c.req.param('table');
    if (!READABLE.has(table) || table === 'delivery_links') throw new HttpError(404, 'Unknown section');
    const key = table === 'app_meta' ? 'key' : 'id';
    const rows = await asUser(c, (tx) => tx.query(`select * from public.${ident(table)} where ${key}::text = $1`, [c.req.param('id')]));
    if (!rows[0]) throw new HttpError(404, 'Record not found. It may have been archived or you may not have access.');
    return c.json(rows[0]);
  });

  async function cleanFields(table: string, body: Record<string, unknown>, mode: 'insert' | 'update') {
    const cols = await columns(table);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(body ?? {})) {
      if (!cols.has(k)) continue;
      if (SYSTEM_COLS.has(k) && !(mode === 'insert' && k === 'id')) continue;
      if (LOCKED[table]?.has(k)) continue;
      out[k] = v === '' ? null : v;
    }
    return out;
  }

  app.post('/api/t/:table', async (c) => {
    const table = c.req.param('table');
    if (!CREATABLE.has(table)) throw new HttpError(404, 'Records of this kind are created through their own form.');
    const fields = await cleanFields(table, await c.req.json<any>(), 'insert');
    if (fields.id === null || fields.id === undefined) delete fields.id;
    const keys = Object.keys(fields);
    if (!keys.length) throw new HttpError(400, 'Nothing to save.');
    const row = await asUser(c, (tx) =>
      tx.query(
        `insert into public.${ident(table)} (${keys.map(ident).join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning *`,
        keys.map((k) => fields[k]),
      ),
    );
    return c.json(row[0], 201);
  });

  app.patch('/api/t/:table/:id', async (c) => {
    const table = c.req.param('table');
    if (!UPDATABLE.has(table)) throw new HttpError(404, 'Unknown section');
    const body = await c.req.json<any>();
    const baseVersion = Number(body.version);
    const fields = await cleanFields(table, body.changes ?? {}, 'update');
    const keys = Object.keys(fields);
    if (!keys.length) throw new HttpError(400, 'Nothing to save.');
    if (!Number.isInteger(baseVersion)) throw new HttpError(400, 'Missing record version.');
    const id = c.req.param('id');
    const result = await asUser(c, async (tx) => {
      const rows = await tx.query(
        `update public.${ident(table)} set ${keys.map((k, i) => `${ident(k)} = $${i + 1}`).join(', ')}
          where id::text = $${keys.length + 1} and version = $${keys.length + 2} returning *`,
        [...keys.map((k) => fields[k]), id, baseVersion],
      );
      if (rows[0]) return { row: rows[0] };
      const current = await tx.query(`select * from public.${ident(table)} where id::text = $1`, [id]);
      return { current: current[0] };
    });
    if ('row' in result) return c.json(result.row);
    if (!result.current) throw new HttpError(404, 'Record not found.');
    const who = await asUser(c, (tx) => tx.query<{ display_name: string }>(`select display_name from public.members where id = $1`, [result.current.updated_by]));
    throw new HttpError(409, `${who[0]?.display_name ?? 'Someone'} saved a newer version of this record. Review it before overwriting.`, {
      reason: 'version_conflict',
      current: result.current,
    });
  });

  app.get('/api/audit/:table/:id', async (c) => {
    const rows = await asUser(c, (tx) =>
      tx.query(
        `select a.id, a.action, a.at, a.changed, coalesce(m.display_name, 'Import') as actor
           from public.audit_log a left join public.members m on m.id = a.actor_id
          where a.record_type = $1 and a.record_id = $2 order by a.at desc limit 100`,
        [c.req.param('table'), c.req.param('id')],
      ),
    );
    return c.json(rows);
  });

  app.get('/api/activity', async (c) => {
    const rows = await asUser(c, (tx) =>
      tx.query(
        `select a.id, a.action, a.at, a.record_type, a.record_id, coalesce(m.display_name, 'Import') as actor
           from public.audit_log a left join public.members m on m.id = a.actor_id
          where a.actor_id is not null and a.record_type not in ('reservations')
          order by a.at desc limit 30`,
      ),
    );
    return c.json(rows);
  });

  // ---------- workbook cutover ----------
  app.post('/api/cutover/verify', async (c) => {
    const out = await asUser(c, async (tx) => {
      const [meta] = await tx.query<{ value: any; version: number }>(`select value, version from public.app_meta where key = 'cutover' for update`);
      if (!meta) throw new HttpError(404, 'Import the data first.');
      const me = c.get('claims').sub;
      const v = meta.value;
      const verified: string[] = Array.from(new Set([...(v.verified_by ?? []), me]));
      const members = await tx.query<{ id: string }>(`select id from public.members where active`);
      const all = members.every((m) => verified.includes(m.id));
      const value = { ...v, verified_by: verified, source_of_truth: all ? 'site' : 'workbook', switched_at: all ? v.switched_at ?? new Date().toISOString() : null };
      await tx.query(`update public.app_meta set value = $1 where key = 'cutover'`, [JSON.stringify(value)]);
      return value;
    });
    return c.json(out);
  });

  // ---------- overview ----------
  app.get('/api/overview', async (c) => {
    const data = await asUser(c, async (tx) => {
      await tx.query(`select public.release_expired_holds()`);
      const one = async <T = any>(sql: string, p?: unknown[]) => (await tx.query<T>(sql, p))[0];
      const today = (await one<{ d: string }>(`select (now() at time zone 'America/New_York')::date::text as d`)).d;
      const nextEvent = await one(
        `select id, customer_name, event_date, venue_name, town, package_id, stage, start_time from public.bookings
          where not archived and stage in ('Confirmed','Interested','Quoted','Inquiry') and event_date >= $1::date
          order by (stage = 'Confirmed') desc, event_date limit 1`,
        [today],
      );
      const followups = await tx.query(
        `select 'bookings' as type, id, customer_name as name, followup_date as due, next_action from public.bookings
          where not archived and followup_date <= $1::date and stage in ('Inquiry','Quoted','Interested','Confirmed')
         union all
         select 'partners', id, name, next_followup, next_action from public.partners
          where not archived and next_followup <= $1::date
         order by due limit 20`,
        [today],
      );
      const unpaid = await tx.query(`select id, item, vendor, amount_cents, expense_date, budget_id, booking_id from public.expenses where not archived and status = 'Pending' order by expense_date`);
      const nextTask = await one(`select id, task, when_label, due_date, owner_id, status, blocker from public.tasks where not archived and status <> 'Done' order by sort limit 1`);
      const tasks = await one(`select count(*)::int total, count(*) filter (where status = 'Done')::int done, count(*) filter (where status = 'Blocked')::int blocked,
                                count(*) filter (where status <> 'Done' and due_date < $1::date)::int overdue from public.tasks where not archived`, [today]);
      const money = await one(`select
          coalesce(sum(amount_cents) filter (where status = 'Cleared' and kind <> 'Refund'), 0)::int received,
          coalesce(sum(amount_cents) filter (where status = 'Cleared' and kind = 'Refund'), 0)::int refunded,
          coalesce(sum(amount_cents) filter (where status = 'Pending' and kind <> 'Refund'), 0)::int pending,
          count(*)::int payments
        from public.payments`);
      const due = await tx.query(
        `select m.booking_id, b.customer_name, b.event_date, m.total_cents, m.received_cents - m.refunded_cents as net_cents, m.balance_due_on
           from public.booking_money m join public.bookings b on b.id = m.booking_id
          where not b.archived and b.stage in ('Interested','Confirmed','Completed') and m.total_cents is not null
            and m.total_cents > m.received_cents - m.refunded_cents order by b.event_date`,
      );
      const spending = await one(`select coalesce(sum(amount_cents),0)::int logged,
          coalesce(sum(amount_cents) filter (where status = 'Paid'),0)::int paid,
          coalesce(sum(amount_cents) filter (where status = 'Pending'),0)::int pending,
          coalesce(sum(amount_cents) filter (where booking_id is not null),0)::int job_costs,
          coalesce(sum(amount_cents) filter (where reimbursement_status = 'Owed'),0)::int reimbursements_owed
        from public.expenses where not archived`);
      // Open requests that land on a day already held or confirmed for someone else.
      const conflicts = await tx.query(
        `select b.id, b.customer_name, b.event_date, b.stage, o.id as other_id, o.customer_name as other_name, r.status as other_status
           from public.bookings b
           join public.reservations r on r.status in ('hold','confirmed') and r.resource_id = 'crew' and r.booking_id <> b.id
            and r.during && tstzrange(b.event_date::timestamp at time zone 'America/New_York', (b.event_date + 1)::timestamp at time zone 'America/New_York')
           join public.bookings o on o.id = r.booking_id
          where not b.archived and b.event_date is not null and b.stage in ('Inquiry','Quoted','Interested')
            and not exists (select 1 from public.reservations x where x.booking_id = b.id and x.status in ('hold','confirmed'))`,
      );
      const holds = await tx.query(
        `select distinct b.id, b.customer_name, b.hold_expires_at from public.bookings b join public.reservations r on r.booking_id = b.id and r.status = 'hold' order by b.hold_expires_at`,
      );
      const pilot = await one(`select
          count(*) filter (where pilot_group = 'venues' and stage <> 'Uncontacted')::int venues,
          count(*) filter (where pilot_group = 'djs_planners' and stage <> 'Uncontacted')::int djs_planners,
          count(*) filter (where pilot_group = 'hosts' and stage <> 'Uncontacted')::int hosts,
          count(*) filter (where pilot_group = 'venues')::int venues_listed,
          count(*) filter (where pilot_group = 'djs_planners')::int djs_planners_listed,
          count(*) filter (where pilot_group = 'hosts')::int hosts_listed
        from public.partners where not archived`);
      const acc = await one(`select count(*)::int total, count(distinct lower(btrim(buyer_name)))::int buyers, count(distinct event_date)::int dates
        from public.acceptances where not archived`);
      // Two written acceptances from distinct buyers on different dates.
      const pair = await one(`select exists (select 1 from public.acceptances a join public.acceptances b
          on a.id < b.id and lower(btrim(a.buyer_name)) <> lower(btrim(b.buyer_name)) and a.event_date <> b.event_date
          where not a.archived and not b.archived) as met`);
      const bk = await one(`select
          count(*) filter (where stage not in ('Lost','Canceled'))::int open_or_done,
          count(*) filter (where stage = 'Completed')::int completed,
          count(*) filter (where stage = 'Confirmed')::int confirmed,
          (select count(distinct booking_id)::int from public.payments where status = 'Cleared' and kind <> 'Refund') as paid
        from public.bookings where not archived`);
      const cutover = await one(`select value from public.app_meta where key = 'cutover'`);
      return { today, nextEvent, followups, unpaid, nextTask, tasks, money, due, spending, conflicts, holds, pilot, acceptances: { ...acc, goal_met: pair.met }, bookings: bk, cutover: cutover?.value ?? null };
    });
    return c.json(data);
  });

  // ---------- budget ----------
  app.get('/api/budget', async (c) => {
    const data = await asUser(c, async (tx) => ({
      lines: await tx.query(`select * from public.budget_status order by sort, id`),
      quotes: await tx.query(
        `select p.*, l.name as listing_name, l.offer, l.budget_id, l.kind from public.listing_prices p join public.listings l on l.id = p.listing_id
          where l.budget_id is not null and not l.archived order by p.observed_on desc`,
      ),
      settings: (await tx.query(`select * from public.settings where id = 1`))[0],
    }));
    return c.json(data);
  });

  // ---------- bookings ----------
  app.get('/api/bookings/:id/full', async (c) => {
    const id = c.req.param('id');
    const data = await asUser(c, async (tx) => {
      await tx.query(`select public.release_expired_holds()`);
      const [booking] = await tx.query(`select * from public.bookings where id = $1`, [id]);
      if (!booking) throw new HttpError(404, 'Booking not found.');
      return {
        booking,
        money: (await tx.query(`select * from public.booking_money where booking_id = $1`, [id]))[0],
        quotes: await tx.query(`select * from public.quotes where booking_id = $1 order by version_no desc`, [id]),
        payments: await tx.query(`select * from public.payments where booking_id = $1 order by received_at, created_at`, [id]),
        reservations: await tx.query(`select *, lower(during) as starts_at, upper(during) as ends_at from public.reservations where booking_id = $1 order by created_at desc`, [id]),
        expenses: await tx.query(`select * from public.expenses where booking_id = $1 order by expense_date`, [id]),
        media: await tx.query(`select * from public.media where booking_id = $1 and not archived order by created_at desc`, [id]),
        links: await tx.query(`select id, media_ids, expires_at, revoked_at, last_used_at, note, created_at from public.delivery_links where booking_id = $1 order by created_at desc`, [id]),
        conflicts: booking.event_date && booking.package_id ? await tx.query(`select * from public.reservation_conflicts($1)`, [id]) : [],
        partner: booking.partner_id ? (await tx.query(`select * from public.partners where id = $1`, [booking.partner_id]))[0] : null,
      };
    });
    return c.json(data);
  });

  app.post('/api/bookings/:id/hold', async (c) => {
    const body = await c.req.json<any>();
    const out = await asUser(c, (tx) => tx.query(`select public.place_hold($1, $2::timestamptz) as r`, [c.req.param('id'), body.until]));
    return c.json(out[0].r);
  });

  app.post('/api/bookings/:id/release-hold', async (c) => {
    await asUser(c, async (tx) => {
      await tx.query(`update public.reservations set status = 'released', released_reason = 'Released by admin' where booking_id = $1 and status = 'hold'`, [c.req.param('id')]);
      await tx.query(`update public.bookings set hold_expires_at = null where id = $1`, [c.req.param('id')]);
    });
    return c.json({ ok: true });
  });

  app.post('/api/bookings/:id/confirm', async (c) => {
    const out = await asUser(c, (tx) => tx.query(`select public.confirm_booking($1) as r`, [c.req.param('id')]));
    return c.json(out[0].r);
  });

  app.get('/api/calendar', async (c) => {
    const rows = await asUser(c, async (tx) => {
      await tx.query(`select public.release_expired_holds()`);
      return tx.query(
        `select b.id, b.customer_name, b.event_date, b.stage, b.package_id, b.venue_name, b.town, b.start_time, b.end_time, b.setup_time, b.pickup_time,
                b.hold_expires_at, b.followup_date,
                (select string_agg(distinct r.status, ',') from public.reservations r where r.booking_id = b.id and r.status in ('hold','confirmed')) as reserved
           from public.bookings b where not b.archived and b.event_date is not null order by b.event_date`,
      );
    });
    return c.json(rows);
  });

  // ---------- quotes ----------
  app.post('/api/quotes', async (c) => {
    const body = await c.req.json<any>();
    const extras: { label: string; cents: number }[] = Array.isArray(body.extras)
      ? body.extras.filter((e: any) => e && e.label && Number.isInteger(e.cents)).map((e: any) => ({ label: String(e.label).slice(0, 80), cents: e.cents }))
      : [];
    const discount = Number.isInteger(body.discount_cents) ? Math.max(0, body.discount_cents) : 0;
    const row = await asUser(c, async (tx) => {
      const [s] = await tx.query<Assumptions & Record<string, any>>(`select * from public.settings where id = 1`);
      const [p] = await tx.query<any>(`select * from public.packages where id = $1 and not archived`, [body.package_id]);
      if (!s || !p) throw new HttpError(400, 'Choose a package.');
      if (p.price_cents == null) throw new HttpError(400, 'This package has no price yet.');
      let booking: any = null;
      if (body.booking_id) {
        [booking] = await tx.query(`select * from public.bookings where id = $1 for update`, [body.booking_id]);
        if (!booking) throw new HttpError(404, 'Booking not found.');
        if (['Completed', 'Lost', 'Canceled'].includes(booking.stage)) throw new HttpError(400, `This booking is ${booking.stage.toLowerCase()}.`);
      }
      const price = p.price_cents + extras.reduce((a, e) => a + e.cents, 0) - discount;
      if (price < 0) throw new HttpError(400, 'The discount is larger than the price.');
      const inv = invoice(price, s);
      const econ = eventEconomics({ ...p, price_cents: price }, s);
      const eventDate = body.event_date ?? booking?.event_date ?? null;
      const [{ n }] = await tx.query<{ n: number }>(
        `select coalesce(max(version_no), 0)::int + 1 as n from public.quotes where ($1::text is null and booking_id is null) or booking_id = $1`,
        [body.booking_id ?? null],
      );
      const [{ exp }] = await tx.query<{ exp: string }>(`select ((now() at time zone 'America/New_York')::date + $1::int)::text as exp`, [s.quote_valid_days]);
      const inputs = {
        package: { id: p.id, name: p.name, price_cents: p.price_cents, travel_cents: p.travel_cents, materials_cents: p.materials_cents, repairs_cents: p.repairs_cents, acquisition_cents: p.acquisition_cents, person_hours: p.person_hours, duration_hours: p.duration_hours, scope: p.scope, package_version: p.version },
        assumptions: { tax_rate: s.tax_rate, card_rate: s.card_rate, per_charge_cents: s.per_charge_cents, charges: s.charges, hour_rate_cents: s.hour_rate_cents, deposit_rate: s.deposit_rate, balance_due_days: s.balance_due_days, settings_version: s.version },
        extras,
        discount_cents: discount,
        tax_note: 'Estimate: assumes the whole rental is taxable at the rate shown. Confirm with a tax professional.',
      };
      const [q] = await tx.query(
        `insert into public.quotes(booking_id, package_id, version_no, client_name, event_date, expires_on, inputs, price_cents, tax_cents, total_cents,
            deposit_cents, balance_cents, balance_due_on, fees_est_cents, after_time_cents, inclusions, status)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'Draft') returning *`,
        [
          body.booking_id ?? null,
          p.id,
          n,
          body.client_name ?? booking?.customer_name ?? null,
          eventDate,
          exp,
          JSON.stringify(inputs),
          inv.price_cents,
          inv.tax_cents,
          inv.total_cents,
          inv.deposit_cents,
          inv.balance_cents,
          balanceDueOn(eventDate, s.balance_due_days),
          inv.fees_est_cents,
          econ.ok ? econ.after_time_cents : null,
          body.inclusions ?? p.scope,
        ],
      );
      if (booking && booking.stage === 'Inquiry') await tx.query(`update public.bookings set stage = 'Quoted' where id = $1`, [booking.id]);
      return q;
    });
    return c.json(row, 201);
  });

  app.post('/api/quotes/:id/status', async (c) => {
    const { status } = await c.req.json<any>();
    const id = c.req.param('id');
    const out = await asUser(c, async (tx) => {
      if (status === 'Accepted') return (await tx.query(`select public.accept_quote($1) as r`, [id]))[0].r;
      if (!['Sent', 'Declined', 'Expired', 'Draft'].includes(status)) throw new HttpError(400, 'Unknown status.');
      const rows = await tx.query(`update public.quotes set status = $2 where id = $1 returning id`, [id, status]);
      if (!rows[0]) throw new HttpError(404, 'Quote not found.');
      return { ok: true };
    });
    return c.json(out);
  });

  // ---------- payments ----------
  app.post('/api/payments', async (c) => {
    const b = await c.req.json<any>();
    const out = await asUser(c, (tx) =>
      tx.query(`select public.record_payment($1,$2,$3,$4,$5,$6::date,$7,$8,$9,$10) as r`, [
        b.booking_id,
        b.external_reference,
        b.kind,
        b.amount_cents,
        b.fee_cents ?? null,
        b.received_at || null,
        b.status ?? 'Cleared',
        b.refund_of_id ?? null,
        b.method ?? null,
        b.notes ?? null,
      ]),
    );
    return c.json(out[0].r, out[0].r.duplicate ? 200 : 201);
  });

  // ---------- media ----------
  const MEDIA_META = ['title', 'category', 'booking_id', 'listing_id', 'product', 'theme', 'shot_index', 'creator', 'rights_status', 'rights_note', 'approval', 'version_label', 'expires_at', 'delete_after'];

  function mediaFields(src: Record<string, unknown>) {
    const out: Record<string, unknown> = {};
    for (const k of MEDIA_META) {
      const v = src[k];
      if (v === undefined) continue;
      out[k] = v === '' || v === 'null' ? null : k === 'shot_index' && v != null ? Number(v) : v;
    }
    const uses = src.permitted_uses;
    if (typeof uses === 'string') out.permitted_uses = uses ? uses.split(',').map((s) => s.trim()).filter(Boolean) : ['Internal'];
    else if (Array.isArray(uses)) out.permitted_uses = uses;
    return out;
  }

  app.post('/api/media/upload', async (c) => {
    const form = await c.req.parseBody();
    const file = form.file;
    if (!(file instanceof File)) throw new HttpError(400, 'Choose a file to upload.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const v = await validateUpload(bytes, file.type);
    const meta = mediaFields(form as Record<string, unknown>);
    if (!meta.title) meta.title = file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Untitled';
    if (meta.category === 'Inspiration') throw new HttpError(400, 'Save inspiration as a link to the original page instead of uploading a copy.');
    const key = await files.put(bytes, v.ext, v.mime, c.get('token'));
    const fields: Record<string, unknown> = { ...meta, kind: v.kind, mime: v.mime, size_bytes: bytes.byteLength, checksum: v.checksum, storage_key: key, uploaded_by: c.get('claims').sub };
    const keys = Object.keys(fields);
    const row = await asUser(c, (tx) =>
      tx.query(`insert into public.media (${keys.map(ident).join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning *`, keys.map((k) => fields[k])),
    );
    if (form.expense_id) {
      await asUser(c, (tx) => tx.query(`update public.expenses set receipt_media_id = $1 where id = $2`, [row[0].id, form.expense_id]));
    }
    return c.json(row[0], 201);
  });

  app.post('/api/media/link', async (c) => {
    const body = await c.req.json<any>();
    const url = String(body.url ?? '');
    if (!/^https?:\/\/[^\s]+$/i.test(url)) throw new HttpError(400, 'Enter a full web address starting with https://');
    const fields: Record<string, unknown> = { ...mediaFields(body), kind: 'Link', url, uploaded_by: c.get('claims').sub };
    if (!fields.title) fields.title = new URL(url).hostname;
    if (!fields.category) fields.category = 'Inspiration';
    const keys = Object.keys(fields);
    const row = await asUser(c, (tx) =>
      tx.query(`insert into public.media (${keys.map(ident).join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning *`, keys.map((k) => fields[k])),
    );
    return c.json(row[0], 201);
  });

  const SAFE_INLINE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'audio/mpeg', 'audio/wav', 'audio/mp4', 'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf']);
  function fileResponse(c: C, bytes: Uint8Array, mime: string, name: string, download: boolean) {
    const inline = !download && SAFE_INLINE.has(mime);
    c.header('Content-Type', mime);
    c.header('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${name.replace(/[^\w.-]+/g, '_')}"`);
    c.header('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox");
    c.header('Cache-Control', 'private, no-store');
    return c.body(bytes as any);
  }

  app.get('/api/files/:id', async (c) => {
    const [m] = await asUser(c, (tx) => tx.query<any>(`select id, title, mime, storage_key, kind from public.media where id = $1`, [c.req.param('id')]));
    if (!m || !m.storage_key) throw new HttpError(404, 'File not found.');
    const bytes = await files.get(m.storage_key, c.get('token'));
    if (!bytes) throw new HttpError(404, 'The file contents are missing. Restore them from the file backup.');
    const ext = m.storage_key.split('.').pop();
    return fileResponse(c, bytes, m.mime, `${m.title}.${ext}`, c.req.query('download') === '1');
  });

  // ---------- private client delivery links ----------
  app.post('/api/delivery-links', async (c) => {
    const body = await c.req.json<any>();
    const days = Math.min(Math.max(Number(body.days ?? 7), 1), 30);
    const ids: string[] = Array.isArray(body.media_ids) ? body.media_ids.map(String) : [];
    if (!ids.length) throw new HttpError(400, 'Choose at least one approved delivery file.');
    const token = randomToken(24);
    const th = await sha256(token);
    const row = await asUser(c, async (tx) => {
      const ok = await tx.query<{ id: string }>(
        `select id from public.media where id = any($1::text[]) and booking_id = $2 and category = 'Delivery' and approval = 'Approved'
            and not archived and storage_key is not null and (delete_after is null or delete_after >= current_date)`,
        [ids, body.booking_id],
      );
      if (ok.length !== ids.length) throw new HttpError(400, 'Only approved delivery files for this booking can be shared.');
      return (
        await tx.query(
          `insert into public.delivery_links(booking_id, token_hash, media_ids, expires_at, note) values ($1, $2, $3, now() + make_interval(days => $4), $5)
           returning id, booking_id, media_ids, expires_at, note`,
          [body.booking_id, th, ids, days, body.note ?? null],
        )
      )[0];
    });
    // The full link is shown once. Only its hash is stored.
    return c.json({ ...row, path: `/share/${token}` }, 201);
  });

  app.post('/api/delivery-links/:id/revoke', async (c) => {
    await asUser(c, (tx) => tx.query(`update public.delivery_links set revoked_at = now() where id = $1 and revoked_at is null`, [c.req.param('id')]));
    return c.json({ ok: true });
  });

  async function resolveLink(token: string) {
    return db.asOwner(async (tx) => {
      const [l] = await tx.query<any>(`select * from public.delivery_links where token_hash = $1`, [await sha256(token)]);
      if (!l || l.revoked_at || new Date(l.expires_at) <= new Date()) return null;
      const media = await tx.query<any>(
        `select id, title, mime, storage_key, kind, size_bytes from public.media where id = any($1::text[]) and booking_id = $2 and category = 'Delivery'
            and approval = 'Approved' and not archived and (delete_after is null or delete_after >= current_date)`,
        [l.media_ids, l.booking_id],
      );
      await tx.query(`update public.delivery_links set last_used_at = now() where id = $1`, [l.id]);
      return { link: l, media };
    });
  }

  app.get('/share/:token', async (c) => {
    const r = await resolveLink(c.req.param('token'));
    c.header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; media-src 'self'");
    if (!r) return c.html(sharePage('This link has expired or was turned off', '<p>Please contact HDS Rentals for a new link.</p>'), 410);
    const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
    const items = r.media
      .map((m: any) => `<li><a href="/share/${esc(c.req.param('token'))}/${esc(m.id)}">${esc(m.title)}</a> <small>${esc(m.kind)}, ${Math.ceil((m.size_bytes ?? 0) / 1024)} KB</small></li>`)
      .join('');
    return c.html(sharePage('Your HDS Rentals files', `<ul>${items || '<li>No files are available.</li>'}</ul><p><small>This private link expires ${esc(new Date(r.link.expires_at).toLocaleString('en-US', { timeZone: 'America/New_York' }))} (New York time).</small></p>`));
  });

  app.get('/share/:token/:mediaId', async (c) => {
    const r = await resolveLink(c.req.param('token'));
    const m = r?.media.find((x: any) => x.id === c.req.param('mediaId'));
    if (!r || !m) return c.text('This link has expired or was turned off.', 410);
    const bytes = await files.getForDelivery(m.storage_key);
    if (!bytes) return c.text('File unavailable.', 404);
    return fileResponse(c, bytes, m.mime, `${m.title}.${m.storage_key.split('.').pop()}`, true);
  });

  // ---------- search ----------
  app.get('/api/search', async (c) => {
    const q = (c.req.query('q') ?? '').trim();
    if (q.length < 2) return c.json([]);
    const like = `%${q.replace(/[%_\\]/g, (m) => '\\' + m)}%`;
    const rows = await asUser(c, (tx) =>
      tx.query(
        `select * from (
          select 'research' as type, id, id || ' · ' || title as title, topic as sub from public.research where not archived and concat_ws(' ', id, topic, title, finding, next, town, notes, decision, url) ilike $1
          union all select 'listings', id, name || ' — ' || coalesce(offer,''), kind from public.listings where not archived and concat_ws(' ', id, name, offer, basis, source_id, notes, url) ilike $1
          union all select 'tasks', id, id || ' · ' || task, status from public.tasks where not archived and concat_ws(' ', id, task, completion, evidence, blocker) ilike $1
          union all select 'partners', id, name, coalesce(town, kind) from public.partners where not archived and concat_ws(' ', id, name, town, kind, notes, first_question, source_id) ilike $1
          union all select 'bookings', id, customer_name, coalesce(event_date::text, stage) from public.bookings where not archived and concat_ws(' ', id, customer_name, venue_name, town, contact, notes) ilike $1
          union all select 'expenses', id, item, coalesce(vendor,'') from public.expenses where not archived and concat_ws(' ', id, item, vendor, category, budget_id, notes) ilike $1
          union all select 'budget', id, id || ' · ' || name, 'Budget line' from public.budget_lines where not archived and concat_ws(' ', id, name, note) ilike $1
          union all select 'media', id, title, category from public.media where not archived and concat_ws(' ', id, title, theme, product, category) ilike $1
          union all select 'decisions', id, question, status from public.decisions where not archived and concat_ws(' ', id, question, reason, alternatives) ilike $1
        ) s limit 40`,
        [like],
      ),
    );
    return c.json(rows);
  });

  // ---------- private backup (database rows; files are backed up by the CLI) ----------
  app.get('/api/backup', async (c) => {
    const tables = ['members', 'settings', 'packages', 'scenarios', 'budget_lines', 'bookings', 'media', 'expenses', 'research', 'decisions', 'tasks', 'listings', 'listing_prices', 'partners', 'acceptances', 'quotes', 'reservations', 'payments', 'app_meta'];
    const out: Record<string, unknown[]> = {};
    await asUser(c, async (tx) => {
      for (const t of tables) out[t] = await tx.query(`select * from public.${ident(t)}`);
    });
    c.header('Content-Disposition', `attachment; filename="hds-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    return c.json({ format: 'hds-backup-v1', exported_at: new Date().toISOString(), note: 'Database rows only. File contents are backed up separately with npm run backup.', tables: out });
  });

  return app;
}

function sharePage(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:560px;margin:48px auto;padding:0 20px;color:#1f1d1a;background:#fbf8f3}h1{font-family:Georgia,serif;font-weight:500}a{color:#1f4d3a}li{margin:8px 0}</style></head>
<body><h1>${title}</h1>${body}</body></html>`;
}
