import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Branch = { id: string; code: string; name: string };

export const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
export const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

export const CHANNEL_LABEL: Record<string, string> = {
  META_ADS: "Meta Ads", GOOGLE_ADS: "Google Ads", LINKTREE: "Linktree", TIKTOK: "TikTok", OTHER: "Lainnya",
};

export const fmt = (v: number) => new Intl.NumberFormat("id-ID").format(Math.round(v));
export const rp = (v: number | null | undefined) => (v ? `Rp ${fmt(Number(v))}` : "—");
export const rpShort = (v: number) =>
  v >= 1_000_000 ? `Rp ${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(v / 1_000_000)} jt` : `Rp ${fmt(v)}`;
export const dateId = (d: string | null) =>
  d ? new Date(d + (d.length === 10 ? "T00:00:00" : "")).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" }) : "—";
export const dateTimeId = (d: string) =>
  new Date(d).toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Month range [start, nextStart) as YYYY-MM-DD strings. */
export function monthRange(year: number, month: number) {
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  return { start, next };
}

export function useBranches() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState("");
  useEffect(() => {
    if (!supabase) return;
    void supabase.from("branches").select("id, code, name").eq("is_active", true).order("name").then(({ data }) => {
      setBranches(data ?? []);
      if (data?.length) setBranchId((current) => current || data[0].id);
    });
  }, []);
  return { branches, branchId, setBranchId };
}

export async function currentUserId() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}
