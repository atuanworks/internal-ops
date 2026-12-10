// Generic Excel helpers on top of SheetJS (loaded from CDN as window.XLSX).
// Column matching is accent-insensitive and tolerant of header rows that sit
// a few lines below a company title block.

import { fold, n, download } from './util.js';

export function ready() { return typeof window !== 'undefined' && !!window.XLSX; }

function requireXLSX() {
  if (!ready()) throw new Error('Chưa tải được thư viện Excel. Kiểm tra kết nối mạng rồi thử lại.');
  return window.XLSX;
}

/** Read a File/Blob into an array of sheets: [{ name, rows: any[][] }] */
export async function readWorkbook(file) {
  const XLSX = requireXLSX();
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  return wb.SheetNames.map(name => ({
    name,
    rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '' }),
  }));
}

/**
 * Find the header row and map requested columns.
 * spec: { code: ['ma tai san','ma ccdc','ma'], name: [...], qty: [...] }
 * Returns { headerIndex, cols: { code: 3, ... }, score } or null.
 */
export function detectHeader(rows, spec, { scan = 25 } = {}) {
  const keys = Object.keys(spec);
  let best = null;

  for (let r = 0; r < Math.min(rows.length, scan); r++) {
    const row = rows[r] || [];
    const cols = {};
    let score = 0;

    for (const key of keys) {
      const aliases = spec[key].map(fold);
      let found = -1;
      for (let c = 0; c < row.length; c++) {
        const cell = fold(row[c]);
        if (!cell) continue;
        if (aliases.some(a => cell === a)) { found = c; break; }
      }
      if (found < 0) {
        for (let c = 0; c < row.length; c++) {
          const cell = fold(row[c]);
          if (!cell) continue;
          if (aliases.some(a => cell.includes(a) || a.includes(cell))) { found = c; break; }
        }
      }
      if (found >= 0) { cols[key] = found; score++; }
    }
    if (score > (best?.score ?? 0)) best = { headerIndex: r, cols, score };
    if (score === keys.length) break;
  }
  return best;
}

/** Rows after the header that actually hold data. */
export function dataRows(rows, headerIndex) {
  return rows.slice(headerIndex + 1).filter(r => (r || []).some(c => String(c ?? '').trim() !== ''));
}

export function cell(row, index, fallback = '') {
  if (index === undefined || index < 0) return fallback;
  const v = row?.[index];
  return v === undefined || v === null ? fallback : v;
}

export function cellText(row, index) {
  return String(cell(row, index, '')).trim();
}

export function cellNum(row, index) {
  return n(cell(row, index, 0), 0);
}

/* ---------- Writing ---------- */

/**
 * sheets: [{ name, aoa: any[][], cols?: number[] (widths), freeze?: 'A2' }]
 */
export function writeWorkbook(filename, sheets) {
  const XLSX = requireXLSX();
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.aoa);
    if (s.cols) ws['!cols'] = s.cols.map(w => ({ wch: w }));
    if (s.freeze) ws['!freeze'] = s.freeze;
    if (s.merges) ws['!merges'] = s.merges;
    if (s.autofilter) ws['!autofilter'] = { ref: s.autofilter };
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  }
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  download(filename, new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
}

export function pickFile({ accept = '.xlsx,.xls,.csv' } = {}) {
  return new Promise(resolve => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept });
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.onchange = () => { resolve(input.files?.[0] ?? null); input.remove(); };
    document.body.append(input);
    input.click();
  });
}
