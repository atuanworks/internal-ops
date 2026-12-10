// Kịch bản đồng bộ nhiều tài khoản, nhiều chi nhánh, chạy vào máy chủ thật.
//
// Cần máy chủ đang chạy với database TRỐNG (dev-server.mjs dùng database trong
// bộ nhớ là vừa):
//   PORT=4180 node dev-server.mjs
//   API=http://localhost:4180/api npm run test:sync
import crypto from 'node:crypto';
const API = process.env.API || 'http://localhost:4180/api';
const PW = crypto.randomBytes(8).toString('hex');
const WS = 'main';
let pass = 0, fail = 0;
const ok = (cond, label, extra = '') => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`); };

async function call(path, body, token, method = 'POST') {
  const res = await fetch(API + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: method === 'GET' ? undefined : JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ...data };
}
const authc = (p, t) => call('/auth', p, t);
const sync = (t, changes = {}, since = null) => call('/sync', { since, changes }, t);
const iso = (d = new Date()) => d.toISOString();

// 1. admin
const reg = await authc({ action: 'register', workspace: WS, username: 'admin1', name: 'Quản trị', password: PW });
const ADMIN = reg.token;
ok(reg.user?.role === 'admin', 'người đầu tiên là admin');

// 2. hai chi nhánh
await sync(ADMIN, { branches: [
  { _id: 'b1', code: 'cn1', name: 'Chi nhánh 1', updatedAt: iso() },
  { _id: 'b2', code: 'cn2', name: 'Chi nhánh 2', updatedAt: iso() },
] });

// 3. tài khoản
const mk = async (username, name, role, branch) => {
  await authc({ action: 'createUser', username, name, role, branch, password: PW }, ADMIN);
  const r = await authc({ action: 'login', workspace: WS, username, password: PW });
  return r.token;
};
const A = await mk('nv_an', 'Anh An', 'staff', 'cn1');
const B = await mk('nv_binh', 'Chị Bình', 'staff', 'cn1');
const C = await mk('nv_cuong', 'Anh Cường', 'staff', 'cn2');
const D = await mk('nv_dung', 'Chị Dung', 'staff', '');
ok(A && B && C && D, 'tạo 4 nhân viên');

// 4. admin nạp danh sách cho từng chi nhánh
await sync(ADMIN, {
  lists: [
    { _id: 'list_cn1', branch: 'cn1', batch: 'lo1', uploadedAt: iso(), count: 2, updatedAt: iso() },
    { _id: 'list_cn2', branch: 'cn2', batch: 'lo9', uploadedAt: iso(), count: 1, updatedAt: iso() },
  ],
  items: [
    { _id: 'i1', branch: 'cn1', batch: 'lo1', code: 'TV1', name: 'Ti vi', bookQty: 10, updatedAt: iso() },
    { _id: 'i2', branch: 'cn1', batch: 'lo1', code: 'GH1', name: 'Ghế', bookQty: 5, updatedAt: iso() },
    { _id: 'i9', branch: 'cn2', batch: 'lo9', code: 'BAN', name: 'Bàn', bookQty: 3, updatedAt: iso() },
  ],
});

// 5. nhân viên chỉ thấy chi nhánh mình
let a = await sync(A);
ok((a.changes.items || []).map(i => i.code).sort().join() === 'GH1,TV1', 'nhân viên CN1 chỉ thấy hàng CN1', (a.changes.items || []).map(i => i.code).join());
ok((a.changes.branches || []).length === 2, 'nhân viên thấy tên mọi chi nhánh (để hiện tên)');
let c = await sync(C);
ok((c.changes.items || []).map(i => i.code).join() === 'BAN', 'nhân viên CN2 chỉ thấy hàng CN2');
const cursorB = (await sync(B)).now;

// 6. An tự khai chi nhánh 2: máy chủ vẫn ghi vào CN1
await sync(A, { counts: [{ _id: 'cA1', branch: 'cn2', code: 'TV1', ok: 10, updatedAt: iso() }] });
let adm = await sync(ADMIN);
const cA1 = (adm.changes.counts || []).find(x => x._id === 'cA1');
ok(cA1?.branch === 'cn1', 'tự khai chi nhánh khác bị ép về chi nhánh thật', `branch=${cA1?.branch}`);

// 7. Bình (cùng CN1) nhận được số An vừa nhập
let b = await sync(B, {}, cursorB);
ok((b.changes.counts || []).some(x => x._id === 'cA1' && x.ok === 10), 'nhân viên cùng chi nhánh thấy số của nhau');

// 8. Cường (CN2) không thấy
c = await sync(C);
ok(!(c.changes.counts || []).some(x => x._id === 'cA1'), 'chi nhánh khác không thấy số của nhau');

// 9. đồng hồ điện thoại chạy sai: vẫn tới máy khác
const cursorB2 = b.now;
await new Promise(r => setTimeout(r, 30));
await sync(A, { counts: [{ _id: 'cA2', code: 'TV1', ok: -1, note: 'Đếm lại: 10 → 9', updatedAt: '2020-01-01T00:00:00.000Z' }] });
b = await sync(B, {}, cursorB2);
ok((b.changes.counts || []).some(x => x._id === 'cA2'), 'điện thoại sai giờ (năm 2020) vẫn đồng bộ tới máy khác');

// 10. nhân viên sửa danh mục: bị từ chối; thêm hàng ngoài danh sách: được
a = await sync(A, { items: [{ _id: 'i1', code: 'TV1', name: 'Ti vi HACK', bookQty: 999, updatedAt: iso() }] });
ok(a.rejected?.some(r => r.id === 'i1'), 'nhân viên sửa mã trong sổ sách bị từ chối', a.rejected?.[0]?.reason);
a = await sync(A, { items: [{ _id: 'i1', adhoc: true, code: 'TV1', name: 'Ti vi HACK2', bookQty: 999, updatedAt: iso() }] });
adm = await sync(ADMIN);
const i1 = (adm.changes.items || []).find(x => x._id === 'i1');
ok(i1?.name === 'Ti vi' && i1?.bookQty === 10, 'gắn cờ "ngoài danh sách" vào mã có sẵn cũng không sửa được', `name=${i1?.name}`);
const cursorB3 = (await sync(B)).now;
a = await sync(A, { items: [{ _id: 'adh1', adhoc: true, code: 'TAY-NOI', name: 'Nồi mượn', bookQty: 0, updatedAt: iso() }] });
ok(!a.rejected?.length, 'nhân viên thêm hàng ngoài danh sách được');
b = await sync(B, {}, cursorB3);
ok((b.changes.items || []).some(x => x._id === 'adh1'), 'hàng ngoài danh sách tới máy đồng nghiệp');

// 11. ghi đè bản ghi chi nhánh khác
await sync(C, { counts: [{ _id: 'cC1', code: 'BAN', ok: 3, updatedAt: iso() }] });
a = await sync(A, { counts: [{ _id: 'cC1', code: 'BAN', ok: 0, updatedAt: iso() }] });
c = await sync(C);
const cC1 = (c.changes.counts || []).find(x => x._id === 'cC1');
ok(cC1?.ok === 3 && cC1?.branch === 'cn2', 'không ghi đè được số của chi nhánh khác', `ok=${cC1?.ok}`);
ok(a.rejected?.some(r => r.id === 'cC1'), 'lần ghi đè đó được báo lại là bị từ chối');

// 12. admin nạp danh sách mới: nhân viên nhận bản mới nhất
const cursorA = (await sync(A)).now;
await sync(ADMIN, {
  lists: [{ _id: 'list_cn1', branch: 'cn1', batch: 'lo2', uploadedAt: iso(), count: 1, updatedAt: iso() }],
  items: [
    { _id: 'i1', branch: 'cn1', batch: 'lo1', code: 'TV1', name: 'Ti vi', bookQty: 10, deleted: true, updatedAt: iso() },
    { _id: 'i2', branch: 'cn1', batch: 'lo1', code: 'GH1', name: 'Ghế', bookQty: 5, deleted: true, updatedAt: iso() },
    { _id: 'i3', branch: 'cn1', batch: 'lo2', code: 'TL1', name: 'Tủ lạnh', bookQty: 2, updatedAt: iso() },
  ],
});
a = await sync(A, {}, cursorA);
ok((a.changes.lists || []).some(l => l.batch === 'lo2'), 'nhân viên nhận mốc danh sách mới nhất');
ok((a.changes.items || []).some(i => i.code === 'TL1') && (a.changes.items || []).filter(i => i.deleted).length === 2,
  'nhân viên nhận hàng mới và lệnh bỏ hàng cũ');

// 13. tắt chức năng kiểm kê của Bình
await authc({ action: 'setApps', id: 'u_nv_binh', apps: [] }, ADMIN);
b = await sync(B, { counts: [{ _id: 'cB1', code: 'TL1', ok: 1, updatedAt: iso() }] });
ok(!b.changes.items && !b.changes.counts, 'tắt chức năng thì không nhận dữ liệu nữa');
ok(b.refused?.includes('counts'), 'tắt chức năng thì không gửi được số lên');
ok(Array.isArray(b.user?.apps) && b.user.apps.length === 0, 'máy Bình biết ngay quyền đã đổi (không cần đăng nhập lại)');
await authc({ action: 'setApps', id: 'u_nv_binh', apps: ['kiemke'] }, ADMIN);
b = await sync(B);
ok((b.changes.items || []).length > 0, 'bật lại thì có dữ liệu lại');

// 14. chưa xếp chi nhánh
const d = await sync(D);
ok(!d.changes.items && !d.changes.counts, 'chưa xếp chi nhánh thì không thấy dữ liệu chi nhánh nào');

// 15. chuyển Cường sang CN1
await authc({ action: 'setBranch', id: 'u_nv_cuong', branch: 'cn1' }, ADMIN);
c = await sync(C);
ok(c.user?.branch === 'cn1', 'máy Cường biết mình đã sang CN1');
c = await sync(C);   // máy khách xóa mốc khi đổi phạm vi, kéo lại từ đầu
ok((c.changes.items || []).some(i => i.code === 'TL1') && !(c.changes.items || []).some(i => i.code === 'BAN'), 'Cường giờ thấy hàng CN1, không còn hàng CN2');

// 16. cửa sau /api/collection
const back = await call('/collection?name=counts', { records: [{ _id: 'x', ok: 1 }] }, A);
ok(back.status === 403, 'nhân viên không ghi được qua đường /api/collection');
const back2 = await call('/collection?name=items', null, C, 'GET');
ok(!back2.records?.some(r => r.branch === 'cn2'), 'đọc qua /api/collection cũng chỉ thấy chi nhánh mình');

// 17. admin thấy hết
adm = await sync(ADMIN);
const brs = new Set((adm.changes.counts || []).map(x => x.branch));
ok(brs.has('cn1') && brs.has('cn2'), 'admin thấy mọi chi nhánh');

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
