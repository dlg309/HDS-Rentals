-- Access control: only active HDS admins can read or change anything, including through direct API calls.

create or replace function public.is_active_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members m where m.id = auth.uid() and m.active)
$$;
revoke all on function public.is_active_member() from public;
grant execute on function public.is_active_member() to authenticated, anon;

grant usage on schema public to authenticated;
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke all on all functions in schema public from anon;

do $$
declare t text;
begin
  foreach t in array array['settings','packages','scenarios','budget_lines','bookings','media','expenses',
    'research','decisions','tasks','listings','listing_prices','partners','acceptances','quotes','reservations',
    'payments','delivery_links']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admins_read on public.%I', t);
    execute format('drop policy if exists admins_insert on public.%I', t);
    execute format('drop policy if exists admins_update on public.%I', t);
    execute format('create policy admins_read on public.%I for select to authenticated using (public.is_active_member())', t);
    execute format('create policy admins_insert on public.%I for insert to authenticated with check (public.is_active_member())', t);
    execute format('create policy admins_update on public.%I for update to authenticated using (public.is_active_member()) with check (public.is_active_member())', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    -- Records are archived, not deleted.
    execute format('revoke delete on public.%I from authenticated', t);
  end loop;
end $$;

-- Members: admins can see the team and manage display names and access. New accounts are added by the owner only.
alter table public.members enable row level security;
drop policy if exists members_read on public.members;
drop policy if exists members_update on public.members;
create policy members_read on public.members for select to authenticated using (public.is_active_member());
create policy members_update on public.members for update to authenticated
  using (public.is_active_member()) with check (active or id <> auth.uid());
grant select, update (display_name, active) on public.members to authenticated;

-- Audit trail is read-only for admins and written only by triggers.
alter table public.audit_log enable row level security;
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated using (public.is_active_member());
grant select on public.audit_log to authenticated;

-- Reference values: readable by admins; only the workbook cutover entry can be changed in the app.
alter table public.app_meta enable row level security;
drop policy if exists meta_read on public.app_meta;
drop policy if exists meta_cutover on public.app_meta;
create policy meta_read on public.app_meta for select to authenticated using (public.is_active_member());
create policy meta_cutover on public.app_meta for update to authenticated
  using (public.is_active_member() and key = 'cutover') with check (public.is_active_member() and key = 'cutover');
grant select, update (value) on public.app_meta to authenticated;

-- Import history is for the private import command only.
alter table public.import_runs enable row level security;
revoke all on public.import_runs from authenticated;

grant select on public.booking_money, public.budget_status to authenticated;

grant execute on function public.place_hold(text, timestamptz), public.confirm_booking(text),
  public.record_payment(text, text, text, int, int, date, text, text, text, text), public.accept_quote(text),
  public.release_expired_holds(), public.booking_windows(text), public.reservation_conflicts(text),
  public.booking_net_cleared(text), public.short_id(text)
  to authenticated;
