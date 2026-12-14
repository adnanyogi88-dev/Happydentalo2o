-- Branch ads performance: WhatsApp leads recap (per branch) + daily ad platform metrics,
-- combined per month in a view the dashboard reads.

-- 1) Lead recap fields that the clinic spreadsheet tracks.
alter table public.leads
  add column if not exists chat_date date,
  add column if not exists channel text,
  add column if not exists is_prospect boolean not null default false,
  add column if not exists is_deal boolean not null default false,
  add column if not exists treatment text,
  add column if not exists revenue numeric(14,2),
  add column if not exists import_batch text;

alter table public.leads
  drop constraint if exists leads_channel_check,
  add constraint leads_channel_check
    check (channel is null or channel in ('META_ADS', 'GOOGLE_ADS', 'LINKTREE', 'TIKTOK', 'OTHER'));

create index if not exists leads_branch_chat_date_idx on public.leads(branch_id, chat_date);

-- 2) Daily ad metrics per campaign, attributed to a branch.
create table if not exists public.ad_daily_metrics (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  platform text not null check (platform in ('META_ADS', 'GOOGLE_ADS', 'TIKTOK')),
  ad_account_id text not null,
  campaign_id text not null,
  campaign_name text not null,
  metric_date date not null,
  impressions bigint not null default 0,
  reach bigint not null default 0,
  clicks bigint not null default 0,
  link_clicks bigint not null default 0,
  spend numeric(14,2) not null default 0,
  conversations integer not null default 0,
  synced_at timestamptz not null default now(),
  unique (platform, campaign_id, metric_date)
);

create index if not exists ad_daily_metrics_branch_date_idx
  on public.ad_daily_metrics(branch_id, metric_date);

alter table public.ad_daily_metrics enable row level security;

drop policy if exists "ad_metrics_read_by_scope" on public.ad_daily_metrics;
create policy "ad_metrics_read_by_scope" on public.ad_daily_metrics
for select to authenticated
using (
  exists (
    select 1 from public.user_profiles p
    where p.user_id = (select auth.uid()) and p.is_active
      and (
        p.role in ('super_admin', 'marketing_manager', 'marketing_staff', 'finance', 'management')
        or (p.role in ('branch_manager', 'branch_admin') and p.branch_id = ad_daily_metrics.branch_id)
      )
  )
);

revoke all on public.ad_daily_metrics from anon;
grant select on public.ad_daily_metrics to authenticated;

-- 3) Monthly performance per branch and channel. security_invoker keeps RLS of the caller.
create or replace view public.branch_monthly_performance
with (security_invoker = true) as
with lead_month as (
  select
    l.branch_id,
    date_trunc('month', l.chat_date)::date as month,
    l.channel,
    count(*) as leads,
    count(*) filter (where l.is_prospect) as prospects,
    count(*) filter (where l.is_prospect and l.is_deal) as deals,
    coalesce(sum(l.revenue), 0) as revenue
  from public.leads l
  where l.chat_date is not null and l.channel is not null
  group by 1, 2, 3
),
ad_month as (
  select
    m.branch_id,
    date_trunc('month', m.metric_date)::date as month,
    m.platform as channel,
    sum(m.impressions) as impressions,
    sum(m.reach) as reach,
    sum(m.clicks) as clicks,
    sum(m.link_clicks) as link_clicks,
    sum(m.spend) as spend,
    sum(m.conversations) as conversations
  from public.ad_daily_metrics m
  group by 1, 2, 3
)
select
  coalesce(l.branch_id, a.branch_id) as branch_id,
  coalesce(l.month, a.month) as month,
  coalesce(l.channel, a.channel) as channel,
  coalesce(l.leads, 0) as leads,
  coalesce(l.prospects, 0) as prospects,
  coalesce(l.deals, 0) as deals,
  coalesce(l.revenue, 0) as revenue,
  a.impressions,
  a.reach,
  a.clicks,
  a.link_clicks,
  a.spend,
  a.conversations
from lead_month l
full join ad_month a
  on a.branch_id = l.branch_id and a.month = l.month and a.channel = l.channel;

revoke all on public.branch_monthly_performance from anon;
grant select on public.branch_monthly_performance to authenticated;
