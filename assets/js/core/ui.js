// Shared UI kit: toasts, modals, confirms, empty/loading/error blocks.
// Every module uses these so the app looks like one product.

import { el, clear } from './util.js';

/* ---------- Toasts ---------- */
const toastHost = () => document.getElementById('toasts');

export function toast(message, { kind = 'info', ms = 3200, icon } = {}) {
  const host = toastHost();
  if (!host) return;
  const glyph = icon || (kind === 'ok' ? 'ph-check-circle' : kind === 'bad' ? 'ph-warning-circle' : 'ph-info');
  const node = el('div', { class: `toast ${kind === 'info' ? '' : kind}`, role: 'status' }, [
    el('i', { class: `ph ${glyph}`, 'aria-hidden': 'true' }),
    el('span', { text: message }),
    el('button', { class: 'x', 'aria-label': 'Đóng', onclick: () => node.remove() }, [
      el('i', { class: 'ph ph-x', 'aria-hidden': 'true' }),
    ]),
  ]);
  host.append(node);
  if (ms) setTimeout(() => node.remove(), ms);
  return node;
}

/* ---------- Modal ---------- */
export function modal({ title, body, actions = [], onClose, size } = {}) {
  const dlg = document.getElementById('modal');
  if (!dlg) return null;
  clear(dlg);
  if (size) dlg.style.width = size;
  else dlg.style.removeProperty('width');

  const close = (reason) => {
    if (dlg.open) dlg.close(reason || '');
  };

  dlg.append(
    el('form', { method: 'dialog', class: 'modal-head' }, [
      el('h2', { id: 'modal-title', text: title ?? '' }),
      el('button', { class: 'btn btn-icon btn-ghost', value: 'close', 'aria-label': 'Đóng' }, [
        el('i', { class: 'ph ph-x', 'aria-hidden': 'true' }),
      ]),
    ]),
    el('div', { class: 'modal-body' }, [].concat(body ?? [])),
    actions.length
      ? el('div', { class: 'modal-foot' }, actions.map(a =>
          el('button', {
            class: `btn ${a.class || ''}`.trim(),
            type: 'button',
            onclick: () => { const r = a.onClick?.({ close }); if (r !== false && a.closes !== false) close(a.value); },
          }, [a.icon ? el('i', { class: `ph ${a.icon}`, 'aria-hidden': 'true' }) : null, a.label])
        ))
      : null,
  );

  dlg.onclose = () => { onClose?.(dlg.returnValue); dlg.onclose = null; };
  dlg.showModal();
  // Focus the first real control, not the close button.
  dlg.querySelector('.modal-body input, .modal-body select, .modal-body textarea, .modal-body button')?.focus();
  return { close, dialog: dlg };
}

export function confirm({
  title = 'Xác nhận',
  message,
  detail,
  confirmLabel = 'Đồng ý',
  cancelLabel = 'Hủy',
  danger = false,
  extra = null,   // phần tử thêm vào thân hộp, ví dụ một ô tích chọn
} = {}) {
  return new Promise(resolve => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    modal({
      title,
      body: [
        el('p', { text: message, style: 'font-size:15px' }),
        detail ? el('p', { class: 'muted small', text: detail }) : null,
        extra,
      ],
      actions: [
        { label: cancelLabel, class: 'btn-ghost', onClick: () => finish(false) },
        { label: confirmLabel, class: danger ? 'btn-danger' : 'btn-primary', onClick: () => finish(true) },
      ],
      onClose: () => finish(false),
    });
  });
}

/** Text prompt that returns the value or null. */
export function prompt({ title, label, value = '', placeholder = '', hint, confirmLabel = 'Lưu', type = 'text' } = {}) {
  return new Promise(resolve => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const input = el('input', { class: 'input', type, value, placeholder });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); finish(input.value.trim()); ctl?.close(); }
    });
    const ctl = modal({
      title,
      body: [
        el('div', { class: 'field' }, [
          label ? el('label', { text: label }) : null,
          input,
          hint ? el('span', { class: 'hint', text: hint }) : null,
        ]),
      ],
      actions: [
        { label: 'Hủy', class: 'btn-ghost', onClick: () => finish(null) },
        { label: confirmLabel, class: 'btn-primary', onClick: () => finish(input.value.trim()) },
      ],
      onClose: () => finish(null),
    });
  });
}

/* ---------- Blocks ---------- */
export function empty({ icon = 'ph-tray', title, text, action } = {}) {
  return el('div', { class: 'empty' }, [
    el('i', { class: `ph ${icon}`, 'aria-hidden': 'true' }),
    title ? el('strong', { text: title }) : null,
    text ? el('p', { text }) : null,
    action ? el('button', {
      class: 'btn btn-primary', type: 'button', onclick: action.onClick,
    }, [action.icon ? el('i', { class: `ph ${action.icon}` }) : null, action.label]) : null,
  ]);
}

export function loading(rows = 3) {
  return el('div', { class: 'skeleton', 'aria-busy': 'true', 'aria-label': 'Đang tải' },
    Array.from({ length: rows }, () => el('div', { class: 'sk-row' })));
}

export function banner(text, { kind = 'warn', icon, action } = {}) {
  const glyph = icon || (kind === 'bad' ? 'ph-warning-octagon' : kind === 'info' ? 'ph-info' : 'ph-warning');
  return el('div', { class: `banner ${kind === 'warn' ? '' : kind}`.trim() }, [
    el('i', { class: `ph ${glyph}`, 'aria-hidden': 'true' }),
    el('div', {}, [
      el('span', { text }),
      action ? el('div', { style: 'margin-top:8px' }, [
        el('button', { class: 'btn btn-sm', type: 'button', onclick: action.onClick }, [action.label]),
      ]) : null,
    ]),
  ]);
}

export function panel({ title, actions = [], body, flush = false } = {}) {
  return el('section', { class: 'panel' }, [
    (title || actions.length) ? el('div', { class: 'panel-head' }, [
      title ? el('h2', { text: title }) : null,
      actions.length ? el('div', { class: 'row row-end' }, actions) : null,
    ]) : null,
    el('div', { class: `panel-body${flush ? ' flush' : ''}` }, [].concat(body ?? [])),
  ]);
}

export function field({ label, hint, error, control, id } = {}) {
  return el('div', { class: 'field' }, [
    label ? el('label', { text: label, for: id }) : null,
    control,
    error ? el('span', { class: 'err', text: error }) : null,
    hint && !error ? el('span', { class: 'hint', text: hint }) : null,
  ]);
}

export function pills(options, { value, onChange, multi = false } = {}) {
  const selected = new Set([].concat(value ?? []));
  const host = el('div', { class: 'pills', role: 'group' });
  for (const opt of options) {
    const btn = el('button', {
      class: 'pill', type: 'button',
      'aria-pressed': selected.has(opt.value) ? 'true' : 'false',
      onclick: () => {
        if (multi) {
          selected.has(opt.value) ? selected.delete(opt.value) : selected.add(opt.value);
        } else {
          selected.clear(); selected.add(opt.value);
        }
        for (const b of host.children) b.setAttribute('aria-pressed', selected.has(b.dataset.value) ? 'true' : 'false');
        onChange?.(multi ? [...selected] : [...selected][0]);
      },
      dataset: { value: opt.value },
    }, [opt.label, opt.count !== undefined ? ` (${opt.count})` : null]);
    host.append(btn);
  }
  return host;
}

export { el, clear };

/* ---------- Ảnh đại diện ---------- */

// Màu nền cho chữ cái đầu. Chọn theo tên nên cùng một người luôn ra một màu,
// kể cả trên máy khác. Đều là màu đậm, chữ trắng đặt lên đọc vẫn rõ.
const AVATAR_MAU = ['#0f6f66', '#2f6fb5', '#6b4a9e', '#9c5221', '#1a6b33', '#9c2a46', '#415a75'];

function chuCaiDau(ten) {
  const tu = String(ten || '').trim().split(/\s+/).filter(Boolean);
  if (!tu.length) return '?';
  // Tên Việt: chữ cuối là tên gọi, lấy nó trước cho dễ nhận ra.
  if (tu.length === 1) return tu[0][0].toUpperCase();
  return (tu[tu.length - 1][0] + tu[0][0]).toUpperCase();
}

function mauTheoTen(ten) {
  let h = 0;
  for (const c of String(ten || '')) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return AVATAR_MAU[h % AVATAR_MAU.length];
}

/**
 * Ảnh đại diện của một người.
 *
 *   avatar({ name: 'Chị Loan', picture: 'https://...' }, { size: 28 })
 *
 * Có ảnh Google thì hiện ảnh; ảnh hỏng hoặc không có thì về chữ cái đầu.
 * `referrerpolicy` để Google không nhận được địa chỉ trang nội bộ.
 */
export function avatar(user, { size = 28, title = '' } = {}) {
  const ten = user?.name || user?.by || user?.username || '';
  const host = el('span', {
    class: 'avatar',
    style: `--av-size:${size}px;--av-bg:${mauTheoTen(ten)}`,
    title: title || ten,
    'aria-hidden': 'true',
  }, [el('span', { class: 'avatar-chu', text: chuCaiDau(ten) })]);

  const src = user?.picture;
  if (src) {
    const img = el('img', {
      class: 'avatar-anh', src, alt: '', loading: 'lazy',
      referrerpolicy: 'no-referrer', decoding: 'async',
    });
    img.addEventListener('error', () => img.remove());
    host.append(img);
  }
  return host;
}

/** Ảnh đại diện kèm tên, dùng trong danh sách. */
export function avatarName(user, { size = 24, sub = '' } = {}) {
  return el('span', { class: 'avatar-row' }, [
    avatar(user, { size }),
    el('span', { class: 'avatar-text' }, [
      el('span', { class: 'avatar-ten', text: user?.name || user?.by || '—' }),
      sub ? el('span', { class: 'avatar-sub', text: sub }) : null,
    ]),
  ]);
}
