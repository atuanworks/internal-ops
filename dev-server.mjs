// Máy chủ chạy trên máy, để thử trước khi deploy.
//
//   node dev-server.mjs
//
// Nó phục vụ luôn cả trang web và các hàm trong api/, nên trình duyệt chỉ thấy
// một địa chỉ duy nhất, giống hệt lúc chạy trên Vercel.
//
// Database: mặc định dựng một MongoDB chạy trong bộ nhớ, tắt máy chủ là mất
// sạch, rất hợp để thử. Muốn dùng database thật thì đặt MONGODB_URI trước khi
// chạy, ví dụ:  MONGODB_URI="mongodb+srv://..." node dev-server.mjs

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

/* Nhận --port/--host từ dòng lệnh (ưu tiên hơn biến môi trường). */
const args = process.argv.slice(2);
const argIndex = (name) => args.findIndex((a) => a === name || a.startsWith(name + '='));
const argValue = (name) => {
  const i = argIndex(name);
  if (i < 0) return null;
  const eq = args[i].indexOf('=');
  return eq >= 0 ? args[i].slice(eq + 1) : (args[i + 1] ?? null);
};
const PORT = Number(argValue('--port') || process.env.PORT || 4173);
// Trên Render (biến RENDER=true do Render tự đặt) phải mở 0.0.0.0, không thì
// Render không vào được cổng và deploy báo "no open ports detected".
const HOST = argValue('--host') || process.env.HOST || (process.env.RENDER ? '0.0.0.0' : '127.0.0.1');

/* ---------- Database ---------- */
let memoryServer = null;
if (!process.env.MONGODB_URI) {
  const { MongoMemoryServer } = await import('mongodb-memory-server');
  memoryServer = await MongoMemoryServer.create();
  process.env.MONGODB_URI = memoryServer.getUri();
  console.log('MongoDB tạm trong bộ nhớ đã chạy (tắt là mất dữ liệu)');
} else {
  console.log('Dùng MONGODB_URI có sẵn');
}

process.env.MONGODB_DB ||= 'quanly_dev';
process.env.AUTH_SECRET ||= crypto.randomBytes(32).toString('hex');
process.env.ALLOWED_ORIGINS ||= '*';
process.env.WORKSPACE ||= 'main';

/* ---------- Các hàm API ---------- */
const routes = {
  '/api/health': (await import('./api/health.js')).default,
  '/api/config': (await import('./api/config.js')).default,
  '/api/auth': (await import('./api/auth.js')).default,
  '/api/sync': (await import('./api/sync.js')).default,
  '/api/collection': (await import('./api/collection.js')).default,
};

/* ---------- File tĩnh ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';

  // Không cho đi ra ngoài thư mục dự án.
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end('Forbidden'); return; }
  if (/(^|\/)(node_modules|\.git|api)(\/|$)/.test(rel)) { res.writeHead(404).end('Not found'); return; }

  try {
    const body = await fs.readFile(file);
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Không có file: ' + rel);
  }
}

/* ---------- Vercel-style res helpers ---------- */
function decorate(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (obj) => {
    const body = JSON.stringify(obj);
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(body);
    return res;
  };
  return res;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const handler = routes[url.pathname];

  if (handler) {
    decorate(res);
    const started = Date.now();
    try {
      await handler(req, res);
    } catch (err) {
      console.error('API lỗi', url.pathname, err);
      if (!res.headersSent) res.status(500).json({ error: String(err?.message || err) });
    }
    console.log(`${req.method} ${url.pathname} -> ${res.statusCode} (${Date.now() - started}ms)`);
    return;
  }

  await serveStatic(req, res, url.pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`\nWeb chạy ở:  http://${HOST}:${PORT}`);
  console.log(`Google:      ${process.env.GOOGLE_CLIENT_ID ? 'đã bật' : 'chưa bật (thiếu GOOGLE_CLIENT_ID)'}`);
  console.log(`Mã nhóm:     ${process.env.WORKSPACE}`);
  console.log(`Mã mời:      ${process.env.JOIN_CODES || 'chưa đặt, chỉ người đầu tiên tự đăng ký được'}`);
  console.log('Ctrl+C để dừng.\n');
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    server.close();
    if (memoryServer) await memoryServer.stop();
    process.exit(0);
  });
}
