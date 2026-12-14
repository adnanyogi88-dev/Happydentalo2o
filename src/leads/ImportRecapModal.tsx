import { useMemo, useState } from "react";
import { CircleAlert, FileSpreadsheet, X } from "lucide-react";
import { supabase } from "../lib/supabase";
import { CHANNEL_LABEL, MONTHS, fmt, type Branch } from "../lib/crm";
import { parseRecapWorkbook, type ParsedRecap } from "../lib/recapExcel";

type Props = { branches: Branch[]; defaultBranch: string; onClose: () => void; onDone: (message: string) => void };

export default function ImportRecapModal({ branches, defaultBranch, onClose, onDone }: Props) {
  const [branchId, setBranchId] = useState(defaultBranch);
  const [year, setYear] = useState(new Date().getFullYear());
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedRecap | null>(null);
  const [months, setMonths] = useState<number[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function read(f: File, y = year) {
    setError(""); setParsed(null); setBusy("Membaca file…");
    try {
      const p = await parseRecapWorkbook(f, y);
      setParsed(p);
      setMonths([...new Set(p.rows.map((r) => Number(r.date.slice(5, 7))))].sort((a, b) => a - b));
    } catch (e) {
      setError(e instanceof Error ? `File tidak bisa dibaca: ${e.message}` : "File tidak bisa dibaca.");
    }
    setBusy("");
  }

  const summary = useMemo(() => {
    if (!parsed) return [];
    return MONTHS.map((name, i) => {
      const r = parsed.rows.filter((x) => Number(x.date.slice(5, 7)) === i + 1);
      const by = (ch: string) => r.filter((x) => x.channel === ch).length;
      return { m: i + 1, name, total: r.length, meta: by("META_ADS"), google: by("GOOGLE_ADS"),
        deal: r.filter((x) => x.prospect && x.deal).length, revenue: r.reduce((s, x) => s + (x.revenue ?? 0), 0) };
    }).filter((s) => s.total > 0);
  }, [parsed]);

  async function run() {
    if (!supabase || !parsed || !branchId || !months.length) return;
    setError("");
    let inserted = 0, deleted = 0, kept = 0;
    for (const m of months) {
      setBusy(`Mengimpor ${MONTHS[m - 1]}…`);
      const rows = parsed.rows.filter((r) => Number(r.date.slice(5, 7)) === m);
      const { data, error: e } = await supabase.rpc("import_branch_recap", { p_branch: branchId, p_rows: rows, p_source: file?.name ?? "upload" });
      if (e) { setError(`${MONTHS[m - 1]}: ${e.message}`); setBusy(""); return; }
      const d = data as { inserted: number; deleted: number; kept: number };
      inserted += d.inserted; deleted += d.deleted; kept += d.kept;
    }
    setBusy("");
    onDone(`Impor selesai: ${fmt(inserted)} lead masuk untuk ${months.length} bulan (${fmt(deleted)} data lama diganti${kept ? `, ${fmt(kept)} lead yang sudah punya booking/transaksi dipertahankan` : ""}).`);
  }

  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <form className="modal lp-import" onSubmit={(e) => { e.preventDefault(); void run(); }}>
      <div className="modal-head"><div><h2>Impor Excel rekap WhatsApp</h2><p>Format file "ADS – NAMA CABANG": satu tab per bulan (Januari … Desember).</p></div><button type="button" className="icon-button" onClick={onClose} disabled={!!busy} aria-label="Tutup"><X size={18}/></button></div>
      {error && <div className="branch-error"><CircleAlert size={16}/><span>{error}</span></div>}
      <div className="lp-import-row">
        <label>Cabang<select value={branchId} onChange={(e) => setBranchId(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>Tahun<select value={year} onChange={(e) => { const y = Number(e.target.value); setYear(y); if (file) void read(file, y); }}>{[year + 1, year, year - 1].map((y) => <option key={y}>{y}</option>)}</select></label>
      </div>
      <label className="lp-drop"><FileSpreadsheet size={22}/><span>{file ? file.name : "Pilih file .xlsx"}</span>
        <input type="file" accept=".xlsx" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFile(f); void read(f); } }}/></label>

      {parsed && <>
        {parsed.warnings.length > 0 && <div className="bp-note"><CircleAlert size={14}/><ul className="lp-warn">{parsed.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div>}
        {summary.length > 0 && <div className="table-wrap lp-import-table"><table><thead><tr><th/><th>BULAN</th><th className="num">LEAD</th><th className="num">META</th><th className="num">GOOGLE</th><th className="num">DEAL</th><th className="num">REVENUE</th></tr></thead><tbody>
          {summary.map((s) => <tr key={s.m}>
            <td><input type="checkbox" checked={months.includes(s.m)} onChange={(e) => setMonths(e.target.checked ? [...months, s.m].sort((a, b) => a - b) : months.filter((x) => x !== s.m))}/></td>
            <td>{s.name}</td><td className="num">{fmt(s.total)}</td><td className="num">{fmt(s.meta)}</td><td className="num">{fmt(s.google)}</td><td className="num">{fmt(s.deal)}</td><td className="num">Rp {fmt(s.revenue)}</td>
          </tr>)}
        </tbody></table></div>}
        <p className="lp-hint">Data rekap Excel sebelumnya untuk bulan yang dicentang akan <b>diganti</b> dengan isi file ini. Lead yang sudah dibuatkan booking atau transaksi di CRM tetap dipertahankan. Kanal dibaca dari kolom CHANNEL ({Object.values(CHANNEL_LABEL).slice(0, 3).join(", ")}).</p>
      </>}

      <div className="modal-actions">
        <button type="button" className="button button-light" onClick={onClose} disabled={!!busy}>Batal</button>
        <button type="submit" className="button button-primary" disabled={!parsed || !months.length || !!busy}>{busy || `Impor ${months.length} bulan`}</button>
      </div>
    </form>
  </div>;
}
