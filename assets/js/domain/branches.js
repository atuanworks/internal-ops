// Chi nhánh.
//
// Mỗi chi nhánh có danh sách hàng, số kiểm và nhật ký riêng.
//   - Nhân viên, quản lý: gắn cố định vào chi nhánh admin xếp cho. Không tự đổi được.
//   - Admin: chọn chi nhánh đang xem ở thanh trên, chuyển qua lại thoải mái.
//
// Máy chủ cũng chặn y như vậy (api/_lib.js, branchScope): nhân viên có sửa
// code trên máy thì cũng chỉ nhận được dữ liệu chi nhánh mình.

import { collection } from '../core/store.js';
import * as config from '../core/config.js';
import * as auth from '../core/auth.js';
import { emit } from '../core/bus.js';
import { fold } from '../core/util.js';

export const branches = collection('branches');   // { _id, code, name, order }

/** Chi nhánh còn dùng, theo thứ tự. */
export function list() {
  return branches.all()
    .slice()
    .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || String(a.name).localeCompare(String(b.name), 'vi'));
}

export function byCode(code) {
  return branches.find(b => b.code === code);
}

export function nameOf(code) {
  if (!code) return 'Chưa xếp chi nhánh';
  return byCode(code)?.name || code;
}

/** Tài khoản này có được chuyển chi nhánh không. */
export function canSwitch() {
  const me = auth.user();
  // Dùng một mình trên máy (không đăng nhập) thì cũng tự chọn được.
  return !me || me.role === 'admin' || !config.get('apiBase');
}

/**
 * Chi nhánh đang làm việc.
 * Nhân viên: chi nhánh admin xếp. Admin: chi nhánh đang chọn, mặc định cái đầu.
 */
export function current() {
  const me = auth.user();
  if (me && !canSwitch()) return me.branch || '';
  const chosen = config.get('branchId');
  if (chosen && byCode(chosen)) return chosen;
  return list()[0]?.code || '';
}

export function setCurrent(code) {
  if (!canSwitch()) return false;
  if (code === config.get('branchId')) return true;
  config.set({ branchId: code });
  emit('branch:changed', { code });
  emit('store:changed', { collection: 'branches', ids: [] });
  return true;
}

/** Mã chi nhánh tạo từ tên: "Chi nhánh Hậu Giang" -> "hau-giang". */
export function codeFromName(name) {
  const base = fold(String(name || ''))
    .replace(/^(chi nhanh|cn)\s+/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  let code = base || 'cn';
  let i = 2;
  while (byCode(code)) code = `${base || 'cn'}-${i++}`;
  return code;
}

// Các bảng dữ liệu theo chi nhánh (khớp BRANCH_SCOPED bên máy chủ).
const SCOPED_TABLES = ['items', 'counts', 'adjust', 'activity', 'lists'];

export function add(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  const first = list().length === 0;
  const rec = branches.put({ code: codeFromName(clean), name: clean, order: list().length + 1 });

  // Chi nhánh đầu tiên nhận luôn dữ liệu đã có từ trước khi chia chi nhánh,
  // nếu không thì danh sách và số kiểm cũ bỗng nhiên biến mất khỏi màn hình.
  if (first) {
    for (const t of SCOPED_TABLES) {
      const c = collection(t);
      const loose = c.all().filter(r => !r.branch);
      if (loose.length) c.putMany(loose.map(r => ({ ...r, branch: rec.code })));
    }
    config.set({ branchId: rec.code });
  }
  return rec;
}

export function rename(code, name) {
  const b = byCode(code);
  if (!b || !String(name || '').trim()) return null;
  return branches.put({ ...b, name: String(name).trim() });
}

export function remove(code) {
  const b = byCode(code);
  if (!b) return false;
  branches.remove(b._id);
  if (config.get('branchId') === code) config.set({ branchId: '' });
  return true;
}

/**
 * Bọc một bảng để chỉ thấy và chỉ ghi vào chi nhánh hiện tại.
 * Có cùng các hàm như bảng gốc, nên màn hình dùng y như cũ.
 *
 *   visible: điều kiện lọc thêm (ví dụ chỉ lấy danh sách bản mới nhất)
 */
export function scoped(base, { visible = null } = {}) {
  const mine = (r) => (r.branch || '') === current() && (!visible || visible(r));
  const tag = (rec) => ({ ...rec, branch: current() });

  return {
    get name() { return base.name; },
    base,
    all: () => base.all().filter(mine),
    byId: (id) => { const r = base.byId(id); return r && mine(r) ? r : null; },
    find: (fn) => base.all().find(r => mine(r) && fn(r)) ?? null,
    filter: (fn) => base.all().filter(r => mine(r) && fn(r)),
    get size() { return base.all().filter(mine).length; },

    put: (rec, opts) => base.put(tag(rec), opts),
    putMany: (recs, opts) => base.putMany(recs.map(tag), opts),
    patch: (id, p) => (base.byId(id) && mine(base.byId(id)) ? base.patch(id, p) : null),
    remove: (id) => (base.byId(id) && mine(base.byId(id)) ? base.remove(id) : false),
    removeMany: (ids) => base.removeMany(ids.filter(id => { const r = base.byId(id); return r && mine(r); })),

    // Thay danh sách: chỉ xóa bản ghi của chi nhánh này, không động chi nhánh khác.
    replaceAll: (recs) => {
      const here = base.all().filter(r => (r.branch || '') === current()).map(r => r._id);
      base.removeMany(here);
      return base.putMany(recs.map(tag));
    },

    subscribe: (fn) => base.subscribe(fn),
  };
}
