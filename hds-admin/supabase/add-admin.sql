-- Run ONCE per admin, AFTER you invite them from the Supabase dashboard
-- (Authentication > Users > Invite) and they accept. Replace the placeholders.
-- Never put a password here. Each admin enrolls an authenticator app at first sign-in.
insert into public.members (id, display_name, email, active)
values ('<auth user id from the dashboard>', '<display name>', '<their invited email>', true)
on conflict (id) do update set display_name = excluded.display_name, active = true;
