-- Tighten branch isolation on child records.
-- These policies require both access to the linked lead and a matching branch scope.

drop policy if exists "appointments_read_by_branch_scope" on public.appointments;
drop policy if exists "appointments_insert_by_branch_scope" on public.appointments;
drop policy if exists "visits_read_by_branch_scope" on public.visits;
drop policy if exists "visits_insert_by_branch_scope" on public.visits;
drop policy if exists "transactions_read_by_branch_scope" on public.transactions;
drop policy if exists "transactions_insert_by_branch_scope" on public.transactions;

create policy "appointments_read_by_branch_scope" on public.appointments
for select to authenticated
using (
  exists (
    select 1 from public.leads l
    where l.id = appointments.lead_id
      and l.branch_id = appointments.branch_id
  )
);

create policy "appointments_insert_by_branch_scope" on public.appointments
for insert to authenticated
with check (
  created_by = (select auth.uid())
  and exists (
    select 1 from public.leads l
    where l.id = appointments.lead_id
      and (l.branch_id is null or l.branch_id = appointments.branch_id)
  )
  and exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and (
        p.role in ('super_admin', 'marketing_manager', 'marketing_staff', 'management')
        or (p.role in ('branch_manager', 'branch_admin') and p.branch_id = appointments.branch_id)
      )
  )
);

create policy "visits_read_by_branch_scope" on public.visits
for select to authenticated
using (
  exists (
    select 1 from public.leads l
    where l.id = visits.lead_id
      and l.branch_id = visits.branch_id
  )
);

create policy "visits_insert_by_branch_scope" on public.visits
for insert to authenticated
with check (
  created_by = (select auth.uid())
  and exists (
    select 1 from public.leads l
    where l.id = visits.lead_id
      and (l.branch_id is null or l.branch_id = visits.branch_id)
  )
  and exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and (
        p.role in ('super_admin', 'marketing_manager', 'marketing_staff', 'management')
        or (p.role in ('branch_manager', 'branch_admin') and p.branch_id = visits.branch_id)
      )
  )
);

create policy "transactions_read_by_branch_scope" on public.transactions
for select to authenticated
using (
  exists (
    select 1 from public.leads l
    where l.id = transactions.lead_id
      and l.branch_id = transactions.branch_id
  )
);

create policy "transactions_insert_by_branch_scope" on public.transactions
for insert to authenticated
with check (
  recorded_by = (select auth.uid())
  and exists (
    select 1 from public.leads l
    where l.id = transactions.lead_id
      and (l.branch_id is null or l.branch_id = transactions.branch_id)
  )
  and exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and (
        p.role in ('super_admin', 'finance', 'management')
        or (p.role in ('branch_manager', 'branch_admin') and p.branch_id = transactions.branch_id)
      )
  )
);

-- A branch user cannot create a lead for a different branch.
drop policy if exists "leads_insert_staff" on public.leads;
create policy "leads_insert_staff" on public.leads
for insert to authenticated
with check (
  exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and (
        p.role in ('super_admin', 'marketing_manager', 'marketing_staff')
        or (p.role in ('branch_manager', 'branch_admin') and p.branch_id = leads.branch_id)
      )
  )
);
