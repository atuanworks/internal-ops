// Phân quyền của từng nhóm (workspace): mỗi việc thì vai trò nào được làm.
// Lưu ở bảng `workspaces`, một bản ghi cho mỗi nhóm. Định nghĩa quyền nằm ở
// assets/js/core/perms-def.js, dùng chung với app.

import { getDb } from './_lib.js';
import { PERMS, PERM_IDS, LEVELS, resolvePerms, roleAllowed } from '../assets/js/core/perms-def.js';

export { PERMS, resolvePerms, roleAllowed };

const cache = new Map();        // workspace -> { at, perms }
const TTL_MS = 15_000;

export async function getPerms(workspace) {
  const hit = cache.get(workspace);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.perms;
  const db = await getDb();
  const doc = await db.collection('workspaces').findOne({ _id: workspace });
  const perms = resolvePerms(doc?.perms);
  cache.set(workspace, { at: Date.now(), perms });
  return perms;
}

/** Lưu phân quyền mới. Chỉ nhận quyền có trong danh sách và mức hợp lệ. */
export async function setPerms(workspace, input, byUser) {
  const clean = {};
  for (const [k, v] of Object.entries(input || {})) {
    if (PERM_IDS.has(k) && LEVELS.includes(v)) clean[k] = v;
  }
  const perms = resolvePerms(clean);
  const db = await getDb();
  await db.collection('workspaces').updateOne(
    { _id: workspace },
    { $set: { perms, permsAt: new Date().toISOString(), permsBy: byUser?.name || byUser?.username || '' } },
    { upsert: true },
  );
  cache.set(workspace, { at: Date.now(), perms });
  return perms;
}

/** Tài khoản này có được làm việc này không. Không có tài khoản (khóa API) thì được. */
export function allowed(perms, user, id) {
  if (!user) return true;
  return roleAllowed(perms, user.role, id);
}
