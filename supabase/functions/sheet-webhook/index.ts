// Receives a branch's WhatsApp recap from the Apps Script inside its Google Sheet
// (displayed cell values of every month tab) and imports the months that changed.
//
// Body: { "token": "<sheet token>", "year": 2026, "spreadsheetId": "...",
//         "tabs": { "Januari": [["TANGGAL CHAT", ...], ["2/1/2026", "Nama", ...], ...], ... } }
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MONTHS = ["januari", "februari", "maret", "april", "mei", "juni", "juli", "agustus",
  "september", "oktober", "november", "desember"];
const CHANNELS: Record<string, string> = {
  "META ADS": "META_ADS", META: "META_ADS", "GOOGLE ADS": "GOOGLE_ADS", GOOGLE: "GOOGLE_ADS",
  LINKTREE: "LINKTREE", TIKTOK: "TIKTOK", FACEBOOK: "FACEBOOK",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Row = { date: string; name: string; phone: string | null; channel: string | null;
  prospect: boolean; deal: boolean; treatment: string | null; revenue: number | null };

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const pad = (n: number) => String(n).padStart(2, "0");

function phone(v: string): string | null {
  let d = v.replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("0")) d = "62" + d.slice(1);
  else if (d.startsWith("8")) d = "62" + d;
  return d;
}

// "325.000,00", "Rp3.000.000", "1,250,000", "1250000" → whole rupiah.
function money(v: string): number | null {
  let t = v.replace(/rp/i, "").replace(/\s/g, "");
  if (!t) return null;
  t = t.replace(/[.,]\d{1,2}$/, "");
  const n = Number(t.replace(/[.,]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// d/m/yyyy or d-m-yyyy (Indonesian sheet locale), also yyyy-mm-dd.
function parseDate(v: string): { d: number; m: number } | null {
  let x = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (x) return { d: +x[1], m: +x[2] };
  x = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (x) return { d: +x[3], m: +x[2] };
  return null;
}

async function sha(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function parseTab(values: unknown[][], monthIdx: number, year: number): Row[] {
  const rows: Row[] = [];
  let day: number | null = null;
  for (const raw of values.slice(1)) {
    const [d, name, wa, ch, pr, dl, act, rev] = Array.from({ length: 8 }, (_, i) => s((raw ?? [])[i]));
    const pd = d ? parseDate(d) : null;
    if (pd) day = pd.m === monthIdx + 1 ? pd.d : null;
    if (!name && !wa && !ch) continue;
    const dd = day && day <= 31 ? day : 1;
    const last = new Date(year, monthIdx + 1, 0).getDate();
    const chKey = ch.toUpperCase();
    rows.push({
      date: `${year}-${pad(monthIdx + 1)}-${pad(Math.min(dd, last))}`,
      name,
      phone: phone(wa),
      channel: CHANNELS[chKey] ?? (chKey ? "OTHER" : null),
      prospect: pr.toUpperCase() === "YES",
      deal: dl.toUpperCase() === "YES",
      treatment: act || null,
      revenue: money(rev),
    });
  }
  return rows;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  let body: { token?: string; year?: number; tabs?: Record<string, unknown[][]> };
  try { body = await req.json(); } catch { return json({ error: "Body bukan JSON." }, 400); }
  const token = s(body.token);
  const year = Number(body.year);
  if (token.length < 32 || !body.tabs || !(year > 2000 && year < 2100)) return json({ error: "Data tidak lengkap." }, 400);

  const months: { month: string; hash: string; rows: Row[] }[] = [];
  for (const [title, values] of Object.entries(body.tabs)) {
    const idx = MONTHS.indexOf(title.trim().toLowerCase());
    if (idx < 0 || !Array.isArray(values)) continue;
    const rows = parseTab(values, idx, year);
    months.push({ month: `${year}-${pad(idx + 1)}-01`, hash: await sha(JSON.stringify(rows)), rows });
  }
  if (!months.length) return json({ error: "Tidak ada tab bernama bulan (Januari … Desember)." }, 400);

  const url = Deno.env.get("SUPABASE_URL")!;
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS");
  const secret = (keys ? JSON.parse(keys).default : null) ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const db = createClient(url, secret!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc("ingest_sheet_recap", { p_token: token, p_months: months });
  if (error) return json({ error: error.message }, error.message.includes("Token") ? 401 : 500);
  return json({ ok: true, rows: months.reduce((n, m) => n + m.rows.length, 0), result: data });
});
