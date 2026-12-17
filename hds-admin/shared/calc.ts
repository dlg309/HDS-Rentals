// HDS Rentals money rules. All amounts are integer cents. Rates are decimals.
// Rounding happens to the nearest cent at each step named in the brief.

export interface Assumptions {
  tax_rate: number;
  card_rate: number;
  per_charge_cents: number;
  charges: number;
  hour_rate_cents: number;
  deposit_rate: number;
  balance_due_days: number;
}

export interface PackageInputs {
  id: string;
  name?: string;
  price_cents: number | null;
  travel_cents: number | null;
  materials_cents: number | null;
  repairs_cents: number | null;
  acquisition_cents: number | null;
  person_hours: number | null;
  planned_events: number;
}

export const DEFAULT_ASSUMPTIONS: Assumptions = {
  tax_rate: 0.06625,
  card_rate: 0.029,
  per_charge_cents: 30,
  charges: 2,
  hour_rate_cents: 2500,
  deposit_rate: 0.3,
  balance_due_days: 7,
};

/** Round half away from zero to a whole cent, guarding against binary float noise. */
export function roundCents(x: number): number {
  const s = Math.sign(x);
  return s * Math.round(Math.abs(x) + 1e-9);
}

export function dollarsToCents(d: number): number {
  return roundCents(d * 100);
}

export function taxCents(priceCents: number, a: Pick<Assumptions, 'tax_rate'>): number {
  return roundCents(priceCents * a.tax_rate);
}

export interface InvoiceBreakdown {
  price_cents: number;
  tax_cents: number;
  total_cents: number;
  deposit_cents: number;
  balance_cents: number;
  fees_est_cents: number;
}

export function invoice(priceCents: number, a: Assumptions): InvoiceBreakdown {
  const tax = taxCents(priceCents, a);
  const total = priceCents + tax;
  const deposit = roundCents(total * a.deposit_rate);
  // Processing estimate: card rate on the tax-inclusive invoice plus a per-charge fee, rounded once.
  const fees = roundCents(total * a.card_rate + a.per_charge_cents * a.charges);
  return { price_cents: priceCents, tax_cents: tax, total_cents: total, deposit_cents: deposit, balance_cents: total - deposit, fees_est_cents: fees };
}

export const PACKAGE_COST_FIELDS = ['price_cents', 'travel_cents', 'materials_cents', 'repairs_cents', 'acquisition_cents', 'person_hours'] as const;

const FIELD_LABELS: Record<string, string> = {
  price_cents: 'price',
  travel_cents: 'travel',
  materials_cents: 'supplies',
  repairs_cents: 'repair allowance',
  acquisition_cents: 'marketing per booking',
  person_hours: 'person-hours',
};

export interface EventEconomics {
  ok: boolean;
  missing: string[];
  invoice?: InvoiceBreakdown;
  direct_costs_cents?: number;
  owner_time_cents?: number;
  /** Amount left per event after direct costs, fees and owner time. */
  after_time_cents?: number;
}

export interface Adjustments {
  /** Extra USD (as cents) of supplies per Magazine or Duo event. */
  extra_cents?: number;
  /** Additional combined person-hours per event. */
  hours?: number;
  /** Additional USD (as cents) charged per Magazine or Duo event. */
  up_cents?: number;
}

const coverPackages = new Set(['Magazine', 'Duo']);

export function eventEconomics(p: PackageInputs, a: Assumptions, adj: Adjustments = {}): EventEconomics {
  const missing = PACKAGE_COST_FIELDS.filter((f) => p[f] === null || p[f] === undefined || Number.isNaN(p[f] as number)).map((f) => FIELD_LABELS[f]);
  if (missing.length) return { ok: false, missing };
  const isCover = coverPackages.has(p.id);
  const price = (p.price_cents as number) + (isCover ? adj.up_cents ?? 0 : 0);
  const inv = invoice(price, a);
  const direct =
    (p.travel_cents as number) + (p.materials_cents as number) + (isCover ? adj.extra_cents ?? 0 : 0) + (p.repairs_cents as number) + (p.acquisition_cents as number);
  const hours = (p.person_hours as number) + (adj.hours ?? 0);
  const ownerTime = roundCents(hours * a.hour_rate_cents);
  return {
    ok: true,
    missing: [],
    invoice: inv,
    direct_costs_cents: direct,
    owner_time_cents: ownerTime,
    after_time_cents: price - direct - inv.fees_est_cents - ownerTime,
  };
}

/** Bookings needed to recover fixed costs; null means no payback at this price. */
export function paybackBookings(fixedCents: number, afterTimeCents: number): number | null {
  if (afterTimeCents <= 0) return null;
  return Math.ceil(fixedCents / afterTimeCents - 1e-12);
}

export interface ScenarioChanges {
  extra?: number;
  hours?: number;
  annual?: number;
  up?: number;
  n?: number[];
}

export interface ForecastResult {
  ok: boolean;
  missing: string[];
  revenue_cents: number;
  after_time_cents: number;
  fixed_cents: number;
  surplus_cents: number;
  rows: { id: string; count: number; per_event_after_cents: number | null; revenue_cents: number }[];
}

/** Annual forecast in package order. Forecasts only: never mixed with actual sales. */
export function forecast(pkgs: PackageInputs[], a: Assumptions, fixedCents: number, changes: ScenarioChanges = {}): ForecastResult {
  const adj: Adjustments = {
    extra_cents: dollarsToCents(changes.extra ?? 0),
    hours: changes.hours ?? 0,
    up_cents: dollarsToCents(changes.up ?? 0),
  };
  const fixed = fixedCents + dollarsToCents(changes.annual ?? 0);
  const missing: string[] = [];
  let revenue = 0;
  let after = 0;
  const rows = pkgs.map((p, i) => {
    const count = changes.n?.[i] ?? p.planned_events;
    const e = eventEconomics(p, a, adj);
    if (!e.ok) {
      missing.push(...e.missing.map((m) => `${p.name ?? p.id}: ${m}`));
      return { id: p.id, count, per_event_after_cents: null, revenue_cents: 0 };
    }
    revenue += count * (e.invoice as InvoiceBreakdown).price_cents;
    after += count * (e.after_time_cents as number);
    return { id: p.id, count, per_event_after_cents: e.after_time_cents as number, revenue_cents: count * (e.invoice as InvoiceBreakdown).price_cents };
  });
  return { ok: missing.length === 0, missing, revenue_cents: revenue, after_time_cents: after, fixed_cents: fixed, surplus_cents: after - fixed, rows };
}

export interface BudgetLineLike {
  id: string;
  plan_cents: number;
  is_equipment: boolean;
}
export interface ExpenseLike {
  amount_cents: number;
  status: string;
  budget_id: string | null;
  booking_id: string | null;
  archived?: boolean;
}

export interface BudgetTotals {
  lines: { id: string; plan_cents: number; logged_cents: number; paid_cents: number; cost_cents: number; is_equipment: boolean }[];
  equipment_cents: number;
  fixed_cents: number;
  paid_fixed_cents: number;
  remaining_cents: number;
  logged_cents: number;
  paid_cents: number;
  pending_cents: number;
  job_costs_cents: number;
}

/** Fixed budget: each line costs the greater of plan and logged bills. Job costs are kept separate. */
export function budgetTotals(lines: BudgetLineLike[], expenses: ExpenseLike[]): BudgetTotals {
  const live = expenses.filter((e) => !e.archived);
  const fixedBills = live.filter((e) => !e.booking_id);
  const out = lines.map((l) => {
    const mine = fixedBills.filter((e) => e.budget_id === l.id);
    const logged = mine.reduce((s, e) => s + e.amount_cents, 0);
    const paid = mine.filter((e) => e.status === 'Paid').reduce((s, e) => s + e.amount_cents, 0);
    return { id: l.id, plan_cents: l.plan_cents, logged_cents: logged, paid_cents: paid, cost_cents: Math.max(l.plan_cents, logged), is_equipment: l.is_equipment };
  });
  const fixed = out.reduce((s, l) => s + l.cost_cents, 0);
  const paidFixed = out.reduce((s, l) => s + l.paid_cents, 0);
  return {
    lines: out,
    equipment_cents: out.filter((l) => l.is_equipment).reduce((s, l) => s + l.cost_cents, 0),
    fixed_cents: fixed,
    paid_fixed_cents: paidFixed,
    remaining_cents: fixed - paidFixed,
    logged_cents: live.reduce((s, e) => s + e.amount_cents, 0),
    paid_cents: live.filter((e) => e.status === 'Paid').reduce((s, e) => s + e.amount_cents, 0),
    pending_cents: live.filter((e) => e.status === 'Pending').reduce((s, e) => s + e.amount_cents, 0),
    job_costs_cents: live.filter((e) => e.booking_id).reduce((s, e) => s + e.amount_cents, 0),
  };
}

export function formatUSD(cents: number | null | undefined, opts: { blank?: string } = {}): string {
  if (cents === null || cents === undefined || Number.isNaN(cents)) return opts.blank ?? '—';
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const s = (abs / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${neg ? '−' : ''}$${s}`;
}

/** Parse "$1,234.50" or "1234.5" into cents. Returns null for blank, NaN for invalid. */
export function parseUSD(input: string): number | null {
  const t = input.replace(/[$,\s]/g, '');
  if (t === '') return null;
  if (!/^-?\d*(\.\d{0,2})?$/.test(t) || t === '-' || t === '.') return NaN;
  return dollarsToCents(Number(t));
}

/** Balance due date: N days before the event (ISO date strings). */
export function balanceDueOn(eventDate: string | null, days: number): string | null {
  if (!eventDate) return null;
  const d = new Date(eventDate + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}
