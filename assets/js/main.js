// Boot: theme, auth gate, apps, router, sync.

import * as auth from './core/auth.js';
import { on } from './core/bus.js';
import * as config from './core/config.js';
import { hideLogin, showLogin } from './core/login.js';
import * as people from './core/people.js';
import * as perms from './core/perms.js';
import { isPending, showPending } from './core/pending.js';
import * as chiNhanh from './domain/branches.js';
import * as registry from './core/registry.js';
import { openSettings } from './core/settings.js';
import { startSync, sync, syncNow } from './core/store.js';
import { avatar, confirm, modal, toast } from './core/ui.js';
import { clear, el, fmtTime } from './core/util.js';
import { pruneExpired } from './domain/stocktake.js';
import { renderHome } from './modules/home/index.js';
import APPS from './modules/index.js';

/* ---------- Theme ---------- */
function applyTheme() {
  const mode = config.get('theme');
  const root = document.documentElement;
  if (mode === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', mode);
}

function cycleTheme() {
  const order = ['auto', 'light', 'dark'];
  const next = order[(order.indexOf(config.get('theme')) + 1) % order.length];
  config.set({ theme: next });
  applyTheme();
  toast({ auto: 'Theo máy', light: 'Nền sáng', dark: 'Nền tối' }[next], { ms: 1600 });
}

/* ---------- Sync badge ---------- */
const LABELS = {
  local: { text: 'Lưu trên máy', icon: 'ph-hard-drives' },
  syncing: { text: 'Đang đồng bộ', icon: 'ph-arrows-clockwise' },
  online: { text: 'Đã đồng bộ', icon: 'ph-cloud-check' },
  offline: { text: 'Mất mạng', icon: 'ph-cloud-slash' },
  error: { text: 'Lỗi đồng bộ', icon: 'ph-warning' },
};

function paintSync() {
  const info = LABELS[sync.state] || LABELS.local;
  for (const id of ['sync-top', 'sync-rail']) {
    const node = document.getElementById(id);
    if (!node) continue;
    node.dataset.state = sync.state;
    node.querySelector('i').className = `ph ${info.icon}`;
    const label = node.querySelector('span');
    if (label) {
      label.textContent = sync.state === 'online' && sync.lastAt
        ? `Đã đồng bộ ${fmtTime(sync.lastAt)}`
        : info.text;
    }
    node.title = sync.lastError || info.text;
  }
}

/* ---------- Header ---------- */
/* ---------- Chi nhánh ---------- */
function paintBranch() {
  const host = document.getElementById('branch-pick');
  if (!host) return;
  clear(host);
  const all = chiNhanh.list();
  const me = auth.user();
  // Chưa tạo chi nhánh nào, hoặc chưa đăng nhập: khỏi hiện.
  if (!all.length && !(me && me.role !== 'admin')) { host.hidden = true; return; }
  host.hidden = false;

  if (!chiNhanh.canSwitch()) {
    // Nhân viên: chỉ hiện tên, không đổi được.
    const code = chiNhanh.current();
    host.append(el('span', {
      class: `branch-chip${code ? '' : ' is-none'}`,
      title: code ? 'Chi nhánh quản trị xếp cho bạn' : 'Nhờ quản trị xếp chi nhánh để bắt đầu kiểm',
    }, [el('i', { class: 'ph ph-storefront' }), el('span', { text: chiNhanh.nameOf(code) })]));
    return;
  }

  const sel = el('select', {
    class: 'branch-select', 'aria-label': 'Chi nhánh đang xem',
    onchange: (e) => {
      chiNhanh.setCurrent(e.target.value);
      toast(`Đang xem ${chiNhanh.nameOf(e.target.value)}`, { ms: 1800 });
    },
  }, all.map(b => el('option', { value: b.code, text: b.name, selected: b.code === chiNhanh.current() ? '' : null })));
  host.append(el('label', { class: 'branch-chip is-select' }, [el('i', { class: 'ph ph-storefront' }), sel, el('i', { class: 'ph ph-caret-down' })]));
}

function paintHeader() {
  const cfg = config.all();
  const me = auth.user();
  const name = document.getElementById('org-name');
  const sub = document.getElementById('org-sub');
  if (name) name.textContent = cfg.orgName || 'Quản lý nội bộ';
  if (sub) sub.textContent = cfg.branch || (me ? 'Đang đăng nhập' : 'Chưa đăng nhập');

  const accountBtn = document.getElementById('btn-account');
  if (accountBtn) {
    accountBtn.hidden = !config.get('apiBase');
    // Nút tài khoản mang luôn ảnh đại diện: nhìn là biết đang đăng nhập bằng ai.
    clear(accountBtn);
    accountBtn.append(me
      ? avatar(me, { size: 24, title: `${me.name} · ${auth.ROLE_LABEL[me.role] || ''}` })
      : el('i', { class: 'ph ph-user-circle' }));
    accountBtn.classList.toggle('btn-avatar', Boolean(me));
  }

  // Khối tài khoản ở chân thanh bên: ảnh, tên, quyền. Bấm vào mở tài khoản.
  const railUser = document.getElementById('rail-user');
  if (railUser) {
    railUser.hidden = !me;
    if (me) {
      const av = document.getElementById('rail-user-av');
      clear(av); av.append(avatar(me, { size: 30 }));
      document.getElementById('rail-user-name').textContent = me.name;
      document.getElementById('rail-user-role').textContent = auth.ROLE_LABEL[me.role] || '';
    }
  }

  paintBranch();
  registry.setContext({ orgName: cfg.orgName, branch: cfg.branch, userName: me?.name || cfg.userName, role: auth.role() });
}

/* ---------- Account menu ---------- */
function openAccount() {
  const me = auth.user();
  if (!me) { showLogin({ onDone: afterSignIn }); return; }

  modal({
    title: 'Tài khoản',
    body: [
      el('div', { style: 'display:flex;align-items:center;gap:12px;padding:8px 0' }, [
        avatar(me, { size: 48 }),
        el('div', {}, [
          el('div', { style: 'font-size:16px;font-weight:700;margin-bottom:2px', text: me.name }),
          el('div', { class: 'small', style: 'color:var(--a-600);font-weight:600', text: auth.ROLE_LABEL[me.role] || me.role }),
          me.username ? el('div', { class: 'small muted', text: `Tên đăng nhập: ${me.username}` }) : null,
          me.email ? el('div', { class: 'small muted', text: me.email }) : null,
        ]),
      ]),
    ],
    actions: [
      { label: 'Đóng', class: 'btn-ghost' },
      {
        label: 'Đăng xuất',
        class: 'btn-danger',
        // Hộp xác nhận dùng chung khung hộp thoại với hộp Tài khoản. Không cho
        // nút này tự đóng khung, nếu không nó đóng luôn hộp xác nhận vừa mở và
        // câu trả lời luôn thành "Hủy", nên bấm mãi không đăng xuất được.
        closes: false,
        onClick: async () => {
          const ok = await confirm({
            title: 'Đăng xuất',
            message: 'Đăng xuất khỏi máy này?',
            detail: 'App gửi nốt số chưa đồng bộ lên máy chủ rồi mới đăng xuất.',
            confirmLabel: 'Đăng xuất',
            danger: true,
          });
          if (!ok) return;
          // Gửi nốt số còn nằm trên máy, để không bị tính cho người đăng nhập sau.
          try { await syncNow({ silent: true }); } catch { /* mất mạng: vẫn cho đăng xuất */ }
          auth.signOut();
          people.xoa();   // không để tên và ảnh đồng nghiệp ở lại máy sau khi đăng xuất
          showLogin({ onDone: afterSignIn });
        },
      },
    ],
  });
}

/* ---------- Gate ---------- */
function afterSignIn() {
  // Tự vào bằng Google hoặc mã mời: chờ quản trị duyệt trước đã.
  if (isPending()) { showPending({ onApproved: afterSignIn, onSignOut: () => showLogin({ onDone: afterSignIn }) }); return; }
  paintHeader();
  registry.go('', { replace: true });
  startSync();
  paintSync();
  people.taiVe({ force: true }).then(() => registry.render());
  perms.load();
  auth.refresh().then(user => { if (user) { paintHeader(); registry.renderNav(); } });
}

function gate() {
  if (auth.isSignedIn() && isPending()) {
    hideLogin();
    showPending({ onApproved: afterSignIn, onSignOut: () => showLogin({ onDone: afterSignIn }) });
    return false;
  }
  if (auth.isSignedIn()) { hideLogin(); return true; }
  showLogin({ onDone: afterSignIn });
  return false;
}

/* ---------- Go ---------- */
function boot() {
  applyTheme();
  registry.setRoleCheck(role => auth.can(role));
  registry.setAppCheck(id => auth.canUseApp(id));
  registry.setPermCheck(id => perms.can(id));
  registry.setHomeRenderer(renderHome);
  // Nhân viên chỉ đi đếm: mở app là vào thẳng màn hình Kiểm kê.
  registry.setLanding(() => (auth.user() && auth.role() === 'staff' && auth.canUseApp('kiemke') ? 'kiemke/kiemke' : null));
  for (const app of APPS) registry.registerApp(app);

  document.getElementById('btn-theme')?.addEventListener('click', cycleTheme);
  document.getElementById('btn-settings')?.addEventListener('click', openSettings);
  document.getElementById('btn-settings-rail')?.addEventListener('click', openSettings);
  document.getElementById('btn-account')?.addEventListener('click', openAccount);
  document.getElementById('rail-user')?.addEventListener('click', openAccount);
  for (const id of ['sync-top', 'sync-rail']) {
    document.getElementById(id)?.addEventListener('click', () => {
      if (!config.get('apiBase')) { openSettings(); return; }
      syncNow()
        .then(r => toast(r?.skipped ? 'Chưa đồng bộ được' : 'Đồng bộ xong', { kind: r?.skipped ? 'bad' : 'ok' }))
        .catch(err => toast(err.message, { kind: 'bad', ms: 6000 }));
    });
  }

  on('sync:state', paintSync);
  on('branch:changed', () => { paintBranch(); registry.render(); });
  // Quản trị đổi phân quyền: ẩn hoặc hiện màn hình, nút bấm ngay.
  on('perms:changed', () => { registry.renderNav(); registry.render(); });
  // Admin tạo hay đổi tên chi nhánh ở máy khác: cập nhật bộ chọn.
  on('store:changed', (e) => { if (!e || e.collection === 'branches') paintBranch(); });
  on('sync:rejected', ({ items }) => {
    const ly = [...new Set(items.map(i => i.reason))].join(', ');
    toast(`Máy chủ không nhận ${items.length} thay đổi (${ly}). Số đó chỉ còn trên máy này.`, { kind: 'bad', ms: 8000 });
  });
  on('auth:changed', paintHeader);
  on('config:changed', () => { paintHeader(); applyTheme(); paintSync(); });
  on('sync:failed', ({ error }) => console.warn('[sync]', error?.message));

  paintHeader();

  // Gắn bộ định tuyến trước, kể cả khi màn hình đăng nhập đang che:
  // đăng nhập xong là bấm chuyển màn hình được ngay.
  registry.start({ paint: false });

  if (!gate()) return;

  registry.render();
  people.taiVe().then(() => registry.render());
  perms.load();
  startSync();
  paintSync();
  auth.refresh().then(user => { if (user) { paintHeader(); registry.renderNav(); } });

  const swept = pruneExpired();
  if (swept) toast(`Đã tự xóa ${swept} lần nhập quá hạn`, { ms: 5000 });
  setInterval(pruneExpired, 3600_000);

  addEventListener('error', e => console.error('[app]', e.error || e.message));
  addEventListener('unhandledrejection', e => console.error('[app]', e.reason));
}

if (document.readyState === 'loading') addEventListener('DOMContentLoaded', boot);
else boot();
