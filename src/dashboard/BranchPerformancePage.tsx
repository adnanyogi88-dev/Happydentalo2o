import { useEffect, useMemo, useState } from "react";
import { BarChart3, CircleAlert, Eye, MapPin, MessageCircle, RefreshCw, Target, TrendingUp, Wallet } from "lucide-react";
import { supabase } from "../lib/supabase";
import "./branch-performance.css";

type Branch = { id: string; code: string; name: string };
type Row = {
  branch_id: string; month: string; channel: string;
  leads: number; prospects: number; deals: number; revenue: number;
  impressions: number | null; reach: number | null; clicks: number | null; link_clicks: number | null;
  spend: number | null; conversations: number | null;
};
type Channel = "META_ADS" | "GOOGLE_ADS" | "ALL";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const CHANNELS: { key: Channel; label: string }[] = [
  { key: "META_ADS", label: "Meta Ads" },
  { key: "GOOGLE_ADS", label: "Google Ads" },
  { key: "ALL", label: "Semua kanal" },
];

const num = (v: number | null | undefined) => Number(v ?? 0);
const fmt = (v: number) => new Intl.NumberFormat("id-ID").format(Math.round(v));
const rp = (v: number) => {
  if (v >= 1_000_000) return `Rp ${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(v / 1_000_000)} jt`;
  return `Rp ${fmt(v)}`;
};
const pct = (a: number, b: number) => (b > 0 ? `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format((a / b) * 100)}%` : "—");
const ratio = (a: number, b: number) => (b > 0 ? `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(a / b)}x` : "—");
const per = (a: number, b: number) => (b > 0 ? rp(a / b) : "—");

type Agg = { leads: number; prospects: number; deals: number; revenue: number; impressions: number; clicks: number; linkClicks: number; spend: number; conversations: number; hasAds: boolean };
const empty = (): Agg => ({ leads: 0, prospects: 0, deals: 0, revenue: 0, impressions: 0, clicks: 0, linkClicks: 0, spend: 0, conversations: 0, hasAds: false });
function add(a: Agg, r: Row) {
  a.leads += num(r.leads); a.prospects += num(r.prospects); a.deals += num(r.deals); a.revenue += num(r.revenue);
  if (r.impressions !== null) a.hasAds = true;
  a.impressions += num(r.impressions); a.clicks += num(r.clicks); a.linkClicks += num(r.link_clicks);
  a.spend += num(r.spend); a.conversations += num(r.conversations);
}

export default function BranchPerformancePage() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState("");
  const [year, setYear] = useState(2026);
  const [channel, setChannel] = useState<Channel>("META_ADS");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!supabase) return;
    void supabase.from("branches").select("id, code, name").eq("is_active", true).order("name").then(({ data, error: e }) => {
      if (e) { setError(e.message); setLoading(false); return; }
      setBranches(data ?? []);
      if (data?.length) setBranchId((current) => current || data[0].id);
      else setLoading(false);
    });
  }, []);

  async function load() {
    if (!supabase || !branchId) return;
    setLoading(true); setError("");
    const { data, error: e } = await supabase.from("branch_monthly_performance").select("*")
      .eq("branch_id", branchId).gte("month", `${year}-01-01`).lte("month", `${year}-12-01`);
    if (e) setError(e.message); else setRows((data ?? []) as Row[]);
    setLoading(false);
  }
  useEffect(() => { void load(); }, [branchId, year]); // eslint-disable-line react-hooks/exhaustive-deps

  const monthly = useMemo(() => {
    const out = MONTHS.map(() => empty());
    for (const r of rows) {
      if (channel !== "ALL" && r.channel !== channel) continue;
      add(out[new Date(r.month).getUTCMonth()], r);
    }
    return out;
  }, [rows, channel]);

  // ROAS uses only paid-ad channels: revenue from leads of that ad channel ÷ its spend,
  // counted only for months that actually have ad data. "Semua kanal" = Meta + Google combined.
  const adChannels = channel === "ALL" ? ["META_ADS", "GOOGLE_ADS"] : [channel];
  const metaMonthly = useMemo(() => {
    const out = MONTHS.map(() => empty());
    for (const r of rows) if (adChannels.includes(r.channel)) add(out[new Date(r.month).getUTCMonth()], r);
    return out;
  }, [rows, channel]); // eslint-disable-line react-hooks/exhaustive-deps
  const roasOf = (m: Agg) => (m.hasAds && m.spend > 0 ? ratio(m.revenue, m.spend) : "—");
  const metaRoas = useMemo(() => metaMonthly.reduce((t, m) => {
    if (m.hasAds && m.spend > 0) { t.revenue += m.revenue; t.spend += m.spend; }
    return t;
  }, { revenue: 0, spend: 0 }), [metaMonthly]);
  const showRoas = true;

  const total = useMemo(() => monthly.reduce((t, m) => {
    t.leads += m.leads; t.prospects += m.prospects; t.deals += m.deals; t.revenue += m.revenue;
    t.impressions += m.impressions; t.clicks += m.clicks; t.linkClicks += m.linkClicks; t.spend += m.spend;
    t.conversations += m.conversations; t.hasAds ||= m.hasAds; return t;
  }, empty()), [monthly]);

  // Cost metrics only over months that have ad data, so months without ad data don't distort CPL/ROAS.
  const adMonths = useMemo(() => monthly.reduce((t, m) => {
    if (!m.hasAds) return t;
    t.leads += m.leads; t.revenue += m.revenue; t.deals += m.deals; return t;
  }, { leads: 0, revenue: 0, deals: 0 }), [monthly]);

  const maxLeads = Math.max(1, ...monthly.map((m) => m.leads));
  const branch = branches.find((b) => b.id === branchId);
  const showAds = true;
  // CPL & ROAS only make sense when leads and spend come from the same channel.
  const showCost = channel !== "ALL";
  const missingAdMonths = MONTHS.filter((_, i) => monthly[i].leads > 0 && !monthly[i].hasAds);

  return (
    <section className="bp-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">LAPORAN MARKETING <span>•</span> CABANG</div>
          <h1>Performa iklan {branch ? `– ${branch.name}` : ""}</h1>
          <p>Data iklan (impresi, klik, spend) dicocokkan dengan rekap chat WhatsApp cabang per bulan.</p>
        </div>
        <div className="heading-actions">
          <label className="bp-select"><MapPin size={15}/><select value={branchId} onChange={(e) => setBranchId(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label className="bp-select"><select value={year} onChange={(e) => setYear(Number(e.target.value))}>{[2026, 2025].map((y) => <option key={y}>{y}</option>)}</select></label>
          <button className="button button-light" onClick={() => void load()}><RefreshCw size={15}/> Muat ulang</button>
        </div>
      </div>

      <div className="bp-tabs" role="tablist">
        {CHANNELS.map((c) => <button key={c.key} role="tab" aria-selected={channel === c.key} className={channel === c.key ? "active" : ""} onClick={() => setChannel(c.key)}>{c.label}</button>)}
      </div>

      {error && <div className="branch-error"><CircleAlert size={16}/><span>{error}</span></div>}

      {loading ? <div className="panel bp-empty">Memuat data…</div> : !branches.length ? <div className="panel bp-empty">Belum ada cabang. Tambahkan cabang di menu Cabang.</div> : <>
        <section className="bp-kpis">
          {showAds && <Kpi icon={<Wallet size={18}/>} label="Spend iklan" value={total.hasAds ? rp(total.spend) : "—"} sub={total.hasAds ? `CPC ${per(total.spend, total.linkClicks)}` : "Belum ada data iklan"}/>}
          {showAds && <Kpi icon={<Eye size={18}/>} label="Impresi" value={total.hasAds ? fmt(total.impressions) : "—"} sub={total.hasAds ? `CPM ${per(total.spend * 1000, total.impressions)}` : ""}/>}
          <Kpi icon={<MessageCircle size={18}/>} label="Lead WA (rekap cabang)" value={fmt(total.leads)} sub={`${fmt(total.prospects)} prospek · ${pct(total.prospects, total.leads)}`}/>
          <Kpi icon={<Target size={18}/>} label="Deal" value={fmt(total.deals)} sub={`Prospek → deal ${pct(total.deals, total.prospects)}`}/>
          <Kpi icon={<BarChart3 size={18}/>} label="Revenue (semua)" value={rp(total.revenue)} sub={showCost && total.hasAds ? `CPL ${per(total.spend, adMonths.leads)}` : "dari rekap cabang, setahun"}/>
          <Kpi icon={<BarChart3 size={18}/>} label="Revenue dari iklan" value={showRoas && metaRoas.spend > 0 ? rp(metaRoas.revenue) : "—"} sub={showRoas && metaRoas.spend > 0 ? "Lead dari iklan, bulan yang ada data iklan" : "Belum ada data iklan"}/>
          <Kpi icon={<TrendingUp size={18}/>} label="ROAS" value={showRoas && metaRoas.spend > 0 ? ratio(metaRoas.revenue, metaRoas.spend) : "—"} sub={metaRoas.spend > 0 ? `${rp(metaRoas.revenue)} ÷ ${rp(metaRoas.spend)} spend` : "Belum ada data iklan"}/>
        </section>

        {showAds && missingAdMonths.length > 0 && <div className="bp-note"><CircleAlert size={15}/><span>Data iklan belum tersedia untuk {missingAdMonths.join(", ")}. {showCost ? " CPL dan ROAS dihitung hanya dari bulan yang punya data iklan." : " ROAS dihitung hanya dari bulan yang punya data iklan."}</span></div>}

        <div className="panel bp-table-panel">
          <div className="panel-heading"><div><h2>Rincian per bulan</h2><p>{channel === "ALL" ? "Semua kanal" : CHANNELS.find((c) => c.key === channel)?.label} · {year}</p></div></div>
          <div className="table-wrap"><table className="bp-table"><thead><tr>
            <th>BULAN</th>
            {showAds && <><th>SPEND</th><th>IMPRESI</th><th>LINK KLIK</th><th>CTR</th><th>CPC</th><th>{channel === "GOOGLE_ADS" ? "KONVERSI" : "CHAT WA (META)"}</th></>}
            <th>LEAD WA</th><th>PROSPEK</th><th>DEAL</th><th>REVENUE</th>
            {showCost && <th>CPL</th>}{showRoas && <th>ROAS</th>}
          </tr></thead><tbody>
            {monthly.map((m, i) => (m.leads || m.hasAds) ? <tr key={MONTHS[i]}>
              <td><b>{MONTHS[i]}</b></td>
              {showAds && (m.hasAds ? <><td>{rp(m.spend)}</td><td>{fmt(m.impressions)}</td><td>{fmt(m.linkClicks)}</td><td>{pct(m.linkClicks, m.impressions)}</td><td>{per(m.spend, m.linkClicks)}</td><td>{fmt(m.conversations)}</td></> : <td colSpan={6} className="bp-muted">Data iklan belum tersedia</td>)}
              <td><div className="bp-bar"><i><span style={{ width: `${(m.leads / maxLeads) * 100}%` }}/></i><b>{fmt(m.leads)}</b></div></td>
              <td>{fmt(m.prospects)}</td><td>{fmt(m.deals)}</td><td>{rp(m.revenue)}</td>
              {showCost && <td>{m.hasAds ? per(m.spend, m.leads) : "—"}</td>}{showRoas && <td>{roasOf(metaMonthly[i])}</td>}
            </tr> : null)}
            {monthly.every((m) => !m.leads && !m.hasAds) && <tr><td colSpan={13} className="empty-state">Belum ada data untuk filter ini.</td></tr>}
          </tbody></table></div>
          <div className="table-footer"><span>Lead, prospek, deal & revenue dari rekap WA cabang. Impresi, klik & spend dari Meta Ads / Google Ads. ROAS = revenue lead dari iklan ÷ spend iklan, hanya bulan yang ada data iklannya.</span></div>
        </div>
      </>}
    </section>
  );
}

function Kpi({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub: string }) {
  return <div className="stat-card bp-kpi"><div className="stat-top"><span>{label}</span><div className="stat-icon blue">{icon}</div></div><div className="stat-value">{value}</div><div className="stat-bottom"><small>{sub}</small></div></div>;
}
