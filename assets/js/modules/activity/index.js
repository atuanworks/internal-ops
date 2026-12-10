// Màn hình Nhật ký: ai làm gì, lúc nào.
// Chỉ đọc. Không có nút sửa hay xóa.

import { el, clear, fmt, fmtDateTime, fold, debounce } from '../../core/util.js';
import { empty, panel, pills, avatar } from '../../core/ui.js';
import * as nk from '../../domain/activity.js';
import * as st from '../../domain/stocktake.js';
import * as people from '../../core/people.js';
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

  const statsHost = el('div', {});
  const pillsHost = el('div', {});
  const listHost = el('div', {});

  const oTim = el('input', {
    class: 'input', type: 'search',
    placeholder: 'Tìm theo mã, nội dung hoặc tên người...',
    'aria-label': 'Tìm trong nhật ký',
  });
  const onType = debounce(() => { timKiem = oTim.value.trim(); paintList(); }, 140);
  oTim.addEventListener('input', onType);

  const locNguoi = el('select', {
    class: 'input',
    'aria-label': 'Lọc theo người thao tác',
    onchange: (e) => { locAi = e.target.value; paintList(); },
  });

  view.append(
    el('div', { class: 'stack' }, [
      statsHost,
      panel({
        title: 'Lọc nhật ký',
        body: el('div', { class: 'stack' }, [
          pillsHost,
          el('div', { class: 'filter-row' }, [
            el('div', { class: 'search-wrap', style: 'flex:1 1 240px' }, [
              el('i', { class: 'ph ph-magnifying-glass' }),
              oTim,
            ]),
            locNguoi,
          ]),
        ]),
      }),
      listHost,
    ]),
  );

  function demNhom(id) {
    return nk.ganDay({ limit: 5000, viec: id }).length;
  }

  function paintControls() {
    const nguoi = nk.nhungAi();
    const homNay = new Date().toISOString().slice(0, 10);
    const soHomNay = nk.ganDay({ limit: 5000, tuNgay: homNay }).length;

    clear(statsHost);
    statsHost.append(el('div', { class: 'metrics' }, [
      metric('Việc đã ghi', fmt(nk.log.size), 'từ lúc bắt đầu'),
      metric('Hôm nay', fmt(soHomNay), 'thao tác trong ngày'),
      metric('Người tham gia', fmt(nguoi.length), nguoi[0] ? `nhiều nhất: ${nguoi[0].ten}` : 'chưa có ai'),
    ]));

    clear(pillsHost);
    pillsHost.append(pills(
      NHOM.map(g => ({ value: g.id, label: g.nhan, count: demNhom(g.id) })),
      { value: locViec, onChange: (v) => { locViec = v ?? ''; paintList(); } },
    ));

    clear(locNguoi);
    locNguoi.append(
      el('option', { value: '', text: 'Mọi người' }),
      ...nguoi.map(p => el('option', {
        value: p.id || p.ten,
        text: `${p.ten} (${p.lan})`,
        selected: (p.id || p.ten) === locAi ? '' : null,
      })),
    );
  }

  function paintList() {
    clear(listHost);
    const rows = nk.ganDay({ limit: 400, viec: locViec, byId: locAi })
      .filter(r => {
        if (!timKiem) return true;
        const q = fold(timKiem);
        return fold(`${r.code} ${r.detail} ${r.by}`).includes(q);
      });

    if (!rows.length) {
      listHost.append(empty({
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

    listHost.append(panel({
      title: `Việc đã làm (${fmt(rows.length)})`,
      body: list,
    }));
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
        (r.detail && r.detail !== ten) ? el('div', { class: 'tl-detail', text: r.detail }) : null,
        (r.truoc || r.sau) ? el('div', { class: 'tl-change' }, [
          r.truoc ? el('span', { class: 'tl-before', text: r.truoc }) : null,
          r.truoc && r.sau ? el('i', { class: 'ph ph-arrow-right' }) : null,
          r.sau ? el('span', { class: 'tl-after', text: r.sau }) : null,
        ]) : null,
      ]),
      el('div', { class: 'tl-who' }, [
        el('span', { class: 'tl-person' }, [
          avatar(people.de(r.byId, r.by), { size: 20 }),
          el('span', { text: r.by || '—' }),
        ]),
        el('span', { class: 'tl-time', text: fmtDateTime(r.at) }),
      ]),
    ]);
  }

  function paintAll() { paintControls(); paintList(); }

  paintAll();
  const off = on('store:changed', paintAll);
  return () => { off(); onType.cancel?.(); };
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
  perm: 'nhatky',   // quyền chỉnh ở mục Người dùng › Phân quyền
  badge: () => null,
  mount,
};

export default MODULE;
