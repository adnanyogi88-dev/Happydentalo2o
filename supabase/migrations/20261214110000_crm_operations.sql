-- CRM operations: lead codes, Excel recap import, booking status updates,
-- and ad-account → branch mapping for automatic ad sync.

-- 1) Lead codes are generated in the database: <BRANCH>-<YEAR>-<00001>.
create sequence if not exists public.lead_code_seq start 2000;

create or replace function private.set_lead_code()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_code text;
begin
  if new.lead_code is null or new.lead_code = '' then
    select coalesce(b.code, 'HD') into v_code from public.branches b where b.id = new.branch_id;
    new.lead_code := coalesce(v_code, 'HD') || '-' || to_char(coalesce(new.chat_date, current_date), 'YYYY')
      || '-' || lpad(nextval('public.lead_code_seq')::text, 5, '0');
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists set_lead_code on public.leads;
create trigger set_lead_code before insert or update on public.leads
for each row execute function private.set_lead_code();

-- 2) Who may manage a branch's data.
create or replace function private.can_manage_branch(p_branch uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and (p.role in ('super_admin', 'marketing_manager', 'marketing_staff')
           or (p.role in ('branch_manager', 'branch_admin') and p.branch_id = p_branch))
  );
$$;
revoke all on function private.can_manage_branch(uuid) from public, anon;
grant execute on function private.can_manage_branch(uuid) to authenticated;

-- 3) Import the clinic's monthly WhatsApp recap (Excel) for one branch.
-- Replaces earlier Excel-imported leads for the months present in the file.
-- Leads that already have bookings, visits or transactions are kept, and the
-- matching row from the file is skipped so nothing is duplicated.
create or replace function public.import_branch_recap(p_branch uuid, p_rows jsonb, p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_months date[];
  v_deleted int := 0;
  v_inserted int := 0;
  v_kept int := 0;
begin
  if not private.can_manage_branch(p_branch) then
    raise exception 'Anda tidak memiliki akses untuk mengimpor data cabang ini.';
  end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'File tidak berisi baris data.';
  end if;
  if jsonb_array_length(p_rows) > 5000 then
    raise exception 'Maksimal 5.000 baris per impor.';
  end if;

  select array_agg(distinct date_trunc('month', (r->>'date')::date)::date)
    into v_months from jsonb_array_elements(p_rows) r;

  delete from public.leads l
  where l.branch_id = p_branch
    and l.import_batch like 'excel:%'
    and date_trunc('month', l.chat_date)::date = any(v_months)
    and not exists (select 1 from public.appointments a where a.lead_id = l.id)
    and not exists (select 1 from public.visits v where v.lead_id = l.id)
    and not exists (select 1 from public.transactions t where t.lead_id = l.id)
    and not exists (select 1 from public.lead_events e where e.lead_id = l.id);
  get diagnostics v_deleted = row_count;

  select count(*) into v_kept from public.leads l
  where l.branch_id = p_branch and l.import_batch like 'excel:%'
    and date_trunc('month', l.chat_date)::date = any(v_months);

  insert into public.leads (full_name, phone, branch_id, source_id, status, chat_date, channel,
    is_prospect, is_deal, treatment, revenue, import_batch, first_touch)
  select
    coalesce(nullif(trim(r->>'name'), ''), 'Tanpa Nama'),
    nullif(r->>'phone', ''),
    p_branch,
    s.id,
    (case when (r->>'prospect')::boolean and (r->>'deal')::boolean then 'converted'
          when (r->>'prospect')::boolean then 'follow_up' else 'lost' end)::public.lead_status,
    (r->>'date')::date,
    nullif(r->>'channel', ''),
    coalesce((r->>'prospect')::boolean, false),
    coalesce((r->>'deal')::boolean, false),
    nullif(upper(trim(r->>'treatment')), ''),
    nullif((r->>'revenue')::numeric, 0),
    'excel:' || left(coalesce(p_source, 'upload'), 120),
    jsonb_build_object('channel', r->>'channel', 'source', 'whatsapp_recap')
  from jsonb_array_elements(p_rows) r
  left join public.marketing_sources s on s.source_key = r->>'channel'
  where not exists (
    select 1 from public.leads k
    where k.branch_id = p_branch and k.import_batch like 'excel:%'
      and k.chat_date = (r->>'date')::date
      and coalesce(k.phone, '') = coalesce(nullif(r->>'phone', ''), '')
      and lower(k.full_name) = lower(coalesce(nullif(trim(r->>'name'), ''), 'Tanpa Nama'))
  );
  get diagnostics v_inserted = row_count;

  return jsonb_build_object('deleted', v_deleted, 'inserted', v_inserted, 'kept', v_kept,
    'months', to_jsonb(v_months));
end $$;

revoke all on function public.import_branch_recap(uuid, jsonb, text) from public, anon;
grant execute on function public.import_branch_recap(uuid, jsonb, text) to authenticated;

-- 4) Booking status updates (booked → checked_in / no_show / cancelled).
drop policy if exists "appointments_update_by_branch_scope" on public.appointments;
create policy "appointments_update_by_branch_scope" on public.appointments
for update to authenticated
using (private.can_manage_branch(branch_id))
with check (private.can_manage_branch(branch_id));
grant update (status, scheduled_at) on public.appointments to authenticated;

alter table public.appointments
  drop constraint if exists appointments_status_check,
  add constraint appointments_status_check check (status in ('booked', 'checked_in', 'no_show', 'cancelled'));

alter table public.appointments add column if not exists notes text;
grant update (notes) on public.appointments to authenticated;

-- Transactions: record who/what, allow finance & branch roles to correct payment status.
drop policy if exists "transactions_update_by_scope" on public.transactions;
create policy "transactions_update_by_scope" on public.transactions
for update to authenticated
using (exists (select 1 from public.user_profiles p where p.user_id = (select auth.uid()) and p.is_active
  and (p.role in ('super_admin', 'finance', 'management')
       or (p.role in ('branch_manager', 'branch_admin') and p.branch_id = transactions.branch_id))))
with check (exists (select 1 from public.user_profiles p where p.user_id = (select auth.uid()) and p.is_active
  and (p.role in ('super_admin', 'finance', 'management')
       or (p.role in ('branch_manager', 'branch_admin') and p.branch_id = transactions.branch_id))));
grant update (payment_status, amount) on public.transactions to authenticated;
alter table public.transactions add column if not exists treatment text;
grant update (treatment) on public.transactions to authenticated;

-- 5) Which ad campaigns belong to which branch (used by the automatic ad sync).
create table if not exists public.ad_campaign_rules (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  platform text not null check (platform in ('META_ADS', 'GOOGLE_ADS', 'TIKTOK')),
  ad_account_id text not null,
  name_keywords text[] not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.ad_campaign_rules enable row level security;
drop policy if exists "ad_rules_read_staff" on public.ad_campaign_rules;
create policy "ad_rules_read_staff" on public.ad_campaign_rules for select to authenticated
using (exists (select 1 from public.user_profiles p where p.user_id = (select auth.uid()) and p.is_active
  and p.role in ('super_admin', 'marketing_manager', 'marketing_staff')));
drop policy if exists "ad_rules_write_super_admin" on public.ad_campaign_rules;
create policy "ad_rules_write_super_admin" on public.ad_campaign_rules for all to authenticated
using (private.is_active_super_admin()) with check (private.is_active_super_admin());
revoke all on public.ad_campaign_rules from anon;
grant select, insert, update, delete on public.ad_campaign_rules to authenticated;

create table if not exists public.ad_sync_runs (
  id uuid primary key default gen_random_uuid(),
  platform text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running',
  rows_upserted int not null default 0,
  message text
);
alter table public.ad_sync_runs enable row level security;
drop policy if exists "ad_sync_runs_read_staff" on public.ad_sync_runs;
create policy "ad_sync_runs_read_staff" on public.ad_sync_runs for select to authenticated
using (exists (select 1 from public.user_profiles p where p.user_id = (select auth.uid()) and p.is_active
  and p.role in ('super_admin', 'marketing_manager', 'marketing_staff')));
revoke all on public.ad_sync_runs from anon;
grant select on public.ad_sync_runs to authenticated;
