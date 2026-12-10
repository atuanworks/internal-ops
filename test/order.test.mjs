// Thứ tự danh sách Kiểm kê khi mở lại màn hình phải giống lúc đang đếm:
// chưa kiểm ở trên theo tên, đã nhập ở dưới theo thứ tự nhập.
const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  key: i => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};
import assert from 'node:assert';
const st = await import('../assets/js/domain/stocktake.js');

const row = (code, name, entries = 0, lastAt = null, counted = entries ? 1 : 0, bookQty = 5) =>
  ({ code, name, entries, lastAt, counted, bookQty, location: '' });

const rows = [
  row('C', 'Hàng 10'),
  row('A', 'Hàng 2'),
  row('X', 'Bàn', 1, '2026-12-10T10:05:00Z', 1),       // kiểm thiếu, nhập sau
  row('Y', 'Ghế', 1, '2026-12-10T10:01:00Z', 5),       // đủ, nhập trước
  row('Z', 'Tủ', 1, '2026-12-10T10:03:00Z', 0),        // nhập số 0, vẫn là đã nhập
];
const got = st.searchItems('', { limit: Infinity, rows }).map(r => r.code);
assert.deepStrictEqual(got, ['A', 'C', 'Y', 'Z', 'X']);
console.log('PASS  chưa kiểm theo tên (số tự nhiên), đã nhập theo thứ tự nhập');
