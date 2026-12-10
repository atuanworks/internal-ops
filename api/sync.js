// Delta sync across every collection at once.
//   POST /api/sync { since: "ISO"|null, changes: { items: [...], counts: [...] } }
//     -> { now: "ISO", changes: { items: [...], ... }, pushed: n }
//
// Collections to pull are whatever the client pushed, plus COLLECTIONS from env
// (comma separated) so a device that has nothing yet still receives everything.

import {
  handler, getDb, auth, safeName, body, clean, stamp, unclean, ensureIndexes, HttpError,
  canPush, canUseApp, appOfCollection, branchScope, recordProblem, BRANCH_SCOPED,
} from './_lib.js';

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

  for (const [rawName, records] of Object.entries(changes)) {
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
    for (const raw of records) {
      const doc = stamp(clean(raw, workspace), user);
      if (!doc) continue;

      // Nhân viên: bản ghi luôn mang chi nhánh của chính họ, không tự chọn được.
      if (scope && BRANCH_SCOPED.has(name)) doc.branch = scope;

      const problem = recordProblem(user, name, doc);
      if (problem) { rejected.push({ collection: name, id: doc._key, reason: problem }); continue; }

      // Chỉ ghi đè được bản ghi cùng chi nhánh. Nếu id đã thuộc chi nhánh khác,
      // bộ lọc không khớp, lệnh chèn đụng khóa trùng và bị bỏ qua bên dưới.
      const filter = { _id: doc._id };
      if (scope && BRANCH_SCOPED.has(name)) filter.branch = { $in: [scope, null] };
      // Nhân viên chỉ sửa được hàng ngoài danh sách, không đụng mã trong sổ sách.
      if (name === 'items' && !['admin', 'manager'].includes(user?.role)) filter.adhoc = true;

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

  res.status(200).json({ now, changes: out, pushed, refused, rejected, user: user || null });
});
