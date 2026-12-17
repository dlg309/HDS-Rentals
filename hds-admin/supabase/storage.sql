-- HDS Rentals: private file storage for the connected (Supabase) version.
-- Run after db/migrations/001-003. Prepared but NOT yet run against a live project.

-- Private bucket: no public URLs. Size cap matches the server's largest allowed upload (200 MB).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hds-private', 'hds-private', false, 209715200,
        array['image/jpeg','image/png','image/webp','image/gif','image/heic','audio/mpeg','audio/wav','audio/mp4','audio/x-m4a','video/mp4','video/quicktime','video/webm','application/pdf'])
on conflict (id) do update set public = false;

-- Only active admins can read or add files, including direct storage API requests.
drop policy if exists "hds admins read files" on storage.objects;
create policy "hds admins read files" on storage.objects for select to authenticated
  using (bucket_id = 'hds-private' and public.is_active_member());

drop policy if exists "hds admins add files" on storage.objects;
create policy "hds admins add files" on storage.objects for insert to authenticated
  with check (bucket_id = 'hds-private' and public.is_active_member());

-- No update or delete policy: files are never overwritten, and removal is a deliberate
-- server-side step (service key) after the agreed deletion date.
