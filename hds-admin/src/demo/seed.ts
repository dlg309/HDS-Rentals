// Made-up sample data for the browser demo. Nothing here comes from the private HDS files:
// names, links and notes are fictional. Prices and assumptions match the published plan so the
// calculator shows the same results.
const pad = (n: number) => String(n).padStart(2, '0');
const today = new Date();
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (n: number) => iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n));

const TOPICS: [string, string[]][] = [
  ['Demand', ['Wedding guest counts in the county', 'Sweet 16 party budgets', 'Corporate holiday party trends', 'Photo booth search interest', 'Venue add-on packages', 'Planner referral habits']],
  ['Magazine', ['Cover template sizes', 'Rigid display stand options', 'Lettering cost per event', 'Print-on-site turnaround', 'Prop and backdrop ideas', 'Guest flow at the booth']],
  ['Audio', ['Vintage phone guestbook setups', 'Recording length per guest', 'Battery life on long events', 'Export formats for couples', 'Background noise handling', 'Backup recording method']],
  ['Gear', ['Tripod stability on carpet', 'Ring light power draw', 'Car loading dimensions', 'Spare parts kit', 'Travel case options', 'Setup time with two people']],
  ['Tax', ['Sales tax on rentals', 'Registering for sales tax', 'Tracking receipts', 'Mileage records', 'Insurance certificate wording', 'Small business forms']],
  ['Prospect', ['Banquet hall vendor lists', 'DJ partnership ideas', 'Planner introduction email', 'Campus event approvals', 'Restaurant private rooms', 'Museum event rules']],
];
const TOWNS = ['Belleville', 'Nutley', 'Newark', 'Montclair', 'Bloomfield', 'Kearny'];

export function demoSnapshot() {
  const research = Array.from({ length: 63 }, (_, i) => {
    const [topic, titles] = TOPICS[i % TOPICS.length];
    const t = titles[Math.floor(i / TOPICS.length) % titles.length];
    return {
      id: `R${pad(i + 1)}`,
      topic,
      title: `${t} (sample)`,
      url: `https://example.com/research/${i === 62 ? 1 : i + 1}`,
      finding: `Sample finding about ${t.toLowerCase()}. Replace with a real note when using the live version.`,
      next: i % 3 === 0 ? 'Confirm with a written quote' : i % 3 === 1 ? 'Ask two venues' : 'Check again next month',
      basis: 'Demo data',
      reviewed: addDays(-((i * 3) % 40)),
    };
  });
  const compNames = ['Shutter & Co. (sample)', 'Glow Booth Rentals (sample)', 'Party Lens NJ (sample)', 'Snapshot Studio (sample)', 'Voice Memories (sample)', 'Booth Bros (sample)', 'Cover Story Events (sample)', 'Hello Phone Guestbook (sample)', 'Pop Print Booth (sample)', 'Moments Mag (sample)', 'Echo Guestbook (sample)'];
  const supNames = ['Display Supply Co. (sample)', 'Stand Depot (sample)', 'Frame Works (sample)', 'Retro Phone Shop (sample)', 'Booth Shell Makers (sample)', 'Tripod Outlet (sample)', 'Lettering Lab (sample)', 'Backdrop Store (sample)'];
  const listings = Array.from({ length: 19 }, (_, i) => {
    const comp = i < 11;
    return {
      id: `L${pad(i + 1)}`,
      kind: comp ? 'Competitor' : 'Supplier',
      name: comp ? compNames[i] : supNames[i - 11],
      offer: comp ? ['Magazine booth', 'Audio guestbook', 'Booth + guestbook'][i % 3] : ['Magazine display', 'Phone handset', 'Display stand', 'Tripod'][i % 4],
      price_usd: comp ? 350 + (i % 5) * 75 : [189, 59, 129, 34][i % 4] + i,
      basis: comp ? `${3 + (i % 3)} hours` : 'Each',
      source_id: `R${pad(i + 2)}`,
      url: `https://example.com/listing/${i + 1}`,
      verified_quote: false,
    };
  });
  return {
    title: 'HDS demo data (made up)',
    as_of: iso(today),
    source_workbook: 'demo',
    scope: 'Browser demo only',
    timezone: 'America/New_York',
    currency: 'USD',
    private: false,
    summary: { first_year_fixed: 2542.87, remaining_fixed: 2510.87, forecast_revenue: 6138.0, sources: 63, unique_urls: 62 },
    bookings: [],
    media: [],
    media_shot_list: [
      'Full room with booth and floor space',
      'Cover close-up with sample names',
      'Tripod and a test photo on a phone',
      'Stand from front and side',
      'Guest holding the phone guestbook',
      'Packed kit beside the car',
      'Setup in progress, two people',
      'Finished booth with lighting on',
    ],
    expenses: [
      { id: 'E01', date: addDays(-4), item: 'Domain name (sample)', vendor: 'Sample registrar', category: 'Advertising & Legal', usd: 32.0, status: 'Paid', budget_id: 'Web' },
      { id: 'E02', date: addDays(-4), item: 'Business email (sample)', vendor: 'Sample mail', category: 'Advertising & Legal', usd: 0.0, status: 'Paid', budget_id: 'Web' },
      { id: 'E03', date: addDays(-2), item: 'Second domain (sample)', vendor: 'Sample registrar', category: 'Advertising & Legal', usd: 12.0, status: 'Pending', budget_id: 'Web' },
    ],
    budget: (
      [
        ['Box', 'Magazine display shell', 699.96], ['Phone', 'Guestbook phone', 199.99], ['Stand', 'Display stand', 319.0], ['Tripod', 'Tripod', 29.92],
        ['Kit', 'Spare parts kit', 100.0], ['Freight', 'Shipping', 150.0], ['Web', 'Website and email', 44.0], ['LLC', 'Business filing', 125.0],
        ['Review', 'Contract review', 250.0], ['Insurance', 'Liability insurance', 450.0], ['Report', 'Annual report', 75.0], ['Demo', 'Demo materials', 100.0],
        ['Other fixed', 'Other fixed costs', 0.0],
      ] as const
    ).map(([id, name, plan]) => ({ id, name, plan_usd: plan, logged_usd: 0, paid_usd: 0, note: 'Demo budget line' })),
    packages: [
      { package: 'Magazine', price_usd: 449.0, travel: 50.0, materials: 30.0, repairs: 15.0, acquisition: 20.0, person_hours: 5.0, planned_events: 3, after_time_usd: 194.52, duration_hours: 4, scope: 'Magazine cover booth, 4 hours' },
      { package: 'Audio', price_usd: 299.0, travel: 40.0, materials: 5.0, repairs: 10.0, acquisition: 20.0, person_hours: 3.0, planned_events: 3, after_time_usd: 139.15, duration_hours: 4, scope: 'Phone audio guestbook, 4 hours' },
      { package: 'Duo', price_usd: 649.0, travel: 50.0, materials: 35.0, repairs: 20.0, acquisition: 20.0, person_hours: 6.0, planned_events: 6, after_time_usd: 353.33, duration_hours: 4, scope: 'Both rentals together, 4 hours' },
    ],
    assumptions: { tax_rate: 0.06625, card_rate: 0.029, per_charge_usd: 0.3, charges: 2.0, person_hour_usd: 25.0, deposit_rate: 0.3 },
    scenarios: [
      { description: 'Workbook example', changes: {}, surplus_usd: 578.12 },
      { description: 'Two extra person-hours at each event', changes: { hours: 2 }, surplus_usd: -21.88 },
      { description: '$96 lettering replaces $30 on nine covers', changes: { extra: 66 }, surplus_usd: -15.88 },
      { description: 'Paid database only, $25 per month', changes: { annual: 300 }, surplus_usd: 278.12 },
      { description: 'Higher lettering cost and paid database', changes: { extra: 66, annual: 300 }, surplus_usd: -315.88 },
      { description: 'Both costs plus $70 more per cover booking', changes: { extra: 66, annual: 300, up: 70 }, surplus_usd: 294.65 },
      { description: 'Half the year, one magazine, two audio, three Duos', changes: { n: [1, 2, 3] }, surplus_usd: -1010.06 },
      { description: 'All three stresses at current prices', changes: { hours: 2, annual: 300, extra: 66 }, surplus_usd: -915.88 },
    ],
    launch: [
      'Agree who owns which tasks', 'Write the two-line pitch', 'List ten venues to contact', 'Ask three suppliers for written quotes', 'Draft rental terms',
      'Price check against competitors', 'Set up business email', 'Order one sample cover', 'Time a full setup rehearsal', 'Get an insurance quote',
      'Make a one-page price sheet', 'Photograph the eight needed shots', 'Contact five planners or DJs', 'Record two written price acceptances',
      'Decide whether to buy the kit', 'Register for sales tax', 'Open a business bank account', 'Plan the first paid event',
    ].map((task, i) => ({ id: `T${pad(i + 1)}`, when: `Week ${Math.floor(i / 4) + 1}`, task, completion: `Done when it is written down and both admins agree. R${pad(i + 1)}.`, status: 'Not started', owner: null })),
    listings,
    prospects: TOWNS.map((town, i) => ({
      name: ['Riverside Hall', 'Maple Room', 'Campus Events Office', 'Art Center Lobby', 'Garden Terrace', 'Harbor Banquets'][i] + ' (sample)',
      source_id: `R${40 + i}`,
      contact_page: `https://example.com/venue/${i + 1}`,
      first_question: ['Ask about vendor rules and load-in times', 'Ask if a quiet corner is available', 'Ask who approves outside vendors', 'Ask about freestanding displays', 'Ask about insurance wording', 'Ask about their event calendar'][i],
      stage: 'Uncontacted',
    })),
    site_plan: [],
    acceptance_tests: [],
    research,
    lifecycle: [
      { stage: 'Inquiry', rule: 'Capture a contact, date, town, service and next action. No hold.' },
      { stage: 'Quoted', rule: 'Attach a dated quote with tax, expiry and setup times. No hold.' },
      { stage: 'Interested', rule: 'Record the written response. An optional temporary hold releases automatically.' },
      { stage: 'Confirmed', rule: 'Needs signed terms and a cleared deposit; reserves crew and equipment together.' },
      { stage: 'Completed', rule: 'Reconcile payments and costs, then close out.' },
    ],
    suggested_fields: {},
    policies: ['This is a demo with made-up data. It runs only in your browser and nothing is sent anywhere.'],
    pilot: {
      days: 14,
      prospect_targets: { venues: 5, 'DJs or planners': 5, 'prospective hosts': 10 },
      success: 'Two separate buyers accept a specific rate in writing on different dates.',
      supplier_request: 'Please quote one complete display delivered, with supports, dimensions and lead time.',
      printer_request: 'Please price one and ten sets of removable names and dates.',
      rehearsal: 'Time the load, travel, setup and pickup with two people.',
    },
  };
}

/** A few bookings at different stages, created through the app's own rules after import. */
export const demoBookings = [
  { customer_name: 'Alvarez wedding (sample)', event_date: addDays(45), package_id: 'Duo', town: 'Belleville', venue_name: 'Riverside Hall', setup_time: '15:00', start_time: '17:00', end_time: '21:00', pickup_time: '22:00', contact: 'Email on file (sample)', source: 'Venue referral', theme: 'Wedding', guest_count: 140, confirm: true, ref: 'demo-dep-001' },
  { customer_name: 'Patel sweet 16 (sample)', event_date: addDays(30), package_id: 'Magazine', town: 'Nutley', setup_time: '13:00', start_time: '15:00', end_time: '19:00', pickup_time: '20:00', contact: 'Instagram (sample)', source: 'Instagram', theme: 'Sweet 16', guest_count: 80, quote: true },
  { customer_name: 'Office holiday party (sample)', event_date: addDays(20), package_id: 'Audio', town: 'Newark', contact: 'Phone (sample)', source: 'Planner', theme: 'Corporate', next_action: 'Send a quote', followup_date: addDays(0) },
];
