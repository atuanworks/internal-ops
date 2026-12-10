// Trang chủ: chọn chức năng. Mỗi ô là một app đã khai báo trong modules/index.js.

import { el, mount } from '../../core/util.js';
import * as auth from '../../core/auth.js';

export function renderHome({ view, apps, ctx, go }) {
  const me = auth.user();

  mount(view,
    el('header', { class: 'home-head' }, [
      el('h2', { class: 'home-hello', text: me?.name ? `Chào ${me.name}` : 'Chào bạn' }),
      el('p', { class: 'muted', text: apps.length
        ? 'Chọn chức năng để bắt đầu.'
        : 'Tài khoản của bạn chưa được mở chức năng nào. Nhờ quản trị cấp quyền giúp.' }),
    ]),

    apps.length
      ? el('div', { class: 'app-grid' }, apps.map(app => appTile(app, go)))
      : el('div', { class: 'empty' }, [
          el('i', { class: 'ph ph-lock-key' }),
          el('strong', { text: 'Chưa có chức năng nào mở cho bạn' }),
          el('p', { text: 'Quản trị vào mục Người dùng để đổi quyền cho tài khoản này.' }),
        ]),

    auth.can('admin') ? el('p', { class: 'muted small', style: 'margin-top:4px' }, [
      'Thêm chức năng mới: tạo một folder trong ',
      el('code', { text: 'assets/js/modules/' }),
      ' rồi khai báo trong ',
      el('code', { text: 'modules/index.js' }),
      '. Hướng dẫn nằm trong README.',
    ]) : null,
  );
}

function appTile(app, go) {
  const count = (() => { try { return app.badge?.(); } catch { return null; } })();
  return el('button', {
    class: 'app-tile', type: 'button',
    onclick: () => go(app.id),
    style: app.accent ? `--tile-accent:${app.accent}` : null,
  }, [
    el('span', { class: 'tile-icon', 'aria-hidden': 'true' }, [el('i', { class: `ph-bold ${app.icon || 'ph-squares-four'}` })]),
    el('span', { class: 'tile-body' }, [
      el('span', { class: 'tile-title', text: app.title }),
      app.tagline ? el('span', { class: 'tile-tagline', text: app.tagline }) : null,
      count ? el('span', { class: 'chip chip-accent', text: count }) : null,
    ]),
    el('i', { class: 'ph ph-arrow-right tile-go', 'aria-hidden': 'true' }),
  ]);
}

export default renderHome;
