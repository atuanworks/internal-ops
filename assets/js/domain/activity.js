// Nhật ký hoạt động: ai làm gì, lúc nào.
//
// Ghi thêm, không sửa, không xóa. Dùng để tra lại khi số liệu có tranh cãi:
// ai nạp danh mục, ai nhập số, ai sửa, ai xóa.
//
// Bản ghi nằm trong collection `activity`, đồng bộ như mọi dữ liệu khác, nên
// cả nhóm nhìn chung một nhật ký. Máy chủ còn đóng dấu danh tính riêng
// (savedByName, savedAt), không phụ thuộc vào thứ máy khách tự khai.

import { collection } from '../core/store.js';
import { scoped } from './branches.js';
import * as config from '../core/config.js';
import { uid } from '../core/util.js';

// Nhật ký cũng theo chi nhánh: xem chi nhánh nào thì thấy việc của chi nhánh đó.
export const log = scoped(collection('activity'));

/** Các loại việc được ghi nhật ký, kèm cách hiển thị. */
export const VIEC = {
  'danhmuc.nap':     { nhan: 'Nạp danh mục',      icon: 'ph-upload-simple',   mau: 'a' },
  'danhmuc.them':    { nhan: 'Thêm mã',           icon: 'ph-plus-circle',     mau: 'a' },
  'danhmuc.sua':     { nhan: 'Sửa mã',            icon: 'ph-pencil-simple',   mau: 'a' },
  'danhmuc.xoa':     { nhan: 'Xóa mã',            icon: 'ph-trash',           mau: 'x' },
  'danhmuc.xoahet':  { nhan: 'Xóa cả danh mục',   icon: 'ph-warning-octagon', mau: 'x' },
  'kiem.them':       { nhan: 'Nhập số kiểm',      icon: 'ph-plus',            mau: 'ok' },
  'kiem.sua':        { nhan: 'Sửa lần nhập',      icon: 'ph-pencil-simple',   mau: 'a' },
  'kiem.demlai':     { nhan: 'Đếm lại',           icon: 'ph-arrow-counter-clockwise', mau: 'a' },
  'kiem.xoa':        { nhan: 'Xóa lần nhập',      icon: 'ph-x',               mau: 'x' },
  'kiem.hangmoi':    { nhan: 'Thêm hàng ngoài danh sách', icon: 'ph-package', mau: 'a' },
  'chot.thanhly':    { nhan: 'Ghi thanh lý',      icon: 'ph-archive',         mau: 'a' },
  'chot.xuat':       { nhan: 'Xuất biên bản',     icon: 'ph-file-xls',        mau: 'a' },
  'chot.khoa':       { nhan: 'Chốt đợt kiểm',     icon: 'ph-lock-simple',     mau: 'ok' },
  'chot.mo':         { nhan: 'Mở lại đợt kiểm',   icon: 'ph-lock-simple-open', mau: 'x' },
};

/**
 * Ghi một dòng nhật ký.
 *
 *   ghi('kiem.them', { code: 'NTT-004', detail: '+2', so: 2 })
 *
 * Không bao giờ ném lỗi ra ngoài: nhật ký hỏng thì cũng không được chặn
 * việc chính của người dùng.
 */
export function ghi(viec, { code = '', detail = '', so = null, truoc = null, sau = null } = {}) {
  try {
    return log.put({
      _id: uid('lg'),
      viec,
      code: String(code || ''),
      detail: String(detail || ''),
      so,
      truoc,
      sau,
      by: config.whoami(),
      byId: config.whoamiId(),
      device: config.get('deviceId'),
      at: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('[nhatky]', err);
    return null;
  }
}

/** Các dòng mới nhất trước. */
export function ganDay({ limit = 200, byId = '', viec = '', tuNgay = '' } = {}) {
  let rows = log.all();
  if (byId) rows = rows.filter(r => r.byId === byId);
  if (viec) rows = rows.filter(r => r.viec === viec || r.viec.startsWith(viec + '.'));
  if (tuNgay) rows = rows.filter(r => String(r.at) >= tuNgay);
  return rows
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, limit);
}

/** Danh sách người từng thao tác, để lọc. */
export function nhungAi() {
  const m = new Map();
  for (const r of log.all()) {
    if (!r.by) continue;
    const key = r.byId || r.by;
    const cur = m.get(key) || { id: r.byId || '', ten: r.by, lan: 0, moiNhat: '' };
    cur.lan++;
    if (String(r.at) > cur.moiNhat) cur.moiNhat = r.at;
    m.set(key, cur);
  }
  return [...m.values()].sort((a, b) => b.lan - a.lan);
}
