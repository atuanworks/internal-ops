// Auth endpoint. POST /api/auth with { action, ... }
//   register  { workspace, joinCode, username, password, name }
//   login     { workspace, username, password }
//   google    { workspace, joinCode?, idToken }
//   me        (Bearer token)
//   users     (Bearer, admin) -> danh sách người dùng
//   setRole   (Bearer, admin) { id, role }
//   setActive (Bearer, admin) { id, active }
//   password  (Bearer) { oldPassword, newPassword }

import { handler, body, HttpError, getDb } from './_lib.js';
import {
  ROLES, usersColl, publicUser, hashPassword, verifyPassword, signToken,
  requireUser, requireRole, verifyGoogleIdToken, googleDomainAllowed,
} from './_auth.js';
import { getPerms, setPerms, allowed } from './_perms.js';

const WS_RE = /^[a-z0-9][a-z0-9_-]{1,30}$/;
const USER_RE = /^[a-z0-9][a-z0-9._-]{2,30}$/;

function joinCodeFor(workspace) {
  // JOIN_CODES=451ntt:ma-moi,khac:ma-khac   (ai có mã này mới tạo được tài khoản)
  const table = new Map();
  for (const pair of (process.env.JOIN_CODES || '').split(',').map(s => s.trim()).filter(Boolean)) {
    const i = pair.indexOf(':');
    if (i > 0) table.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
  return table.get(workspace) ?? null;
}

function checkWorkspace(value) {
  const ws = String(value || '').trim().toLowerCase();
  if (!WS_RE.test(ws)) throw new HttpError(400, 'Mã nhóm không hợp lệ (chữ thường, số, gạch ngang)');
  return ws;
}

/**
 * Email luôn là quản trị viên, khai trong ADMIN_EMAILS (ngăn cách bằng dấu phẩy).
 * Dùng cho chủ hệ thống: dựng lại database, đổi máy chủ, hay lỡ tay bị hạ quyền
 * thì đăng nhập lại vẫn vào được mục quản trị. Không có biến này thì không ai
 * được ưu tiên, và người đầu tiên của nhóm vẫn thành admin như cũ.
 */
/** Mã chi nhánh: chữ thường, số, gạch. Rỗng = chưa xếp. */
function cleanBranch(value) {
  const v = String(value || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,30}$/.test(v) ? v : '';
}

/** Danh sách chức năng được dùng. null = theo mặc định của vai trò. */
function cleanApps(value) {
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) return null;
  return [...new Set(value.map(v => String(v).trim().toLowerCase()).filter(v => /^[a-z0-9_-]{1,30}$/.test(v)))];
}

function isOwnerEmail(email) {
  const list = String(process.env.ADMIN_EMAILS || '')
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return Boolean(email) && list.includes(String(email).trim().toLowerCase());
}

async function issue(coll, doc) {
  await coll.updateOne({ _id: doc._id }, { $set: { lastLoginAt: new Date().toISOString() } });
  return {
    token: signToken({ sub: doc._key, ws: doc._ws, role: doc.role }),
    user: publicUser({ ...doc, lastLoginAt: new Date().toISOString() }),
    workspace: doc._ws,
  };
}

export default handler(async (req, res) => {
  if (req.method !== 'POST') throw new HttpError(405, 'Chỉ nhận POST');
  const payload = await body(req);
  const action = String(payload.action || '').trim();
  const coll = await usersColl();

  /* ---------- register ---------- */
  if (action === 'register') {
    const ws = checkWorkspace(payload.workspace);
    const username = String(payload.username || '').trim().toLowerCase();
    if (!USER_RE.test(username)) {
      throw new HttpError(400, 'Tên đăng nhập từ 3 ký tự, chỉ gồm chữ thường, số, dấu chấm, gạch');
    }

    const count = await coll.countDocuments({ _ws: ws });
    const required = joinCodeFor(ws);
    // Người đầu tiên mở nhóm, không cần mã. Người sau phải có mã mời.
    if (count > 0) {
      if (!required) throw new HttpError(403, 'Nhóm này không cho tự đăng ký. Nhờ quản trị tạo tài khoản giúp.');
      if (String(payload.joinCode || '').trim() !== required) throw new HttpError(403, 'Mã mời không đúng');
    }

    const exists = await coll.findOne({ _ws: ws, username });
    if (exists) throw new HttpError(409, 'Tên đăng nhập này đã có người dùng');

    const now = new Date().toISOString();
    const doc = {
      _id: `${ws}:u_${username}`,
      _key: `u_${username}`,
      _ws: ws,
      username,
      name: String(payload.name || '').trim() || username,
      email: String(payload.email || '').trim().toLowerCase() || undefined,
      password: hashPassword(payload.password),
      role: (isOwnerEmail(payload.email) || count === 0) ? 'admin' : (process.env.DEFAULT_ROLE || 'staff'),
      pending: !(isOwnerEmail(payload.email) || count === 0),
      provider: 'password',
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await coll.insertOne(doc);
    res.status(200).json(await issue(coll, doc));
    return;
  }

  /* ---------- login ---------- */
  if (action === 'login') {
    const ws = checkWorkspace(payload.workspace);
    const username = String(payload.username || '').trim().toLowerCase();
    const doc = await coll.findOne({ _ws: ws, username });
    // Same message either way, so the form cannot be used to probe for names.
    if (!doc || !verifyPassword(payload.password, doc.password)) {
      throw new HttpError(401, 'Tên đăng nhập hoặc mật khẩu không đúng');
    }
    if (doc.active === false) throw new HttpError(403, 'Tài khoản đang bị khóa');
    res.status(200).json(await issue(coll, doc));
    return;
  }

  /* ---------- google ---------- */
  if (action === 'google') {
    const ws = checkWorkspace(payload.workspace);
    const profile = await verifyGoogleIdToken(String(payload.idToken || ''));
    if (!googleDomainAllowed(profile.email)) {
      throw new HttpError(403, 'Email này không thuộc tên miền được phép đăng nhập');
    }

    const now = new Date().toISOString();
    // Cùng email thì là cùng người: nối Google vào tài khoản sẵn có thay vì
    // tạo tài khoản thứ hai. Tìm theo email trước, rồi theo id Google.
    let doc = await coll.findOne({ _ws: ws, email: profile.email })
          || await coll.findOne({ _id: `${ws}:u_g_${profile.sub}` });

    if (doc) {
      if (doc.active === false) throw new HttpError(403, 'Tài khoản đang bị khóa');
      const patch = {
        googleSub: profile.sub,
        email: profile.email,
        name: doc.name || profile.name,
        // Ảnh đại diện theo Google: người ta đổi ảnh thì lần đăng nhập sau tự cập nhật.
        picture: profile.picture || doc.picture || '',
        updatedAt: now,
      };
      if (isOwnerEmail(profile.email)) { if (doc.role !== 'admin') patch.role = 'admin'; patch.pending = false; }
      await coll.updateOne({ _id: doc._id }, { $set: patch });
      doc = { ...doc, ...patch };
      res.status(200).json(await issue(coll, doc));
      return;
    }

    const owner = isOwnerEmail(profile.email);
    const count = await coll.countDocuments({ _ws: ws });
    const required = joinCodeFor(ws);
    // Chủ hệ thống vào thẳng, không cần mã mời.
    if (!owner && count > 0 && required && String(payload.joinCode || '').trim() !== required) {
      throw new HttpError(403, 'Tài khoản Google này chưa có trong nhóm. Cần mã mời, hoặc nhờ quản trị thêm trước.');
    }
    if (!owner && count > 0 && !required && process.env.GOOGLE_OPEN_SIGNUP !== '1') {
      throw new HttpError(403, 'Nhóm này không cho tự đăng ký bằng Google. Nhờ quản trị thêm tài khoản giúp.');
    }

    doc = {
      _id: `${ws}:u_g_${profile.sub}`,
      _key: `u_g_${profile.sub}`,
      _ws: ws,
      email: profile.email,
      googleSub: profile.sub,
      name: profile.name || profile.email,
      picture: profile.picture || '',
      role: (owner || count === 0) ? 'admin' : (process.env.DEFAULT_ROLE || 'staff'),
      // Người tự vào bằng Google chờ quản trị duyệt và xếp chi nhánh.
      pending: !(owner || count === 0),
      provider: 'google',
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await coll.insertOne(doc);
    res.status(200).json(await issue(coll, doc));
    return;
  }

  /* ---------- signed-in actions ---------- */
  const { user, workspace, doc } = await requireUser(req);

  if (action === 'me') {
    res.status(200).json({ user, workspace });
    return;
  }

  // Danh bạ nội bộ: tên và ảnh của người cùng nhóm, để hiện cạnh số liệu.
  // Ai đăng nhập cũng xem được — cần biết đồng nghiệp nào nhập con số nào.
  // Không kèm email, quyền hay trạng thái: phần đó là của mục quản trị.
  if (action === 'directory') {
    const docs = await coll.find({ _ws: workspace }).limit(500).toArray();
    res.status(200).json({
      people: docs.map(d => ({
        id: d._key,
        name: d.name || d.username || '',
        picture: d.picture || '',
      })),
    });
    return;
  }

  // Phân quyền của nhóm: ai đăng nhập cũng đọc được (app cần biết để ẩn nút),
  // chỉ quản trị sửa được.
  if (action === 'perms') {
    res.status(200).json({ perms: await getPerms(workspace) });
    return;
  }
  if (action === 'setPerms') {
    requireRole(user, 'admin');
    res.status(200).json({ perms: await setPerms(workspace, payload.perms, user) });
    return;
  }

  if (action === 'password') {
    if (doc.provider === 'password' && !verifyPassword(payload.oldPassword, doc.password)) {
      throw new HttpError(401, 'Mật khẩu cũ không đúng');
    }
    await coll.updateOne({ _id: doc._id }, {
      $set: { password: hashPassword(payload.newPassword), provider: 'password', updatedAt: new Date().toISOString() },
    });
    res.status(200).json({ ok: true });
    return;
  }

  if (action === 'users') {
    if (!allowed(await getPerms(workspace), user, 'nguoidung')) throw new HttpError(403, 'Tài khoản này không được xem danh sách người dùng');
    const docs = await coll.find({ _ws: workspace }).limit(500).toArray();
    res.status(200).json({ users: docs.map(publicUser) });
    return;
  }

  if (action === 'setRole' || action === 'setActive' || action === 'createUser' || action === 'resetPassword'
      || action === 'setBranch' || action === 'setApps' || action === 'approve') {
    requireRole(user, 'admin');

    if (action === 'createUser') {
      const username = String(payload.username || '').trim().toLowerCase();
      if (!USER_RE.test(username)) throw new HttpError(400, 'Tên đăng nhập không hợp lệ');
      if (await coll.findOne({ _ws: workspace, username })) throw new HttpError(409, 'Tên đăng nhập đã tồn tại');
      const role = ROLES.includes(payload.role) ? payload.role : 'staff';
      const now = new Date().toISOString();
      const fresh = {
        _id: `${workspace}:u_${username}`, _key: `u_${username}`, _ws: workspace,
        username, name: String(payload.name || '').trim() || username,
        email: String(payload.email || '').trim().toLowerCase() || undefined,
        password: hashPassword(payload.password), role, provider: 'password',
        branch: cleanBranch(payload.branch),
        apps: cleanApps(payload.apps),
        active: true, createdAt: now, updatedAt: now,
      };
      await coll.insertOne(fresh);
      res.status(200).json({ user: publicUser(fresh) });
      return;
    }

    const targetId = `${workspace}:${String(payload.id || '')}`;
    const target = await coll.findOne({ _id: targetId });
    if (!target) throw new HttpError(404, 'Không tìm thấy tài khoản');

    // Xếp chi nhánh: nhân viên chỉ thấy và chỉ ghi được dữ liệu chi nhánh đó.
    // Đổi chi nhánh có hiệu lực ngay ở lần đồng bộ kế tiếp, không cần đăng nhập lại.
    // Duyệt người tự vào: chọn vai trò và chi nhánh cùng lúc.
    if (action === 'approve') {
      const role = ROLES.includes(payload.role) ? payload.role : 'staff';
      const branch = cleanBranch(payload.branch);
      if (role !== 'admin' && !branch) {
        const db = await getDb();
        const coBranch = await db.collection('branches').countDocuments({ _ws: workspace, deleted: { $ne: true } });
        if (coBranch > 0) throw new HttpError(400, 'Chọn chi nhánh cho người này trước khi duyệt');
      }
      const patch = { pending: false, role, branch, approvedBy: user.name || user.username || '', approvedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      await coll.updateOne({ _id: targetId }, { $set: patch });
      res.status(200).json({ user: publicUser({ ...target, ...patch }) });
      return;
    }

    if (action === 'setBranch') {
      const branch = cleanBranch(payload.branch);
      await coll.updateOne({ _id: targetId }, { $set: { branch, updatedAt: new Date().toISOString() } });
      res.status(200).json({ user: publicUser({ ...target, branch }) });
      return;
    }

    // Bật tắt từng chức năng. null = theo quyền mặc định của vai trò.
    if (action === 'setApps') {
      const apps = cleanApps(payload.apps);
      await coll.updateOne({ _id: targetId }, { $set: { apps, updatedAt: new Date().toISOString() } });
      res.status(200).json({ user: publicUser({ ...target, apps }) });
      return;
    }

    if (action === 'resetPassword') {
      await coll.updateOne({ _id: targetId }, {
        $set: { password: hashPassword(payload.newPassword), updatedAt: new Date().toISOString() },
      });
      res.status(200).json({ ok: true });
      return;
    }

    if (action === 'setRole') {
      const role = String(payload.role || '');
      if (!ROLES.includes(role)) throw new HttpError(400, 'Quyền không hợp lệ');
      if (target._key === doc._key && role !== 'admin') {
        const admins = await coll.countDocuments({ _ws: workspace, role: 'admin', active: { $ne: false } });
        if (admins <= 1) throw new HttpError(400, 'Phải còn ít nhất một quản trị viên');
      }
      await coll.updateOne({ _id: targetId }, { $set: { role, updatedAt: new Date().toISOString() } });
      res.status(200).json({ ok: true });
      return;
    }

    // setActive
    const active = payload.active !== false;
    if (!active && target._key === doc._key) throw new HttpError(400, 'Không thể tự khóa tài khoản của mình');
    await coll.updateOne({ _id: targetId }, { $set: { active, updatedAt: new Date().toISOString() } });
    res.status(200).json({ ok: true });
    return;
  }

  throw new HttpError(400, `Hành động không hợp lệ: ${action}`);
});
