-- Staff management and branch administration policies.
-- Apply to the dedicated Supabase project before enabling staff management in production.

alter table public.user_profiles
  add column if not exists email text;

create index if not exists user_profiles_branch_role_idx
  on public.user_profiles(branch_id, role);

create policy "branches_insert_super_admin"
on public.branches for insert to authenticated
with check (
  exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid())
      and p.is_active
      and p.role = 'super_admin'
  )
);

create policy "branches_update_super_admin"
on public.branches for update to authenticated
using (
  exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid())
      and p.is_active
      and p.role = 'super_admin'
  )
)
with check (
  exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid())
      and p.is_active
      and p.role = 'super_admin'
  )
);

create policy "branches_delete_super_admin"
on public.branches for delete to authenticated
using (
  exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid())
      and p.is_active
      and p.role = 'super_admin'
  )
);

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create or replace function private.is_active_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $
  select exists (
    select 1
    from public.user_profiles p
    where p.user_id = (select auth.uid())
      and p.is_active
      and p.role = 'super_admin'
  );
$;

revoke all on function private.is_active_super_admin() from public, anon;
grant execute on function private.is_active_super_admin() to authenticated;

create policy "profiles_read_super_admin"
on public.user_profiles for select to authenticated
using (private.is_active_super_admin());

create policy "profiles_update_super_admin"
on public.user_profiles for update to authenticated
using (private.is_active_super_admin())
with check (private.is_active_super_admin());

grant select, insert, update, delete on public.branches to authenticated;
grant select, update on public.user_profiles to authenticated;
