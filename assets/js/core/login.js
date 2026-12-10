// Sign-in screen. Covers the app whenever an API is configured and nobody is
// signed in. Google button only appears when a client id is configured.

import { el, clear } from './util.js';
import { toast } from './ui.js';
import * as auth from './auth.js';
import * as config from './config.js';

let googleLoaded = null;

function loadGoogle() {
  if (googleLoaded) return googleLoaded;
  googleLoaded = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = () => resolve(window.google);
    s.onerror = () => reject(new Error('Không tải được Google Sign-In'));
    document.head.append(s);
  });
  return googleLoaded;
}

export function showLogin({ onDone } = {}) {
  const host = document.getElementById('auth-screen');
  if (!host) return;
  host.hidden = false;
  document.querySelector('.app')?.setAttribute('hidden', '');
  document.getElementById('nav-tabs')?.setAttribute('hidden', '');
  clear(host);

  let mode = 'login';   // login | register

  const userIn = el('input', { class: 'input', placeholder: 'tenban', autocomplete: 'username', spellcheck: 'false', autocapitalize: 'off' });
  const passIn = el('input', { class: 'input', type: 'password', placeholder: '••••••', autocomplete: 'current-password' });
  const nameIn = el('input', { class: 'input', placeholder: 'Họ tên hiển thị', autocomplete: 'name' });
  const codeIn = el('input', { class: 'input', placeholder: 'Mã mời (nếu có)', spellcheck: 'false' });
  const mailIn = el('input', { class: 'input', type: 'email', placeholder: 'ten@congty.com', autocomplete: 'email', spellcheck: 'false' });
  const apiIn  = el('input', { class: 'input', value: config.get('apiBase') || '', placeholder: 'https://ten-api.vercel.app', spellcheck: 'false' });
  const wsIn   = el('input', { class: 'input', value: config.get('workspace') || '', placeholder: 'tự lấy từ máy chủ', spellcheck: 'false', autocapitalize: 'off' });

  const errBox = el('div', { class: 'banner bad', hidden: true }, [
    el('i', { class: 'ph ph-warning-octagon' }), el('span', { text: '' }),
  ]);
  const showErr = (msg) => {
    errBox.querySelector('span').textContent = msg;
    errBox.hidden = !msg;
  };

  const submit = el('button', { class: 'btn btn-primary btn-lg btn-block', type: 'submit' }, ['Đăng nhập']);
  const googleSlot = el('div', { style: 'display:flex;justify-content:center;min-height:44px' });
  const extra = el('div', { class: 'stack' });

  const form = el('form', { class: 'auth-form', onsubmit: async (e) => {
    e.preventDefault();
    showErr('');
    submit.disabled = true;
    const original = submit.textContent;
    submit.textContent = 'Đang xử lý...';
    try {
      config.set({ apiBase: apiIn.value.trim() });
      const typed = wsIn.value.trim().toLowerCase();
      if (typed && typed !== config.get('workspace')) config.set({ workspace: typed });
      const workspace = auth.workspace();
      if (mode === 'register') {
        await auth.register({
          workspace, username: userIn.value.trim().toLowerCase(),
          password: passIn.value, name: nameIn.value.trim(),
          email: mailIn.value.trim().toLowerCase(), joinCode: codeIn.value.trim(),
        });
      } else {
        await auth.login({ workspace, username: userIn.value.trim().toLowerCase(), password: passIn.value });
      }
      hideLogin();
      onDone?.();
      toast(`Xin chào ${auth.user()?.name || ''}`, { kind: 'ok' });
    } catch (err) {
      showErr(err.message || 'Không đăng nhập được');
    } finally {
      submit.disabled = false;
      submit.textContent = original;
    }
  } });

  function fieldRow(label, control, hint) {
    return el('div', { class: 'field' }, [
      el('label', { text: label }), control,
      hint ? el('span', { class: 'hint', text: hint }) : null,
    ]);
  }

  function paintFields() {
    clear(extra);
    submit.textContent = mode === 'register' ? 'Tạo tài khoản' : 'Đăng nhập';
    passIn.autocomplete = mode === 'register' ? 'new-password' : 'current-password';
    if (mode === 'register') {
      extra.append(
        fieldRow('Họ tên', nameIn, 'Tên này hiện cạnh từng lần nhập số.'),
        fieldRow('Email (không bắt buộc)', mailIn, 'Điền đúng email Google thì sau này bấm nút Google là vào thẳng tài khoản này.'),
        fieldRow('Mã mời', codeIn, 'Người đầu tiên của nhóm không cần mã. Người sau xin mã từ quản trị.'),
      );
    }
  }

  const tabLogin = el('button', { class: 'seg-tab', type: 'button', role: 'tab', 'aria-selected': 'true' }, ['Đăng nhập']);
  const tabReg = el('button', { class: 'seg-tab', type: 'button', role: 'tab', 'aria-selected': 'false' }, ['Tạo tài khoản']);
  const setMode = (next) => {
    mode = next;
    tabLogin.setAttribute('aria-selected', mode === 'login' ? 'true' : 'false');
    tabReg.setAttribute('aria-selected', mode === 'register' ? 'true' : 'false');
    showErr('');
    paintFields();
  };
  tabLogin.onclick = () => setMode('login');
  tabReg.onclick = () => setMode('register');

  form.append(
    fieldRow('Tên đăng nhập', userIn),
    fieldRow('Mật khẩu', passIn),
    extra,
    errBox,
    submit,
  );

  host.append(
    el('div', { class: 'auth-card' }, [
      el('div', { class: 'auth-brand' }, [
        el('span', { class: 'brand-mark' }, [el('i', { class: 'ph-bold ph-check-square-offset' })]),
        el('div', {}, [
          el('h1', { text: config.get('orgName') || 'Quản lý nội bộ' }),
          el('p', { class: 'muted small', style: 'margin:0', text: 'Đăng nhập để đồng bộ số liệu kiểm kê với cả nhóm.' }),
        ]),
      ]),
      el('div', { class: 'seg-tabs auth-tabs', role: 'tablist' }, [tabLogin, tabReg]),
      form,
      el('div', { class: 'auth-sep' }, [el('span', { text: 'hoặc' })]),
      googleSlot,
      el('details', { class: 'auth-advanced' }, [
        el('summary', { text: 'Thiết lập kết nối & chế độ dùng trên máy' }),
        fieldRow('Địa chỉ máy chủ', apiIn, 'Để trống nếu chỉ dùng một mình trên máy này.'),
        fieldRow('Mã nhóm', wsIn, 'Thường web tự lấy từ máy chủ. Chỉ sửa khi một máy chủ phục vụ nhiều chi nhánh.'),
        el('button', { class: 'btn btn-block', type: 'button', onclick: () => {
          config.set({ apiBase: '', offline: true });
          hideLogin(); onDone?.();
          toast('Đang dùng chế độ một mình, dữ liệu chỉ lưu trên máy này', { ms: 5000 });
        } }, [el('i', { class: 'ph ph-hard-drives' }), 'Dùng một mình trên máy này']),
      ]),
    ]),
  );

  paintFields();
  setupGoogle(googleSlot, { getCode: () => codeIn.value.trim(), onDone, showErr });
}

async function setupGoogle(slot, { getCode, onDone, showErr }) {
  const note = (text) => {
    clear(slot);
    slot.append(el('p', { class: 'muted small', style: 'text-align:center;margin:0', text }));
  };

  let server = null;
  try { server = await auth.serverConfig(); } catch { /* máy chủ chưa tới được */ }

  if (server && server.google && !server.google.enabled) {
    note('Máy chủ chưa bật đăng nhập Google.');
    return;
  }

  const clientId = config.get('googleClientId');
  if (!clientId) {
    note('Đăng nhập Google chưa bật (cấu hình Google Client ID trong Cài đặt hoặc trên máy chủ).');
    return;
  }

  let google;
  try {
    google = await loadGoogle();
  } catch {
    note('Không tải được Google Sign-In. Kiểm tra mạng rồi mở lại trang.');
    return;
  }

  const signIn = async (credential) => {
    const workspace = auth.workspace();
    try {
      await auth.loginWithGoogle({ workspace, idToken: credential, joinCode: getCode() });
      hideLogin();
      onDone?.();
    } catch (err) {
      showErr(err.message || 'Google không đăng nhập được');
    }
  };

  try {
    google.accounts.id.initialize({
      client_id: clientId,
      callback: (response) => signIn(response.credential),
      auto_select: false,
      cancel_on_tap_outside: true,
      context: 'signin',
      itp_support: true,
    });
    clear(slot);
    google.accounts.id.renderButton(slot, {
      theme: 'outline', size: 'large', shape: 'rectangular',
      text: 'signin_with', locale: 'vi', width: 320,
    });
    google.accounts.id.prompt();
  } catch {
    note('Google Client ID chưa đúng hoặc tên miền chưa được cấp phép.');
  }
}

export function hideLogin() {
  const host = document.getElementById('auth-screen');
  if (host) { host.hidden = true; clear(host); }
  document.querySelector('.app')?.removeAttribute('hidden');
  document.getElementById('nav-tabs')?.removeAttribute('hidden');
}
