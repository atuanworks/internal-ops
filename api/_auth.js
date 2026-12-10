// Authentication: password hashing, signed tokens, Google ID tokens, roles.

import crypto from 'node:crypto';
import { getDb, HttpError, ensureIndexes } from './_lib.js';

export const ROLES = ['admin', 'manager', 'staff'];
export const ROLE_RANK = { admin: 3, manager: 2, staff: 1 };

const TOKEN_TTL_DAYS = 30;

function secret() {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 24) {
    throw new HttpError(500, 'Máy chủ chưa cấu hình AUTH_SECRET (chuỗi ngẫu nhiên dài ít nhất 24 ký tự)');
  }
  return value;
}

/* ---------- Passwords ---------- */

export function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 6) {
    throw new HttpError(400, 'Mật khẩu phải từ 6 ký tự trở lên');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
  const [, salt, hash] = stored.split('$');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(String(password ?? ''), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

/* ---------- Tokens ---------- */

const b64 = {
  encode: (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url'),
  decode: (str) => JSON.parse(Buffer.from(str, 'base64url').toString('utf8')),
};

export function signToken(payload, { days = TOKEN_TTL_DAYS } = {}) {
  const body = { ...payload, iat: Date.now(), exp: Date.now() + days * 86400000 };
  const head = b64.encode(body);
  const sig = crypto.createHmac('sha256', secret()).update(head).digest('base64url');
  return `${head}.${sig}`;
}

export function readToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [head, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', secret()).update(head).digest('base64url');
  const a = Buffer.from(sig || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const body = b64.decode(head);
    if (!body?.exp || body.exp < Date.now()) return null;
    return body;
  } catch { return null; }
}

/* ---------- Users ---------- */

export async function usersColl() {
  const db = await getDb();
  await ensureIndexes(db, 'users');
  const coll = db.collection('users');
  // Chỉ mục cũ dạng sparse vẫn ôm cả tài khoản Google (không có username) với
  // username = null, nên người thứ hai vào bằng Google bị E11000. Bỏ nó đi.
  if (globalThis.__usersIndexed) return coll;
  globalThis.__usersIndexed = true;
  await coll.dropIndex('ws_username').catch(() => {});
  try {
    // Chỉ bắt trùng khi thật sự có username (tài khoản mật khẩu).
    await coll.createIndex({ _ws: 1, username: 1 }, {
      unique: true, name: 'ws_username_str',
      partialFilterExpression: { username: { $type: 'string' } },
    });
    await coll.createIndex({ _ws: 1, email: 1 }, { sparse: true, name: 'ws_email' });
  } catch { /* index already there */ }
  return coll;
}

export function publicUser(doc) {
  if (!doc) return null;
  return {
    id: doc._key,
    username: doc.username || '',
    email: doc.email || '',
    name: doc.name || doc.username || doc.email || '',
    role: doc.role || 'staff',
    active: doc.active !== false,
    provider: doc.provider || 'password',
    picture: doc.picture || '',
    branch: doc.branch || '',
    apps: Array.isArray(doc.apps) ? doc.apps : null,
    // Tự vào bằng Google hoặc mã mời: chờ quản trị duyệt, chọn vai trò và chi nhánh.
    pending: doc.pending === true,
    createdAt: doc.createdAt,
    lastLoginAt: doc.lastLoginAt,
  };
}

/** Reads the bearer token and loads the user. Throws when not signed in. */
export async function requireUser(req) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const claims = readToken(token);
  if (!claims) throw new HttpError(401, 'Phiên đăng nhập đã hết hạn, đăng nhập lại giúp em');

  const coll = await usersColl();
  const doc = await coll.findOne({ _id: `${claims.ws}:${claims.sub}` });
  if (!doc) throw new HttpError(401, 'Tài khoản không còn tồn tại');
  if (doc.active === false) throw new HttpError(403, 'Tài khoản đang bị khóa');

  return { user: publicUser(doc), workspace: claims.ws, doc };
}

export function requireRole(user, minimum) {
  if ((ROLE_RANK[user.role] ?? 0) < (ROLE_RANK[minimum] ?? 99)) {
    throw new HttpError(403, 'Tài khoản này không có quyền làm việc đó');
  }
}

/* ---------- Google ---------- */

// Google's signing certificates, cached until they expire. Verifying the
// signature here means no per-login call to Google, so a busy morning of
// sign-ins cannot hit their rate limit.
let jwks = globalThis.__googleJwks || (globalThis.__googleJwks = { keys: null, until: 0 });

async function googleKeys() {
  if (jwks.keys && jwks.until > Date.now()) return jwks.keys;
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!res.ok) throw new HttpError(503, 'Không lấy được khóa xác thực của Google');

  const maxAge = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
  const body = await res.json();
  jwks.keys = body.keys || [];
  jwks.until = Date.now() + (maxAge ? Number(maxAge[1]) * 1000 : 3600_000);
  return jwks.keys;
}

function b64urlJson(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

/** Verify a Google ID token locally: signature, issuer, audience, expiry. */
async function verifyLocally(idToken) {
  const parts = String(idToken).split('.');
  if (parts.length !== 3) throw new HttpError(401, 'Thông tin Google không hợp lệ');

  let header, payload;
  try {
    header = b64urlJson(parts[0]);
    payload = b64urlJson(parts[1]);
  } catch {
    throw new HttpError(401, 'Thông tin Google không đọc được');
  }
  if (header.alg !== 'RS256') throw new HttpError(401, 'Google dùng thuật toán ký lạ');

  const keys = await googleKeys();
  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) throw new HttpError(401, 'Khóa ký của Google không khớp, thử đăng nhập lại');

  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const ok = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    key,
    Buffer.from(parts[2], 'base64url'),
  );
  if (!ok) throw new HttpError(401, 'Chữ ký của Google không hợp lệ');

  return payload;
}

export async function verifyGoogleIdToken(idToken) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new HttpError(400, 'Máy chủ chưa bật đăng nhập Google (thiếu GOOGLE_CLIENT_ID)');

  let info;
  try {
    info = await verifyLocally(idToken);
  } catch (err) {
    if (err instanceof HttpError && err.status === 503) {
      // Google's certificate endpoint is down: fall back to their checker.
      const res = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(idToken));
      if (!res.ok) throw new HttpError(401, 'Google không xác nhận được tài khoản này');
      info = await res.json();
    } else {
      throw err;
    }
  }

  const issuers = ['accounts.google.com', 'https://accounts.google.com'];
  if (!issuers.includes(String(info.iss))) throw new HttpError(401, 'Thông tin không phải do Google cấp');
  if (info.aud !== clientId) throw new HttpError(401, 'Thông tin Google không khớp ứng dụng');
  if (Number(info.exp) * 1000 < Date.now()) throw new HttpError(401, 'Thông tin Google đã hết hạn, bấm đăng nhập lại');
  if (info.email_verified !== true && info.email_verified !== 'true') {
    throw new HttpError(401, 'Email Google này chưa được xác minh');
  }

  return {
    email: String(info.email || '').toLowerCase(),
    name: info.name || info.email,
    picture: info.picture || '',
    sub: String(info.sub),
  };
}

/** Domains allowed to join, e.g. GOOGLE_ALLOWED_DOMAINS="congty.com,chinhanh.vn" */
export function googleDomainAllowed(email) {
  const list = (process.env.GOOGLE_ALLOWED_DOMAINS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return true;
  const domain = email.split('@')[1] || '';
  return list.includes(domain);
}

export function googleEnabled() {
  return Boolean(process.env.GOOGLE_CLIENT_ID);
}
