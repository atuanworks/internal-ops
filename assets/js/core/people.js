// Danh bạ người trong nhóm: tên và ảnh đại diện.
//
// Số liệu kiểm kê chỉ lưu id và tên người nhập. Muốn hiện ảnh thì cần tra
// thêm, nên tải một lần rồi giữ trong bộ nhớ và trong máy, dùng cho mọi màn
// hình. Mất mạng vẫn còn bản cũ để hiện, không để trống chỗ.

import { request } from './api.js';
import * as db from './db.js';
import * as config from './config.js';
import { emit } from './bus.js';

const KHOA = 'people';
let theoId = new Map();
let dangTai = null;
let taiLuc = 0;

const HAN = 10 * 60 * 1000;   // tải lại sau 10 phút

function nap(list) {
  theoId = new Map((list || []).map(p => [p.id, p]));
}
nap(db.read(KHOA, []));

/** Thông tin một người theo id. Không có thì trả về null. */
export function nguoi(id) {
  return (id && theoId.get(id)) || null;
}

/** Ảnh đại diện của một người, rỗng nếu chưa biết. */
export function anh(id) {
  return nguoi(id)?.picture || '';
}

/**
 * Dựng đối tượng để đưa thẳng vào avatar().
 * Ưu tiên ảnh trong danh bạ; không có thì vẫn còn tên để lấy chữ cái đầu.
 */
export function de(id, tenDuPhong = '') {
  const p = nguoi(id);
  return { name: p?.name || tenDuPhong, picture: p?.picture || '' };
}

export function tatCa() {
  return [...theoId.values()];
}

/** Tải danh bạ từ máy chủ. Gọi nhiều lần cũng chỉ chạy một lượt. */
export function taiVe({ force = false } = {}) {
  if (!config.get('apiBase')) return Promise.resolve(tatCa());
  if (!force && Date.now() - taiLuc < HAN && theoId.size) return Promise.resolve(tatCa());
  if (dangTai) return dangTai;

  dangTai = request('/api/auth', { method: 'POST', body: { action: 'directory' } })
    .then(res => {
      nap(res?.people || []);
      db.write(KHOA, res?.people || []);
      taiLuc = Date.now();
      emit('people:changed', { count: theoId.size });
      return tatCa();
    })
    .catch(err => {
      console.warn('[danhba]', err?.message || err);
      return tatCa();       // dùng bản cũ, không làm hỏng màn hình
    })
    .finally(() => { dangTai = null; });

  return dangTai;
}

/** Xóa danh bạ khi đăng xuất. */
export function xoa() {
  theoId = new Map();
  db.write(KHOA, []);
}
