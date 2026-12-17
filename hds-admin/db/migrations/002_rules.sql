-- Business rules, audit trail and atomic workflows.

-- ---------- version, timestamps and who changed it ----------
create or replace function public.tg_touch() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    new.version := old.version + 1;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;

create or replace function public.tg_touch_meta() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then new.version := old.version + 1; end if;
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;
drop trigger if exists touch on public.app_meta;
create trigger touch before insert or update on public.app_meta for each row execute function public.tg_touch_meta();

create or replace function public.tg_audit() returns trigger language plpgsql security definer set search_path = public as $$
declare
  o jsonb; n jsonb; diff jsonb := '{}'; k text;
begin
  if tg_op = 'DELETE' then
    o := to_jsonb(old);
    insert into public.audit_log(actor_id, action, record_type, record_id, changed)
    values (auth.uid(), 'delete', tg_table_name, o->>'id', null);
    return old;
  end if;
  n := to_jsonb(new);
  if tg_op = 'INSERT' then
    insert into public.audit_log(actor_id, action, record_type, record_id, changed)
    values (auth.uid(), 'create', tg_table_name, n->>'id', null);
    return new;
  end if;
  o := to_jsonb(old);
  for k in select jsonb_object_keys(n) loop
    if k not in ('updated_at','version','updated_by','created_at') and (o->k) is distinct from (n->k) then
      diff := diff || jsonb_build_object(k, jsonb_build_object('from', o->k, 'to', n->k));
    end if;
  end loop;
  if diff <> '{}'::jsonb then
    insert into public.audit_log(actor_id, action, record_type, record_id, changed)
    values (auth.uid(), case when (diff ? 'archived') and (n->>'archived')::boolean then 'archive' else 'update' end,
            tg_table_name, n->>'id', diff);
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['members','settings','packages','scenarios','budget_lines','bookings','media','expenses',
    'research','decisions','tasks','listings','listing_prices','partners','acceptances','quotes','reservations',
    'payments','delivery_links']
  loop
    execute format('drop trigger if exists touch on public.%I', t);
    execute format('create trigger touch before insert or update on public.%I for each row execute function public.tg_touch()', t);
    execute format('drop trigger if exists audit on public.%I', t);
    execute format('create trigger audit after insert or update or delete on public.%I for each row execute function public.tg_audit()', t);
  end loop;
end $$;

-- ---------- expenses: mark paid in place ----------
create or replace function public.tg_expense_status() returns trigger language plpgsql as $$
begin
  if new.status = 'Paid' and new.paid_at is null then new.paid_at := current_date; end if;
  if new.status = 'Pending' then new.paid_at := null; end if;
  if new.reimbursement_status = 'Reimbursed' and new.reimbursed_at is null then new.reimbursed_at := current_date; end if;
  return new;
end $$;
drop trigger if exists expense_status on public.expenses;
create trigger expense_status before insert or update on public.expenses for each row execute function public.tg_expense_status();

-- ---------- tasks: record completion date ----------
create or replace function public.tg_task_done() returns trigger language plpgsql as $$
begin
  if new.status = 'Done' and new.done_at is null then new.done_at := current_date; end if;
  if new.status <> 'Done' then new.done_at := null; end if;
  return new;
end $$;
drop trigger if exists task_done on public.tasks;
create trigger task_done before insert or update on public.tasks for each row execute function public.tg_task_done();

-- ---------- quotes: an accepted quote never changes ----------
create or replace function public.tg_quote_lock() returns trigger language plpgsql as $$
begin
  if old.status = 'Accepted' then
    if new.status <> 'Accepted'
       or new.inputs is distinct from old.inputs
       or new.price_cents <> old.price_cents or new.tax_cents <> old.tax_cents
       or new.total_cents <> old.total_cents or new.deposit_cents <> old.deposit_cents
       or new.balance_cents <> old.balance_cents or new.package_id is distinct from old.package_id
       or new.booking_id is distinct from old.booking_id then
      raise exception 'This quote was accepted and cannot be changed. Create a new quote version instead.'
        using errcode = 'P0001';
    end if;
  end if;
  if new.status = 'Accepted' and new.accepted_at is null then new.accepted_at := now(); end if;
  return new;
end $$;
drop trigger if exists quote_lock on public.quotes;
create trigger quote_lock before update on public.quotes for each row execute function public.tg_quote_lock();

-- ---------- media: nothing reaches the public collection without rights ----------
create or replace function public.tg_media_rights() returns trigger language plpgsql as $$
declare consent text;
begin
  if new.rights_status in ('Denied','Expired') or (new.expires_at is not null and new.expires_at < current_date) then
    if new.public_collection and (tg_op = 'INSERT' or not old.public_collection) then
      raise exception 'Permission for this file is denied or expired, so it cannot be published.' using errcode = 'P0001';
    end if;
    -- Permission withdrawn: take it out of the public collection automatically.
    new.public_collection := false;
  end if;
  if new.public_collection then
    if new.category in ('Inspiration','Reference','Receipt') then
      raise exception 'Inspiration, reference and receipt files can never be published.' using errcode = 'P0001';
    end if;
    if new.rights_status not in ('Owned','Licensed','Client consent') then
      raise exception 'Record who owns this file before publishing it.' using errcode = 'P0001';
    end if;
    if not ('Marketing' = any(new.permitted_uses)) then
      raise exception 'Marketing use is not permitted for this file.' using errcode = 'P0001';
    end if;
    if new.approval <> 'Approved' then
      raise exception 'Approve the file before publishing it.' using errcode = 'P0001';
    end if;
    if new.booking_id is not null then
      select marketing_consent into consent from public.bookings where id = new.booking_id;
      if consent is distinct from 'Granted' then
        raise exception 'The client has not granted marketing permission for this event.' using errcode = 'P0001';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists media_rights on public.media;
create trigger media_rights before insert or update on public.media for each row execute function public.tg_media_rights();

-- ---------- scheduling ----------
create or replace function public.release_expired_holds() returns int language plpgsql as $$
declare n int;
begin
  update public.reservations set status = 'released', released_reason = 'Hold expired'
   where status = 'hold' and hold_expires_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;

-- Windows a booking occupies, in exact instants, computed from local New York times.
create or replace function public.booking_windows(p_booking text)
returns table(resource_id text, during tstzrange) language plpgsql stable as $$
declare
  b public.bookings; s public.settings; p public.packages;
  setup_l timestamp; pick_l timestamp; kit tstzrange; crew tstzrange; a text; buf interval;
begin
  select * into b from public.bookings where id = p_booking;
  if not found then raise exception 'Booking % not found', p_booking using errcode = 'P0002'; end if;
  if b.event_date is null or b.package_id is null then
    raise exception 'Set the event date and package before reserving.' using errcode = '22023';
  end if;
  select * into s from public.settings where id = 1;
  select * into p from public.packages where id = b.package_id;
  buf := make_interval(mins => coalesce(s.travel_buffer_minutes, 60));
  setup_l := b.event_date + coalesce(b.setup_time, b.start_time, time '08:00');
  pick_l := b.event_date + coalesce(b.pickup_time, b.end_time, time '23:00');
  if pick_l <= setup_l then pick_l := pick_l + interval '1 day'; end if;
  kit := tstzrange((setup_l - buf) at time zone 'America/New_York', (pick_l + buf) at time zone 'America/New_York', '[)');
  -- Shared crew: one event per local day (extended if pickup runs past midnight).
  crew := tstzrange(b.event_date::timestamp at time zone 'America/New_York',
                    greatest((b.event_date + 1)::timestamp, pick_l + buf) at time zone 'America/New_York', '[)');
  resource_id := 'crew'; during := crew; return next;
  foreach a in array p.assets loop
    resource_id := a; during := kit; return next;
  end loop;
end $$;

create or replace function public.reservation_conflicts(p_booking text)
returns table(resource_id text, other_booking text, other_customer text, other_status text)
language sql stable as $$
  select w.resource_id, r.booking_id, b.customer_name, r.status
    from public.booking_windows(p_booking) w
    join public.reservations r on r.resource_id = w.resource_id and r.during && w.during
     and r.status in ('hold','confirmed') and r.booking_id <> p_booking
     and not (r.status = 'hold' and r.hold_expires_at <= now())
    join public.bookings b on b.id = r.booking_id
$$;

create or replace function public.place_hold(p_booking text, p_until timestamptz) returns jsonb language plpgsql as $$
declare b public.bookings; c record; n int := 0;
begin
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if b.stage <> 'Interested' then
    raise exception 'Holds are only for interested customers. Move the booking to Interested first.' using errcode = 'P0001';
  end if;
  if p_until is null or p_until <= now() then
    raise exception 'Choose a hold expiry in the future.' using errcode = '22023';
  end if;
  perform public.release_expired_holds();
  for c in select * from public.reservation_conflicts(p_booking) loop
    raise exception 'Date conflict: % is already reserved (% for %).', c.resource_id, c.other_status, c.other_customer
      using errcode = '23P01';
  end loop;
  update public.reservations set status = 'released', released_reason = 'Hold replaced'
   where booking_id = p_booking and status = 'hold';
  insert into public.reservations(booking_id, resource_id, during, status, hold_expires_at)
  select p_booking, w.resource_id, w.during, 'hold', p_until from public.booking_windows(p_booking) w;
  get diagnostics n = row_count;
  update public.bookings set hold_expires_at = p_until where id = p_booking;
  return jsonb_build_object('held', n, 'expires_at', p_until);
end $$;

create or replace function public.booking_net_cleared(p_booking text) returns int language sql stable as $$
  select coalesce(sum(case when kind = 'Refund' then -amount_cents else amount_cents end), 0)::int
    from public.payments where booking_id = p_booking and status = 'Cleared'
$$;

create or replace function public.confirm_booking(p_booking text) returns jsonb language plpgsql as $$
declare b public.bookings; q public.quotes; c record; n int; net int;
begin
  select * into b from public.bookings where id = p_booking for update;
  if not found then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if b.stage in ('Confirmed','Completed','Lost','Canceled') then
    raise exception 'A % booking cannot be confirmed again.', lower(b.stage) using errcode = 'P0001';
  end if;
  if not b.signed_terms then
    raise exception 'Signed terms are required before confirming.' using errcode = 'P0001';
  end if;
  select * into q from public.quotes where id = b.accepted_quote_id;
  if not found or q.status <> 'Accepted' then
    raise exception 'Accept a quote for this booking before confirming.' using errcode = 'P0001';
  end if;
  net := public.booking_net_cleared(p_booking);
  if net < q.deposit_cents then
    raise exception 'Deposit has not cleared (% of % cents received).', net, q.deposit_cents using errcode = 'P0001';
  end if;
  perform public.release_expired_holds();
  for c in select * from public.reservation_conflicts(p_booking) loop
    raise exception 'Date conflict: % is already reserved (% for %). Both admins should review this.',
      c.resource_id, c.other_status, c.other_customer using errcode = '23P01';
  end loop;
  update public.reservations set status = 'released', released_reason = 'Converted to confirmation'
   where booking_id = p_booking and status = 'hold';
  -- The exclusion constraint makes this insert the final word if two admins confirm at the same moment.
  insert into public.reservations(booking_id, resource_id, during, status)
  select p_booking, w.resource_id, w.during, 'confirmed' from public.booking_windows(p_booking) w;
  get diagnostics n = row_count;
  perform set_config('hds.workflow', 'confirm', true);
  update public.bookings set stage = 'Confirmed', hold_expires_at = null where id = p_booking;
  perform set_config('hds.workflow', '', true);
  return jsonb_build_object('confirmed', n);
end $$;

-- Stage changes made by ordinary edits: guard confirmation, release on loss or cancellation, follow reschedules.
create or replace function public.tg_booking_stage() returns trigger language plpgsql as $$
begin
  if new.stage = 'Confirmed' and old.stage <> 'Confirmed' and coalesce(current_setting('hds.workflow', true), '') <> 'confirm' then
    raise exception 'Use Confirm booking so signed terms, deposit and availability are checked together.' using errcode = 'P0001';
  end if;
  if new.stage = 'Completed' and old.stage <> 'Confirmed' and old.stage <> 'Completed' then
    raise exception 'Only a confirmed booking can be completed.' using errcode = 'P0001';
  end if;
  if new.stage in ('Lost','Canceled') and old.stage not in ('Lost','Canceled') then
    if new.stage = 'Lost' and coalesce(new.lost_reason, '') = '' then
      raise exception 'Record why the booking was lost.' using errcode = '23502';
    end if;
    new.hold_expires_at := null;
  end if;
  return new;
end $$;
drop trigger if exists booking_stage on public.bookings;
create trigger booking_stage before update on public.bookings for each row execute function public.tg_booking_stage();

create or replace function public.tg_booking_after() returns trigger language plpgsql as $$
declare st text;
begin
  if new.stage in ('Lost','Canceled') and old.stage not in ('Lost','Canceled') then
    update public.reservations set status = 'released', released_reason = new.stage
     where booking_id = new.id and status in ('hold','confirmed');
  elsif (new.event_date, new.setup_time, new.start_time, new.end_time, new.pickup_time, new.package_id)
        is distinct from (old.event_date, old.setup_time, old.start_time, old.end_time, old.pickup_time, old.package_id) then
    select status into st from public.reservations where booking_id = new.id and status in ('hold','confirmed') limit 1;
    if st is not null then
      update public.reservations set status = 'released', released_reason = 'Rescheduled'
       where booking_id = new.id and status in ('hold','confirmed');
      insert into public.reservations(booking_id, resource_id, during, status, hold_expires_at)
      select new.id, w.resource_id, w.during, st, case when st = 'hold' then new.hold_expires_at end
        from public.booking_windows(new.id) w;
    end if;
  end if;
  return null;
end $$;
drop trigger if exists booking_after on public.bookings;
create trigger booking_after after update on public.bookings for each row execute function public.tg_booking_after();

-- ---------- payments: one row per processor reference ----------
create or replace function public.record_payment(
  p_booking text, p_reference text, p_kind text, p_amount_cents int, p_fee_cents int default null,
  p_received date default current_date, p_status text default 'Cleared', p_refund_of text default null,
  p_method text default null, p_notes text default null
) returns jsonb language plpgsql as $$
declare ref text := btrim(coalesce(p_reference, '')); pay public.payments; orig public.payments; refunded int;
begin
  if ref = '' then raise exception 'A unique transaction reference is required.' using errcode = '23502'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'Enter an amount above zero.' using errcode = '22023'; end if;
  select * into pay from public.payments where external_reference = ref;
  if found then
    if pay.booking_id <> p_booking or pay.amount_cents <> p_amount_cents or pay.kind <> p_kind then
      raise exception 'Reference % is already used by a different payment.', ref using errcode = '23505';
    end if;
    return jsonb_build_object('duplicate', true, 'payment', to_jsonb(pay));
  end if;
  if p_kind = 'Refund' then
    select * into orig from public.payments where id = p_refund_of;
    if not found or orig.booking_id <> p_booking or orig.kind = 'Refund' then
      raise exception 'Choose the original payment on this booking that is being refunded.' using errcode = '22023';
    end if;
    select coalesce(sum(amount_cents), 0) into refunded from public.payments
     where refund_of_id = orig.id and status <> 'Failed';
    if refunded + p_amount_cents > orig.amount_cents then
      raise exception 'Refunds cannot exceed the original payment.' using errcode = '22023';
    end if;
  end if;
  insert into public.payments(booking_id, external_reference, kind, amount_cents, fee_cents, received_at, status,
                              refund_of_id, method, notes)
  values (p_booking, ref, p_kind, p_amount_cents, p_fee_cents, coalesce(p_received, current_date),
          coalesce(p_status, 'Cleared'), case when p_kind = 'Refund' then p_refund_of end, p_method, p_notes)
  on conflict (external_reference) do nothing
  returning * into pay;
  if pay.id is null then
    -- Lost a race with an identical submission: report the stored row.
    select * into pay from public.payments where external_reference = ref;
    return jsonb_build_object('duplicate', true, 'payment', to_jsonb(pay));
  end if;
  return jsonb_build_object('duplicate', false, 'payment', to_jsonb(pay));
end $$;

-- ---------- quotes ----------
create or replace function public.accept_quote(p_quote text) returns jsonb language plpgsql as $$
declare q public.quotes;
begin
  select * into q from public.quotes where id = p_quote for update;
  if not found then raise exception 'Quote not found' using errcode = 'P0002'; end if;
  if q.status = 'Accepted' then return jsonb_build_object('already', true); end if;
  if q.status in ('Declined','Expired') then raise exception 'This quote is % and cannot be accepted.', lower(q.status) using errcode = 'P0001'; end if;
  update public.quotes set status = 'Accepted' where id = p_quote;
  if q.booking_id is not null then
    update public.bookings set accepted_quote_id = p_quote,
      stage = case when stage in ('Inquiry','Quoted') then 'Interested' else stage end
     where id = q.booking_id;
  end if;
  return jsonb_build_object('accepted', true);
end $$;

-- ---------- money views (security invoker so row security still applies) ----------
create or replace view public.booking_money with (security_invoker = true) as
select b.id as booking_id,
       q.id as quote_id, q.price_cents, q.tax_cents, q.total_cents, q.deposit_cents, q.balance_due_on,
       coalesce(sum(p.amount_cents) filter (where p.status = 'Cleared' and p.kind <> 'Refund'), 0)::int as received_cents,
       coalesce(sum(p.amount_cents) filter (where p.status = 'Cleared' and p.kind = 'Refund'), 0)::int as refunded_cents,
       coalesce(sum(p.amount_cents) filter (where p.status = 'Pending' and p.kind <> 'Refund'), 0)::int as pending_cents,
       coalesce(sum(p.fee_cents) filter (where p.status = 'Cleared'), 0)::int as fees_cents
  from public.bookings b
  left join public.quotes q on q.id = b.accepted_quote_id
  left join public.payments p on p.booking_id = b.id
 group by b.id, q.id;

create or replace view public.budget_status with (security_invoker = true) as
select l.id, l.name, l.plan_cents, l.is_equipment, l.note, l.sort, l.archived, l.source_ids, l.version, l.updated_at, l.updated_by,
       coalesce(sum(e.amount_cents) filter (where not e.archived and e.booking_id is null), 0)::int as logged_cents,
       coalesce(sum(e.amount_cents) filter (where not e.archived and e.booking_id is null and e.status = 'Paid'), 0)::int as paid_cents,
       greatest(l.plan_cents, coalesce(sum(e.amount_cents) filter (where not e.archived and e.booking_id is null), 0))::int as cost_cents
  from public.budget_lines l
  left join public.expenses e on e.budget_id = l.id
 group by l.id;
