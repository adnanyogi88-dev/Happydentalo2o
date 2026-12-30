/**
 * Happy Dental CRM — sinkron otomatis rekap WhatsApp ke CRM.
 * Tempel di Google Sheet cabang: Ekstensi → Apps Script, ganti TOKEN, simpan,
 * lalu jalankan fungsi "pasangSinkronOtomatis" sekali dan izinkan aksesnya.
 * Setelah itu sheet dikirim ke CRM tiap 5 menit; CRM hanya memproses bulan yang berubah.
 */
const CRM_URL = 'https://tchwreahywenlzriwpwy.supabase.co/functions/v1/sheet-webhook';
const TOKEN = 'TEMPEL_TOKEN_CABANG_DI_SINI';
const TAHUN = 2026;
const BULAN = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus',
  'september', 'oktober', 'november', 'desember'];

function kirimKeCRM() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tabs = {};
  ss.getSheets().forEach(function (sh) {
    if (BULAN.indexOf(sh.getName().trim().toLowerCase()) < 0) return;
    const last = sh.getLastRow();
    tabs[sh.getName()] = last < 1 ? [] : sh.getRange(1, 1, last, 8).getDisplayValues();
  });
  const res = UrlFetchApp.fetch(CRM_URL, {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
    payload: JSON.stringify({ token: TOKEN, year: TAHUN, spreadsheetId: ss.getId(), tabs: tabs }),
  });
  const out = res.getContentText();
  if (res.getResponseCode() !== 200) throw new Error('CRM menolak: ' + out);
  return out;
}

function sinkronSekarang() {
  const out = JSON.parse(kirimKeCRM());
  const r = out.result || {};
  SpreadsheetApp.getUi().alert('Terkirim ke CRM: ' + out.rows + ' baris. Bulan berubah: ' +
    ((r.changed_months || []).join(', ') || 'tidak ada'));
}

function pasangSinkronOtomatis() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'kirimKeCRM') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('kirimKeCRM').timeBased().everyMinutes(5).create();
  kirimKeCRM();
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('CRM Happy Dental')
    .addItem('Sinkron ke CRM sekarang', 'sinkronSekarang')
    .addToUi();
}
