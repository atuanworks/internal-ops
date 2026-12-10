// Delta sync across every collection at once.
//   POST /api/sync { since: "ISO"|null, changes: { items: [...], counts: [...] } }
//     -> { now: "ISO", changes: { items: [...], ... }, pushed: n }
//
// Collections to pull are whatever the client pushed, plus COLLECTIONS from env
// (comma separated) so a device that has nothing yet still receives everything.

import {
  handler, getDb, auth, safeName, body, clean, stamp, unclean, ensureIndexes, HttpError,
  canPush, canUseApp, appOfCollection, branchScope, recordProblem, BRANCH_SCOPED, PERM_TABLES,
} from './_lib.js';
import { getPerms, allowed } from './_perms.js';

const DEFAULT_COLLECTIONS = ['items', 'counts', 'adjust', 'activity', 'branches', 'lists'];

// Kéo lùi lại một chút so với mốc lần trước. Bản ghi ghi xong đúng lúc đang
// truy vấn có thể lọt khe; kéo trùng thì vô hại vì máy khách gộp theo id.
const OVERLAP_MS = 5000;
const MAX_PULL = 20000;

function wanted(pushedNames) {
  const fromEnv = (process.env.COLLECTIONS || '')
    .split(',').map(s => s.trim()).filter(Boolean);
  const set = new Set([...DEFAULT_COLLECTIONS, ...fromEnv, ...pushedNames]);
  return [...set].map(safeName);
}

export default handler(async (req, res) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Chỉ nhận POST');
  const { workspace, user } = await auth(req);
  const payload = await body(req);
  const since = typeof payload.since === 'string' ? payload.since : null;
  const changes = payload.changes && typeof payload.changes === 'object' ? payload.changes : {};

  const db = await getDb();
  let pushed = 0;

  // 1. Push.
  const refused = [];          // cả bảng bị từ chối
  const rejected = [];         // từng bản ghi bị từ chối: { collection, id, reason }
  const scope = branchScope(user);

  // Đợt kiểm của chi nhánh đã chốt thì không nhận thêm số kiểm, số hư, thanh lý.
  // Xem lần nạp danh sách mới nhất của chi nhánh: có closedAt là đã khóa.
  const LOCKED_BY_CLOSE = new Set(['counts', 'adjust']);
  const closedCache = new Map();
  async function branchClosed(branch) {
    const key = branch || '';
    if (closedCache.has(key)) return closedCache.get(key);
    const byBranch = branch ? { branch } : { $or: [{ branch: null }, { branch: '' }, { branch: { $exists: false } }] };
    const lst = await db.collection('lists')
      .find({ _ws: workspace, deleted: { $ne: true }, ...byBranch })
      .sort({ uploadedAt: -1 }).limit(1).next();
    const closed = Boolean(lst?.closedAt);
    closedCache.set(key, closed);
    return closed;
  }

  // Phân quyền của nhóm (quản trị chỉnh ở mục Người dùng).
  const perms = await getPerms(workspace);
  const KHONG_DUOC = 'không có quyền';

  /** Bản ghi này cần quyền gì, và tài khoản có quyền đó không. Trả về lý do từ chối. */
  function permProblem(name, doc, cur) {
    if (!user) return '';
    const co = (id) => allowed(perms, user, id);
    if (name === 'counts') {
      if (!cur) return co('kiem') ? '' : KHONG_DUOC;
      if (cur._createdBy && cur._createdBy !== user.id) return co('sualannhap') ? '' : 'không được sửa lần nhập của người khác';
      return co('kiem') ? '' : KHONG_DUOC;
    }
    if (name === 'adjust') return co('thanhly') ? '' : KHONG_DUOC;
    if (name === 'items') {
      if (doc.adhoc === true && (!cur || cur.adhoc === true)) return co('hangmoi') || co('danhmuc') ? '' : KHONG_DUOC;
      return co('danhmuc') ? '' : 'không được sửa danh mục';
    }
    if (name === 'lists') {
      if (!cur) return co('danhmuc') ? '' : 'không được nạp danh sách';
      const doiChot = String(cur.closedAt || '') !== String(doc.closedAt || '');
      const doiLo = String(cur.batch || '') !== String(doc.batch || '') || String(cur.uploadedAt || '') !== String(doc.uploadedAt || '');
      if (doiChot && !co('chot')) return 'không được chốt hay mở lại đợt kiểm';
      if (doiLo && !co('danhmuc')) return 'không được nạp danh sách';
      if (!doiChot && !doiLo && !co('chot') && !co('danhmuc')) return KHONG_DUOC;
      return '';
    }
    return '';
  }

  // Mở lại hay chốt đợt kiểm gửi cùng đợt với số kiểm thì xử lý danh sách trước.
  const order = Object.keys(changes).sort((a, b) => (a === 'lists' ? -1 : b === 'lists' ? 1 : 0));

  for (const rawName of order) {
    const records = changes[rawName];
    if (!Array.isArray(records) || !records.length) continue;
    const name = safeName(rawName);
    if (!canPush(user, name)) {
      refused.push(name);
      for (const r of records) rejected.push({ collection: name, id: String(r?._id || ''), reason: 'không có quyền' });
      continue;
    }
    const coll = db.collection(name);
    await ensureIndexes(db, name);
    const ops = [];

    // Bản ghi đang có trên máy chủ: cần để biết là thêm mới hay sửa, sửa của ai,
    // có đổi trạng thái chốt không.
    let existing = new Map();
    if (user && PERM_TABLES.has(name)) {
      const ids = records.map(r => `${workspace}:${String(r?._id || '').trim()}`).filter(id => !id.endsWith(':'));
      const found = await coll.find({ _id: { $in: ids } })
        .project({ _createdBy: 1, closedAt: 1, batch: 1, uploadedAt: 1, adhoc: 1 }).toArray();
      existing = new Map(found.map(d => [d._id, d]));
    }

    for (const raw of records) {
      const doc = stamp(clean(raw, workspace), user);
      if (!doc) continue;

      // Nhân viên: bản ghi luôn mang chi nhánh của chính họ, không tự chọn được.
      if (scope && BRANCH_SCOPED.has(name)) doc.branch = scope;

      const problem = recordProblem(user, name, doc);
      if (problem) { rejected.push({ collection: name, id: doc._key, reason: problem }); continue; }

      const thieuQuyen = permProblem(name, doc, existing.get(doc._id));
      if (thieuQuyen) { rejected.push({ collection: name, id: doc._key, reason: thieuQuyen }); continue; }

      if (LOCKED_BY_CLOSE.has(name) && await branchClosed(doc.branch)) {
        rejected.push({ collection: name, id: doc._key, reason: 'đợt kiểm đã chốt' });
        continue;
      }

      // Chỉ ghi đè được bản ghi cùng chi nhánh. Nếu id đã thuộc chi nhánh khác,
      // bộ lọc không khớp, lệnh chèn đụng khóa trùng và bị bỏ qua bên dưới.
      const filter = { _id: doc._id };
      if (scope && BRANCH_SCOPED.has(name)) filter.branch = { $in: [scope, null] };
      // Nhân viên chỉ sửa được hàng ngoài danh sách, không đụng mã trong sổ sách.
      if (name === 'items' && user && !allowed(perms, user, 'danhmuc')) filter.adhoc = true;

      ops.push({
        updateOne: {
          filter,
          update: [{
            $set: {
              merged: {
                $cond: [
                  { $gt: ['$updatedAt', doc.updatedAt] },
                  '$$ROOT',
                  { $mergeObjects: ['$$ROOT', doc] },
                ],
              },
              // Người tạo bản ghi đầu tiên phải giữ nguyên.
              keepCreated: {
                _createdBy: { $ifNull: ['$_createdBy', doc._createdBy] },
                _createdByName: { $ifNull: ['$_createdByName', doc._createdByName] },
                _createdAt: { $ifNull: ['$_createdAt', doc._createdAt] },
              },
            },
          }, { $replaceRoot: { newRoot: { $mergeObjects: ['$merged', '$keepCreated'] } } }],
          upsert: true,
        },
      });
    }
    if (!ops.length) continue;
    try {
      await coll.bulkWrite(ops, { ordered: false });
      pushed += ops.length;
    } catch (err) {
      // Khóa trùng = cố ghi vào bản ghi của chi nhánh khác. Các lệnh còn lại vẫn chạy.
      const errors = err?.writeErrors || err?.result?.result?.writeErrors || [];
      const dup = errors.filter(e => (e.code ?? e.err?.code) === 11000);
      if (!errors.length || dup.length !== errors.length) throw err;
      pushed += ops.length - dup.length;
      for (const e of dup) {
        const op = ops[e.index ?? e.err?.index];
        rejected.push({ collection: name, id: String(op?.updateOne?.filter?._id || '').split(':').slice(1).join(':'), reason: 'khác chi nhánh' });
      }
    }
    if (name === 'lists') closedCache.clear();   // vừa chốt hoặc mở lại: đọc lại
  }

  // 2. Pull, lọc theo giờ MÁY CHỦ ghi nhận (_byAt), không theo giờ điện thoại.
  // Điện thoại chạy chậm giờ thì updatedAt của nó nằm sau mốc của máy khác,
  // lọc theo updatedAt sẽ làm số nó nhập không bao giờ tới máy khác.
  const now = new Date().toISOString();
  const out = {};
  const sinceAt = since ? new Date(Date.parse(since) - OVERLAP_MS).toISOString() : null;

  for (const name of wanted(Object.keys(changes))) {
    if (!canUseApp(user, appOfCollection(name))) continue;
    const filter = { _ws: workspace };
    if (sinceAt) {
      filter.$or = [
        { _byAt: { $gt: sinceAt } },
        { _byAt: { $exists: false }, updatedAt: { $gt: sinceAt } },   // dữ liệu cũ
      ];
    }
    if (scope !== null && BRANCH_SCOPED.has(name)) {
      if (!scope) continue;                 // chưa xếp chi nhánh: không gửi gì
      filter.branch = scope;
    }
    await ensureIndexes(db, name);
    const docs = await db.collection(name)
      .find(filter)
      .sort({ _byAt: 1, updatedAt: 1 })
      .limit(MAX_PULL)
      .toArray();
    if (docs.length) out[name] = docs.map(unclean);
  }

  res.status(200).json({ now, changes: out, pushed, refused, rejected, user: user || null, perms });
});
