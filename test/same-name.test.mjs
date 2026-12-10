// Tests same-name, different-code grouping in assets/js/domain/stocktake.js.

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

import assert from 'node:assert';
const st = await import('../assets/js/domain/stocktake.js');

// 1. nameKey normalization (whitespace, case, NFC vs NFD)
const nfc = 'Dĩa chữ nhật xám';
const nfd = nfc.normalize('NFD');
assert.equal(st.nameKey(nfc), st.nameKey(nfd));
assert.equal(st.nameKey('  Dĩa   chữ   nhật xám  '), st.nameKey('dĩa chữ nhật xám'));
assert.equal(st.nameKey('   '), '');
console.log('PASS  chuẩn hóa tên hàng (khoảng trắng, hoa/thường, NFC/NFD)');

// 2. sameNameMap groups same-name different-code items and ignores unique or empty names
st.replaceItems([
  { _id: '1', code: 'Z33', name: 'Ti vi', bookQty: 1 },
  { _id: '2', code: 'Z34', name: 'Ti vi ', bookQty: 1 },
  { _id: '3', code: 'NTT-004', name: 'Dĩa chữ nhật xám', bookQty: 240 },
  { _id: '4', code: 'NTT-005', name: 'dĩa  chữ nhật xám', bookQty: 60 },
  { _id: '5', code: 'NTT-006', name: 'Ghế gỗ hội trường', bookQty: 45 },
  { _id: '6', code: 'EMPTY-1', name: '', bookQty: 1 },
  { _id: '7', code: 'EMPTY-2', name: '   ', bookQty: 2 },
]);

const rows = st.summary();
const dupes = st.sameNameMap(rows);
assert.equal(dupes.size, 2);
assert.deepEqual(dupes.get(st.nameKey('Ti vi')).map(r => r.code).sort(), ['Z33', 'Z34']);
assert.deepEqual(dupes.get(st.nameKey('Dĩa chữ nhật xám')).map(r => r.code).sort(), ['NTT-004', 'NTT-005']);
assert.equal(dupes.has(st.nameKey('Ghế gỗ hội trường')), false);
assert.equal(dupes.has(''), false);
console.log('PASS  gom đúng các nhóm cùng tên khác mã');

// 3. byName agrees with sameNameMap
const groups = st.byName(rows);
const tiviGroup = groups.find(g => st.nameKey(g.name) === st.nameKey('Ti vi'));
assert.equal(tiviGroup.codeCount, 2);
assert.equal(tiviGroup.bookQty, 2);
console.log('PASS  byName dùng chung quy tắc chuẩn hóa tên');

// 4. searchItems works with precomputed rows and counts update each code separately
const ownEntry = st.addCount('Z33', { ok: 1 });
st.addCount('Z34', { ok: 1 });
const updated = st.summary();
const found = st.searchItems('ti vi', { rows: updated });
assert.equal(found.length, 2);
assert.equal(found.every(r => r.counted === 1), true);
console.log('PASS  kiểm kê từng mã cùng tên và tìm kiếm với danh sách dựng sẵn');

// 5. Edit rights: when used alone on one device (no server login) the user is
//    the owner and acts as manager, so any entry can be corrected, with a log.
assert.equal(st.canManage(), true);
assert.equal(st.canModifyEntry(ownEntry), true);
assert.notEqual(st.editCount(ownEntry._id, { ok: 2 }), null);
const foreign = st.counts.put({ _id: 'c_foreign', code: 'Z33', ok: 3, byId: 'u_other', by: 'Chị Loan', device: 'dev_other', at: new Date().toISOString() });
assert.equal(st.canModifyEntry(foreign), true);
assert.notEqual(st.editCount(foreign._id, { ok: 4 }), null);
assert.equal(st.counts.byId(foreign._id).ok, 4);
console.log('PASS  quản lý sửa được lần nhập của người khác');

// 6. Closing the round locks everything; reopening unlocks.
assert.equal(st.isClosed(), false);
assert.equal(st.closeRound(), true);
assert.equal(st.isClosed(), true);
assert.equal(st.addCount('Z33', { ok: 1 }), null);
assert.equal(st.canModifyEntry(foreign), false);
assert.equal(st.editCount(foreign._id, { ok: 99 }), null);
assert.equal(st.removeCount(foreign._id), false);
assert.equal(st.counts.byId(foreign._id).ok, 4);
assert.equal(st.reopenRound('thử'), true);
assert.equal(st.isClosed(), false);
assert.notEqual(st.addCount('Z33', { ok: 1 }), null);
console.log('PASS  chốt thì khóa nhập và sửa, mở lại thì nhập tiếp được');

// 7. Needs-recount flag: counted and off by more than 10% of the book quantity.
assert.equal(st.needsRecount({ counted: 0, bookQty: 10 }), false);
assert.equal(st.needsRecount({ counted: 10, bookQty: 10 }), false);
assert.equal(st.needsRecount({ counted: 95, bookQty: 100 }), false);
assert.equal(st.needsRecount({ counted: 80, bookQty: 100 }), true);
assert.equal(st.needsRecount({ counted: 2, bookQty: 1 }), true);
assert.equal(st.needsRecount({ counted: 5, bookQty: 0, adhoc: true }), false);
console.log('PASS  đánh dấu cần đếm lại khi lệch quá 10%');
