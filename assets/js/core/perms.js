// Phân quyền của nhóm, phía app. Bản mới nhất về theo mỗi lần đồng bộ
// (máy chủ gửi kèm), nên quản trị đổi là máy khác đổi theo ngay.

import * as auth from './auth.js';
import * as config from './config.js';
import { emit } from './bus.js';
import { PERMS, resolvePerms, roleAllowed } from './perms-def.js';

export { PERMS };

const KEY = 'perms';

export function current() {
  return resolvePerms(config.get(KEY));
}

/** Tài khoản đang đăng nhập có được làm việc này không. */
export function can(id) {
  const me = auth.user();
  // Dùng một mình trên máy (không đăng nhập máy chủ): người dùng là chủ.
  if (!me) return !config.get('apiBase');
  return roleAllowed(current(), me.role, id);
}

/** Nhận phân quyền từ máy chủ. Khác bản đang giữ thì báo cho màn hình vẽ lại. */
export function apply(next) {
  if (!next || typeof next !== 'object') return;
  const resolved = resolvePerms(next);
  if (JSON.stringify(resolved) === JSON.stringify(current())) return;
  config.set({ [KEY]: resolved });
  emit('perms:changed', resolved);
}

export async function load() {
  if (!config.get('apiBase') || !auth.isSignedIn()) return current();
  try {
    const res = await auth.perms();
    apply(res?.perms);
  } catch { /* mất mạng: dùng bản đang giữ */ }
  return current();
}

export async function save(next) {
  const res = await auth.setPerms(next);
  apply(res?.perms);
  return current();
}
