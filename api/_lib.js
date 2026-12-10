// Shared backend helpers: Mongo connection, auth guard, CORS, body parsing.
// Generic on purpose: any collection name a new feature invents works here
// with no code change.

import { MongoClient } from 'mongodb';

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB || 'quanly';

/**
 * Connect on first use, not at import, so an endpoint that needs no database
 * (for example /api/config) never opens one. The promise is cached on
 * globalThis, so warm invocations reuse the same pool.
 */
function connect() {
  if (!globalThis.__mongoClientPromise) {
    globalThis.__mongoClientPromise = new MongoClient(uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 8000,
    }).connect().catch(err => {
      // Do not cache a failed connection: the next request should retry.
      globalThis.__mongoClientPromise = null;
      throw err;
    });
  }
  return globalThis.__mongoClientPromise;
}

export async function getDb() {
  if (!uri) throw new HttpError(500, 'Máy chủ chưa cấu hình MONGODB_URI');
  const client = await connect();
  return client.db(dbName);
}

/** Index per collection, created once per warm instance. */
const indexed = globalThis.__indexedColls || (globalThis.__indexedColls = new Set());

export async function ensureIndexes(db, name) {
  if (indexed.has(name)) return;
  indexed.add(name);
  try {
    await db.collection(name).createIndexes([
      { key: { _ws: 1, updatedAt: 1 }, name: 'ws_updated' },
      { key: { _ws: 1, _byAt: 1 }, name: 'ws_server_at' },
      { key: { _ws: 1, _key: 1 }, name: 'ws_key' },
    ]);
  } catch (err) {
    indexed.delete(name);
    console.warn('[api] createIndexes', name, err.message);
  }
}

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** Collection names a client may touch. Lowercase, so a new feature just works. */
const NAME_RE = /^[a-z][a-z0-9_]{1,30}$/;

export function safeName(name) {
  const value = String(name || '').trim();
  if (!NAME_RE.test(value)) throw new HttpError(400, `Tên bảng không hợp lệ: ${value}`);
  return value;
}

/**
 * Legacy key auth, kept only for a quick bootstrap before accounts exist.
 * Turn it on with ALLOW_KEY_AUTH=1; leave it off once people have logins.
 *   WORKSPACE_KEYS=451ntt:s3cret,khac:abc123
 */
function keyTable() {
  const table = new Map();
  const list = process.env.WORKSPACE_KEYS || '';
  for (const pair of list.split(',').map(s => s.trim()).filter(Boolean)) {
    const i = pair.indexOf(':');
    if (i > 0) table.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
  if (process.env.WORKSPACE && process.env.WORKSPACE_KEY) {
    table.set(process.env.WORKSPACE.trim(), process.env.WORKSPACE_KEY.trim());
  }
  return table;
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Who is calling. A signed-in account is the normal path; the shared key is a
 * fallback that an operator has to switch on.
 * Returns { workspace, user } where user is null for key auth.
 */
export async function auth(req) {
  const header = String(req.headers.authorization || '');
  if (header.startsWith('Bearer ')) {
    const { requireUser } = await import('./_auth.js');
    const { user, workspace } = await requireUser(req);
    // Chưa được duyệt thì chưa được đọc hay ghi dữ liệu nào của nhóm.
    if (user.pending) throw new HttpError(403, 'Tài khoản đang chờ quản trị duyệt');
    return { workspace, user };
  }

  if (process.env.ALLOW_KEY_AUTH !== '1') {
    throw new HttpError(401, 'Chưa đăng nhập');
  }
  const table = keyTable();
  if (!table.size) throw new HttpError(500, 'Máy chủ chưa cấu hình WORKSPACE_KEYS');

  const workspace = String(req.headers['x-workspace'] || '').trim();
  const key = String(req.headers['x-workspace-key'] || '').trim();
  if (!workspace || !key) throw new HttpError(401, 'Thiếu mã nhóm hoặc khóa bí mật');

  const expected = table.get(workspace);
  if (!expected || !timingSafeEqual(expected, key)) {
    throw new HttpError(401, 'Mã nhóm hoặc khóa bí mật không đúng');
  }
  return { workspace, user: null };
}

/**
 * Who may write what. Everyone signed in records counts; changing the master
 * list or the closing figures is a manager job.
 *   WRITE_POLICY=items:manager,counts:staff,adjust:manager
 */
const DEFAULT_POLICY = {
  items: 'manager', adjust: 'manager', users: 'admin',
  branches: 'admin',   // chỉ admin tạo, đổi tên chi nhánh
  lists: 'manager',    // ghi nhận lần nạp danh sách mới nhất
};
// Nhật ký: mọi tài khoản đều ghi thêm được (staff nhập kiểm cũng phải ghi được),
// nên không đặt mức quyền riêng. Xóa thì chặn ở api/collection.js.
const RANK = { admin: 3, manager: 2, staff: 1 };

export function canWrite(user, collection) {
  if (!user) return true;                       // key auth: operator takes responsibility
  const policy = { ...DEFAULT_POLICY };
  for (const pair of (process.env.WRITE_POLICY || '').split(',').map(s => s.trim()).filter(Boolean)) {
    const i = pair.indexOf(':');
    if (i > 0) policy[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
  }
  const needed = policy[collection] || 'staff';
  return (RANK[user.role] ?? 0) >= (RANK[needed] ?? 99);
}

/* ---------- Chi nhánh và quyền dùng chức năng ---------- */

// Các bảng thuộc về một chi nhánh. Nhân viên chỉ thấy và chỉ ghi được dữ liệu
// của chi nhánh mình; admin thấy hết. Bảng không có ở đây (users, branches)
// là dùng chung cho cả hệ thống.
export const BRANCH_SCOPED = new Set(['items', 'counts', 'adjust', 'activity', 'lists']);

// Chức năng nào dùng bảng nào. Admin tắt một chức năng của ai thì máy chủ
// cũng ngừng gửi và ngừng nhận dữ liệu chức năng đó của người ấy, không chỉ
// giấu trên giao diện.
export const APP_COLLECTIONS = {
  kiemke: ['items', 'counts', 'adjust', 'activity', 'lists'],
};

export function appOfCollection(name) {
  for (const [app, list] of Object.entries(APP_COLLECTIONS)) if (list.includes(name)) return app;
  return null;
}

/** Tài khoản có được dùng chức năng này không. Admin luôn được. */
export function canUseApp(user, app) {
  if (!user || !app) return true;
  if (user.role === 'admin') return true;
  if (!Array.isArray(user.apps)) return true;      // chưa cấu hình: theo quyền mặc định
  return user.apps.includes(app);
}

/**
 * Phạm vi chi nhánh của tài khoản.
 *   null      -> thấy mọi chi nhánh (admin)
 *   'cn01'    -> chỉ chi nhánh đó
 *   ''        -> chưa được xếp chi nhánh: không thấy dữ liệu chi nhánh nào
 */
export function branchScope(user) {
  if (!user) return null;
  if (user.role === 'admin') return null;
  return String(user.branch || '');
}

/**
 * Kiểm tra từng bản ghi trước khi ghi. Trả về lý do từ chối, hoặc rỗng nếu được.
 * Đây là chỗ chặn thật; giao diện ẩn nút chỉ để đỡ bấm nhầm.
 */
export function recordProblem(user, name, doc) {
  if (!user) return '';
  const scope = branchScope(user);
  if (scope !== null && BRANCH_SCOPED.has(name)) {
    if (!scope) return 'chưa được xếp chi nhánh';
    if (doc.branch && doc.branch !== scope) return 'khác chi nhánh';
  }
  // Việc nào vai trò nào được làm thì xét theo phân quyền của nhóm, ở api/sync.js.
  return '';
}

export const PERM_TABLES = new Set(['items', 'lists', 'adjust', 'counts']);

/** Bảng này tài khoản có được ghi không (ở mức cả bảng). */
export function canPush(user, name) {
  if (!canUseApp(user, appOfCollection(name))) return false;
  // Các bảng kiểm kê: xét từng bản ghi theo phân quyền của nhóm (api/sync.js).
  if (user && PERM_TABLES.has(name)) return true;
  return canWrite(user, name);
}

export function assertWrite(user, collection) {
  if (!canWrite(user, collection)) {
    throw new HttpError(403, `Tài khoản ${user?.role || ''} không được sửa bảng "${collection}"`);
  }
}

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '*')
  .split(',').map(s => s.trim()).filter(Boolean);

export function cors(req, res) {
  const origin = req.headers.origin || '';
  const allow = ALLOWED_ORIGINS.includes('*')
    ? (origin || '*')
    : (ALLOWED_ORIGINS.includes(origin) ? origin : '');
  if (allow) {
    res.setHeader('Access-Control-Allow-Origin', allow);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'content-type,x-workspace,x-workspace-key');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  return false;
}

export async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); }
  catch { throw new HttpError(400, 'Nội dung gửi lên không phải JSON hợp lệ'); }
}

/** Strip anything that could confuse Mongo or let a client overwrite plumbing. */
/**
 * Đóng dấu danh tính lên bản ghi, lấy từ token chứ không lấy từ dữ liệu client
 * gửi lên. Client sửa được localStorage của chính nó, nên tên người ghi trong
 * đó không đáng tin. Mấy trường `_by*` này là bản ghi nhận chính thức.
 */
export function stamp(doc, user) {
  if (!doc || !user) return doc;
  const at = new Date().toISOString();
  doc._by = user.id || '';
  doc._byName = user.name || user.username || '';
  doc._byAt = at;
  if (!doc._createdBy) {
    doc._createdBy = doc._by;
    doc._createdByName = doc._byName;
    doc._createdAt = at;
  }
  return doc;
}

export function clean(record, workspace) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  const id = String(record._id || '').trim();
  if (!id || id.length > 80) return null;

  const out = {};
  for (const [k, v] of Object.entries(record)) {
    // Client không được tự khai mình là ai: các trường _by* do máy chủ đặt.
    if (k.startsWith('$') || k.includes('.') || k === '_ws' || k === '_srv') continue;
    if (k === '_by' || k === '_byName' || k === '_byAt' || k === '_createdBy'
        || k === '_createdByName' || k === '_createdAt') continue;
    if (typeof v === 'function' || v === undefined) continue;
    out[k] = v;
  }
  out._id = `${workspace}:${id}`;
  out._key = id;
  out._ws = workspace;
  out.updatedAt = typeof record.updatedAt === 'string' ? record.updatedAt : new Date().toISOString();
  return out;
}

/** Shape sent back to the client: the plumbing fields are dropped. */
export function unclean(doc) {
  const { _id, _key, _ws, _srv, _by, _byName, _byAt,
          _createdBy, _createdByName, _createdAt, ...rest } = doc;
  return {
    ...rest,
    _id: _key,
    // Vết do máy chủ ghi, client chỉ đọc.
    savedBy: _by || '',
    savedByName: _byName || '',
    savedAt: _byAt || '',
    createdBy: _createdBy || '',
    createdByName: _createdByName || '',
    createdAt: _createdAt || rest.createdAt || '',
  };
}

export function handler(fn) {
  return async (req, res) => {
    if (cors(req, res)) return;
    try {
      await fn(req, res);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status >= 500) console.error('[api]', err);
      res.status(status).json({ error: err.message || 'Lỗi máy chủ' });
    }
  };
}
