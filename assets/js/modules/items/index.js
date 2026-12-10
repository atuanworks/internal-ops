// Danh mục: nạp danh sách từ Excel (kéo thả hoặc chọn file), lọc, sửa, xóa.

import { on } from '../../core/bus.js';
import * as excel from '../../core/excel.js';
import { confirm, empty, field, modal, pills, prompt, toast } from '../../core/ui.js';
import { clear, debounce, el, fmt, fmtDateTime, fold, matchesAll, n, STATUS } from '../../core/util.js';
import { collection } from '../../core/store.js';
import { ghi } from '../../domain/activity.js';
import * as st from '../../domain/stocktake.js';
import * as chiNhanh from '../../domain/branches.js';
import * as auth from '../../core/auth.js';
import * as perms from '../../core/perms.js';

const HEADER_SPEC = {
  code: ['ma tai san', 'ma ccdc', 'ma hang', 'ma san pham', 'ma vat tu', 'ma', 'code', 'sku'],
  name: ['ten tai san', 'ten hang', 'ten san pham', 'ten vat tu', 'dien giai', 'ten', 'name'],
  qty: ['tong so luong', 'so luong', 'sl ton', 'ton kho', 'sl', 'so luong so sach', 'quantity', 'qty'],
  location: ['vi tri', 'khu vuc', 'noi dat', 'bo phan', 'phong', 'location'],
  unit: ['don vi', 'dvt', 'don vi tinh', 'unit'],
};

const MODULE = {
  id: 'danhmuc',
  roles: ['admin', 'manager'],   // nhân viên không sửa danh mục, không chốt sổ
  perm: 'danhmuc',   // quyền chỉnh ở mục Người dùng › Phân quyền
  title: 'Danh mục',
  short: 'Danh mục',
  icon: 'ph-list-dashes',
  order: 20,
  inTabBar: true,
  badge: () => st.items.size || null,
  mount,
};

const TONG_KET = /^(tong|tong cong|tong so|tong so luong|cong|cong don|total|sum|subtotal|grand total)\b/;

function laDongTongKet(row) {
  if (String(row.code || '').trim()) return false;
  return TONG_KET.test(fold(String(row.name || '')).trim());
}

function mount({ view }) {
  let query = '';
  let statusFilter = 'all';
  let host, filterHost;

  const search = el('input', {
    class: 'input', type: 'search', placeholder: 'Tìm mã, tên hàng hoặc vị trí...',
    'aria-label': 'Tìm trong danh mục', autocomplete: 'off',
  });
  const onType = debounce(() => { query = search.value.trim(); paint(); }, 140);
  search.addEventListener('input', onType);

  host = el('div', {});
  filterHost = el('div', {});

  const dropTarget = el('div', { class: 'drop-target small' });
  const branchHost = el('div', {});
  const dropzone = el('div', { class: 'dropzone' }, [
    el('i', { class: 'ph ph-file-xls drop-icon', 'aria-hidden': 'true' }),
    el('strong', { text: 'Kéo thả file Excel vào đây hoặc chọn thao tác bên dưới' }),
    dropTarget,
    el('p', { class: 'muted small', style: 'margin:0;max-width:56ch', text: 'Tự động nhận diện sheet và các cột "Mã tài sản / Mã hàng", "Tên tài sản / Tên hàng", "Số lượng / SL tồn", "Vị trí".' }),
    el('div', { class: 'dropzone-actions' }, [
      el('button', { class: 'btn btn-primary', type: 'button', onclick: () => importExcel({ mode: 'replace' }) },
        [el('i', { class: 'ph ph-upload-simple' }), 'Nạp file, thay danh sách']),
      el('button', { class: 'btn', type: 'button', onclick: () => importExcel({ mode: 'merge' }) },
        [el('i', { class: 'ph ph-plus' }), 'Nạp thêm vào danh sách']),
      el('button', { class: 'btn', type: 'button', onclick: addManual },
        [el('i', { class: 'ph ph-pencil-simple' }), 'Thêm tay một mã']),
    ]),
  ]);

  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('is-drag'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-drag'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-drag');
    const file = e.dataTransfer?.files?.[0];
    if (file) importExcel({ mode: 'replace', file });
  });

  view.append(
    el('div', { class: 'stack' }, [
      branchHost,
      dropzone,
      el('section', { class: 'panel' }, [
        el('div', { class: 'panel-head' }, [
          el('h2', { text: 'Danh mục hàng hóa' }),
          el('div', { class: 'row row-end' }, [
            el('div', { class: 'search-wrap', style: 'min-width:220px' }, [
              el('i', { class: 'ph ph-magnifying-glass' }), search,
            ]),
            el('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: wipeList },
              [el('i', { class: 'ph ph-trash' }), 'Xóa hết']),
          ]),
        ]),
        el('div', { class: 'panel-body', style: 'padding:10px 16px;border-bottom:1px solid var(--line-soft)' }, [filterHost]),
        el('div', { class: 'panel-body flush' }, [host]),
      ]),
    ]),
  );

  /* ---------- Danh mục theo chi nhánh ---------- */

  /** Tình hình danh sách của một chi nhánh, đọc thẳng dữ liệu đang có trên máy. */
  function branchStats(code) {
    const list = collection('lists').all()
      .filter(l => (l.branch || '') === code)
      .sort((a, b) => String(b.uploadedAt).localeCompare(String(a.uploadedAt)))[0] || null;
    const items = collection('items').all().filter(i => (i.branch || '') === code
      && (i.adhoc || !list || !i.batch || i.batch === list.batch));
    const codes = new Set(items.map(i => i.code));
    const daKiem = new Set(collection('counts').all()
      .filter(c => (c.branch || '') === code && codes.has(c.code)).map(c => c.code)).size;
    return { list, soMa: items.length, daKiem, closed: Boolean(list?.closedAt) };
  }

  function paintBranches() {
    clear(branchHost);
    const ds = chiNhanh.list();
    const cur = chiNhanh.current();
    clear(dropTarget);
    if (ds.length) {
      dropTarget.append(
        el('i', { class: 'ph ph-storefront' }),
        ' Đang xem và nạp cho: ',
        el('b', { text: chiNhanh.nameOf(cur) }),
        chiNhanh.canSwitch() ? el('span', { class: 'muted', text: ' (khi nạp vẫn chọn lại được chi nhánh)' }) : null,
      );
    }
    // Chỉ ai chuyển được chi nhánh (quản trị) mới cần xem tổng quan mọi chi nhánh.
    if (!chiNhanh.canSwitch()) return;

    const laAdmin = !auth.user() || auth.can('admin');
    const cards = ds.map(b => {
      const t = branchStats(b.code);
      const pct = t.soMa ? Math.round((t.daKiem / t.soMa) * 100) : 0;
      const dangChon = b.code === cur;
      return el('div', {
        class: `bl-card${dangChon ? ' is-current' : ''}${t.closed ? ' is-closed' : ''}`,
        role: 'button', tabindex: '0',
        title: dangChon ? 'Đang xem chi nhánh này' : `Chuyển sang xem ${b.name}`,
        onclick: () => { if (!dangChon) chiNhanh.setCurrent(b.code); },
        onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); chiNhanh.setCurrent(b.code); } },
      }, [
        el('div', { class: 'bl-top' }, [
          el('i', { class: 'ph ph-storefront' }),
          el('b', { class: 'bl-name', text: b.name }),
          t.closed ? el('span', { class: 'chip chip-none bl-chip' }, [el('i', { class: 'ph ph-lock-simple' }), ' Đã chốt'])
            : dangChon ? el('span', { class: 'chip chip-accent bl-chip', text: 'Đang xem' }) : null,
        ]),
        t.list
          ? el('div', { class: 'bl-sub small muted', text: `${fmt(t.soMa)} mã · nạp ${fmtDateTime(t.list.uploadedAt)} bởi ${t.list.by || 'không rõ'}` })
          : el('div', { class: 'bl-sub small muted', text: t.soMa ? `${fmt(t.soMa)} mã (thêm tay)` : 'Chưa có danh sách' }),
        t.soMa ? el('div', { class: 'bl-progress' }, [
          el('div', { class: 'meter' }, [el('span', { style: `width:${pct}%` })]),
          el('span', { class: 'small num', text: `Đã kiểm ${fmt(t.daKiem)}/${fmt(t.soMa)}` }),
        ]) : null,
        perms.can('danhmuc') ? el('button', {
          class: 'btn btn-sm bl-upload', type: 'button',
          onclick: (e) => { e.stopPropagation(); importExcel({ mode: 'replace', branch: b.code }); },
        }, [el('i', { class: 'ph ph-upload-simple' }), t.list ? 'Nạp file mới' : 'Nạp file']) : null,
      ]);
    });

    const addTile = laAdmin ? el('button', {
      class: 'bl-card bl-add', type: 'button',
      onclick: async () => {
        const ten = await prompt({ title: 'Thêm chi nhánh', label: 'Tên chi nhánh', placeholder: 'Ví dụ: Chi nhánh Hậu Giang', confirmLabel: 'Thêm' });
        if (!ten) return;
        const b = chiNhanh.add(ten);
        if (b) { toast(`Đã thêm ${b.name}`, { kind: 'ok' }); chiNhanh.setCurrent(b.code); }
      },
    }, [el('i', { class: 'ph ph-plus-circle' }), el('span', { text: 'Thêm chi nhánh' })]) : null;

    branchHost.append(el('section', { class: 'panel' }, [
      el('div', { class: 'panel-head' }, [
        el('h2', { text: ds.length ? `Danh sách theo chi nhánh (${ds.length})` : 'Chi nhánh' }),
        el('span', { class: 'small muted', text: ds.length ? 'Bấm một chi nhánh để xem danh mục của chi nhánh đó.' : 'Chưa có chi nhánh. Thêm chi nhánh để mỗi nơi có danh sách và người kiểm riêng.' }),
      ]),
      el('div', { class: 'panel-body' }, [el('div', { class: 'bl-grid' }, [...cards, addTile])]),
    ]));
  }

  function applyFilter(rows, sameNames) {
    switch (statusFilter) {
      case 'none': return rows.filter(r => r.status === 'none');
      case 'low': return rows.filter(r => r.status === 'low');
      case 'ok': return rows.filter(r => r.status === 'ok');
      case 'over': return rows.filter(r => r.status === 'over' || r.status === 'adhoc');
      case 'dupes': return rows.filter(r => {
        const k = st.nameKey(r.name);
        return k && sameNames.has(k);
      });
      default: return rows;
    }
  }

  function paint() {
    clear(host);
    clear(filterHost);
    const rows = st.summary();
    const sameNames = st.sameNameMap(rows);

    const dupeCount = rows.filter(r => {
      const k = st.nameKey(r.name);
      return k && sameNames.has(k);
    }).length;

    filterHost.append(pills([
      { value: 'all', label: 'Tất cả', count: rows.length },
      { value: 'none', label: 'Chưa kiểm', count: rows.filter(r => r.status === 'none').length },
      { value: 'low', label: 'Thiếu', count: rows.filter(r => r.status === 'low').length },
      { value: 'ok', label: 'Đủ', count: rows.filter(r => r.status === 'ok').length },
      { value: 'over', label: 'Thừa / Mới', count: rows.filter(r => r.status === 'over' || r.status === 'adhoc').length },
      ...(dupeCount ? [{ value: 'dupes', label: 'Cùng tên khác mã', count: dupeCount }] : []),
    ], { value: statusFilter, onChange: (v) => { statusFilter = v; paint(); } }));

    if (!rows.length) {
      host.append(empty({
        icon: 'ph-table',
        title: 'Danh mục đang trống',
        text: 'Nạp file Excel ở khung phía trên. Trong lúc chờ, người kiểm vẫn thêm được hàng mới ngay tại màn hình Kiểm kê.',
      }));
      return;
    }

    const pool = applyFilter(rows, sameNames);
    const shown = query
      ? pool.filter(r => matchesAll(`${r.code} ${r.name} ${r.location}`, query))
      : pool;

    if (!shown.length) {
      host.append(empty({ icon: 'ph-magnifying-glass', title: 'Không có mã nào khớp', text: `Không tìm thấy mục nào phù hợp${query ? ` với "${query}"` : ''}.` }));
      return;
    }

    const table = el('table', { class: 'grid' }, [
      el('thead', {}, [
        el('tr', {}, [
          el('th', { text: 'Mã' }),
          el('th', { text: 'Tên hàng' }),
          el('th', { class: 'n', text: 'Sổ sách' }),
          el('th', { class: 'n', text: 'Số kiểm' }),
          el('th', { class: 'n', text: 'Lệch' }),
          el('th', { text: 'Trạng thái' }),
          el('th', { text: 'Ghi chú' }),
          el('th', { class: 'n', text: '' }),
        ]),
      ]),
      el('tbody', {}, shown.map(r => {
        const k = st.nameKey(r.name);
        const peerCount = k && sameNames.has(k) ? sameNames.get(k).length - 1 : 0;
        return el('tr', {}, [
          el('td', { class: 'code', text: r.code }),
          el('td', {}, [
            el('div', { class: 'cell-title', text: r.name }),
            el('div', { class: 'row', style: 'gap:6px;margin-top:2px' }, [
              r.location ? el('span', { class: 'cell-sub', text: r.location }) : null,
              peerCount ? el('span', { class: 'chip chip-accent', style: 'padding:1px 7px;font-size:11px', text: `Cùng tên (${peerCount} mã khác)` }) : null,
            ]),
          ]),
          el('td', { class: 'n num', text: fmt(r.bookQty) }),
          el('td', { class: 'n num', text: r.counted ? fmt(r.counted) : '–' }),
          el('td', { class: 'n num', style: r.diff ? `color:${STATUS[r.diff > 0 ? 'over' : 'low'].color};font-weight:650` : '', text: r.counted ? (r.diff > 0 ? '+' : '') + fmt(r.diff) : '' }),
          el('td', {}, [el('span', { class: `chip ${STATUS[r.status].chip}`, text: STATUS[r.status].label })]),
          el('td', { class: 'small muted', text: r.note || '' }),
          el('td', { class: 'n nowrap' }, [
            el('button', { class: 'btn btn-sm btn-ghost', type: 'button', title: 'Sửa', 'aria-label': `Sửa ${r.name}`, onclick: () => editItem(r) },
              [el('i', { class: 'ph ph-pencil-simple' })]),
            el('button', { class: 'btn btn-sm btn-ghost', type: 'button', title: 'Xóa', 'aria-label': `Xóa ${r.name}`, onclick: () => deleteItem(r) },
              [el('i', { class: 'ph ph-trash' })]),
          ]),
        ]);
      })),
      el('tfoot', {}, [
        el('tr', {}, [
          el('td', { colspan: '2', text: `${fmt(shown.length)} mã${shown.length !== rows.length ? ` (lọc từ ${fmt(rows.length)})` : ''}` }),
          el('td', { class: 'n num', text: fmt(shown.reduce((s, r) => s + r.bookQty, 0)) }),
          el('td', { class: 'n num', text: fmt(shown.reduce((s, r) => s + r.counted, 0)) }),
          el('td', { colspan: '4', text: '' }),
        ]),
      ]),
    ]);

    const mobileList = el('div', { class: 'mobile-list' }, shown.map(r => el('div', { class: 'm-row' }, [
      el('div', { class: 'm-row-top' }, [
        el('div', { style: 'min-width:0;flex:1' }, [
          el('div', { class: 'cell-title', text: r.name }),
          el('div', { class: 'row', style: 'gap:6px;margin-top:3px' }, [
            el('span', { class: 'mono small muted', text: r.code }),
            r.location ? el('span', { class: 'small muted', text: `· ${r.location}` }) : null,
            el('span', { class: `chip ${STATUS[r.status].chip}`, text: STATUS[r.status].label }),
          ]),
        ]),
        el('div', { class: 'nowrap' }, [
          el('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': `Sửa ${r.name}`, onclick: () => editItem(r) }, [el('i', { class: 'ph ph-pencil-simple' })]),
          el('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': `Xóa ${r.name}`, onclick: () => deleteItem(r) }, [el('i', { class: 'ph ph-trash' })]),
        ]),
      ]),
      el('div', { class: 'm-row-nums' }, [
        el('span', {}, ['Sổ sách: ', el('b', { text: fmt(r.bookQty) })]),
        el('span', {}, ['Đã kiểm: ', el('b', { text: r.counted ? fmt(r.counted) : '–' })]),
        r.counted && r.diff !== 0
          ? el('span', { style: `color:${STATUS[r.diff > 0 ? 'over' : 'low'].color};font-weight:650`, text: `Lệch: ${(r.diff > 0 ? '+' : '') + fmt(r.diff)}` })
          : null,
      ]),
    ])));

    host.append(
      el('div', { class: 'table-scroll desktop-table', style: 'max-height:62vh;overflow-y:auto' }, [table]),
      mobileList,
    );
  }

  /* ---------- actions ---------- */

  async function importExcel({ mode, file = null, branch = null }) {
    if (!file) file = await excel.pickFile();
    if (!file) return;
    let sheets;
    try {
      sheets = await excel.readWorkbook(file);
    } catch (err) {
      toast(err.message || 'Không đọc được file', { kind: 'bad', ms: 6000 });
      return;
    }

    let best = null;
    for (const sheet of sheets) {
      const found = excel.detectHeader(sheet.rows, HEADER_SPEC);
      if (!found) continue;
      const rows = excel.dataRows(sheet.rows, found.headerIndex);
      const cand = { sheet, found, rows };
      if (!best || found.score > best.found.score ||
        (found.score === best.found.score && rows.length > best.rows.length)) best = cand;
    }

    let records = [];
    let assumed = false;

    if (best && best.found.score >= 2 && best.rows.length) {
      const { cols } = best.found;
      records = best.rows.map(row => ({
        code: excel.cellText(row, cols.code),
        name: excel.cellText(row, cols.name),
        bookQty: excel.cellNum(row, cols.qty),
        location: excel.cellText(row, cols.location),
        unit: excel.cellText(row, cols.unit),
      }));
    } else {
      const sheet = sheets.find(s => s.rows.length > 1) || sheets[0];
      if (!sheet) { toast('File không có dữ liệu', { kind: 'bad' }); return; }
      const rows = sheet.rows.filter(r => (r || []).some(c => String(c ?? '').trim() !== ''));
      records = rows.map(row => ({
        code: excel.cellText(row, 0),
        name: excel.cellText(row, 1),
        bookQty: excel.cellNum(row, 2),
        location: '', unit: '',
      })).filter(r => r.code || r.name);
      assumed = true;
    }

    records = records.filter(r => (r.code || r.name) && !/^(ma|ma tai san|code)$/i.test(r.code || ''));
    const tongKet = records.filter(laDongTongKet).length;
    records = records.filter(r => !laDongTongKet(r));
    if (!records.length) { toast('Không thấy dòng dữ liệu nào trong file', { kind: 'bad', ms: 5000 }); return; }

    const merged = new Map();
    let dupes = 0;
    for (const r of records) {
      const code = (r.code || '').trim() || st.itemByCode(r.name)?.code || `KHONGMA-${merged.size + 1}`;
      if (merged.has(code)) {
        const cur = merged.get(code);
        cur.bookQty += r.bookQty;
        if (r.location && !cur.location.includes(r.location)) cur.location += ` + ${r.location}`;
        dupes++;
      } else {
        merged.set(code, { ...r, code, location: r.location || '' });
      }
    }
    const final = [...merged.values()];
    const totalQty = final.reduce((s, r) => s + r.bookQty, 0);

    const chiTiet = [
      dupes ? `${dupes} dòng trùng mã đã được gộp lại và cộng số lượng.` : '',
      tongKet ? `Đã bỏ qua ${tongKet} dòng tổng cộng ở cuối bảng.` : '',
      assumed ? 'File không có dòng tiêu đề rõ ràng nên app hiểu cột 1 là Mã, cột 2 là Tên, cột 3 là Số lượng.' : '',
      mode === 'replace' ? 'Danh mục cũ của chi nhánh đó sẽ bị thay.' : 'Mã đã có sẽ được cập nhật tên và số lượng.',
    ].filter(Boolean).join(' ');

    // Thay danh mục = thường là đợt kiểm mới: mặc định xóa số đã kiểm cũ,
    // nếu không số cũ vẫn bám theo mã và mã cũ hiện thành "ngoài danh sách".
    const xoaCuIn = el('input', { type: 'checkbox', checked: true });
    const xoaCuBox = mode === 'replace' ? el('label', { class: 'check-row' }, [
      xoaCuIn,
      el('span', {}, [
        el('b', { text: 'Bắt đầu đợt kiểm mới: xóa số đã kiểm cũ' }),
        el('span', { class: 'small muted', style: 'display:block', text: 'Bỏ chọn nếu chỉ cập nhật danh sách giữa chừng và muốn giữ số đã đếm.' }),
      ]),
    ]) : null;

    // Có chi nhánh và người nạp được chọn chi nhánh (admin): hỏi nạp cho chi nhánh nào.
    // Mỗi chi nhánh giữ danh sách riêng, nạp cho chi nhánh này không đụng chi nhánh khác.
    if (chiNhanh.canSwitch() && chiNhanh.list().length) {
      const dich = await chonChiNhanh({ mode, soMa: final.length, tong: totalQty, chiTiet, macDinh: branch, extra: xoaCuBox });
      if (!dich) return;
      chiNhanh.setCurrent(dich);
      if (mode === 'replace') {
        st.replaceItems(final.map(r => ({ ...r, createdAt: new Date().toISOString() })), { nguon: file.name || 'file Excel', xoaSoCu: xoaCuIn.checked });
      } else {
        for (const r of final) st.upsertItem(r);
      }
      toast(`Đã nạp ${fmt(final.length)} mã cho ${chiNhanh.nameOf(dich)}`, { kind: 'ok', ms: 4000 });
      paint();
      return;
    }

    const proceed = await confirm({
      title: mode === 'replace' ? 'Thay toàn bộ danh mục' : 'Nạp thêm vào danh mục',
      message: `Đọc được ${fmt(final.length)} mã, tổng số lượng sổ sách ${fmt(totalQty)}.`,
      detail: [
        dupes ? `${dupes} dòng trùng mã đã được gộp lại và cộng số lượng.` : '',
        tongKet ? `Đã bỏ qua ${tongKet} dòng tổng cộng ở cuối bảng.` : '',
        assumed ? 'File không có dòng tiêu đề rõ ràng nên app hiểu cột 1 là Mã, cột 2 là Tên, cột 3 là Số lượng.' : '',
        mode === 'replace' ? 'Danh mục cũ sẽ bị thay.' : 'Mã đã có sẽ được cập nhật tên và số lượng.',
      ].filter(Boolean).join(' '),
      confirmLabel: mode === 'replace' ? 'Thay danh mục' : 'Nạp thêm',
      danger: mode === 'replace',
      extra: xoaCuBox,
    });
    if (!proceed) return;

    if (mode === 'replace') {
      st.replaceItems(final.map(r => ({ ...r, createdAt: new Date().toISOString() })), { nguon: file.name || 'file Excel', xoaSoCu: xoaCuIn.checked });
    } else {
      for (const r of final) st.upsertItem(r);
    }
    toast(`Đã nạp ${fmt(final.length)} mã`, { kind: 'ok', ms: 4000 });
    paint();
  }

  /** Hỏi nạp danh sách cho chi nhánh nào. Trả về mã chi nhánh, hoặc null nếu hủy. */
  function chonChiNhanh({ mode, soMa, tong, chiTiet, macDinh = null, extra = null }) {
    return new Promise((resolve) => {
      let chosen = null;
      const hienTai = chiNhanh.current();
      const chon = macDinh || hienTai;
      const sel = el('select', { class: 'input' }, chiNhanh.list().map(b => {
        const o = el('option', { value: b.code, text: b.name });
        if (b.code === chon) o.selected = true;
        return o;
      }));
      const ghiChu = el('p', { class: 'small muted' });
      const veGhiChu = () => {
        const cu = st.items.all().length;
        const laHienTai = sel.value === hienTai;
        ghiChu.textContent = laHienTai
          ? `${chiNhanh.nameOf(sel.value)} đang có ${fmt(cu)} mã.`
          : `Sau khi nạp, màn hình chuyển sang ${chiNhanh.nameOf(sel.value)}.`;
      };
      sel.addEventListener('change', veGhiChu);
      veGhiChu();
      modal({
        title: mode === 'replace' ? 'Nạp danh sách cho chi nhánh' : 'Nạp thêm cho chi nhánh',
        body: [
          el('p', { style: 'margin-top:0', text: `Đọc được ${fmt(soMa)} mã, tổng số lượng sổ sách ${fmt(tong)}.` }),
          chiTiet ? el('p', { class: 'small muted', text: chiTiet }) : null,
          field({ label: 'Chi nhánh nhận danh sách', control: sel }),
          ghiChu,
          extra,
        ],
        actions: [
          { label: 'Hủy', class: 'btn-ghost' },
          { label: mode === 'replace' ? 'Thay danh sách' : 'Nạp thêm', class: mode === 'replace' ? 'btn-danger' : 'btn-primary', onClick: () => { chosen = sel.value; } },
        ],
        onClose: () => resolve(chosen),
      });
    });
  }

  if (typeof window !== 'undefined') window.__kiemke = { importExcel };

  function addManual() { editItem(null); }

  function editItem(row) {
    const codeIn = el('input', { class: 'input', value: row?.code ?? '', placeholder: 'Z39N065CCDC0003' });
    const nameIn = el('input', { class: 'input', value: row?.name ?? '', placeholder: 'Tên hàng' });
    const qtyIn = el('input', { class: 'input input-num', type: 'number', inputmode: 'numeric', value: String(row?.bookQty ?? 0) });
    const locIn = el('input', { class: 'input', value: row?.location ?? '', placeholder: 'Khu Bếp' });
    if (row) codeIn.readOnly = true;

    modal({
      title: row ? 'Sửa mã hàng' : 'Thêm mã hàng',
      body: [
        field({ label: 'Mã', control: codeIn, hint: row ? 'Mã không đổi được, vì số đã kiểm gắn theo mã.' : 'Bỏ trống thì app tự tạo mã từ tên.' }),
        field({ label: 'Tên hàng', control: nameIn }),
        el('div', { class: 'grid-2' }, [
          field({ label: 'Số lượng sổ sách', control: qtyIn }),
          field({ label: 'Vị trí', control: locIn }),
        ]),
      ],
      actions: [
        { label: 'Hủy', class: 'btn-ghost' },
        {
          label: row ? 'Lưu' : 'Thêm', class: 'btn-primary',
          onClick: () => {
            const name = nameIn.value.trim();
            if (!name) { toast('Nhập tên hàng', { kind: 'bad' }); return false; }
            const code = codeIn.value.trim();
            st.upsertItem({ code, name, bookQty: n(qtyIn.value, 0), location: locIn.value.trim() });
            ghi(row ? 'danhmuc.sua' : 'danhmuc.them', {
              code: code || row?.code || '',
              detail: name,
              truoc: row ? `${row.name}, sổ sách ${row.bookQty}` : null,
              sau: `${name}, sổ sách ${n(qtyIn.value, 0)}`,
            });
            toast(row ? 'Đã lưu' : 'Đã thêm mã', { kind: 'ok' });
            paint();
          },
        },
      ],
    });
  }

  async function deleteItem(row) {
    const ok = await confirm({
      title: 'Xóa mã khỏi danh mục',
      message: `Xóa "${row.name}" (${row.code})?`,
      detail: row.counted ? `Mã này đã kiểm ${fmt(row.counted)}. Các lần nhập sẽ vẫn còn trong lịch sử nhưng không còn đối chiếu được sổ sách.` : undefined,
      confirmLabel: 'Xóa', danger: true,
    });
    if (!ok) return;
    if (row.item) st.items.remove(row.item._id);
    ghi('danhmuc.xoa', { code: row.code, detail: row.name, truoc: `sổ sách ${row.bookQty}` });
    toast('Đã xóa', { kind: 'ok' });
    paint();
  }

  async function wipeList() {
    const t = st.totals();
    const ok = await confirm({
      title: 'Xóa toàn bộ danh mục',
      message: `Xóa hết ${fmt(st.items.size)} mã trong danh mục?`,
      detail: `Việc này không thể hoàn lại. ${t.entries ? `Số liệu đã kiểm (${fmt(t.entries)} lần nhập) vẫn được giữ, nhưng sẽ không còn sổ sách để đối chiếu.` : ''} Nên xuất Excel trước.`,
      confirmLabel: 'Xóa hết', danger: true,
    });
    if (!ok) return;
    const soMa = st.items.size;
    st.items.removeMany(st.items.all().map(i => i._id));
    ghi('danhmuc.xoahet', { so: soMa, detail: `xóa hết ${soMa} mã`, truoc: `${soMa} mã`, sau: '0 mã' });
    toast('Đã xóa danh mục', { kind: 'ok' });
    paint();
  }

  paint();
  const off = on('store:changed', ({ collection: c }) => {
    if (c !== 'adjust') paint();
    if (c === 'lists' || c === 'items' || c === 'counts' || c === 'branches') paintBranches();
  });
  const offB = on('branch:changed', () => { paintBranches(); paint(); });
  paintBranches();
  return () => { off(); offB(); onType.cancel?.(); };
}

export default MODULE;
