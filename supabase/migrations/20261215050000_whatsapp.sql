-- WhatsApp Cloud API: numbers per branch, message log, ad attribution on leads.

create table if not exists public.wa_numbers (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  phone_number_id text not null unique,          -- Meta "Phone number ID"
  waba_id text,                                  -- WhatsApp Business Account ID
  display_phone text not null,
  label text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.leads
  add column if not exists wa_id text,                 -- customer's WhatsApp ID (phone, digits only)
  add column if not exists wa_number_id uuid references public.wa_numbers(id),
  add column if not exists ad_id text,
  add column if not exists ad_headline text,
  add column if not exists ad_source_url text,
  add column if not exists ctwa_clid text,
  add column if not exists last_message_at timestamptz,
  add column if not exists last_inbound_at timestamptz,
  add column if not exists unread_count integer not null default 0;

create unique index if not exists leads_wa_contact_uidx
  on public.leads(wa_number_id, wa_id) where wa_number_id is not null and wa_id is not null;
create index if not exists leads_last_message_idx on public.leads(branch_id, last_message_at desc);

create table if not exists public.wa_messages (
  id uuid primary key default gen_random_uuid(),
  wamid text unique,
  wa_number_id uuid not null references public.wa_numbers(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  lead_id uuid references public.leads(id) on delete set null,
  direction text not null check (direction in ('in', 'out')),
  msg_type text not null default 'text',
  body text,
  media_id text,
  template_name text,
  status text not null default 'received',  -- received | sent | delivered | read | failed
  error text,
  referral jsonb,
  sent_by uuid references public.user_profiles(user_id),
  created_at timestamptz not null default now()
);
create index if not exists wa_messages_lead_idx on public.wa_messages(lead_id, created_at);
create index if not exists wa_messages_branch_idx on public.wa_messages(branch_id, created_at desc);

alter table public.wa_numbers enable row level security;
alter table public.wa_messages enable row level security;

drop policy if exists "wa_numbers_read_scope" on public.wa_numbers;
create policy "wa_numbers_read_scope" on public.wa_numbers for select to authenticated
using (private.can_manage_branch(branch_id) or exists (select 1 from public.user_profiles p
  where p.user_id = (select auth.uid()) and p.is_active and p.role in ('finance', 'management')));
drop policy if exists "wa_numbers_write_super_admin" on public.wa_numbers;
create policy "wa_numbers_write_super_admin" on public.wa_numbers for all to authenticated
using (private.is_active_super_admin()) with check (private.is_active_super_admin());

drop policy if exists "wa_messages_read_scope" on public.wa_messages;
create policy "wa_messages_read_scope" on public.wa_messages for select to authenticated
using (private.can_manage_branch(branch_id) or exists (select 1 from public.user_profiles p
  where p.user_id = (select auth.uid()) and p.is_active and p.role in ('finance', 'management')));

revoke all on public.wa_numbers, public.wa_messages from anon;
grant select, insert, update, delete on public.wa_numbers to authenticated;
grant select on public.wa_messages to authenticated;
-- messages are written only by Edge Functions (service role)

-- Marking a chat as read.
grant update (unread_count) on public.leads to authenticated;

-- Realtime for the inbox.
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'wa_messages') then
    alter publication supabase_realtime add table public.wa_messages;
  end if;
end $$;

-- Daily WhatsApp stats per branch for the dashboard.
create or replace view public.wa_daily_stats with (security_invoker = true) as
select
  m.branch_id,
  (m.created_at at time zone 'Asia/Jakarta')::date as day,
  count(*) filter (where m.direction = 'in') as inbound,
  count(*) filter (where m.direction = 'out') as outbound,
  count(distinct m.lead_id) filter (where m.direction = 'in') as contacts,
  count(distinct m.lead_id) filter (where m.direction = 'in' and m.referral is not null) as contacts_from_ads
from public.wa_messages m
group by 1, 2;
revoke all on public.wa_daily_stats from anon;
grant select on public.wa_daily_stats to authenticated;

-- Webhook verify token kept in Vault; only the service role can read it.
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'wa_verify_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(16), 'hex'), 'wa_verify_token');
  end if;
end $$;

create or replace function public.wa_verify_token()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'wa_verify_token';
$$;
revoke all on function public.wa_verify_token() from public, anon, authenticated;
grant execute on function public.wa_verify_token() to service_role;

-- Super Admin can read the verify token to paste into Meta's webhook settings.
create or replace function public.wa_webhook_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_active_super_admin() then raise exception 'Hanya Super Admin.'; end if;
  return jsonb_build_object('verify_token', (select decrypted_secret from vault.decrypted_secrets where name = 'wa_verify_token'));
end $$;
revoke all on function public.wa_webhook_settings() from public, anon;
grant execute on function public.wa_webhook_settings() to authenticated;

-- API-visible wrapper so Edge Functions can check branch access for the calling user.
create or replace function public.can_manage_branch_public(p_branch uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.can_manage_branch(p_branch);
$$;
revoke all on function public.can_manage_branch_public(uuid) from public, anon;
grant execute on function public.can_manage_branch_public(uuid) to authenticated;
