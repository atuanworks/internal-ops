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

const HISTORY_PREVIEW = 2;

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

  const searchInput = el('input', {
    class: 'input',
    type: 'search',
    value: query,
    placeholder: 'Gõ mã, tên hàng hoặc vị trí (không cần dấu)...',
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
      paintList();
    },
  }, [el('i', { class: 'ph ph-x' })]);

  const onType = debounce(() => {
    query = searchInput.value.trim();
    clearBtn.hidden = !query;
    paintList();
  }, 140);
  searchInput.addEventListener('input', onType);

  const addBtn = el('button', {
    class: 'btn btn-soft btn-add-adhoc', type: 'button',
    onclick: () => addAdhoc(query),
  }, [el('i', { class: 'ph ph-plus-circle' }), 'Thêm hàng mới']);

  const jumpRecentBtn = el('button', {
    class: 'btn btn-ghost btn-sm inv-recent-toggle', type: 'button',
    onclick: () => recentHost.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  }, [el('i', { class: 'ph ph-clock-counter-clockwise' }), 'Vừa nhập']);

  statsHost = el('div', {});
  filterHost = el('div', {});
  listHost = el('div', { class: 'cards' });
  recentHost = el('aside', { class: 'inv-aside' });

  view.append(
    el('div', { class: 'stack' }, [
      branchBanner(),
      listBanner(),
      whoBanner(),
      expiryBanner(),
      statsHost,
      el('div', { class: 'inv-layout' }, [
        el('div', { class: 'inv-main' }, [
          el('section', { class: 'search-panel' }, [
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
        el('div', {}, [
          el('div', { class: 'inv-stat-label', text: 'Số đếm được' }),
          el('div', { class: 'inv-stat-val', text: fmt(t.counted) }),
          el('div', { class: 'inv-stat-sub', text: `Sổ sách ${fmt(t.book)}` }),
        ]),
        el('div', {}, [
          el('div', { class: 'inv-stat-label', text: 'Chênh lệch' }),
          el('div', {
            class: 'inv-stat-val',
            style: t.diff === 0 ? 'color:var(--ok-fg)' : t.diff > 0 ? 'color:var(--over-fg)' : 'color:var(--low-fg)',
            text: (t.diff > 0 ? '+' : '') + fmt(t.diff),
          }),
          el('div', { class: 'inv-stat-sub', text: t.diff === 0 ? 'Khớp sổ sách' : t.diff > 0 ? 'Nhiều hơn sổ sách' : 'Ít hơn sổ sách' }),
        ]),
        el('div', {}, [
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

    const opts = [
      { value: 'all', label: 'Tất cả', count: allRows.length },
      { value: 'none', label: 'Chưa kiểm', count: allRows.filter(r => r.status === 'none').length },
      { value: 'low', label: 'Đang thiếu', count: allRows.filter(r => r.status === 'low').length },
      { value: 'ok', label: 'Đã đủ', count: allRows.filter(r => r.status === 'ok').length },
      { value: 'over', label: 'Thừa / Mới', count: allRows.filter(r => r.status === 'over' || r.status === 'adhoc').length },
      ...(dupeCount ? [{ value: 'dupes', label: 'Cùng tên khác mã', count: dupeCount }] : []),
    ];

    if (statusFilter === 'dupes' && !dupeCount) statusFilter = 'all';

    filterHost.append(pills(opts, {
      value: statusFilter,
      onChange: (v) => { statusFilter = v; paintList(); },
    }));
  }

  function paintList() {
    clear(listHost);
    const allRows = st.summary();
    const sameNames = st.sameNameMap(allRows);
    paintFilters(allRows, sameNames);

    const filteredPool = applyStatusFilter(allRows, sameNames);
    const rows = st.searchItems(query, { limit: query ? 90 : 48, rows: filteredPool });

    if (!st.items.size) {
      listHost.append(empty({
        icon: 'ph-clipboard-text',
        title: 'Chưa có danh sách hàng',
        text: 'Nạp danh sách từ file Excel ở mục Danh mục, hoặc bấm Thêm hàng mới để kiểm trước rồi đối chiếu sau.',
        action: { label: 'Mở Danh mục', icon: 'ph-arrow-right', onClick: () => go('kiemke/danhmuc') },
      }));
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
          : { label: 'Xem tất cả', icon: 'ph-funnel-x', onClick: () => { statusFilter = 'all'; paintList(); } },
      }));
      return;
    }
    for (const row of rows) listHost.append(card(row, sameNames));
  }

  function paintRecent() {
    clear(recentHost);
    const recent = st.recentEntries(12);
    jumpRecentBtn.textContent = '';
    jumpRecentBtn.append(
      el('i', { class: 'ph ph-clock-counter-clockwise' }),
      recent.length ? `Vừa nhập (${recent.length})` : 'Vừa nhập',
    );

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

  function paintAll() { paintStats(); paintList(); paintRecent(); }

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
      class: 'input', type: 'text', value: row.notes.at(-1) || '',
      placeholder: 'Ghi chú nếu có (vỡ, sai tên, vị trí...)',
      'aria-label': `Ghi chú của ${row.name}`,
    });

    const saveSingle = ({ ok, dmg, note }) => {
      st.addCount(row.code, { ok, damaged: dmg, note });
      const parts = [];
      if (ok) parts.push(`${fmt(ok)} đủ`);
      if (dmg) parts.push(`${fmt(dmg)} hư`);
      toast(`${row.name}: ${parts.join(' + ') || 'đã lưu ghi chú'}`, { kind: 'ok', ms: 2000 });
      okIn.value = '1'; dmgIn.value = '';
      addLabel();
      paintAll();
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
            if (savedCurrent) { okIn.value = '1'; dmgIn.value = ''; addLabel(); }
            paintAll();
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
              paintList();
            },
          }, [el('i', { class: 'ph ph-magnifying-glass' }), 'Xem']),
        ]))),
      ]);
    }

    const entries = st.entriesFor(row.code);
    const pct = row.bookQty > 0 ? Math.min(100, Math.round((row.counted / row.bookQty) * 100)) : 0;
    const statusColor = row.counted === 0 ? 'var(--fg-muted)' : STATUS[row.status].color;

    // Hiển thị đơn giản: luôn là "Sổ sách X"
    const ratioNote = row.adhoc
      ? 'Ngoài danh sách'
      : `Sổ sách ${fmt(row.bookQty)}`;

    return el('article', {
      class: `card status-${row.status}${satisfied ? ' is-done' : ''}`,
      ...(satisfied && { 'data-label': `ĐÃ KIỂM KÊ ${fmt(row.counted)} / ${fmt(row.bookQty)}` }),
    }, [
      el('div', { class: 'card-top' }, [
        el('div', { class: 'card-id' }, [
          el('div', { class: 'card-name', text: row.name }),
          el('div', { class: 'card-meta' }, [
            el('span', { class: 'c', text: row.code }),
            row.location ? el('span', {}, [el('i', { class: 'ph ph-map-pin' }), ' ', row.location]) : null,
            el('span', { class: `chip ${STATUS[row.status].chip}`, text: STATUS[row.status].label }),
            peersToggle,
          ]),
        ]),
        el('div', { class: 'card-ratio-box' }, [
          el('div', { class: 'card-ratio num' }, [
            el('span', { class: 'ratio-cur', style: row.counted ? `color:${statusColor}` : '', text: fmt(row.counted) }),
            row.bookQty > 0 ? el('span', { class: 'ratio-sep', text: ` / ${fmt(row.bookQty)}` }) : null,
          ]),
          el('div', { class: 'card-ratio-sub', style: row.counted ? `color:${statusColor}` : '', text: ratioNote }),
        ]),
      ]),
      row.bookQty > 0 ? el('div', { class: 'meter card-progress-bar' }, [
        el('span', { style: `width:${pct}%;background:${statusColor}` }),
      ]) : null,
      peersBox,
      el('div', { class: 'card-entry-stack' }, [
        el('div', { class: 'card-entry-nums' }, [
          el('div', { class: 'stepper-wrap' }, [
            el('span', { text: 'Số đủ' }),
            el('div', { class: 'stepper' }, [stepMinus, okIn, stepPlus]),
          ]),
          el('label', { class: 'entry-num dmg' }, [el('span', { text: 'Số hư' }), dmgIn]),
          addButton,
        ]),
        el('div', { class: 'card-entry-note' }, [
          el('div', { class: 'note-in' }, [noteIn]),
          row.counted > 0 ? el('button', {
            class: 'btn card-recount-btn', type: 'button',
            title: 'Đếm lại món này: nhập con số đếm được lần này, app tự trừ hoặc cộng phần chênh',
            onclick: () => openRecount(row),
          }, [el('i', { class: 'ph ph-arrow-counter-clockwise' }), 'Đếm lại']) : null,
          remaining > 0 ? el('button', {
            class: 'btn btn-soft card-match-btn', type: 'button',
            title: `Nhập thêm ${fmt(remaining)} để khớp đủ sổ sách`,
            onclick: () => { okIn.value = String(remaining); addLabel(); submit(); },
          }, [el('i', { class: 'ph ph-check' }), `Đủ (+${fmt(remaining)})`]) : null,
        ]),
      ]),
      entries.length ? historySection(row, entries) : null,
    ]);
  }

  function historySection(row, entries) {
    const isExpanded = expandedHistoryCodes.has(row.code);
    const hasMore = entries.length > HISTORY_PREVIEW;
    const shown = isExpanded ? entries : entries.slice(0, HISTORY_PREVIEW);
    const hiddenCount = entries.length - HISTORY_PREVIEW;

    const list = el('div', { class: `card-history-list${isExpanded ? ' is-expanded' : ''}` },
      shown.map(e => historyRow(e, { onChange: paintAll })),
    );

    return el('div', { class: 'card-history' }, [
      el('div', { class: 'card-history-head' }, [
        el('span', { class: 'small muted', style: 'font-weight:600', text: `Các lần nhập (${fmt(entries.length)})` }),
        hasMore ? el('button', {
          class: 'btn btn-xs btn-ghost',
          type: 'button',
          onclick: () => {
            if (isExpanded) expandedHistoryCodes.delete(row.code);
            else expandedHistoryCodes.add(row.code);
            paintList();
          },
        }, [
          el('i', { class: `ph ${isExpanded ? 'ph-caret-up' : 'ph-list-plus'}` }),
          isExpanded ? 'Thu gọn' : `Xem tất cả (${fmt(entries.length)})`,
        ]) : null,
      ]),
      list,
      hasMore && !isExpanded ? el('button', {
        class: 'history-more-btn',
        type: 'button',
        onclick: () => {
          expandedHistoryCodes.add(row.code);
          paintList();
        },
      }, [
        el('span', { class: 'history-dots', text: '•••' }),
        el('span', { text: `Còn ${fmt(hiddenCount)} lần nhập cũ hơn · Bấm để xem đầy đủ` }),
      ]) : null,
    ]);
  }

  function historyRow(entry, { onChange = paintAll } = {}) {
    const item = st.itemByCode(entry.code);
    // Khóa chỉnh sửa - chỉ được thêm lần nhập mới, không được sửa lần cũ
    const canEdit = false;

    let qtyNode;
    // Luôn hiển thị read-only, không cho sửa
    qtyNode = el('span', {
      class: 'hist-qty-ro num',
      title: 'Lần nhập đã lưu không được chỉnh sửa',
      text: `${entry.ok > 0 ? '+' : ''}${fmt(entry.ok ?? 0)} đủ`,
    });

    return el('div', { class: `hist-row${canEdit ? ' is-mine' : ''}` }, [
      avatar(people.de(entry.byId, entry.by), { size: 24, title: entry.by || '' }),
      el('div', { class: 'hist-info' }, [
        el('div', { class: 'hist-meta' }, [
          el('span', { class: 'hist-who', text: canEdit ? 'Bạn' : (entry.by || 'Không rõ') }),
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
              toast('Không thể xóa lần nhập của người khác', { kind: 'bad' });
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
      const existingNote = target.notes.at(-1) || '';
      const noteIn = el('input', {
        class: 'input', type: 'text',
        placeholder: 'Ghi chú...',
        value: defaultChecked ? (seedNote || existingNote) : existingNote,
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
      if (collection === 'items' || collection === 'counts') { paintStats(); paintRecent(); }
    }),
    on('stocktake:items-replaced', paintAll),
  ];
  return () => { offs.forEach(off => off()); onType.cancel?.(); };
}

export default MODULE;
