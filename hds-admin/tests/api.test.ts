import { describe, it, expect, beforeAll } from 'vitest';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setup, readyBooking, PNG_BYTES, wavBytes, snapshotText, hasPrivateSnapshot, type TestEnv } from './helpers.js';
import { runImport, reconcile } from '../server/importer.js';
import { openPGlite } from '../server/db.js';
import { ensureLocalAdmins } from '../server/index.js';
import { restoreRows, restoreFiles } from '../scripts/restore.js';

let env: TestEnv;
let a1: string;
let a2: string;

beforeAll(async () => {
  env = await setup();
  a1 = await env.login(env.admin1);
  a2 = await env.login(env.admin2);
}, 60_000);

describe('access control', () => {
  it('two admins see the same saved record', async () => {
    const t = await env.req(a1, 'GET', '/api/t/tasks/T01');
    const r = await env.req(a1, 'PATCH', '/api/t/tasks/T01', { version: t.json.version, changes: { status: 'In progress', owner_id: env.admin2 } });
    expect(r.status).toBe(200);
    const seen = await env.req(a2, 'GET', '/api/t/tasks/T01');
    expect(seen.json.status).toBe('In progress');
    expect(seen.json.updated_by).toBe(env.admin1);
    const audit = await env.req(a2, 'GET', '/api/audit/tasks/T01');
    expect(audit.json[0].actor).toBeTruthy();
    expect(audit.json[0].changed.status.to).toBe('In progress');
  });

  it('signed-out visitors cannot read data or files', async () => {
    expect((await env.req(null, 'GET', '/api/t/research')).status).toBe(401);
    expect((await env.req(null, 'GET', '/api/overview')).status).toBe(401);
    expect((await env.req(null, 'GET', '/api/files/M-ANY')).status).toBe(401);
    expect((await env.req('hds_session=forged', 'GET', '/api/t/research')).status).toBe(401);
  });

  it('a signed-in account that is not an admin sees nothing, even querying the database directly', async () => {
    const outsider = { sub: '11111111-1111-4111-8111-111111111111' };
    const rows = await env.db.asUser(outsider, (tx) => tx.query('select * from public.research'));
    expect(rows).toHaveLength(0);
    const exp = await env.db.asUser(outsider, (tx) => tx.query('select * from public.expenses'));
    expect(exp).toHaveLength(0);
    await expect(env.db.asUser(outsider, (tx) => tx.query(`insert into public.research(topic, title) values ('x','y')`))).rejects.toThrow();
    await expect(env.db.asUser(null, (tx) => tx.query('select * from public.research'))).rejects.toThrow(/permission denied/);
  });

  it('mutations without the app request header are refused', async () => {
    const res = await env.app.request('/api/t/research', { method: 'POST', headers: { cookie: a1, 'content-type': 'application/json' }, body: '{"topic":"x","title":"y"}' });
    expect(res.status).toBe(403);
  });

  it('removing an admin blocks all new reads, including an existing session', async () => {
    const db = await openPGlite();
    await ensureLocalAdmins(db);
    const { createApp } = await import('../server/app.js');
    const { LocalFileStore } = await import('../server/localFiles.js');
    const app = createApp({ db, files: new LocalFileStore(mkdtempSync(join(tmpdir(), 'hds-'))), authMode: 'local' });
    const login = async (id: string) => (await app.request('/api/auth/local/login', { method: 'POST', body: JSON.stringify({ member_id: id }) })).headers.get('set-cookie')!.split(';')[0];
    const c1 = await login(env.admin1);
    const c2 = await login(env.admin2);
    expect((await app.request('/api/t/research', { headers: { cookie: c2 } })).status).toBe(200);
    const m = await (await app.request(`/api/t/members/${env.admin2}`, { headers: { cookie: c1 } })).json();
    const off = await app.request(`/api/t/members/${env.admin2}`, {
      method: 'PATCH',
      headers: { cookie: c1, 'x-hds-request': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ version: m.version, changes: { active: false } }),
    });
    expect(off.status).toBe(200);
    expect((await app.request('/api/t/research', { headers: { cookie: c2 } })).status).toBe(403);
    expect((await app.request('/api/auth/local/login', { method: 'POST', body: JSON.stringify({ member_id: env.admin2 }) })).status).toBe(403);
    // An admin cannot remove their own access (avoids locking everyone out).
    const self = await (await app.request(`/api/t/members/${env.admin1}`, { headers: { cookie: c1 } })).json();
    const selfOff = await app.request(`/api/t/members/${env.admin1}`, {
      method: 'PATCH',
      headers: { cookie: c1, 'x-hds-request': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ version: self.version, changes: { active: false } }),
    });
    expect(selfOff.status).toBe(403);
    await db.close();
  });
});

describe('editing safely', () => {
  it('warns instead of silently overwriting a newer edit', async () => {
    const r = await env.req(a1, 'GET', '/api/t/research/R05');
    const v = r.json.version;
    const first = await env.req(a1, 'PATCH', '/api/t/research/R05', { version: v, changes: { notes: 'Diego note' } });
    expect(first.status).toBe(200);
    const second = await env.req(a2, 'PATCH', '/api/t/research/R05', { version: v, changes: { notes: 'Hegel note' } });
    expect(second.status).toBe(409);
    expect(second.json.reason).toBe('version_conflict');
    expect(second.json.current.notes).toBe('Diego note');
  });

  it('shows clear save errors', async () => {
    const bad = await env.req(a1, 'POST', '/api/t/expenses', { item: 'Bad', amount_cents: -5 });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toBeTruthy();
    const missing = await env.req(a1, 'POST', '/api/t/expenses', { amount_cents: 100 });
    expect(missing.status).toBe(400);
    expect(missing.json.error).toMatch(/required/i);
  });
});

describe('expenses', () => {
  it('marks the same pending bill paid without adding a second expense', async () => {
    const before = await env.req(a1, 'GET', '/api/t/expenses');
    const e3 = before.json.find((e: any) => e.id === 'E03');
    const r = await env.req(a1, 'PATCH', '/api/t/expenses/E03', { version: e3.version, changes: { status: 'Paid' } });
    expect(r.status).toBe(200);
    expect(r.json.paid_at).toBeTruthy();
    const after = await env.req(a1, 'GET', '/api/t/expenses');
    expect(after.json).toHaveLength(before.json.length);
    const total = after.json.reduce((s: number, e: any) => s + e.amount_cents, 0);
    expect(total).toBe(4400);
    const budget = await env.req(a1, 'GET', '/api/budget');
    const web = budget.json.lines.find((l: any) => l.id === 'Web');
    expect(web).toMatchObject({ logged_cents: 4400, paid_cents: 4400, cost_cents: 4400 });
  });

  it('a $32 personal-card purchase and its reimbursement remain one $32 expense', async () => {
    const e = await env.req(a1, 'POST', '/api/t/expenses', { item: 'Tape and cables', amount_cents: 3200, status: 'Paid', paid_by: 'Diego (personal card)', reimbursement_status: 'Owed', budget_id: 'Kit' });
    expect(e.status).toBe(201);
    const r = await env.req(a2, 'PATCH', `/api/t/expenses/${e.json.id}`, { version: e.json.version, changes: { reimbursement_status: 'Reimbursed', reimbursement_ref: 'Zelle 123' } });
    expect(r.json.reimbursed_at).toBeTruthy();
    const all = (await env.req(a1, 'GET', '/api/t/expenses')).json.filter((x: any) => x.item === 'Tape and cables');
    expect(all).toHaveLength(1);
    expect(all[0].amount_cents).toBe(3200);
  });
});

describe('quotes', () => {
  it('a $649 Duo quote: $43 tax, $692 total, $207.60 deposit, $484.40 balance', async () => {
    const q = await env.req(a1, 'POST', '/api/quotes', { package_id: 'Duo', client_name: 'Test client', event_date: '2027-06-12' });
    expect(q.status).toBe(201);
    expect(q.json).toMatchObject({ price_cents: 64900, tax_cents: 4300, total_cents: 69200, deposit_cents: 20760, balance_cents: 48440, balance_due_on: '2027-06-05', after_time_cents: 35333 });
  });

  it('editing package prices never changes an accepted quote', async () => {
    const { booking, quote } = await readyBooking(env, a1, { date: '2027-03-06', pkg: 'Magazine', name: 'Quote lock test', ref: 'pi_quote_lock' });
    const pkg = (await env.req(a1, 'GET', '/api/t/packages/Magazine')).json;
    const upd = await env.req(a1, 'PATCH', '/api/t/packages/Magazine', { version: pkg.version, changes: { price_cents: 49900 } });
    expect(upd.status).toBe(200);
    const after = (await env.req(a1, 'GET', `/api/bookings/${booking.id}/full`)).json;
    expect(after.quotes[0].price_cents).toBe(44900);
    expect(after.money.total_cents).toBe(quote.total_cents);
    // Direct database attempts to alter it are refused too.
    await expect(env.db.asUser({ sub: env.admin1 }, (tx) => tx.query(`update public.quotes set price_cents = 1 where id = $1`, [quote.id]))).rejects.toThrow(/accepted/);
    await env.req(a1, 'PATCH', '/api/t/packages/Magazine', { version: upd.json.version, changes: { price_cents: 44900 } });
  });
});

describe('reservations', () => {
  it('two simultaneous confirmations for the same date leave exactly one confirmed booking', async () => {
    const x = await readyBooking(env, a1, { date: '2027-05-15', pkg: 'Duo', name: 'Race A', ref: 'pi_race_a' });
    const y = await readyBooking(env, a2, { date: '2027-05-15', pkg: 'Magazine', name: 'Race B', ref: 'pi_race_b' });
    const [r1, r2] = await Promise.all([
      env.req(a1, 'POST', `/api/bookings/${x.booking.id}/confirm`),
      env.req(a2, 'POST', `/api/bookings/${y.booking.id}/confirm`),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
    const loser = r1.status === 409 ? r1 : r2;
    expect(loser.json.error).toMatch(/conflict/i);
    const confirmed = await env.db.asOwner((tx) =>
      tx.query(`select distinct booking_id from public.reservations where status = 'confirmed' and booking_id = any($1::text[])`, [[x.booking.id, y.booking.id]]),
    );
    expect(confirmed).toHaveLength(1);
  });

  it('the database itself rejects overlapping claims even if application checks are bypassed', async () => {
    await expect(
      env.db.asOwner((tx) =>
        tx.query(`insert into public.reservations(booking_id, resource_id, during, status) select booking_id, resource_id, during, 'confirmed' from public.reservations where status = 'confirmed' limit 1`),
      ),
    ).rejects.toMatchObject({ code: '23P01' });
  });

  it('a Duo locks both assets and the crew', async () => {
    const d = await readyBooking(env, a1, { date: '2027-07-10', pkg: 'Duo', name: 'Duo lock', ref: 'pi_duo_lock' });
    expect((await env.req(a1, 'POST', `/api/bookings/${d.booking.id}/confirm`)).status).toBe(200);
    const res = (await env.req(a1, 'GET', `/api/bookings/${d.booking.id}/full`)).json.reservations.filter((r: any) => r.status === 'confirmed');
    expect(res.map((r: any) => r.resource_id).sort()).toEqual(['audio-kit', 'crew', 'magazine-kit']);
  });

  it('confirmation requires signed terms and a cleared deposit', async () => {
    const b = await env.req(a1, 'POST', '/api/t/bookings', { customer_name: 'Unsigned', event_date: '2027-08-01', package_id: 'Audio' });
    const q = await env.req(a1, 'POST', '/api/quotes', { booking_id: b.json.id, package_id: 'Audio' });
    await env.req(a1, 'POST', `/api/quotes/${q.json.id}/status`, { status: 'Accepted' });
    const r = await env.req(a1, 'POST', `/api/bookings/${b.json.id}/confirm`);
    expect(r.status).toBe(400);
    expect(r.json.error).toMatch(/signed terms/i);
    const cur = (await env.req(a1, 'GET', `/api/t/bookings/${b.json.id}`)).json;
    await env.req(a1, 'PATCH', `/api/t/bookings/${b.json.id}`, { version: cur.version, changes: { signed_terms: true } });
    const r2 = await env.req(a1, 'POST', `/api/bookings/${b.json.id}/confirm`);
    expect(r2.json.error).toMatch(/deposit/i);
    // Stage cannot be forced to Confirmed by an ordinary edit.
    const cur2 = (await env.req(a1, 'GET', `/api/t/bookings/${b.json.id}`)).json;
    const forced = await env.req(a1, 'PATCH', `/api/t/bookings/${b.json.id}`, { version: cur2.version, changes: { stage: 'Confirmed' } });
    expect(forced.status).toBe(400);
  });

  it('an expired hold releases its date', async () => {
    const h = await env.req(a1, 'POST', '/api/t/bookings', { customer_name: 'Hold', event_date: '2027-09-04', package_id: 'Audio', stage: 'Interested' });
    const until = new Date(Date.now() + 60_000).toISOString();
    expect((await env.req(a1, 'POST', `/api/bookings/${h.json.id}/hold`, { until })).status).toBe(200);
    const other = await readyBooking(env, a2, { date: '2027-09-04', pkg: 'Audio', name: 'After hold', ref: 'pi_after_hold' });
    expect((await env.req(a2, 'POST', `/api/bookings/${other.booking.id}/confirm`)).status).toBe(409);
    await env.db.asOwner((tx) => tx.query(`update public.reservations set hold_expires_at = now() - interval '1 minute' where booking_id = $1`, [h.json.id]));
    expect((await env.req(a2, 'POST', `/api/bookings/${other.booking.id}/confirm`)).status).toBe(200);
    const held = (await env.req(a1, 'GET', `/api/bookings/${h.json.id}/full`)).json;
    expect(held.booking.customer_name).toBe('Hold');
    expect(held.reservations.every((r: any) => r.status === 'released')).toBe(true);
  });

  it('a canceled job releases the date and keeps its payment history', async () => {
    const c = await readyBooking(env, a1, { date: '2027-10-02', pkg: 'Magazine', name: 'Cancel me', ref: 'pi_cancel' });
    await env.req(a1, 'POST', `/api/bookings/${c.booking.id}/confirm`);
    const cur = (await env.req(a1, 'GET', `/api/t/bookings/${c.booking.id}`)).json;
    const r = await env.req(a1, 'PATCH', `/api/t/bookings/${c.booking.id}`, { version: cur.version, changes: { stage: 'Canceled', cancel_terms: 'Deposit kept per terms' } });
    expect(r.status).toBe(200);
    const full = (await env.req(a1, 'GET', `/api/bookings/${c.booking.id}/full`)).json;
    expect(full.payments).toHaveLength(1);
    expect(full.reservations.every((x: any) => x.status === 'released')).toBe(true);
  });
});

describe('payments', () => {
  it('the same processor reference never counts twice, even when submitted at once', async () => {
    const { booking } = await readyBooking(env, a1, { date: '2027-11-06', pkg: 'Duo', name: 'Pay dedupe', ref: 'pi_dedupe_dep' });
    const body = { booking_id: booking.id, external_reference: 'pi_balance_1', kind: 'Balance', amount_cents: 48440 };
    const [p1, p2] = await Promise.all([env.req(a1, 'POST', '/api/payments', body), env.req(a2, 'POST', '/api/payments', body)]);
    expect([p1.json.duplicate, p2.json.duplicate].sort()).toEqual([false, true]);
    const p3 = await env.req(a1, 'POST', '/api/payments', body);
    expect(p3.json.duplicate).toBe(true);
    const full = (await env.req(a1, 'GET', `/api/bookings/${booking.id}/full`)).json;
    expect(full.payments).toHaveLength(2);
    expect(full.money.received_cents).toBe(69200);
    // Reusing a reference for a different amount is refused.
    const misuse = await env.req(a1, 'POST', '/api/payments', { ...body, amount_cents: 100 });
    expect(misuse.status).toBe(409);
  });

  it('a refund reduces net collections once', async () => {
    const { booking } = await readyBooking(env, a1, { date: '2027-11-13', pkg: 'Audio', name: 'Refund', ref: 'pi_refund_dep' });
    const full = (await env.req(a1, 'GET', `/api/bookings/${booking.id}/full`)).json;
    const dep = full.payments[0];
    const refund = { booking_id: booking.id, external_reference: 're_1', kind: 'Refund', amount_cents: 5000, refund_of_id: dep.id };
    expect((await env.req(a1, 'POST', '/api/payments', refund)).status).toBe(201);
    expect((await env.req(a2, 'POST', '/api/payments', refund)).json.duplicate).toBe(true);
    const after = (await env.req(a1, 'GET', `/api/bookings/${booking.id}/full`)).json.money;
    expect(after.received_cents - after.refunded_cents).toBe(dep.amount_cents - 5000);
    const tooMuch = await env.req(a1, 'POST', '/api/payments', { ...refund, external_reference: 're_2', amount_cents: dep.amount_cents });
    expect(tooMuch.status).toBe(400);
  });
});

describe('media and private delivery', () => {
  let photoId: string;
  it('uploads a photo privately and previews it only for admins', async () => {
    const fd = new FormData();
    fd.append('file', new File([PNG_BYTES], 'stand.png', { type: 'image/png' }));
    fd.append('category', 'Original');
    fd.append('listing_id', 'L16');
    fd.append('rights_status', 'Owned');
    const r = await env.req(a1, 'POST', '/api/media/upload', fd);
    expect(r.status).toBe(201);
    expect(r.json.storage_key).not.toContain('stand');
    photoId = r.json.id;
    const ok = await env.req(a2, 'GET', `/api/files/${photoId}`);
    expect(ok.status).toBe(200);
    expect(ok.res.headers.get('content-type')).toBe('image/png');
    expect((await env.req(null, 'GET', `/api/files/${photoId}`)).status).toBe(401);
  });

  it('rejects files whose contents are not an allowed type', async () => {
    const fd = new FormData();
    fd.append('file', new File([new TextEncoder().encode('<script>alert(1)</script> padding')], 'x.png', { type: 'image/png' }));
    expect((await env.req(a1, 'POST', '/api/media/upload', fd)).status).toBe(415);
  });

  it('a photo cannot enter the public collection without an explicit rights record', async () => {
    const m = (await env.req(a1, 'GET', `/api/t/media/${photoId}`)).json;
    const r = await env.req(a1, 'PATCH', `/api/t/media/${photoId}`, { version: m.version, changes: { public_collection: true } });
    expect(r.status).toBe(400);
    const m2 = (await env.req(a1, 'GET', `/api/t/media/${photoId}`)).json;
    const ok = await env.req(a1, 'PATCH', `/api/t/media/${photoId}`, { version: m2.version, changes: { public_collection: true, permitted_uses: ['Internal', 'Marketing'], approval: 'Approved' } });
    expect(ok.status).toBe(200);
    const denied = await env.req(a1, 'PATCH', `/api/t/media/${photoId}`, { version: ok.json.version, changes: { rights_status: 'Denied' } });
    expect(denied.json.public_collection).toBe(false);
    const again = await env.req(a1, 'PATCH', `/api/t/media/${photoId}`, { version: denied.json.version, changes: { public_collection: true } });
    expect(again.status).toBe(400);
  });

  it('client links expire, can be revoked and only include approved delivery files', async () => {
    const { booking } = await readyBooking(env, a1, { date: '2027-12-04', pkg: 'Audio', name: 'Delivery', ref: 'pi_delivery' });
    const fd = new FormData();
    fd.append('file', new File([wavBytes() as Uint8Array<ArrayBuffer>], 'messages.wav', { type: 'audio/wav' }));
    fd.append('category', 'Delivery');
    fd.append('booking_id', booking.id);
    const up = await env.req(a1, 'POST', '/api/media/upload', fd);
    expect(up.status).toBe(201);
    expect((await env.req(a1, 'POST', '/api/delivery-links', { booking_id: booking.id, media_ids: [up.json.id], days: 7 })).status).toBe(400);
    const appr = await env.req(a1, 'PATCH', `/api/t/media/${up.json.id}`, { version: up.json.version, changes: { approval: 'Approved' } });
    expect(appr.status).toBe(200);
    expect((await env.req(a1, 'POST', '/api/delivery-links', { booking_id: booking.id, media_ids: [photoId], days: 7 })).status).toBe(400);
    const link = await env.req(a1, 'POST', '/api/delivery-links', { booking_id: booking.id, media_ids: [up.json.id], days: 7 });
    expect(link.status).toBe(201);
    expect((await env.app.request(link.json.path)).status).toBe(200);
    expect((await env.app.request(`${link.json.path}/${up.json.id}`)).status).toBe(200);
    expect((await env.app.request(`${link.json.path}/${photoId}`)).status).toBe(410);
    await env.db.asOwner((tx) => tx.query(`update public.delivery_links set expires_at = now() - interval '1 second' where id = $1`, [link.json.id]));
    expect((await env.app.request(link.json.path)).status).toBe(410);
    expect((await env.app.request(`${link.json.path}/${up.json.id}`)).status).toBe(410);
    const link2 = await env.req(a1, 'POST', '/api/delivery-links', { booking_id: booking.id, media_ids: [up.json.id], days: 1 });
    await env.req(a1, 'POST', `/api/delivery-links/${link2.json.id}/revoke`);
    expect((await env.app.request(link2.json.path)).status).toBe(410);
  });
});

describe('import', () => {
  it('importing twice creates no duplicates and keeps admin edits', async () => {
    const db = await openPGlite();
    await ensureLocalAdmins(db);
    const text = snapshotText();
    const first = await runImport(db, text);
    expect(first.errors).toEqual([]);
    await db.asUser({ sub: '00000000-0000-4000-8000-000000000001' }, (tx) => tx.query(`update public.research set notes = 'kept' where id = 'R01'`));
    const second = await runImport(db, text);
    expect(second.errors).toEqual([]);
    expect(Object.values(second.tables).every((t) => t.inserted === 0)).toBe(true);
    const r = await reconcile(db, JSON.parse(text));
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
    const [r01] = await db.asOwner((tx) => tx.query<any>(`select notes from public.research where id = 'R01'`));
    expect(r01.notes).toBe('kept');
    await db.close();
  });

  it('a dry run saves nothing and bad rows are reported by ID only', async () => {
    const db = await openPGlite();
    const dry = await runImport(db, snapshotText(), { dryRun: true });
    expect(dry.tables.research.inserted).toBe(63);
    const [{ n }] = await db.asOwner((tx) => tx.query<any>(`select count(*)::int n from public.research`));
    expect(n).toBe(0);
    const bad = JSON.parse(snapshotText());
    bad.expenses[0].usd = -1;
    delete bad.research[4].title;
    const rep = await runImport(db, JSON.stringify(bad));
    expect(rep.errors).toContain('research R05: missing title');
    expect(rep.errors.some((e) => e.startsWith('expenses E01'))).toBe(true);
    await db.close();
  });

  it.skipIf(!hasPrivateSnapshot)('the private snapshot keeps all 63 research IDs, 19 listings, 3 packages, 6 prospects and 18 tasks', async () => {
    const db = await openPGlite();
    await runImport(db, snapshotText());
    const r = await reconcile(db, JSON.parse(snapshotText()));
    expect(r.missingResearch).toEqual([]);
    expect(r.checks.every((c) => c.ok)).toBe(true);
    await db.close();
  });
});

describe('backup and recovery', () => {
  it('recovers one booking, its receipt and a sample audio file, respecting deletion dates', async () => {
    const { booking } = await readyBooking(env, a1, { date: '2028-01-08', pkg: 'Audio', name: 'Recover me', ref: 'pi_recover' });
    const rfd = new FormData();
    rfd.append('file', new File([PNG_BYTES], 'receipt.png', { type: 'image/png' }));
    rfd.append('category', 'Receipt');
    const receipt = await env.req(a1, 'POST', '/api/media/upload', rfd);
    const exp = await env.req(a1, 'POST', '/api/t/expenses', { item: 'Batteries', amount_cents: 1299, status: 'Paid', booking_id: booking.id, receipt_media_id: receipt.json.id });
    expect(exp.status).toBe(201);
    const afd = new FormData();
    afd.append('file', new File([wavBytes() as Uint8Array<ArrayBuffer>], 'sample.wav', { type: 'audio/wav' }));
    afd.append('category', 'Original');
    afd.append('booking_id', booking.id);
    afd.append('delete_after', '2099-01-01');
    const audio = await env.req(a1, 'POST', '/api/media/upload', afd);
    const old = new FormData();
    old.append('file', new File([wavBytes() as Uint8Array<ArrayBuffer>], 'expired.wav', { type: 'audio/wav' }));
    old.append('category', 'Original');
    old.append('booking_id', booking.id);
    old.append('delete_after', '2020-01-01');
    const expired = await env.req(a1, 'POST', '/api/media/upload', old);
    expect(expired.status).toBe(201);

    // Back up this test database (isolated temp folders), then restore into a fresh empty database.
    const out = mkdtempSync(join(tmpdir(), 'hds-backup-'));
    const tables = ['members', 'settings', 'packages', 'scenarios', 'budget_lines', 'partners', 'bookings', 'research', 'decisions', 'tasks', 'listings', 'listing_prices', 'acceptances', 'quotes', 'media', 'expenses', 'reservations', 'payments', 'delivery_links', 'app_meta'];
    const dump: Record<string, unknown[]> = {};
    await env.db.asOwner(async (tx) => {
      for (const t of tables) dump[t] = await tx.query(`select * from public.${t}`);
    });
    const { writeFileSync, cpSync } = await import('node:fs');
    writeFileSync(join(out, 'db.json'), JSON.stringify({ format: 'hds-backup-v1', tables: dump }));
    cpSync(env.filesDir, join(out, 'files'), { recursive: true });

    const fresh = await openPGlite();
    await ensureLocalAdmins(fresh);
    await runImport(fresh, snapshotText());
    const freshFiles = mkdtempSync(join(tmpdir(), 'hds-restore-'));
    const rows = await restoreRows(fresh, out, { booking: booking.id });
    expect(rows.restored.bookings).toBe(1);
    expect(rows.restored.payments).toBe(1);
    expect(rows.skipped.some((s) => s.includes(expired.json.id))).toBe(true);
    const files = await restoreFiles(fresh, out, freshFiles, { booking: booking.id });
    expect(files.files).toBe(2); // receipt + audio; the expired recording stays deleted
    expect(existsSync(join(freshFiles, audio.json.storage_key))).toBe(true);
    expect(existsSync(join(freshFiles, expired.json.storage_key))).toBe(false);
    const [b] = await fresh.asOwner((tx) => tx.query<any>(`select * from public.bookings where id = $1`, [booking.id]));
    expect(b.accepted_quote_id).toBeTruthy();
    const [e] = await fresh.asOwner((tx) => tx.query<any>(`select * from public.expenses where booking_id = $1`, [booking.id]));
    expect(e.receipt_media_id).toBe(receipt.json.id);
    await fresh.close();
    rmSync(out, { recursive: true, force: true });
  });
});
