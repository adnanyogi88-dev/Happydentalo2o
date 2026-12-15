import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CheckCheck, CircleAlert, Copy, MapPin, Megaphone, MessageCircle, Plus, Search, Send, Settings2, Trash2, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { fmt, useBranches, type Branch } from "../lib/crm";
import "./whatsapp.css";

type Tab = "dashboard" | "inbox" | "settings";
type Conv = { id: string; full_name: string; wa_id: string; lead_code: string; last_message_at: string | null; last_inbound_at: string | null;
  unread_count: number; ad_headline: string | null; ad_id: string | null; channel: string | null; is_prospect: boolean; is_deal: boolean };
type Msg = { id: string; direction: "in" | "out"; body: string | null; msg_type: string; status: string; error: string | null; created_at: string; referral: { headline?: string; source_url?: string } | null; lead_id: string | null };
type WaNumber = { id: string; branch_id: string; phone_number_id: string; waba_id: string | null; display_phone: string; label: string | null; is_active: boolean };

const WEBHOOK_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/wa-webhook`;
const time = (d: string) => new Date(d).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
const dayLabel = (d: string) => {
  const x = new Date(d); const t = new Date();
  if (x.toDateString() === t.toDateString()) return time(d);
  return x.toLocaleDateString("id-ID", { day: "2-digit", month: "short" });
};

export default function WhatsAppPage() {
  const { branches, branchId, setBranchId } = useBranches();
  const [tab, setTab] = useState<Tab>("dashboard");
  const [numbers, setNumbers] = useState<WaNumber[]>([]);
  const loadNumbers = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.from("wa_numbers").select("*").order("created_at");
    setNumbers((data ?? []) as WaNumber[]);
  }, []);
  useEffect(() => { void loadNumbers(); }, [loadNumbers]);
  const branchNumbers = numbers.filter((n) => n.branch_id === branchId && n.is_active);

  return <section className="wa-page">
    <div className="page-heading">
      <div><div className="eyebrow">CRM <span>•</span> WHATSAPP</div><h1>WhatsApp</h1>
        <p>Chat pasien dari WhatsApp Cloud API: setiap kontak baru otomatis jadi lead, lengkap dengan iklan asalnya.</p></div>
      <div className="heading-actions">
        <label className="lp-field"><MapPin size={14}/><select value={branchId} onChange={(e) => setBranchId(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      </div>
    </div>
    <div className="bp-tabs" role="tablist">
      {([["dashboard", "Dashboard"], ["inbox", "Kotak masuk"], ["settings", "Pengaturan"]] as [Tab, string][]).map(([k, l]) =>
        <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{l}</button>)}
    </div>
    {branchNumbers.length === 0 && tab !== "settings" && <div className="bp-note"><CircleAlert size={15}/><span>Cabang ini belum punya nomor WhatsApp yang tersambung. Tambahkan di tab <b>Pengaturan</b>.</span></div>}
    {tab === "dashboard" && <WaDashboard branchId={branchId}/>}
    {tab === "inbox" && <Inbox branchId={branchId}/>}
    {tab === "settings" && <WaSettings branches={branches} numbers={numbers} onChange={() => void loadNumbers()}/>}
  </section>;
}

/* ---------------- Dashboard ---------------- */
function WaDashboard({ branchId }: { branchId: string }) {
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState<{ day: string; inbound: number; outbound: number; contacts: number; contacts_from_ads: number }[]>([]);
  const [newLeads, setNewLeads] = useState<{ ad_headline: string | null; ad_id: string | null; is_prospect: boolean; is_deal: boolean; revenue: number | null }[]>([]);
  const [waiting, setWaiting] = useState(0);
  const [response, setResponse] = useState<number | null>(null);

  useEffect(() => {
    if (!supabase || !branchId) return;
    const since = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
    void (async () => {
      const [s, l, w, m] = await Promise.all([
        supabase!.from("wa_daily_stats").select("*").eq("branch_id", branchId).gte("day", since).order("day"),
        supabase!.from("leads").select("ad_headline, ad_id, is_prospect, is_deal, revenue").eq("branch_id", branchId).eq("import_batch", "whatsapp").gte("chat_date", since),
        supabase!.from("leads").select("id", { count: "exact", head: true }).eq("branch_id", branchId).gt("unread_count", 0),
        supabase!.from("wa_messages").select("lead_id, direction, created_at").eq("branch_id", branchId).gte("created_at", since).order("created_at").limit(5000),
      ]);
      setStats((s.data ?? []) as typeof stats);
      setNewLeads((l.data ?? []) as typeof newLeads);
      setWaiting(w.count ?? 0);
      // First response time: first outbound after each lead's first inbound.
      const firstIn = new Map<string, number>(); const gaps: number[] = [];
      for (const x of (m.data ?? []) as { lead_id: string; direction: string; created_at: string }[]) {
        const t = new Date(x.created_at).getTime();
        if (x.direction === "in" && !firstIn.has(x.lead_id)) firstIn.set(x.lead_id, t);
        else if (x.direction === "out" && firstIn.has(x.lead_id) && firstIn.get(x.lead_id)! > 0) { gaps.push(t - firstIn.get(x.lead_id)!); firstIn.set(x.lead_id, -1); }
      }
      setResponse(gaps.length ? gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] / 60000 : null);
    })();
  }, [branchId, days]);

  const tot = stats.reduce((t, s) => ({ inbound: t.inbound + Number(s.inbound), outbound: t.outbound + Number(s.outbound) }), { inbound: 0, outbound: 0 });
  const fromAds = newLeads.filter((l) => l.ad_id).length;
  const byAd = useMemo(() => {
    const m = new Map<string, { name: string; leads: number; prospects: number; deals: number; revenue: number }>();
    for (const l of newLeads) {
      const k = l.ad_id ?? "organik";
      const r = m.get(k) ?? { name: l.ad_id ? (l.ad_headline || `Iklan ${l.ad_id}`) : "Bukan dari iklan (organik)", leads: 0, prospects: 0, deals: 0, revenue: 0 };
      r.leads++; if (l.is_prospect) r.prospects++; if (l.is_prospect && l.is_deal) { r.deals++; r.revenue += Number(l.revenue ?? 0); }
      m.set(k, r);
    }
    return [...m.values()].sort((a, b) => b.leads - a.leads);
  }, [newLeads]);
  const maxDay = Math.max(1, ...stats.map((s) => Number(s.contacts)));

  return <>
    <div className="wa-row"><label className="lp-field"><select value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={7}>7 hari terakhir</option><option value={30}>30 hari terakhir</option><option value={90}>90 hari terakhir</option></select></label></div>
    <section className="op-kpis">
      <Kpi icon={<MessageCircle size={17}/>} label="Kontak baru (lead)" value={fmt(newLeads.length)} sub={`${fmt(fromAds)} dari iklan · ${newLeads.length ? Math.round((fromAds / newLeads.length) * 100) : 0}%`}/>
      <Kpi icon={<Megaphone size={17}/>} label="Pesan masuk" value={fmt(tot.inbound)} sub={`${fmt(tot.outbound)} pesan dibalas/dikirim`}/>
      <Kpi icon={<CheckCheck size={17}/>} label="Median waktu balas pertama" value={response === null ? "—" : response < 60 ? `${Math.round(response)} mnt` : `${(response / 60).toFixed(1)} jam`} sub="dari CRM (balasan via HP tidak terhitung)"/>
      <Kpi icon={<CircleAlert size={17}/>} label="Menunggu dibalas" value={fmt(waiting)} sub="chat dengan pesan belum dibaca"/>
    </section>
    <div className="panel wa-chart"><div className="panel-heading"><div><h2>Kontak per hari</h2><p>Biru: dari iklan · abu: organik</p></div></div>
      {stats.length === 0 ? <div className="empty-state">Belum ada chat yang tercatat. Data muncul setelah webhook WhatsApp tersambung.</div> :
        <div className="wa-bars">{stats.map((s) => <div key={s.day} className="wa-bar" title={`${s.day}: ${s.contacts} kontak (${s.contacts_from_ads} dari iklan)`}>
          <span className="wa-bar-org" style={{ height: `${(Number(s.contacts) / maxDay) * 100}%` }}><span className="wa-bar-ads" style={{ height: `${Number(s.contacts) ? (Number(s.contacts_from_ads) / Number(s.contacts)) * 100 : 0}%` }}/></span>
          <small>{s.day.slice(8)}</small></div>)}</div>}
    </div>
    <div className="panel lp-panel"><div className="panel-heading wa-ph"><div><h2>Lead per iklan</h2><p>Dari Click-to-WhatsApp: Meta mengirim ID & judul iklan bersama pesan pertama.</p></div></div>
      <div className="table-wrap"><table className="lp-table"><thead><tr><th>IKLAN</th><th className="num">LEAD</th><th className="num">PROSPEK</th><th className="num">DEAL</th><th className="num">REVENUE</th></tr></thead><tbody>
        {byAd.length === 0 ? <tr><td colSpan={5} className="empty-state">Belum ada data.</td></tr> : byAd.map((a) => <tr key={a.name}><td className="lp-treat wa-adname">{a.name}</td><td className="num">{fmt(a.leads)}</td><td className="num">{fmt(a.prospects)}</td><td className="num">{fmt(a.deals)}</td><td className="num">{a.revenue ? `Rp ${fmt(a.revenue)}` : "—"}</td></tr>)}
      </tbody></table></div></div>
  </>;
}

/* ---------------- Inbox ---------------- */
function Inbox({ branchId }: { branchId: string }) {
  const [convs, setConvs] = useState<Conv[]>([]);
  const [active, setActive] = useState<Conv | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "ads">("all");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [tpl, setTpl] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const loadConvs = useCallback(async () => {
    if (!supabase || !branchId) return;
    let query = supabase.from("leads").select("id, full_name, wa_id, lead_code, last_message_at, last_inbound_at, unread_count, ad_headline, ad_id, channel, is_prospect, is_deal")
      .eq("branch_id", branchId).not("wa_id", "is", null).order("last_message_at", { ascending: false, nullsFirst: false }).limit(200);
    if (filter === "unread") query = query.gt("unread_count", 0);
    if (filter === "ads") query = query.not("ad_id", "is", null);
    const s = q.trim().replace(/[%,()]/g, "");
    if (s) query = query.or(`full_name.ilike.%${s}%,wa_id.ilike.%${s.replace(/^0/, "62")}%`);
    const { data } = await query;
    setConvs((data ?? []) as Conv[]);
  }, [branchId, filter, q]);
  useEffect(() => { const t = setTimeout(() => void loadConvs(), q ? 300 : 0); return () => clearTimeout(t); }, [loadConvs, q]);

  const loadMsgs = useCallback(async (lead: Conv) => {
    if (!supabase) return;
    const { data } = await supabase.from("wa_messages").select("id, direction, body, msg_type, status, error, created_at, referral, lead_id").eq("lead_id", lead.id).order("created_at").limit(500);
    setMsgs((data ?? []) as Msg[]);
    if (lead.unread_count) { await supabase.from("leads").update({ unread_count: 0 }).eq("id", lead.id); void loadConvs(); }
  }, [loadConvs]);

  // Realtime: new messages and status updates.
  useEffect(() => {
    if (!supabase || !branchId) return;
    const ch = supabase.channel(`wa-${branchId}`).on("postgres_changes", { event: "*", schema: "public", table: "wa_messages", filter: `branch_id=eq.${branchId}` }, (p) => {
      const m = p.new as Msg;
      setMsgs((cur) => (active && m.lead_id === active.id ? (cur.some((x) => x.id === m.id) ? cur.map((x) => x.id === m.id ? m : x) : [...cur, m]) : cur));
      void loadConvs();
    }).subscribe();
    return () => { void supabase!.removeChannel(ch); };
  }, [branchId, active, loadConvs]);

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [msgs]);

  const inWindow = active?.last_inbound_at ? Date.now() - new Date(active.last_inbound_at).getTime() < 24 * 3600_000 : false;

  async function send(payload: Record<string, unknown>) {
    if (!supabase || !active) return;
    setSending(true); setError("");
    const { error: e } = await supabase.functions.invoke("wa-send", { body: { lead_id: active.id, ...payload } });
    if (e) {
      let msg = e.message;
      try { const b = await (e as { context?: Response }).context?.json(); if (b?.error) msg = b.error; } catch { /* keep */ }
      setError(msg);
    } else { setText(""); setTpl(false); void loadMsgs(active); }
    setSending(false);
  }

  return <div className="panel wa-inbox">
    <aside className="wa-list">
      <div className="wa-list-head">
        <label className="search-box"><Search size={15}/><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari nama / nomor"/></label>
        <div className="wa-chips">{([["all", "Semua"], ["unread", "Belum dibaca"], ["ads", "Dari iklan"]] as const).map(([k, l]) => <button key={k} className={filter === k ? "active" : ""} onClick={() => setFilter(k)}>{l}</button>)}</div>
      </div>
      <div className="wa-convs">
        {convs.length === 0 ? <div className="empty-state">Belum ada percakapan.</div> : convs.map((c) => <button key={c.id} className={`wa-conv ${active?.id === c.id ? "active" : ""}`} onClick={() => { setActive(c); void loadMsgs(c); }}>
          <div className="wa-avatar">{c.full_name.slice(0, 1).toUpperCase()}</div>
          <div className="wa-conv-main"><div className="wa-conv-top"><b>{c.full_name}</b><small>{c.last_message_at ? dayLabel(c.last_message_at) : ""}</small></div>
            <div className="wa-conv-sub"><span>+{c.wa_id}</span>{c.ad_id && <em>Iklan</em>}{c.unread_count > 0 && <i>{c.unread_count}</i>}</div></div>
        </button>)}
      </div>
    </aside>
    <div className="wa-thread">
      {!active ? <div className="wa-empty"><MessageCircle size={30}/><p>Pilih percakapan di sebelah kiri.</p></div> : <>
        <header className="wa-thread-head"><div><b>{active.full_name}</b><small>+{active.wa_id} · {active.lead_code}</small></div>
          {active.ad_headline && <span className="wa-adtag"><Megaphone size={13}/> {active.ad_headline}</span>}</header>
        <div className="wa-msgs">
          {msgs.map((m) => <div key={m.id} className={`wa-msg ${m.direction}`}>
            {m.referral && <div className="wa-ref"><Megaphone size={12}/> Dari iklan: {m.referral.headline ?? m.referral.source_url ?? "Click-to-WhatsApp"}</div>}
            <p>{m.body}</p>
            <small>{time(m.created_at)}{m.direction === "out" && <> · {m.status === "read" ? "dibaca" : m.status === "delivered" ? "terkirim" : m.status === "failed" ? `gagal${m.error ? `: ${m.error}` : ""}` : "dikirim"}</>}</small>
          </div>)}
          <div ref={endRef}/>
        </div>
        {error && <div className="branch-error wa-err"><CircleAlert size={15}/><span>{error}</span></div>}
        {inWindow && !tpl ? <form className="wa-compose" onSubmit={(e: FormEvent) => { e.preventDefault(); if (text.trim()) void send({ text }); }}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Tulis balasan…" rows={2}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (text.trim()) void send({ text }); } }}/>
          <button type="button" className="button button-light" onClick={() => setTpl(true)}>Template</button>
          <button className="button button-primary" disabled={sending || !text.trim()}><Send size={15}/> Kirim</button>
        </form> : <TemplateForm sending={sending} outside={!inWindow} onCancel={inWindow ? () => setTpl(false) : undefined} onSend={(t) => void send({ template: t })}/>}
      </>}
    </div>
  </div>;
}

function TemplateForm({ sending, outside, onSend, onCancel }: { sending: boolean; outside: boolean; onSend: (t: { name: string; language: string; variables: string[] }) => void; onCancel?: () => void }) {
  const [name, setName] = useState(""); const [lang, setLang] = useState("id"); const [vars, setVars] = useState("");
  return <form className="wa-compose wa-tpl" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSend({ name: name.trim(), language: lang, variables: vars.split("|").map((v) => v.trim()).filter(Boolean) }); }}>
    {outside && <p className="wa-hint">Sudah lewat 24 jam sejak pesan terakhir pasien, jadi hanya template yang disetujui Meta yang bisa dikirim.</p>}
    <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nama template, mis. pengingat_booking"/>
    <select value={lang} onChange={(e) => setLang(e.target.value)}><option value="id">id</option><option value="en">en</option><option value="en_US">en_US</option></select>
    <input value={vars} onChange={(e) => setVars(e.target.value)} placeholder="Isi variabel, pisahkan dengan | (opsional)"/>
    {onCancel && <button type="button" className="button button-light" onClick={onCancel}>Batal</button>}
    <button className="button button-primary" disabled={sending || !name.trim()}><Send size={15}/> Kirim template</button>
  </form>;
}

/* ---------------- Settings ---------------- */
function WaSettings({ branches, numbers, onChange }: { branches: Branch[]; numbers: WaNumber[]; onChange: () => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [copied, setCopied] = useState("");
  useEffect(() => { if (supabase) void supabase.rpc("wa_webhook_settings").then(({ data, error: e }) => { if (e) setError(e.message); else setToken((data as { verify_token: string }).verify_token); }); }, []);
  const copy = (v: string, k: string) => { void navigator.clipboard.writeText(v); setCopied(k); setTimeout(() => setCopied(""), 1500); };

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (!supabase) return;
    const f = new FormData(e.currentTarget);
    const { error: err } = await supabase.from("wa_numbers").insert({
      branch_id: String(f.get("branch")), phone_number_id: String(f.get("pnid")).trim(), waba_id: String(f.get("waba") || "").trim() || null,
      display_phone: String(f.get("phone")).trim(), label: String(f.get("label") || "").trim() || null,
    });
    if (err) setError(err.message); else { setAdding(false); onChange(); }
  }
  async function remove(n: WaNumber) {
    if (!supabase || !window.confirm(`Nonaktifkan nomor ${n.display_phone}? Pesan baru ke nomor ini tidak akan dicatat lagi.`)) return;
    const { error: err } = await supabase.from("wa_numbers").update({ is_active: false }).eq("id", n.id);
    if (err) setError(err.message); else onChange();
  }

  return <>
    {error && <div className="branch-error"><CircleAlert size={16}/><span>{error}</span></div>}
    <div className="panel wa-settings">
      <div className="panel-heading"><div><h2><Settings2 size={17}/> Webhook Meta</h2><p>Tempel dua nilai ini di Meta Developer → aplikasi Anda → WhatsApp → Configuration → Webhook, lalu subscribe field <b>messages</b>.</p></div></div>
      <div className="wa-kv"><span>Callback URL</span><code>{WEBHOOK_URL}</code><button className="icon-button" onClick={() => copy(WEBHOOK_URL, "url")}>{copied === "url" ? <CheckCheck size={15}/> : <Copy size={15}/>}</button></div>
      <div className="wa-kv"><span>Verify token</span><code>{token ?? "hanya untuk Super Admin"}</code>{token && <button className="icon-button" onClick={() => copy(token, "tok")}>{copied === "tok" ? <CheckCheck size={15}/> : <Copy size={15}/>}</button>}</div>
      <p className="wa-hint">Secret yang wajib diisi di Supabase → Edge Functions → Secrets: <code>WA_APP_SECRET</code> (App Secret aplikasi Meta, untuk memverifikasi webhook) dan <code>WA_ACCESS_TOKEN</code> (token System User dengan izin whatsapp_business_messaging, untuk mengirim balasan).</p>
    </div>
    <div className="panel lp-panel">
      <div className="panel-heading wa-ph"><div><h2>Nomor WhatsApp per cabang</h2><p>Pesan ke nomor ini masuk sebagai lead cabang yang dipilih.</p></div>
        <button className="button button-primary" onClick={() => setAdding(true)}><Plus size={15}/> Tambah nomor</button></div>
      <div className="table-wrap"><table className="lp-table"><thead><tr><th>NOMOR</th><th>CABANG</th><th>PHONE NUMBER ID</th><th>WABA ID</th><th>STATUS</th><th/></tr></thead><tbody>
        {numbers.length === 0 ? <tr><td colSpan={6} className="empty-state">Belum ada nomor tersambung.</td></tr> : numbers.map((n) => <tr key={n.id}>
          <td><b>{n.display_phone}</b>{n.label && <small className="wa-sub"> {n.label}</small>}</td>
          <td>{branches.find((b) => b.id === n.branch_id)?.name ?? "—"}</td><td><code>{n.phone_number_id}</code></td><td><code>{n.waba_id ?? "—"}</code></td>
          <td><span className={`status-pill ${n.is_active ? "status-converted" : "status-lost"}`}>{n.is_active ? "Aktif" : "Nonaktif"}</span></td>
          <td className="lp-actions">{n.is_active && <button className="icon-button" title="Nonaktifkan" onClick={() => void remove(n)}><Trash2 size={15}/></button>}</td>
        </tr>)}
      </tbody></table></div>
    </div>
    {adding && <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setAdding(false); }}>
      <form className="modal" onSubmit={add}>
        <div className="modal-head"><div><h2>Tambah nomor WhatsApp</h2><p>Nilai ada di Meta Developer → WhatsApp → API Setup.</p></div><button type="button" className="icon-button" onClick={() => setAdding(false)} aria-label="Tutup"><X size={18}/></button></div>
        <label>Cabang<select name="branch" required>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>Nomor tampilan<input name="phone" required placeholder="+62 812-xxxx-xxxx"/></label>
        <label>Phone number ID<input name="pnid" required inputMode="numeric" placeholder="1234567890xxxxx"/></label>
        <label>WhatsApp Business Account ID (opsional)<input name="waba" inputMode="numeric"/></label>
        <label>Label (opsional)<input name="label" placeholder="CS Botani"/></label>
        <div className="modal-actions"><button type="button" className="button button-light" onClick={() => setAdding(false)}>Batal</button><button className="button button-primary">Simpan</button></div>
      </form></div>}
  </>;
}

function Kpi({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) {
  return <div className="stat-card op-kpi"><div className="stat-top"><span>{label}</span><div className="stat-icon blue">{icon}</div></div><div className="stat-value">{value}</div><div className="stat-bottom"><small>{sub}</small></div></div>;
}
