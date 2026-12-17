import { describe, it, expect } from 'vitest';
import { DEFAULT_ASSUMPTIONS as A, invoice, eventEconomics, paybackBookings, forecast, budgetTotals, parseUSD, formatUSD, type PackageInputs } from '../shared/calc.js';
import { syntheticSnapshot } from './fixtures.js';

const snap = syntheticSnapshot();
const pkgs: PackageInputs[] = snap.packages.map((p) => ({
  id: p.package,
  price_cents: Math.round(p.price_usd * 100),
  travel_cents: Math.round(p.travel * 100),
  materials_cents: Math.round(p.materials * 100),
  repairs_cents: Math.round(p.repairs * 100),
  acquisition_cents: Math.round(p.acquisition * 100),
  person_hours: p.person_hours,
  planned_events: p.planned_events,
}));
const lines = snap.budget.map((b) => ({ id: b.id as string, plan_cents: Math.round((b.plan_usd as number) * 100), is_equipment: ['Box', 'Phone', 'Stand', 'Tripod', 'Kit', 'Freight'].includes(b.id as string) }));
const expenses = snap.expenses.map((e) => ({ amount_cents: Math.round(e.usd * 100), status: e.status, budget_id: e.budget_id, booking_id: null }));

describe('invoice', () => {
  it('Duo at $649: $43 tax, $692 total, $207.60 deposit, $484.40 balance', () => {
    const inv = invoice(64900, A);
    expect(inv).toMatchObject({ tax_cents: 4300, total_cents: 69200, deposit_cents: 20760, balance_cents: 48440 });
  });
  it('rounds processing fees once on the tax-inclusive invoice with two charges', () => {
    expect(invoice(64900, A).fees_est_cents).toBe(2067); // 2.9% × 692 + 0.60 = 20.668
    expect(invoice(44900, A).fees_est_cents).toBe(1448);
    expect(invoice(29900, A).fees_est_cents).toBe(985);
  });
});

describe('per-event economics', () => {
  it.each([
    ['Magazine', 19452, 14],
    ['Audio', 13915, 19],
    ['Duo', 35333, 8],
  ])('%s leaves the expected amount after owner time and pays back in the expected bookings', (id, after, payback) => {
    const e = eventEconomics(pkgs.find((p) => p.id === id)!, A);
    expect(e.ok).toBe(true);
    expect(e.after_time_cents).toBe(after);
    expect(paybackBookings(254287, e.after_time_cents!)).toBe(payback);
  });
  it('shows no payback when nothing is left', () => {
    expect(paybackBookings(254287, 0)).toBeNull();
    expect(paybackBookings(254287, -5)).toBeNull();
  });
  it('reports missing inputs instead of treating them as zero', () => {
    const e = eventEconomics({ ...pkgs[0], travel_cents: null }, A);
    expect(e.ok).toBe(false);
    expect(e.missing).toEqual(['travel']);
  });
  it('counts combined person-hours (two admins × three hours = six)', () => {
    const e = eventEconomics(pkgs[2], A);
    expect(e.owner_time_cents).toBe(6 * 2500);
  });
});

describe('budget', () => {
  const t = budgetTotals(lines, expenses);
  it('equipment and delivery $1,498.87; first-year fixed $2,542.87; still to fund $2,510.87', () => {
    expect(t.equipment_cents).toBe(149887);
    expect(t.fixed_cents).toBe(254287);
    expect(t.remaining_cents).toBe(251087);
  });
  it('derives $44 logged, $32 paid, $12 pending from expense rows without double counting', () => {
    expect(t.logged_cents).toBe(4400);
    expect(t.paid_cents).toBe(3200);
    expect(t.pending_cents).toBe(1200);
    expect(t.lines.find((l) => l.id === 'Web')!.cost_cents).toBe(4400);
  });
  it('a pending bill marked paid changes the split but not the total cost', () => {
    const paid = budgetTotals(lines, expenses.map((e) => ({ ...e, status: 'Paid' })));
    expect(paid.fixed_cents).toBe(254287);
    expect(paid.paid_cents).toBe(4400);
    expect(paid.remaining_cents).toBe(254287 - 4400);
  });
  it('uses the greater of plan and logged bills per line', () => {
    const over = budgetTotals(lines, [...expenses, { amount_cents: 5000, status: 'Paid', budget_id: 'Web', booking_id: null }]);
    expect(over.lines.find((l) => l.id === 'Web')!.cost_cents).toBe(9400);
  });
  it('keeps job costs separate from fixed costs', () => {
    const job = budgetTotals(lines, [...expenses, { amount_cents: 2500, status: 'Paid', budget_id: null, booking_id: 'B-1' }]);
    expect(job.fixed_cents).toBe(254287);
    expect(job.job_costs_cents).toBe(2500);
  });
});

describe('forecast and the eight scenarios', () => {
  it('base case: $6,138 pre-tax sales and $578.12 left', () => {
    const f = forecast(pkgs, A, 254287);
    expect(f.revenue_cents).toBe(613800);
    expect(f.surplus_cents).toBe(57812);
  });
  it.each(snap.scenarios.map((s) => [s.description, s.changes, Math.round(s.surplus_usd * 100)] as const))('%s', (_d, changes, expected) => {
    expect(forecast(pkgs, A, 254287, changes).surplus_cents).toBe(expected);
  });
});

describe('money input', () => {
  it('parses and formats dollars', () => {
    expect(parseUSD('$1,234.50')).toBe(123450);
    expect(parseUSD('')).toBeNull();
    expect(Number.isNaN(parseUSD('12.345'))).toBe(true);
    expect(formatUSD(-2188)).toBe('−$21.88');
  });
});
