// Settings dialog: organized into clear tabs (Chung, Đồng bộ, Dữ liệu).

import { el, fmt, fmtDateTime, download, n } from './util.js';
import { modal, field, toast, confirm } from './ui.js';
import * as config from './config.js';
import * as db from './db.js';
import { syncNow, sync, collections } from './store.js';
import { api } from './api.js';

export function openSettings() {
  const cfg = config.all();

  const nameIn   = el('input', { class: 'input', value: cfg.userName, placeholder: 'Ví dụ: Chị Loan' });
  const orgIn    = el('input', { class: 'input', value: cfg.orgName, placeholder: 'Tên công ty hoặc cửa hàng' });
  const branchIn = el('input', { class: 'input', value: cfg.branch, placeholder: 'Ví dụ: 451 NTT' });
  const apiIn    = el('input', { class: 'input', value: cfg.apiBase, placeholder: 'https://ten-api.vercel.app', spellcheck: 'false' });
  const wsIn     = el('input', { class: 'input', value: cfg.workspace, placeholder: 'Ví dụ: 451ntt', spellcheck: 'false' });
  const keyIn    = el('input', { class: 'input', value: cfg.workspaceKey, placeholder: 'Chỉ dùng khi chưa có tài khoản', spellcheck: 'false' });
  const gidIn    = el('input', { class: 'input', value: cfg.googleClientId, placeholder: '...apps.googleusercontent.com', spellcheck: 'false' });
  const daysIn   = el('input', { class: 'input input-num', type: 'number', inputmode: 'numeric', value: String(cfg.expireDays), style: 'max-width:110px' });
  const autoIn   = el('input', { type: 'checkbox', checked: cfg.autoSync });

  const testOut = el('div', { class: 'small muted', text: '' });

  const testBtn = el('button', { class: 'btn', type: 'button', onclick: async () => {
    config.set({
      apiBase: apiIn.value.trim(), workspace: wsIn.value.trim(), workspaceKey: keyIn.value.trim(),
    });
    testOut.textContent = 'Đang thử kết nối...';
    try {
      const res = await api.health();
      testOut.textContent = `Kết nối được. Máy chủ: ${res?.db === 'ok' ? 'đã nối MongoDB' : 'chưa nối được MongoDB'}.`;
      try {
        await syncNow();
        toast('Đồng bộ xong', { kind: 'ok' });
      } catch (err) { toast(err.message, { kind: 'bad', ms: 6000 }); }
    } catch (err) {
      testOut.textContent = `Lỗi: ${err.message}`;
    }
  } }, [el('i', { class: 'ph ph-plugs-connected' }), 'Thử kết nối']);

  const counts = collections().map(c => `${c.name}: ${fmt(c.size)}`).join(' · ') || 'chưa có dữ liệu';

  const paneGeneral = el('div', { class: 'stack' }, [
    field({ label: 'Tên người kiểm', control: nameIn, hint: 'Tên này được ghi vào từng lần nhập (khi chưa đăng nhập tài khoản) để biết ai đếm mã nào.' }),
    el('div', { class: 'grid-2' }, [
      field({ label: 'Tên đơn vị', control: orgIn }),
      field({ label: 'Chi nhánh', control: branchIn }),
    ]),
  ]);

  const paneSync = el('div', { class: 'stack', hidden: true }, [
    el('p', { class: 'small muted', style: 'margin:0', text: 'Điền địa chỉ máy chủ và mã nhóm để nhiều thiết bị dùng chung số liệu. Bỏ trống nếu chỉ dùng trên máy này.' }),
    field({ label: 'Địa chỉ máy chủ', control: apiIn, hint: 'Ví dụ: https://quanly-api.vercel.app' }),
    el('div', { class: 'grid-2' }, [
      field({ label: 'Mã nhóm', control: wsIn, hint: 'Cùng mã nhóm thì thấy chung dữ liệu.' }),
      field({ label: 'Khóa bí mật (dự phòng)', control: keyIn, hint: 'Chỉ dùng khi máy chủ bật ALLOW_KEY_AUTH.' }),
    ]),
    field({ label: 'Google Client ID', control: gidIn, hint: 'Thường web tự lấy từ máy chủ. Chỉ điền khi cần thử riêng trên máy.' }),
    el('div', { class: 'row' }, [
      testBtn,
      el('label', { class: 'row', style: 'gap:7px;font-size:14px;cursor:pointer' }, [autoIn, 'Tự đồng bộ']),
    ]),
    testOut,
    el('p', { class: 'small muted', text: sync.lastAt ? `Đồng bộ gần nhất: ${fmtDateTime(sync.lastAt)}` : 'Chưa đồng bộ lần nào.' }),
  ]);

  const paneData = el('div', { class: 'stack', hidden: true }, [
    el('p', { class: 'small muted', style: 'margin:0', text: `Dữ liệu hiện có: ${counts} (khoảng ${Math.round(db.usage() / 1024)} KB).` }),
    field({
      label: 'Tự xóa số liệu kiểm kê sau (ngày)', control: daysIn,
      hint: 'Đặt 0 nếu không muốn tự xóa. Danh mục hàng hóa luôn được giữ lại.',
    }),
    el('div', { class: 'row' }, [
      el('button', { class: 'btn', type: 'button', onclick: backup },
        [el('i', { class: 'ph ph-download-simple' }), 'Tải bản sao lưu']),
      el('button', { class: 'btn', type: 'button', onclick: restore },
        [el('i', { class: 'ph ph-upload-simple' }), 'Khôi phục từ file']),
      el('button', { class: 'btn btn-danger', type: 'button', onclick: wipe },
        [el('i', { class: 'ph ph-trash' }), 'Xóa hết dữ liệu máy này']),
    ]),
  ]);

  const tabs = [
    { id: 'general', label: 'Thông tin chung', icon: 'ph-user', pane: paneGeneral },
    { id: 'sync',    label: 'Đồng bộ nhóm',   icon: 'ph-cloud', pane: paneSync },
    { id: 'data',    label: 'Sao lưu & Dữ liệu', icon: 'ph-database', pane: paneData },
  ];

  const tabBar = el('div', { class: 'seg-tabs', role: 'tablist', style: 'width:100%;display:grid;grid-template-columns:repeat(3,1fr)' });
  const tabBtns = tabs.map((t, idx) => {
    const btn = el('button', {
      class: 'seg-tab', type: 'button', role: 'tab',
      'aria-selected': idx === 0 ? 'true' : 'false',
      style: 'justify-content:center',
      onclick: () => {
        tabs.forEach((x, j) => {
          x.pane.hidden = j !== idx;
          tabBtns[j].setAttribute('aria-selected', j === idx ? 'true' : 'false');
        });
      },
    }, [el('i', { class: `ph ${t.icon}` }), t.label]);
    tabBar.append(btn);
    return btn;
  });

  modal({
    title: 'Cài đặt',
    size: 'min(620px, calc(100vw - 24px))',
    body: [tabBar, paneGeneral, paneSync, paneData],
    actions: [
      { label: 'Đóng', class: 'btn-ghost' },
      {
        label: 'Lưu cài đặt', class: 'btn-primary',
        onClick: () => {
          config.set({
            userName: nameIn.value.trim(),
            orgName: orgIn.value.trim() || 'Quản lý nội bộ',
            branch: branchIn.value.trim(),
            apiBase: apiIn.value.trim(),
            offline: !apiIn.value.trim(),
            workspace: wsIn.value.trim(),
            workspaceKey: keyIn.value.trim(),
            googleClientId: gidIn.value.trim(),
            expireDays: Math.max(0, n(daysIn.value, 0)),
            autoSync: autoIn.checked,
          });
          toast('Đã lưu cài đặt', { kind: 'ok' });
        },
      },
    ],
  });
}

function backup() {
  const payload = { app: 'quanly-noibo', version: 1, at: new Date().toISOString(), data: db.dump() };
  download(
    `sao-luu-quanly-${new Date().toISOString().slice(0, 10)}.json`,
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
  );
  toast('Đã tải bản sao lưu', { kind: 'ok' });
}

function restore() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json' });
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      if (payload?.app !== 'quanly-noibo' || !payload.data) throw new Error('File sao lưu không đúng định dạng');
      const ok = await confirm({
        title: 'Khôi phục dữ liệu',
        message: `Khôi phục bản sao lưu lúc ${fmtDateTime(payload.at)}?`,
        detail: 'Dữ liệu đang có trên máy này sẽ bị thay bằng dữ liệu trong file.',
        confirmLabel: 'Khôi phục', danger: true,
      });
      if (!ok) return;
      db.restore(payload.data);
      location.reload();
    } catch (err) {
      toast(err.message || 'Không đọc được file', { kind: 'bad', ms: 6000 });
    }
  };
  input.click();
}

async function wipe() {
  const ok = await confirm({
    title: 'Xóa hết dữ liệu trên máy này',
    message: 'Xóa toàn bộ danh mục, số đã kiểm và cài đặt trên máy này?',
    detail: 'Không thể hoàn lại. Nếu đang dùng chung nhiều người thì dữ liệu trên máy chủ vẫn còn và sẽ tải lại khi bạn nhập lại mã nhóm. Nên tải bản sao lưu trước.',
    confirmLabel: 'Xóa hết', danger: true,
  });
  if (!ok) return;
  db.wipe();
  location.reload();
}
