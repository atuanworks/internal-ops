// Khóa đợt kiểm sau khi chốt, thử thẳng vào máy chủ.
// Cần máy chủ với database TRỐNG:  PORT=4180 node dev-server.mjs
// rồi:  npm run test:lock
import crypto from 'node:crypto';
const API = process.env.API || 'http://localhost:4180/api', PW = crypto.randomBytes(8).toString('hex');
const call = async (p, b, t) => (await fetch(API + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(b) })).json();
const iso = () => new Date().toISOString();
let pass = 0, fail = 0; const ok = (c, l, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${l} ${x}`); };
const A = (await call('/auth', { action: 'register', workspace: 'main', username: 'admin1', name: 'Admin', password: PW })).token;
await call('/sync', { changes: { branches: [{ _id: 'b1', code: 'cn1', name: 'CN1', updatedAt: iso() }] } }, A);
await call('/auth', { action: 'createUser', username: 'nhanvien1', name: 'NV', role: 'staff', branch: 'cn1', password: PW }, A);
await call('/auth', { action: 'createUser', username: 'quanly1', name: 'QL', role: 'manager', branch: 'cn1', password: PW }, A);
const S0 = (await call('/auth', { action: 'login', workspace: 'main', username: 'nhanvien1', password: PW })).token;
const M0 = (await call('/auth', { action: 'login', workspace: 'main', username: 'quanly1', password: PW })).token;
const S = S0, M = M0; if (!S || !M) { console.log('FAIL đăng nhập thử'); process.exit(1); }
await call('/sync', { changes: { lists: [{ _id: 'list_cn1', branch: 'cn1', batch: 'l1', uploadedAt: iso(), updatedAt: iso() }] } }, A);
let r = await call('/sync', { changes: { counts: [{ _id: 'c1', code: 'X', ok: 1, updatedAt: iso() }] } }, S);
ok(!r.error && !r.rejected?.length, 'đang mở: nhân viên nhập được');
r = await call('/sync', { changes: { lists: [{ _id: 'list_cn1', branch: 'cn1', batch: 'l1', uploadedAt: iso(), closedAt: iso(), closedBy: 'NV', updatedAt: iso() }] } }, S);
ok(r.rejected?.some(x => x.collection === 'lists') || r.refused?.includes('lists'), 'nhân viên không tự chốt được');
r = await call('/sync', { changes: { lists: [{ _id: 'list_cn1', branch: 'cn1', batch: 'l1', uploadedAt: iso(), closedAt: iso(), closedBy: 'QL', updatedAt: iso() }] } }, M);
ok(!r.error && !r.rejected?.length, 'quản lý chốt được');
r = await call('/sync', { changes: { counts: [{ _id: 'c2', code: 'X', ok: 5, updatedAt: iso() }] } }, S);
ok(r.rejected?.some(x => x.id === 'c2' && x.reason === 'đợt kiểm đã chốt'), 'đã chốt: số mới bị từ chối', JSON.stringify(r.rejected));
r = await call('/sync', { changes: { counts: [{ _id: 'c1', code: 'X', ok: 99, updatedAt: iso() }] } }, M);
ok(r.rejected?.some(x => x.id === 'c1'), 'đã chốt: quản lý cũng không sửa ngầm được');
r = await call('/sync', { changes: {
  lists: [{ _id: 'list_cn1', branch: 'cn1', batch: 'l1', uploadedAt: iso(), closedAt: null, reopenedAt: iso(), updatedAt: iso() }],
  counts: [{ _id: 'c3', code: 'X', ok: 2, updatedAt: iso() }] } }, M);
ok(!r.error && !r.rejected?.length, 'mở lại cùng lúc gửi số: số được nhận');
r = await call('/sync', { changes: { counts: [{ _id: 'c4', code: 'X', ok: 1, updatedAt: iso() }] } }, S);
ok(!r.error && !r.rejected?.length, 'sau khi mở lại: nhân viên nhập tiếp được');
console.log(`\n${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
