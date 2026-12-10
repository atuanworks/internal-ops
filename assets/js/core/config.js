// Runtime configuration. Everything here is editable from the Settings dialog
// and persisted locally, so the same static build works for any branch.

import * as db from './db.js';
import { emit } from './bus.js';
import { uid } from './util.js';

const DEFAULTS = {
  orgName: 'Quản lý nội bộ',
  branch: '',
  branchId: '',       // chi nhánh admin đang xem (nhân viên lấy từ tài khoản)
  // Where the API lives. Empty = offline only (data stays on this device).
  // Example: https://quanly-api.vercel.app
  apiBase: '',
  // true = người dùng chọn "Dùng một mình trên máy này": không tự lấy máy chủ.
  offline: false,
  // Shared secret for the workspace. Everyone on the same key sees the same data.
  workspace: '',
  workspaceKey: '',
  googleClientId: '',
  // Who is counting. Stamped on every entry.
  userName: '',
  deviceId: '',
  theme: 'auto',            // auto | light | dark
  autoSync: true,
  // Inventory module options
  expireDays: 5,            // count entries older than this are dropped. 0 = keep forever
};

/**
 * Web và API chạy chung một tên miền (Vercel, dev-server), nên khi chưa đặt
 * địa chỉ máy chủ thì dùng luôn tên miền đang mở. Nhờ vậy người chưa đăng
 * nhập vào thẳng màn hình đăng nhập, không rơi vào chế độ dùng một mình.
 */
function withDefaultApi(s) {
  if (s.apiBase || s.offline) return s;
  if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return s;
  return { ...s, apiBase: location.origin };
}

let state = withDefaultApi({ ...DEFAULTS, ...db.read('config', {}) });
if (!state.deviceId) {
  state.deviceId = uid('dev');
  db.write('config', state);
}

export function all() { return { ...state }; }

export function get(key) { return state[key]; }

export function set(patch) {
  const before = state;
  if (patch.apiBase) patch = { ...patch, offline: false };
  state = withDefaultApi({ ...state, ...patch });
  db.write('config', state);
  emit('config:changed', { before, after: { ...state }, patch });
  return { ...state };
}

export function reset() {
  state = withDefaultApi({ ...DEFAULTS, deviceId: state.deviceId });
  db.write('config', state);
  emit('config:changed', { before: null, after: { ...state }, patch: state });
}

/**
 * Shared mode = there is an API to talk to and a credential for it:
 * a signed-in account (normal) or the bootstrap workspace key (fallback).
 */
export function isShared() {
  if (!state.apiBase) return false;
  const session = db.read('auth', null);
  if (session?.token) return true;
  return Boolean(state.workspace && state.workspaceKey);
}

/**
 * Tên người đang thao tác. Ưu tiên tài khoản đã đăng nhập; chế độ dùng một
 * mình trên máy thì lấy tên tự đặt trong Cài đặt.
 * Đây chỉ là tên hiển thị. Vết chính thức do máy chủ đóng dấu khi ghi.
 */
export function whoami() {
  const session = db.read('auth', null);
  const name = session?.user?.name || session?.user?.username;
  if (name) return String(name);
  return state.userName?.trim() || 'Chưa đặt tên';
}

/** Id tài khoản đang đăng nhập, rỗng nếu dùng một mình. */
export function whoamiId() {
  return db.read('auth', null)?.user?.id || '';
}

export { DEFAULTS };
