// Two-level registry + hash router.
//
//   App  = một chức năng lớn của web, hiện thành một ô ở Trang chủ.
//   Screen = một màn hình bên trong chức năng đó, hiện ở menu khi đã vào.
//
//   registerApp({
//     id: 'kiemke',
//     title: 'Kiểm kê tài sản',
//     tagline: 'Đếm hàng, đối chiếu sổ sách, xuất biên bản',
//     icon: 'ph-clipboard-text',
//     roles: ['admin'],              // ai thấy ô này. Bỏ trống = mọi người
//     order: 10,
//     screens: [screenModule, ...],  // màn hình đầu là mặc định
//   })
//
//   Screen = { id, title, short, icon, roles?, badge?, mount({view, params, ctx, go}) }
//
// Địa chỉ: #/            trang chủ
//          #/kiemke      chức năng kiểm kê, mở màn hình đầu
//          #/kiemke/chot một màn hình cụ thể
//
// Thêm chức năng mới: tạo folder trong modules/, khai báo trong modules/index.js.
// Không phải sửa file này.

import { el, clear } from './util.js';
import { emit, on } from './bus.js';

const apps = [];
let currentApp = null;
let currentScreen = null;
let cleanup = null;
let context = {};
let canRole = () => true;          // replaced by main.js with the auth check

export function registerApp(app) {
  if (!app?.id || !Array.isArray(app.screens) || !app.screens.length) {
    throw new Error('App phải có id và ít nhất một screen');
  }
  if (apps.some(a => a.id === app.id)) {
    console.warn(`[registry] app trùng id: ${app.id}`);
    return;
  }
  apps.push({ order: 100, roles: null, ...app });
  apps.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title, 'vi'));
}

export function setRoleCheck(fn) { canRole = fn; }
export function setContext(ctx) { context = { ...context, ...ctx }; }
export function listApps() { return apps.filter(allowed); }
export function allApps() { return [...apps]; }
export function appById(id) { return apps.find(a => a.id === id) ?? null; }

function allowed(entry) {
  if (!entry?.roles || !entry.roles.length) return true;
  return entry.roles.some(role => canRole(role));
}

export function screensOf(app) {
  return (app?.screens ?? []).filter(allowed);
}

/* ---------- Routing ---------- */

function parseHash() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  return { appId: parts[0] || '', screenId: parts[1] || '', rest: parts.slice(2), params: Object.fromEntries(new URLSearchParams(query)) };
}

/** go('kiemke'), go('kiemke/chot'), go('') for the home screen. */
export function go(path = '', { params, replace = false } = {}) {
  const qs = params && Object.keys(params).length ? '?' + new URLSearchParams(params).toString() : '';
  const url = `#/${String(path).replace(/^\/+/, '')}${qs}`;
  // Gán location.hash bằng đúng giá trị cũ thì trình duyệt không bắn hashchange,
  // màn hình sẽ đứng im. Trường hợp đó phải tự vẽ lại.
  if (replace || location.hash === url) { history.replaceState(null, '', url); render(); }
  else location.hash = url;
}

export function home() { go(''); }

export function render() {
  const view = document.getElementById('view');
  if (!view) return;

  const { appId, screenId, rest, params } = parseHash();

  if (typeof cleanup === 'function') { try { cleanup(); } catch (e) { console.error(e); } }
  cleanup = null;
  clear(view);

  const app = appId ? appById(appId) : null;

  if (!app || !allowed(app)) {
    currentApp = null;
    currentScreen = null;
    paintChrome();
    renderHome(view);
    emit('route:changed', { app: null, screen: null });
    return;
  }

  const screens = screensOf(app);
  const screen = screens.find(s => s.id === screenId) || screens[0];
  if (!screen) {
    view.append(el('div', { class: 'banner bad' }, [
      el('i', { class: 'ph ph-lock-key' }),
      el('span', { text: 'Tài khoản của bạn không mở được màn hình nào trong chức năng này.' }),
    ]));
    return;
  }

  currentApp = app;
  currentScreen = screen;
  paintChrome();

  try {
    cleanup = screen.mount({ view, params, rest, ctx: context, go, app }) || null;
  } catch (err) {
    console.error(`[${app.id}/${screen.id}]`, err);
    view.append(el('div', { class: 'banner bad' }, [
      el('i', { class: 'ph ph-warning-octagon' }),
      el('div', {}, [
        el('b', { text: 'Màn hình này gặp lỗi. ' }),
        el('span', { text: String(err?.message || err) }),
      ]),
    ]));
  }

  emit('route:changed', { app: app.id, screen: screen.id, params });
  scrollTo({ top: 0 });
}

/* ---------- Home launcher ---------- */

let homeRenderer = null;
export function setHomeRenderer(fn) { homeRenderer = fn; }

function renderHome(view) {
  if (homeRenderer) { homeRenderer({ view, apps: listApps(), ctx: context, go }); return; }
  view.append(el('p', { class: 'muted', text: 'Chưa có chức năng nào.' }));
}

/* ---------- Chrome: title, breadcrumb, nav ---------- */

function paintChrome() {
  const titleEl = document.getElementById('view-title');
  const crumbEl = document.getElementById('crumb');
  const orgName = context.orgName || 'Quản lý nội bộ';

  if (titleEl) titleEl.textContent = currentApp ? (currentScreen?.title || currentApp.title) : 'Trang chủ';
  document.title = currentApp
    ? `${currentScreen?.title || currentApp.title} · ${currentApp.title}`
    : orgName;

  if (crumbEl) {
    clear(crumbEl);
    crumbEl.hidden = !currentApp;
    if (currentApp) {
      crumbEl.append(
        el('button', { class: 'crumb-btn', type: 'button', onclick: () => home(), title: 'Về trang chủ' }, [
          el('i', { class: 'ph ph-house' }), el('span', { text: 'Trang chủ' }),
        ]),
        el('i', { class: 'ph ph-caret-right crumb-sep', 'aria-hidden': 'true' }),
        el('span', { class: 'crumb-app', text: currentApp.title }),
      );
    }
  }
  renderNav();
}

function navButton(screen, { compact }) {
  const active = currentScreen?.id === screen.id;
  let count = null;
  try { count = screen.badge?.(context); } catch {}

  return el('button', {
    class: compact ? 'tab' : 'nav-item',
    type: 'button',
    'aria-current': active ? 'page' : null,
    onclick: () => go(`${currentApp.id}/${screen.id}`),
  }, [
    el('i', { class: `ph ${active ? 'ph-bold ' : ''}${screen.icon || 'ph-circle'}`, 'aria-hidden': 'true' }),
    el('span', { text: compact ? (screen.short || screen.title) : screen.title }),
    !compact && count ? el('span', { class: 'pip num', text: String(count) }) : null,
  ]);
}

function homeButton({ compact }) {
  const active = !currentApp;
  return el('button', {
    class: compact ? 'tab' : 'nav-item',
    type: 'button',
    'aria-current': active ? 'page' : null,
    onclick: () => home(),
  }, [
    el('i', { class: `ph ${active ? 'ph-bold ' : ''}ph-squares-four`, 'aria-hidden': 'true' }),
    el('span', { text: compact ? 'Trang chủ' : 'Trang chủ' }),
  ]);
}

export function renderNav() {
  const rail = document.getElementById('nav-rail');
  const tabs = document.getElementById('nav-tabs');
  const railTitle = document.getElementById('rail-section');

  if (rail) {
    clear(rail);
    rail.append(homeButton({ compact: false }));
    if (currentApp) {
      const screens = screensOf(currentApp);
      if (railTitle) { railTitle.hidden = false; railTitle.textContent = currentApp.title; }
      for (const screen of screens) rail.append(navButton(screen, { compact: false }));
    } else {
      if (railTitle) railTitle.hidden = true;
      for (const app of listApps()) {
        rail.append(el('button', {
          class: 'nav-item', type: 'button', onclick: () => go(app.id),
        }, [
          el('i', { class: `ph ${app.icon || 'ph-squares-four'}`, 'aria-hidden': 'true' }),
          el('span', { text: app.title }),
        ]));
      }
    }
  }

  if (tabs) {
    clear(tabs);
    tabs.append(homeButton({ compact: true }));
    const screens = currentApp ? screensOf(currentApp).slice(0, 4) : [];
    for (const screen of screens) tabs.append(navButton(screen, { compact: true }));
    tabs.hidden = false;
  }
}

let listening = false;

/**
 * Bật bộ định tuyến. Gọi được nhiều lần: chỉ gắn sự kiện ở lần đầu.
 * Phải gọi kể cả khi chưa đăng nhập, nếu không thì người đăng nhập xong
 * bấm gì cũng không chuyển màn hình.
 */
export function start({ paint = true } = {}) {
  if (!listening) {
    listening = true;
    addEventListener('hashchange', render);
    on('store:changed', () => renderNav());
    on('auth:changed', () => render());
  }
  if (paint) render();
}

export function current() { return { app: currentApp, screen: currentScreen }; }
