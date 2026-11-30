import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import "../auth.css";

type StaffProfile = {
  user_id: string;
  full_name: string;
  role: string;
  branch_id: string | null;
  is_active: boolean;
};

type AuthGateProps = { children: ReactNode };

export default function AuthGate({ children }: AuthGateProps) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileError, setProfileError] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [resetMode, setResetMode] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let alive = true;

    async function loadProfile(userId: string) {
      const { data, error } = await supabase!
        .from("user_profiles")
        .select("user_id, full_name, role, branch_id, is_active")
        .eq("user_id", userId)
        .maybeSingle();

      if (!alive) return;
      if (error) {
        setProfileError("Profil staf gagal dimuat. Periksa koneksi database dan kebijakan akses.");
        setProfile(null);
        return;
      }
      if (!data) {
        setProfileError("Akun berhasil masuk, tetapi profil staf belum dibuat. Minta Super Admin mengaktifkan akun ini.");
        setProfile(null);
        return;
      }
      if (!data.is_active) {
        setProfileError("Akun ini sedang dinonaktifkan. Hubungi Super Admin.");
        setProfile(null);
        return;
      }
      setProfileError("");
      setProfile(data as StaffProfile);
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (!nextSession) {
        setProfile(null);
        setProfileError("");
        setLoading(false);
        return;
      }
      setLoading(true);
      window.setTimeout(() => {
        void loadProfile(nextSession.user.id).finally(() => {
          if (alive) setLoading(false);
        });
      }, 0);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!alive) return;
      if (error) setMessage("Tidak dapat memeriksa sesi. Silakan muat ulang halaman.");
      setSession(data.session);
      if (!data.session) {
        setLoading(false);
        return;
      }
      void loadProfile(data.session.user.id).finally(() => {
        if (alive) setLoading(false);
      });
    });

    return () => {
      alive = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setMessage("");

    if (resetMode) {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      });
      setMessage(error ? error.message : "Jika email terdaftar, tautan reset password akan dikirim.");
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setMessage("Email atau password tidak sesuai, atau akun belum diaktifkan.");
    }

    setBusy(false);
  }

  async function handleSignOut() {
    if (supabase) await supabase.auth.signOut();
  }

  if (!isSupabaseConfigured || !supabase) {
    return (
      <AuthMessage
        title="Hubungkan Supabase"
        description="Autentikasi belum aktif karena environment variables Cloudflare Pages belum diisi."
        detail="Tambahkan VITE_SUPABASE_URL dan VITE_SUPABASE_PUBLISHABLE_KEY pada Settings → Environment variables, lalu jalankan deployment baru."
      />
    );
  }

  if (loading) {
    return <div className="auth-screen"><div className="auth-card auth-loading">Memeriksa sesi Happy Dental…</div></div>;
  }

  if (session && profile && !profileError) {
    return (
      <>
        <div className="auth-session-bar">
          <span>{profile.full_name} · {profile.role.replaceAll("_", " ")}</span>
          <button onClick={handleSignOut}>Keluar</button>
        </div>
        {children}
      </>
    );
  }

  if (session && profileError) {
    return (
      <AuthMessage
        title="Akses belum diaktifkan"
        description={profileError}
        detail="Sesi login sudah terdeteksi, tetapi dashboard hanya dapat dibuka oleh staf yang memiliki profil aktif."
        action={<button className="auth-secondary" onClick={handleSignOut}>Keluar dari akun</button>}
      />
    );
  }

  return (
    <div className="auth-screen">
      <form className="auth-card" onSubmit={handleSubmit}>
        <div className="auth-brand"><span className="auth-mark">HD</span><div><b>happy<span>dental</span></b><small>CLINIC MANAGEMENT</small></div></div>
        <div className="auth-kicker">SECURE STAFF ACCESS</div>
        <h1>{resetMode ? "Reset password" : "Masuk ke Happy Dental"}</h1>
        <p className="auth-description">{resetMode ? "Masukkan email akun staf untuk menerima tautan reset password." : "Gunakan akun staf yang telah diaktifkan oleh Super Admin."}</p>
        <label>Email kerja<input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nama@klinik.com" autoComplete="username" required /></label>
        {!resetMode && <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Masukkan password" autoComplete="current-password" required /></label>}
        {message && <div className="auth-message" role="status">{message}</div>}
        <button className="auth-primary" type="submit" disabled={busy}>{busy ? "Memproses…" : resetMode ? "Kirim tautan reset" : "Masuk"}</button>
        <button className="auth-link" type="button" onClick={() => { setResetMode(!resetMode); setMessage(""); }}>{resetMode ? "Kembali ke halaman masuk" : "Lupa password?"}</button>
        <div className="auth-footnote"><span/> Akses dibatasi berdasarkan peran dan cabang.</div>
      </form>
    </div>
  );
}

function AuthMessage({ title, description, detail, action }: { title: string; description: string; detail: string; action?: ReactNode }) {
  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand"><span className="auth-mark">HD</span><div><b>happy<span>dental</span></b><small>CLINIC MANAGEMENT</small></div></div>
        <div className="auth-kicker">SETUP REQUIRED</div>
        <h1>{title}</h1>
        <p className="auth-description">{description}</p>
        <div className="auth-message">{detail}</div>
        {action}
      </div>
    </div>
  );
}
