// Người dùng: xem, đổi quyền, khóa, tạo tài khoản. Chỉ quản lý và quản trị.

import { el, clear, fmt, fmtDateTime } from '../../core/util.js';
import { panel, empty, loading, toast, confirm, modal, field, banner, avatar } from '../../core/ui.js';
import * as auth from '../../core/auth.js';
import * as config from '../../core/config.js';

const SCREEN = {
  id: 'nguoidung',
  title: 'Người dùng',
  short: 'Người dùng',
  icon: 'ph-users-three',
  roles: ['admin', 'manager'],
  mount,
};

function mount({ view }) {
  const host = el('div', {});
  const statsHost = el('div', {});

  view.append(el('div', { class: 'stack' }, [
    !config.get('apiBase')
      ? banner('Đang chạy chế độ một mình trên máy này, nên chưa có tài khoản nào. Cấu hình máy chủ trong Cài đặt để dùng chung và phân quyền.', { kind: 'info' })
      : null,
    statsHost,
    el('section', { class: 'panel' }, [
      el('div', { class: 'panel-head' }, [
        el('h2', { text: 'Tài khoản trong nhóm' }),
        auth.can('admin') ? el('div', { class: 'row row-end' }, [
          el('button', { class: 'btn btn-primary', type: 'button', onclick: () => createUser(paint) },
            [el('i', { class: 'ph ph-user-plus' }), 'Thêm tài khoản']),
        ]) : null,
      ]),
      el('div', { class: 'panel-body flush' }, [host]),
    ]),
    panel({
      title: 'Phân quyền theo vai trò',
      body: el('div', { class: 'grid-3' }, auth.ROLES.map(role => el('div', { class: 'kpi-mini' }, [
        el('div', { class: 'cell-title', text: auth.ROLE_LABEL[role] }),
        el('div', { class: 'small muted', style: 'margin-top:4px', text: auth.ROLE_HELP[role] }),
      ]))),
    }),
  ]));

  async function paint() {
    clear(host);
    clear(statsHost);
    if (!config.get('apiBase')) {
      host.append(empty({ icon: 'ph-user', title: 'Chưa dùng tài khoản', text: 'Chế độ một mình không cần đăng nhập.' }));
      return;
    }
    host.append(loading(3));
    try {
      const users = await auth.listUsers();
      clear(host);
      if (!users.length) { host.append(empty({ icon: 'ph-users', title: 'Chưa có tài khoản nào' })); return; }
      const activeCount = users.filter(u => u.active).length;
      statsHost.append(el('div', { class: 'metrics' }, [
        metricTile('Tổng tài khoản', fmt(users.length)),
        metricTile('Đang hoạt động', fmt(activeCount), 'ok'),
        metricTile('Đã khóa', fmt(users.length - activeCount), users.length - activeCount ? 'low' : ''),
      ]));
      host.append(table(users));
    } catch (err) {
      clear(host);
      host.append(banner(err.message || 'Không tải được danh sách', { kind: 'bad' }));
    }
  }

  function makeRoleSelect(u) {
    const me = auth.user();
    const roleSel = el('select', { class: 'select', style: 'min-height:34px;max-width:190px',
      'aria-label': `Quyền của ${u.name}`, disabled: !auth.can('admin') },
      auth.ROLES.map(r => el('option', { value: r, selected: u.role === r, text: auth.ROLE_LABEL[r] })));
    roleSel.addEventListener('change', async () => {
      try {
        await auth.setRole(u.id, roleSel.value);
        toast(`${u.name}: ${auth.ROLE_LABEL[roleSel.value]}`, { kind: 'ok' });
        if (u.id === me?.id) await auth.refresh();
      } catch (err) { toast(err.message, { kind: 'bad', ms: 6000 }); roleSel.value = u.role; }
    });
    return roleSel;
  }

  function table(users) {
    const desktop = el('div', { class: 'table-scroll desktop-table' }, [
      el('table', { class: 'grid' }, [
        el('thead', {}, [el('tr', {}, [
          el('th', { text: 'Người dùng' }),
          el('th', { text: 'Đăng nhập bằng' }),
          el('th', { text: 'Quyền' }),
          el('th', { text: 'Trạng thái' }),
          el('th', { text: 'Lần vào gần nhất' }),
          el('th', { text: '' }),
        ])]),
        el('tbody', {}, users.map(u => el('tr', {}, [
          el('td', {}, [
            el('div', { class: 'avatar-row' }, [
              avatar(u, { size: 32 }),
              el('div', { class: 'avatar-text' }, [
                el('span', { class: 'cell-title', text: u.name || u.username }),
                el('span', { class: 'cell-sub', text: u.username || u.email }),
              ]),
            ]),
          ]),
          el('td', { class: 'small' }, [u.provider === 'google' ? 'Google' : 'Mật khẩu']),
          el('td', {}, [makeRoleSelect(u)]),
          el('td', {}, [el('span', {
            class: `chip ${u.active ? 'chip-ok' : 'chip-low'}`,
            text: u.active ? 'Đang dùng' : 'Đã khóa',
          })]),
          el('td', { class: 'small muted', text: u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Chưa vào lần nào' }),
          el('td', { class: 'nowrap' }, auth.can('admin') ? [
            el('button', { class: 'btn btn-sm btn-ghost', type: 'button', title: 'Đặt lại mật khẩu',
              onclick: () => resetPass(u, paint) }, [el('i', { class: 'ph ph-key' })]),
            el('button', { class: 'btn btn-sm btn-ghost', type: 'button',
              title: u.active ? 'Khóa tài khoản' : 'Mở khóa',
              onclick: () => toggleActive(u, paint) },
              [el('i', { class: `ph ${u.active ? 'ph-lock' : 'ph-lock-open'}` })]),
          ] : []),
        ]))),
      ]),
    ]);

    const mobile = el('div', { class: 'mobile-list' }, users.map(u => el('div', { class: 'm-row' }, [
      el('div', { class: 'm-row-top' }, [
        el('div', { class: 'avatar-row', style: 'flex:1;min-width:0' }, [
          avatar(u, { size: 34 }),
          el('div', { class: 'avatar-text' }, [
            el('span', { class: 'cell-title', text: u.name || u.username }),
            el('span', { class: 'cell-sub', text: `${u.username || u.email} · ${u.provider === 'google' ? 'Google' : 'Mật khẩu'}` }),
          ]),
        ]),
        el('span', {
          class: `chip ${u.active ? 'chip-ok' : 'chip-low'}`,
          text: u.active ? 'Đang dùng' : 'Đã khóa',
        }),
      ]),
      el('div', { class: 'row', style: 'justify-content:space-between' }, [
        makeRoleSelect(u),
        auth.can('admin') ? el('div', { class: 'nowrap' }, [
          el('button', { class: 'btn btn-sm btn-ghost', type: 'button', title: 'Đặt lại mật khẩu', onclick: () => resetPass(u, paint) }, [el('i', { class: 'ph ph-key' })]),
          el('button', { class: 'btn btn-sm btn-ghost', type: 'button', title: u.active ? 'Khóa tài khoản' : 'Mở khóa', onclick: () => toggleActive(u, paint) }, [el('i', { class: `ph ${u.active ? 'ph-lock' : 'ph-lock-open'}` })]),
        ]) : null,
      ]),
    ])));

    return el('div', {}, [desktop, mobile]);
  }

  paint();
  return () => {};
}

function metricTile(label, value, tone = '') {
  return el('div', { class: 'metric' }, [
    el('div', { class: 'metric-label', text: label }),
    el('div', { class: `metric-value${tone ? ' ' + tone : ''}`, text: value }),
  ]);
}

function createUser(done) {
  const userIn = el('input', { class: 'input', placeholder: 'tenban', spellcheck: 'false', autocapitalize: 'off' });
  const nameIn = el('input', { class: 'input', placeholder: 'Họ tên hiển thị' });
  const mailIn = el('input', { class: 'input', type: 'email', placeholder: 'ten@congty.com', spellcheck: 'false' });
  const passIn = el('input', { class: 'input', type: 'password', placeholder: 'Mật khẩu tạm', autocomplete: 'new-password' });
  const roleSel = el('select', { class: 'select' },
    auth.ROLES.map(r => el('option', { value: r, selected: r === 'staff', text: auth.ROLE_LABEL[r] })));

  modal({
    title: 'Thêm tài khoản',
    body: [
      field({ label: 'Tên đăng nhập', control: userIn, hint: 'Chữ thường, số, dấu chấm hoặc gạch. Từ 3 ký tự.' }),
      field({ label: 'Họ tên', control: nameIn }),
      field({ label: 'Email', control: mailIn, hint: 'Điền email Google của người đó thì họ bấm nút Google là vào thẳng tài khoản này, khỏi cần mật khẩu.' }),
      field({ label: 'Mật khẩu tạm', control: passIn, hint: 'Báo người dùng đổi lại sau khi vào được.' }),
      field({ label: 'Quyền', control: roleSel }),
    ],
    actions: [
      { label: 'Hủy', class: 'btn-ghost' },
      { label: 'Tạo', class: 'btn-primary', onClick: async () => {
        try {
          await auth.createUser({
            username: userIn.value.trim().toLowerCase(), name: nameIn.value.trim(),
            email: mailIn.value.trim().toLowerCase(),
            password: passIn.value, role: roleSel.value,
          });
          toast('Đã tạo tài khoản', { kind: 'ok' });
          done();
        } catch (err) { toast(err.message, { kind: 'bad', ms: 6000 }); return false; }
      } },
    ],
  });
}

function resetPass(user, done) {
  const passIn = el('input', { class: 'input', type: 'password', placeholder: 'Mật khẩu mới', autocomplete: 'new-password' });
  modal({
    title: `Đặt lại mật khẩu cho ${user.name}`,
    body: [field({ label: 'Mật khẩu mới', control: passIn, hint: 'Từ 6 ký tự.' })],
    actions: [
      { label: 'Hủy', class: 'btn-ghost' },
      { label: 'Đặt lại', class: 'btn-primary', onClick: async () => {
        try {
          await auth.resetPassword(user.id, passIn.value);
          toast('Đã đặt lại mật khẩu', { kind: 'ok' });
          done();
        } catch (err) { toast(err.message, { kind: 'bad', ms: 6000 }); return false; }
      } },
    ],
  });
}

async function toggleActive(user, done) {
  const lock = user.active;
  const ok = await confirm({
    title: lock ? 'Khóa tài khoản' : 'Mở khóa tài khoản',
    message: `${lock ? 'Khóa' : 'Mở khóa'} tài khoản "${user.name}"?`,
    detail: lock ? 'Người này sẽ không đăng nhập được nữa. Số liệu đã nhập vẫn giữ nguyên.' : undefined,
    confirmLabel: lock ? 'Khóa' : 'Mở khóa',
    danger: lock,
  });
  if (!ok) return;
  try {
    await auth.setActive(user.id, !lock);
    toast(lock ? 'Đã khóa' : 'Đã mở khóa', { kind: 'ok' });
    done();
  } catch (err) { toast(err.message, { kind: 'bad', ms: 6000 }); }
}

export default SCREEN;
