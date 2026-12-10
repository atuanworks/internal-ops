// Boot: theme, auth gate, apps, router, sync.

import * as registry from './core/registry.js';
import * as config from './core/config.js';
import * as auth from './core/auth.js';
import { startSync, sync, syncNow } from './core/store.js';
import { on } from './core/bus.js';
import { toast, modal, field, confirm, avatar, avatarName } from './core/ui.js';
import { openSettings } from './core/settings.js';
import * as people from './core/people.js';
import { el, clear, fmtTime } from './core/util.js';
import { showLogin, hideLogin } from './core/login.js';
import { renderHome } from './modules/home/index.js';
import { pruneExpired } from './domain/stocktake.js';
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
  local:   { text: 'Lưu trên máy',  icon: 'ph-hard-drives' },
  syncing: { text: 'Đang đồng bộ',  icon: 'ph-arrows-clockwise' },
  online:  { text: 'Đã đồng bộ',    icon: 'ph-cloud-check' },
  offline: { text: 'Mất mạng',      icon: 'ph-cloud-slash' },
  error:   { text: 'Lỗi đồng bộ',   icon: 'ph-warning' },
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

  registry.setContext({ orgName: cfg.orgName, branch: cfg.branch, userName: me?.name || cfg.userName, role: auth.role() });
}

/* ---------- Account menu ---------- */
function openAccount() {
  const me = auth.user();
  if (!me) { showLogin({ onDone: afterSignIn }); return; }

  const oldIn = el('input', { class: 'input', type: 'password', autocomplete: 'current-password' });
  const newIn = el('input', { class: 'input', type: 'password', autocomplete: 'new-password' });

  modal({
    title: 'Tài khoản',
    body: [
      el('p', {}, [el('b', { text: me.name }), el('span', { class: 'muted', text: ` · ${auth.ROLE_LABEL[me.role] || me.role}` })]),
      el('p', { class: 'small muted', text: me.username ? `Tên đăng nhập: ${me.username}` : (me.email || '') }),
      el('hr', { class: 'divider' }),
      el('h3', { text: 'Đổi mật khẩu' }),
      field({ label: 'Mật khẩu hiện tại', control: oldIn }),
      field({ label: 'Mật khẩu mới', control: newIn, hint: 'Từ 6 ký tự.' }),
      el('button', { class: 'btn btn-block', type: 'button', onclick: async () => {
        try {
          await auth.changeOwnPassword(oldIn.value, newIn.value);
          toast('Đã đổi mật khẩu', { kind: 'ok' });
          oldIn.value = ''; newIn.value = '';
        } catch (err) { toast(err.message, { kind: 'bad', ms: 6000 }); }
      } }, ['Đổi mật khẩu']),
    ],
    actions: [
      { label: 'Đóng', class: 'btn-ghost' },
      { label: 'Đăng xuất', class: 'btn-danger', onClick: async ({ close }) => {
        close();
        const ok = await confirm({
          title: 'Đăng xuất',
          message: 'Đăng xuất khỏi máy này?',
          detail: 'Số liệu chưa kịp đồng bộ sẽ vẫn nằm trên máy và gửi đi khi đăng nhập lại.',
          confirmLabel: 'Đăng xuất', danger: true,
        });
        if (!ok) return;
        auth.signOut();
        people.xoa();   // không để tên và ảnh đồng nghiệp ở lại máy sau khi đăng xuất
        showLogin({ onDone: afterSignIn });
      } },
    ],
  });
}

/* ---------- Gate ---------- */
function afterSignIn() {
  paintHeader();
  registry.go('', { replace: true });
  startSync();
  paintSync();
  people.taiVe({ force: true }).then(() => registry.render());
  auth.refresh().then(user => { if (user) { paintHeader(); registry.renderNav(); } });
}

function gate() {
  if (auth.isSignedIn()) { hideLogin(); return true; }
  showLogin({ onDone: afterSignIn });
  return false;
}

/* ---------- Go ---------- */
function boot() {
  applyTheme();
  registry.setRoleCheck(role => auth.can(role));
  registry.setHomeRenderer(renderHome);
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
