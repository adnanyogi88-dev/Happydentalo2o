import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity, ArrowDownRight, ArrowUpRight, CalendarDays, BarChart3,
  ChevronDown, CircleHelp, ClipboardList, Filter, LayoutDashboard, LogOut,
  Menu, Plus, Search, Settings, ShieldCheck, Users, Wallet,
  X, MapPin, Clock3, MoreHorizontal, MessageCircle
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import BranchesPage from "./settings/BranchesPage";
import StaffPage from "./settings/StaffPage";
import BranchPerformancePage from "./dashboard/BranchPerformancePage";
import LeadsPage from "./leads/LeadsPage";
import { BookingPage, TransactionsPage, VisitsPage } from "./operations/OperationsPages";
import WhatsAppPage from "./whatsapp/WhatsAppPage";

type LeadStatus = "Baru" | "Dihubungi" | "Follow-up" | "Booking" | "Hadir" | "Konversi";
type Lead = { id: string; name: string; phone: string; branch: string; source: string; campaign: string; status: LeadStatus; date: string };

const initialLeads: Lead[] = [
  { id: "HD-2026-000128", name: "Nadia P.", phone: "08•••••••321", branch: "Jakarta Selatan", source: "Instagram Ads", campaign: "Promo Scaling", status: "Booking", date: "27 Nov 2026" },
  { id: "HD-2026-000127", name: "Rizky A.", phone: "08•••••••845", branch: "Bekasi", source: "Google Search", campaign: "Dental Check-up", status: "Dihubungi", date: "27 Nov 2026" },
  { id: "HD-2026-000126", name: "Maya S.", phone: "08•••••••102", branch: "Depok", source: "Instagram Organic", campaign: "Konten Edukasi", status: "Baru", date: "26 Nov 2026" },
  { id: "HD-2026-000125", name: "Andi W.", phone: "08•••••••776", branch: "Jakarta Selatan", source: "Google Ads", campaign: "Klinik Gigi Terdekat", status: "Hadir", date: "26 Nov 2026" },
  { id: "HD-2026-000124", name: "Salsa R.", phone: "08•••••••438", branch: "Tangerang", source: "WhatsApp Referral", campaign: "Referral", status: "Follow-up", date: "25 Nov 2026" },
];

const statusClass: Record<LeadStatus, string> = {
  Baru: "status-new", Dihubungi: "status-contacted", "Follow-up": "status-follow",
  Booking: "status-booked", Hadir: "status-arrived", Konversi: "status-converted",
};

function App() {
  const [activeNav, setActiveNav] = useState("Ringkasan");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("Semua status");
  const [leads, setLeads] = useState(initialLeads);
  const [showNewLead, setShowNewLead] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notice, setNotice] = useState("");

  const filteredLeads = useMemo(() => leads.filter((lead) => {
    const matchesQuery = [lead.name, lead.id, lead.branch, lead.source].join(" ").toLowerCase().includes(query.toLowerCase());
    return matchesQuery && (statusFilter === "Semua status" || lead.status === statusFilter);
  }), [leads, query, statusFilter]);

  const navItems = [
    { label: "Ringkasan", icon: LayoutDashboard },
    { label: "Leads", icon: Users, count: undefined as string | undefined },
    { label: "WhatsApp", icon: MessageCircle },
    { label: "Booking", icon: CalendarDays },
    { label: "Kunjungan", icon: ClipboardList },
    { label: "Transaksi", icon: Wallet },
    { label: "Laporan Marketing", icon: BarChart3 },
  ];

  async function signOut() {
    if (supabase) await supabase.auth.signOut();
    setNotice("Sesi demo ditutup. Autentikasi Supabase akan aktif setelah konfigurasi environment tersedia.");
  }

  function addDemoLead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") || "").trim();
    const branch = String(form.get("branch") || "Belum ditentukan");
    if (!name) return;
    const nextNumber = 129 + leads.length - initialLeads.length;
    setLeads((current) => [{
      id: `HD-2026-${String(nextNumber).padStart(6, "0")}`,
      name, phone: "Belum diverifikasi", branch, source: "Input manual",
      campaign: "—", status: "Baru", date: "Hari ini",
    }, ...current]);
    setShowNewLead(false);
    setNotice("Lead demo ditambahkan ke tampilan lokal. Data belum disimpan ke database.");
    event.currentTarget.reset();
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><Activity size={21} strokeWidth={2.5} /></div>
          <div><strong>happy<span>dental</span></strong><small>CLINIC MANAGEMENT</small></div>
          <button className="icon-button mobile-close" onClick={() => setMobileOpen(false)} aria-label="Tutup menu"><X size={18}/></button>
        </div>
        <div className="workspace-label">WORKSPACE</div>
        <button className="workspace-switch"><div className="workspace-avatar">HD</div><span><b>Happy Dental Clinic</b><small>Organisasi utama</small></span><ChevronDown size={15}/></button>
        <div className="nav-label">MENU UTAMA</div>
        <nav className="nav-list">
          {navItems.map(({ label, icon: Icon, count }) => (
            <button key={label} className={`nav-item ${activeNav === label ? "active" : ""}`} onClick={() => { setActiveNav(label); setMobileOpen(false); }}>
              <Icon size={18}/><span>{label}</span>{count && <em>{count}</em>}
            </button>
          ))}
        </nav>
        <div className="nav-label tools-label">PREFERENSI</div>
        <nav className="nav-list">
          <button className={`nav-item ${activeNav === "Cabang & Staf" ? "active" : ""}`} onClick={() => setActiveNav("Cabang & Staf")}><Settings size={18}/><span>Cabang</span></button>
          <button className={`nav-item ${activeNav === "Manajemen Staf" ? "active" : ""}`} onClick={() => setActiveNav("Manajemen Staf")}><Users size={18}/><span>Manajemen Staf</span></button>
          <button className={`nav-item ${activeNav === "Pengaturan" ? "active" : ""}`} onClick={() => setActiveNav("Pengaturan")}><Settings size={18}/><span>Pengaturan</span></button>
          <button className={`nav-item ${activeNav === "Bantuan" ? "active" : ""}`} onClick={() => setActiveNav("Bantuan")}><CircleHelp size={18}/><span>Pusat Bantuan</span></button>
        </nav>
        <div className="sidebar-bottom">
          <div className="security-card"><div className="security-icon"><ShieldCheck size={17}/></div><b>Data terlindungi</b><p>Akses data pasien dibatasi berdasarkan peran dan cabang.</p></div>
          <button className="profile-row" onClick={signOut}><div className="profile-avatar">AD</div><span><b>Admin Demo</b><small>Super Admin</small></span><LogOut size={16}/></button>
        </div>
      </aside>

      {mobileOpen && <button className="mobile-scrim" onClick={() => setMobileOpen(false)} aria-label="Tutup navigasi"/>}
      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left"><button className="icon-button menu-toggle" onClick={() => setMobileOpen(true)} aria-label="Buka menu"><Menu size={20}/></button><span>Workspace</span><b>/</b><strong>{activeNav}</strong></div>
          <div className="topbar-right"><span className="system-status"><i/> Sistem siap</span><div className="topbar-divider"/><div className="profile-avatar small">AD</div><span className="topbar-user">Admin Demo</span><ChevronDown size={15}/></div>
        </header>

        <div className="page-content">{activeNav === "Cabang & Staf" ? <BranchesPage /> : activeNav === "Manajemen Staf" ? <StaffPage /> : (isSupabaseConfigured && (activeNav === "Ringkasan" || activeNav === "Laporan Marketing")) ? <BranchPerformancePage /> : (isSupabaseConfigured && activeNav === "Leads") ? <LeadsPage /> : (isSupabaseConfigured && activeNav === "WhatsApp") ? <WhatsAppPage /> : (isSupabaseConfigured && activeNav === "Booking") ? <BookingPage /> : (isSupabaseConfigured && activeNav === "Kunjungan") ? <VisitsPage /> : (isSupabaseConfigured && activeNav === "Transaksi") ? <TransactionsPage /> : <>
          <div className="page-heading">
            <div><div className="eyebrow">JUMAT, 27 NOVEMBER 2026 <span>•</span> OVERVIEW</div><h1>{activeNav === "Ringkasan" ? "Ringkasan bisnis" : activeNav}</h1><p>Pantau performa marketing dan perjalanan calon pasien dari satu tempat.</p></div>
            <div className="heading-actions"><button className="button button-light"><CalendarDays size={16}/> 30 hari terakhir <ChevronDown size={14}/></button><button className="button button-primary" onClick={() => setShowNewLead(true)}><Plus size={17}/> Tambah lead</button></div>
          </div>

          {!isSupabaseConfigured && <div className="demo-banner"><span className="demo-dot"/> <div><b>Mode preview</b><span>Dashboard menggunakan data contoh. Hubungkan Supabase untuk mengaktifkan data dan autentikasi sebenarnya.</span></div><span className="demo-tag">DEMO</span></div>}
          {notice && <div className="notice" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Tutup notifikasi"><X size={15}/></button></div>}

          <section className="stats-grid">
            <StatCard label="Total leads" value="1.284" change="+12,8%" positive detail="vs. 30 hari sebelumnya" icon={<Users size={19}/>} tone="blue"/>
            <StatCard label="Booking terjadwal" value="386" change="+8,2%" positive detail="vs. 30 hari sebelumnya" icon={<CalendarDays size={19}/>} tone="purple"/>
            <StatCard label="Pasien hadir" value="294" change="+5,4%" positive detail="vs. 30 hari sebelumnya" icon={<ClipboardList size={19}/>} tone="green"/>
            <StatCard label="Revenue teratribusi" value="Rp 428,6 jt" change="+16,3%" positive detail="vs. 30 hari sebelumnya" icon={<Wallet size={19}/>} tone="orange"/>
          </section>

          <section className="content-grid">
            <div className="panel performance-panel">
              <div className="panel-heading"><div><h2>Performa konversi</h2><p>Perjalanan lead hingga menjadi pasien</p></div><button className="more-button"><MoreHorizontal size={19}/></button></div>
              <div className="funnel">
                <FunnelRow label="Leads masuk" value="1.284" percent={100} color="funnel-blue"/>
                <FunnelRow label="Berhasil dihubungi" value="1.036" percent={81} color="funnel-purple"/>
                <FunnelRow label="Booking" value="386" percent={30} color="funnel-cyan"/>
                <FunnelRow label="Hadir di cabang" value="294" percent={23} color="funnel-green"/>
                <FunnelRow label="Transaksi" value="218" percent={17} color="funnel-orange"/>
              </div>
              <div className="panel-footnote"><span><i className="legend-dot blue"/>Data ilustrasi</span><span>Rasio konversi lead ke transaksi <b>17,0%</b></span></div>
            </div>
            <div className="panel source-panel">
              <div className="panel-heading"><div><h2>Sumber lead</h2><p>Kontribusi berdasarkan kanal</p></div><button className="more-button"><MoreHorizontal size={19}/></button></div>
              <div className="source-total"><strong>1.284</strong><span>Total leads</span></div>
              <div className="source-bars">
                <SourceBar label="Meta Ads" value="42%" width={42} color="source-blue"/>
                <SourceBar label="Google Ads" value="28%" width={28} color="source-purple"/>
                <SourceBar label="Organic & SEO" value="18%" width={18} color="source-green"/>
                <SourceBar label="Referral / lainnya" value="12%" width={12} color="source-orange"/>
              </div>
              <div className="source-note"><BarChart3 size={16}/> Data ilustrasi untuk rancangan dashboard.</div>
            </div>
          </section>

          <section className="panel leads-panel">
            <div className="panel-heading leads-heading"><div><h2>Lead terbaru</h2><p>Kelola calon pasien dan tindak lanjut cabang</p></div><button className="button button-outline" onClick={() => setActiveNav("Leads")}>Lihat semua <ArrowUpRight size={15}/></button></div>
            <div className="table-toolbar"><div className="search-box"><Search size={16}/><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cari nama, ID lead, cabang..."/></div><label className="filter-select"><Filter size={15}/><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option>Semua status</option>{Object.keys(statusClass).map((s) => <option key={s}>{s}</option>)}</select><ChevronDown size={13}/></label></div>
            <div className="table-wrap"><table><thead><tr><th>ID LEAD / NAMA</th><th>SUMBER</th><th>CABANG</th><th>TANGGAL</th><th>STATUS</th><th/></tr></thead><tbody>
              {filteredLeads.map((lead) => <tr key={lead.id}><td><div className="lead-person"><b>{lead.name}</b><small>{lead.id}</small></div></td><td><span className="source-name">{lead.source}</span></td><td><span className="branch-name"><MapPin size={13}/>{lead.branch}</span></td><td><span className="date-name">{lead.date}</span></td><td><span className={`status-pill ${statusClass[lead.status]}`}>{lead.status}</span></td><td><button className="row-more" aria-label="Aksi lead"><MoreHorizontal size={18}/></button></td></tr>)}
              {filteredLeads.length === 0 && <tr><td colSpan={6} className="empty-state">Tidak ada lead yang cocok dengan pencarian.</td></tr>}
            </tbody></table></div>
            <div className="table-footer"><span>Menampilkan <b>{filteredLeads.length}</b> dari <b>{leads.length}</b> data contoh</span><button onClick={() => { setQuery(""); setStatusFilter("Semua status"); }}>Reset filter</button></div>
          </section>
          <footer className="page-footer"><span>© 2026 Happy Dental Clinic · CRM & Marketing Attribution</span><span><i/> Seluruh waktu menggunakan WIB <Clock3 size={13}/></span></footer>
        </>}
        </div>
      </main>

      {showNewLead && <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowNewLead(false); }}><form className="modal" onSubmit={addDemoLead}><div className="modal-head"><div><h2>Tambah lead</h2><p>Input lead secara manual untuk demo antarmuka.</p></div><button type="button" className="icon-button" onClick={() => setShowNewLead(false)} aria-label="Tutup"><X size={18}/></button></div><label>Nama calon pasien<input name="name" placeholder="Contoh: Andi Pratama" required/></label><label>Cabang<select name="branch"><option>Jakarta Selatan</option><option>Bekasi</option><option>Depok</option><option>Tangerang</option></select></label><div className="modal-actions"><button type="button" className="button button-light" onClick={() => setShowNewLead(false)}>Batal</button><button className="button button-primary" type="submit"><Plus size={16}/> Simpan demo</button></div><small>Data ini hanya disimpan sementara di browser dan tidak dikirim ke server.</small></form></div>}
    </div>
  );
}

function StatCard({ label, value, change, positive, detail, icon, tone }: { label: string; value: string; change: string; positive: boolean; detail: string; icon: ReactNode; tone: string }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><div className={`stat-icon ${tone}`}>{icon}</div></div><div className="stat-value">{value}</div><div className="stat-bottom"><span className={positive ? "trend-up" : "trend-down"}>{positive ? <ArrowUpRight size={14}/> : <ArrowDownRight size={14}/>} {change}</span><small>{detail}</small></div></div>;
}
function FunnelRow({ label, value, percent, color }: { label: string; value: string; percent: number; color: string }) {
  return <div className="funnel-row"><div className="funnel-meta"><span>{label}</span><b>{value}</b></div><div className="funnel-track"><div className={`funnel-fill ${color}`} style={{ width: `${percent}%` }}/></div></div>;
}
function SourceBar({ label, value, width, color }: { label: string; value: string; width: number; color: string }) {
  return <div className="source-row"><div className="source-meta"><span><i className={color}/>{label}</span><b>{value}</b></div><div className="source-track"><div className={color} style={{ width: `${width}%` }}/></div></div>;
}

export default App;