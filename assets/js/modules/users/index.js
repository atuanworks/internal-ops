// Người dùng: xem, đổi quyền, khóa, tạo tài khoản. Chỉ quản lý và quản trị.

import { el, clear, fmt, fmtDateTime } from '../../core/util.js';
import { panel, empty, loading, toast, confirm, modal, field, banner, avatar } from '../../core/ui.js';
import * as auth from '../../core/auth.js';
import * as config from '../../core/config.js';
import * as chiNhanh from '../../domain/branches.js';
import { allApps } from '../../core/registry.js';
import { on } from '../../core/bus.js';
import * as perms from '../../core/perms.js';

const SCREEN = {
  id: 'nguoidung',
  title: 'Người dùng',
  short: 'Người dùng',
  icon: 'ph-users-three',
  roles: ['admin', 'manager'],
  perm: 'nguoidung',   // quyền chỉnh ở mục Người dùng › Phân quyền
  mount,
};

function mount({ view }) {
  const host = el('div', {});
  const statsHost = el('div', {});
  const branchHost = el('div', {});
  const permsHost = el('div', {});
  const pendingHost = el('div', {});
  let lastUsers = [];

  view.append(el('div', { class: 'stack' }, [
    !config.get('apiBase')
      ? banner('Đang chạy chế độ một mình trên máy này, nên chưa có tài khoản nào. Cấu hình máy chủ trong Cài đặt để dùng chung và phân quyền.', { kind: 'info' })
      : null,
    pendingHost,
    statsHost,
    auth.can('admin') ? branchHost : null,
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
    permsHost,
  ]));

  /* ---------- Phân quyền: mỗi việc thì vai trò nào được làm ---------- */
  function paintPerms() {
    clear(permsHost);
    const laAdmin = auth.can('admin');
    const cur = perms.current();
    const MUC = [
      { value: 'staff',   label: 'Nhân viên trở lên' },
      { value: 'manager', label: 'Quản lý trở lên' },
      { value: 'admin',   label: 'Chỉ quản trị' },
    ];
    const ai = (lv) => ({ staff: ['staff', 'manager', 'admin'], manager: ['manager', 'admin'], admin: ['admin'] }[lv] || []);

    const nhom = [...new Set(perms.PERMS.map(p => p.nhom))];
    const rows = [];
    for (const g of nhom) {
      rows.push(el('tr', { class: 'perm-group' }, [el('td', { colspan: '5', text: g })]));
      for (const p of perms.PERMS.filter(x => x.nhom === g)) {
        const lv = cur[p.id];
        const ctl = laAdmin
          ? el('select', {
              class: 'input perm-select', 'aria-label': `Ai được: ${p.label}`,
              onchange: async (e) => {
                const next = { ...perms.current(), [p.id]: e.target.value };
                e.target.disabled = true;
                try {
                  await perms.save(next);
                  toast(`${p.label}: ${MUC.find(m => m.value === e.target.value)?.label}`, { kind: 'ok', ms: 1800 });
                } catch (err) {
                  toast(err.message || 'Không lưu được phân quyền', { kind: 'bad' });
                }
                paintPerms();
              },
            }, MUC.map(m => {
              const o = el('option', { value: m.value, text: m.label });
              if (m.value === lv) o.selected = true;
              return o;
            }))
          : el('span', { class: 'small', text: MUC.find(m => m.value === lv)?.label || lv });
        rows.push(el('tr', {}, [
          el('td', {}, [
            el('div', { class: 'cell-title', text: p.label }),
            el('div', { class: 'cell-sub', text: p.help + (lv !== p.def ? ` · Mặc định: ${MUC.find(m => m.value === p.def)?.label}` : '') }),
          ]),
          ...['staff', 'manager', 'admin'].map(role => el('td', { class: 'perm-dot' }, [
            ai(lv).includes(role)
              ? el('i', { class: 'ph-bold ph-check', 'aria-label': 'được' })
              : el('i', { class: 'ph ph-minus', 'aria-label': 'không' }),
          ])),
          el('td', { class: 'perm-ctl' }, [ctl]),
        ]));
      }
    }

    permsHost.append(el('section', { class: 'panel' }, [
      el('div', { class: 'panel-head' }, [
        el('h2', { text: 'Phân quyền' }),
        el('span', { class: 'small muted', text: laAdmin ? 'Đổi là áp dụng ngay cho mọi máy, máy chủ cũng chặn theo.' : 'Chỉ quản trị đổi được.' }),
      ]),
      el('div', { class: 'panel-body flush' }, [
        el('div', { class: 'table-scroll' }, [
          el('table', { class: 'grid perm-table' }, [
            el('thead', {}, [el('tr', {}, [
              el('th', { text: 'Việc' }),
              el('th', { class: 'perm-dot', text: 'Nhân viên' }),
              el('th', { class: 'perm-dot', text: 'Quản lý' }),
              el('th', { class: 'perm-dot', text: 'Quản trị' }),
              el('th', { class: 'perm-ctl', text: 'Ai được làm' }),
            ])]),
            el('tbody', {}, rows),
          ]),
        ]),
        el('p', { class: 'small muted perm-foot', text: 'Việc riêng của quản trị, không đổi được: tạo và khóa tài khoản, đổi vai trò, tạo chi nhánh, xếp chi nhánh, phân quyền. Muốn tắt hẳn một chức năng với từng người thì dùng cột "Được dùng" ở bảng tài khoản phía trên.' }),
      ]),
    ]));
  }
  paintPerms();
  perms.load().then(paintPerms);

  let paintSeq = 0;
  async function paint() {
    // Nhiều lần vẽ có thể chạy chồng (thêm chi nhánh + đồng bộ về cùng lúc).
    // Chỉ lần mới nhất được vẽ, lần cũ tới sau thì bỏ.
    const seq = ++paintSeq;
    clear(host);
    clear(statsHost);
    if (!config.get('apiBase')) {
      host.append(empty({ icon: 'ph-user', title: 'Chưa dùng tài khoản', text: 'Chế độ một mình không cần đăng nhập.' }));
      return;
    }
    host.append(loading(3));
    try {
      const users = await auth.listUsers();
      if (seq !== paintSeq) return;
      lastUsers = users;
      clear(statsHost);
      paintPending(users);
      paintBranches();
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
      if (seq !== paintSeq) return;
      clear(host);
      host.append(banner(err.message || 'Không tải được danh sách', { kind: 'bad' }));
    }
  }

  /* ---------- Chờ duyệt: người tự vào bằng Google hoặc mã mời ---------- */
  function paintPending(users) {
    clear(pendingHost);
    const cho = users.filter(u => u.pending && u.active);
    if (!cho.length) return;
    const laAdmin = auth.can('admin');
    const dsChiNhanh = chiNhanh.list();

    const rows = cho.map(u => {
      const roleSel = el('select', { class: 'select', 'aria-label': `Vai trò của ${u.name}`, disabled: !laAdmin },
        auth.ROLES.map(r => el('option', { value: r, selected: r === 'staff', text: auth.ROLE_LABEL[r] })));
      const branchSel = el('select', { class: 'select', 'aria-label': `Chi nhánh của ${u.name}`, disabled: !laAdmin }, [
        el('option', { value: '', text: dsChiNhanh.length ? '— Chọn chi nhánh —' : 'Chưa có chi nhánh' }),
        ...dsChiNhanh.map(b => el('option', { value: b.code, text: b.name })),
      ]);
      // Quản trị xem được mọi chi nhánh, không cần chọn.
      const syncBranch = () => { branchSel.disabled = !laAdmin || roleSel.value === 'admin'; };
      roleSel.addEventListener('change', syncBranch);
      syncBranch();

      const okBtn = el('button', { class: 'btn btn-primary btn-sm', type: 'button', disabled: !laAdmin, onclick: async () => {
        if (roleSel.value !== 'admin' && dsChiNhanh.length && !branchSel.value) {
          toast('Chọn chi nhánh trước: nhân viên chỉ xem được chi nhánh của mình', { kind: 'bad' });
          branchSel.focus();
          return;
        }
        okBtn.disabled = true;
        try {
          await auth.approve(u.id, { role: roleSel.value, branch: roleSel.value === 'admin' ? '' : branchSel.value });
          toast(`Đã duyệt ${u.name}`, { kind: 'ok' });
          paint();
        } catch (err) {
          okBtn.disabled = false;
          toast(err.message || 'Không duyệt được', { kind: 'bad' });
        }
      } }, [el('i', { class: 'ph ph-check' }), 'Duyệt']);

      const noBtn = el('button', { class: 'btn btn-ghost btn-sm', type: 'button', disabled: !laAdmin, title: 'Khóa tài khoản này, người đó không vào được nữa', onclick: async () => {
        const ok = await confirm({ title: 'Từ chối', message: `Khóa tài khoản ${u.name}?`, detail: 'Người này sẽ không đăng nhập được. Mở khóa lại được ở bảng tài khoản.', confirmLabel: 'Khóa', danger: true });
        if (!ok) return;
        try { await auth.setActive(u.id, false); toast(`Đã khóa ${u.name}`); paint(); }
        catch (err) { toast(err.message || 'Không khóa được', { kind: 'bad' }); }
      } }, [el('i', { class: 'ph ph-x' }), 'Từ chối']);

      return el('div', { class: 'pending-row' }, [
        el('div', { class: 'who' }, [
          avatar(u, { size: 34 }),
          el('div', {}, [
            el('b', { text: u.name }),
            el('div', { class: 'small muted', text: `${u.email || u.username} · ${u.provider === 'google' ? 'Google' : 'Tự đăng ký'} · ${fmtDateTime(u.createdAt)}` }),
          ]),
        ]),
        roleSel, branchSel, okBtn, noBtn,
      ]);
    });

    pendingHost.append(el('section', { class: 'panel pending-panel' }, [
      el('div', { class: 'panel-head' }, [
        el('h2', {}, [el('i', { class: 'ph ph-hourglass-medium', style: 'margin-right:6px;color:var(--a-600)' }), `Chờ duyệt (${cho.length})`]),
        el('span', { class: 'small muted', text: laAdmin ? 'Chọn vai trò và chi nhánh rồi bấm Duyệt. Nhân viên chỉ xem được chi nhánh của mình.' : 'Chỉ quản trị duyệt được.' }),
      ]),
      el('div', { class: 'pending-list' }, rows),
    ]));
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

  /* ---------- Chi nhánh ---------- */

  function makeBranchSelect(u) {
    // Admin thấy mọi chi nhánh, không cần xếp.
    if (u.role === 'admin') {
      return el('span', { class: 'chip chip-none', title: 'Quản trị xem được mọi chi nhánh' }, [
        el('i', { class: 'ph ph-buildings' }), ' Mọi chi nhánh',
      ]);
    }
    const all = chiNhanh.list();
    const sel = el('select', {
      class: 'select', style: 'min-height:34px;max-width:190px',
      'aria-label': `Chi nhánh của ${u.name}`, disabled: !auth.can('admin'),
    }, [
      el('option', { value: '', text: 'Chưa xếp', selected: !u.branch ? '' : null }),
      ...all.map(b => el('option', { value: b.code, text: b.name, selected: b.code === u.branch ? '' : null })),
    ]);
    if (!u.branch) sel.classList.add('is-empty');
    sel.addEventListener('change', async () => {
      try {
        await auth.setBranch(u.id, sel.value);
        u.branch = sel.value;
        sel.classList.toggle('is-empty', !sel.value);
        toast(`${u.name}: ${chiNhanh.nameOf(sel.value)}`, { kind: 'ok' });
        paintBranches();
      } catch (err) { toast(err.message, { kind: 'bad', ms: 6000 }); sel.value = u.branch || ''; }
    });
    return sel;
  }

  /* ---------- Bật tắt chức năng ---------- */

  function appsButton(u) {
    const apps = allApps().filter(a => a.id !== 'hethong');
    if (u.role === 'admin') {
      return el('span', { class: 'chip chip-ok', title: 'Quản trị luôn dùng được mọi chức năng' }, ['Tất cả']);
    }
    const on = Array.isArray(u.apps) ? apps.filter(a => u.apps.includes(a.id)) : apps;
    const label = !on.length ? 'Đã tắt hết' : on.length === apps.length ? 'Tất cả' : on.map(a => a.title).join(', ');
    return el('button', {
      class: `btn btn-sm ${on.length ? '' : 'btn-danger-soft'}`, type: 'button',
      disabled: !auth.can('admin'),
      title: 'Chọn chức năng người này được dùng',
      onclick: () => editApps(u, apps),
    }, [el('i', { class: `ph ${on.length ? 'ph-squares-four' : 'ph-prohibit'}` }), el('span', { class: 'apps-label', text: label })]);
  }

  function editApps(u, apps) {
    const current = Array.isArray(u.apps) ? new Set(u.apps) : new Set(apps.map(a => a.id));
    const boxes = apps.map(a => {
      const cb = el('input', { type: 'checkbox', checked: current.has(a.id) ? '' : null, value: a.id });
      return el('label', { class: 'app-toggle' }, [
        cb,
        el('i', { class: `ph ${a.icon || 'ph-squares-four'}`, style: `color:${a.accent || 'var(--a-600)'}` }),
        el('span', { class: 'app-toggle-text' }, [
          el('b', { text: a.title }),
          a.tagline ? el('span', { class: 'small muted', text: a.tagline }) : null,
        ]),
      ]);
    });
    modal({
      title: `Chức năng của ${u.name}`,
      body: [
        el('p', { class: 'small muted', style: 'margin-top:0', text: 'Bỏ chọn thì người này không thấy chức năng đó ở Trang chủ, và máy chủ cũng ngừng gửi dữ liệu của chức năng ấy cho họ.' }),
        el('div', { class: 'stack', style: 'gap:8px' }, boxes),
      ],
      actions: [
        { label: 'Hủy', class: 'btn-ghost' },
        { label: 'Lưu', class: 'btn-primary', onClick: async () => {
          const picked = boxes.map(b => b.querySelector('input')).filter(i => i.checked).map(i => i.value);
          try {
            await auth.setApps(u.id, picked);
            u.apps = picked;
            toast(picked.length ? `Đã cập nhật chức năng của ${u.name}` : `${u.name} không còn dùng chức năng nào`, { kind: 'ok' });
            paint();
          } catch (err) { toast(err.message, { kind: 'bad', ms: 6000 }); return false; }
        } },
      ],
    });
  }

  /* ---------- Quản lý chi nhánh ---------- */

  function paintBranches() {
    clear(branchHost);
    if (!auth.can('admin') || !config.get('apiBase')) return;
    const all = chiNhanh.list();
    const dem = (code) => lastUsers.filter(u => u.role !== 'admin' && u.branch === code).length;
    const chuaXep = lastUsers.filter(u => u.role !== 'admin' && !u.branch).length;

    const nameIn = el('input', { class: 'input', placeholder: 'Ví dụ: Chi nhánh Hậu Giang', maxlength: '60' });
    const add = () => {
      const name = nameIn.value.trim();
      if (!name) { nameIn.focus(); return; }
      if (all.some(b => b.name.toLowerCase() === name.toLowerCase())) { toast('Đã có chi nhánh tên này', { kind: 'bad' }); return; }
      const b = chiNhanh.add(name);
      toast(`Đã thêm ${b.name}`, { kind: 'ok' });
      paint();   // vẽ lại cả bảng để ô chọn chi nhánh của từng người có tên mới
    };
    nameIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });

    branchHost.append(el('section', { class: 'panel' }, [
      el('div', { class: 'panel-head' }, [
        el('h2', { text: `Chi nhánh (${all.length})` }),
        chuaXep ? el('span', { class: 'chip chip-low', text: `${chuaXep} người chưa xếp chi nhánh` }) : null,
      ]),
      el('div', { class: 'panel-body' }, [
        all.length ? el('div', { class: 'branch-grid' }, all.map(b => el('div', { class: 'branch-card' }, [
          el('i', { class: 'ph ph-storefront' }),
          el('div', { class: 'branch-card-text' }, [
            el('b', { text: b.name }),
            el('span', { class: 'small muted', text: `${dem(b.code)} người · mã ${b.code}` }),
          ]),
          el('button', { class: 'btn btn-icon btn-ghost btn-sm', type: 'button', title: 'Đổi tên', onclick: () => renameBranch(b) }, [el('i', { class: 'ph ph-pencil-simple' })]),
          el('button', { class: 'btn btn-icon btn-ghost btn-sm', type: 'button', title: 'Xóa chi nhánh', onclick: () => removeBranch(b, dem(b.code)) }, [el('i', { class: 'ph ph-trash' })]),
        ]))) : el('p', { class: 'small muted', style: 'margin:0 0 10px', text: 'Chưa có chi nhánh. Thêm chi nhánh rồi xếp nhân viên vào: mỗi người chỉ thấy danh sách và số kiểm của chi nhánh mình.' }),
        el('div', { class: 'row', style: 'gap:8px;margin-top:12px' }, [
          nameIn,
          el('button', { class: 'btn btn-primary', type: 'button', onclick: add }, [el('i', { class: 'ph ph-plus' }), 'Thêm chi nhánh']),
        ]),
      ]),
    ]));
  }

  function renameBranch(b) {
    const inp = el('input', { class: 'input', value: b.name, maxlength: '60' });
    modal({
      title: 'Đổi tên chi nhánh',
      body: [field({ label: 'Tên chi nhánh', control: inp, hint: `Mã ${b.code} giữ nguyên, nên số liệu và người đã xếp không bị ảnh hưởng.` })],
      actions: [
        { label: 'Hủy', class: 'btn-ghost' },
        { label: 'Lưu', class: 'btn-primary', onClick: () => {
          if (!inp.value.trim()) return false;
          chiNhanh.rename(b.code, inp.value);
          toast('Đã đổi tên', { kind: 'ok' });
          paint();
        } },
      ],
    });
  }

  async function removeBranch(b, soNguoi) {
    const ok = await confirm({
      title: 'Xóa chi nhánh',
      message: `Xóa "${b.name}" khỏi danh sách chi nhánh?`,
      detail: `${soNguoi ? `${soNguoi} người đang ở chi nhánh này sẽ thành "chưa xếp" và không thấy dữ liệu nữa cho tới khi được xếp lại. ` : ''}Danh sách hàng và số kiểm của chi nhánh vẫn còn trên máy chủ, thêm lại chi nhánh cùng mã là thấy lại.`,
      confirmLabel: 'Xóa', danger: true,
    });
    if (!ok) return;
    for (const u of lastUsers.filter(x => x.branch === b.code)) {
      try { await auth.setBranch(u.id, ''); } catch {}
    }
    chiNhanh.remove(b.code);
    toast('Đã xóa chi nhánh', { kind: 'ok' });
    paint();
  }

  function table(users) {
    const desktop = el('div', { class: 'table-scroll desktop-table' }, [
      el('table', { class: 'grid' }, [
        el('thead', {}, [el('tr', {}, [
          el('th', { text: 'Người dùng' }),
          el('th', { text: 'Quyền' }),
          el('th', { text: 'Chi nhánh' }),
          el('th', { text: 'Được dùng' }),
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
                el('span', { class: 'cell-sub', text: `${u.username || u.email} · ${u.provider === 'google' ? 'Google' : 'Mật khẩu'}` }),
              ]),
            ]),
          ]),
          el('td', {}, [makeRoleSelect(u)]),
          el('td', {}, [makeBranchSelect(u)]),
          el('td', {}, [appsButton(u)]),
          el('td', {}, [el('span', {
            class: `chip ${!u.active ? 'chip-low' : u.pending ? 'chip-none' : 'chip-ok'}`,
            text: !u.active ? 'Đã khóa' : u.pending ? 'Chờ duyệt' : 'Đang dùng',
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
          class: `chip ${!u.active ? 'chip-low' : u.pending ? 'chip-none' : 'chip-ok'}`,
          text: !u.active ? 'Đã khóa' : u.pending ? 'Chờ duyệt' : 'Đang dùng',
        }),
      ]),
      el('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, [makeBranchSelect(u), appsButton(u)]),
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
  // Chi nhánh đổi ở máy khác: vẽ lại cả bảng, vì ô chọn của từng người cũng đổi.
  const off = on('store:changed', (e) => { if (e?.collection === 'branches' && e.ids?.length) paint(); });
  const offPerms = on('perms:changed', () => paintPerms());
  return () => { off(); offPerms(); };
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
  const branchSel = el('select', { class: 'select' }, [
    el('option', { value: '', text: 'Chưa xếp' }),
    ...chiNhanh.list().map((b, i) => el('option', { value: b.code, text: b.name, selected: b.code === chiNhanh.current() ? '' : null })),
  ]);

  modal({
    title: 'Thêm tài khoản',
    body: [
      field({ label: 'Tên đăng nhập', control: userIn, hint: 'Chữ thường, số, dấu chấm hoặc gạch. Từ 3 ký tự.' }),
      field({ label: 'Họ tên', control: nameIn }),
      field({ label: 'Email', control: mailIn, hint: 'Điền email Google của người đó thì họ bấm nút Google là vào thẳng tài khoản này, khỏi cần mật khẩu.' }),
      field({ label: 'Mật khẩu tạm', control: passIn, hint: 'Báo người dùng đổi lại sau khi vào được.' }),
      field({ label: 'Quyền', control: roleSel }),
      field({ label: 'Chi nhánh', control: branchSel, hint: 'Người này chỉ thấy danh sách và số kiểm của chi nhánh này. Quản trị thì thấy mọi chi nhánh.' }),
    ],
    actions: [
      { label: 'Hủy', class: 'btn-ghost' },
      { label: 'Tạo', class: 'btn-primary', onClick: async () => {
        try {
          await auth.createUser({
            username: userIn.value.trim().toLowerCase(), name: nameIn.value.trim(),
            email: mailIn.value.trim().toLowerCase(),
            password: passIn.value, role: roleSel.value,
            branch: branchSel.value,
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
