// Small shared helpers. No framework.

/** Remove Vietnamese diacritics + lowercase, for accent-insensitive search. */
export function fold(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

/** Every space-separated term must appear somewhere in the haystack. */
export function matchesAll(haystack, query) {
  const h = fold(haystack);
  const terms = fold(query).split(/\s+/).filter(Boolean);
  return terms.every(t => h.includes(t));
}

export function n(v, fallback = 0) {
  const x = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^\d.,-]/g, '').replace(',', '.'));
  return Number.isFinite(x) ? x : fallback;
}

/** 5362 -> "5.362" (Vietnamese grouping) */
export function fmt(v, opts) {
  const x = n(v);
  return x.toLocaleString('vi-VN', opts);
}

export function fmtSigned(v) {
  const x = n(v);
  return (x > 0 ? '+' : '') + fmt(x);
}

export function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  return d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

export function fmtDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  return d.toLocaleString('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

export function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(+d)) return '';
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function uid(prefix = 'e') {
  const rnd = (crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36));
  return prefix + '_' + rnd.replace(/-/g, '').slice(0, 18);
}

/** Build an asset code from a free-text name: "Tủ lạnh mini" -> "TAY-TU-LANH-MINI" */
export function codeFromName(name) {
  const base = fold(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toUpperCase()
    .slice(0, 36);
  return 'TAY-' + (base || Date.now().toString(36).toUpperCase());
}

export function debounce(fn, ms = 180) {
  let t;
  const wrapped = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

export function throttle(fn, ms = 1000) {
  let last = 0, timer = null, pendingArgs = null;
  return (...a) => {
    const now = Date.now();
    if (now - last >= ms) { last = now; fn(...a); return; }
    pendingArgs = a;
    if (!timer) {
      timer = setTimeout(() => {
        timer = null; last = Date.now();
        fn(...(pendingArgs || []));
      }, ms - (now - last));
    }
  };
}

export const DAY_MS = 86400000;

export function daysSince(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return 0;
  return (Date.now() - t) / DAY_MS;
}

/** Safe text -> element. Never innerHTML with user data. */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k === 'html') node.innerHTML = v;              // only for trusted static markup
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of [].concat(children)) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

/**
 * Gắn các nút con vào `host`, bỏ qua null và false.
 * Dùng thay cho host.append(...) vì append() của trình duyệt biến null thành
 * chữ "null" hiện ra màn hình.
 */
export function mount(host, ...nodes) {
  for (const node of nodes.flat(Infinity)) {
    if (node === null || node === undefined || node === false || node === '') continue;
    host.append(node instanceof Node ? node : document.createTextNode(String(node)));
  }
  return host;
}

export function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

export function download(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Status of one item given counted vs book quantity. */
export function statusOf(item, counted) {
  if (item.adhoc) return 'adhoc';
  if (counted === 0) return 'none';
  if (counted < item.bookQty) return 'low';
  if (counted > item.bookQty) return 'over';
  return 'ok';
}

export const STATUS = {
  none:  { label: 'Chưa kiểm',  chip: 'chip-none',  color: 'var(--none-line)' },
  ok:    { label: 'Đủ',         chip: 'chip-ok',    color: 'var(--ok-fg)' },
  low:   { label: 'Thiếu',      chip: 'chip-low',   color: 'var(--low-fg)' },
  over:  { label: 'Thừa',       chip: 'chip-over',  color: 'var(--over-fg)' },
  adhoc: { label: 'Ngoài danh sách', chip: 'chip-over', color: 'var(--over-fg)' },
};
