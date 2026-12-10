// Offline-first collection store with delta sync.
//
// Any module can declare a collection by name. Records are plain objects with
// `_id`, `updatedAt` and an optional `deleted` flag; merge rule is
// last-write-wins per record, which is what a counting workflow needs.
// New features need no changes here and no changes on the server.

import * as db from './db.js';
import * as config from './config.js';
import { api, ApiError } from './api.js';
import { emit, on } from './bus.js';
import { uid, throttle } from './util.js';

const registry = new Map();

export function collection(name) {
  if (!/^[a-z][a-z0-9_]{1,30}$/.test(name)) {
    throw new Error(`Tên collection không hợp lệ: ${name}`);
  }
  if (!registry.has(name)) registry.set(name, new Collection(name));
  return registry.get(name);
}

export function collections() { return [...registry.values()]; }

class Collection {
  constructor(name) {
    this.name = name;
    this.storeKey = `coll.${name}`;
    /** @type {Map<string, object>} id -> record (includes soft-deleted) */
    this.map = new Map();
    this.listeners = new Set();
    this.dirty = new Set(db.read(`dirty.${name}`, []));

    for (const rec of db.read(this.storeKey, [])) {
      if (rec && rec._id) this.map.set(rec._id, rec);
    }
  }

  // ---- reads ----
  /** Live records, newest first by default comparator. */
  all() {
    const out = [];
    for (const rec of this.map.values()) if (!rec.deleted) out.push(rec);
    return out;
  }
  raw() { return [...this.map.values()]; }
  byId(id) {
    const rec = this.map.get(id);
    return rec && !rec.deleted ? rec : null;
  }
  find(fn) { return this.all().find(fn) ?? null; }
  filter(fn) { return this.all().filter(fn); }
  get size() { return this.all().length; }

  // ---- writes ----
  put(partial, { local = false } = {}) {
    const rec = {
      ...partial,
      _id: partial._id || uid(this.name.slice(0, 3)),
      updatedAt: new Date().toISOString(),
    };
    this.map.set(rec._id, rec);
    if (!local) this.dirty.add(rec._id);
    this.#commit([rec._id]);
    return rec;
  }

  putMany(records, { local = false } = {}) {
    const ids = [];
    const now = new Date().toISOString();
    for (const partial of records) {
      const rec = { ...partial, _id: partial._id || uid(this.name.slice(0, 3)), updatedAt: now };
      this.map.set(rec._id, rec);
      if (!local) this.dirty.add(rec._id);
      ids.push(rec._id);
    }
    this.#commit(ids);
    return ids;
  }

  patch(id, patch) {
    const cur = this.map.get(id);
    if (!cur) return null;
    return this.put({ ...cur, ...patch, _id: id });
  }

  /** Soft delete: travels through sync so other devices drop it too. */
  remove(id) {
    const cur = this.map.get(id);
    if (!cur) return false;
    this.put({ ...cur, deleted: true, _id: id });
    return true;
  }

  removeMany(ids) {
    const now = new Date().toISOString();
    const touched = [];
    for (const id of ids) {
      const cur = this.map.get(id);
      if (!cur) continue;
      this.map.set(id, { ...cur, deleted: true, updatedAt: now });
      this.dirty.add(id);
      touched.push(id);
    }
    this.#commit(touched);
    return touched.length;
  }

  /** Replace the whole collection (Excel import that should overwrite). */
  replaceAll(records) {
    const now = new Date().toISOString();
    for (const [id, rec] of this.map) {
      if (!rec.deleted) {
        this.map.set(id, { ...rec, deleted: true, updatedAt: now });
        this.dirty.add(id);
      }
    }
    this.putMany(records);
  }

  /** Apply records that came from the server. Does not mark them dirty. */
  merge(records) {
    let changed = 0;
    for (const incoming of records || []) {
      if (!incoming?._id) continue;
      const cur = this.map.get(incoming._id);
      // A local edit that has not reached the server yet always wins, so a
      // slow pull cannot undo what the user just typed.
      if (cur && this.dirty.has(incoming._id)) continue;
      if (cur && cur.updatedAt && incoming.updatedAt && cur.updatedAt > incoming.updatedAt) continue;
      this.map.set(incoming._id, incoming);
      changed++;
    }
    if (changed) {
      db.write(this.storeKey, this.raw());
      this.#notify([]);
    }
    return changed;
  }

  pending() {
    const out = [];
    for (const id of this.dirty) {
      const rec = this.map.get(id);
      if (rec) out.push(rec);
    }
    return out;
  }

  clearPending(ids) {
    for (const id of ids) this.dirty.delete(id);
    db.write(`dirty.${this.name}`, [...this.dirty]);
  }

  /** Drop records locally without telling the server (cleanup, wipe). */
  forget(ids) {
    for (const id of ids) { this.map.delete(id); this.dirty.delete(id); }
    db.write(this.storeKey, this.raw());
    db.write(`dirty.${this.name}`, [...this.dirty]);
    this.#notify([]);
  }

  // ---- plumbing ----
  #commit(ids) {
    db.write(this.storeKey, this.raw());
    db.write(`dirty.${this.name}`, [...this.dirty]);
    this.#notify(ids);
    scheduleSync();
  }

  #notify(ids) {
    for (const fn of this.listeners) {
      try { fn({ collection: this.name, ids }); } catch (err) { console.error(err); }
    }
    emit('store:changed', { collection: this.name, ids });
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

/* ============================================================
   Sync engine
   ============================================================ */

export const sync = {
  state: 'local',      // local | syncing | online | offline | error
  lastAt: null,
  lastError: null,
};

function setState(state, error = null) {
  sync.state = state;
  sync.lastError = error;
  emit('sync:state', { ...sync });
}

let inFlight = null;

export async function syncNow({ silent = false } = {}) {
  if (!config.isShared()) { setState('local'); return { skipped: 'offline-mode' }; }
  if (inFlight) return inFlight;
  if (!navigator.onLine) { setState('offline'); return { skipped: 'no-network' }; }

  inFlight = (async () => {
    setState('syncing');
    const changes = {};
    for (const coll of collections()) {
      const pend = coll.pending();
      if (pend.length) changes[coll.name] = pend;
    }
    // Phạm vi dữ liệu máy chủ gửi cho tài khoản này. Đổi phạm vi (admin xếp
    // sang chi nhánh khác, mở thêm chức năng) thì phải kéo lại từ đầu, vì dữ
    // liệu chi nhánh mới cũ hơn mốc lần trước nên sẽ không tự về.
    const scopeKey = scopeOf();
    if (db.read('sync.scope', null) !== scopeKey) {
      db.write('sync.cursor', null);
      db.write('sync.scope', scopeKey);
    }
    const since = db.read('sync.cursor', null);

    try {
      const res = await api.sync(since, changes);

      // Server acknowledged what we pushed.
      for (const coll of collections()) {
        const pushed = changes[coll.name];
        if (pushed?.length) coll.clearPending(pushed.map(r => r._id));
      }
      // Bản ghi bị từ chối thì đừng giữ lặng lẽ trên máy, người dùng sẽ tưởng
      // đã đồng bộ. Báo ra để màn hình hiện cảnh báo.
      if (res?.rejected?.length) emit('sync:rejected', { items: res.rejected });

      // Quyền hay chi nhánh vừa đổi trên máy chủ: cập nhật ngay, rồi kéo lại.
      if (res?.user) {
        const { applyServerUser } = await import('./auth.js');
        if (applyServerUser(res.user) && scopeOf() !== scopeKey) {
          db.write('sync.cursor', null);
          db.write('sync.scope', scopeOf());
          queueMicrotask(() => syncNow({ silent: true }).catch(() => {}));
        }
      }
      // Phân quyền của nhóm: quản trị đổi là máy này đổi theo.
      if (res?.perms) {
        const permsMod = await import('./perms.js');
        permsMod.apply(res.perms);
      }
      // Apply what came back.
      let pulled = 0;
      for (const [name, records] of Object.entries(res?.changes || {})) {
        pulled += collection(name).merge(records);
      }
      if (res?.now) db.write('sync.cursor', res.now);

      sync.lastAt = new Date().toISOString();
      db.write('sync.lastAt', sync.lastAt);
      setState('online');
      if (!silent) emit('sync:done', { pulled, pushed: Object.values(changes).flat().length });
      return { pulled, pushed: Object.values(changes).flat().length };
    } catch (err) {
      const offline = err instanceof ApiError && err.status === 0;
      setState(offline ? 'offline' : 'error', err.message);
      emit('sync:failed', { error: err });
      throw err;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

const SYNC_EVERY_MS = 8000;

/** Khóa mô tả phạm vi dữ liệu của tài khoản đang dùng. */
function scopeOf() {
  const u = db.read('auth', null)?.user;
  if (!u) return 'local';
  return [u.id, u.role, u.branch || '', JSON.stringify(u.apps ?? null)].join('|');
}

const scheduleSync = throttle(() => {
  if (config.get('autoSync')) syncNow({ silent: true }).catch(() => {});
}, 2500);

let timer = null;

export function startSync() {
  sync.lastAt = db.read('sync.lastAt', null);
  setState(config.isShared() ? (navigator.onLine ? 'online' : 'offline') : 'local');

  addEventListener('online', () => syncNow({ silent: true }).catch(() => {}));
  addEventListener('offline', () => setState('offline'));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncNow({ silent: true }).catch(() => {});
  });
  on('config:changed', () => {
    setState(config.isShared() ? (navigator.onLine ? 'online' : 'offline') : 'local');
    syncNow({ silent: true }).catch(() => {});
  });

  clearInterval(timer);
  // Đang mở màn hình thì 8 giây hỏi một lần: admin vừa nạp danh sách thì
  // nhân viên thấy gần như ngay. Ẩn tab thì nghỉ, đỡ tốn pin và mạng.
  timer = setInterval(() => {
    if (!document.hidden) syncNow({ silent: true }).catch(() => {});
  }, SYNC_EVERY_MS);

  syncNow({ silent: true }).catch(() => {});
}

/** First join on a device with no data: pull full snapshots. */
export async function pullSnapshot(names) {
  const out = {};
  for (const name of names) {
    const res = await api.list(name);
    out[name] = collection(name).merge(res?.records || []);
  }
  db.write('sync.cursor', new Date().toISOString());
  return out;
}
