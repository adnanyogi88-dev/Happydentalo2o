import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CalendarPlus, ChevronLeft, ChevronRight, CircleAlert, FileUp, MapPin, Pencil, RefreshCw, Search, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { CHANNEL_LABEL, MONTHS, currentUserId, dateId, monthRange, rp, useBranches } from "../lib/crm";
import ImportRecapModal from "./ImportRecapModal";
import "./leads.css";

type Lead = {
  id: string; lead_code: string; full_name: string; phone: string | null; chat_date: string | null;
  channel: string | null; is_prospect: boolean; is_deal: boolean; treatment: string | null;
  revenue: number | null; status: string; branch_id: string | null;
};

const PAGE = 50;
const STATUS: Record<string, { label: string; cls: string }> = {
  new: { label: "Baru", cls: "status-new" }, contacted: { label: "Dihubungi", cls: "status-contacted" },
  follow_up: { label: "Prospek", cls: "status-follow" }, booked: { label: "Booking", cls: "status-booked" },
  no_show: { label: "Tidak hadir", cls: "status-new" }, checked_in: { label: "Hadir", cls: "status-arrived" },
  treatment: { label: "Perawatan", cls: "status-arrived" }, converted: { label: "Deal", cls: "status-converted" },
  lost: { label: "Bukan prospek", cls: "status-lost" }, cancelled: { label: "Batal", cls: "status-lost" },
};

export default function LeadsPage() {
  const { branches, branchId, setBranchId } = useBranches();
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(0); // 0 = all months
  const [channel, setChannel] = useState("");
  const [stage, setStage] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<Lead[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<Lead | null>(null);
  const [booking, setBooking] = useState<Lead | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const load = useCallback(async () => {
    if (!supabase || !branchId) return;
    setLoading(true); setError("");
    let q = supabase.from("leads")
      .select("id, lead_code, full_name, phone, chat_date, channel, is_prospect, is_deal, treatment, revenue, status, branch_id", { count: "exact" })
      .eq("branch_id", branchId);
    if (month) { const r = monthRange(year, month); q = q.gte("chat_date", r.start).lt("chat_date", r.next); }
    else q = q.gte("chat_date", `${year}-01-01`).lt("chat_date", `${year + 1}-01-01`);
    if (channel) q = q.eq("channel", channel);
    if (stage === "prospect") q = q.eq("is_prospect", true).eq("is_deal", false);
    if (stage === "deal") q = q.eq("is_prospect", true).eq("is_deal", true);
    if (stage === "no") q = q.eq("is_prospect", false);
    const s = query.trim().replace(/[%,()]/g, "");
    if (s) q = q.or(`full_name.ilike.%${s}%,phone.ilike.%${s.replace(/^0/, "62")}%,lead_code.ilike.%${s}%,treatment.ilike.%${s}%`);
    const { data, error: e, count: c } = await q.order("chat_date", { ascending: false }).order("lead_code", { ascending: false })
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (e) setError(e.message); else { setRows((data ?? []) as Lead[]); setCount(c ?? 0); }
    setLoading(false);
  }, [branchId, year, month, channel, stage, query, page]);

  useEffect(() => { const t = setTimeout(() => void load(), query ? 300 : 0); return () => clearTimeout(t); }, [load, query]);
  useEffect(() => { setPage(0); }, [branchId, year, month, channel, stage, query]);

  const pages = Math.max(1, Math.ceil(count / PAGE));

  return (
    <section className="lp-page">
      <div className="page-heading">
        <div><div className="eyebrow">CRM <span>•</span> LEADS</div><h1>Leads</h1><p>Semua chat WhatsApp yang masuk ke cabang, dari rekap cabang dan input manual.</p></div>
        <div className="heading-actions">
          <button className="button button-light" onClick={() => void load()}><RefreshCw size={15}/> Muat ulang</button>
          <button className="button button-primary" onClick={() => setImportOpen(true)}><FileUp size={16}/> Impor Excel rekap</button>
        </div>
      </div>

      {notice && <div className="branch-notice"><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Tutup"><X size={15}/></button></div>}
      {error && <div className="branch-error"><CircleAlert size={16}/><span>{error}</span></div>}

      <div className="panel lp-panel">
        <div className="lp-filters">
          <label className="lp-field"><MapPin size={14}/><select value={branchId} onChange={(e) => setBranchId(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label className="lp-field"><select value={year} onChange={(e) => setYear(Number(e.target.value))}>{[now.getFullYear() + 1, now.getFullYear(), now.getFullYear() - 1].map((y) => <option key={y}>{y}</option>)}</select></label>
          <label className="lp-field"><select value={month} onChange={(e) => setMonth(Number(e.target.value))}><option value={0}>Semua bulan</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
          <label className="lp-field"><select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="">Semua kanal</option>{Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="lp-field"><select value={stage} onChange={(e) => setStage(e.target.value)}><option value="">Semua tahap</option><option value="prospect">Prospek (belum deal)</option><option value="deal">Deal</option><option value="no">Bukan prospek</option></select></label>
          <label className="search-box lp-search"><Search size={16}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari nama, no. WA, kode, tindakan…"/></label>
        </div>

        <div className="table-wrap"><table className="lp-table"><thead><tr>
          <th>TANGGAL</th><th>NAMA / KODE</th><th>NO. WHATSAPP</th><th>KANAL</th><th>TAHAP</th><th>TINDAKAN</th><th className="num">REVENUE</th><th/>
        </tr></thead><tbody>
          {loading && !rows.length ? <tr><td colSpan={8} className="empty-state">Memuat…</td></tr> :
            rows.length === 0 ? <tr><td colSpan={8} className="empty-state">Tidak ada lead untuk filter ini.</td></tr> :
            rows.map((l) => <tr key={l.id}>
              <td className="lp-date">{dateId(l.chat_date)}</td>
              <td><div className="lead-person"><b>{l.full_name}</b><small>{l.lead_code}</small></div></td>
              <td>{l.phone ? <a className="lp-wa" href={`https://wa.me/${l.phone}`} target="_blank" rel="noreferrer">+{l.phone}</a> : "—"}</td>
              <td>{l.channel ? <span className={`lp-ch lp-ch-${l.channel.toLowerCase()}`}>{CHANNEL_LABEL[l.channel] ?? l.channel}</span> : <span className="lp-muted">—</span>}</td>
              <td><span className={`status-pill ${STATUS[l.status]?.cls ?? ""}`}>{STATUS[l.status]?.label ?? l.status}</span></td>
              <td className="lp-treat">{l.treatment ?? "—"}</td>
              <td className="num">{rp(l.revenue)}</td>
              <td className="lp-actions">
                <button className="icon-button" title="Buat booking" onClick={() => setBooking(l)}><CalendarPlus size={16}/></button>
                <button className="icon-button" title="Ubah" onClick={() => setEditing(l)}><Pencil size={15}/></button>
              </td>
            </tr>)}
        </tbody></table></div>
        <div className="table-footer lp-footer">
          <span><b>{new Intl.NumberFormat("id-ID").format(count)}</b> lead</span>
          <div className="lp-pager">
            <button className="icon-button" disabled={page === 0} onClick={() => setPage(page - 1)} aria-label="Sebelumnya"><ChevronLeft size={16}/></button>
            <span>Hal. {page + 1} / {pages}</span>
            <button className="icon-button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} aria-label="Berikutnya"><ChevronRight size={16}/></button>
          </div>
        </div>
      </div>

      {editing && <EditLead lead={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setNotice("Lead diperbarui."); void load(); }}/>}
      {booking && <NewBooking lead={booking} onClose={() => setBooking(null)} onSaved={() => { setBooking(null); setNotice("Booking dibuat. Lihat di menu Booking."); void load(); }}/>}
      {importOpen && <ImportRecapModal branches={branches} defaultBranch={branchId} onClose={() => setImportOpen(false)}
        onDone={(msg) => { setImportOpen(false); setNotice(msg); void load(); }}/>}
    </section>
  );
}

function EditLead({ lead, onClose, onSaved }: { lead: Lead; onClose: () => void; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase) return;
    const f = new FormData(e.currentTarget);
    const prospect = f.get("prospect") === "on";
    const deal = prospect && f.get("deal") === "on";
    const revenue = Number(String(f.get("revenue") || "0").replace(/\D/g, "")) || null;
    setSaving(true);
    const { error: err } = await supabase.from("leads").update({
      full_name: String(f.get("name") || "").trim() || "Tanpa Nama",
      channel: String(f.get("channel") || "") || null,
      is_prospect: prospect, is_deal: deal,
      treatment: String(f.get("treatment") || "").trim().toUpperCase() || null,
      revenue,
      status: deal ? "converted" : prospect ? (["booked", "checked_in", "no_show"].includes(lead.status) ? lead.status : "follow_up") : "lost",
    }).eq("id", lead.id);
    setSaving(false);
    if (err) setError(err.message); else onSaved();
  }
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <form className="modal" onSubmit={save}>
      <div className="modal-head"><div><h2>Ubah lead</h2><p>{lead.lead_code} · {dateId(lead.chat_date)}</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Tutup"><X size={18}/></button></div>
      {error && <div className="branch-error"><CircleAlert size={16}/><span>{error}</span></div>}
      <label>Nama<input name="name" defaultValue={lead.full_name}/></label>
      <label>Kanal<select name="channel" defaultValue={lead.channel ?? ""}><option value="">—</option>{Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <div className="lp-checks"><label><input type="checkbox" name="prospect" defaultChecked={lead.is_prospect}/> Prospek</label><label><input type="checkbox" name="deal" defaultChecked={lead.is_deal}/> Deal (jadi perawatan)</label></div>
      <label>Tindakan<input name="treatment" defaultValue={lead.treatment ?? ""} placeholder="SCALING, TAMBAL, …"/></label>
      <label>Revenue (Rp)<input name="revenue" inputMode="numeric" defaultValue={lead.revenue ? String(Math.round(lead.revenue)) : ""}/></label>
      <div className="modal-actions"><button type="button" className="button button-light" onClick={onClose}>Batal</button><button className="button button-primary" disabled={saving}>{saving ? "Menyimpan…" : "Simpan"}</button></div>
    </form>
  </div>;
}

function NewBooking({ lead, onClose, onSaved }: { lead: Lead; onClose: () => void; onSaved: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase || !lead.branch_id) return;
    const f = new FormData(e.currentTarget);
    const when = String(f.get("when") || "");
    if (!when) { setError("Isi tanggal dan jam booking."); return; }
    setSaving(true);
    const uid = await currentUserId();
    const { error: err } = await supabase.from("appointments").insert({
      lead_id: lead.id, branch_id: lead.branch_id, scheduled_at: new Date(when).toISOString(),
      status: "booked", created_by: uid, notes: String(f.get("notes") || "").trim() || null,
    });
    if (!err) await supabase.from("leads").update({ status: "booked", is_prospect: true }).eq("id", lead.id);
    setSaving(false);
    if (err) setError(err.message); else onSaved();
  }
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <form className="modal" onSubmit={save}>
      <div className="modal-head"><div><h2>Buat booking</h2><p>{lead.full_name} · {lead.lead_code}</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Tutup"><X size={18}/></button></div>
      {error && <div className="branch-error"><CircleAlert size={16}/><span>{error}</span></div>}
      <label>Tanggal & jam<input type="datetime-local" name="when" required/></label>
      <label>Catatan<input name="notes" placeholder="Contoh: scaling, dr. Enrique"/></label>
      <div className="modal-actions"><button type="button" className="button button-light" onClick={onClose}>Batal</button><button className="button button-primary" disabled={saving}>{saving ? "Menyimpan…" : "Simpan booking"}</button></div>
    </form>
  </div>;
}
