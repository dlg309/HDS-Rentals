-- LOCAL ONLY. Supabase already provides these objects. Never apply this file to Supabase.
-- It imitates the pieces of Supabase Auth that the row security policies depend on,
-- so the same policies can be exercised against the local database.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated;

create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
$$;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb)
$$;
grant execute on function auth.uid(), auth.jwt() to anon, authenticated;

-- Local demo sessions (server-side only, never exposed to the app's database role).
create table if not exists public.local_sessions (
  token_hash text primary key,
  member_id uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
revoke all on public.local_sessions from authenticated, anon;
