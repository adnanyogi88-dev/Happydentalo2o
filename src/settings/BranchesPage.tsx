import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Building2, CheckCircle2, CircleAlert, MapPin, Pencil, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { supabase } from "../lib/supabase";

type Branch = { id: string; code: string; name: string; city: string | null; is_active: boolean; created_at: string };

export default function BranchesPage() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Branch | null>(null);
  const [form, setForm] = useState({ code: "", name: "", city: "" });

  const loadBranches = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError("");
    const [{ data: authData, error: authError }, { data, error: branchError }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from("branches").select("id, code, name, city, is_active, created_at").order("created_at", { ascending: false }),
    ]);
    if (authError) setError("Sesi pengguna tidak dapat diverifikasi. Silakan masuk kembali.");
    if (branchError) setError(branchError.message);
    const userId = authData.user?.id;
    if (userId) {
      const { data: profile } = await supabase.from("user_profiles").select("role, is_active").eq("user_id", userId).maybeSingle();
      setIsSuperAdmin(profile?.role === "super_admin" && profile?.is_active === true);
    } else {
      setIsSuperAdmin(false);
    }
    setBranches((data ?? []) as Branch[]);
    setLoading(false);
  }, []);

  useEffect(() => { void loadBranches(); }, [loadBranches]);

  const filtered = branches.filter((branch) =>
    [branch.code, branch.name, branch.city ?? ""].join(" ").toLowerCase().includes(query.toLowerCase())
  );

  function openCreate() {
    setEditing(null);
    setForm({ code: "", name: "", city: "" });
    setError("");
    setModalOpen(true);
  }

  function openEdit(branch: Branch) {
    setEditing(branch);
    setForm({ code: branch.code, name: branch.name, city: branch.city ?? "" });
    setError("");
    setModalOpen(true);
  }

  async function saveBranch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !isSuperAdmin) return;
    setSaving(true);
    setError("");
    const payload = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      city: form.city.trim() || null,
    };
    const result = editing
      ? await supabase.from("branches").update(payload).eq("id", editing.id)
      : await supabase.from("branches").insert(payload);
    if (result.error) {
      setError(result.error.code === "23505" ? "Kode cabang sudah digunakan. Gunakan kode yang berbeda." : result.error.message);
      setSaving(false);
      return;
    }
    setModalOpen(false);
    setNotice(editing ? "Data cabang berhasil diperbarui." : "Cabang baru berhasil ditambahkan.");
    setSaving(false);
    await loadBranches();
  }

  async function toggleStatus(branch: Branch) {
    if (!supabase || !isSuperAdmin) return;
    const { error: updateError } = await supabase.from("branches").update({ is_active: !branch.is_active }).eq("id", branch.id);
    if (updateError) { setError(updateError.message); return; }
    setNotice(branch.is_active ? "Cabang berhasil dinonaktifkan." : "Cabang berhasil diaktifkan.");
    await loadBranches();
  }

  async function deleteBranch(branch: Branch) {
    if (!supabase || !isSuperAdmin) return;
    const confirmed = window.confirm(`Hapus cabang "${branch.name}"? Cabang yang sudah dipakai oleh data lead, booking, kunjungan, atau transaksi tidak dapat dihapus.`);
    if (!confirmed) return;
    const { error: deleteError } = await supabase.from("branches").delete().eq("id", branch.id);
    if (deleteError) {
      setError(deleteError.code === "23503" ? "Cabang tidak dapat dihapus karena sudah terhubung dengan data operasional. Nonaktifkan cabang sebagai gantinya." : deleteError.message);
      return;
    }
    setNotice("Cabang berhasil dihapus.");
    await loadBranches();
  }

  return (
    <section className="branch-page">
      <div className="page-heading branch-page-heading">
        <div><div className="eyebrow">PENGATURAN <span>•</span> ORGANISASI</div><h1>Manajemen Cabang</h1><p>Kelola lokasi klinik dan status operasional setiap cabang.</p></div>
        <div className="heading-actions">
          <button className="button button-light" onClick={() => void loadBranches()}><RefreshCw size={15}/> Muat ulang</button>
          {isSuperAdmin && <button className="button button-primary" onClick={openCreate}><Plus size={16}/> Tambah cabang</button>}
        </div>
      </div>

      {notice && <div className="branch-notice"><CheckCircle2 size={16}/><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Tutup"><X size={15}/></button></div>}
      {error && <div className="branch-error"><CircleAlert size={16}/><span>{error}</span><button onClick={() => setError("")} aria-label="Tutup"><X size={15}/></button></div>}

      <div className="branch-summary">
        <div className="branch-summary-icon"><Building2 size={20}/></div>
        <div><strong>{branches.length}</strong><span>Total cabang terdaftar</span></div>
        <div className="branch-summary-divider"/>
        <div><strong>{branches.filter((branch) => branch.is_active).length}</strong><span>Cabang aktif</span></div>
        <div className="branch-summary-divider"/>
        <div><strong>{branches.filter((branch) => !branch.is_active).length}</strong><span>Nonaktif</span></div>
      </div>

      <div className="panel branch-table-panel">
        <div className="branch-toolbar">
          <div><h2>Daftar cabang</h2><p>Data tersimpan langsung di database Happy Dental.</p></div>
          <label className="branch-search"><Search size={15}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari kode, nama, atau kota"/></label>
        </div>
        {loading ? <div className="branch-empty">Memuat data cabang…</div> : filtered.length === 0 ? (
          <div className="branch-empty"><Building2 size={27}/><strong>{query ? "Cabang tidak ditemukan" : "Belum ada cabang"}</strong><span>{query ? "Coba kata kunci pencarian lain." : "Tambahkan cabang pertama untuk mulai mengatur organisasi klinik."}</span>{!query && isSuperAdmin && <button className="button button-primary" onClick={openCreate}><Plus size={15}/> Tambah cabang pertama</button>}</div>
        ) : (
          <div className="table-wrap"><table className="branch-table"><thead><tr><th>KODE</th><th>NAMA CABANG</th><th>KOTA</th><th>STATUS</th>{isSuperAdmin && <th>AKSI</th>}</tr></thead><tbody>
            {filtered.map((branch) => <tr key={branch.id}>
              <td><span className="branch-code">{branch.code}</span></td>
              <td><div className="branch-name-cell"><span className="branch-building"><Building2 size={16}/></span><strong>{branch.name}</strong></div></td>
              <td><span className="branch-city"><MapPin size={13}/>{branch.city || "Belum diisi"}</span></td>
              <td><span className={`branch-status ${branch.is_active ? "active" : "inactive"}`}><i/>{branch.is_active ? "Aktif" : "Nonaktif"}</span></td>
              {isSuperAdmin && <td><div className="branch-actions"><button title="Edit cabang" onClick={() => openEdit(branch)}><Pencil size={15}/></button><button title={branch.is_active ? "Nonaktifkan" : "Aktifkan"} onClick={() => void toggleStatus(branch)}>{branch.is_active ? "Nonaktifkan" : "Aktifkan"}</button><button className="danger" title="Hapus cabang" onClick={() => void deleteBranch(branch)}><Trash2 size={15}/></button></div></td>}
            </tr>)}
          </tbody></table></div>
        )}
        <div className="branch-table-footer"><span>Menampilkan <b>{filtered.length}</b> dari <b>{branches.length}</b> cabang</span><span>Database Supabase · Akses terkontrol</span></div>
      </div>

      {!isSuperAdmin && <div className="branch-permission-note"><CircleAlert size={15}/> Anda dapat melihat cabang sesuai hak akses, tetapi hanya Super Admin yang dapat mengubah data cabang.</div>}

      {modalOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}>
        <form className="modal" onSubmit={saveBranch}>
          <div className="modal-head"><div><h2>{editing ? "Edit cabang" : "Tambah cabang"}</h2><p>Masukkan informasi dasar lokasi klinik.</p></div><button type="button" className="icon-button" onClick={() => setModalOpen(false)} aria-label="Tutup"><X size={18}/></button></div>
          <label>Kode cabang<input value={form.code} onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))} placeholder="Contoh: JKT01" maxLength={12} required/></label>
          <label>Nama cabang<input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder="Contoh: Happy Dental Jakarta Selatan" maxLength={120} required/></label>
          <label>Kota<input value={form.city} onChange={(event) => setForm((current) => ({ ...current, city: event.target.value }))} placeholder="Contoh: Jakarta Selatan" maxLength={100}/></label>
          {error && <div className="auth-message">{error}</div>}
          <div className="modal-actions"><button type="button" className="button button-light" onClick={() => setModalOpen(false)}>Batal</button><button className="button button-primary" type="submit" disabled={saving}>{saving ? "Menyimpan…" : "Simpan cabang"}</button></div>
        </form>
      </div>}
    </section>
  );
}
