-- Branch management for Super Admin.
-- The staff_management migration referred to a "secure_branch_management" migration
-- that was applied directly in the old Supabase project and never committed.
-- This file restores it so a fresh project gets the same behaviour as the UI expects
-- (BranchesPage inserts, updates, toggles and deletes branches).

drop policy if exists "branches_insert_super_admin" on public.branches;
drop policy if exists "branches_update_super_admin" on public.branches;
drop policy if exists "branches_delete_super_admin" on public.branches;

create policy "branches_insert_super_admin" on public.branches
for insert to authenticated
with check (private.is_active_super_admin());

create policy "branches_update_super_admin" on public.branches
for update to authenticated
using (private.is_active_super_admin())
with check (private.is_active_super_admin());

create policy "branches_delete_super_admin" on public.branches
for delete to authenticated
using (private.is_active_super_admin());

grant insert, update, delete on public.branches to authenticated;

-- Server-side last-admin safeguard: the UI already blocks this, but the database
-- must also refuse to deactivate or demote the last active Super Admin.
create or replace function private.protect_last_super_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'super_admin' and old.is_active
     and (new.role <> 'super_admin' or not new.is_active)
     and not exists (
       select 1 from public.user_profiles p
       where p.user_id <> old.user_id and p.role = 'super_admin' and p.is_active
     )
  then
    raise exception 'Tidak dapat menonaktifkan atau menurunkan Super Admin aktif terakhir.';
  end if;
  return new;
end;
$$;

revoke all on function private.protect_last_super_admin() from public, anon, authenticated;

drop trigger if exists protect_last_super_admin on public.user_profiles;
create trigger protect_last_super_admin
before update of role, is_active on public.user_profiles
for each row execute function private.protect_last_super_admin();
