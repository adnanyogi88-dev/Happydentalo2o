-- Google Sheet → CRM sync. An Apps Script inside each branch's recap sheet posts the
-- month tabs to the sheet-webhook Edge Function every few minutes; only months whose
-- content changed are re-imported.

-- 1) Shared import logic without the per-user check, so the service role can use it.
create or replace function private.import_recap_core(p_branch uuid, p_rows jsonb, p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_months date[];
  v_deleted int := 0;
  v_inserted int := 0;
  v_kept int := 0;
begin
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
revoke all on function private.import_recap_core(uuid, jsonb, text) from public, anon, authenticated;

create or replace function public.import_branch_recap(p_branch uuid, p_rows jsonb, p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_manage_branch(p_branch) then
    raise exception 'Anda tidak memiliki akses untuk mengimpor data cabang ini.';
  end if;
  return private.import_recap_core(p_branch, p_rows, p_source);
end $$;
revoke all on function public.import_branch_recap(uuid, jsonb, text) from public, anon;
grant execute on function public.import_branch_recap(uuid, jsonb, text) to authenticated;

-- 2) One row per connected sheet. The sheet holds a random token; only its hash is stored.
create table if not exists public.sheet_sources (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  label text not null,
  spreadsheet_id text,
  token_hash text not null unique,
  is_active boolean not null default true,
  month_hashes jsonb not null default '{}'::jsonb,
  last_received_at timestamptz,
  last_changed_at timestamptz,
  last_result jsonb,
  created_at timestamptz not null default now()
);
alter table public.sheet_sources enable row level security;
drop policy if exists "sheet_sources_read_by_scope" on public.sheet_sources;
create policy "sheet_sources_read_by_scope" on public.sheet_sources
for select to authenticated using (private.can_manage_branch(branch_id));
grant select (id, branch_id, label, spreadsheet_id, is_active, last_received_at, last_changed_at, last_result, created_at)
  on public.sheet_sources to authenticated;
grant select, insert, update, delete on public.sheet_sources to service_role;

-- 3) Called by the sheet-webhook function (service role only).
-- p_months: [{ "month": "2026-12-01", "hash": "...", "rows": [...] }, ...] — every month tab in the sheet.
create or replace function public.ingest_sheet_recap(p_token text, p_months jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_src public.sheet_sources;
  m jsonb;
  v_changed jsonb := '[]'::jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_hashes jsonb;
  v_result jsonb := null;
  v_cleared int := 0;
  n int;
begin
  select * into v_src from public.sheet_sources
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and is_active;
  if v_src.id is null then raise exception 'Token sheet tidak dikenal atau nonaktif.'; end if;

  v_hashes := v_src.month_hashes;
  for m in select * from jsonb_array_elements(p_months) loop
    if v_hashes->>(m->>'month') is distinct from m->>'hash' then
      v_changed := v_changed || to_jsonb(m->>'month');
      if jsonb_array_length(m->'rows') = 0 then
        -- Month emptied in the sheet: remove its imported leads (those without follow-up data).
        delete from public.leads l
        where l.branch_id = v_src.branch_id and l.import_batch like 'excel:%'
          and date_trunc('month', l.chat_date)::date = (m->>'month')::date
          and not exists (select 1 from public.appointments a where a.lead_id = l.id)
          and not exists (select 1 from public.visits v where v.lead_id = l.id)
          and not exists (select 1 from public.transactions t where t.lead_id = l.id)
          and not exists (select 1 from public.lead_events e where e.lead_id = l.id);
        get diagnostics n = row_count; v_cleared := v_cleared + n;
      else
        v_rows := v_rows || (m->'rows');
      end if;
      v_hashes := jsonb_set(v_hashes, array[m->>'month'], to_jsonb(m->>'hash'));
    end if;
  end loop;

  if jsonb_array_length(v_rows) > 0 then
    v_result := private.import_recap_core(v_src.branch_id, v_rows, 'gsheet:' || v_src.label);
  end if;
  v_result := coalesce(v_result, '{}'::jsonb) || jsonb_build_object('changed_months', v_changed, 'cleared', v_cleared);

  update public.sheet_sources set
    month_hashes = v_hashes,
    last_received_at = now(),
    last_changed_at = case when jsonb_array_length(v_changed) > 0 then now() else last_changed_at end,
    last_result = v_result
  where id = v_src.id;
  return v_result;
end $$;
revoke all on function public.ingest_sheet_recap(text, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_sheet_recap(text, jsonb) to service_role;
