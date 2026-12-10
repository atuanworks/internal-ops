// Màn hình Nhật ký: ai làm gì, lúc nào.
//
// Chỉ đọc. Không có nút sửa hay xóa — nhật ký mà sửa được thì vô nghĩa.

import { el, clear, fmt, fmtDateTime, fold } from '../../core/util.js';
import { empty, panel, pills } from '../../core/ui.js';
import * as nk from '../../domain/activity.js';
import * as st from '../../domain/stocktake.js';
import { on } from '../../core/bus.js';

const NHOM = [
  { id: '',         nhan: 'Tất cả' },
  { id: 'kiem',     nhan: 'Nhập kiểm' },
  { id: 'danhmuc',  nhan: 'Danh mục' },
  { id: 'chot',     nhan: 'Chốt sổ' },
];

function mount({ view }) {
  let locViec = '';
  let locAi = '';
  let timKiem = '';

  const host = el('div', { class: 'stack' });
  view.append(host);

  function paint() {
    clear(host);

    const nguoi = nk.nhungAi();
    const rows = nk.ganDay({ limit: 400, viec: locViec, byId: locAi })
      .filter(r => {
        if (!timKiem) return true;
        const q = fold(timKiem);
        return fold(`${r.code} ${r.detail} ${r.by}`).includes(q);
      });

    // Tóm tắt trên cùng
    const homNay = new Date().toISOString().slice(0, 10);
    const soHomNay = nk.ganDay({ limit: 5000, tuNgay: homNay }).length;

    host.append(el('div', { class: 'metrics' }, [
      metric('Việc đã ghi', fmt(nk.log.size), 'từ lúc bắt đầu'),
      metric('Hôm nay', fmt(soHomNay), 'thao tác trong ngày'),
      metric('Người tham gia', fmt(nguoi.length), nguoi[0] ? `nhiều nhất: ${nguoi[0].ten}` : 'chưa có ai'),
    ]));

    // Bộ lọc
    const oTim = el('input', {
      class: 'input', type: 'search', value: timKiem,
      placeholder: 'Tìm theo mã, nội dung hoặc tên người',
      oninput: (e) => { timKiem = e.target.value; paint(); e.target.focus?.(); },
    });

    const locNguoi = el('select', {
      class: 'input',
      onchange: (e) => { locAi = e.target.value; paint(); },
    }, [
      el('option', { value: '', text: 'Mọi người' }),
      ...nguoi.map(p => el('option', {
        value: p.id || p.ten,
        text: `${p.ten} (${p.lan})`,
        selected: (p.id || p.ten) === locAi ? '' : null,
      })),
    ]);

    host.append(panel({
      title: 'Lọc nhật ký',
      body: el('div', { class: 'stack' }, [
        pills(
          NHOM.map(g => ({ value: g.id, label: g.nhan, count: demNhom(g.id) })),
          { value: locViec, onChange: (v) => { locViec = v ?? ''; paint(); } },
        ),
        el('div', { class: 'filter-row' }, [oTim, locNguoi]),
      ]),
    }));

    // Danh sách
    if (!rows.length) {
      host.append(empty({
        icon: 'ph-clock-counter-clockwise',
        title: nk.log.size ? 'Không có việc nào khớp bộ lọc' : 'Chưa có việc nào được ghi',
        text: nk.log.size
          ? 'Thử bỏ bớt điều kiện lọc.'
          : 'Mỗi lần nhập số, sửa danh mục hay chốt sổ đều được ghi lại ở đây.',
      }));
      return;
    }

    const list = el('div', { class: 'timeline' });
    let ngayTruoc = '';
    for (const r of rows) {
      const ngay = String(r.at).slice(0, 10);
      if (ngay !== ngayTruoc) {
        ngayTruoc = ngay;
        list.append(el('div', { class: 'timeline-day', text: nhanNgay(ngay) }));
      }
      list.append(dong(r));
    }

    host.append(panel({
      title: `Việc đã làm (${fmt(rows.length)})`,
      body: list,
    }));
  }

  function demNhom(id) {
    return nk.ganDay({ limit: 5000, viec: id }).length;
  }

  function dong(r) {
    const v = nk.VIEC[r.viec] || { nhan: r.viec, icon: 'ph-dot', mau: 'a' };
    const ten = r.code ? (st.itemByCode(r.code)?.name || '') : '';

    return el('div', { class: `tl-row tl-${v.mau}` }, [
      el('div', { class: 'tl-icon' }, [el('i', { class: `ph ${v.icon}` })]),
      el('div', { class: 'tl-body' }, [
        el('div', { class: 'tl-head' }, [
          el('b', { text: v.nhan }),
          r.code ? el('span', { class: 'tl-code', text: r.code }) : null,
          ten ? el('span', { class: 'tl-name', text: ten }) : null,
        ]),
        // Tên hàng đã hiện ở dòng trên rồi, khỏi lặp lại.
        (r.detail && r.detail !== ten) ? el('div', { class: 'tl-detail', text: r.detail }) : null,
        (r.truoc || r.sau) ? el('div', { class: 'tl-change' }, [
          r.truoc ? el('span', { class: 'tl-before', text: r.truoc }) : null,
          r.truoc && r.sau ? el('i', { class: 'ph ph-arrow-right' }) : null,
          r.sau ? el('span', { class: 'tl-after', text: r.sau }) : null,
        ]) : null,
      ]),
      el('div', { class: 'tl-who' }, [
        el('span', { class: 'tl-person', text: r.by || '—' }),
        el('span', { class: 'tl-time', text: fmtDateTime(r.at) }),
      ]),
    ]);
  }

  paint();
  const off = on('store:changed', paint);
  return () => off();
}

function metric(label, value, sub) {
  return el('div', { class: 'metric' }, [
    el('div', { class: 'metric-label', text: label }),
    el('div', { class: 'metric-value', text: value }),
    sub ? el('div', { class: 'metric-sub', text: sub }) : null,
  ]);
}

function nhanNgay(ngay) {
  const homNay = new Date().toISOString().slice(0, 10);
  const homQua = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  if (ngay === homNay) return 'Hôm nay';
  if (ngay === homQua) return 'Hôm qua';
  const [y, m, d] = ngay.split('-');
  return `${d}/${m}/${y}`;
}

const MODULE = {
  id: 'nhatky',
  title: 'Nhật ký',
  short: 'Nhật ký',
  icon: 'ph-clock-counter-clockwise',
  roles: ['admin', 'manager'],
  badge: () => null,
  mount,
};

export default MODULE;
