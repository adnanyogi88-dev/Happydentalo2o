// WhatsApp Cloud API webhook.
// GET  → Meta verification (hub.verify_token must match the Vault secret "wa_verify_token").
// POST → incoming messages and delivery statuses. Signature checked with WA_APP_SECRET.
// Every new contact becomes a lead in the branch that owns the receiving number;
// Click-to-WhatsApp ad referrals (ad id, headline, ctwa_clid) are stored on the lead.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
const secret = (keys ? JSON.parse(keys).default : null) ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const db = createClient(url, secret, { auth: { persistSession: false } });

async function validSignature(raw: string, header: string | null) {
  const appSecret = Deno.env.get("WA_APP_SECRET");
  if (!appSecret) return false;
  if (!header?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  const sent = header.slice(7);
  if (sent.length !== hex.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ sent.charCodeAt(i);
  return diff === 0;
}

type Msg = {
  id: string; from: string; timestamp: string; type: string;
  text?: { body: string }; image?: { id: string; caption?: string }; document?: { id: string; caption?: string; filename?: string };
  audio?: { id: string }; video?: { id: string; caption?: string }; sticker?: { id: string };
  button?: { text: string }; interactive?: { button_reply?: { title: string }; list_reply?: { title: string } };
  location?: { latitude: number; longitude: number; name?: string };
  referral?: { source_url?: string; source_id?: string; source_type?: string; headline?: string; body?: string; ctwa_clid?: string };
};

function bodyOf(m: Msg): { body: string | null; media: string | null } {
  switch (m.type) {
    case "text": return { body: m.text?.body ?? null, media: null };
    case "image": return { body: m.image?.caption ?? "[Gambar]", media: m.image?.id ?? null };
    case "video": return { body: m.video?.caption ?? "[Video]", media: m.video?.id ?? null };
    case "document": return { body: m.document?.caption ?? `[Dokumen] ${m.document?.filename ?? ""}`.trim(), media: m.document?.id ?? null };
    case "audio": return { body: "[Pesan suara]", media: m.audio?.id ?? null };
    case "sticker": return { body: "[Stiker]", media: m.sticker?.id ?? null };
    case "button": return { body: m.button?.text ?? null, media: null };
    case "interactive": return { body: m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? null, media: null };
    case "location": return { body: `[Lokasi] ${m.location?.name ?? `${m.location?.latitude},${m.location?.longitude}`}`, media: null };
    default: return { body: `[${m.type}]`, media: null };
  }
}

async function handleValue(value: Record<string, any>) {
  const phoneNumberId = value?.metadata?.phone_number_id;
  if (!phoneNumberId) return;
  const { data: num } = await db.from("wa_numbers").select("id, branch_id").eq("phone_number_id", phoneNumberId).eq("is_active", true).maybeSingle();
  if (!num) { console.warn("Unknown phone_number_id", phoneNumberId); return; }

  const names = new Map<string, string>();
  for (const c of value.contacts ?? []) names.set(c.wa_id, c.profile?.name ?? "");

  for (const m of (value.messages ?? []) as Msg[]) {
    const at = new Date(Number(m.timestamp) * 1000).toISOString();
    const chatDate = new Date(Number(m.timestamp) * 1000 + 7 * 3600_000).toISOString().slice(0, 10); // WIB date
    const ref = m.referral;
    const fromAd = ref?.source_type === "ad";

    // Find or create the lead for this contact on this number.
    let { data: lead } = await db.from("leads").select("id, unread_count, ad_id")
      .eq("wa_number_id", num.id).eq("wa_id", m.from).maybeSingle();
    if (!lead) {
      const { data: created, error } = await db.from("leads").insert({
        full_name: names.get(m.from) || "Tanpa Nama", phone: m.from, wa_id: m.from, wa_number_id: num.id,
        branch_id: num.branch_id, chat_date: chatDate, status: "new",
        channel: fromAd ? "META_ADS" : null,
        ad_id: ref?.source_id ?? null, ad_headline: ref?.headline ?? null, ad_source_url: ref?.source_url ?? null,
        ctwa_clid: ref?.ctwa_clid ?? null, import_batch: "whatsapp",
        first_touch: { source: "whatsapp", referral: ref ?? null },
      }).select("id, unread_count, ad_id").single();
      if (error) { console.error("lead insert", error.message); continue; }
      lead = created;
    } else if (fromAd && !lead.ad_id) {
      await db.from("leads").update({ channel: "META_ADS", ad_id: ref?.source_id, ad_headline: ref?.headline ?? null,
        ad_source_url: ref?.source_url ?? null, ctwa_clid: ref?.ctwa_clid ?? null }).eq("id", lead.id);
    }
    if (ref) await db.from("leads").update({ last_touch: { source: "whatsapp", referral: ref, at } }).eq("id", lead.id);

    const { body, media } = bodyOf(m);
    const { error: msgErr } = await db.from("wa_messages").insert({
      wamid: m.id, wa_number_id: num.id, branch_id: num.branch_id, lead_id: lead.id, direction: "in",
      msg_type: m.type, body, media_id: media, status: "received", referral: ref ?? null, created_at: at,
    });
    if (msgErr && !msgErr.message.includes("duplicate")) console.error("msg insert", msgErr.message);
    if (!msgErr) {
      await db.from("leads").update({ last_message_at: at, last_inbound_at: at, unread_count: (lead.unread_count ?? 0) + 1 }).eq("id", lead.id);
    }
  }

  for (const s of value.statuses ?? []) {
    await db.from("wa_messages").update({
      status: s.status, error: s.errors?.[0]?.title ?? s.errors?.[0]?.message ?? null,
    }).eq("wamid", s.id);
  }
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  if (req.method === "GET") {
    const { data: token } = await db.rpc("wa_verify_token");
    if (u.searchParams.get("hub.mode") === "subscribe" && token && u.searchParams.get("hub.verify_token") === token) {
      return new Response(u.searchParams.get("hub.challenge") ?? "", { status: 200 });
    }
    return new Response("Forbidden", { status: 403 });
  }
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get("x-hub-signature-256")))) {
    return new Response("Invalid signature", { status: 401 });
  }
  try {
    const payload = JSON.parse(raw);
    for (const entry of payload.entry ?? []) for (const change of entry.changes ?? []) {
      if (change.field === "messages") await handleValue(change.value);
    }
  } catch (e) {
    console.error("webhook error", e);
  }
  // Always 200 so Meta does not retry forever; errors are logged.
  return new Response("OK", { status: 200 });
});
