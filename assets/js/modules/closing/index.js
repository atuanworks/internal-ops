// Biên bản chốt: sổ sách / thực tế / hư hủy / thanh lý / mất / dư, chỗ ký, xuất Excel.

import { el, clear, fmt, fmtSigned, fmtDate, fmtDateTime, n, STATUS } from '../../core/util.js';
import { panel, empty, toast, pills, confirm } from '../../core/ui.js';
import * as excel from '../../core/excel.js';
import * as st from '../../domain/stocktake.js';
import { ghi } from '../../domain/activity.js';
import * as nk from '../../domain/activity.js';
import * as config from '../../core/config.js';
import { on } from '../../core/bus.js';
import { go } from '../../core/registry.js';

const FILTERS = [
  { value: 'all',   label: 'Tất cả' },
  { value: 'diff',  label: 'Có lệch' },
  { value: 'low',   label: 'Thiếu' },
  { value: 'over',  label: 'Thừa' },
  { value: 'none',  label: 'Chưa kiểm' },
  { value: 'dmg',   label: 'Có hư hủy' },
  { value: 'note',  label: 'Có ghi chú' },
];

const MODULE = {
  id: 'chot',
  title: 'Biên bản chốt',
  short: 'Chốt',
  icon: 'ph-seal-check',
  order: 30,
  inTabBar: true,
  mount,
};

function mount({ view }) {
  let filter = 'all';
  const tableHost = el('div', {});
  const headHost = el('div', { class: 'stack' });

  view.append(headHost, el('section', { class: 'panel' }, [
    el('div', { class: 'panel-head' }, [
      el('h2', { text: 'Bảng chốt theo mã' }),
      el('div', { class: 'row row-end no-print' }, [
        el('button', { class: 'btn btn-primary', type: 'button', onclick: exportWorkbook },
          [el('i', { class: 'ph ph-file-xls' }), 'Xuất Excel']),
        el('button', { class: 'btn', type: 'button', onclick: () => print() },
          [el('i', { class: 'ph ph-printer' }), 'In']),
      ]),
    ]),
    el('div', { class: 'panel-body no-print', style: 'padding-bottom:0' }, [
      pills(FILTERS, { value: filter, onChange: v => { filter = v; paintTable(); } }),
    ]),
    el('div', { class: 'panel-body flush' }, [tableHost]),
    signatureBlock(),
  ]));

  function rowsFiltered(rows) {
    switch (filter) {
      case 'diff': return rows.filter(r => r.counted > 0 && r.diff !== 0);
      case 'low':  return rows.filter(r => r.status === 'low');
      case 'over': return rows.filter(r => r.status === 'over' || r.status === 'adhoc');
      case 'none': return rows.filter(r => r.status === 'none');
      case 'dmg':  return rows.filter(r => r.damaged > 0);
      case 'note': return rows.filter(r => r.note);
      default:     return rows;
    }
  }

  function paintHead() {
    clear(headHost);
    const t = st.totals();
    headHost.append(
      el('div', { class: 'metrics' }, [
        tile('Sổ sách', fmt(t.book)),
        tile('Thực tế đếm', fmt(t.counted), t.diff === 0 ? 'Khớp' : fmtSigned(t.diff),
          t.diff === 0 ? 'ok' : t.diff > 0 ? 'over' : 'low'),
        tile('Hư hủy', fmt(t.damaged)),
        tile('Thanh lý', fmt(t.disposal)),
        tile('Mất', fmt(t.lost), 'Chỉ tính trên mã đã kiểm', t.lost ? 'low' : null),
        tile('Dư', fmt(t.surplus), 'Đếm nhiều hơn sổ sách', t.surplus ? 'over' : null),
        tile('Chưa kiểm', fmt(t.pending), `${fmt(t.none)} mã chưa ai đếm`),
      ]),
    );
  }

  function paintTable() {
    clear(tableHost);
    const all = st.summary();
    if (!all.length) {
      tableHost.append(empty({
        icon: 'ph-seal-question',
        title: 'Chưa có gì để chốt',
        text: 'Nạp danh mục và kiểm kê trước. Bảng chốt sẽ tự dựng từ số liệu thật.',
        action: { label: 'Mở Danh mục', icon: 'ph-arrow-right', onClick: () => go('kiemke/danhmuc') },
      }));
      return;
    }
    const rows = rowsFiltered(all);
    if (!rows.length) {
      tableHost.append(empty({ icon: 'ph-funnel', title: 'Không có mã nào trong bộ lọc này' }));
      return;
    }

    const body = el('tbody', {}, rows.map(r => {
      const disposalIn = el('input', {
        class: 'input input-num', type: 'number', inputmode: 'numeric',
        value: r.disposal ? String(r.disposal) : '',
        placeholder: '0', style: 'min-height:34px;max-width:78px',
        'aria-label': `Thanh lý của ${r.name}`,
      });
      disposalIn.addEventListener('change', () => {
        st.setDisposal(r.code, n(disposalIn.value, 0));
        paintHead(); paintTable();
      });
      return el('tr', {}, [
        el('td', { class: 'code', text: r.code }),
        el('td', {}, [
          el('div', { class: 'cell-title', text: r.name }),
          r.location ? el('div', { class: 'cell-sub', text: r.location }) : null,
        ]),
        el('td', { class: 'n num', text: fmt(r.bookQty) }),
        el('td', { class: 'n num', text: r.counted ? fmt(r.counted) : '–' }),
        el('td', { class: 'n num', text: r.damaged ? fmt(r.damaged) : '' }),
        el('td', { class: 'n no-print' }, [disposalIn]),
        el('td', { class: 'n num', style: r.lost ? 'color:var(--low-fg);font-weight:650' : '', text: r.lost ? fmt(r.lost) : '' }),
        el('td', { class: 'n num', style: r.surplus ? 'color:var(--over-fg);font-weight:650' : '', text: r.surplus ? fmt(r.surplus) : '' }),
        el('td', {}, [el('span', { class: `chip ${STATUS[r.status].chip}`, text: STATUS[r.status].label })]),
        el('td', { class: 'small muted', text: r.note || '' }),
      ]);
    }));

    const sum = (fn) => rows.reduce((s, r) => s + fn(r), 0);

    tableHost.append(el('div', { class: 'table-scroll', style: 'max-height:60vh;overflow-y:auto' }, [
      el('table', { class: 'grid' }, [
        el('thead', {}, [el('tr', {}, [
          el('th', { text: 'Mã' }),
          el('th', { text: 'Tên hàng' }),
          el('th', { class: 'n', text: 'Sổ sách' }),
          el('th', { class: 'n', text: 'Thực tế' }),
          el('th', { class: 'n', text: 'Hư hủy' }),
          el('th', { class: 'n no-print', text: 'Thanh lý' }),
          el('th', { class: 'n', text: 'Mất' }),
          el('th', { class: 'n', text: 'Dư' }),
          el('th', { text: 'Trạng thái' }),
          el('th', { text: 'Ghi chú' }),
        ])]),
        body,
        el('tfoot', {}, [el('tr', {}, [
          el('td', { colspan: '2', text: `Tổng cộng ${fmt(rows.length)} mã` }),
          el('td', { class: 'n num', text: fmt(sum(r => r.bookQty)) }),
          el('td', { class: 'n num', text: fmt(sum(r => r.counted)) }),
          el('td', { class: 'n num', text: fmt(sum(r => r.damaged)) }),
          el('td', { class: 'n num no-print', text: fmt(sum(r => r.disposal)) }),
          el('td', { class: 'n num', text: fmt(sum(r => r.lost)) }),
          el('td', { class: 'n num', text: fmt(sum(r => r.surplus)) }),
          el('td', { colspan: '2', text: '' }),
        ])]),
      ]),
    ]));
  }

  function signatureBlock() {
    const cfg = config.all();
    const line = (role) => el('div', { style: 'text-align:center;min-width:170px;flex:1' }, [
      el('div', { style: 'font-weight:650;font-size:14px', text: role }),
      el('div', { class: 'small muted', text: 'Ký, ghi rõ họ tên' }),
      el('div', { style: 'height:62px' }),
      el('div', { style: 'border-top:1px solid var(--line);margin:0 12px' }),
    ]);
    return el('div', { class: 'panel-body', style: 'border-top:1px solid var(--line)' }, [
      el('div', { class: 'small muted', style: 'text-align:right;margin-bottom:10px' }, [
        `${cfg.branch ? cfg.branch + ', ' : ''}ngày ${fmtDate(new Date().toISOString())}`,
      ]),
      el('div', { class: 'row', style: 'align-items:flex-start;gap:12px' }, [
        line('Người kiểm kê'),
        line('Người đồng kiểm'),
        line('Lãnh đạo chi nhánh'),
      ]),
    ]);
  }

  /* ---------- Excel ---------- */

  async function exportWorkbook() {
    const rows = st.summary();
    if (!rows.length) { toast('Chưa có số liệu để xuất', { kind: 'bad' }); return; }
    if (!excel.ready()) { toast('Chưa tải được thư viện Excel, kiểm tra mạng rồi thử lại', { kind: 'bad', ms: 6000 }); return; }

    const cfg = config.all();
    const t = st.totals(rows);
    const stamp = new Date().toISOString().slice(0, 10);
    const title = `Kiem_ke_${(cfg.branch || 'chi-nhanh').replace(/[^\p{L}\p{N}]+/gu, '-')}_${stamp}.xlsx`;

    // Sheet 1: Tổng hợp (định dạng này là nguồn để dán vào file gộp nhiều người)
    const summarySheet = {
      name: 'Tổng hợp',
      freeze: 'A2',
      cols: [22, 40, 10, 10, 10, 10, 10, 10, 14, 30, 18, 18],
      aoa: [
        ['Mã tài sản', 'Tên hàng', 'Sổ sách', 'Thực tế', 'Hư hủy', 'Thanh lý', 'Mất', 'Dư', 'Trạng thái', 'Ghi chú', 'Người kiểm', 'Lần kiểm cuối'],
        ...rows.map(r => [
          r.code, r.name, r.bookQty, r.counted, r.damaged, r.disposal, r.lost, r.surplus,
          STATUS[r.status].label, r.note, r.people.join(', '), r.lastAt ? fmtDateTime(r.lastAt) : '',
        ]),
        [],
        ['TỔNG CỘNG', `${rows.length} mã`, t.book, t.counted, t.damaged, t.disposal, t.lost, t.surplus, '', '', '', ''],
      ],
    };

    // Sheet 2: Theo tên (pivot the manager asked for: same name, different codes)
    const groups = st.byName(rows);
    const nameSheet = {
      name: 'Theo tên',
      freeze: 'A2',
      cols: [40, 9, 10, 10, 10, 10, 34, 30],
      aoa: [
        ['Tên hàng', 'Số mã', 'Sổ sách', 'Thực tế', 'Hư hủy', 'Lệch', 'Các mã cùng tên', 'Nhận xét'],
        ...groups.map(g => [
          g.name, g.codeCount, g.bookQty, g.counted, g.damaged, g.diff, g.codes.join(', '),
          g.mismatchByCode ? 'Khớp theo tên nhưng lệch theo mã' : '',
        ]),
      ],
    };

    // Sheet 3: Chi tiết nhập (audit trail)
    const entries = st.counts.all().sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const detailSheet = {
      name: 'Chi tiết nhập',
      freeze: 'A2',
      cols: [20, 22, 40, 8, 8, 30, 18, 18, 18],
      aoa: [
        ['Thời điểm', 'Mã tài sản', 'Tên hàng', 'Đủ', 'Hư', 'Ghi chú', 'Người kiểm', 'Sửa lúc', 'Người sửa'],
        ...entries.map(c => [
          fmtDateTime(c.at), c.code, st.itemByCode(c.code)?.name || '', c.ok, c.damaged, c.note, c.by || '',
          c.editedAt ? fmtDateTime(c.editedAt) : '',
          c.editedBy || '',
        ]),
      ],
    };

    // Sheet 4: Biên bản chốt, dạng in được
    const closing = {
      name: 'Biên bản chốt',
      cols: [22, 40, 10, 10, 10, 10, 10, 10],
      aoa: [
        ['BIÊN BẢN KIỂM KÊ TÀI SẢN'],
        [cfg.orgName || '', cfg.branch ? `Chi nhánh: ${cfg.branch}` : ''],
        [`Ngày lập: ${fmtDate(new Date().toISOString())}`],
        [`Người kiểm: ${t.people.join(', ') || cfg.userName || ''}`],
        [],
        ['Mã tài sản', 'Tên hàng', 'Sổ sách', 'Thực tế', 'Hư hủy', 'Thanh lý', 'Mất', 'Dư'],
        ...rows.map(r => [r.code, r.name, r.bookQty, r.counted, r.damaged, r.disposal, r.lost, r.surplus]),
        ['TỔNG CỘNG', `${rows.length} mã`, t.book, t.counted, t.damaged, t.disposal, t.lost, t.surplus],
        [],
        ['Người kiểm kê', '', 'Người đồng kiểm', '', 'Lãnh đạo chi nhánh'],
        ['(Ký, ghi rõ họ tên)', '', '(Ký, ghi rõ họ tên)', '', '(Ký, ghi rõ họ tên)'],
      ],
    };

    // Sheet 5: Nhật ký - ai làm gì lúc nào, để đối chiếu khi có tranh cãi.
    const nhatKy = nk.ganDay({ limit: 5000 });
    const logSheet = {
      name: 'Nhật ký',
      freeze: 'A2',
      cols: [20, 22, 22, 36, 20, 20, 18],
      aoa: [
        ['Thời điểm', 'Việc', 'Mã tài sản', 'Nội dung', 'Trước', 'Sau', 'Người làm'],
        ...nhatKy.map(r => [
          fmtDateTime(r.at),
          nk.VIEC[r.viec]?.nhan || r.viec,
          r.code || '',
          r.detail || '',
          r.truoc || '',
          r.sau || '',
          r.by || '',
        ]),
      ],
    };

    try {
      excel.writeWorkbook(title, [summarySheet, nameSheet, detailSheet, closing, logSheet]);
      ghi('chot.xuat', { detail: title, so: rows.length });
      toast(`Đã xuất ${title}`, { kind: 'ok', ms: 5000 });
    } catch (err) {
      toast(err.message || 'Xuất Excel thất bại', { kind: 'bad', ms: 6000 });
    }
  }

  paintHead();
  paintTable();
  const off = on('store:changed', () => { paintHead(); paintTable(); });
  return () => off();
}

function tile(label, value, sub, tone) {
  return el('div', { class: 'metric' }, [
    el('div', { class: 'metric-label', text: label }),
    el('div', { class: `metric-value${tone ? ' ' + tone : ''}`, text: value }),
    sub ? el('div', { class: 'metric-sub', text: sub }) : null,
  ]);
}

export default MODULE;
