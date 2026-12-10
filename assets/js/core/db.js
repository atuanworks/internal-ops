// Local persistence. Namespaced + versioned so new modules add collections
// without touching anything that already exists.

const NS = 'qlnb';          // quan ly noi bo
const VERSION = 1;

const memo = new Map();
let warnedQuota = false;

function key(name) { return `${NS}.v${VERSION}.${name}`; }

export function read(name, fallback) {
  if (memo.has(name)) return memo.get(name);
  let value = fallback;
  try {
    const raw = localStorage.getItem(key(name));
    if (raw !== null) value = JSON.parse(raw);
  } catch (err) {
    console.warn('[db] read failed', name, err);
  }
  memo.set(name, value);
  return value;
}

export function write(name, value) {
  memo.set(name, value);
  try {
    localStorage.setItem(key(name), JSON.stringify(value));
    return true;
  } catch (err) {
    if (!warnedQuota) {
      warnedQuota = true;
      console.error('[db] write failed (quota?)', name, err);
    }
    return false;
  }
}

export function remove(name) {
  memo.delete(name);
  try { localStorage.removeItem(key(name)); } catch {}
}

/** All app keys, for backup / wipe. */
export function keys() {
  const out = [];
  const prefix = `${NS}.v${VERSION}.`;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(prefix)) out.push(k.slice(prefix.length));
  }
  return out;
}

export function dump() {
  const out = {};
  for (const name of keys()) out[name] = read(name, null);
  return out;
}

export function restore(obj) {
  for (const [name, value] of Object.entries(obj || {})) write(name, value);
}

export function wipe() {
  for (const name of keys()) remove(name);
  memo.clear();
}

/** Rough footprint in bytes, for the settings screen. */
export function usage() {
  let bytes = 0;
  const prefix = `${NS}.v${VERSION}.`;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(prefix)) continue;
    bytes += k.length + (localStorage.getItem(k)?.length ?? 0);
  }
  return bytes * 2; // UTF-16
}
