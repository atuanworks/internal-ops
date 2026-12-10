// Proves the verification path used in api/_auth.js: build a Google-shaped
// ID token, publish the key as a JWK, verify it exactly like the server does.
import crypto from 'node:crypto';
import assert from 'node:assert';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-kid', alg: 'RS256', use: 'sig' };

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const header = { alg: 'RS256', kid: 'test-kid', typ: 'JWT' };
const payload = {
  iss: 'https://accounts.google.com',
  aud: 'demo.apps.googleusercontent.com',
  sub: '1029384756',
  email: 'Chi.Loan@CongTy.com',
  email_verified: true,
  name: 'Chị Loan',
  exp: Math.floor(Date.now() / 1000) + 3600,
};
const signingInput = `${b64(header)}.${b64(payload)}`;
const sig = crypto.sign('RSA-SHA256', Buffer.from(signingInput), privateKey).toString('base64url');
const idToken = `${signingInput}.${sig}`;

// ---- the server's verification steps ----
function b64urlJson(part) { return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')); }

function verify(token, keys, clientId) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('shape');
  const h = b64urlJson(parts[0]);
  const p = b64urlJson(parts[1]);
  if (h.alg !== 'RS256') throw new Error('alg');
  const found = keys.find(k => k.kid === h.kid);
  if (!found) throw new Error('kid');
  const key = crypto.createPublicKey({ key: found, format: 'jwk' });
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), key, Buffer.from(parts[2], 'base64url'));
  if (!ok) throw new Error('signature');
  const issuers = ['accounts.google.com', 'https://accounts.google.com'];
  if (!issuers.includes(String(p.iss))) throw new Error('issuer');
  if (p.aud !== clientId) throw new Error('audience');
  if (Number(p.exp) * 1000 < Date.now()) throw new Error('expired');
  if (p.email_verified !== true && p.email_verified !== 'true') throw new Error('unverified email');
  return { email: String(p.email).toLowerCase(), name: p.name, sub: String(p.sub) };
}

const keys = [jwk];
const CLIENT = 'demo.apps.googleusercontent.com';

// 1. Valid token passes and lowercases the email.
const out = verify(idToken, keys, CLIENT);
assert.equal(out.email, 'chi.loan@congty.com');
assert.equal(out.sub, '1029384756');
console.log('PASS  token hợp lệ, email đã hạ chữ thường:', out.email);

// 2. Token for another app is refused.
assert.throws(() => verify(idToken, keys, 'khac.apps.googleusercontent.com'), /audience/);
console.log('PASS  từ chối token của ứng dụng khác');

// 3. Tampered payload is refused.
const evil = `${b64(header)}.${b64({ ...payload, email: 'hacker@evil.com' })}.${sig}`;
assert.throws(() => verify(evil, keys, CLIENT), /signature/);
console.log('PASS  từ chối token bị sửa ruột');

// 4. Token signed by someone else's key is refused.
const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const forged = `${signingInput}.${crypto.sign('RSA-SHA256', Buffer.from(signingInput), other.privateKey).toString('base64url')}`;
assert.throws(() => verify(forged, keys, CLIENT), /signature/);
console.log('PASS  từ chối token ký bằng khóa lạ');

// 5. Expired token is refused.
const oldInput = `${b64(header)}.${b64({ ...payload, exp: Math.floor(Date.now() / 1000) - 10 })}`;
const oldToken = `${oldInput}.${crypto.sign('RSA-SHA256', Buffer.from(oldInput), privateKey).toString('base64url')}`;
assert.throws(() => verify(oldToken, keys, CLIENT), /expired/);
console.log('PASS  từ chối token hết hạn');

// 6. Unverified email is refused.
const unvInput = `${b64(header)}.${b64({ ...payload, email_verified: false })}`;
const unv = `${unvInput}.${crypto.sign('RSA-SHA256', Buffer.from(unvInput), privateKey).toString('base64url')}`;
assert.throws(() => verify(unv, keys, CLIENT), /unverified/);
console.log('PASS  từ chối email chưa xác minh');

// 7. Google's real certificate endpoint parses into usable keys.
const res = await fetch('https://www.googleapis.com/oauth2/v3/certs');
const body = await res.json();
const usable = body.keys.filter(k => { try { crypto.createPublicKey({ key: k, format: 'jwk' }); return true; } catch { return false; } });
assert.ok(usable.length > 0);
console.log(`PASS  lấy được ${usable.length}/${body.keys.length} khóa thật của Google, dùng được`);
