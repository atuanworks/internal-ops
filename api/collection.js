// Generic CRUD for one collection. Works for every feature, present and future.
//   GET    /api/collection?name=items        -> { records: [...] }
//   POST   /api/collection?name=items        { records: [...] }  upsert
//   DELETE /api/collection?name=items        { ids: [...] }      hard delete

import {
  handler, getDb, auth, safeName, body, clean, stamp, unclean, ensureIndexes, assertWrite, HttpError,
  canUseApp, appOfCollection, branchScope, BRANCH_SCOPED,
} from './_lib.js';

// Ghi trực tiếp qua đây bỏ qua luật chi nhánh và luật từng bản ghi của
// /api/sync, nên chỉ admin được dùng. Web thường chỉ đi qua /api/sync.
function adminOnly(user) {
  if (user && user.role !== 'admin') {
    throw new HttpError(403, 'Chỉ quản trị được ghi trực tiếp. Dùng đồng bộ thông thường.');
  }
}

const MAX_BATCH = 2000;

export default handler(async (req, res) => {
  const { workspace, user } = await auth(req);
  const name = safeName(new URL(req.url, 'http://x').searchParams.get('name'));
  const db = await getDb();
  const coll = db.collection(name);
  await ensureIndexes(db, name);

  if (req.method === 'GET') {
    if (!canUseApp(user, appOfCollection(name))) throw new HttpError(403, 'Tài khoản chưa được dùng chức năng này');
    const filter = { _ws: workspace };
    const scope = branchScope(user);
    if (scope !== null && BRANCH_SCOPED.has(name)) filter.branch = scope || '__none__';
    const docs = await coll.find(filter).limit(20000).toArray();
    res.status(200).json({ records: docs.map(unclean), count: docs.length });
    return;
  }

  if (req.method === 'POST') {
    adminOnly(user);
    assertWrite(user, name);
    const payload = await body(req);
    const records = Array.isArray(payload.records) ? payload.records : [];
    if (!records.length) { res.status(200).json({ upserted: 0 }); return; }
    if (records.length > MAX_BATCH) throw new HttpError(413, `Gửi quá nhiều bản ghi một lúc (tối đa ${MAX_BATCH})`);

    const ops = [];
    for (const raw of records) {
      const doc = stamp(clean(raw, workspace), user);
      if (!doc) continue;
      ops.push({
        updateOne: {
          filter: { _id: doc._id },
          // Last write wins, and an older write never overwrites a newer one.
          update: [{
            $set: {
              merged: {
                $cond: [
                  { $gt: ['$updatedAt', doc.updatedAt] },
                  '$$ROOT',
                  { $mergeObjects: ['$$ROOT', doc] },
                ],
              },
              // Người tạo bản ghi đầu tiên phải giữ nguyên: lần ghi sau chỉ
              // cập nhật người sửa gần nhất, không đè lên người tạo.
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
    if (!ops.length) { res.status(200).json({ upserted: 0 }); return; }
    const out = await coll.bulkWrite(ops, { ordered: false });
    res.status(200).json({
      upserted: (out.upsertedCount || 0) + (out.modifiedCount || 0),
      at: new Date().toISOString(),
    });
    return;
  }

  if (req.method === 'DELETE') {
    // Nhật ký chỉ ghi thêm. Xóa được nhật ký thì nó không còn là bằng chứng.
    if (name === 'activity') {
      throw new HttpError(403, 'Không xóa được nhật ký hoạt động');
    }
    adminOnly(user);
    assertWrite(user, name);
    const payload = await body(req);
    const ids = (Array.isArray(payload.ids) ? payload.ids : []).map(id => `${workspace}:${id}`);
    if (!ids.length) { res.status(200).json({ deleted: 0 }); return; }
    const out = await coll.deleteMany({ _id: { $in: ids }, _ws: workspace });
    res.status(200).json({ deleted: out.deletedCount || 0 });
    return;
  }

  throw new HttpError(405, 'Phương thức không được hỗ trợ');
});
