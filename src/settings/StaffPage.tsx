import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { CheckCircle2, CircleAlert, Mail, Pencil, Plus, RefreshCw, Search, ShieldCheck, UserRound, X } from "lucide-react";
import { supabase } from "../lib/supabase";

type Role = "super_admin" | "marketing_manager" | "marketing_staff" | "branch_manager" | "branch_admin" | "finance" | "management";
type Staff = { user_id: string; full_name: string; email: string | null; role: Role; branch_id: string | null; is_active: boolean; created_at: string };
type Branch = { id: string; name: string; is_active: boolean };

const roles: { value: Role; label: string }[] = [
  { value: "super_admin", label: "Super Admin" },
  { value: "marketing_manager", label: "Marketing Manager" },
  { value: "marketing_staff", label: "Marketing Staff" },
  { value: "branch_manager", label: "Branch Manager" },
  { value: "branch_admin", label: "Branch Admin" },
  { value: "finance", label: "Finance" },
  { value: "management", label: "Management" },
];

const roleLabel = (role: Role) => roles.find((item) => item.value === role)?.label ?? role;

export default function StaffPage() {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Staff | null>(null);
  const [form, setForm] = useState({ full_name: "", email: "", role: "marketing_staff" as Role, branch_id: "" });

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError("");
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      setError("Sesi tidak dapat diverifikasi. Silakan masuk kembali.");
      setLoading(false);
      return;
    }
    setCurrentUserId(authData.user.id);
    const { data: ownProfile, error: ownError } = await supabase.from("user_profiles")
      .select("role,is_active").eq("user_id", authData.user.id).maybeSingle();
    const allowed = !ownError && ownProfile?.role === "super_admin" && ownProfile?.is_active === true;
    setIsSuperAdmin(allowed);
    if (!allowed) {
      setStaff([]);
      setBranches([]);
      setError("Halaman manajemen staf hanya dapat diakses oleh Super Admin aktif.");
      setLoading(false);
      return;
    }
    const [staffResult, branchResult] = await Promise.all([
      supabase.from("user_profiles").select("user_id,full_name,email,role,branch_id,is_active,created_at").order("created_at", { ascending: false }),
      supabase.from("branches").select("id,name,is_active").order("name"),
    ]);
    if (staffResult.error) setError(staffResult.error.message);
    if (branchResult.error) setError(branchResult.error.message);
    setStaff((staffResult.data ?? []) as Staff[]);
    setBranches((branchResult.data ?? []) as Branch[]);
    setLoading(false);
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  const branchMap = useMemo(() => new Map(branches.map((branch) => [branch.id, branch.name])), [branches]);
  const filtered = staff.filter((person) =>
    [person.full_name, person.email ?? "", roleLabel(person.role), branchMap.get(person.branch_id ?? "") ?? ""]
      .join(" ").toLowerCase().includes(query.toLowerCase())
  );

  function openInvite() {
    setEditing(null);
    setForm({ full_name: "", email: "", role: "marketing_staff", branch_id: "" });
    setError("");
    setModalOpen(true);
  }

  function openEdit(person: Staff) {
    if (person.user_id === currentUserId) {
      setError("Perubahan role akun yang sedang digunakan tidak diizinkan. Minta Super Admin lain untuk mengubahnya.");
      return;
    }
    setEditing(person);
    setForm({ full_name: person.full_name, email: person.email ?? "", role: person.role, branch_id: person.branch_id ?? "" });
    setError("");
    setModalOpen(true);
  }

  async function saveStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !isSuperAdmin) return;
    setSaving(true);
    setError("");
    if ((form.role === "branch_manager" || form.role === "branch_admin") && !form.branch_id) {
      setError("Pilih cabang untuk role Branch Manager atau Branch Admin.");
      setSaving(false);
      return;
    }
    if (editing) {
      if (editing.user_id === currentUserId) {
        setError("Akun yang sedang digunakan tidak dapat mengubah role sendiri.");
        setSaving(false);
        return;
      }
      const activeSuperAdmins = staff.filter((person) => person.role === "super_admin" && person.is_active).length;
      if (editing.role === "super_admin" && editing.is_active && activeSuperAdmins <= 1 && form.role !== "super_admin") {
        setError("Organisasi harus memiliki minimal satu Super Admin aktif.");
        setSaving(false);
        return;
      }
      const { error: updateError } = await supabase.from("user_profiles").update({
        full_name: form.full_name.trim(),
        role: form.role,
        branch_id: form.branch_id || null,
      }).eq("user_id", editing.user_id);
      if (updateError) {
        setError(updateError.message);
        setSaving(false);
        return;
      }
      setNotice("Profil dan hak akses staf berhasil diperbarui.");
    } else {
      const { error: inviteError } = await supabase.functions.invoke("invite-staff", {
        body: {
          full_name: form.full_name.trim(),
          email: form.email.trim().toLowerCase(),
          role: form.role,
          branch_id: form.branch_id || null,
        },
      });
      if (inviteError) {
        setError(inviteError.message || "Undangan gagal dikirim. Pastikan Edge Function invite-staff sudah di-deploy.");
        setSaving(false);
        return;
      }
      setNotice("Undangan staf berhasil diproses. Minta staf memeriksa email untuk mengatur password.");
    }
    setModalOpen(false);
    setSaving(false);
    await loadData();
  }

  async function toggleStatus(person: Staff) {
    if (!supabase || !isSuperAdmin) return;
    if (person.user_id === (await supabase.auth.getUser()).data.user?.id) {
      setError("Akun yang sedang digunakan tidak dapat dinonaktifkan dari halaman ini.");
      return;
    }
    if (person.role === "super_admin" && person.is_active && staff.filter((item) => item.role === "super_admin" && item.is_active).length <= 1) {
      setError("Super Admin aktif terakhir tidak dapat dinonaktifkan.");
      return;
    }
    const { error: updateError } = await supabase.from("user_profiles")
      .update({ is_active: !person.is_active }).eq("user_id", person.user_id);
    if (updateError) { setError(updateError.message); return; }
    setNotice(person.is_active ? "Akses staf dinonaktifkan." : "Akses staf diaktifkan kembali.");
    await loadData();
  }

  return (
    <section className="staff-page">
      <div className="page-heading staff-page-heading">
        <div><div className="eyebrow">PENGATURAN <span>•</span> ORGANISASI</div><h1>Manajemen Staf</h1><p>Undang staf, atur peran, dan batasi akses berdasarkan cabang.</p></div>
        <div className="heading-actions">
          <button className="button button-light" onClick={() => void loadData()}><RefreshCw size={15}/> Muat ulang</button>
          {isSuperAdmin && <button className="button button-primary" onClick={openInvite}><Plus size={16}/> Undang staf</button>}
        </div>
      </div>

      {notice && <div className="staff-notice"><CheckCircle2 size={16}/><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Tutup"><X size={15}/></button></div>}
      {error && <div className="staff-error"><CircleAlert size={16}/><span>{error}</span><button onClick={() => setError("")} aria-label="Tutup"><X size={15}/></button></div>}

      <div className="staff-summary">
        <div className="staff-summary-icon"><UserRound size={20}/></div>
        <div><strong>{staff.length}</strong><span>Total akun staf</span></div>
        <div className="staff-summary-divider"/>
        <div><strong>{staff.filter((person) => person.is_active).length}</strong><span>Akses aktif</span></div>
        <div className="staff-summary-divider"/>
        <div><strong>{staff.filter((person) => !person.is_active).length}</strong><span>Nonaktif</span></div>
      </div>

      <div className="panel staff-table-panel">
        <div className="staff-toolbar">
          <div><h2>Daftar staf</h2><p>Informasi akun dan hak akses organisasi.</p></div>
          <label className="staff-search"><Search size={15}/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama, email, role, atau cabang"/></label>
        </div>
        {loading ? <div className="staff-empty">Memuat data staf…</div> : filtered.length === 0 ? (
          <div className="staff-empty"><UserRound size={27}/><strong>{query ? "Staf tidak ditemukan" : "Belum ada data staf"}</strong><span>{query ? "Coba kata kunci pencarian lain." : "Undang staf pertama untuk mulai mengatur akses."}</span>{!query && isSuperAdmin && <button className="button button-primary" onClick={openInvite}><Plus size={15}/> Undang staf</button>}</div>
        ) : (
          <div className="table-wrap"><table className="staff-table"><thead><tr><th>NAMA STAF</th><th>EMAIL</th><th>ROLE</th><th>CABANG</th><th>STATUS</th><th>AKSI</th></tr></thead><tbody>
            {filtered.map((person) => <tr key={person.user_id}>
              <td><div className="staff-person"><span className="staff-avatar">{person.full_name.slice(0, 1).toUpperCase()}</span><strong>{person.full_name}</strong></div></td>
              <td><span className="staff-email">{person.email || "Email belum tercatat"}</span></td>
              <td><span className="staff-role">{roleLabel(person.role)}</span></td>
              <td><span className="staff-branch">{person.branch_id ? branchMap.get(person.branch_id) ?? "Cabang tidak ditemukan" : "Semua cabang"}</span></td>
              <td><span className={`staff-status ${person.is_active ? "active" : "inactive"}`}><i/>{person.is_active ? "Aktif" : "Nonaktif"}</span></td>
              <td><div className="staff-actions"><button title={person.user_id === currentUserId ? "Akun sendiri tidak dapat diedit di sini" : "Edit hak akses"} onClick={() => openEdit(person)} disabled={person.user_id === currentUserId}><Pencil size={14}/> Edit</button><button onClick={() => void toggleStatus(person)} disabled={person.user_id === currentUserId || (person.role === "super_admin" && person.is_active && staff.filter((item) => item.role === "super_admin" && item.is_active).length <= 1)}>{person.user_id === currentUserId ? "Akun sendiri" : person.is_active ? "Nonaktifkan" : "Aktifkan"}</button></div></td>
            </tr>)}
          </tbody></table></div>
        )}
        <div className="staff-table-footer"><span>Menampilkan <b>{filtered.length}</b> dari <b>{staff.length}</b> akun staf</span><span><ShieldCheck size={13}/> Akses dikelola Super Admin</span></div>
      </div>

      <div className="staff-security-note"><ShieldCheck size={15}/> Penonaktifan akun membatasi akses aplikasi setelah sesi diperbarui. Untuk pemutusan sesi seketika, diperlukan pengaturan tambahan pada kebijakan sesi Supabase.</div>

      {modalOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}>
        <form className="modal staff-modal" onSubmit={saveStaff}>
          <div className="modal-head"><div><h2>{editing ? "Edit staf" : "Undang staf baru"}</h2><p>{editing ? "Perbarui peran dan cakupan cabang." : "Undangan aktivasi akan dikirim ke email staf."}</p></div><button type="button" className="icon-button" onClick={() => setModalOpen(false)} aria-label="Tutup"><X size={18}/></button></div>
          <label>Nama lengkap<input value={form.full_name} onChange={(event) => setForm((current) => ({ ...current, full_name: event.target.value }))} placeholder="Nama staf" maxLength={120} required/></label>
          <label>Email kerja<input type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} placeholder="nama@klinik.com" disabled={Boolean(editing)} required/></label>
          <label>Role<select value={form.role} onChange={(event) => setForm((current) => ({ ...current, role: event.target.value as Role }))}>{roles.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}</select></label>
          <label>Cabang<select value={form.branch_id} onChange={(event) => setForm((current) => ({ ...current, branch_id: event.target.value }))}><option value="">Semua cabang / tidak ditentukan</option>{branches.filter((branch) => branch.is_active).map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
          {error && <div className="auth-message">{error}</div>}
          <div className="modal-actions"><button type="button" className="button button-light" onClick={() => setModalOpen(false)}>Batal</button><button className="button button-primary" type="submit" disabled={saving}>{saving ? "Memproses…" : editing ? "Simpan perubahan" : <><Mail size={15}/> Kirim undangan</>}</button></div>
        </form>
      </div>}
    </section>
  );
}
