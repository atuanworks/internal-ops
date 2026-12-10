// Two-level registry + hash router.
//
//   App    = một chức năng lớn của web, hiện thành một nhóm ở thanh bên và Trang chủ.
//   Screen = một màn hình bên trong chức năng đó.
//
// Địa chỉ: #/            trang chủ
//          #/kiemke      chức năng kiểm kê, mở màn hình đầu
//          #/kiemke/chot một màn hình cụ thể

import { el, clear } from './util.js';
import { emit, on } from './bus.js';
import { modal } from './ui.js';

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

// Admin tắt chức năng nào của ai thì ô đó biến mất khỏi Trang chủ của người ấy.
let canApp = () => true;
export function setAppCheck(fn) { canApp = fn; }
export function setContext(ctx) { context = { ...context, ...ctx }; }
export function listApps() { return apps.filter(a => allowed(a) && canApp(a.id)); }
export function allApps() { return [...apps]; }
export function appById(id) { return apps.find(a => a.id === id) ?? null; }

// Màn hình gắn với một quyền (perm) thì xét theo phân quyền của nhóm,
// quản trị chỉnh được. Không có perm thì xét theo roles như cũ.
let canPerm = () => true;
export function setPermCheck(fn) { canPerm = fn; }

function allowed(entry) {
  if (entry?.perm) return canPerm(entry.perm);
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

  // Chưa chọn màn hình nào: có màn hình mặc định (ví dụ nhân viên vào thẳng
  // Kiểm kê) thì sang đó luôn, khỏi dừng ở Trang chủ.
  if (!appId) {
    const target = landing();
    if (target) { history.replaceState(null, '', `#/${target}`); render(); return; }
  }

  const app = appId ? appById(appId) : null;

  if (!app || !allowed(app) || !canApp(app.id)) {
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

/** Màn hình mở đầu thay cho Trang chủ, ví dụ 'kiemke/kiemke'. null = Trang chủ. */
let landing = () => null;
export function setLanding(fn) { landing = fn; }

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
    // Có màn hình mở đầu riêng (nhân viên) thì không có Trang chủ để quay về.
    crumbEl.hidden = !currentApp || Boolean(landing());
    if (currentApp && !landing()) {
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

function navButton(app, screen, { compact }) {
  const active = currentApp?.id === app.id && currentScreen?.id === screen.id;
  let count = null;
  try { count = screen.badge?.(context); } catch {}

  return el('button', {
    class: compact ? 'tab' : 'nav-item',
    type: 'button',
    'aria-current': active ? 'page' : null,
    onclick: () => go(`${app.id}/${screen.id}`),
  }, [
    el('i', { class: `ph ${active ? 'ph-bold ' : ''}${screen.icon || 'ph-circle'}`, 'aria-hidden': 'true' }),
    el('span', { text: compact ? (screen.short || screen.title) : screen.title }),
    !compact && count !== null && count !== undefined ? el('span', { class: 'pip num', text: String(count) }) : null,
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
    el('i', { class: `ph ${active ? 'ph-bold ' : ''}ph-house`, 'aria-hidden': 'true' }),
    el('span', { text: 'Trang chủ' }),
  ]);
}

function openMobileMenu(allEntries) {
  modal({
    title: 'Tất cả chức năng',
    body: el('div', { class: 'stack' }, allEntries.map(({ app, screens }) =>
      el('div', { class: 'stack' }, [
        el('div', { class: 'rail-section', style: 'padding:4px 0 0', text: app.title }),
        el('div', { class: 'nav' }, screens.map(screen => {
          const active = currentApp?.id === app.id && currentScreen?.id === screen.id;
          let count = null;
          try { count = screen.badge?.(context); } catch {}
          return el('button', {
            class: 'nav-item',
            type: 'button',
            'aria-current': active ? 'page' : null,
            onclick: () => {
              document.getElementById('modal')?.close();
              go(`${app.id}/${screen.id}`);
            },
          }, [
            el('i', { class: `ph ${active ? 'ph-bold ' : ''}${screen.icon || 'ph-circle'}` }),
            el('span', { text: screen.title }),
            count !== null && count !== undefined ? el('span', { class: 'pip num', text: String(count) }) : null,
          ]);
        })),
      ]),
    )),
    actions: [{ label: 'Đóng', class: 'btn-ghost' }],
  });
}

export function renderNav() {
  const rail = document.getElementById('nav-rail');
  const tabs = document.getElementById('nav-tabs');
  const visibleApps = listApps();

  // Desktop rail: luôn hiện toàn bộ mục để người dùng hình dung tổng thể và chuyển nhanh 1 bấm.
  if (rail) {
    clear(rail);
    if (!landing()) rail.append(homeButton({ compact: false }));
    for (const app of visibleApps) {
      const screens = screensOf(app);
      if (!screens.length) continue;
      rail.append(el('div', { class: 'rail-section', text: app.title }));
      for (const screen of screens) {
        rail.append(navButton(app, screen, { compact: false }));
      }
    }
  }

  // Mobile tabbar: 4 mục chính + nút "Thêm" nếu còn màn hình/chức năng khác.
  if (tabs) {
    clear(tabs);
    if (!landing()) tabs.append(homeButton({ compact: true }));
    const activeApp = currentApp || visibleApps[0] || null;
    const screens = activeApp ? screensOf(activeApp) : [];
    const overflowExist = screens.length > 4 || visibleApps.length > 1;
    const directScreens = overflowExist ? screens.slice(0, 3) : screens.slice(0, 4);

    if (activeApp) {
      for (const screen of directScreens) {
        tabs.append(navButton(activeApp, screen, { compact: true }));
      }
    }

    if (overflowExist) {
      const shownIds = new Set(directScreens.map(s => `${activeApp?.id}/${s.id}`));
      const moreActive = currentApp && currentScreen && !shownIds.has(`${currentApp.id}/${currentScreen.id}`);
      const allEntries = visibleApps.map(app => ({ app, screens: screensOf(app) })).filter(x => x.screens.length);
      tabs.append(el('button', {
        class: 'tab',
        type: 'button',
        'aria-current': moreActive ? 'page' : null,
        onclick: () => openMobileMenu(allEntries),
      }, [
        el('i', { class: `ph ${moreActive ? 'ph-bold ' : ''}ph-squares-four`, 'aria-hidden': 'true' }),
        el('span', { text: 'Thêm' }),
      ]));
    }
    // Chỉ còn một mục (nhân viên chỉ có Kiểm kê): thanh dưới không để làm gì, ẩn đi.
    const single = tabs.children.length <= 1;
    document.documentElement.classList.toggle('no-tabbar', single);
    tabs.hidden = single;
  }
}

let listening = false;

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
