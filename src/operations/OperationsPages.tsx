import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { CalendarCheck2, CalendarX2, CircleAlert, MapPin, Receipt, RefreshCw, Undo2, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { CHANNEL_LABEL, MONTHS, currentUserId, dateId, dateTimeId, fmt, monthRange, rp, rpShort, useBranches, type Branch } from "../lib/crm";
import "../leads/leads.css";

type LeadRef = { id: string; full_name: string; phone: string | null; lead_code: string; channel: string | null; treatment: string | null } | null;

/* ---------- shared filter bar ---------- */
function useFilters() {
  const now = new Date();
  const { branches, branchId, setBranchId } = useBranches();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  return { branches, branchId, setBranchId, year, setYear, month, setMonth, range: monthRange(year, month) };
}
function Filters({ f, extra }: { f: ReturnType<typeof useFilters>; extra?: ReactNode }) {
  const y = new Date().getFullYear();
  return <div className="lp-filters">
    <label className="lp-field"><MapPin size={14}/><select value={f.branchId} onChange={(e) => f.setBranchId(e.target.value)}>{f.branches.map((b: Branch) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    <label className="lp-field"><select value={f.year} onChange={(e) => f.setYear(Number(e.target.value))}>{[y + 1, y, y - 1].map((v) => <option key={v}>{v}</option>)}</select></label>
    <label className="lp-field"><select value={f.month} onChange={(e) => f.setMonth(Number(e.target.value))}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
    {extra}
  </div>;
}
function Heading({ eyebrow, title, desc, onReload }: { eyebrow: string; title: string; desc: string; onReload: () => void }) {
  return <div className="page-heading"><div><div className="eyebrow">CRM <span>•</span> {eyebrow}</div><h1>{title}</h1><p>{desc}</p></div>
    <div className="heading-actions"><button className="button button-light" onClick={onReload}><RefreshCw size={15}/> Muat ulang</button></div></div>;
}
const Err = ({ msg }: { msg: string }) => msg ? <div className="branch-error"><CircleAlert size={16}/><span>{msg}</span></div> : null;

/* ---------- Booking ---------- */
type Appt = { id: string; scheduled_at: string; status: string; notes: string | null; branch_id: string; lead: LeadRef };
const APPT: Record<string, { label: string; cls: string }> = {
  booked: { label: "Terjadwal", cls: "status-booked" }, checked_in: { label: "Hadir", cls: "status-arrived" },
  no_show: { label: "Tidak hadir", cls: "status-new" }, cancelled: { label: "Batal", cls: "status-lost" },
};

export function BookingPage() {
  const f = useFilters();
  const [rows, setRows] = useState<Appt[]>([]);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (!supabase || !f.branchId) return;
    setError("");
    let q = supabase.from("appointments").select("id, scheduled_at, status, notes, branch_id, lead:leads(id, full_name, phone, lead_code, channel, treatment)")
      .eq("branch_id", f.branchId).gte("scheduled_at", f.range.start).lt("scheduled_at", f.range.next).order("scheduled_at");
    if (status) q = q.eq("status", status);
    const { data, error: e } = await q;
    if (e) setError(e.message); else setRows((data ?? []) as unknown as Appt[]);
  }, [f.branchId, f.range.start, f.range.next, status]);
  useEffect(() => { void load(); }, [load]);

  async function setApptStatus(a: Appt, next: string) {
    if (!supabase || !a.lead) return;
    setBusy(a.id); setError("");
    const { error: e } = await supabase.from("appointments").update({ status: next }).eq("id", a.id);
    if (!e && next === "checked_in") {
      const uid = await currentUserId();
      const { error: ve } = await supabase.from("visits").insert({ lead_id: a.lead.id, appointment_id: a.id, branch_id: a.branch_id, created_by: uid });
      if (ve) setError(ve.message);
    }
    if (!e) await supabase.from("leads").update({ status: next === "booked" ? "booked" : next === "checked_in" ? "checked_in" : next === "no_show" ? "no_show" : "follow_up" }).eq("id", a.lead.id);
    if (e) setError(e.message);
    setBusy(""); void load();
  }

  const counts = useMemo(() => Object.fromEntries(Object.keys(APPT).map((k) => [k, rows.filter((r) => r.status === k).length])), [rows]);
  const showUp = counts.checked_in + counts.no_show ? Math.round((counts.checked_in / (counts.checked_in + counts.no_show)) * 100) : null;

  return <section className="lp-page">
    <Heading eyebrow="BOOKING" title="Booking" desc="Jadwal kunjungan pasien. Buat booking dari menu Leads, lalu tandai hadir atau tidak hadir di sini." onReload={() => void load()}/>
    <Err msg={error}/>
    <div className="op-kpis">
      <Kpi label="Terjadwal" value={fmt(counts.booked ?? 0)}/><Kpi label="Hadir" value={fmt(counts.checked_in ?? 0)}/>
      <Kpi label="Tidak hadir" value={fmt(counts.no_show ?? 0)}/><Kpi label="Tingkat kehadiran" value={showUp === null ? "—" : `${showUp}%`}/>
    </div>
    <div className="panel lp-panel">
      <Filters f={f} extra={<label className="lp-field"><select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Semua status</option>{Object.entries(APPT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>}/>
      <div className="table-wrap"><table className="lp-table"><thead><tr><th>JADWAL</th><th>PASIEN</th><th>KANAL</th><th>CATATAN</th><th>STATUS</th><th/></tr></thead><tbody>
        {rows.length === 0 ? <tr><td colSpan={6} className="empty-state">Belum ada booking di bulan ini. Buat booking dari menu Leads (ikon kalender).</td></tr> :
          rows.map((a) => <tr key={a.id}>
            <td className="lp-date">{dateTimeId(a.scheduled_at)}</td>
            <td><div className="lead-person"><b>{a.lead?.full_name ?? "—"}</b><small>{a.lead?.lead_code} {a.lead?.phone ? `· +${a.lead.phone}` : ""}</small></div></td>
            <td>{a.lead?.channel ? CHANNEL_LABEL[a.lead.channel] : "—"}</td>
            <td className="lp-treat">{a.notes ?? "—"}</td>
            <td><span className={`status-pill ${APPT[a.status]?.cls}`}>{APPT[a.status]?.label ?? a.status}</span></td>
            <td className="lp-actions">
              {a.status === "booked" ? <>
                <button className="button button-outline op-btn" disabled={busy === a.id} onClick={() => void setApptStatus(a, "checked_in")}><CalendarCheck2 size={14}/> Hadir</button>
                <button className="button button-light op-btn" disabled={busy === a.id} onClick={() => void setApptStatus(a, "no_show")}><CalendarX2 size={14}/> Tidak hadir</button>
                <button className="icon-button" title="Batalkan" disabled={busy === a.id} onClick={() => void setApptStatus(a, "cancelled")}><X size={15}/></button>
              </> : a.status !== "checked_in" && <button className="icon-button" title="Kembalikan ke terjadwal" onClick={() => void setApptStatus(a, "booked")}><Undo2 size={15}/></button>}
            </td>
          </tr>)}
      </tbody></table></div>
    </div>
  </section>;
}

/* ---------- Kunjungan ---------- */
type Visit = { id: string; checked_in_at: string; branch_id: string; lead: LeadRef; transactions: { id: string; amount: number }[] };

export function VisitsPage() {
  const f = useFilters();
  const [rows, setRows] = useState<Visit[]>([]);
  const [error, setError] = useState("");
  const [paying, setPaying] = useState<Visit | null>(null);

  const load = useCallback(async () => {
    if (!supabase || !f.branchId) return;
    setError("");
    const { data, error: e } = await supabase.from("visits")
      .select("id, checked_in_at, branch_id, lead:leads(id, full_name, phone, lead_code, channel, treatment), transactions(id, amount)")
      .eq("branch_id", f.branchId).gte("checked_in_at", f.range.start).lt("checked_in_at", f.range.next).order("checked_in_at", { ascending: false });
    if (e) setError(e.message); else setRows((data ?? []) as unknown as Visit[]);
  }, [f.branchId, f.range.start, f.range.next]);
  useEffect(() => { void load(); }, [load]);

  const paid = rows.filter((r) => r.transactions.length).length;
  return <section className="lp-page">
    <Heading eyebrow="KUNJUNGAN" title="Kunjungan" desc="Pasien yang hadir di cabang. Catat transaksi setelah perawatan selesai." onReload={() => void load()}/>
    <Err msg={error}/>
    <div className="op-kpis"><Kpi label="Kunjungan" value={fmt(rows.length)}/><Kpi label="Sudah transaksi" value={fmt(paid)}/><Kpi label="Belum transaksi" value={fmt(rows.length - paid)}/></div>
    <div className="panel lp-panel">
      <Filters f={f}/>
      <div className="table-wrap"><table className="lp-table"><thead><tr><th>HADIR</th><th>PASIEN</th><th>KANAL</th><th className="num">TRANSAKSI</th><th/></tr></thead><tbody>
        {rows.length === 0 ? <tr><td colSpan={5} className="empty-state">Belum ada kunjungan. Kunjungan tercatat saat booking ditandai "Hadir".</td></tr> :
          rows.map((v) => <tr key={v.id}>
            <td className="lp-date">{dateTimeId(v.checked_in_at)}</td>
            <td><div className="lead-person"><b>{v.lead?.full_name ?? "—"}</b><small>{v.lead?.lead_code}</small></div></td>
            <td>{v.lead?.channel ? CHANNEL_LABEL[v.lead.channel] : "—"}</td>
            <td className="num">{v.transactions.length ? rp(v.transactions.reduce((s, t) => s + Number(t.amount), 0)) : "—"}</td>
            <td className="lp-actions"><button className="button button-outline op-btn" onClick={() => setPaying(v)}><Receipt size={14}/> Catat transaksi</button></td>
          </tr>)}
      </tbody></table></div>
    </div>
    {paying && <NewTransaction visit={paying} branchCode={f.branches.find((b) => b.id === f.branchId)?.code ?? "HD"} onClose={() => setPaying(null)} onSaved={() => { setPaying(null); void load(); }}/>}
  </section>;
}

function NewTransaction({ visit, branchCode, onClose, onSaved }: { visit: Visit; branchCode: string; onClose: () => void; onSaved: () => void }) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase || !visit.lead) return;
    const fd = new FormData(e.currentTarget);
    const amount = Number(String(fd.get("amount") || "").replace(/\D/g, ""));
    if (!amount) { setError("Isi nominal transaksi."); return; }
    const treatment = String(fd.get("treatment") || "").trim().toUpperCase() || null;
    setSaving(true);
    const uid = await currentUserId();
    const { error: err } = await supabase.from("transactions").insert({
      lead_id: visit.lead.id, visit_id: visit.id, branch_id: visit.branch_id, amount, treatment,
      transaction_code: `${branchCode}-TRX-${Date.now().toString(36).toUpperCase()}`,
      payment_status: String(fd.get("payment") || "paid"), recorded_by: uid,
    });
    if (!err) {
      const { data: lead } = await supabase.from("leads").select("revenue").eq("id", visit.lead.id).single();
      await supabase.from("leads").update({ is_prospect: true, is_deal: true, status: "converted",
        revenue: Number(lead?.revenue ?? 0) + amount, ...(treatment ? { treatment } : {}) }).eq("id", visit.lead.id);
    }
    setSaving(false);
    if (err) setError(err.message); else onSaved();
  }
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <form className="modal" onSubmit={save}>
      <div className="modal-head"><div><h2>Catat transaksi</h2><p>{visit.lead?.full_name} · {visit.lead?.lead_code}</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Tutup"><X size={18}/></button></div>
      <Err msg={error}/>
      <label>Tindakan<input name="treatment" defaultValue={visit.lead?.treatment ?? ""} placeholder="SCALING, TAMBAL, …"/></label>
      <label>Nominal (Rp)<input name="amount" inputMode="numeric" required placeholder="850000"/></label>
      <label>Status pembayaran<select name="payment" defaultValue="paid"><option value="paid">Lunas</option><option value="pending">Belum lunas</option></select></label>
      <div className="modal-actions"><button type="button" className="button button-light" onClick={onClose}>Batal</button><button className="button button-primary" disabled={saving}>{saving ? "Menyimpan…" : "Simpan"}</button></div>
      <small>Lead otomatis ditandai Deal dan revenue-nya bertambah, sehingga ikut terhitung di dashboard.</small>
    </form>
  </div>;
}

/* ---------- Transaksi ---------- */
type Deal = { id: string; lead_code: string; full_name: string; chat_date: string; channel: string | null; treatment: string | null; revenue: number | null; import_batch: string | null };

export function TransactionsPage() {
  const f = useFilters();
  const [rows, setRows] = useState<Deal[]>([]);
  const [channel, setChannel] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!supabase || !f.branchId) return;
    setError("");
    let q = supabase.from("leads").select("id, lead_code, full_name, chat_date, channel, treatment, revenue, import_batch")
      .eq("branch_id", f.branchId).gte("chat_date", f.range.start).lt("chat_date", f.range.next)
      .or("is_deal.eq.true,revenue.gt.0").order("chat_date", { ascending: false });
    if (channel) q = q.eq("channel", channel);
    const { data, error: e } = await q;
    if (e) setError(e.message); else setRows((data ?? []) as Deal[]);
  }, [f.branchId, f.range.start, f.range.next, channel]);
  useEffect(() => { void load(); }, [load]);

  const total = rows.reduce((s, r) => s + Number(r.revenue ?? 0), 0);
  const byChannel = useMemo(() => Object.entries(rows.reduce<Record<string, number>>((acc, r) => {
    const k = r.channel ?? "OTHER"; acc[k] = (acc[k] ?? 0) + Number(r.revenue ?? 0); return acc;
  }, {})).sort((a, b) => b[1] - a[1]), [rows]);
  const byTreatment = useMemo(() => Object.entries(rows.reduce<Record<string, number>>((acc, r) => {
    const k = r.treatment ?? "LAINNYA"; acc[k] = (acc[k] ?? 0) + Number(r.revenue ?? 0); return acc;
  }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5), [rows]);

  return <section className="lp-page">
    <Heading eyebrow="TRANSAKSI" title="Transaksi" desc="Revenue dari pasien yang deal, dari rekap Excel cabang dan transaksi yang dicatat di CRM." onReload={() => void load()}/>
    <Err msg={error}/>
    <div className="op-kpis">
      <Kpi label="Total revenue" value={rpShort(total)}/><Kpi label="Jumlah deal / transaksi" value={fmt(rows.length)}/>
      <Kpi label="Rata-rata per pasien" value={rows.length ? rpShort(total / rows.length) : "—"}/>
      <Kpi label="Kanal terbesar" value={byChannel[0] ? CHANNEL_LABEL[byChannel[0][0]] ?? byChannel[0][0] : "—"}/>
    </div>
    {byTreatment.length > 0 && <div className="panel op-breakdown"><b>Revenue per tindakan</b>{byTreatment.map(([k, v]) => <div key={k} className="op-bar"><span>{k}</span><i><em style={{ width: `${(v / (byTreatment[0][1] || 1)) * 100}%` }}/></i><b>{rpShort(v)}</b></div>)}</div>}
    <div className="panel lp-panel">
      <Filters f={f} extra={<label className="lp-field"><select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="">Semua kanal</option>{Object.entries(CHANNEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}/>
      <div className="table-wrap"><table className="lp-table"><thead><tr><th>TANGGAL CHAT</th><th>PASIEN</th><th>KANAL</th><th>TINDAKAN</th><th>SUMBER DATA</th><th className="num">REVENUE</th></tr></thead><tbody>
        {rows.length === 0 ? <tr><td colSpan={6} className="empty-state">Belum ada transaksi di bulan ini.</td></tr> :
          rows.map((r) => <tr key={r.id}>
            <td className="lp-date">{dateId(r.chat_date)}</td>
            <td><div className="lead-person"><b>{r.full_name}</b><small>{r.lead_code}</small></div></td>
            <td>{r.channel ? CHANNEL_LABEL[r.channel] : "—"}</td>
            <td className="lp-treat">{r.treatment ?? "—"}</td>
            <td className="lp-muted">{r.import_batch?.startsWith("excel:") ? "Rekap Excel" : "CRM"}</td>
            <td className="num">{rp(r.revenue)}</td>
          </tr>)}
      </tbody></table></div>
    </div>
  </section>;
}

function Kpi({ label, value }: { label: string; value: string }) {
  return <div className="stat-card op-kpi"><div className="stat-top"><span>{label}</span></div><div className="stat-value">{value}</div></div>;
}
