// Phân quyền chỉnh được của nhóm, thử thẳng vào máy chủ. Cần database TRỐNG:
//   PORT=4180 node dev-server.mjs   rồi   npm run test:perms
import crypto from 'node:crypto';
const API = process.env.API || 'http://localhost:4180/api', PW = crypto.randomBytes(8).toString('hex');
const call = async (p, b, t) => (await fetch(API + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(b) })).json();
const iso = () => new Date().toISOString();
let pass = 0, fail = 0; const ok = (c, l, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${l} ${x}`); };
const A = (await call('/auth', { action: 'register', workspace: 'main', username: 'admin1', name: 'Admin', password: PW })).token;
await call('/sync', { changes: { branches: [{ _id: 'b1', code: 'cn1', name: 'CN1', updatedAt: iso() }] } }, A);
for (const [u, role] of [['nhanvien1', 'staff'], ['nhanvien2', 'staff'], ['quanly1', 'manager']]) await call('/auth', { action: 'createUser', username: u, name: u, role, branch: 'cn1', password: PW }, A);
const S = (await call('/auth', { action: 'login', workspace: 'main', username: 'nhanvien1', password: PW })).token;
const S2 = (await call('/auth', { action: 'login', workspace: 'main', username: 'nhanvien2', password: PW })).token;
const M = (await call('/auth', { action: 'login', workspace: 'main', username: 'quanly1', password: PW })).token;
ok(S && S2 && M, 'đăng nhập 3 tài khoản');

let p = await call('/auth', { action: 'perms' }, S);
ok(p.perms?.danhmuc === 'manager' && p.perms?.kiem === 'staff', 'nhân viên đọc được phân quyền mặc định');
p = await call('/auth', { action: 'setPerms', perms: { danhmuc: 'staff' } }, M);
ok(p.error, 'quản lý không đổi được phân quyền', p.error);

let r = await call('/sync', { changes: { items: [{ _id: 'i1', code: 'A', name: 'A', bookQty: 5, updatedAt: iso() }] } }, S);
ok(r.rejected?.some(x => x.id === 'i1'), 'mặc định: nhân viên không sửa danh mục');
r = await call('/sync', { changes: { counts: [{ _id: 'c1', code: 'A', ok: 1, updatedAt: iso() }] } }, S);
ok(!r.error && !r.rejected?.length, 'nhân viên nhập số được');
r = await call('/sync', { changes: { counts: [{ _id: 'c1', code: 'A', ok: 9, updatedAt: iso() }] } }, S2);
ok(r.rejected?.some(x => x.id === 'c1'), 'nhân viên khác không sửa được lần nhập của người khác', r.rejected?.[0]?.reason);
r = await call('/sync', { changes: { counts: [{ _id: 'c1', code: 'A', ok: 2, updatedAt: iso() }] } }, M);
ok(!r.rejected?.length, 'quản lý sửa được lần nhập của nhân viên');

p = await call('/auth', { action: 'setPerms', perms: { danhmuc: 'staff', sualannhap: 'staff', kiem: 'manager' } }, A);
ok(p.perms?.danhmuc === 'staff', 'quản trị đổi phân quyền được');
r = await call('/sync', { changes: { items: [{ _id: 'i2', code: 'B', name: 'B', bookQty: 5, updatedAt: iso() }] } }, S);
ok(!r.rejected?.length, 'sau khi đổi: nhân viên sửa danh mục được');
ok(r.perms?.danhmuc === 'staff', 'máy nhân viên nhận phân quyền mới qua đồng bộ');
r = await call('/sync', { changes: { counts: [{ _id: 'c2', code: 'A', ok: 1, updatedAt: iso() }] } }, S);
ok(r.rejected?.some(x => x.id === 'c2'), 'sau khi đổi: nhân viên hết quyền nhập số');
r = await call('/sync', { changes: { lists: [{ _id: 'list_cn1', branch: 'cn1', batch: 'x', uploadedAt: iso(), updatedAt: iso() }] } }, S);
ok(!r.rejected?.length, 'nhân viên có quyền danh mục thì nạp danh sách được');
r = await call('/sync', { changes: { lists: [{ _id: 'list_cn1', branch: 'cn1', batch: 'x', uploadedAt: r.now ? undefined : iso(), closedAt: iso(), updatedAt: iso() }] } }, S);
ok(r.rejected?.some(x => x.reason?.includes('chốt')), 'nhưng không chốt được (quyền chốt vẫn là quản lý)', r.rejected?.[0]?.reason);
await call('/auth', { action: 'setPerms', perms: {} }, A);
p = await call('/auth', { action: 'perms' }, S);
ok(p.perms?.danhmuc === 'manager', 'đặt lại mặc định được');
console.log(`\n${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
