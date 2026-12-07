-- Allow users to update only their own public profile fields and avatar.
-- Authorization, verification, role, permissions, and account status remain immutable to clients.
alter table public.profiles
  add column if not exists avatar_path text;

alter table public.profiles
  add constraint profiles_avatar_path_owned
  check (avatar_path is null or avatar_path like (id::text || '/%'));

drop policy if exists profiles_update_own_settings on public.profiles;
create policy profiles_update_own_settings
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

revoke update on table public.profiles from authenticated;
grant update (full_name, organization_name, organization_type, phone, avatar_path)
  on table public.profiles to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-avatars', 'profile-avatars', false, 4194304, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = 4194304,
    allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists profile_avatars_read_own_or_manager on storage.objects;
create policy profile_avatars_read_own_or_manager
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'profile-avatars'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or public.current_profile_has_permission('users.manage')
    )
  );

drop policy if exists profile_avatars_insert_own on storage.objects;
create policy profile_avatars_insert_own
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists profile_avatars_delete_own on storage.objects;
create policy profile_avatars_delete_own
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'profile-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
