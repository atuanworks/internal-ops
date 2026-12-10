// Người tự vào (mã mời / Google) phải chờ quản trị duyệt, và chỉ thấy chi nhánh
// được xếp. Cần database TRỐNG và JOIN_CODES=main:mamoi:
//   JOIN_CODES=main:mamoi PORT=4180 node dev-server.mjs   rồi   npm run test:pending
import crypto from 'node:crypto';
const API = process.env.API || 'http://localhost:4180/api', PW = crypto.randomBytes(8).toString('hex');
const call = async (p, b, t) => (await fetch(API + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify(b) })).json();
const iso = () => new Date().toISOString();
let pass = 0, fail = 0; const ok = (c, l, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${l} ${x}`); };

const A = (await call('/auth', { action: 'register', workspace: 'main', username: 'admin1', name: 'Admin', password: PW })).token;
await call('/sync', { changes: {
  branches: [{ _id: 'b1', code: 'cn1', name: 'CN1', updatedAt: iso() }, { _id: 'b2', code: 'cn2', name: 'CN2', updatedAt: iso() }],
  items: [{ _id: 'i1', code: 'A1', name: 'Hàng CN1', bookQty: 1, branch: 'cn1', updatedAt: iso() }, { _id: 'i2', code: 'B1', name: 'Hàng CN2', bookQty: 1, branch: 'cn2', updatedAt: iso() }],
} }, A);

const reg = await call('/auth', { action: 'register', workspace: 'main', username: 'tuvao1', name: 'Tự vào', password: PW, joinCode: 'mamoi' });
ok(reg.token && reg.user?.pending === true, 'người tự vào bằng mã mời ở trạng thái chờ duyệt');
const S = reg.token;
const me = await call('/auth', { action: 'me' }, S);
ok(me.user?.pending === true, 'người chờ duyệt vẫn hỏi được trạng thái của mình');
let r = await call('/sync', { changes: {} }, S);
ok(r.error && /chờ/.test(r.error), 'người chờ duyệt không đọc được dữ liệu', r.error);
r = await call('/sync', { changes: { counts: [{ _id: 'c1', code: 'A1', ok: 1, branch: 'cn1', updatedAt: iso() }] } }, S);
ok(r.error, 'người chờ duyệt không ghi được số');

const id = reg.user.id;
r = await call('/auth', { action: 'approve', id, role: 'staff', branch: '' }, A);
ok(r.error, 'duyệt nhân viên mà chưa chọn chi nhánh thì bị chặn', r.error);
const M = (await call('/auth', { action: 'createUser', username: 'quanly1', name: 'QL', role: 'manager', branch: 'cn1', password: PW }, A)).user;
const MT = (await call('/auth', { action: 'login', workspace: 'main', username: 'quanly1', password: PW })).token;
r = await call('/auth', { action: 'approve', id, role: 'staff', branch: 'cn1' }, MT);
ok(r.error, 'quản lý không duyệt được');
r = await call('/auth', { action: 'approve', id, role: 'staff', branch: 'cn1' }, A);
ok(r.user?.pending === false && r.user?.branch === 'cn1', 'quản trị duyệt, xếp chi nhánh cn1');

r = await call('/sync', { changes: {} }, S);
const codes = (r.changes?.items || []).map(i => i.code);
ok(!r.error && codes.includes('A1') && !codes.includes('B1'), 'sau duyệt: chỉ thấy hàng của cn1', JSON.stringify(codes));
await call('/sync', { changes: { counts: [{ _id: 'c2', code: 'B1', ok: 1, branch: 'cn2', updatedAt: iso() }] } }, S);
const all = await call('/sync', { since: null, changes: {} }, A);
const c2 = (all.changes?.counts || []).find(c => c._id === 'c2');
ok(c2 && c2.branch === 'cn1', 'ghi nhầm chi nhánh khác thì máy chủ gắn về chi nhánh của mình, không lọt sang cn2', c2?.branch);
r = await call('/sync', { changes: { counts: [{ _id: 'c3', code: 'A1', ok: 1, branch: 'cn1', updatedAt: iso() }] } }, S);
ok(!r.error && !r.rejected?.length, 'ghi số chi nhánh mình được');

const reg2 = await call('/auth', { action: 'register', workspace: 'main', username: 'tuvao2', name: 'Bị từ chối', password: PW, joinCode: 'mamoi' });
await call('/auth', { action: 'setActive', id: reg2.user.id, active: false }, A);
r = await call('/auth', { action: 'me' }, reg2.token);
ok(r.error, 'từ chối (khóa) thì không vào được nữa');
console.log(`\n${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
