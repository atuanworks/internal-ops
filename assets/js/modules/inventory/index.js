// Kiểm kê: tìm nhanh, đếm gọn 1 chạm, xử lý mã cùng tên, lịch sử nhập rõ người & quyền sở hữu.

import { on } from '../../core/bus.js';
import * as auth from '../../core/auth.js';
import * as config from '../../core/config.js';
import * as people from '../../core/people.js';
import { go } from '../../core/registry.js';
import { avatar, banner, confirm, empty, field, modal, pills, prompt, toast } from '../../core/ui.js';
import { clear, debounce, el, fmt, fmtDateTime, fmtTime, n, STATUS } from '../../core/util.js';
import * as st from '../../domain/stocktake.js';
import * as chiNhanh from '../../domain/branches.js';


const MODULE = {
  id: 'kiemke',
  title: 'Kiểm kê',
  short: 'Kiểm kê',
  icon: 'ph-list-magnifying-glass',
  order: 10,
  inTabBar: true,
  badge: () => {
    const t = st.totals();
    return t.items ? `${t.checked}/${t.items}` : null;
  },
  mount,
};

function mount({ view, params }) {
  let query = String(params?.q || '').trim();
  let statusFilter = params?.filter || 'all';
  let listHost, recentHost, statsHost, filterHost;
  const skipPromptKeys = new Set();
  const expandedHistoryCodes = new Set();
  let frozenOrder = null;   // giữ nguyên thứ tự dòng khi vừa nhập, không cho nhảy lung tung
  let detailCode = null;    // mã đang mở ở khung chi tiết
  const LIST_LIMIT = 200;

  const searchInput = el('input', {
    class: 'input',
    type: 'search',
    value: query,
    placeholder: window.matchMedia('(max-width: 560px)').matches ? 'Tìm mã, tên, vị trí...' : 'Gõ mã, tên hàng hoặc vị trí (không cần dấu)...',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    enterkeyhint: 'search',
    'aria-label': 'Tìm mã hoặc tên hàng',
  });

  const clearBtn = el('button', {
    class: 'btn btn-icon btn-ghost clear', type: 'button', hidden: !query,
    'aria-label': 'Xóa ô tìm kiếm',
    onclick: () => {
      searchInput.value = '';
      query = '';
      clearBtn.hidden = true;
      searchInput.focus();
      paintList({ reorder: true });
    },
  }, [el('i', { class: 'ph ph-x' })]);

  const onType = debounce(() => {
    query = searchInput.value.trim();
    clearBtn.hidden = !query;
    paintList({ reorder: true });
  }, 140);
  searchInput.addEventListener('input', onType);

  const addBtn = el('button', {
    class: 'btn btn-soft btn-add-adhoc', type: 'button',
    onclick: () => addAdhoc(query),
    title: 'Thêm hàng ngoài danh sách', 'aria-label': 'Thêm hàng mới',
  }, [el('i', { class: 'ph ph-plus-circle' }), el('span', { class: 'btn-label', text: 'Thêm hàng mới' })]);

  const jumpRecentBtn = el('button', {
    class: 'btn btn-ghost btn-sm inv-recent-toggle', type: 'button',
    onclick: () => recentHost.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  }, [el('i', { class: 'ph ph-clock-counter-clockwise' }), 'Vừa nhập']);

  statsHost = el('div', {});
  const roundHost = el('div', {});
  filterHost = el('div', {});
  listHost = el('div', { class: 'inv-table', role: 'list' });

  // Khung chi tiết: bên phải trên máy tính, trượt từ dưới lên trên điện thoại.
  const drawerBody = el('div', { class: 'inv-drawer-body' });
  const drawerBackdrop = el('div', { class: 'inv-drawer-backdrop', hidden: true, onclick: () => closeDetail() });
  const drawer = el('aside', { class: 'inv-drawer', hidden: true, 'aria-label': 'Chi tiết mã hàng' }, [
    el('div', { class: 'inv-drawer-head' }, [
      el('span', { class: 'inv-drawer-grip', 'aria-hidden': 'true' }),
      el('b', { text: 'Chi tiết' }),
      el('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'aria-label': 'Đóng', onclick: () => closeDetail() }, [el('i', { class: 'ph ph-x' })]),
    ]),
    drawerBody,
  ]);
  let searchPanel = null;
  const onEsc = (e) => { if (e.key === 'Escape' && detailCode && !document.querySelector('dialog[open]')) closeDetail(); };
  document.addEventListener('keydown', onEsc);
  recentHost = el('aside', { class: 'inv-aside' });

  view.append(
    el('div', { class: 'stack' }, [
      branchBanner(),
      listBanner(),
      whoBanner(),
      expiryBanner(),
      roundHost,
      statsHost,
      el('div', { class: 'inv-layout' }, [
        el('div', { class: 'inv-main' }, [
          searchPanel = el('section', { class: 'search-panel' }, [
            el('div', { class: 'search-row' }, [
              el('div', { class: 'search-wrap' }, [
                el('i', { class: 'ph ph-magnifying-glass' }),
                searchInput,
                clearBtn,
              ]),
              addBtn,
              jumpRecentBtn,
            ]),
            filterHost,
          ]),
          listHost,
        ]),
        recentHost,
      ]),
    ]),
    drawerBackdrop,
    drawer,
  );

  function paintStats() {
    const t = st.totals();
    const pct = t.items ? Math.round(t.progress * 100) : 0;
    clear(statsHost);
    statsHost.append(
      el('section', { class: 'inv-strip' }, [
        el('div', { class: 'inv-strip-progress' }, [
          el('div', { class: 'row', style: 'justify-content:space-between;gap:8px' }, [
            el('span', { class: 'inv-stat-label', text: 'Tiến độ kiểm kê' }),
            el('span', { class: 'small num', style: 'font-weight:700', text: `${fmt(t.checked)}/${fmt(t.items)} mã (${pct}%)` }),
          ]),
          el('div', { class: 'meter meter-sm', style: 'margin-top:8px' }, [
            el('span', { style: `width:${pct}%;background:var(--c-ok)` }),
          ]),
          el('div', { class: 'inv-stat-sub', text: t.items ? `Còn ${fmt(t.none)} mã chưa đếm` : 'Chưa nạp danh mục' }),
        ]),
        el('div', { class: 'inv-strip-more' }, [
          el('div', { class: 'inv-stat-label', text: 'Số đếm được' }),
          el('div', { class: 'inv-stat-val', text: fmt(t.counted) }),
          el('div', { class: 'inv-stat-sub', text: `Sổ sách ${fmt(t.book)}` }),
        ]),
        el('div', { class: 'inv-strip-more' }, [
          el('div', { class: 'inv-stat-label', text: 'Chênh lệch' }),
          el('div', {
            class: 'inv-stat-val',
            style: t.diff === 0 ? 'color:var(--ok-fg)' : t.diff > 0 ? 'color:var(--over-fg)' : 'color:var(--low-fg)',
            text: (t.diff > 0 ? '+' : '') + fmt(t.diff),
          }),
          el('div', { class: 'inv-stat-sub', text: t.diff === 0 ? 'Khớp sổ sách' : t.diff > 0 ? 'Nhiều hơn sổ sách' : 'Ít hơn sổ sách' }),
        ]),
        el('div', { class: 'inv-strip-more' }, [
          el('div', { class: 'inv-stat-label', text: 'Hư hủy' }),
          el('div', { class: 'inv-stat-val', style: t.damaged ? 'color:var(--dmg-fg)' : '', text: fmt(t.damaged) }),
          el('div', { class: 'inv-stat-sub', text: t.withNote ? `${fmt(t.withNote)} mã có ghi chú` : 'Chưa ghi nhận' }),
        ]),
      ]),
    );
  }

  function applyStatusFilter(rows, sameNames) {
    switch (statusFilter) {
      case 'none': return rows.filter(r => r.status === 'none');
      case 'low': return rows.filter(r => r.status === 'low');
      case 'ok': return rows.filter(r => r.status === 'ok');
      case 'over': return rows.filter(r => r.status === 'over' || r.status === 'adhoc');
      case 'recount': return rows.filter(st.needsRecount);
      case 'dupes': return rows.filter(r => {
        const k = st.nameKey(r.name);
        return k && sameNames.has(k);
      });
      default: return rows;
    }
  }

  function paintFilters(allRows, sameNames) {
    clear(filterHost);
    const dupeCount = allRows.filter(r => {
      const k = st.nameKey(r.name);
      return k && sameNames.has(k);
    }).length;

    const recountCount = allRows.filter(st.needsRecount).length;
    const opts = [
      { value: 'all', label: 'Tất cả', count: allRows.length },
      { value: 'none', label: 'Chưa kiểm', count: allRows.filter(r => r.status === 'none').length },
      { value: 'low', label: 'Đang thiếu', count: allRows.filter(r => r.status === 'low').length },
      { value: 'ok', label: 'Đã đủ', count: allRows.filter(r => r.status === 'ok').length },
      { value: 'over', label: 'Thừa / Mới', count: allRows.filter(r => r.status === 'over' || r.status === 'adhoc').length },
      ...(recountCount ? [{ value: 'recount', label: 'Cần đếm lại', count: recountCount }] : []),
      ...(dupeCount ? [{ value: 'dupes', label: 'Cùng tên khác mã', count: dupeCount }] : []),
    ];

    if (statusFilter === 'dupes' && !dupeCount) statusFilter = 'all';
    if (statusFilter === 'recount' && !recountCount) statusFilter = 'all';

    filterHost.append(pills(opts, {
      value: statusFilter,
      onChange: (v) => { statusFilter = v; paintList({ reorder: true }); },
    }));
  }

  function paintList({ reorder = false, focusAfter = null, focusCode = null } = {}) {
    clear(listHost);
    const allRows = st.summary();
    const sameNames = st.sameNameMap(allRows);
    paintFilters(allRows, sameNames);

    const filteredPool = applyStatusFilter(allRows, sameNames);
    let rows = st.searchItems(query, { limit: Infinity, rows: filteredPool });

    // Giữ thứ tự đang hiện để các dòng khác không nhảy lung tung, nhưng món
    // đã kiểm (ai nhập cũng vậy, kể cả máy khác vừa đồng bộ về) luôn nằm dưới
    // mọi món chưa kiểm, theo thứ tự nhập. Món chưa kiểm giữ nguyên chỗ.
    // Thứ tự xếp lại từ đầu khi tìm kiếm, đổi bộ lọc hoặc mở lại màn hình.
    if (!reorder && frozenOrder) {
      const pos = new Map(frozenOrder.map((c, i) => [c, i]));
      const at = (r) => pos.get(r.code) ?? 1e9;
      rows = rows.slice().sort((a, b) => {
        const da = a.entries > 0, db = b.entries > 0;
        if (da !== db) return da ? 1 : -1;
        if (!da) return at(a) - at(b);
        return String(a.lastAt || '').localeCompare(String(b.lastAt || '')) || at(a) - at(b);
      });
    }
    const total = rows.length;
    rows = rows.slice(0, LIST_LIMIT);
    frozenOrder = rows.map(r => r.code);

    if (!st.items.size) {
      listHost.append(empty({
        icon: 'ph-clipboard-text',
        title: 'Chưa có danh sách hàng',
        text: 'Nạp danh sách từ file Excel ở mục Danh mục, hoặc bấm Thêm hàng mới để kiểm trước rồi đối chiếu sau.',
        action: { label: 'Mở Danh mục', icon: 'ph-arrow-right', onClick: () => go('kiemke/danhmuc') },
      }));
      paintDetail();
      return;
    }
    if (!rows.length) {
      const msg = query
        ? `Không có mã hoặc tên nào khớp "${query}"${statusFilter !== 'all' ? ' trong bộ lọc hiện tại' : ''}.`
        : 'Không có mã nào trong bộ lọc này.';
      listHost.append(empty({
        icon: 'ph-magnifying-glass',
        title: 'Không tìm thấy mã nào',
        text: msg,
        action: query
          ? { label: 'Thêm hàng mới', icon: 'ph-plus-circle', onClick: () => addAdhoc(query) }
          : { label: 'Xem tất cả', icon: 'ph-funnel-x', onClick: () => { statusFilter = 'all'; paintList({ reorder: true }); } },
      }));
      paintDetail();
      return;
    }

    listHost.append(el('div', { class: 'inv-row inv-head', 'aria-hidden': 'true' }, [
      el('span', { class: 'r-code', text: 'Mã' }),
      el('span', { class: 'r-name', text: 'Tên hàng' }),
      el('span', { class: 'r-loc', text: 'Vị trí' }),
      el('span', { class: 'r-num', text: 'Sổ sách' }),
      el('span', { class: 'r-num', text: 'Đã kiểm' }),
      el('span', { class: 'r-status', text: 'Tình trạng' }),
      el('span', { class: 'r-input', text: 'Nhập thêm' }),
      el('span', { class: 'r-who', text: 'Người kiểm' }),
      el('span', { class: 'r-caret' }),
    ]));
    for (const row of rows) listHost.append(rowEl(row, sameNames));
    if (total > rows.length) {
      listHost.append(el('div', { class: 'inv-more small muted', text: `Đang hiện ${fmt(rows.length)} / ${fmt(total)} mã. Gõ tìm hoặc chọn bộ lọc để thấy các mã còn lại.` }));
    }

    if (focusAfter) focusNextInput(focusAfter);
    if (focusCode) focusInputOf(focusCode);
    paintDetail();
  }

  /** Nhãn tình trạng có số: "Thừa 194", "Thiếu 2", "Đủ", "Chưa kiểm". */
  function statusText(row) {
    const diff = row.counted - row.bookQty;
    if (row.counted === 0) return 'Chưa kiểm';
    if (row.adhoc) return 'Ngoài danh sách';
    if (diff > 0) return `Thừa ${fmt(diff)}`;
    if (diff < 0) return `Thiếu ${fmt(-diff)}`;
    return 'Đủ';
  }

  /**
   * Ghi một lần nhập cho một mã. Mã có hàng cùng tên khác mã thì hỏi trước
   * như ở thẻ chi tiết. after() chạy khi đã lưu xong.
   */
  /** Món vừa nhập xuống cuối danh sách, món chưa kiểm nổi lên để đếm tiếp. */
  function sinkToEnd(code) {
    if (!frozenOrder || !code) return;
    const i = frozenOrder.indexOf(code);
    if (i < 0) return;
    frozenOrder.splice(i, 1);
    frozenOrder.push(code);
  }

  function baoDaNhap(row, ok, dmg, note) {
    const parts = [];
    if (ok) parts.push(`${ok > 0 ? '+' : ''}${fmt(ok)}`);
    if (dmg) parts.push(`${fmt(dmg)} hư`);
    if (!ok && !dmg && note) parts.push('ghi chú');
    toast(`Đã nhập thành công: ${row.name} ${parts.join(' · ')}`.trim(), { kind: 'ok', ms: 2200 });
  }

  function ghiSo(row, sameNames, { ok = 0, dmg = 0, note = '' }, after) {
    if (st.isClosed()) { toast('Đợt kiểm đã chốt, chỉ xem được. Quản lý mở lại nếu cần sửa.', { kind: 'bad', ms: 3500 }); return; }
    const key = st.nameKey(row.name);
    const peers = key ? (sameNames?.get(key) || []).filter(r => r.code !== row.code) : [];
    if (peers.length && !skipPromptKeys.has(key)) {
      openSameNameModal({ row, peers, initial: { ok, dmg, note }, fromSubmit: true, onSaved: (savedCurrent) => { if (savedCurrent) sinkToEnd(row.code); after?.(); } });
      return;
    }
    if (!st.addCount(row.code, { ok, damaged: dmg, note })) return;
    baoDaNhap(row, ok, dmg, note);
    sinkToEnd(row.code);
    after?.();
  }

  /** Đưa con trỏ xuống ô nhập của dòng kế tiếp sau mã vừa nhập. */
  function focusNextInput(code) {
    requestAnimationFrame(() => {
      const inputs = [...listHost.querySelectorAll('.row-qty')];
      const i = inputs.findIndex(x => x.dataset.code === code);
      const next = i >= 0 ? inputs[i + 1] : inputs[Math.min(lastFocusIndex, inputs.length - 1)];
      if (!next) return;
      next.focus({ preventScroll: true });
      next.closest('.inv-row')?.scrollIntoView({ block: 'nearest' });
    });
  }
  let lastFocusIndex = 0;

  /** Đưa con trỏ vào ô nhập của một mã cụ thể. */
  function focusInputOf(code) {
    requestAnimationFrame(() => {
      const inp = [...listHost.querySelectorAll('.row-qty')].find(x => x.dataset.code === code);
      if (!inp) return;
      inp.focus({ preventScroll: true });
      inp.closest('.inv-row')?.scrollIntoView({ block: 'nearest' });
    });
  }

  /** Một dòng trong bảng. Bấm vào dòng mở chi tiết, gõ số + Enter để nhập nhanh. */
  function rowEl(row, sameNames) {
    const key = st.nameKey(row.name);
    const peerCount = key ? Math.max(0, (sameNames?.get(key) || []).length - 1) : 0;
    const entries = row.counted > 0 ? st.entriesFor(row.code) : [];
    const last = entries[0];
    const nguoi = [...new Set(entries.map(e => e.by || 'Không rõ'))];

    const locked = st.isClosed() || !st.canCount();
    const qtyIn = el('input', {
      class: 'input row-qty', type: 'number', inputmode: 'numeric', step: '1',
      placeholder: locked ? '—' : '+ số', enterkeyhint: 'next',
      disabled: locked ? '' : null,
      'aria-label': `Nhập thêm số đếm cho ${row.name}`,
      'data-code': row.code,
    });
    qtyIn.addEventListener('click', e => e.stopPropagation());
    qtyIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const v = Math.round(n(qtyIn.value, 0));
        const inputs = [...listHost.querySelectorAll('.row-qty')];
        lastFocusIndex = Math.max(0, inputs.indexOf(qtyIn));
        if (!v) { focusNextInput(row.code); return; }
        const nextCode = inputs[inputs.indexOf(qtyIn) + 1]?.dataset.code || null;
        ghiSo(row, sameNames, { ok: v }, () => { paintStats(); paintRecent(); paintList({ focusCode: nextCode }); });
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const inputs = [...listHost.querySelectorAll('.row-qty')];
        const i = inputs.indexOf(qtyIn) + (e.key === 'ArrowDown' ? 1 : -1);
        inputs[i]?.focus();
        inputs[i]?.closest('.inv-row')?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Escape') {
        qtyIn.value = ''; qtyIn.blur();
      }
    });

    const open = () => openDetail(row.code);
    return el('div', {
      class: `inv-row status-${row.status}${row.counted > 0 ? ' is-counted' : ''}${row.entries > 0 ? ' is-done' : ''}${detailCode === row.code ? ' is-open' : ''}`,
      role: 'listitem', tabindex: '0',
      'data-code': row.code,
      onclick: open,
      onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); open(); } },
    }, [
      // Đã có người nhập số (thừa, thiếu hay đủ đều vậy): nhãn ở góc phải trên.
      row.entries > 0 ? el('span', { class: 'r-done', title: 'Mã này đã có người kiểm' }, [
        el('i', { class: 'ph-bold ph-check', 'aria-hidden': 'true' }), 'Đã kiểm',
      ]) : null,
      el('span', { class: 'r-code mono', text: row.code }),
      el('div', { class: 'r-name' }, [
        el('span', { class: 'r-title', text: row.name, title: row.name }),
        peerCount ? el('span', { class: 'r-peers', title: `${peerCount} mã khác cùng tên` }, [el('i', { class: 'ph ph-stack' }), String(peerCount)]) : null,
        st.needsRecount(row) ? el('span', { class: 'r-recount', title: 'Lệch hơn 10% so với sổ sách, nên có người đếm lại' }, [el('i', { class: 'ph-bold ph-flag' }), 'Cần đếm lại']) : null,
        el('span', { class: 'r-sub' }, [
          el('span', { class: 'mono', text: row.code }),
          row.location ? el('span', { text: ` · ${row.location}` }) : null,
        ]),
      ]),
      el('span', { class: 'r-loc', text: row.location || '' }),
      el('span', { class: 'r-num num', text: row.adhoc ? '—' : fmt(row.bookQty) }),
      el('span', { class: 'r-num num r-counted', text: fmt(row.counted) }),
      el('span', { class: 'r-status' }, [
        el('span', { class: `chip ${STATUS[row.status].chip}`, text: statusText(row) }),
        el('span', { class: 'r-ratio num', text: row.adhoc ? fmt(row.counted) : `${fmt(row.counted)}/${fmt(row.bookQty)}` }),
      ]),
      el('span', { class: 'r-input' }, [qtyIn]),
      el('span', { class: 'r-who', title: nguoi.join(', ') }, last ? [
        el('i', { class: 'ph-bold ph-check-circle' }),
        el('span', { class: 'r-who-name', text: nguoi.length > 1 ? `${nguoi[0]} +${nguoi.length - 1}` : nguoi[0] }),
        el('span', { class: 'r-who-time', text: fmtTime(last.at) }),
      ] : []),
      el('i', { class: 'ph ph-caret-right r-caret', 'aria-hidden': 'true' }),
    ]);
  }

  function openDetail(code) {
    detailCode = code;
    drawer.hidden = false;
    drawerBackdrop.hidden = false;
    document.body.classList.add('inv-drawer-open');
    for (const r of listHost.querySelectorAll('.inv-row.is-open')) r.classList.remove('is-open');
    listHost.querySelector(`.inv-row[data-code="${CSS.escape(code)}"]`)?.classList.add('is-open');
    paintDetail();
  }

  // Điện thoại: ngăn chi tiết che gần hết màn hình. Nhập xong thì đóng luôn
  // để nhân viên thấy danh sách và bấm món kế tiếp, khỏi bấm X mỗi lần.
  const laDienThoai = () => window.matchMedia('(max-width: 760px)').matches;
  function dongTrenDienThoai() {
    if (laDienThoai() && detailCode) closeDetail({ giuViTri: true });
  }

  function closeDetail({ giuViTri = false } = {}) {
    const code = detailCode;
    detailCode = null;
    drawer.hidden = true;
    drawerBackdrop.hidden = true;
    document.body.classList.remove('inv-drawer-open');
    clear(drawerBody);
    const r = code && listHost.querySelector(`.inv-row[data-code="${CSS.escape(code)}"]`);
    if (r) {
      r.classList.remove('is-open');
      if (giuViTri) { r.classList.add('is-flash'); setTimeout(() => r.classList.remove('is-flash'), 900); }
      else r.focus({ preventScroll: true });
    }
  }

  function paintDetail() {
    if (!detailCode) return;
    const allRows = st.summary();
    const row = allRows.find(r => r.code === detailCode);
    if (!row) { closeDetail(); return; }
    clear(drawerBody);
    drawerBody.append(card(row, st.sameNameMap(allRows)));
  }

  function paintRecent() {
    clear(recentHost);
    const recent = st.recentEntries(12);
    jumpRecentBtn.textContent = '';
    jumpRecentBtn.append(...[
      el('i', { class: 'ph ph-clock-counter-clockwise' }),
      el('span', { class: 'btn-label', text: recent.length ? `Vừa nhập (${recent.length})` : 'Vừa nhập' }),
      recent.length ? el('span', { class: 'btn-count', text: String(recent.length) }) : null,
    ].filter(Boolean));
    jumpRecentBtn.setAttribute('aria-label', recent.length ? `Vừa nhập (${recent.length})` : 'Vừa nhập');

    if (!recent.length) {
      recentHost.append(el('section', { class: 'panel' }, [
        el('div', { class: 'panel-head' }, [el('h2', { text: 'Vừa nhập gần đây' })]),
        el('div', { class: 'panel-body' }, [
          el('p', { class: 'muted small', style: 'margin:0', text: 'Các lần đếm mới nhất sẽ hiện ngay tại đây. Dữ liệu này chỉ xem, không được chỉnh sửa.' }),
        ]),
      ]));
      return;
    }

    const list = el('div', { class: 'feed' });
    for (const entry of recent) list.append(feedRow(entry));

    recentHost.append(el('section', { class: 'panel' }, [
      el('div', { class: 'panel-head' }, [
        el('h2', { text: 'Vừa nhập gần đây' }),
        el('span', { class: 'panel-note', text: `${fmt(recent.length)} lần` }),
      ]),
      el('div', { class: 'panel-body flush' }, [list]),
    ]));
  }

  function feedRow(entry) {
    const item = st.itemByCode(entry.code);
    const canEdit = false; // Khóa chỉnh sửa để đảm bảo tính nhất quán dữ liệu

    let qtyControl;
    // Luôn hiển thị read-only, không cho chỉnh sửa
    qtyControl = el('span', {
      class: 'feed-qty-ro num',
      title: 'Lịch sử nhập không được chỉnh sửa',
      text: `${fmt(entry.ok ?? 0)} đủ`,
    });

    return el('div', { class: `feed-row${canEdit ? ' feed-mine' : ''}` }, [
      avatar(people.de(entry.byId, entry.by), { size: 30, title: entry.by || '' }),

      el('div', { class: 'feed-main' }, [
        el('div', { class: 'feed-line' }, [
          el('b', { class: 'feed-name', text: item?.name || entry.code }),
          el('span', { class: 'feed-code', text: entry.code }),
        ]),
        el('div', { class: 'feed-meta' }, [
          el('span', { class: 'feed-who', text: canEdit ? 'Bạn' : (entry.by || 'Không rõ') }),
          el('span', { class: 'feed-dot', text: '·' }),
          el('span', { class: 'feed-time', text: fmtTime(entry.at), title: nhanDayDu(entry) }),
          entry.editedAt ? el('span', { class: 'feed-edited', title: nhanDayDu(entry) }, [
            el('i', { class: 'ph ph-pencil-simple' }), ' đã sửa',
          ]) : null,
        ]),
        entry.note ? el('div', { class: 'feed-note' }, [
          el('i', { class: 'ph ph-note' }), el('span', { text: entry.note }),
        ]) : null,
      ]),

      el('div', { class: 'feed-right' }, [
        el('div', { class: 'feed-nums' }, [
          qtyControl,
          entry.damaged
            ? el('span', { class: 'feed-dmg', text: `+${fmt(entry.damaged)} hư` })
            : null,
        ]),
        // Không hiển thị nút xóa - khóa hoàn toàn để đảm bảo tính nhất quán
      ]),
    ]);
  }

  async function xoaLanNhap(entry, item) {
    if (!st.canModifyEntry(entry)) {
      toast('Chỉ người nhập mới được xóa lần nhập này', { kind: 'bad' });
      return;
    }
    const okDel = await confirm({
      title: 'Xóa lần nhập',
      message: `Xóa lần nhập ${fmt(entry.ok)}${entry.damaged ? ` + ${fmt(entry.damaged)} hư` : ''} của ${item?.name || entry.code}?`,
      detail: `Do ${entry.by || 'không rõ'} nhập lúc ${fmtDateTime(entry.at)}. Số kiểm sẽ bị trừ lại tương ứng.`,
      confirmLabel: 'Xóa', danger: true,
    });
    if (!okDel) return;
    if (!st.removeCount(entry._id)) {
      toast('Không thể xóa lần nhập của người khác', { kind: 'bad' });
      return;
    }
    toast('Đã xóa lần nhập', { kind: 'ok' });
    paintAll();
  }

  function paintAll() { paintRound(); paintStats(); paintList(); paintRecent(); }

  /** Dải báo đợt kiểm đã chốt (chỉ xem), kèm nút mở lại cho quản lý. */
  function paintRound() {
    clear(roundHost);
    const info = st.closedInfo();
    addBtn.disabled = Boolean(info) || !st.canAddItem();
    view.classList.toggle('inv-locked', Boolean(info));
    if (!info) return;
    roundHost.append(el('div', { class: 'round-lock' }, [
      el('i', { class: 'ph-bold ph-lock-simple' }),
      el('div', { class: 'round-lock-text' }, [
        el('b', { text: 'Đợt kiểm đã chốt' }),
        el('span', { text: ` lúc ${fmtDateTime(info.at)} bởi ${info.by}. Số liệu chỉ xem, không nhập hay sửa được nữa.` }),
      ]),
      st.canClose() ? el('button', { class: 'btn btn-sm', type: 'button', onclick: moLai }, [
        el('i', { class: 'ph ph-lock-simple-open' }), 'Mở lại đợt kiểm',
      ]) : null,
    ]));
  }

  async function moLai() {
    const ly = await prompt({
      title: 'Mở lại đợt kiểm',
      label: 'Lý do mở lại (ghi vào nhật ký)',
      placeholder: 'Ví dụ: đếm sót kho B, cần kiểm lại',
      confirmLabel: 'Mở lại',
    });
    if (ly === null) return;
    if (st.reopenRound(ly)) { toast('Đã mở lại đợt kiểm. Mọi người nhập tiếp được.', { kind: 'ok' }); paintAll(); }
  }

  /* ---------- Card & Same-name modal ---------- */

  /**
   * Đếm lại một món. Ví dụ: đã ghi 10, đếm lại chỉ còn 9.
   * Người kiểm gõ 9, app tự ghi -1 kèm ghi chú "Đếm lại: 10 → 9".
   */
  function openRecount(row) {
    const totalIn = el('input', {
      class: 'input input-num recount-input', type: 'number', inputmode: 'numeric',
      min: '0', step: '1', value: String(row.counted),
      'aria-label': `Số đếm lại của ${row.name}`,
    });
    const noteIn = el('input', { class: 'input', placeholder: 'Lý do nếu có (đếm sót, nhập trùng, chuyển kho...)' });
    const preview = el('div', { class: 'recount-preview' });

    const paintPreview = () => {
      const target = Math.max(0, Math.round(n(totalIn.value, 0)));
      const delta = target - row.counted;
      clear(preview);
      if (totalIn.value === '' || delta === 0) {
        preview.className = 'recount-preview';
        preview.append(el('span', { text: 'Bằng số đã ghi, không có gì thay đổi.' }));
        return;
      }
      preview.className = `recount-preview ${delta < 0 ? 'is-minus' : 'is-plus'}`;
      preview.append(
        el('span', { class: 'num', text: fmt(row.counted) }),
        el('i', { class: 'ph ph-arrow-right' }),
        el('b', { class: 'num', text: fmt(target) }),
        el('span', { class: 'recount-delta num', text: `${delta > 0 ? '+' : '−'}${fmt(Math.abs(delta))}` }),
        el('span', { class: 'small', text: delta < 0 ? `sẽ trừ ${fmt(-delta)}` : `sẽ cộng thêm ${fmt(delta)}` }),
      );
    };
    totalIn.addEventListener('input', paintPreview);
    paintPreview();

    const luu = () => {
      const target = Math.max(0, Math.round(n(totalIn.value, 0)));
      const rec = st.recount(row.code, target, { note: noteIn.value });
      if (!rec) { toast('Số đếm lại bằng số đã ghi', { ms: 1800 }); return; }
      const delta = rec.ok;
      toast(`${row.name}: ${fmt(row.counted)} → ${fmt(target)} (${delta > 0 ? '+' : '−'}${fmt(Math.abs(delta))})`, { kind: 'ok' });
      paintAll();
    };
    let hop = null;
    totalIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); luu(); hop?.close(); } });

    hop = modal({
      title: `Đếm lại: ${row.name}`,
      body: [
        el('p', { class: 'small muted', style: 'margin-top:0' }, [
          `Đã ghi ${fmt(row.counted)}${row.bookQty ? ` / sổ sách ${fmt(row.bookQty)}` : ''}. Gõ số đếm được lần này, app ghi thêm phần chênh lệch. Số cũ của mọi người vẫn giữ trong lịch sử.`,
        ]),
        field({ label: 'Đếm lại được', control: totalIn }),
        preview,
        field({ label: 'Lý do', control: noteIn }),
      ],
      actions: [
        { label: 'Hủy', class: 'btn-ghost' },
        { label: 'Lưu số đếm lại', class: 'btn-primary', onClick: luu },
      ],
    });
    setTimeout(() => { totalIn.focus(); totalIn.select(); }, 60);
  }

  function card(row, sameNames) {
    const satisfied = row.bookQty > 0 && row.counted >= row.bookQty;
    const remaining = row.bookQty > row.counted ? row.bookQty - row.counted : 0;
    const rowNameKey = st.nameKey(row.name);
    const group = rowNameKey ? (sameNames?.get(rowNameKey) || []) : [];
    const peers = group.filter(r => r.code !== row.code);

    const okIn = el('input', {
      class: 'input input-num', type: 'number', inputmode: 'numeric',
      value: '1', step: '1', 'aria-label': `Số lượng đủ của ${row.name}`,
    });
    const dmgIn = el('input', {
      class: 'input input-num', type: 'number', inputmode: 'numeric',
      placeholder: '0', step: '1', 'aria-label': `Số lượng hư của ${row.name}`,
    });
    const noteIn = el('input', {
      class: 'input', type: 'text',
      placeholder: 'Ghi chú (vỡ, sai tên, vị trí...)',
      'aria-label': `Ghi chú của ${row.name}`,
    });

    const saveSingle = ({ ok, dmg, note }) => {
      if (!st.addCount(row.code, { ok, damaged: dmg, note })) return;
      baoDaNhap(row, ok, dmg, note);
      sinkToEnd(row.code);
      okIn.value = '1'; dmgIn.value = '';
      addLabel();
      paintAll();
      dongTrenDienThoai();
    };

    const submit = () => {
      const ok = n(okIn.value, 0);
      const dmg = n(dmgIn.value, 0);
      const note = noteIn.value.trim();
      if (ok === 0 && dmg === 0 && !note) {
        toast('Nhập số lượng hoặc ghi chú trước khi cộng', { kind: 'bad' });
        okIn.focus();
        return;
      }
      if (peers.length && !skipPromptKeys.has(rowNameKey)) {
        openSameNameModal({
          row,
          peers,
          initial: { ok, dmg, note },
          fromSubmit: true,
          onSaved: (savedCurrent) => {
            if (savedCurrent) { okIn.value = '1'; dmgIn.value = ''; addLabel(); sinkToEnd(row.code); }
            paintAll();
            if (savedCurrent) dongTrenDienThoai();
          },
        });
        return;
      }
      saveSingle({ ok, dmg, note });
    };

    for (const input of [okIn, dmgIn, noteIn]) {
      input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    }

    const addButton = el('button', {
      class: 'btn btn-primary card-submit-btn', type: 'button', onclick: submit,
    }, [el('i', { class: 'ph ph-plus' }), el('span', { text: 'Nhập' })]);

    function addLabel() {
      const negative = n(okIn.value, 0) < 0;
      addButton.classList.toggle('btn-danger', negative);
      addButton.classList.toggle('btn-primary', !negative);
      addButton.querySelector('span').textContent = negative ? 'Trừ' : 'Nhập';
      addButton.querySelector('i').className = negative ? 'ph ph-minus' : 'ph ph-plus';
    }
    okIn.addEventListener('input', addLabel);

    const stepMinus = el('button', {
      class: 'stepper-btn', type: 'button', 'aria-label': 'Giảm 1',
      onclick: () => { okIn.value = String(n(okIn.value, 0) - 1); addLabel(); },
    }, [el('i', { class: 'ph ph-minus' })]);

    const stepPlus = el('button', {
      class: 'stepper-btn', type: 'button', 'aria-label': 'Tăng 1',
      onclick: () => { okIn.value = String(n(okIn.value, 0) + 1); addLabel(); },
    }, [el('i', { class: 'ph ph-plus' })]);

    let peersToggle = null;
    let peersBox = null;
    if (peers.length) {
      const caret = el('i', { class: 'ph ph-caret-down' });
      peersToggle = el('button', {
        class: 'chip chip-accent chip-btn',
        type: 'button',
        'aria-expanded': 'false',
        title: 'Xem các sản phẩm khác cùng tên',
        onclick: () => {
          const open = peersBox.hidden;
          peersBox.hidden = !open;
          peersToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
          caret.className = open ? 'ph ph-caret-up' : 'ph ph-caret-down';
        },
      }, [
        el('i', { class: 'ph ph-stack' }),
        `Cùng tên (${peers.length} mã khác)`,
        caret,
      ]);

      peersBox = el('div', { class: 'card-peers', hidden: true }, [
        el('div', { class: 'card-peers-head' }, [
          el('span', { text: `Các sản phẩm khác cùng tên (${peers.length}):` }),
          el('button', {
            class: 'btn btn-sm',
            type: 'button',
            onclick: () => openSameNameModal({
              row,
              peers,
              initial: { ok: n(okIn.value, 0), dmg: n(dmgIn.value, 0), note: noteIn.value.trim() },
              fromSubmit: false,
              onSaved: (savedCurrent) => {
                if (savedCurrent) { okIn.value = '1'; dmgIn.value = ''; addLabel(); }
                paintAll();
              },
            }),
          }, [el('i', { class: 'ph ph-checks' }), 'Kiểm kê cùng lúc']),
        ]),
        el('div', { class: 'peer-list' }, peers.map(p => el('div', { class: 'peer-item' }, [
          el('div', { class: 'peer-item-info' }, [
            el('div', { class: 'peer-item-top' }, [
              el('span', { class: 'mono', text: p.code }),
              el('span', { text: p.name }),
              p.location ? el('span', { class: 'muted' }, [el('i', { class: 'ph ph-map-pin' }), ' ', p.location]) : null,
              el('span', { class: `chip ${STATUS[p.status].chip}`, text: STATUS[p.status].label }),
            ]),
            el('div', { class: 'peer-item-sub', text: `Sổ sách ${fmt(p.bookQty)} · Đã kiểm ${p.counted ? fmt(p.counted) : '0'}` }),
          ]),
          el('button', {
            class: 'btn btn-sm btn-ghost',
            type: 'button',
            title: `Tìm mã ${p.code}`,
            onclick: () => {
              searchInput.value = p.code;
              query = p.code;
              clearBtn.hidden = false;
              closeDetail();
              paintList({ reorder: true });
            },
          }, [el('i', { class: 'ph ph-magnifying-glass' }), 'Xem']),
        ]))),
      ]);
    }

    const entries = st.entriesFor(row.code);
    const pct = row.bookQty > 0 ? Math.min(100, Math.round((row.counted / row.bookQty) * 100)) : 0;
    const statusColor = row.counted === 0 ? 'var(--fg-muted)' : STATUS[row.status].color;

    // Một nhãn duy nhất nói rõ tình trạng kèm con số: "Thừa 197", "Thiếu 2", "Đủ".
    const diff = row.counted - row.bookQty;
    const statusText = row.counted === 0 ? 'Chưa kiểm'
      : row.adhoc ? 'Ngoài danh sách'
      : diff > 0 ? `Thừa ${fmt(diff)}`
      : diff < 0 ? `Thiếu ${fmt(-diff)}`
      : 'Đủ';

    // Thẻ chỉ hiện trong ngăn chi tiết, đủ chỗ: mở sẵn ô Hư và Ghi chú, khỏi bấm thêm.
    const extraBox = el('div', { class: 'card-extra' }, [
      el('label', { class: 'card-extra-dmg' }, [el('span', { text: 'Hư' }), dmgIn]),
      el('div', { class: 'card-extra-note' }, [noteIn]),
    ]);

    // Dải "Đã kiểm" ở đầu thẻ: người khác nhìn là biết món này có người đếm rồi,
    // ai đếm, lúc nào. Thẻ vẫn nhập thêm và đếm lại được như thường.
    const khoaThe = st.isClosed() || !st.canCount();
    let flag = null;
    if (row.counted > 0 && entries.length) {
      const nguoi = [...new Set(entries.map(e => e.by || 'Không rõ'))];
      const last = entries[0];
      flag = el('div', { class: 'card-flag' }, [
        el('i', { class: 'ph-bold ph-check-circle' }),
        el('b', { text: 'Đã kiểm' }),
        el('span', { class: 'card-flag-who', text: nguoi.length > 1 ? `${nguoi[0]} +${nguoi.length - 1} người` : nguoi[0], title: nguoi.join(', ') }),
        el('span', { class: 'card-flag-time', text: fmtTime(last.at), title: nhanDayDu(last) }),
      ]);
    }

    return el('article', { class: `card status-${row.status}${satisfied ? ' is-done' : ''}${row.counted > 0 ? ' is-counted' : ''}` }, [
      flag,
      el('div', { class: 'card-top' }, [
        el('div', { class: 'card-id' }, [
          el('div', { class: 'card-name', text: row.name, title: row.name }),
          el('div', { class: 'card-meta' }, [
            el('span', { class: 'c', text: row.code }),
            row.location ? el('span', { class: 'card-loc' }, [el('i', { class: 'ph ph-map-pin' }), row.location]) : null,
            peersToggle,
          ]),
        ]),
        el('div', { class: 'card-ratio-box' }, [
          el('div', { class: 'card-ratio num' }, [
            el('span', { class: 'ratio-cur', style: row.counted ? `color:${statusColor}` : '', text: fmt(row.counted) }),
            row.bookQty > 0 ? el('span', { class: 'ratio-sep', text: ` / ${fmt(row.bookQty)}` }) : null,
          ]),
          el('span', { class: `chip ${STATUS[row.status].chip} card-status`, text: statusText }),
        ]),
      ]),
      row.bookQty > 0 ? el('div', { class: 'meter card-progress-bar' }, [
        el('span', { style: `width:${pct}%;background:${statusColor}` }),
      ]) : null,
      peersBox,
      !khoaThe ? null : el('div', { class: 'card-locked small' }, [
        el('i', { class: 'ph ph-lock-simple' }), st.isClosed() ? 'Đợt kiểm đã chốt, chỉ xem.' : 'Tài khoản này chỉ được xem, không nhập số.',
      ]),
      khoaThe ? null : el('div', { class: 'card-actions' }, [
        el('div', { class: 'stepper' }, [stepMinus, okIn, stepPlus]),
        addButton,
        remaining > 0 ? el('button', {
          class: 'btn btn-soft card-match-btn', type: 'button',
          title: `Nhập thêm ${fmt(remaining)} để khớp đủ sổ sách`,
          onclick: () => { okIn.value = String(remaining); addLabel(); submit(); },
        }, [el('i', { class: 'ph ph-check' }), `Đủ +${fmt(remaining)}`]) : null,
      ]),
      khoaThe ? null : extraBox,
      khoaThe || !(row.counted > 0) ? null : el('div', { class: 'card-links' }, [
        row.counted > 0 ? el('button', {
          class: 'card-link', type: 'button',
          title: 'Đếm lại món này: nhập con số đếm được lần này, app tự trừ hoặc cộng phần chênh',
          onclick: () => openRecount(row),
        }, [el('i', { class: 'ph ph-arrow-counter-clockwise' }), 'Đếm lại']) : null,
      ]),
      entries.length ? historySection(row, entries) : null,
    ]);
  }

  /** Lịch sử gọn: một dòng tóm tắt lần mới nhất, bấm mới xem đủ. */
  function historySection(row, entries) {
    const isExpanded = expandedHistoryCodes.has(row.code);
    const last = entries[0];
    const toggle = () => {
      if (isExpanded) expandedHistoryCodes.delete(row.code);
      else expandedHistoryCodes.add(row.code);
      paintList();
    };
    const lastQty = `${last.ok > 0 ? '+' : ''}${fmt(last.ok ?? 0)}${last.damaged ? ` · ${fmt(last.damaged)} hư` : ''}`;

    return el('div', { class: `card-history${isExpanded ? ' is-open' : ''}` }, [
      el('button', { class: 'card-history-sum', type: 'button', onclick: toggle, 'aria-expanded': isExpanded ? 'true' : 'false' }, [
        avatar(people.de(last.byId, last.by), { size: 20, title: last.by || '' }),
        el('span', { class: 'hs-who', text: last.by || 'Không rõ' }),
        el('span', { class: 'hs-time', text: fmtTime(last.at), title: nhanDayDu(last) }),
        el('span', { class: 'hs-qty num', text: lastQty }),
        el('span', { class: 'hs-count', text: entries.length > 1 ? `${fmt(entries.length)} lần` : '' }),
        el('i', { class: `ph ${isExpanded ? 'ph-caret-up' : 'ph-caret-down'}` }),
      ]),
      isExpanded ? el('div', { class: 'card-history-list is-expanded' },
        entries.map(e => historyRow(e, { onChange: paintAll })),
      ) : null,
    ]);
  }

  function historyRow(entry, { onChange = paintAll } = {}) {
    const item = st.itemByCode(entry.code);
    // Nhân viên không sửa lần nhập cũ (chỉ nhập thêm, trừ bớt hoặc Đếm lại).
    // Quản lý, quản trị sửa hoặc xóa được, có ghi nhật ký. Đợt đã chốt: không ai.
    const canEdit = st.canModifyEntry(entry);

    let qtyNode;
    if (canEdit) {
      qtyNode = el('input', {
        class: 'input input-num hist-qty-edit num', type: 'number', inputmode: 'numeric', step: '1',
        value: String(entry.ok ?? 0),
        title: 'Quản lý sửa số của lần nhập này',
        'aria-label': `Sửa số đủ của lần nhập lúc ${fmtTime(entry.at)}`,
      });
      const luuSua = () => {
        const v = Math.round(n(qtyNode.value, 0));
        if (v === (entry.ok ?? 0)) return;
        if (st.editCount(entry._id, { ok: v })) {
          toast(`Đã sửa lần nhập của ${entry.by || 'không rõ'}: ${fmt(entry.ok ?? 0)} → ${fmt(v)}`, { kind: 'ok' });
          onChange();
        }
      };
      qtyNode.addEventListener('change', luuSua);
      qtyNode.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); qtyNode.blur(); } });
    } else {
      qtyNode = el('span', {
        class: 'hist-qty-ro num',
        title: st.isClosed() ? 'Đợt kiểm đã chốt' : 'Muốn sửa thì dùng Đếm lại, hoặc nhờ quản lý',
        text: `${entry.ok > 0 ? '+' : ''}${fmt(entry.ok ?? 0)} đủ`,
      });
    }

    return el('div', { class: `hist-row${canEdit ? ' is-mine' : ''}` }, [
      avatar(people.de(entry.byId, entry.by), { size: 24, title: entry.by || '' }),
      el('div', { class: 'hist-info' }, [
        el('div', { class: 'hist-meta' }, [
          el('span', { class: 'hist-who', text: entry.by || 'Không rõ' }),
          el('span', { class: 'feed-dot', text: '·' }),
          el('span', { class: 'hist-time', text: fmtTime(entry.at), title: nhanDayDu(entry) }),
          entry.editedAt ? el('span', { class: 'feed-edited', title: nhanDayDu(entry) }, [
            el('i', { class: 'ph ph-pencil-simple' }), ' đã sửa',
          ]) : null,
        ]),
        entry.note ? el('div', { class: 'hist-note', text: entry.note }) : null,
      ]),
      el('div', { class: 'hist-right' }, [
        qtyNode,
        entry.damaged ? el('span', { class: 'feed-dmg', text: `+${fmt(entry.damaged)} hư` }) : null,
        canEdit ? el('button', {
          class: 'btn btn-icon btn-xs btn-ghost hist-del', type: 'button',
          title: 'Xóa lần nhập này',
          'aria-label': `Xóa lần nhập ${fmt(entry.ok)} của ${item?.name || entry.code}`,
          onclick: async () => {
            const okDel = await confirm({
              title: 'Xóa lần nhập',
              message: `Xóa lần nhập ${fmt(entry.ok)}${entry.damaged ? ` + ${fmt(entry.damaged)} hư` : ''} của ${item?.name || entry.code}?`,
              detail: 'Số kiểm sẽ bị trừ lại tương ứng.',
              confirmLabel: 'Xóa', danger: true,
            });
            if (!okDel) return;
            if (!st.removeCount(entry._id)) {
              toast('Không xóa được lần nhập này', { kind: 'bad' });
              return;
            }
            toast('Đã xóa lần nhập', { kind: 'ok' });
            onChange();
          },
        }, [el('i', { class: 'ph ph-trash' })]) : null,
      ]),
    ]);
  }

  /**
   * Hỏi người dùng có muốn kiểm kê cho các sản phẩm khác cùng tên (khác mã)
   * không, đồng thời liệt kê toàn bộ danh sách các mã cùng tên để chọn và nhập số.
   */
  function openSameNameModal({ row, peers, initial, fromSubmit = true, onSaved }) {
    const nameGroupKey = st.nameKey(row.name);
    const allTargets = [{ target: row, isCurrent: true }, ...peers.map(p => ({ target: p, isCurrent: false }))];

    const seedOk = initial.ok ? String(initial.ok) : '';
    const seedDmg = initial.dmg ? String(initial.dmg) : '';
    const seedNote = initial.note || '';

    const states = allTargets.map(({ target, isCurrent }) => {
      const defaultChecked = isCurrent && (fromSubmit || !!(initial.ok || initial.dmg || initial.note));
      const checkbox = el('input', {
        class: 'same-name-check',
        type: 'checkbox',
        checked: defaultChecked,
        'aria-label': `Chọn kiểm kê mã ${target.code}`,
      });
      const okIn = el('input', {
        class: 'input input-num', type: 'number', inputmode: 'numeric',
        placeholder: '0', step: '1',
        value: defaultChecked ? seedOk : '',
        'aria-label': `Số lượng đủ cho ${target.code}`,
      });
      const dmgIn = el('input', {
        class: 'input input-num', type: 'number', inputmode: 'numeric',
        placeholder: '0', step: '1',
        value: defaultChecked ? seedDmg : '',
        'aria-label': `Số lượng hư cho ${target.code}`,
      });
      // Không điền sẵn ghi chú cũ: nếu điền, bấm Lưu là ghi trùng ghi chú đó thêm lần nữa.
      const existingNote = '';
      const noteIn = el('input', {
        class: 'input', type: 'text',
        placeholder: 'Ghi chú...',
        value: defaultChecked ? seedNote : '',
        'aria-label': `Ghi chú cho ${target.code}`,
      });

      const itemNode = el('div', {
        class: `same-name-row${defaultChecked ? ' is-checked' : ''}${isCurrent ? ' is-current' : ''}`,
      }, [
        el('label', { class: 'same-name-top' }, [
          checkbox,
          el('div', { class: 'peer-item-info' }, [
            el('div', { class: 'peer-item-top' }, [
              el('span', { class: 'mono', text: target.code }),
              isCurrent ? el('span', { class: 'chip chip-accent', text: 'Đang nhập' }) : null,
              el('span', { text: target.name }),
              target.location ? el('span', { class: 'muted' }, [el('i', { class: 'ph ph-map-pin' }), ' ', target.location]) : null,
              el('span', { class: `chip ${STATUS[target.status].chip}`, text: STATUS[target.status].label }),
            ]),
            el('div', {
              class: 'peer-item-sub',
              text: `Sổ sách ${fmt(target.bookQty)} · Đã kiểm ${target.counted ? fmt(target.counted) : '0'}`,
            }),
          ]),
        ]),
        el('div', { class: 'same-name-inputs' }, [
          el('label', { class: 'entry-num' }, [el('span', { text: 'Đủ' }), okIn]),
          el('label', { class: 'entry-num dmg' }, [el('span', { text: 'Hư' }), dmgIn]),
          el('div', { class: 'note-in' }, [noteIn]),
        ]),
      ]);

      return { target, isCurrent, checkbox, okIn, dmgIn, noteIn, itemNode, existingNote };
    });

    const saveLabel = el('span', { text: 'Lưu' });
    const toggleAllBtn = el('button', { class: 'btn btn-sm', type: 'button' });
    let saveBtnRef = null;

    const fillFromInitial = (s) => {
      if (s.okIn.value === '' && s.dmgIn.value === '') {
        if (seedOk) s.okIn.value = seedOk;
        if (seedDmg) s.dmgIn.value = seedDmg;
      }
      if (seedNote && !s.noteIn.value.trim()) s.noteIn.value = seedNote;
    };

    const syncUI = () => {
      const checkedCount = states.filter(s => s.checkbox.checked).length;
      const peerStates = states.filter(s => !s.isCurrent);
      const allPeersChecked = peerStates.every(s => s.checkbox.checked);

      for (const s of states) {
        s.itemNode.classList.toggle('is-checked', s.checkbox.checked);
      }

      saveLabel.textContent = checkedCount > 0 ? `Lưu (${checkedCount} mã)` : 'Chọn ít nhất 1 mã';
      if (saveBtnRef) saveBtnRef.disabled = checkedCount === 0;

      toggleAllBtn.textContent = allPeersChecked ? 'Bỏ chọn mã khác' : 'Chọn tất cả mã khác';
    };

    toggleAllBtn.addEventListener('click', () => {
      const peerStates = states.filter(s => !s.isCurrent);
      const allChecked = peerStates.every(s => s.checkbox.checked);
      for (const s of peerStates) {
        s.checkbox.checked = !allChecked;
        if (!allChecked) {
          fillFromInitial(s);
        } else if (s.okIn.value === seedOk && s.dmgIn.value === seedDmg) {
          s.okIn.value = '';
          s.dmgIn.value = '';
          s.noteIn.value = s.existingNote;
        }
      }
      syncUI();
    });

    for (const s of states) {
      s.checkbox.addEventListener('change', () => {
        if (s.checkbox.checked) {
          fillFromInitial(s);
        } else if (!s.isCurrent && s.okIn.value === seedOk && s.dmgIn.value === seedDmg) {
          s.okIn.value = '';
          s.dmgIn.value = '';
          s.noteIn.value = s.existingNote;
        }
        syncUI();
      });
      for (const input of [s.okIn, s.dmgIn]) {
        input.addEventListener('input', () => {
          if (input.value.trim() !== '' && !s.checkbox.checked) {
            s.checkbox.checked = true;
          }
          syncUI();
        });
      }
    }

    const skipCheck = el('input', { type: 'checkbox' });
    const skipWrap = fromSubmit ? el('label', { class: 'same-name-skip' }, [
      skipCheck,
      el('span', { text: `Không hỏi lại cho "${row.name}" trong phiên này` }),
    ]) : null;

    const actions = [
      { label: 'Hủy', class: 'btn-ghost' },
      ...(fromSubmit ? [{
        label: `Chỉ lưu ${row.code}`,
        class: '',
        onClick: () => {
          if (skipCheck.checked && nameGroupKey) skipPromptKeys.add(nameGroupKey);
          st.addCount(row.code, { ok: initial.ok, damaged: initial.dmg, note: initial.note });
          const parts = [];
          if (initial.ok) parts.push(`${fmt(initial.ok)} đủ`);
          if (initial.dmg) parts.push(`${fmt(initial.dmg)} hư`);
          toast(`${row.name} (${row.code}): ${parts.join(' + ') || 'đã lưu ghi chú'}`, { kind: 'ok', ms: 2000 });
          onSaved?.(true);
        },
      }] : []),
      {
        label: saveLabel,
        class: 'btn-primary',
        onClick: () => {
          const selected = states.filter(s => s.checkbox.checked);
          if (!selected.length) {
            toast('Chọn ít nhất 1 mã để lưu', { kind: 'bad' });
            return false;
          }
          const payloads = selected.map(s => ({
            state: s,
            target: s.target,
            isCurrent: s.isCurrent,
            ok: n(s.okIn.value, 0),
            dmg: n(s.dmgIn.value, 0),
            note: s.noteIn.value.trim(),
          }));
          const missing = payloads.find(p => p.ok === 0 && p.dmg === 0 && !p.note);
          if (missing) {
            toast(`Nhập số lượng hoặc ghi chú cho mã ${missing.target.code}`, { kind: 'bad' });
            missing.state.okIn.focus();
            return false;
          }
          if (skipCheck.checked && nameGroupKey) skipPromptKeys.add(nameGroupKey);
          for (const p of payloads) {
            st.addCount(p.target.code, { ok: p.ok, damaged: p.dmg, note: p.note });
          }
          if (payloads.length === 1) {
            const p = payloads[0];
            const parts = [];
            if (p.ok) parts.push(`${fmt(p.ok)} đủ`);
            if (p.dmg) parts.push(`${fmt(p.dmg)} hư`);
            toast(`${p.target.name} (${p.target.code}): ${parts.join(' + ') || 'đã lưu ghi chú'}`, { kind: 'ok', ms: 2000 });
          } else {
            toast(`Đã kiểm kê ${payloads.length} mã cùng tên "${row.name}"`, { kind: 'ok', ms: 2600 });
          }
          onSaved?.(payloads.some(p => p.isCurrent));
        },
      },
    ];

    const ctl = modal({
      title: `Sản phẩm cùng tên (${peers.length} mã khác)`,
      size: 'min(620px, calc(100vw - 24px))',
      body: [
        el('p', { style: 'font-size:14.5px;margin:0' }, [
          'Sản phẩm ', el('b', { text: row.name }), ' có ',
          el('b', { text: `${peers.length} mã khác` }),
          ' cùng tên nhưng khác mã. Bạn có muốn kiểm kê cho các sản phẩm cùng tên khác không?',
        ]),
        el('div', { class: 'same-name-bar' }, [
          el('span', { class: 'small muted', text: `Danh sách ${allTargets.length} mã cùng tên:` }),
          toggleAllBtn,
        ]),
        el('div', { class: 'same-name-list' }, states.map(s => s.itemNode)),
        skipWrap,
      ],
      actions,
    });

    saveBtnRef = ctl?.dialog?.querySelector('.modal-foot .btn-primary') || null;
    syncUI();
  }

  function nhanDayDu(entry) {
    const phan = [`${entry.by || 'Không rõ người nhập'} lúc ${fmtDateTime(entry.at)}`];
    if (entry.editedAt) {
      phan.push(`sửa lần cuối bởi ${entry.editedBy || 'không rõ'} lúc ${fmtDateTime(entry.editedAt)}`);
    }
    if (entry.note) phan.push(`ghi chú: ${entry.note}`);
    return phan.join(' — ');
  }

  async function addAdhoc(seed) {
    if (st.isClosed()) { toast('Đợt kiểm đã chốt, không thêm hàng được. Quản lý mở lại đợt kiểm trước.', { kind: 'bad', ms: 4000 }); return; }
    // Hiển thị modal để nhập cả mã và tên
    const codeIn = el('input', { class: 'input', value: '', placeholder: 'TL-001, BEP-005, v.v.' });
    const nameIn = el('input', { class: 'input', value: seed || '', placeholder: 'Ví dụ: Tủ lạnh mini' });

    const result = await new Promise((resolve) => {
      modal({
        title: 'Thêm hàng ngoài danh sách',
        body: [
          field({
            label: 'Mã hàng',
            control: codeIn,
            hint: 'Bỏ trống thì tự tạo từ tên. Nhập mã để tránh trùng lặp khi nhiều người thêm cùng lúc.'
          }),
          field({
            label: 'Tên hàng',
            control: nameIn,
            hint: 'Nếu nhiều người thêm cùng tên mà không nhập mã thì sẽ gộp về một mã.'
          }),
        ],
        actions: [
          { label: 'Hủy', class: 'btn-ghost', onClick: () => resolve(null) },
          {
            label: 'Thêm',
            class: 'btn-primary',
            onClick: () => {
              const name = nameIn.value.trim();
              const code = codeIn.value.trim();
              if (!name) {
                toast('Nhập tên hàng', { kind: 'bad' });
                return false;
              }
              resolve({ name, code });
            }
          },
        ],
      });
    });

    if (!result) return;

    const item = st.addAdhocItem(result.name, { code: result.code });
    toast(`Đã thêm "${item.name}" (${item.code}). Điền số rồi bấm Nhập.`, { kind: 'ok' });
    searchInput.value = item.name;
    query = item.name;
    statusFilter = 'all';
    clearBtn.hidden = false;
    paintAll();
  }

  /** Nhân viên chưa được xếp chi nhánh thì không có dữ liệu nào để kiểm. */
  function branchBanner() {
    const me = auth.user();
    if (!me || me.role === 'admin' || !config.get('apiBase') || me.branch) return null;
    return banner('Tài khoản của bạn chưa được xếp vào chi nhánh nào, nên chưa có danh sách để kiểm. Nhờ quản trị xếp chi nhánh, xong là danh sách tự hiện, không cần đăng nhập lại.', { kind: 'bad' });
  }

  /**
   * Danh sách đang dùng là lần nạp nào. Không có bản mới thì cứ dùng bản này;
   * quá LIST_REMIND_DAYS ngày thì nhắc, nhưng không tự xóa gì.
   */
  function listBanner() {
    const cur = st.currentList();
    if (!cur) return null;
    const days = st.listAgeDays() ?? 0;
    const tuoi = days < 1 ? 'hôm nay' : `${Math.floor(days)} ngày trước`;
    const text = `Danh sách ${chiNhanh.nameOf(chiNhanh.current())}: ${fmt(cur.count || 0)} mã, nạp ${tuoi} (${fmtDateTime(cur.uploadedAt)}) bởi ${cur.by || 'không rõ'}${cur.file ? `, file ${cur.file}` : ''}.`;
    if (days >= st.LIST_REMIND_DAYS) {
      return banner(`${text} Đã quá ${st.LIST_REMIND_DAYS} ngày; có file mới thì quản lý nạp lại, không thì cứ dùng bản này.`, { kind: 'info' });
    }
    return el('div', { class: 'list-stamp' }, [el('i', { class: 'ph ph-file-xls' }), el('span', { text: text })]);
  }

  function whoBanner() {
    if (config.whoamiId()) return null;
    if (config.get('userName')) return null;
    return banner('Chưa đặt tên người kiểm, nên các lần nhập sẽ không biết của ai.', {
      kind: 'info',
      action: {
        label: 'Đặt tên ngay',
        onClick: async () => {
          const name = await prompt({ title: 'Tên người kiểm', label: 'Họ tên', placeholder: 'Ví dụ: Chị Loan' });
          if (name) { config.set({ userName: name }); toast(`Xin chào ${name}`, { kind: 'ok' }); go('kiemke/kiemke'); }
        },
      },
    });
  }

  function expiryBanner() {
    const exp = st.nextExpiry();
    if (!exp) return null;
    const left = Math.floor(exp.daysLeft);
    if (left > 1) return null;
    return banner(
      left <= 0
        ? 'Có số liệu đã tới hạn và sẽ tự xóa. Xuất Excel ngay nếu còn cần.'
        : 'Còn dưới 1 ngày là số liệu cũ tự xóa. Nên xuất Excel để giữ lại.',
      { kind: 'warn', action: { label: 'Mở Biên bản chốt', onClick: () => go('kiemke/chot') } },
    );
  }

  paintAll();

  const offs = [
    on('store:changed', ({ collection }) => {
      if (collection !== 'items' && collection !== 'counts') return;
      paintStats(); paintRecent();
      // Số của người khác vừa về: vẽ lại bảng, trừ khi mình đang gõ dở một ô.
      const a = document.activeElement;
      const dangGo = a && (listHost.contains(a) || drawer.contains(a)) && a.matches('input') && a.value !== '';
      if (dangGo) return;
      const focusCode = a?.classList?.contains('row-qty') ? a.dataset.code : null;
      paintList();
      if (focusCode) listHost.querySelector(`.row-qty[data-code="${CSS.escape(focusCode)}"]`)?.focus({ preventScroll: true });
    }),
    on('stocktake:items-replaced', () => { frozenOrder = null; paintAll(); }),
    on('stocktake:closed', () => paintAll()),
    on('stocktake:locked', () => toast('Đợt kiểm đã chốt, không ghi được nữa.', { kind: 'bad' })),
    on('stocktake:denied', ({ viec }) => toast(`Tài khoản này không được ${viec}. Nhờ quản trị cấp quyền.`, { kind: 'bad', ms: 4000 })),
    on('perms:changed', () => paintAll()),
    on('store:changed', ({ collection }) => { if (collection === 'lists') paintAll(); }),
  ];
  // Hàng tiêu đề bảng (Mã, Tên hàng, ...) dính ngay dưới thanh trên cùng, và dưới
  // ô tìm nếu ô tìm cũng đang dính (điện thoại). Đo lại khi đổi cỡ màn hình.
  const topbar = document.querySelector('.topbar');
  const setStickyTop = () => {
    let top = 0;
    if (topbar && getComputedStyle(topbar).position === 'sticky') top += topbar.offsetHeight;
    if (searchPanel && getComputedStyle(searchPanel).position === 'sticky') {
      // Cộng cả khe giữa ô tìm và bảng, khe đó được ô tìm che bằng màu nền.
      const gap = parseFloat(getComputedStyle(searchPanel.parentElement).rowGap) || 0;
      top += searchPanel.offsetHeight + gap;
    }
    view.style.setProperty('--inv-sticky-top', `${top}px`);
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(setStickyTop) : null;
  if (ro) { if (topbar) ro.observe(topbar); if (searchPanel) ro.observe(searchPanel); }
  addEventListener('resize', setStickyTop);
  setStickyTop();

  return () => {
    ro?.disconnect();
    removeEventListener('resize', setStickyTop);
    view.style.removeProperty('--inv-sticky-top');
    offs.forEach(off => off()); onType.cancel?.();
    document.removeEventListener('keydown', onEsc);
    document.body.classList.remove('inv-drawer-open');
  };
}

export default MODULE;
