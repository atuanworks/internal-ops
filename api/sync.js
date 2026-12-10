// Delta sync across every collection at once.
//   POST /api/sync { since: "ISO"|null, changes: { items: [...], counts: [...] } }
//     -> { now: "ISO", changes: { items: [...], ... }, pushed: n }
//
// Collections to pull are whatever the client pushed, plus COLLECTIONS from env
// (comma separated) so a device that has nothing yet still receives everything.

import { handler, getDb, auth, safeName, body, clean, stamp, unclean, ensureIndexes, canWrite, HttpError } from './_lib.js';

const DEFAULT_COLLECTIONS = ['items', 'counts', 'adjust', 'activity'];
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
  const refused = [];
  for (const [rawName, records] of Object.entries(changes)) {
    if (!Array.isArray(records) || !records.length) continue;
    const name = safeName(rawName);
    // A device may hold edits its account is not allowed to push. Drop those
    // and tell the client, instead of failing the whole sync.
    if (!canWrite(user, name)) { refused.push(name); continue; }
    const coll = db.collection(name);
    await ensureIndexes(db, name);
    const ops = [];
    for (const raw of records) {
      const doc = stamp(clean(raw, workspace), user);
      if (!doc) continue;
      ops.push({
        updateOne: {
          filter: { _id: doc._id },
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
    if (ops.length) {
      await coll.bulkWrite(ops, { ordered: false });
      pushed += ops.length;
    }
  }

  // 2. Pull. `now` is read before the query so nothing written during it is missed.
  const now = new Date().toISOString();
  const out = {};
  for (const name of wanted(Object.keys(changes))) {
    const filter = { _ws: workspace };
    if (since) filter.updatedAt = { $gt: since };
    await ensureIndexes(db, name);
    const docs = await db.collection(name)
      .find(filter)
      .sort({ updatedAt: 1 })
      .limit(MAX_PULL)
      .toArray();
    if (docs.length) out[name] = docs.map(unclean);
  }

  res.status(200).json({ now, changes: out, pushed, refused, user: user || null });
});
