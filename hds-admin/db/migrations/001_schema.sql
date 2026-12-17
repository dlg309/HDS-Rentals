-- HDS Rentals admin schema. Plain PostgreSQL 15+ (runs on Supabase and on local PGlite).
-- Money is stored as integer cents. Rates are numeric decimals.
create extension if not exists btree_gist;

create or replace function public.short_id(prefix text) returns text language sql volatile as $$
  select prefix || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6))
$$;

-- ---------- people ----------
create table if not exists public.members (
  id uuid primary key,
  display_name text not null check (length(display_name) between 1 and 60),
  email text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

-- ---------- pricing ----------
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  tax_rate numeric(8,5) not null default 0.06625,
  card_rate numeric(8,5) not null default 0.029,
  per_charge_cents int not null default 30,
  charges int not null default 2,
  hour_rate_cents int not null default 2500,
  deposit_rate numeric(6,4) not null default 0.30,
  balance_due_days int not null default 7,
  mileage_rate_cents int not null default 76,
  travel_buffer_minutes int not null default 60,
  equipment_target_cents int not null default 150000,
  default_hold_days int not null default 3,
  quote_valid_days int not null default 14,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

create table if not exists public.packages (
  id text primary key,
  name text not null,
  price_cents int check (price_cents >= 0),
  travel_cents int,
  materials_cents int,
  repairs_cents int,
  acquisition_cents int,
  person_hours numeric(6,2),
  planned_events int not null default 0,
  duration_hours numeric(5,2) not null default 4,
  scope text,
  assets text[] not null default '{}',
  expected_after_cents int,
  sort int not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

create table if not exists public.scenarios (
  id text primary key,
  description text not null,
  changes jsonb not null default '{}',
  expected_surplus_cents int,
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

-- ---------- budget and expenses ----------
create table if not exists public.budget_lines (
  id text primary key,
  name text not null,
  plan_cents int not null default 0 check (plan_cents >= 0),
  is_equipment boolean not null default false,
  note text,
  source_ids text[] not null default '{}',
  sort int not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

create table if not exists public.bookings (
  id text primary key default public.short_id('B'),
  customer_name text not null,
  contact text,
  source text,
  partner_id text,
  venue_name text,
  town text,
  event_date date,
  setup_time time,
  start_time time,
  end_time time,
  pickup_time time,
  package_id text references public.packages(id),
  stage text not null default 'Inquiry'
    check (stage in ('Inquiry','Quoted','Interested','Confirmed','Completed','Lost','Canceled')),
  owner_id uuid references public.members(id),
  next_action text,
  followup_date date,
  hold_expires_at timestamptz,
  signed_terms boolean not null default false,
  signed_terms_ref text,
  accepted_quote_id text,
  theme text,
  guest_count int,
  lost_reason text,
  cancel_terms text,
  artwork_approved_at date,
  equipment_checked boolean not null default false,
  playback_verified boolean not null default false,
  backup_copies int not null default 0 check (backup_copies between 0 and 5),
  delivery_sent_at date,
  delivery_received_at date,
  delivery_due_at date,
  deletion_date date,
  marketing_consent text not null default 'Not asked' check (marketing_consent in ('Not asked','Granted','Denied')),
  actual_hours numeric(6,2),
  damage_notes text,
  closeout_notes text,
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

create table if not exists public.media (
  id text primary key default public.short_id('M'),
  title text not null,
  category text not null default 'Original'
    check (category in ('Inspiration','Original','Proof','Delivery','Receipt','Reference')),
  kind text not null check (kind in ('Photo','Audio','Video','PDF','Link')),
  url text,
  storage_key text unique,
  mime text,
  size_bytes bigint,
  checksum text,
  booking_id text references public.bookings(id),
  listing_id text,
  product text check (product in ('Magazine','Audio','Duo')),
  theme text,
  shot_index int check (shot_index between 1 and 8),
  creator text,
  rights_status text not null default 'Unknown'
    check (rights_status in ('Unknown','Owned','Licensed','Client consent','Denied','Expired')),
  rights_note text,
  permitted_uses text[] not null default '{Internal}',
  approval text not null default 'Pending' check (approval in ('Pending','Approved','Rejected')),
  version_label text,
  expires_at date,
  delete_after date,
  uploaded_by uuid,
  public_collection boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1,
  check (kind = 'Link' and url is not null or kind <> 'Link')
);

create table if not exists public.expenses (
  id text primary key default public.short_id('E'),
  expense_date date not null default current_date,
  item text not null,
  vendor text,
  category text,
  amount_cents int not null check (amount_cents >= 0),
  status text not null default 'Pending' check (status in ('Pending','Paid')),
  paid_at date,
  paid_by text,
  payment_method text,
  budget_id text references public.budget_lines(id),
  booking_id text references public.bookings(id),
  receipt_media_id text references public.media(id),
  reimbursement_status text not null default 'Not needed'
    check (reimbursement_status in ('Not needed','Owed','Reimbursed')),
  reimbursed_at date,
  reimbursement_ref text,
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

-- ---------- research ----------
create table if not exists public.research (
  id text primary key default public.short_id('R'),
  topic text not null,
  title text not null,
  url text,
  finding text,
  next text,
  basis text,
  reviewed date,
  town text,
  owner_id uuid references public.members(id),
  next_check date,
  decision text,
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

create table if not exists public.decisions (
  id text primary key default public.short_id('D'),
  question text not null,
  alternatives text,
  owner_id uuid references public.members(id),
  review_date date,
  source_ids text[] not null default '{}',
  status text not null default 'Open' check (status in ('Open','Decided','Revisit','Superseded')),
  reason text,
  supersedes_id text references public.decisions(id),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

create table if not exists public.tasks (
  id text primary key default public.short_id('T'),
  sort int not null default 100,
  when_label text,
  task text not null,
  completion text,
  status text not null default 'Not started' check (status in ('Not started','In progress','Blocked','Done')),
  owner_id uuid references public.members(id),
  due_date date,
  blocker text,
  evidence text,
  source_ids text[] not null default '{}',
  done_at date,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

-- ---------- listings ----------
create table if not exists public.listings (
  id text primary key default public.short_id('L'),
  kind text not null check (kind in ('Supplier','Competitor')),
  name text not null,
  offer text,
  price_cents int check (price_cents >= 0),
  basis text,
  duration_hours numeric(5,2),
  source_id text,
  url text,
  verified_quote boolean not null default false,
  dimensions text,
  parts text,
  delivery_cents int check (delivery_cents >= 0),  -- null means unknown, never zero by default
  lead_time text,
  status text not null default 'Researching'
    check (status in ('Researching','Quote requested','Quote received','Accepted','Purchased','Rejected','Watching')),
  budget_id text references public.budget_lines(id),
  flag_supports text not null default 'Unknown' check (flag_supports in ('Unknown','OK','Problem')),
  flag_transport text not null default 'Unknown' check (flag_transport in ('Unknown','OK','Problem')),
  flag_lettering text not null default 'Unknown' check (flag_lettering in ('Unknown','OK','Problem')),
  flag_reuse text not null default 'Unknown' check (flag_reuse in ('Unknown','OK','Problem')),
  last_checked date,
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

create table if not exists public.listing_prices (
  id text primary key default public.short_id('P'),
  listing_id text not null references public.listings(id),
  observed_on date not null default current_date,
  price_type text not null default 'Advertised' check (price_type in ('Advertised','Written quote')),
  price_cents int check (price_cents >= 0),
  delivery_cents int check (delivery_cents >= 0),
  status text not null default 'Recorded' check (status in ('Recorded','Requested','Received','Accepted','Declined')),
  accepted_at date,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1,
  check (status <> 'Accepted' or price_type = 'Written quote')
);

-- ---------- partners and the demand test ----------
create table if not exists public.partners (
  id text primary key default public.short_id('C'),
  name text not null,
  kind text not null default 'Venue' check (kind in ('Venue','DJ','Planner','Printer','Supplier','Host','Campus','Other')),
  pilot_group text check (pilot_group in ('venues','djs_planners','hosts')),
  town text,
  source_id text,
  contact_page text,
  contact_channel text,
  first_question text,
  stage text not null default 'Uncontacted'
    check (stage in ('Uncontacted','Contacted','Replied','Interested','Not interested')),
  last_contact date,
  next_followup date,
  next_action text,
  access_window text,
  vendor_approval text,
  insurance_wording text,
  parking text,
  stairs text,
  loading text,
  referral_terms text,
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

create table if not exists public.acceptances (
  id text primary key default public.short_id('A'),
  buyer_name text not null,
  partner_id text references public.partners(id),
  event_date date not null,
  package_id text references public.packages(id),
  price_cents int not null check (price_cents >= 0),
  accepted_on date not null default current_date,
  evidence text not null,
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

-- ---------- quotes, reservations, payments ----------
create table if not exists public.quotes (
  id text primary key default public.short_id('Q'),
  booking_id text references public.bookings(id),
  package_id text references public.packages(id),
  version_no int not null default 1,
  client_name text,
  event_date date,
  quote_date date not null default current_date,
  expires_on date,
  inputs jsonb not null,
  price_cents int not null,
  tax_cents int not null,
  total_cents int not null,
  deposit_cents int not null,
  balance_cents int not null,
  balance_due_on date,
  fees_est_cents int not null,
  after_time_cents int,
  inclusions text,
  status text not null default 'Draft' check (status in ('Draft','Sent','Accepted','Declined','Expired')),
  accepted_at timestamptz,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

alter table public.bookings drop constraint if exists bookings_accepted_quote_fk;
alter table public.bookings add constraint bookings_accepted_quote_fk foreign key (accepted_quote_id) references public.quotes(id);
alter table public.bookings drop constraint if exists bookings_partner_fk;
alter table public.bookings add constraint bookings_partner_fk foreign key (partner_id) references public.partners(id);
alter table public.media drop constraint if exists media_listing_fk;
alter table public.media add constraint media_listing_fk foreign key (listing_id) references public.listings(id);

create table if not exists public.reservations (
  id text primary key default public.short_id('V'),
  booking_id text not null references public.bookings(id),
  resource_id text not null,
  during tstzrange not null,
  status text not null check (status in ('hold','confirmed','released')),
  hold_expires_at timestamptz,
  released_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1,
  -- one active claim per resource at a time, enforced by the database even under simultaneous requests
  constraint reservations_no_overlap exclude using gist (resource_id with =, during with &&)
    where (status in ('hold','confirmed'))
);

create table if not exists public.payments (
  id text primary key default public.short_id('PAY'),
  booking_id text not null references public.bookings(id),
  external_reference text not null,
  kind text not null check (kind in ('Deposit','Balance','Other','Refund')),
  amount_cents int not null check (amount_cents > 0),
  fee_cents int check (fee_cents >= 0),
  received_at date not null default current_date,
  status text not null default 'Cleared' check (status in ('Pending','Cleared','Failed')),
  refund_of_id text references public.payments(id),
  method text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1,
  constraint payments_reference_unique unique (external_reference),
  check (kind <> 'Refund' or refund_of_id is not null)
);

create table if not exists public.delivery_links (
  id text primary key default public.short_id('DL'),
  booking_id text not null references public.bookings(id),
  token_hash text not null unique,
  media_ids text[] not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);

create table if not exists public.audit_log (
  id bigserial primary key,
  actor_id uuid,
  action text not null,
  record_type text not null,
  record_id text not null,
  at timestamptz not null default now(),
  changed jsonb
);
create index if not exists audit_record_idx on public.audit_log (record_type, record_id, at desc);

create table if not exists public.import_runs (
  id bigserial primary key,
  at timestamptz not null default now(),
  source_hash text not null,
  summary jsonb not null
);

create index if not exists expenses_budget_idx on public.expenses (budget_id);
create index if not exists expenses_booking_idx on public.expenses (booking_id);
create index if not exists payments_booking_idx on public.payments (booking_id);
create index if not exists reservations_booking_idx on public.reservations (booking_id);
create index if not exists media_booking_idx on public.media (booking_id);
create index if not exists media_listing_idx on public.media (listing_id);
create index if not exists listing_prices_listing_idx on public.listing_prices (listing_id, observed_on);

-- Reference values from the plan (pilot targets, shot list, lifecycle, policies) and the workbook cutover status.
create table if not exists public.app_meta (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  version int not null default 1
);
