// Biên bản chốt: công thức đối chiếu trực quan, xem theo mã hoặc gộp theo tên, chỗ ký, xuất Excel.

import { on } from '../../core/bus.js';
import * as config from '../../core/config.js';
import * as excel from '../../core/excel.js';
import { go } from '../../core/registry.js';
import { confirm, empty, pills, prompt, toast } from '../../core/ui.js';
import { clear, debounce, el, fmt, fmtDate, fmtDateTime, fmtSigned, matchesAll, STATUS } from '../../core/util.js';
import * as nk from '../../domain/activity.js';
import { ghi } from '../../domain/activity.js';
import * as st from '../../domain/stocktake.js';

const FILTERS = [
  { value: 'all', label: 'Tất cả' },
  { value: 'diff', label: 'Có lệch' },
  { value: 'low', label: 'Thiếu' },
  { value: 'over', label: 'Thừa' },
  { value: 'none', label: 'Chưa kiểm' },
  { value: 'dmg', label: 'Có hư hủy' },
  { value: 'note', label: 'Có ghi chú' },
];

const MODULE = {
  id: 'chot',
  roles: ['admin', 'manager'],   // nhân viên không sửa danh mục, không chốt sổ
  perm: 'bienban',   // quyền chỉnh ở mục Người dùng › Phân quyền
  title: 'Biên bản chốt',
  short: 'Chốt',
  icon: 'ph-seal-check',
  order: 30,
  inTabBar: true,
  mount,
};

function mount({ view }) {
  let filter = 'all';
  let viewMode = 'code'; // code | name
  let query = '';
  const tableHost = el('div', {});
  const headHost = el('div', { class: 'stack' });
  const filterWrap = el('div', { class: 'stack no-print', style: 'gap:10px' });

  const searchIn = el('input', {
    class: 'input', type: 'search', placeholder: 'Tìm nhanh mã hoặc tên trong biên bản...',
    'aria-label': 'Tìm trong biên bản chốt', autocomplete: 'off',
  });
  const onType = debounce(() => { query = searchIn.value.trim(); paintTable(); }, 140);
  searchIn.addEventListener('input', onType);

  const tabByCode = el('button', { class: 'seg-tab', type: 'button', role: 'tab', 'aria-selected': 'true' }, ['Theo từng mã']);
  const tabByName = el('button', { class: 'seg-tab', type: 'button', role: 'tab', 'aria-selected': 'false' }, ['Gộp theo tên']);
  const setViewMode = (mode) => {
    viewMode = mode;
    tabByCode.setAttribute('aria-selected', mode === 'code' ? 'true' : 'false');
    tabByName.setAttribute('aria-selected', mode === 'name' ? 'true' : 'false');
    filterWrap.hidden = mode !== 'code';
    paintTable();
  };
  tabByCode.onclick = () => setViewMode('code');
  tabByName.onclick = () => setViewMode('name');

  const filterHost = el('div', {});
  filterWrap.append(
    el('div', { class: 'filter-row' }, [
      el('div', { class: 'search-wrap' }, [
        el('i', { class: 'ph ph-magnifying-glass' }),
        searchIn,
      ]),
    ]),
    filterHost,
  );

  view.append(
    headHost,
    el('section', { class: 'panel' }, [
      el('div', { class: 'panel-head' }, [
        el('div', { class: 'row', style: 'flex:1;min-width:0;gap:12px' }, [
          el('h2', { text: 'Bảng đối chiếu chốt sổ', style: 'flex:none' }),
          el('div', { class: 'seg-tabs no-print', role: 'tablist' }, [tabByCode, tabByName]),
        ]),
        el('div', { class: 'row row-end no-print' }, [
          el('button', { class: 'btn btn-primary', type: 'button', onclick: exportWorkbook },
            [el('i', { class: 'ph ph-file-xls' }), 'Xuất Excel']),
          el('button', { class: 'btn', type: 'button', onclick: () => print() },
            [el('i', { class: 'ph ph-printer' }), 'In']),
        ]),
      ]),
      el('div', { class: 'panel-body no-print', style: 'border-bottom:1px solid var(--line-soft);padding:12px 16px' }, [filterWrap]),
      el('div', { class: 'panel-body flush' }, [tableHost]),
      signatureBlock(),
    ]),
  );

  function rowsFiltered(rows) {
    let list = rows;
    switch (filter) {
      case 'diff': list = rows.filter(r => r.counted > 0 && r.diff !== 0); break;
      case 'low': list = rows.filter(r => r.status === 'low'); break;
      case 'over': list = rows.filter(r => r.status === 'over' || r.status === 'adhoc'); break;
      case 'none': list = rows.filter(r => r.status === 'none'); break;
      case 'dmg': list = rows.filter(r => r.damaged > 0); break;
      case 'note': list = rows.filter(r => r.note); break;
    }
    if (query) list = list.filter(r => matchesAll(`${r.code} ${r.name} ${r.location}`, query));
    return list;
  }

  async function chot() {
    const t = st.totals();
    const ok = await confirm({
      title: 'Chốt đợt kiểm',
      message: t.none ? `Còn ${fmt(t.none)} mã chưa kiểm. Vẫn chốt?` : 'Chốt đợt kiểm này?',
      detail: 'Chốt xong mọi người chỉ xem được, không nhập, sửa hay xóa số nữa. Quản lý có thể mở lại, việc mở lại được ghi vào Nhật ký.',
      confirmLabel: 'Chốt đợt kiểm',
    });
    if (!ok) return;
    if (st.closeRound()) toast('Đã chốt đợt kiểm. Số liệu đã khóa.', { kind: 'ok' });
    paintHead(); paintTable();
  }

  async function moLai() {
    const ly = await prompt({ title: 'Mở lại đợt kiểm', label: 'Lý do mở lại (ghi vào nhật ký)', placeholder: 'Ví dụ: đếm sót kho B', confirmLabel: 'Mở lại' });
    if (ly === null) return;
    if (st.reopenRound(ly)) toast('Đã mở lại đợt kiểm.', { kind: 'ok' });
    paintHead(); paintTable();
  }

  /** Dải trạng thái đợt kiểm: đang mở (nút Chốt) hoặc đã chốt (nút Mở lại). */
  function roundBar() {
    const info = st.closedInfo();
    const quanLy = st.canClose();
    if (info) {
      return el('div', { class: 'round-lock no-print' }, [
        el('i', { class: 'ph-bold ph-lock-simple' }),
        el('div', { class: 'round-lock-text' }, [
          el('b', { text: 'Đã chốt' }),
          el('span', { text: ` lúc ${fmtDateTime(info.at)} bởi ${info.by}. Số liệu đã khóa.` }),
        ]),
        quanLy ? el('button', { class: 'btn btn-sm', type: 'button', onclick: moLai }, [el('i', { class: 'ph ph-lock-simple-open' }), 'Mở lại']) : null,
      ]);
    }
    if (!quanLy) return null;
    return el('div', { class: 'round-open no-print' }, [
      el('i', { class: 'ph ph-lock-simple-open' }),
      el('div', { class: 'round-lock-text' }, [
        el('b', { text: 'Đợt kiểm đang mở' }),
        el('span', { text: '. Đối chiếu xong thì chốt để khóa số liệu.' }),
      ]),
      el('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: chot }, [el('i', { class: 'ph ph-lock-simple' }), 'Chốt đợt kiểm']),
    ]);
  }

  function paintHead() {
    clear(headHost);
    const t = st.totals();
    headHost.append(
      roundBar(),
      el('section', { class: 'formula-strip' }, [
        fBox('Sổ sách', fmt(t.book), 'Tổng danh mục'),
        el('div', { class: 'formula-op', text: '−' }),
        fBox('Thanh lý', fmt(t.disposal), 'Nhập ở bảng dưới'),
        el('div', { class: 'formula-op', text: '−' }),
        fBox('Thực tế đếm', fmt(t.counted), `Trong đó ${fmt(t.damaged)} hư`, 'accent'),
        el('div', { class: 'formula-op', text: '=' }),
        fBox('Mất', fmt(t.lost), 'Trên mã đã kiểm', t.lost ? 'low' : ''),
        fBox('Dư', fmt(t.surplus), 'Đếm vượt sổ sách', t.surplus ? 'over' : ''),
        fBox('Chưa kiểm', fmt(t.pending), `${fmt(t.none)} mã chưa đếm`),
      ]),
    );
  }

  function paintTable() {
    clear(tableHost);
    const all = st.summary();

    clear(filterHost);
    filterHost.append(pills(
      FILTERS.map(f => ({
        value: f.value,
        label: f.label,
        count: f.value === 'all' ? all.length
          : f.value === 'diff' ? all.filter(r => r.counted > 0 && r.diff !== 0).length
            : f.value === 'low' ? all.filter(r => r.status === 'low').length
              : f.value === 'over' ? all.filter(r => r.status === 'over' || r.status === 'adhoc').length
                : f.value === 'none' ? all.filter(r => r.status === 'none').length
                  : f.value === 'dmg' ? all.filter(r => r.damaged > 0).length
                    : all.filter(r => r.note).length,
      })),
      { value: filter, onChange: v => { filter = v; paintTable(); } },
    ));

    if (!all.length) {
      tableHost.append(empty({
        icon: 'ph-seal-question',
        title: 'Chưa có gì để chốt',
        text: 'Nạp danh mục và kiểm kê trước. Bảng chốt sẽ tự dựng từ số liệu thật.',
        action: { label: 'Mở Danh mục', icon: 'ph-arrow-right', onClick: () => go('kiemke/danhmuc') },
      }));
      return;
    }

    if (viewMode === 'name') {
      paintByNameTable(all);
      return;
    }

    const rows = rowsFiltered(all);
    if (!rows.length) {
      tableHost.append(empty({ icon: 'ph-funnel', title: 'Không có mã nào khớp bộ lọc' }));
      return;
    }

    const makeDisposalInput = (r) => {
      // Ai có quyền "Ghi số thanh lý" thì nhập được, khi đợt kiểm chưa chốt.
      // Còn lại chỉ xem, để số chốt không bị đổi ngầm.
      if (st.canDispose() && !st.isClosed()) {
        const inp = el('input', {
          class: 'input input-num num', type: 'number', inputmode: 'numeric', min: '0', step: '1',
          value: r.disposal ? String(r.disposal) : '', placeholder: '0',
          style: 'width:76px;min-height:32px;text-align:right',
          'aria-label': `Số thanh lý của ${r.name}`,
        });
        inp.addEventListener('change', () => {
          const v = Math.max(0, Math.round(Number(inp.value) || 0));
          st.setDisposal(r.code, v);
          toast(`Thanh lý ${r.code}: ${fmt(v)}`, { kind: 'ok', ms: 1500 });
          paintHead(); paintTable();
        });
        return inp;
      }
      return el('span', {
        class: 'num',
        style: 'min-height:34px;display:inline-flex;align-items:center',
        title: 'Dữ liệu chốt không được chỉnh sửa',
        text: r.disposal ? fmt(r.disposal) : '–',
      });
    };

    const body = el('tbody', {}, rows.map(r => el('tr', {}, [
      el('td', { class: 'code', text: r.code }),
      el('td', {}, [
        el('div', { class: 'cell-title', text: r.name }),
        r.location ? el('div', { class: 'cell-sub', text: r.location }) : null,
      ]),
      el('td', { class: 'n num', text: fmt(r.bookQty) }),
      el('td', { class: 'n num', text: r.counted ? fmt(r.counted) : '–' }),
      el('td', { class: 'n num', text: r.damaged ? fmt(r.damaged) : '' }),
      el('td', { class: 'n no-print' }, [makeDisposalInput(r)]),
      el('td', { class: 'n num', style: r.lost ? 'color:var(--low-fg);font-weight:650' : '', text: r.lost ? fmt(r.lost) : '' }),
      el('td', { class: 'n num', style: r.surplus ? 'color:var(--over-fg);font-weight:650' : '', text: r.surplus ? fmt(r.surplus) : '' }),
      el('td', {}, [el('span', { class: `chip ${STATUS[r.status].chip}`, text: STATUS[r.status].label })]),
      el('td', { class: 'small muted', text: r.note || '' }),
    ])));

    const sum = (fn) => rows.reduce((s, r) => s + fn(r), 0);

    const mobileList = el('div', { class: 'mobile-list' }, rows.map(r => el('div', { class: 'm-row' }, [
      el('div', { class: 'm-row-top' }, [
        el('div', { style: 'min-width:0;flex:1' }, [
          el('div', { class: 'cell-title', text: r.name }),
          el('div', { class: 'row', style: 'gap:6px;margin-top:3px' }, [
            el('span', { class: 'mono small muted', text: r.code }),
            el('span', { class: `chip ${STATUS[r.status].chip}`, text: STATUS[r.status].label }),
          ]),
        ]),
        el('div', { class: 'row no-print', style: 'gap:6px' }, [
          el('span', { class: 'small muted', text: 'TL:' }),
          makeDisposalInput(r),
        ]),
      ]),
      el('div', { class: 'm-row-nums' }, [
        el('span', {}, ['Sổ: ', el('b', { text: fmt(r.bookQty) })]),
        el('span', {}, ['Đếm: ', el('b', { text: r.counted ? fmt(r.counted) : '–' })]),
        r.damaged ? el('span', {}, ['Hư: ', el('b', { text: fmt(r.damaged) })]) : null,
        r.lost ? el('span', { style: 'color:var(--low-fg);font-weight:650', text: `Mất: ${fmt(r.lost)}` }) : null,
        r.surplus ? el('span', { style: 'color:var(--over-fg);font-weight:650', text: `Dư: ${fmt(r.surplus)}` }) : null,
      ]),
      r.note ? el('div', { class: 'small muted', text: `Ghi chú: ${r.note}` }) : null,
    ])));

    tableHost.append(
      el('div', { class: 'table-scroll desktop-table', style: 'max-height:60vh;overflow-y:auto' }, [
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
      ]),
      mobileList,
    );
  }

  function paintByNameTable(all) {
    const groups = st.byName(all);
    tableHost.append(
      el('div', { class: 'table-scroll', style: 'max-height:60vh;overflow-y:auto' }, [
        el('table', { class: 'grid' }, [
          el('thead', {}, [el('tr', {}, [
            el('th', { text: 'Tên hàng' }),
            el('th', { class: 'n', text: 'Số mã' }),
            el('th', { class: 'n', text: 'Sổ sách' }),
            el('th', { class: 'n', text: 'Thực tế' }),
            el('th', { class: 'n', text: 'Hư hủy' }),
            el('th', { class: 'n', text: 'Lệch' }),
            el('th', { text: 'Nhận xét' }),
          ])]),
          el('tbody', {}, groups.map(g => el('tr', {}, [
            el('td', {}, [
              el('div', { class: 'cell-title', text: g.name }),
              el('div', { class: 'cell-sub mono', text: g.codes.join(', ') }),
            ]),
            el('td', { class: 'n num', text: fmt(g.codeCount) }),
            el('td', { class: 'n num', text: fmt(g.bookQty) }),
            el('td', { class: 'n num', text: fmt(g.counted) }),
            el('td', { class: 'n num', text: g.damaged ? fmt(g.damaged) : '' }),
            el('td', { class: 'n num', style: g.diff ? `color:${STATUS[g.diff > 0 ? 'over' : 'low'].color};font-weight:650` : '', text: g.diff === 0 ? '0' : fmtSigned(g.diff) }),
            el('td', {}, [
              g.mismatchByCode
                ? el('span', { class: 'chip chip-over', text: 'Khớp theo tên, lệch theo mã' })
                : el('span', {
                  class: `chip ${STATUS[g.diff === 0 ? 'ok' : g.diff > 0 ? 'over' : 'low'].chip}`,
                  text: g.diff === 0 ? 'Khớp' : g.diff > 0 ? 'Thừa' : 'Thiếu'
                }),
            ]),
          ]))),
        ]),
      ]),
    );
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
  return () => { off(); onType.cancel?.(); };
}

function fBox(label, value, sub, tone = '') {
  return el('div', { class: `formula-box${tone ? ' ' + tone : ''}` }, [
    el('div', { class: 'inv-stat-label', text: label }),
    el('div', { class: 'inv-stat-val', style: tone === 'low' ? 'color:var(--low-fg)' : tone === 'over' ? 'color:var(--over-fg)' : '', text: value }),
    sub ? el('div', { class: 'inv-stat-sub', text: sub }) : null,
  ]);
}

export default MODULE;
