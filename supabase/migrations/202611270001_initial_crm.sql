-- Happy Dental CRM: initial multi-branch attribution schema.
-- Apply only to a dedicated development Supabase project after review.
-- No clinical notes, diagnoses, or treatment details belong in this CRM schema.

create extension if not exists pgcrypto;

create type public.staff_role as enum (
  'super_admin', 'marketing_manager', 'marketing_staff',
  'branch_manager', 'branch_admin', 'finance', 'management'
);

create type public.lead_status as enum (
  'new', 'contacted', 'follow_up', 'booked', 'no_show',
  'checked_in', 'treatment', 'converted', 'lost', 'cancelled'
);

create table public.branches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  city text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role public.staff_role not null,
  branch_id uuid references public.branches(id),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint branch_required_for_branch_staff
    check (role not in ('branch_manager', 'branch_admin') or branch_id is not null)
);

create table public.marketing_sources (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  display_name text not null,
  created_at timestamptz not null default now()
);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  platform text,
  campaign_name text not null,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  starts_at date,
  ends_at date,
  created_at timestamptz not null default now()
);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  lead_code text not null unique,
  full_name text not null,
  phone text,
  branch_id uuid references public.branches(id),
  source_id uuid references public.marketing_sources(id),
  campaign_id uuid references public.campaigns(id),
  status public.lead_status not null default 'new',
  first_touch jsonb not null default '{}'::jsonb,
  last_touch jsonb not null default '{}'::jsonb,
  whatsapp_reference text,
  assigned_to uuid references public.user_profiles(user_id),
  consent_marketing boolean not null default false,
  consent_recorded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.lead_events (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  event_type text not null,
  event_note text,
  actor_id uuid references public.user_profiles(user_id),
  created_at timestamptz not null default now()
);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id),
  branch_id uuid not null references public.branches(id),
  scheduled_at timestamptz not null,
  status text not null default 'booked',
  created_by uuid references public.user_profiles(user_id),
  created_at timestamptz not null default now()
);

create table public.visits (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id),
  appointment_id uuid references public.appointments(id),
  branch_id uuid not null references public.branches(id),
  checked_in_at timestamptz not null default now(),
  visit_status text not null default 'checked_in',
  created_by uuid references public.user_profiles(user_id)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id),
  visit_id uuid references public.visits(id),
  branch_id uuid not null references public.branches(id),
  transaction_code text not null unique,
  amount numeric(14,2) not null check (amount >= 0),
  currency char(3) not null default 'IDR',
  payment_status text not null default 'pending',
  occurred_at timestamptz not null default now(),
  recorded_by uuid references public.user_profiles(user_id)
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.user_profiles(user_id),
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index leads_branch_created_idx on public.leads(branch_id, created_at desc);
create index leads_status_idx on public.leads(status);
create index leads_campaign_idx on public.leads(campaign_id);
create index lead_events_lead_created_idx on public.lead_events(lead_id, created_at desc);
create index appointments_branch_scheduled_idx on public.appointments(branch_id, scheduled_at);
create index visits_branch_checked_idx on public.visits(branch_id, checked_in_at);
create index transactions_branch_occurred_idx on public.transactions(branch_id, occurred_at);

-- All exposed tables have RLS enabled. No anonymous direct access is granted.
alter table public.branches enable row level security;
alter table public.user_profiles enable row level security;
alter table public.marketing_sources enable row level security;
alter table public.campaigns enable row level security;
alter table public.leads enable row level security;
alter table public.lead_events enable row level security;
alter table public.appointments enable row level security;
alter table public.visits enable row level security;
alter table public.transactions enable row level security;
alter table public.audit_logs enable row level security;

create policy "profiles_read_self" on public.user_profiles
for select to authenticated
using (user_id = (select auth.uid()));

create policy "branches_read_staff" on public.branches
for select to authenticated
using (
  exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid())
      and p.is_active
      and (
        p.role in ('super_admin', 'marketing_manager', 'marketing_staff', 'finance', 'management')
        or p.branch_id = branches.id
      )
  )
);

create policy "sources_read_staff" on public.marketing_sources
for select to authenticated
using (
  exists (select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active)
);

create policy "campaigns_read_staff" on public.campaigns
for select to authenticated
using (
  exists (select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and p.role in ('super_admin', 'marketing_manager', 'marketing_staff', 'finance', 'management'))
);

create policy "leads_read_by_scope" on public.leads
for select to authenticated
using (
  exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and (
        p.role in ('super_admin', 'marketing_manager', 'marketing_staff', 'finance', 'management')
        or (p.role in ('branch_manager', 'branch_admin') and p.branch_id = leads.branch_id)
      )
  )
);

create policy "leads_insert_staff" on public.leads
for insert to authenticated
with check (
  exists (select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and p.role in ('super_admin', 'marketing_manager', 'marketing_staff', 'branch_manager', 'branch_admin'))
);

create policy "leads_update_by_scope" on public.leads
for update to authenticated
using (
  exists (select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and (
        p.role in ('super_admin', 'marketing_manager', 'marketing_staff')
        or (p.role in ('branch_manager', 'branch_admin') and p.branch_id = leads.branch_id)
      ))
)
with check (
  exists (select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and (
        p.role in ('super_admin', 'marketing_manager', 'marketing_staff')
        or (p.role in ('branch_manager', 'branch_admin') and p.branch_id = leads.branch_id)
      ))
);

create policy "lead_events_read_by_lead_scope" on public.lead_events
for select to authenticated
using (exists (select 1 from public.leads l where l.id = lead_events.lead_id));

create policy "lead_events_insert_by_lead_scope" on public.lead_events
for insert to authenticated
with check (
  actor_id = (select auth.uid())
  and exists (select 1 from public.leads l where l.id = lead_events.lead_id)
);

create policy "appointments_read_by_branch_scope" on public.appointments
for select to authenticated
using (exists (select 1 from public.leads l where l.id = appointments.lead_id));

create policy "appointments_insert_by_branch_scope" on public.appointments
for insert to authenticated
with check (
  created_by = (select auth.uid())
  and exists (select 1 from public.leads l where l.id = appointments.lead_id)
);

create policy "visits_read_by_branch_scope" on public.visits
for select to authenticated
using (exists (select 1 from public.leads l where l.id = visits.lead_id));

create policy "visits_insert_by_branch_scope" on public.visits
for insert to authenticated
with check (
  created_by = (select auth.uid())
  and exists (select 1 from public.leads l where l.id = visits.lead_id)
);

create policy "transactions_read_by_branch_scope" on public.transactions
for select to authenticated
using (exists (select 1 from public.leads l where l.id = transactions.lead_id));

create policy "transactions_insert_by_branch_scope" on public.transactions
for insert to authenticated
with check (
  recorded_by = (select auth.uid())
  and exists (select 1 from public.leads l where l.id = transactions.lead_id)
  and exists (select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and p.role in ('super_admin', 'finance', 'management', 'branch_manager', 'branch_admin'))
);

create policy "audit_logs_read_admin" on public.audit_logs
for select to authenticated
using (exists (select 1 from public.user_profiles p
  where p.user_id = (select auth.uid()) and p.is_active
    and p.role in ('super_admin', 'management')));

-- Profile provisioning and public website lead intake will be implemented through
-- trusted server-side functions. Never place service-role/secret keys in VITE_* variables.
