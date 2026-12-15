// Sends a WhatsApp message from the CRM inbox.
// Body: { lead_id, text } for a free-form reply inside the 24-hour window,
//    or { lead_id, template: { name, language, variables?: string[] } } outside it.
// Caller must be an active user allowed to manage the lead's branch.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const GRAPH = "https://graph.facebook.com/v21.0";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const sk = Deno.env.get("SUPABASE_SECRET_KEYS"); const pk = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  const secret = (sk ? JSON.parse(sk).default : null) ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publishable = (pk ? JSON.parse(pk).default : null) ?? Deno.env.get("SUPABASE_ANON_KEY");
  const token = Deno.env.get("WA_ACCESS_TOKEN");
  if (!token) return json({ error: "WA_ACCESS_TOKEN belum diisi di Edge Function secrets." }, 500);

  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "Unauthorized" }, 401);
  const caller = createClient(url, publishable!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: u } = await caller.auth.getUser();
  if (!u.user) return json({ error: "Sesi tidak valid." }, 401);

  let body: { lead_id?: string; text?: string; template?: { name: string; language?: string; variables?: string[] } };
  try { body = await req.json(); } catch { return json({ error: "Format request tidak valid." }, 400); }
  if (!body.lead_id) return json({ error: "lead_id wajib." }, 400);

  // RLS on the caller's client decides whether this user may see (and so reply to) the lead.
  const { data: lead } = await caller.from("leads").select("id, branch_id, wa_id, wa_number_id, last_inbound_at").eq("id", body.lead_id).maybeSingle();
  if (!lead?.wa_id || !lead.wa_number_id) return json({ error: "Lead ini belum terhubung ke WhatsApp." }, 404);
  const { data: canManage } = await caller.rpc("can_manage_branch_public", { p_branch: lead.branch_id });
  if (canManage !== true) return json({ error: "Anda tidak memiliki akses ke cabang ini." }, 403);

  const db = createClient(url, secret!, { auth: { persistSession: false } });
  const { data: num } = await db.from("wa_numbers").select("id, phone_number_id").eq("id", lead.wa_number_id).single();

  const inWindow = lead.last_inbound_at && Date.now() - new Date(lead.last_inbound_at).getTime() < 24 * 3600_000;
  let payload: Record<string, unknown>;
  let preview: string;
  if (body.template?.name) {
    payload = { type: "template", template: { name: body.template.name, language: { code: body.template.language ?? "id" },
      ...(body.template.variables?.length ? { components: [{ type: "body", parameters: body.template.variables.map((t) => ({ type: "text", text: t })) }] } : {}) } };
    preview = `[Template] ${body.template.name}${body.template.variables?.length ? ` · ${body.template.variables.join(" · ")}` : ""}`;
  } else {
    const text = (body.text ?? "").trim();
    if (!text) return json({ error: "Pesan kosong." }, 400);
    if (text.length > 4096) return json({ error: "Pesan maksimal 4.096 karakter." }, 400);
    if (!inWindow) return json({ error: "Sudah lewat 24 jam sejak pesan terakhir pasien. Gunakan template yang disetujui Meta." }, 409);
    payload = { type: "text", text: { body: text, preview_url: true } };
    preview = text;
  }

  const res = await fetch(`${GRAPH}/${num!.phone_number_id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: lead.wa_id, ...payload }),
  });
  const out = await res.json();
  if (!res.ok) return json({ error: out?.error?.error_data?.details ?? out?.error?.message ?? "Gagal mengirim pesan." }, 502);

  const now = new Date().toISOString();
  await db.from("wa_messages").insert({
    wamid: out.messages?.[0]?.id ?? null, wa_number_id: num!.id, branch_id: lead.branch_id, lead_id: lead.id,
    direction: "out", msg_type: body.template?.name ? "template" : "text", body: preview,
    template_name: body.template?.name ?? null, status: "sent", sent_by: u.user.id, created_at: now,
  });
  await db.from("leads").update({ last_message_at: now, unread_count: 0 }).eq("id", lead.id);
  return json({ ok: true, wamid: out.messages?.[0]?.id });
});
