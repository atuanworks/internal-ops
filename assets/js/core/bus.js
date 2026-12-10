// Tiny pub/sub. Modules talk to each other through this, never by direct import.
const map = new Map();

export function on(event, fn) {
  if (!map.has(event)) map.set(event, new Set());
  map.get(event).add(fn);
  return () => off(event, fn);
}

export function off(event, fn) {
  map.get(event)?.delete(fn);
}

export function emit(event, payload) {
  for (const fn of map.get(event) ?? []) {
    try { fn(payload); } catch (err) { console.error('[bus]', event, err); }
  }
  for (const fn of map.get('*') ?? []) {
    try { fn({ event, payload }); } catch (err) { console.error('[bus:*]', err); }
  }
}
