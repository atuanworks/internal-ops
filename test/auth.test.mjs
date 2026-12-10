// Exercises the real api/_auth.js: password hashing, token signing, role gates.
process.env.AUTH_SECRET = 'test-secret-chuoi-ngau-nhien-du-dai-0123456789';
process.env.GOOGLE_CLIENT_ID = 'demo.apps.googleusercontent.com';
process.env.MONGODB_URI = 'mongodb://localhost:27017';   // never connected to

import assert from 'node:assert';
const a = await import('../api/_auth.js');

// 1. Password round trip.
const stored = a.hashPassword('matkhau123');
assert.ok(stored.startsWith('scrypt$'));
assert.ok(!stored.includes('matkhau123'));
assert.equal(a.verifyPassword('matkhau123', stored), true);
assert.equal(a.verifyPassword('matkhau124', stored), false);
assert.equal(a.verifyPassword('', stored), false);
console.log('PASS  băm và kiểm mật khẩu');

// 2. Same password hashes differently each time (salted).
assert.notEqual(a.hashPassword('matkhau123'), stored);
console.log('PASS  mỗi lần băm ra chuỗi khác nhau');

// 3. Short password refused.
assert.throws(() => a.hashPassword('123'), /6 ký tự/);
console.log('PASS  từ chối mật khẩu quá ngắn');

// 4. Token round trip.
const token = a.signToken({ sub: 'u_loan', ws: '451ntt', role: 'admin' });
const claims = a.readToken(token);
assert.equal(claims.sub, 'u_loan');
assert.equal(claims.role, 'admin');
console.log('PASS  ký và đọc token');

// 5. Tampered token refused.
const [head, sig] = token.split('.');
const evilHead = Buffer.from(JSON.stringify({ sub: 'u_loan', ws: '451ntt', role: 'admin', exp: Date.now() + 1e6 })).toString('base64url');
assert.equal(a.readToken(`${evilHead}.${sig}`), null);
assert.equal(a.readToken(`${head}.AAAA`), null);
assert.equal(a.readToken('rác'), null);
console.log('PASS  từ chối token bị sửa hoặc sai chữ ký');

// 6. Expired token refused.
assert.equal(a.readToken(a.signToken({ sub: 'x', ws: 'y', role: 'staff' }, { days: -1 })), null);
console.log('PASS  từ chối token hết hạn');

// 7. Role gate.
const staff = { role: 'staff' }, manager = { role: 'manager' }, admin = { role: 'admin' };
assert.doesNotThrow(() => a.requireRole(admin, 'manager'));
assert.doesNotThrow(() => a.requireRole(manager, 'manager'));
assert.throws(() => a.requireRole(staff, 'manager'), /không có quyền/);
assert.throws(() => a.requireRole(manager, 'admin'), /không có quyền/);
console.log('PASS  chặn theo vai trò');

// 8. Google domain allowlist.
process.env.GOOGLE_ALLOWED_DOMAINS = 'congty.com';
assert.equal(a.googleDomainAllowed('loan@congty.com'), true);
assert.equal(a.googleDomainAllowed('ai.do@gmail.com'), false);
delete process.env.GOOGLE_ALLOWED_DOMAINS;
assert.equal(a.googleDomainAllowed('ai.do@gmail.com'), true);
console.log('PASS  lọc tên miền Google');

// 9. publicUser never leaks the password hash.
const pub = a.publicUser({ _key: 'u_loan', username: 'loan', password: stored, role: 'admin', active: true });
assert.equal(pub.password, undefined);
assert.equal(pub.id, 'u_loan');
console.log('PASS  không lộ mật khẩu ra ngoài');
