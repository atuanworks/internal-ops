// REST client for the generic backend. One endpoint shape serves every
// collection, so a new feature needs no new server code.

import * as config from './config.js';
import * as db from './db.js';

export class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

function base() {
  const b = (config.get('apiBase') || '').trim().replace(/\/+$/, '');
  return b;
}

/** Bearer token when signed in; the shared key only as a bootstrap fallback. */
function authHeaders() {
  const headers = { 'content-type': 'application/json' };
  const session = db.read('auth', null);
  if (session?.token) headers.authorization = `Bearer ${session.token}`;
  const ws = config.get('workspace');
  const key = config.get('workspaceKey');
  if (ws) headers['x-workspace'] = ws;
  if (key) headers['x-workspace-key'] = key;
  return headers;
}

async function request(path, { method = 'GET', body, timeout = 20000 } = {}) {
  const root = base();
  if (!root) throw new ApiError('Chưa cấu hình địa chỉ máy chủ', 0, null);

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(root + path, {
      method,
      signal: ctrl.signal,
      headers: authHeaders(),
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    const text = await res.text();
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch { data = { raw: text }; } }

    if (!res.ok) {
      const msg = data?.error || `Máy chủ trả lỗi ${res.status}`;
      throw new ApiError(msg, res.status, data);
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err.name === 'AbortError') throw new ApiError('Máy chủ không trả lời (quá lâu)', 0, null);
    throw new ApiError('Không kết nối được máy chủ', 0, null);
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  health: () => request('/api/health'),

  /** Public settings (Google client id, join rules). No credentials needed. */
  config: () => request('/api/config'),

  /** Delta sync: push local changes, pull everything newer than `since`. */
  sync: (since, changes) => request('/api/sync', {
    method: 'POST',
    body: { since: since || null, changes: changes || {} },
  }),

  /** Full snapshot of one collection. Used on first join. */
  list: (collection) =>
    request(`/api/collection?name=${encodeURIComponent(collection)}`),

  /** Upsert a batch into one collection. */
  put: (collection, records) =>
    request(`/api/collection?name=${encodeURIComponent(collection)}`, {
      method: 'POST', body: { records },
    }),

  /** Hard delete. Normal deletes are soft (deleted:true) and travel via sync. */
  purge: (collection, ids) =>
    request(`/api/collection?name=${encodeURIComponent(collection)}`, {
      method: 'DELETE', body: { ids },
    }),
};

export { request };
