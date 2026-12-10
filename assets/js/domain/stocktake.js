// Stocktake domain: items, count entries, aggregation.
// UI modules (inventory, items, dashboard, closing) all read through here, so
// the counting rules live in exactly one place.

import { collection } from '../core/store.js';
import * as config from '../core/config.js';
import { n, statusOf, daysSince, codeFromName, uid, matchesAll, fmtTime } from '../core/util.js';
import { emit } from '../core/bus.js';
import { ghi } from './activity.js';

import * as chiNhanh from './branches.js';
import * as perms from '../core/perms.js';

// Mọi bảng kiểm kê đều theo chi nhánh: màn hình nào đọc qua đây cũng chỉ thấy
// chi nhánh đang chọn, và ghi gì cũng tự gắn chi nhánh đó.

// Lần nạp danh sách gần nhất của từng chi nhánh: { _id: list_<cn>, batch, uploadedAt, by, file, count, total }
export const lists = chiNhanh.scoped(collection('lists'));

/** Lần nạp danh sách hiện hành của chi nhánh đang chọn, null nếu chưa nạp lần nào. */
export function currentList() {
  return lists.all()
    .slice()
    .sort((a, b) => String(b.uploadedAt).localeCompare(String(a.uploadedAt)))[0] || null;
}

// Chỉ hiện hàng của lần nạp MỚI NHẤT (cộng hàng thêm tay khi đi kiểm).
// Máy nào còn giữ danh sách cũ, hay có người sửa vào danh sách cũ lúc mất
// mạng, thì hàng cũ cũng không lẫn vào: bản nạp sau cùng luôn thắng.
function laDanhSachHienHanh(item) {
  if (item.adhoc) return true;
  const cur = currentList();
  if (!cur) return true;                  // chưa từng nạp qua cơ chế mới: hiện hết
  return !item.batch || item.batch === cur.batch;
}

export const items  = chiNhanh.scoped(collection('items'), { visible: laDanhSachHienHanh }); // { _id, code, name, bookQty, location, unit, adhoc, batch, branch }
export const counts = chiNhanh.scoped(collection('counts'));  // { _id, code, ok, damaged, note, by, at, device, branch }
export const adjust = chiNhanh.scoped(collection('adjust'));  // { _id, code, disposal, branch }

/** Danh sách đã nạp bao nhiêu ngày. */
export function listAgeDays() {
  const cur = currentList();
  if (!cur?.uploadedAt) return null;
  return (Date.now() - Date.parse(cur.uploadedAt)) / 86400000;
}

/* ---------- Chốt đợt kiểm ---------- */

/** Đợt kiểm của chi nhánh đang chọn đã chốt chưa. Chốt rồi thì chỉ còn xem. */
export function isClosed() {
  return Boolean(currentList()?.closedAt);
}

/** Thông tin lần chốt: { at, by } hoặc null. */
export function closedInfo() {
  const cur = currentList();
  return cur?.closedAt ? { at: cur.closedAt, by: cur.closedBy || 'không rõ' } : null;
}

/** Ai được làm gì: theo phân quyền của nhóm (quản trị chỉnh ở mục Người dùng). */
export const canCount   = () => perms.can('kiem');
export const canAddItem = () => perms.can('hangmoi') || perms.can('danhmuc');
export const canClose   = () => perms.can('chot');
export const canEditAny = () => perms.can('sualannhap');
export const canDispose = () => perms.can('thanhly');
// Tên cũ, giữ cho chỗ nào còn gọi.
export const canManage  = canClose;

export function closeRound() {
  if (!canClose() || isClosed()) return false;
  const branch = chiNhanh.current();
  const cur = currentList() || { _id: `list_${branch || 'chung'}`, uploadedAt: new Date().toISOString(), count: items.size };
  lists.put({
    ...cur,
    closedAt: new Date().toISOString(),
    closedBy: config.whoami(),
    closedById: config.whoamiId(),
  });
  const s = summary();
  ghi('chot.khoa', {
    so: s.filter(r => r.counted > 0).length,
    detail: `chốt đợt kiểm ${chiNhanh.nameOf(branch)}: ${s.filter(r => r.counted > 0).length}/${s.length} mã đã kiểm`,
  });
  emit('stocktake:closed', { closed: true });
  return true;
}

export function reopenRound(reason = '') {
  if (!canClose() || !isClosed()) return false;
  const cur = currentList();
  lists.put({
    ...cur,
    closedAt: null, closedBy: null, closedById: null,
    reopenedAt: new Date().toISOString(),
    reopenedBy: config.whoami(),
  });
  ghi('chot.mo', {
    truoc: `chốt bởi ${cur.closedBy || 'không rõ'} lúc ${fmtTime(cur.closedAt)}`,
    detail: String(reason || '').trim() || 'mở lại đợt kiểm',
  });
  emit('stocktake:closed', { closed: false });
  return true;
}

// Sau chừng này ngày thì nhắc nạp danh sách mới. Không tự xóa gì cả:
// không có bản mới thì cứ dùng bản đang có.
export const LIST_REMIND_DAYS = 3;

/* ---------- Items ---------- */

export function itemByCode(code) {
  return items.find(i => i.code === code);
}

export function upsertItem({ code, name, bookQty = 0, location = '', unit = '', adhoc = false }) {
  const existing = code ? itemByCode(code) : null;
  if (existing) {
    return items.put({
      ...existing,
      name: name || existing.name,
      bookQty: n(bookQty, existing.bookQty),
      location: location || existing.location,
      unit: unit || existing.unit,
    });
  }
  return items.put({
    code: code || codeFromName(name),
    name: String(name || '').trim(),
    bookQty: n(bookQty, 0),
    location, unit, adhoc,
    createdAt: new Date().toISOString(),
  });
}

/** Add an item that is not in the book list, counted on the spot. */
export function addAdhocItem(name, { code } = {}) {
  if (isClosed()) { emit('stocktake:locked', {}); return null; }
  if (!canAddItem()) { emit('stocktake:denied', { viec: 'thêm hàng ngoài danh sách' }); return null; }
  const wanted = (code || codeFromName(name)).toUpperCase();
  const existing = itemByCode(wanted);
  if (existing) return existing;
  const rec = items.put({
    code: wanted,
    name: String(name).trim(),
    bookQty: 0,
    location: '',
    adhoc: true,
    createdAt: new Date().toISOString(),
  });
  ghi('kiem.hangmoi', { code: wanted, detail: String(name).trim() });
  return rec;
}

/**
 * Thay danh sách hàng của chi nhánh đang chọn.
 * xoaSoCu: bắt đầu đợt kiểm mới, xóa luôn số đã kiểm và số thanh lý của danh
 * sách cũ. Không xóa thì số cũ vẫn bám theo mã, mã không còn trong file mới
 * hiện thành dòng "ngoài danh sách".
 */
export function replaceItems(records, { nguon = '', xoaSoCu = false } = {}) {
  const cu = items.all().length;
  const soLanCu = xoaSoCu ? counts.size : 0;
  if (xoaSoCu) {
    counts.removeMany(counts.all().map(c => c._id));
    adjust.removeMany(adjust.all().map(a => a._id));
  }
  const tong = records.reduce((s, r) => s + n(r.bookQty, 0), 0);
  const batch = uid('lo');
  const branch = chiNhanh.current();

  // Ghi mốc lần nạp trước, rồi mới thay hàng: máy khác nhận được mốc là biết
  // ngay danh sách nào là mới nhất, kể cả khi hàng đang về dở.
  lists.put({
    _id: `list_${branch || 'chung'}`,
    batch,
    uploadedAt: new Date().toISOString(),
    by: config.whoami(),
    byId: config.whoamiId(),
    file: nguon || '',
    count: records.length,
    total: tong,
  });
  items.replaceAll(records.map(r => ({ ...r, batch })));
  ghi('danhmuc.nap', {
    so: records.length,
    truoc: `${cu} mã`,
    sau: `${records.length} mã, sổ sách ${tong}`,
    detail: [
      nguon ? `thay toàn bộ danh mục từ ${nguon}` : 'thay toàn bộ danh mục',
      xoaSoCu ? `bắt đầu đợt kiểm mới, xóa ${soLanCu} lần nhập cũ` : '',
    ].filter(Boolean).join(', '),
  });
  emit('stocktake:items-replaced', { count: records.length });
}

/* ---------- Counting ---------- */

export function addCount(code, { ok = 0, damaged = 0, note = '', setTo = null } = {}) {
  if (isClosed()) { emit('stocktake:locked', { code }); return null; }
  if (!canCount()) { emit('stocktake:denied', { code, viec: 'nhập số kiểm' }); return null; }
  const okQty = n(ok, 0);
  const dmgQty = n(damaged, 0);
  if (okQty === 0 && dmgQty === 0 && !String(note).trim()) return null;
  const rec = counts.put({
    code,
    ok: okQty,
    damaged: dmgQty,
    note: String(note || '').trim(),
    ...(setTo ? { setTo } : {}),
    by: config.whoami(),
    byId: config.whoamiId(),
    device: config.get('deviceId'),
    at: new Date().toISOString(),
  });
  ghi('kiem.them', {
    code,
    so: setTo ? setTo.ok : okQty,
    detail: setTo
      ? [`đếm được ${setTo.ok}${setTo.beforeOk ? ` (trước ${setTo.beforeOk})` : ''}`, setTo.damaged ? `hư ${setTo.damaged}` : '', String(note || '').trim()]
        .filter(Boolean).join(', ')
      : [okQty ? `${okQty < 0 ? 'trừ' : 'đủ'} ${Math.abs(okQty)}` : '', dmgQty ? `hư ${dmgQty}` : '', String(note || '').trim()]
        .filter(Boolean).join(', '),
  });
  emit('stocktake:counted', { code, entry: rec });
  return rec;
}

/**
 * Ghi TỔNG số đếm được của một mã (không cộng dồn): gõ 7 là mã đó bằng 7, gõ lại
 * 9 là thành 9. App ghi một lần nhập bằng phần chênh so với số đang có, kèm
 * setTo { ok, damaged, beforeOk, beforeDamaged } để lịch sử hiện "= 9 (trước 7)".
 * damaged = null: giữ nguyên số hư.
 */
export function setCount(code, { ok, damaged = null, note = '' } = {}) {
  const cur = counts.filter(c => c.code === code);
  const beforeOk = cur.reduce((s, c) => s + n(c.ok), 0);
  const beforeDamaged = cur.reduce((s, c) => s + n(c.damaged), 0);
  const okTarget = Math.max(0, Math.round(n(ok, beforeOk)));
  const dmgTarget = damaged === null || damaged === '' ? beforeDamaged : Math.max(0, Math.round(n(damaged, 0)));
  const dOk = okTarget - beforeOk;
  const dDmg = dmgTarget - beforeDamaged;
  // Đã có lần nhập mà số không đổi, không ghi chú: không cần ghi thêm.
  if (!dOk && !dDmg && !String(note).trim() && cur.length) return null;
  return addCount(code, {
    ok: dOk, damaged: dDmg,
    // Lần đầu đếm được 0 vẫn phải ghi, để biết mã này đã kiểm (không có hàng).
    note: !dOk && !dDmg && !String(note).trim() ? 'Đếm được 0' : note,
    setTo: { ok: okTarget, damaged: dmgTarget, beforeOk, beforeDamaged },
  });
}

/**
 * Ai sửa hoặc xóa được một lần nhập:
 *  - đợt kiểm đã chốt: không ai (mở lại đợt kiểm trước);
 *  - ai có quyền "Sửa, xóa lần nhập của người khác" (mặc định quản lý trở lên):
 *    sửa được mọi lần nhập, có ghi nhật ký;
 *  - người khác: không sửa lần cũ, chỉ nhập thêm hoặc trừ bớt.
 */
export function canModifyEntry(entry) {
  if (!entry || isClosed()) return false;
  return canEditAny();
}

/** Luật cũ: chỉ người đã nhập lần kiểm đó mới được sửa hoặc xóa. */
export function isOwnEntry(entry) {
  if (!entry) return false;
  const myId = config.whoamiId();
  if (entry.byId) {
    return Boolean(myId && entry.byId === myId);
  }
  if (myId) return false;
  const myDevice = config.get('deviceId');
  if (entry.device && myDevice && entry.device !== myDevice) return false;
  const myName = config.whoami();
  if (entry.by && myName && entry.by !== myName) return false;
  return true;
}

export function editCount(id, patch) {
  const cur = counts.byId(id);
  if (!cur || !canModifyEntry(cur)) return null;
  const next = { ...cur };
  if (patch.ok !== undefined) next.ok = n(patch.ok, 0);
  if (patch.damaged !== undefined) next.damaged = n(patch.damaged, 0);
  if (patch.note !== undefined) next.note = String(patch.note).trim();
  const now = new Date().toISOString();
  next.editedAt = now;
  next.editedBy = config.whoami();
  next.editedById = config.whoamiId();
  // Giữ đủ mọi lần sửa (trước → sau) ngay trong lần nhập, để quản trị xem lại.
  next.edits = [...(Array.isArray(cur.edits) ? cur.edits : []), {
    at: now, by: next.editedBy, byId: next.editedById,
    from: { ok: cur.ok || 0, damaged: cur.damaged || 0, note: cur.note || '' },
    to: { ok: next.ok || 0, damaged: next.damaged || 0, note: next.note || '' },
  }];
  ghi('kiem.sua', {
    code: cur.code,
    truoc: `đủ ${cur.ok || 0}, hư ${cur.damaged || 0}`,
    sau: `đủ ${next.ok || 0}, hư ${next.damaged || 0}`,
    detail: `sửa lần nhập của ${cur.by || 'không rõ'} lúc ${fmtTime(cur.at)}`,
  });
  return counts.put(next);
}

export function removeCount(id) {
  const cur = counts.byId(id);
  if (!cur || !canModifyEntry(cur)) return false;
  counts.remove(id);
  ghi('kiem.xoa', {
    code: cur.code,
    truoc: `đủ ${cur.ok || 0}, hư ${cur.damaged || 0}`,
    detail: `xóa lần nhập của ${cur.by || 'không rõ'} lúc ${fmtTime(cur.at)}`,
  });
  emit('stocktake:counted', { code: cur.code, entry: null });
  return true;
}

export function entriesFor(code) {
  return counts.filter(c => c.code === code).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

export function recentEntries(limit = 8) {
  return counts.all().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, limit);
}

/* ---------- Aggregation ---------- */

/**
 * One row per item, with counted totals folded in.
 * Shape: { item, code, name, bookQty, location, counted, ok, damaged,
 *          diff, status, notes[], entries, people[], lastAt }
 */
export function summary() {
  const byCode = new Map();
  for (const item of items.all()) {
    byCode.set(item.code, {
      item, code: item.code, name: item.name,
      bookQty: n(item.bookQty), location: item.location || '', unit: item.unit || '',
      adhoc: !!item.adhoc,
      counted: 0, ok: 0, damaged: 0, entries: 0,
      notes: [], people: new Set(), lastAt: null,
      disposal: 0,
    });
  }
  for (const c of counts.all()) {
    let row = byCode.get(c.code);
    if (!row) {
      // Counted against a code no longer in the list: keep it visible.
      row = {
        item: null, code: c.code, name: c.code, bookQty: 0, location: '', unit: '',
        adhoc: true, counted: 0, ok: 0, damaged: 0, entries: 0,
        notes: [], people: new Set(), lastAt: null, disposal: 0, orphan: true,
      };
      byCode.set(c.code, row);
    }
    row.ok += n(c.ok);
    row.damaged += n(c.damaged);
    row.counted += n(c.ok) + n(c.damaged);
    row.entries += 1;
    if (c.note) row.notes.push(c.note);
    if (c.by) row.people.add(c.by);
    if (!row.lastAt || String(c.at) > String(row.lastAt)) row.lastAt = c.at;
  }
  for (const a of adjust.all()) {
    const row = byCode.get(a.code);
    if (row) row.disposal = n(a.disposal);
  }

  const rows = [...byCode.values()];
  for (const row of rows) {
    row.people = [...row.people];
    row.note = row.notes.join(' · ');
    row.diff = row.counted - row.bookQty;
    row.status = statusOf({ bookQty: row.bookQty, adhoc: row.adhoc && row.bookQty === 0 }, row.counted);
    // Biên bản chốt: mất = sổ sách - thực tế - thanh lý, không âm. Dư ngược lại.
    // Mã chưa ai đếm thì chưa kết luận được mất hay đủ, nên để trống và đếm
    // riêng vào "chưa kiểm", thay vì báo mất toàn bộ sổ sách.
    const remaining = row.bookQty - row.disposal;
    const judged = row.counted > 0 || row.disposal > 0;
    row.lost = judged ? Math.max(0, remaining - row.counted) : 0;
    row.surplus = judged ? Math.max(0, row.counted - remaining) : 0;
    row.pending = judged ? 0 : row.bookQty;
  }
  return rows;
}

/** Totals for the dashboard. */
export function totals(rows = summary()) {
  const t = {
    items: rows.length, book: 0, counted: 0, damaged: 0, disposal: 0,
    lost: 0, surplus: 0, pending: 0,
    none: 0, ok: 0, low: 0, over: 0, adhoc: 0,
    withNote: 0, people: new Set(), entries: counts.all().length,
    lastAt: null,
  };
  for (const r of rows) {
    t.book += r.bookQty;
    t.counted += r.counted;
    t.damaged += r.damaged;
    t.disposal += r.disposal;
    t.lost += r.lost;
    t.surplus += r.surplus;
    t.pending += r.pending || 0;
    t[r.status] = (t[r.status] ?? 0) + 1;
    if (r.note) t.withNote++;
    for (const p of r.people) t.people.add(p);
    if (r.lastAt && (!t.lastAt || r.lastAt > t.lastAt)) t.lastAt = r.lastAt;
  }
  t.people = [...t.people];
  t.checked = t.items - t.none;
  t.progress = t.items ? t.checked / t.items : 0;
  t.diff = t.counted - t.book;
  return t;
}

/** Normalized name key for matching items that share a name but have different codes. */
export function nameKey(name) {
  return String(name || '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Per-name rollup: same name, different codes (the pivot the manager asked for). */
export function byName(rows = summary()) {
  const map = new Map();
  for (const r of rows) {
    const key = nameKey(r.name) || '(không tên)';
    if (!map.has(key)) {
      map.set(key, { name: r.name.trim() || '(không tên)', codes: [], bookQty: 0, counted: 0, damaged: 0 });
    }
    const g = map.get(key);
    g.codes.push(r.code);
    g.bookQty += r.bookQty;
    g.counted += r.counted;
    g.damaged += r.damaged;
  }
  const out = [...map.values()];
  for (const g of out) {
    g.diff = g.counted - g.bookQty;
    g.codeCount = g.codes.length;
    g.mismatchByCode = g.diff === 0 && g.codeCount > 1;
  }
  return out.sort((a, b) => b.codeCount - a.codeCount || a.name.localeCompare(b.name, 'vi'));
}

/** Map of normalized name -> rows sharing that name across multiple distinct codes. */
export function sameNameMap(rows = summary()) {
  const buckets = new Map();
  for (const r of rows) {
    const key = nameKey(r.name);
    if (!key) continue;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(r);
  }
  const dupes = new Map();
  for (const [key, list] of buckets) {
    if (list.length > 1) dupes.set(key, list);
  }
  return dupes;
}

/** Search + sort for the counting screen: unchecked first, satisfied last. */
export function searchItems(query, { limit = 40, rows } = {}) {
  const all = rows ?? summary();
  const q = String(query || '').trim();
  const pool = q
    ? all.filter(r => matchesAll(`${r.code} ${r.name} ${r.location}`, q))
    : all;

  // Giống hệt lúc đang đếm: món chưa kiểm ở trên (theo tên), món đã nhập
  // xuống dưới theo thứ tự nhập, món vừa nhập nằm cuối cùng. Nhờ vậy thoát ra
  // vào lại, danh sách vẫn y như lúc đang làm.
  const byName = (a, b) => a.name.localeCompare(b.name, 'vi', { numeric: true }) || a.code.localeCompare(b.code, 'vi', { numeric: true });
  return pool
    .slice()
    .sort((a, b) => {
      const da = a.entries > 0, db = b.entries > 0;
      if (da !== db) return da ? 1 : -1;
      if (!da) return byName(a, b);
      return String(a.lastAt || '').localeCompare(String(b.lastAt || '')) || byName(a, b);
    })
    .slice(0, limit);
}

export function setDisposal(code, qty) {
  if (isClosed()) { emit('stocktake:locked', { code }); return null; }
  if (!canDispose()) { emit('stocktake:denied', { code, viec: 'ghi thanh lý' }); return null; }
  const existing = adjust.find(a => a.code === code);
  const value = n(qty, 0);
  const truoc = existing ? n(existing.disposal, 0) : 0;
  if (truoc === value) return existing || null;
  ghi('chot.thanhly', { code, so: value, truoc: String(truoc), sau: String(value) });
  if (existing) return adjust.put({ ...existing, disposal: value });
  return adjust.put({ _id: uid('adj'), code, disposal: value });
}

/* ---------- Retention ---------- */

/** Drop count entries older than config.expireDays. Items are kept. */
export function pruneExpired() {
  const days = n(config.get('expireDays'), 0);
  if (!days) return 0;
  const stale = counts.all().filter(c => daysSince(c.at) > days).map(c => c._id);
  if (!stale.length) return 0;
  counts.removeMany(stale);
  emit('stocktake:pruned', { count: stale.length, days });
  return stale.length;
}

/** Soonest expiry, for the on-screen reminder. */
export function nextExpiry() {
  const days = n(config.get('expireDays'), 0);
  if (!days) return null;
  const oldest = counts.all().reduce((min, c) => (!min || c.at < min ? c.at : min), null);
  if (!oldest) return null;
  const left = days - daysSince(oldest);
  return { oldest, daysLeft: Math.max(0, left) };
}
