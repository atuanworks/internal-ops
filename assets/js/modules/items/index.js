// Danh mục: nạp danh sách từ Excel, xem, sửa, xóa.

import { el, clear, fmt, matchesAll, debounce, n, fold, STATUS } from '../../core/util.js';
import { toast, confirm, empty, panel, banner, modal, field } from '../../core/ui.js';
import * as excel from '../../core/excel.js';
import * as st from '../../domain/stocktake.js';
import { ghi } from '../../domain/activity.js';
import { on } from '../../core/bus.js';

const HEADER_SPEC = {
  code: ['ma tai san', 'ma ccdc', 'ma hang', 'ma san pham', 'ma vat tu', 'ma', 'code', 'sku'],
  name: ['ten tai san', 'ten hang', 'ten san pham', 'ten vat tu', 'dien giai', 'ten', 'name'],
  qty:  ['tong so luong', 'so luong', 'sl ton', 'ton kho', 'sl', 'so luong so sach', 'quantity', 'qty'],
  location: ['vi tri', 'khu vuc', 'noi dat', 'bo phan', 'phong', 'location'],
  unit: ['don vi', 'dvt', 'don vi tinh', 'unit'],
};

const MODULE = {
  id: 'danhmuc',
  title: 'Danh mục',
  short: 'Danh mục',
  icon: 'ph-list-dashes',
  order: 20,
  inTabBar: true,
  badge: () => st.items.size || null,
  mount,
};

/**
 * Dòng tổng kết cuối bảng ("TỔNG CỘNG", "Cộng", "Total") không phải hàng hóa.
 * Nhận ra bằng: không có mã tài sản, và tên là một trong các từ tổng kết.
 * Nếu nuốt nhầm dòng này thì tổng số lượng bị cộng gấp đôi.
 */
const TONG_KET = /^(tong|tong cong|tong so|tong so luong|cong|cong don|total|sum|subtotal|grand total)\b/;

function laDongTongKet(row) {
  if (String(row.code || '').trim()) return false;
  return TONG_KET.test(fold(String(row.name || '')).trim());
}

function mount({ view }) {
  let query = '';
  let host;

  const search = el('input', {
    class: 'input', type: 'search', placeholder: 'Tìm trong danh mục',
    'aria-label': 'Tìm trong danh mục', autocomplete: 'off',
  });
  const onType = debounce(() => { query = search.value.trim(); paint(); }, 140);
  search.addEventListener('input', onType);

  host = el('div', {});

  view.append(
    el('div', { class: 'stack' }, [
      panel({
        title: 'Nạp danh sách từ Excel',
        body: [
          el('p', { class: 'muted small', text: 'File cần có cột mã, tên hàng và số lượng sổ sách. App tự tìm đúng sheet và đúng dòng tiêu đề, nhận cả các tên cột như "Mã CCDC", "Tên tài sản", "SL tồn".' }),
          el('div', { class: 'row' }, [
            el('button', { class: 'btn btn-primary', type: 'button', onclick: () => importExcel({ mode: 'replace' }) },
              [el('i', { class: 'ph ph-upload-simple' }), 'Nạp file, thay danh sách']),
            el('button', { class: 'btn', type: 'button', onclick: () => importExcel({ mode: 'merge' }) },
              [el('i', { class: 'ph ph-plus' }), 'Nạp thêm vào danh sách']),
            el('button', { class: 'btn', type: 'button', onclick: addManual },
              [el('i', { class: 'ph ph-pencil-simple' }), 'Thêm tay một mã']),
          ]),
        ],
      }),
      el('section', { class: 'panel' }, [
        el('div', { class: 'panel-head' }, [
          el('h2', { text: 'Danh mục hàng' }),
          el('div', { class: 'row row-end' }, [
            el('div', { class: 'search-wrap', style: 'min-width:220px' }, [
              el('i', { class: 'ph ph-magnifying-glass' }), search,
            ]),
            el('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: wipeList },
              [el('i', { class: 'ph ph-trash' }), 'Xóa danh mục']),
          ]),
        ]),
        el('div', { class: 'panel-body flush' }, [host]),
      ]),
    ]),
  );

  function paint() {
    clear(host);
    const rows = st.summary();
    if (!rows.length) {
      host.append(empty({
        icon: 'ph-table',
        title: 'Danh mục đang trống',
        text: 'Nạp file Excel ở trên. Trong lúc chờ, người kiểm vẫn thêm được hàng mới ngay tại màn hình Kiểm kê.',
      }));
      return;
    }
    const shown = query
      ? rows.filter(r => matchesAll(`${r.code} ${r.name} ${r.location}`, query))
      : rows;

    if (!shown.length) {
      host.append(empty({ icon: 'ph-magnifying-glass', title: 'Không có mã nào khớp', text: `Không tìm thấy "${query}".` }));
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
      el('tbody', {}, shown.map(r => el('tr', {}, [
        el('td', { class: 'code', text: r.code }),
        el('td', {}, [
          el('div', { class: 'cell-title', text: r.name }),
          r.location ? el('div', { class: 'cell-sub', text: r.location }) : null,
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
      ]))),
      el('tfoot', {}, [
        el('tr', {}, [
          el('td', { colspan: '2', text: `${fmt(shown.length)} mã${query ? ` (lọc từ ${fmt(rows.length)})` : ''}` }),
          el('td', { class: 'n num', text: fmt(shown.reduce((s, r) => s + r.bookQty, 0)) }),
          el('td', { class: 'n num', text: fmt(shown.reduce((s, r) => s + r.counted, 0)) }),
          el('td', { colspan: '4', text: '' }),
        ]),
      ]),
    ]);
    host.append(el('div', { class: 'table-scroll', style: 'max-height:62vh;overflow-y:auto' }, [table]));
  }

  /* ---------- actions ---------- */

  // `file` để trống thì mở hộp thoại chọn file. Truyền sẵn file vào được
  // dùng khi kéo thả, và khi chạy thử tự động.
  async function importExcel({ mode, file = null }) {
    if (!file) file = await excel.pickFile();
    if (!file) return;
    let sheets;
    try {
      sheets = await excel.readWorkbook(file);
    } catch (err) {
      toast(err.message || 'Không đọc được file', { kind: 'bad', ms: 6000 });
      return;
    }

    // Pick the sheet whose header matches best.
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
      // No usable header: assume the first three columns and say so.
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

    // Clean up: drop empty rows, drop rows that are clearly a header repeat.
    records = records.filter(r => (r.code || r.name) && !/^(ma|ma tai san|code)$/i.test(r.code || ''));
    const tongKet = records.filter(laDongTongKet).length;
    records = records.filter(r => !laDongTongKet(r));
    if (!records.length) { toast('Không thấy dòng dữ liệu nào trong file', { kind: 'bad', ms: 5000 }); return; }

    // Merge duplicate codes by summing quantities, keeping every location.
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

    const proceed = await confirm({
      title: mode === 'replace' ? 'Thay toàn bộ danh mục' : 'Nạp thêm vào danh mục',
      message: `Đọc được ${fmt(final.length)} mã, tổng số lượng sổ sách ${fmt(totalQty)}.`,
      detail: [
        dupes ? `${dupes} dòng trùng mã đã được gộp lại và cộng số lượng.` : '',
        tongKet ? `Đã bỏ qua ${tongKet} dòng tổng cộng ở cuối bảng.` : '',
        assumed ? 'File không có dòng tiêu đề rõ ràng nên app hiểu cột 1 là Mã, cột 2 là Tên, cột 3 là Số lượng.' : '',
        mode === 'replace' ? 'Danh mục cũ sẽ bị thay. Số đã kiểm vẫn giữ nguyên theo mã.' : 'Mã đã có sẽ được cập nhật tên và số lượng.',
      ].filter(Boolean).join(' '),
      confirmLabel: mode === 'replace' ? 'Thay danh mục' : 'Nạp thêm',
      danger: mode === 'replace',
    });
    if (!proceed) return;

    if (mode === 'replace') {
      st.replaceItems(final.map(r => ({ ...r, createdAt: new Date().toISOString() })), { nguon: file.name || 'file Excel' });
    } else {
      for (const r of final) st.upsertItem(r);
    }
    toast(`Đã nạp ${fmt(final.length)} mã`, { kind: 'ok', ms: 4000 });
    paint();
  }

  // Cho phép chạy thử tự động: window.__kiemke.importExcel({ mode, file })
  if (typeof window !== 'undefined') window.__kiemke = { importExcel };

  function addManual() { editItem(null); }

  function editItem(row) {
    const codeIn = el('input', { class: 'input', value: row?.code ?? '', placeholder: 'Z39N065CCDC0003' });
    const nameIn = el('input', { class: 'input', value: row?.name ?? '', placeholder: 'Tên hàng' });
    const qtyIn  = el('input', { class: 'input input-num', type: 'number', inputmode: 'numeric', value: String(row?.bookQty ?? 0) });
    const locIn  = el('input', { class: 'input', value: row?.location ?? '', placeholder: 'Khu Bếp' });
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
  const off = on('store:changed', ({ collection }) => { if (collection !== 'adjust') paint(); });
  return () => { off(); onType.cancel?.(); };
}

export default MODULE;
