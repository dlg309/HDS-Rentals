// Isolated synthetic snapshot with the same shape and financial inputs as the HDS plan.
// Research text, links and contacts are placeholders, so no private business notes live in the repository.
const pad = (n: number) => String(n).padStart(2, '0');

export function syntheticSnapshot() {
  const research = Array.from({ length: 63 }, (_, i) => ({
    id: `R${pad(i + 1)}`,
    topic: ['Demand', 'Magazine', 'Audio', 'Gear', 'Tax', 'Prospect'][i % 6],
    title: `Synthetic source ${i + 1}`,
    // Two entries intentionally share a link, like the real snapshot (63 entries, 61 unique links).
    url: `https://example.com/source/${i === 62 ? 1 : i === 61 ? 2 : i + 1}`,
    finding: `Placeholder finding ${i + 1}`,
    next: `Placeholder next step ${i + 1}`,
    basis: 'Synthetic fixture',
    reviewed: '2026-12-17',
  }));
  const listings = Array.from({ length: 19 }, (_, i) => ({
    id: `L${pad(i + 1)}`,
    kind: i < 11 ? 'Competitor' : 'Supplier',
    name: `Listing ${i + 1}`,
    offer: i < 11 ? 'Magazine' : 'Display',
    price_usd: 100 + i * 50,
    basis: '4 hours',
    source_id: `R${pad(i + 2)}`,
    url: `https://example.com/listing/${i + 1}`,
    verified_quote: false,
  }));
  return {
    title: 'Synthetic HDS snapshot',
    as_of: '2026-12-17',
    source_workbook: 'synthetic.xlsx',
    scope: 'Test fixture only',
    timezone: 'America/New_York',
    currency: 'USD',
    private: true,
    summary: { first_year_fixed: 2542.87, remaining_fixed: 2510.87, forecast_revenue: 6138.0, sources: 63, unique_urls: 61 },
    bookings: [],
    media: [],
    media_shot_list: Array.from({ length: 8 }, (_, i) => `Shot ${i + 1}`),
    expenses: [
      { id: 'E01', date: '2026-12-13', item: 'Domain', vendor: 'Vendor A', category: 'Advertising & Legal', usd: 32.0, status: 'Paid', budget_id: 'Web' },
      { id: 'E02', date: '2026-12-13', item: 'Email', vendor: 'Vendor B', category: 'Advertising & Legal', usd: 0.0, status: 'Paid', budget_id: 'Web' },
      { id: 'E03', date: '2026-12-13', item: 'Second domain', vendor: 'Vendor B', category: 'Advertising & Legal', usd: 12.0, status: 'Pending', budget_id: 'Web' },
    ],
    budget: [
      ['Box', 699.96], ['Phone', 199.99], ['Stand', 319.0], ['Tripod', 29.92], ['Kit', 100.0], ['Freight', 150.0], ['Web', 44.0],
      ['LLC', 125.0], ['Review', 250.0], ['Insurance', 450.0], ['Report', 75.0], ['Demo', 100.0], ['Other fixed', 0.0],
    ].map(([id, plan]) => ({ id, name: `${id} line`, plan_usd: plan, logged_usd: 0, paid_usd: 0, note: 'Synthetic' })),
    packages: [
      { package: 'Magazine', price_usd: 449.0, travel: 50.0, materials: 30.0, repairs: 15.0, acquisition: 20.0, person_hours: 5.0, planned_events: 3, after_time_usd: 194.52, duration_hours: 4, scope: 'Synthetic' },
      { package: 'Audio', price_usd: 299.0, travel: 40.0, materials: 5.0, repairs: 10.0, acquisition: 20.0, person_hours: 3.0, planned_events: 3, after_time_usd: 139.15, duration_hours: 4, scope: 'Synthetic' },
      { package: 'Duo', price_usd: 649.0, travel: 50.0, materials: 35.0, repairs: 20.0, acquisition: 20.0, person_hours: 6.0, planned_events: 6, after_time_usd: 353.33, duration_hours: 4, scope: 'Synthetic' },
    ],
    assumptions: { tax_rate: 0.06625, card_rate: 0.029, per_charge_usd: 0.3, charges: 2.0, person_hour_usd: 25.0, deposit_rate: 0.3 },
    scenarios: [
      { description: 'Workbook example', changes: {}, surplus_usd: 578.12 },
      { description: 'Two extra person-hours', changes: { hours: 2 }, surplus_usd: -21.88 },
      { description: 'Lettering', changes: { extra: 66 }, surplus_usd: -15.88 },
      { description: 'Paid database', changes: { annual: 300 }, surplus_usd: 278.12 },
      { description: 'Lettering and database', changes: { extra: 66, annual: 300 }, surplus_usd: -315.88 },
      { description: 'Both plus $70', changes: { extra: 66, annual: 300, up: 70 }, surplus_usd: 294.65 },
      { description: 'Half year', changes: { n: [1, 2, 3] }, surplus_usd: -1010.06 },
      { description: 'All stresses', changes: { hours: 2, annual: 300, extra: 66 }, surplus_usd: -915.88 },
    ],
    launch: Array.from({ length: 18 }, (_, i) => ({ id: `T${pad(i + 1)}`, when: 'Synthetic', task: `Task ${i + 1}`, completion: `Done when ${i + 1}. R${pad(i + 1)}.`, status: 'Not started', owner: null })),
    listings,
    prospects: Array.from({ length: 6 }, (_, i) => ({ name: `Venue ${i + 1}`, source_id: `R${40 + i}`, contact_page: `https://example.com/venue/${i + 1}`, first_question: `Question ${i + 1}`, stage: 'Uncontacted' })),
    site_plan: [],
    acceptance_tests: [],
    research,
    lifecycle: [],
    suggested_fields: {},
    policies: [],
    pilot: { days: 14, prospect_targets: { venues: 5, 'DJs or planners': 5, 'prospective hosts': 10 }, success: 'Two buyers', supplier_request: '', printer_request: '', rehearsal: '' },
  };
}
