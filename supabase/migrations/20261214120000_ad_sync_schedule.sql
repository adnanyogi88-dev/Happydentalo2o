-- Daily automatic Meta Ads sync: pg_cron calls the sync-meta-ads Edge Function.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Random shared secret kept in Vault; only the service role can check it.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'ad_sync_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'ad_sync_cron_secret');
  end if;
end $$;

create or replace function public.check_ad_sync_secret(p_secret text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'ad_sync_cron_secret' and decrypted_secret = p_secret);
$$;
revoke all on function public.check_ad_sync_secret(text) from public, anon, authenticated;
grant execute on function public.check_ad_sync_secret(text) to service_role;

-- 06:15 WIB (23:15 UTC) every day, last 7 days (Meta keeps adjusting recent days).
select cron.unschedule('sync-meta-ads-daily') where exists (select 1 from cron.job where jobname = 'sync-meta-ads-daily');
select cron.schedule('sync-meta-ads-daily', '15 23 * * *', $$
  select net.http_post(
    url := 'https://tchwreahywenlzriwpwy.supabase.co/functions/v1/sync-meta-ads',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'ad_sync_cron_secret')),
    body := '{"days":7}'::jsonb,
    timeout_milliseconds := 60000
  );
$$);
