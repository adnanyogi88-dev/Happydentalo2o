// Pulls daily Meta Ads campaign insights for every active rule in ad_campaign_rules
// and upserts them into ad_daily_metrics. Runs daily from pg_cron, or on demand
// by an active Super Admin / marketing user ("Sinkron sekarang" in the app).
//
// Secret: META_ACCESS_TOKEN (system-user token with ads_read).
// The scheduler authenticates with a random secret stored in Supabase Vault ("ad_sync_cron_secret").
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const GRAPH = "https://graph.facebook.com/v21.0";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Insight = {
  campaign_id: string; campaign_name: string; date_start: string;
  impressions?: string; reach?: string; clicks?: string; inline_link_clicks?: string; spend?: string;
  actions?: { action_type: string; value: string }[];
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  const secret = (secretKeys ? JSON.parse(secretKeys).default : null) ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publishableKeys = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  const publishable = (publishableKeys ? JSON.parse(publishableKeys).default : null) ?? Deno.env.get("SUPABASE_ANON_KEY");
  const token = Deno.env.get("META_ACCESS_TOKEN");
  if (!url || !secret || !publishable) return json({ error: "Konfigurasi Supabase belum lengkap." }, 500);

  // Caller must be the scheduler (shared secret) or an active marketing/admin user.
  const db = createClient(url, secret, { auth: { persistSession: false } });
  const sent = req.headers.get("x-cron-secret");
  let isCron = false;
  if (sent) {
    const { data } = await db.rpc("check_ad_sync_secret", { p_secret: sent });
    isCron = data === true;
  }
  if (!isCron) {
    const auth = req.headers.get("Authorization");
    if (!auth) return json({ error: "Unauthorized" }, 401);
    const caller = createClient(url, publishable, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: u } = await caller.auth.getUser();
    if (!u.user) return json({ error: "Sesi tidak valid." }, 401);
    const { data: p } = await caller.from("user_profiles").select("role,is_active").eq("user_id", u.user.id).maybeSingle();
    if (!p?.is_active || !["super_admin", "marketing_manager", "marketing_staff"].includes(p.role)) {
      return json({ error: "Tidak diizinkan." }, 403);
    }
  }

  let days = 7;
  try { const b = await req.json(); if (b?.days) days = Math.min(Math.max(Number(b.days), 1), 90); } catch { /* default */ }
  const today = new Date();
  const since = new Date(today.getTime() - (days - 1) * 86400000).toISOString().slice(0, 10);
  const until = today.toISOString().slice(0, 10);

  const { data: run } = await db.from("ad_sync_runs").insert({ platform: "META_ADS" }).select("id").single();
  if (!token) {
    const message = "META_ACCESS_TOKEN belum diisi di Edge Function secrets.";
    if (run) await db.from("ad_sync_runs").update({ finished_at: new Date().toISOString(), status: "failed", message }).eq("id", run.id);
    return json({ error: message }, 500);
  }
  const { data: rules, error: rulesErr } = await db.from("ad_campaign_rules")
    .select("branch_id, ad_account_id, name_keywords").eq("platform", "META_ADS").eq("is_active", true);
  if (rulesErr) return json({ error: rulesErr.message }, 500);

  let upserted = 0;
  const problems: string[] = [];
  const byAccount = new Map<string, { branch_id: string; keywords: string[] }[]>();
  for (const r of rules ?? []) {
    const list = byAccount.get(r.ad_account_id) ?? [];
    list.push({ branch_id: r.branch_id, keywords: (r.name_keywords as string[]).map((k) => k.toUpperCase()) });
    byAccount.set(r.ad_account_id, list);
  }

  for (const [account, accountRules] of byAccount) {
    const rows: Record<string, unknown>[] = [];
    let next: string | null = `${GRAPH}/act_${account}/insights?` + new URLSearchParams({
      level: "campaign", time_increment: "1", limit: "500",
      time_range: JSON.stringify({ since, until }),
      fields: "campaign_id,campaign_name,impressions,reach,clicks,inline_link_clicks,spend,actions",
      access_token: token,
    });
    while (next) {
      const res = await fetch(next);
      const body = await res.json();
      if (!res.ok) { problems.push(`act_${account}: ${body?.error?.message ?? res.status}`); break; }
      for (const i of (body.data ?? []) as Insight[]) {
        const name = i.campaign_name.toUpperCase();
        const rule = accountRules.find((r) => r.keywords.some((k) => name.includes(k)));
        if (!rule) continue;
        const conv = i.actions?.find((a) => a.action_type === "onsite_conversion.messaging_conversation_started_7d");
        rows.push({
          branch_id: rule.branch_id, platform: "META_ADS", ad_account_id: account,
          campaign_id: i.campaign_id, campaign_name: i.campaign_name, metric_date: i.date_start,
          impressions: Number(i.impressions ?? 0), reach: Number(i.reach ?? 0), clicks: Number(i.clicks ?? 0),
          link_clicks: Number(i.inline_link_clicks ?? 0), spend: Number(i.spend ?? 0),
          conversations: Number(conv?.value ?? 0), synced_at: new Date().toISOString(),
        });
      }
      next = body.paging?.next ?? null;
    }
    if (rows.length) {
      const { error } = await db.from("ad_daily_metrics").upsert(rows, { onConflict: "platform,campaign_id,metric_date" });
      if (error) problems.push(`act_${account}: ${error.message}`); else upserted += rows.length;
    }
  }

  const status = problems.length ? (upserted ? "partial" : "failed") : "success";
  if (run) await db.from("ad_sync_runs").update({
    finished_at: new Date().toISOString(), status, rows_upserted: upserted,
    message: problems.join(" | ") || `${since} s/d ${until}`,
  }).eq("id", run.id);

  return json({ status, upserted, since, until, problems }, problems.length && !upserted ? 502 : 200);
});
