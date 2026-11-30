import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const allowedRoles = new Set([
  "super_admin", "marketing_manager", "marketing_staff",
  "branch_manager", "branch_admin", "finance", "management",
]);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = request.headers.get("Authorization");
  if (!authorization) return json({ error: "Unauthorized" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKeys = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  const publishableKey = (publishableKeys ? JSON.parse(publishableKeys).default : null)
    ?? Deno.env.get("SUPABASE_ANON_KEY")
    ?? Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const secretKey = (secretKeys ? JSON.parse(secretKeys).default : null)
    ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
    ?? Deno.env.get("SUPABASE_SECRET_KEY");
  if (!supabaseUrl || !publishableKey || !secretKey) {
    return json({ error: "Konfigurasi Supabase Edge Function belum lengkap." }, 500);
  }

  const callerClient = createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: callerData, error: callerError } = await callerClient.auth.getUser();
  if (callerError || !callerData.user) return json({ error: "Sesi tidak valid." }, 401);

  const { data: callerProfile, error: profileError } = await callerClient
    .from("user_profiles").select("role,is_active").eq("user_id", callerData.user.id).maybeSingle();
  if (profileError || callerProfile?.role !== "super_admin" || callerProfile?.is_active !== true) {
    return json({ error: "Hanya Super Admin aktif yang dapat mengundang staf." }, 403);
  }

  let body: { full_name?: string; email?: string; role?: string; branch_id?: string | null };
  try { body = await request.json(); } catch { return json({ error: "Format request tidak valid." }, 400); }

  const fullName = String(body.full_name ?? "").trim();
  const email = String(body.email ?? "").trim().toLowerCase();
  const role = String(body.role ?? "");
  const branchId = body.branch_id || null;

  if (fullName.length < 2 || fullName.length > 120) return json({ error: "Nama harus berisi 2–120 karakter." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return json({ error: "Alamat email tidak valid." }, 400);
  if (!allowedRoles.has(role)) return json({ error: "Role tidak dikenal." }, 400);
  if ((role === "branch_manager" || role === "branch_admin") && !branchId) {
    return json({ error: "Role cabang wajib memiliki branch_id." }, 400);
  }

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  if (branchId) {
    const { data: branch, error: branchError } = await admin.from("branches")
      .select("id,is_active").eq("id", branchId).maybeSingle();
    if (branchError || !branch || !branch.is_active) return json({ error: "Cabang tidak ditemukan atau nonaktif." }, 400);
  }

  const appUrl = Deno.env.get("APP_URL");
  const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName },
    ...(appUrl ? { redirectTo: appUrl } : {}),
  });
  if (inviteError || !inviteData.user) {
    return json({ error: inviteError?.message ?? "Undangan tidak dapat dibuat." }, 400);
  }

  const { error: insertError } = await admin.from("user_profiles").insert({
    user_id: inviteData.user.id,
    full_name: fullName,
    email,
    role,
    branch_id: branchId,
    is_active: true,
  });
  if (insertError) {
    return json({
      error: "Undangan email sudah dibuat, tetapi profil staf gagal disimpan. Hubungi administrator untuk menyelesaikan profil.",
      user_id: inviteData.user.id,
      detail: insertError.message,
    }, 500);
  }

  return json({ ok: true, user_id: inviteData.user.id });
});
