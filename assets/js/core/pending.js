// Màn hình "Chờ duyệt": người tự vào bằng Google hoặc mã mời thấy màn này cho
// tới khi quản trị duyệt, chọn vai trò và chi nhánh. App tự kiểm tra lại định kỳ,
// duyệt xong là vào thẳng, không cần đăng nhập lại.

import { el, clear } from './util.js';
import * as auth from './auth.js';

const POLL_MS = 15_000;
let timer = null;

export function isPending() {
  return Boolean(auth.user()?.pending);
}

export function hidePending() {
  if (timer) { clearInterval(timer); timer = null; }
  const host = document.getElementById('auth-screen');
  if (host?.dataset.mode === 'pending') {
    host.hidden = true;
    delete host.dataset.mode;
    clear(host);
    document.querySelector('.app')?.removeAttribute('hidden');
    document.getElementById('nav-tabs')?.removeAttribute('hidden');
  }
}

export function showPending({ onApproved, onSignOut } = {}) {
  const host = document.getElementById('auth-screen');
  if (!host) return;
  host.hidden = false;
  host.dataset.mode = 'pending';
  document.querySelector('.app')?.setAttribute('hidden', '');
  document.getElementById('nav-tabs')?.setAttribute('hidden', '');
  clear(host);

  const me = auth.user() || {};
  const status = el('p', { class: 'small muted', style: 'margin:0;text-align:center', text: '' });

  const check = async ({ silent = false } = {}) => {
    if (!silent) status.textContent = 'Đang kiểm tra...';
    const user = await auth.refresh();
    if (!user) {
      // Bị khóa hoặc phiên hết hạn: auth.refresh đã đăng xuất.
      hidePending();
      onSignOut?.();
      return;
    }
    if (!user.pending) {
      hidePending();
      onApproved?.();
      return;
    }
    status.textContent = silent ? '' : 'Vẫn đang chờ duyệt. App tự kiểm tra lại mỗi 15 giây.';
  };

  host.append(el('div', { class: 'auth-card pending-card' }, [
    el('div', { class: 'pending-icon' }, [el('i', { class: 'ph ph-hourglass-medium' })]),
    el('h1', { class: 'pending-title', text: 'Đang chờ quản trị duyệt' }),
    el('p', { class: 'muted', style: 'margin:0;text-align:center', text: 'Tài khoản đã tạo xong. Quản trị cần chọn vai trò và chi nhánh cho bạn, sau đó bạn mới xem và nhập số được. Không cần đăng nhập lại: duyệt xong app tự mở.' }),
    el('div', { class: 'pending-who' }, [
      me.picture ? el('img', { src: me.picture, alt: '', referrerpolicy: 'no-referrer' }) : el('i', { class: 'ph ph-user-circle' }),
      el('div', {}, [
        el('b', { text: me.name || '' }),
        el('div', { class: 'small muted', text: me.email || me.username || '' }),
      ]),
    ]),
    el('p', { class: 'small', style: 'margin:0;text-align:center', text: 'Báo quản trị vào mục Người dùng › Chờ duyệt để duyệt cho bạn.' }),
    el('button', { class: 'btn btn-primary btn-lg btn-block', type: 'button', onclick: () => check() },
      [el('i', { class: 'ph ph-arrow-clockwise' }), 'Kiểm tra lại']),
    el('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: () => { hidePending(); auth.signOut(); onSignOut?.(); } },
      [el('i', { class: 'ph ph-sign-out' }), 'Đăng xuất, dùng tài khoản khác']),
    status,
  ]));

  if (timer) clearInterval(timer);
  timer = setInterval(() => check({ silent: true }), POLL_MS);
}
