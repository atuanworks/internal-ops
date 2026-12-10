// Settings dialog: identity, shared mode, backup, retention.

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

  modal({
    title: 'Cài đặt',
    size: 'min(620px, calc(100vw - 24px))',
    body: [
      el('h3', { text: 'Người dùng' }),
      field({ label: 'Tên người kiểm', control: nameIn, hint: 'Tên này được ghi vào từng lần nhập, để biết ai đếm mã nào.' }),
      el('div', { class: 'grid-2' }, [
        field({ label: 'Tên đơn vị', control: orgIn }),
        field({ label: 'Chi nhánh', control: branchIn }),
      ]),

      el('hr', { class: 'divider' }),
      el('h3', { text: 'Dùng chung nhiều người' }),
      el('p', { class: 'small muted', text: 'Để nhiều người cùng thấy một số liệu thì cần cả ba ô dưới. Bỏ trống thì dữ liệu chỉ nằm trên máy này.' }),
      field({ label: 'Địa chỉ máy chủ', control: apiIn, hint: 'Địa chỉ API đã triển khai, ví dụ https://quanly-api.vercel.app' }),
      el('div', { class: 'grid-2' }, [
        field({ label: 'Mã nhóm', control: wsIn, hint: 'Cùng mã nhóm thì cùng dữ liệu.' }),
        field({ label: 'Khóa bí mật (dự phòng)', control: keyIn, hint: 'Chỉ dùng khi máy chủ bật ALLOW_KEY_AUTH. Có tài khoản rồi thì để trống.' }),
      ]),
      field({ label: 'Google Client ID', control: gidIn, hint: 'Thường không cần điền: web tự lấy từ máy chủ nếu đã đặt GOOGLE_CLIENT_ID. Điền ở đây khi muốn thử nhanh trên một máy.' }),
      el('div', { class: 'row' }, [
        testBtn,
        el('label', { class: 'row', style: 'gap:7px;font-size:14px' }, [autoIn, 'Tự đồng bộ']),
      ]),
      testOut,
      el('p', { class: 'small muted', text: sync.lastAt ? `Đồng bộ gần nhất: ${fmtDateTime(sync.lastAt)}` : 'Chưa đồng bộ lần nào.' }),

      el('hr', { class: 'divider' }),
      el('h3', { text: 'Dữ liệu trên máy này' }),
      el('p', { class: 'small muted', text: `${counts}. Dung lượng khoảng ${Math.round(db.usage() / 1024)} KB.` }),
      field({
        label: 'Tự xóa số liệu kiểm kê sau (ngày)', control: daysIn,
        hint: 'Đặt 0 nếu không muốn tự xóa. Danh mục hàng luôn được giữ.',
      }),
      el('div', { class: 'row' }, [
        el('button', { class: 'btn', type: 'button', onclick: backup },
          [el('i', { class: 'ph ph-download-simple' }), 'Tải bản sao lưu']),
        el('button', { class: 'btn', type: 'button', onclick: restore },
          [el('i', { class: 'ph ph-upload-simple' }), 'Khôi phục từ file']),
        el('button', { class: 'btn btn-danger', type: 'button', onclick: wipe },
          [el('i', { class: 'ph ph-trash' }), 'Xóa hết dữ liệu máy này']),
      ]),
    ],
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
