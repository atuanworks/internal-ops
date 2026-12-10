// Signed-in account on the client: session, roles, permission helpers.
//
// Offline mode (no API configured) has no accounts: the app runs as a local
// admin so one person can work on one device without any setup.

import * as db from './db.js';
import * as config from './config.js';
import { request, api, ApiError } from './api.js';
import { emit } from './bus.js';

export const ROLES = ['admin', 'manager', 'staff'];

/** Mã nhóm hiện hành: máy chủ quyết định, người dùng không phải gõ. */
export function workspace() {
  return (config.get('workspace') || 'main').trim().toLowerCase();
}
export const RANK = { admin: 3, manager: 2, staff: 1 };
export const ROLE_LABEL = {
  admin: 'Quản trị',
  manager: 'Quản lý',
  staff: 'Nhân viên kiểm kê',
};
export const ROLE_HELP = {
  admin: 'Toàn quyền, kể cả thêm và khóa tài khoản.',
  manager: 'Sửa danh mục, chốt biên bản, xem báo cáo.',
  staff: 'Chỉ nhập số kiểm kê và ghi chú.',
};

const LOCAL_USER = { id: 'local', name: 'Máy này', role: 'admin', provider: 'local', local: true };

let session = db.read('auth', null);   // { token, user, workspace }

export function token() { return session?.token || null; }

export function user() {
  if (!config.get('apiBase')) return { ...LOCAL_USER, name: config.get('userName') || LOCAL_USER.name };
  return session?.user || null;
}

export function isSignedIn() {
  return !config.get('apiBase') || Boolean(session?.token);
}

export function role() { return user()?.role || 'staff'; }

export function can(minimum) {
  return (RANK[role()] ?? 0) >= (RANK[minimum] ?? 99);
}

function save(next) {
  session = next;
  if (next) db.write('auth', next); else db.remove('auth');
  if (next?.workspace) config.set({ workspace: next.workspace, userName: next.user?.name || config.get('userName') });
  emit('auth:changed', { user: user(), signedIn: isSignedIn() });
}

/**
 * Máy chủ gửi kèm thông tin tài khoản mới nhất mỗi lần đồng bộ. Admin đổi
 * quyền, đổi chi nhánh hay tắt chức năng thì máy nhân viên đổi theo ngay,
 * không phải đăng xuất rồi đăng nhập lại.
 */
export function applyServerUser(next) {
  if (!session || !next || next.id !== session.user?.id) return false;
  const cur = session.user || {};
  const keys = ['role', 'branch', 'apps', 'name', 'picture', 'active'];
  const changed = keys.some(k => JSON.stringify(cur[k] ?? null) !== JSON.stringify(next[k] ?? null));
  if (!changed) return false;
  save({ ...session, user: { ...cur, ...next } });
  return true;
}

/** Được dùng chức năng này không. Admin luôn được; chưa cấu hình thì theo vai trò. */
export function canUseApp(appId) {
  const me = user();
  if (!me || me.role === 'admin') return true;
  if (!Array.isArray(me.apps)) return true;
  return me.apps.includes(appId);
}

async function post(payload) {
  return request('/api/auth', { method: 'POST', body: payload });
}

/**
 * Public server settings, fetched once per load. Lets the admin configure
 * Google in one place instead of on every phone.
 */
let serverConfigPromise = null;

export function serverConfig({ force = false } = {}) {
  if (!config.get('apiBase')) return Promise.resolve(null);
  if (force || !serverConfigPromise) {
    serverConfigPromise = api.config()
      .then(res => {
        const patch = {};
        if (res?.google?.clientId && res.google.clientId !== config.get('googleClientId')) {
          patch.googleClientId = res.google.clientId;
        }
        if (res?.workspace && res.workspace !== config.get('workspace')) {
          patch.workspace = res.workspace;
        }
        if (res?.orgName && res.orgName !== config.get('orgName')) {
          patch.orgName = res.orgName;
        }
        if (Object.keys(patch).length) config.set(patch);
        return res;
      })
      .catch(err => { serverConfigPromise = null; throw err; });
  }
  return serverConfigPromise;
}

export async function register({ workspace, username, password, name, email, joinCode }) {
  const res = await post({ action: 'register', workspace, username, password, name, email, joinCode });
  save(res);
  return res;
}

export async function login({ workspace, username, password }) {
  const res = await post({ action: 'login', workspace, username, password });
  save(res);
  return res;
}

export async function loginWithGoogle({ workspace, idToken, joinCode }) {
  const res = await post({ action: 'google', workspace, idToken, joinCode });
  save(res);
  return res;
}

export async function refresh() {
  if (!config.get('apiBase') || !session?.token) return null;
  try {
    const res = await post({ action: 'me' });
    save({ ...session, user: res.user, workspace: res.workspace });
    return res.user;
  } catch (err) {
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) signOut();
    return null;
  }
}

export function signOut() {
  save(null);
}

export async function listUsers() {
  const res = await post({ action: 'users' });
  return res.users || [];
}

export async function createUser(payload) { return post({ action: 'createUser', ...payload }); }
export async function setRole(id, role) { return post({ action: 'setRole', id, role }); }
export async function setActive(id, active) { return post({ action: 'setActive', id, active }); }
export async function resetPassword(id, newPassword) { return post({ action: 'resetPassword', id, newPassword }); }
export async function setBranch(id, branch) { return post({ action: 'setBranch', id, branch }); }
export async function setApps(id, apps) { return post({ action: 'setApps', id, apps }); }
export async function approve(id, { role, branch }) { return post({ action: 'approve', id, role, branch }); }
export async function perms() { return post({ action: 'perms' }); }
export async function setPerms(next) { return post({ action: 'setPerms', perms: next }); }
export async function changeOwnPassword(oldPassword, newPassword) {
  return post({ action: 'password', oldPassword, newPassword });
}
