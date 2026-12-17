// Private one-time import of the HDS JSON snapshot.
// - Stable IDs from the source (R01, T01, L01, E01, Box...).
// - Insert-only: re-running never overwrites admin edits and never duplicates rows.
// - Errors name row IDs only; no private content is printed.
import { createHash } from 'node:crypto';
import type { Database, Tx } from './db.js';
import { dollarsToCents } from '../shared/calc.js';

export interface ImportReport {
  dryRun: boolean;
  sourceHash: string;
  errors: string[];
  tables: Record<string, { inSource: number; inserted: number; kept: number }>;
}

const EQUIPMENT_LINES = new Set(['Box', 'Phone', 'Stand', 'Tripod', 'Kit', 'Freight']);
const PACKAGE_ASSETS: Record<string, string[]> = { Magazine: ['magazine-kit'], Audio: ['audio-kit'], Duo: ['magazine-kit', 'audio-kit'] };
const LISTING_BUDGET: Record<string, string> = { L12: 'Box', L13: 'Box', L14: 'Box', L15: 'Phone', L16: 'Stand', L17: 'Tripod', L18: 'Box', L19: 'Phone' };
const PROSPECT_DETAILS: Record<string, { town: string; kind: string }> = {
  R40: { town: 'Belleville', kind: 'Venue' },
  R41: { town: 'Nutley', kind: 'Venue' },
  R42: { town: 'Belleville', kind: 'Venue' },
  R43: { town: 'Montclair', kind: 'Venue' },
  R44: { town: 'Newark', kind: 'Campus' },
  R45: { town: 'Newark', kind: 'Campus' },
};
/** Optional decision log loaded from a private file (HDS-Decisions.json beside the snapshot). Never stored in source. */
export interface DecisionSeed {
  id: string;
  question: string;
  alternatives?: string;
  status?: string;
  reason?: string;
  source_ids?: string[];
}

const sourceIds = (s: string | null | undefined) => Array.from(new Set((s ?? '').match(/\bR\d{2}\b/g) ?? []));

function need(errors: string[], table: string, id: string | undefined, row: any, fields: string[]) {
  for (const f of fields) {
    if (row[f] === undefined || row[f] === null || row[f] === '') errors.push(`${table} ${id ?? '(no id)'}: missing ${f}`);
  }
}

export function validate(data: any): string[] {
  const errors: string[] = [];
  if (!data || typeof data !== 'object') return ['Source is not a JSON object'];
  if (data.as_of !== '2026-12-17') errors.push(`Snapshot date is ${String(data.as_of)}, expected 2026-12-17`);
  const lists: [string, string[]][] = [
    ['research', ['id', 'topic', 'title']],
    ['launch', ['id', 'task']],
    ['listings', ['id', 'kind', 'name']],
    ['budget', ['id', 'name']],
    ['expenses', ['id', 'item', 'date', 'status']],
    ['packages', ['package', 'price_usd']],
    ['prospects', ['name', 'source_id']],
    ['scenarios', ['description']],
  ];
  for (const [key, fields] of lists) {
    if (!Array.isArray(data[key])) {
      errors.push(`${key}: missing list`);
      continue;
    }
    const seen = new Set<string>();
    data[key].forEach((row: any, i: number) => {
      const id = row.id ?? row.package ?? row.source_id ?? `#${i + 1}`;
      need(errors, key, id, row, fields);
      if (seen.has(id)) errors.push(`${key} ${id}: duplicate id in source`);
      seen.add(id);
    });
  }
  for (const e of data.expenses ?? []) {
    if (typeof e.usd !== 'number' || e.usd < 0) errors.push(`expenses ${e.id}: amount must be a number at or above zero`);
    if (!['Paid', 'Pending'].includes(e.status)) errors.push(`expenses ${e.id}: unknown status`);
  }
  for (const l of data.listings ?? []) if (!['Supplier', 'Competitor'].includes(l.kind)) errors.push(`listings ${l.id}: unknown kind`);
  return errors;
}

async function insertRows(tx: Tx, table: string, rows: Record<string, unknown>[], conflict = 'id') {
  let inserted = 0;
  for (const row of rows) {
    const cols = Object.keys(row);
    const vals = cols.map((c) => row[c]);
    const res = await tx.query(
      `insert into public.${table} (${cols.join(',')}) values (${cols.map((_, i) => `$${i + 1}`).join(',')}) on conflict (${conflict}) do nothing returning 1 as ok`,
      vals,
    );
    inserted += res.length;
  }
  return { inSource: rows.length, inserted, kept: rows.length - inserted };
}

class DryRunRollback extends Error {}

export async function runImport(db: Database, raw: string, opts: { dryRun?: boolean; decisions?: DecisionSeed[] } = {}): Promise<ImportReport> {
  const sourceHash = createHash('sha256').update(raw).digest('hex');
  let data: any;
  try {
    data = JSON.parse(raw);
  } catch {
    return { dryRun: !!opts.dryRun, sourceHash, errors: ['Source file is not valid JSON'], tables: {} };
  }
  const errors = validate(data);
  const report: ImportReport = { dryRun: !!opts.dryRun, sourceHash, errors, tables: {} };
  if (errors.length) return report;

  const a = data.assumptions;
  const t = report.tables;
  try {
    await db.asOwner(async (tx) => {
      t.settings = await insertRows(tx, 'settings', [
        {
          id: 1,
          tax_rate: a.tax_rate,
          card_rate: a.card_rate,
          per_charge_cents: dollarsToCents(a.per_charge_usd),
          charges: a.charges,
          hour_rate_cents: dollarsToCents(a.person_hour_usd),
          deposit_rate: a.deposit_rate,
        },
      ]);
      t.packages = await insertRows(
        tx,
        'packages',
        data.packages.map((p: any, i: number) => ({
          id: p.package,
          name: p.package === 'Magazine' ? 'Magazine Photo Booth' : p.package === 'Audio' ? 'Audio Guestbook' : 'Duo (both rentals together)',
          price_cents: dollarsToCents(p.price_usd),
          travel_cents: dollarsToCents(p.travel),
          materials_cents: dollarsToCents(p.materials),
          repairs_cents: dollarsToCents(p.repairs),
          acquisition_cents: dollarsToCents(p.acquisition),
          person_hours: p.person_hours,
          planned_events: p.planned_events,
          duration_hours: p.duration_hours,
          scope: p.scope,
          assets: PACKAGE_ASSETS[p.package] ?? [],
          expected_after_cents: dollarsToCents(p.after_time_usd),
          sort: i,
        })),
      );
      t.scenarios = await insertRows(
        tx,
        'scenarios',
        data.scenarios.map((s: any, i: number) => ({
          id: `S${String(i + 1).padStart(2, '0')}`,
          description: s.description,
          changes: JSON.stringify(s.changes ?? {}),
          expected_surplus_cents: dollarsToCents(s.surplus_usd),
          sort: i,
        })),
      );
      t.budget_lines = await insertRows(
        tx,
        'budget_lines',
        data.budget.map((b: any, i: number) => ({
          id: b.id,
          name: b.name,
          plan_cents: dollarsToCents(b.plan_usd),
          is_equipment: EQUIPMENT_LINES.has(b.id),
          note: b.note,
          source_ids: sourceIds(b.note),
          sort: i,
        })),
      );
      // Summary amounts (logged_usd, paid_usd) are derived from expense rows, never imported as purchases.
      t.expenses = await insertRows(
        tx,
        'expenses',
        data.expenses.map((e: any) => ({
          id: e.id,
          expense_date: e.date,
          item: e.item,
          vendor: e.vendor,
          category: e.category,
          amount_cents: dollarsToCents(e.usd),
          status: e.status,
          paid_at: e.status === 'Paid' ? e.date : null,
          budget_id: e.budget_id,
        })),
      );
      t.research = await insertRows(
        tx,
        'research',
        data.research.map((r: any) => ({
          id: r.id,
          topic: r.topic,
          title: r.title,
          url: r.url,
          finding: r.finding,
          next: r.next,
          basis: r.basis,
          reviewed: r.reviewed,
          town: PROSPECT_DETAILS[r.id]?.town ?? null,
        })),
      );
      t.tasks = await insertRows(
        tx,
        'tasks',
        data.launch.map((x: any, i: number) => ({
          id: x.id,
          sort: i + 1,
          when_label: x.when,
          task: x.task,
          completion: x.completion,
          status: x.status ?? 'Not started',
          source_ids: sourceIds(x.completion),
        })),
      );
      t.listings = await insertRows(
        tx,
        'listings',
        data.listings.map((l: any) => ({
          id: l.id,
          kind: l.kind,
          name: l.name,
          offer: l.offer,
          price_cents: l.price_usd == null ? null : dollarsToCents(l.price_usd),
          basis: l.basis,
          duration_hours: /(\d+(?:\.\d+)?) hours?/.exec(l.basis ?? '')?.[1] ?? null,
          source_id: l.source_id,
          url: l.url,
          verified_quote: !!l.verified_quote,
          budget_id: LISTING_BUDGET[l.id] ?? null,
          last_checked: data.as_of,
          status: l.kind === 'Competitor' ? 'Watching' : 'Researching',
        })),
      );
      t.listing_prices = await insertRows(
        tx,
        'listing_prices',
        data.listings
          .filter((l: any) => l.price_usd != null)
          .map((l: any) => ({
            id: `P-${l.id}-0`,
            listing_id: l.id,
            observed_on: data.as_of,
            price_type: l.verified_quote ? 'Written quote' : 'Advertised',
            price_cents: dollarsToCents(l.price_usd),
            status: 'Recorded',
            note: 'Imported from the 17 Dec 2026 research snapshot',
          })),
      );
      t.partners = await insertRows(
        tx,
        'partners',
        data.prospects.map((p: any) => ({
          id: `C${p.source_id.slice(1)}`,
          name: p.name,
          kind: PROSPECT_DETAILS[p.source_id]?.kind ?? 'Venue',
          pilot_group: 'venues',
          town: PROSPECT_DETAILS[p.source_id]?.town ?? null,
          source_id: p.source_id,
          contact_page: p.contact_page,
          first_question: p.first_question,
          stage: p.stage === 'Uncontacted' ? 'Uncontacted' : 'Contacted',
          next_action: p.first_question,
        })),
      );
      t.decisions = await insertRows(
        tx,
        'decisions',
        (opts.decisions ?? []).filter((d) => d && typeof d.id === 'string' && typeof d.question === 'string').map((d) => ({ ...d, review_date: data.as_of })),
      );
      t.app_meta = await insertRows(
        tx,
        'app_meta',
        [
          { key: 'pilot', value: JSON.stringify(data.pilot) },
          { key: 'media_shot_list', value: JSON.stringify(data.media_shot_list) },
          { key: 'lifecycle', value: JSON.stringify(data.lifecycle) },
          { key: 'policies', value: JSON.stringify(data.policies) },
          { key: 'acceptance_tests', value: JSON.stringify(data.acceptance_tests) },
          { key: 'site_plan', value: JSON.stringify(data.site_plan) },
          { key: 'snapshot', value: JSON.stringify({ as_of: data.as_of, scope: data.scope, summary: data.summary, source_workbook: data.source_workbook }) },
          { key: 'cutover', value: JSON.stringify({ source_of_truth: 'workbook', verified_by: [], switched_at: null }) },
        ],
        'key',
      );
      if (data.bookings?.length) report.errors.push('bookings: snapshot contains bookings; expected none. They were not imported.');
      if (data.media?.length) report.errors.push('media: snapshot contains media rows; expected none. They were not imported.');
      if (opts.dryRun) throw new DryRunRollback();
      await tx.query('insert into public.import_runs(source_hash, summary) values ($1, $2)', [sourceHash, JSON.stringify(t)]);
    });
  } catch (e) {
    if (!(e instanceof DryRunRollback)) {
      const err = e as { message?: string; code?: string };
      report.errors.push(`Import failed and was rolled back (${err.code ?? 'error'}): ${err.message ?? 'unknown'}`);
    }
  }
  return report;
}

/** Reconciliation checks from the brief, run against the database. */
export async function reconcile(db: Database, data: any) {
  return db.asOwner(async (tx) => {
    const one = async (sql: string) => (await tx.query(sql))[0];
    const ids = (await tx.query<{ id: string }>('select id from public.research')).map((r) => r.id);
    const missingResearch = (data.research as any[]).map((r) => r.id).filter((id) => !ids.includes(id));
    const exp = await one(`select count(*)::int n, coalesce(sum(amount_cents),0)::int total,
       coalesce(sum(amount_cents) filter (where status='Paid'),0)::int paid,
       coalesce(sum(amount_cents) filter (where status='Pending'),0)::int pending from public.expenses where not archived`);
    const counts = await one(`select
       (select count(*)::int from public.budget_lines) budget_lines,
       (select count(*)::int from public.tasks) tasks,
       (select count(*)::int from public.listings) listings,
       (select count(*)::int from public.packages) packages,
       (select count(*)::int from public.partners where stage = 'Uncontacted') uncontacted,
       (select count(*)::int from public.bookings) bookings,
       (select count(*)::int from public.media) media,
       (select count(*)::int from public.research) research`);
    const checks = [
      { check: 'Research entries (all original IDs)', expected: data.research.length, actual: counts.research, ok: missingResearch.length === 0 && counts.research >= data.research.length },
      { check: 'Budget lines', expected: 13, actual: counts.budget_lines, ok: counts.budget_lines === 13 },
      { check: 'Launch tasks', expected: 18, actual: counts.tasks, ok: counts.tasks === 18 },
      { check: 'Comparison listings', expected: 19, actual: counts.listings, ok: counts.listings === 19 },
      { check: 'HDS packages', expected: 3, actual: counts.packages, ok: counts.packages === 3 },
      { check: 'Uncontacted prospects', expected: 6, actual: counts.uncontacted, ok: counts.uncontacted === 6 },
      { check: 'Expense entries', expected: 3, actual: exp.n, ok: exp.n === 3 },
      { check: 'Expenses total (cents)', expected: 4400, actual: exp.total, ok: exp.total === 4400 },
      { check: 'Expenses paid (cents)', expected: 3200, actual: exp.paid, ok: exp.paid === 3200 },
      { check: 'Expenses pending (cents)', expected: 1200, actual: exp.pending, ok: exp.pending === 1200 },
      { check: 'Bookings start empty', expected: 0, actual: counts.bookings, ok: counts.bookings === 0 },
      { check: 'Media starts empty', expected: 0, actual: counts.media, ok: counts.media === 0 },
    ];
    return { checks, missingResearch };
  });
}
