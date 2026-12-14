import readXlsxFile, { readSheetNames } from "read-excel-file";
import { MONTHS } from "./crm";

export type RecapRow = {
  date: string; name: string; phone: string | null; channel: string | null;
  prospect: boolean; deal: boolean; treatment: string | null; revenue: number | null;
};
export type ParsedRecap = { rows: RecapRow[]; warnings: string[]; sheets: string[] };

const CHANNELS: Record<string, string> = {
  "META ADS": "META_ADS", "GOOGLE ADS": "GOOGLE_ADS", LINKTREE: "LINKTREE", TIKTOK: "TIKTOK",
};

function phone(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  let d = String(typeof v === "number" ? Math.round(v) : v).replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("0")) d = "62" + d.slice(1);
  else if (d.startsWith("8")) d = "62" + d;
  return d;
}

function money(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return v;
  const m = String(v).match(/^\s*([\d.,]+)/);
  return m ? Number(m[1].replace(/[.,]/g, "")) || null : null;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * Reads the clinic's monthly WhatsApp recap workbook (one tab per month: Januari … Desember,
 * columns TANGGAL CHAT, NAMA, NO WHATSAPP, CHANNEL, PROSPECT, DEAL, TINDAKAN, REVENUE).
 * Empty date cells carry the date from the row above, like the clinic fills it in.
 */
export async function parseRecapWorkbook(file: File, year: number): Promise<ParsedRecap> {
  const names = await readSheetNames(file);
  const warnings: string[] = [];
  const rows: RecapRow[] = [];
  const sheets: string[] = [];

  for (const sheet of names) {
    const monthIndex = MONTHS.findIndex((m) => m.toLowerCase() === sheet.trim().toLowerCase());
    if (monthIndex < 0) continue;
    sheets.push(sheet);
    const data = await readXlsxFile(file, { sheet });
    let current: Date | null = null;
    let fixed = 0;
    for (const raw of data.slice(1)) {
      const [d, name, wa, ch, pr, dl, act, rev] = raw as unknown[];
      if (d instanceof Date && !Number.isNaN(d.getTime())) current = d;
      else if (typeof d === "number" && d > 40000 && d < 60000) current = new Date(Math.round((d - 25569) * 86400000) + new Date().getTimezoneOffset() * 60000);
      else if (typeof d === "string" && /^\d{1,2}[/-]\d{1,2}[/-]\d{4}$/.test(d.trim())) {
        const [dd, mm, yy] = d.trim().split(/[/-]/).map(Number); current = new Date(yy, mm - 1, dd);
      }
      if (!name && !wa && !ch) continue;
      let date = current;
      if (!date || date.getMonth() !== monthIndex) { date = new Date(year, monthIndex, 1); fixed++; }
      else if (date.getFullYear() !== year) date = new Date(year, monthIndex, date.getDate());
      const chKey = typeof ch === "string" ? ch.trim().toUpperCase() : "";
      rows.push({
        date: iso(date),
        name: name ? String(name).trim() : "",
        phone: phone(wa),
        channel: CHANNELS[chKey] ?? (chKey ? "OTHER" : null),
        prospect: String(pr ?? "").trim().toUpperCase() === "YES",
        deal: String(dl ?? "").trim().toUpperCase() === "YES",
        treatment: act ? String(act).trim() : null,
        revenue: money(rev),
      });
    }
    if (fixed) warnings.push(`${sheet}: ${fixed} baris tanpa tanggal valid diberi tanggal terdekat di bulan ${sheet}.`);
  }
  if (!sheets.length) warnings.push("Tidak ada tab bernama bulan (Januari … Desember) di file ini.");
  const noChannel = rows.filter((r) => !r.channel).length;
  if (noChannel) warnings.push(`${noChannel} baris tanpa CHANNEL tetap diimpor, tapi tidak dihitung di laporan per kanal.`);
  return { rows, warnings, sheets };
}
