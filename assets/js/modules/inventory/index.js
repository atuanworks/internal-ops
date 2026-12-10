// Kiểm kê: search, count, correct. Built for a phone held in one hand.

import { el, clear, fmt, fmtTime, fmtDateTime, debounce, STATUS, n } from '../../core/util.js';
import { toast, confirm, empty, banner, prompt } from '../../core/ui.js';
import * as st from '../../domain/stocktake.js';
import * as config from '../../core/config.js';
import { on } from '../../core/bus.js';
import { go } from '../../core/registry.js';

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

function mount({ view }) {
  let query = '';
  let listHost, recentHost, statsHost;

  const searchInput = el('input', {
    class: 'input',
    type: 'search',
    placeholder: 'Gõ mã hoặc tên hàng, không cần dấu',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    enterkeyhint: 'search',
    'aria-label': 'Tìm mã hoặc tên hàng',
  });

  const clearBtn = el('button', {
    class: 'btn btn-icon btn-ghost clear', type: 'button', hidden: true,
    'aria-label': 'Xóa ô tìm kiếm',
    onclick: () => { searchInput.value = ''; query = ''; clearBtn.hidden = true; searchInput.focus(); paintList(); },
  }, [el('i', { class: 'ph ph-x' })]);

  const onType = debounce(() => {
    query = searchInput.value.trim();
    clearBtn.hidden = !query;
    paintList();
  }, 140);
  searchInput.addEventListener('input', onType);

  const addBtn = el('button', {
    class: 'btn btn-primary btn-block', type: 'button',
    onclick: () => addAdhoc(query),
  }, [el('i', { class: 'ph ph-plus-circle' }), 'Thêm hàng mới']);

  statsHost = el('div', { class: 'metrics' });
  listHost = el('div', { class: 'cards' });
  recentHost = el('div', {});

  view.append(
    el('div', { class: 'stack' }, [
      whoBanner(),
      expiryBanner(),
      statsHost,
      el('section', { class: 'panel' }, [
        el('div', { class: 'panel-body', style: 'display:flex;flex-direction:column;gap:10px' }, [
          el('div', { class: 'search-wrap' }, [
            el('i', { class: 'ph ph-magnifying-glass' }),
            searchInput,
            clearBtn,
          ]),
          addBtn,
        ]),
      ]),
      listHost,
      recentHost,
    ]),
  );

  function paintStats() {
    const t = st.totals();
    clear(statsHost);
    statsHost.append(
      metric('Đã kiểm', `${fmt(t.checked)}/${fmt(t.items)}`, t.items ? `${Math.round(t.progress * 100)}% danh sách` : 'Chưa có danh sách'),
      metric('Số đếm được', fmt(t.counted), `Sổ sách ${fmt(t.book)}`),
      metric('Lệch', (t.diff > 0 ? '+' : '') + fmt(t.diff), t.diff === 0 ? 'Khớp sổ sách' : t.diff > 0 ? 'Nhiều hơn sổ sách' : 'Ít hơn sổ sách',
        t.diff === 0 ? 'ok' : t.diff > 0 ? 'over' : 'low'),
      metric('Hư hủy', fmt(t.damaged), t.withNote ? `${fmt(t.withNote)} mã có ghi chú` : 'Chưa ghi nhận'),
    );
  }

  function paintList() {
    clear(listHost);
    const rows = st.searchItems(query, { limit: query ? 60 : 25 });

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
      listHost.append(empty({
        icon: 'ph-magnifying-glass',
        title: 'Không tìm thấy mã nào',
        text: `Không có mã hoặc tên nào chứa "${query}". Nếu hàng này chưa có trong danh sách thì bấm Thêm hàng mới.`,
        action: { label: 'Thêm hàng mới', icon: 'ph-plus-circle', onClick: () => addAdhoc(query) },
      }));
      return;
    }
    for (const row of rows) listHost.append(card(row));
  }

  function paintRecent() {
    clear(recentHost);
    const recent = st.recentEntries(8);
    if (!recent.length) return;
    recentHost.append(
      el('section', { class: 'panel' }, [
        el('div', { class: 'panel-head' }, [el('h2', { text: 'Vừa nhập' })]),
        el('div', { class: 'panel-body', style: 'display:flex;flex-wrap:wrap;gap:7px' },
          recent.map(entry => historyChip(entry, { withName: true }))),
      ]),
    );
  }

  function paintAll() { paintStats(); paintList(); paintRecent(); }

  /* ---------- pieces ---------- */

  function card(row) {
    const satisfied = row.bookQty > 0 && row.counted >= row.bookQty;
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
      placeholder: 'Ghi chú (vỡ, sai tên, cần sửa...)',
      'aria-label': `Ghi chú của ${row.name}`,
    });

    const submit = () => {
      const ok = n(okIn.value, 0);
      const dmg = n(dmgIn.value, 0);
      const note = noteIn.value.trim();
      if (ok === 0 && dmg === 0 && !note) {
        toast('Nhập số lượng hoặc ghi chú trước khi cộng', { kind: 'bad' });
        okIn.focus();
        return;
      }
      st.addCount(row.code, { ok, damaged: dmg, note });
      const parts = [];
      if (ok) parts.push(`${fmt(ok)} đủ`);
      if (dmg) parts.push(`${fmt(dmg)} hư`);
      toast(`${row.name}: ${parts.join(' + ') || 'đã lưu ghi chú'}`, { kind: 'ok', ms: 2000 });
      okIn.value = '1'; dmgIn.value = '';
      paintAll();
    };

    for (const input of [okIn, dmgIn, noteIn]) {
      input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    }

    const signBtn = el('button', {
      class: 'btn btn-icon', type: 'button', title: 'Đổi dấu để trừ bớt',
      'aria-label': 'Đổi dấu số lượng',
      onclick: () => {
        const v = n(okIn.value, 0);
        okIn.value = String(-v);
        addLabel();
      },
    }, [el('i', { class: 'ph ph-plus-minus' })]);

    const addButton = el('button', {
      class: 'btn btn-primary', type: 'button', onclick: submit,
    }, [el('i', { class: 'ph ph-plus' }), el('span', { text: 'Cộng vào' })]);

    function addLabel() {
      const negative = n(okIn.value, 0) < 0;
      addButton.classList.toggle('btn-danger', negative);
      addButton.classList.toggle('btn-primary', !negative);
      addButton.querySelector('span').textContent = negative ? 'Trừ bớt' : 'Cộng vào';
      addButton.querySelector('i').className = negative ? 'ph ph-minus' : 'ph ph-plus';
    }
    okIn.addEventListener('input', addLabel);

    const entries = st.entriesFor(row.code);

    return el('article', {
      class: `card${satisfied ? ' is-done' : ''}${row.adhoc ? ' is-adhoc' : ''}`,
    }, [
      el('div', { class: 'card-top' }, [
        el('div', { class: 'card-id' }, [
          el('div', { class: 'card-name', text: row.name }),
          el('div', { class: 'card-meta' }, [
            el('span', { class: 'c', text: row.code }),
            row.location ? el('span', {}, [el('i', { class: 'ph ph-map-pin' }), ' ', row.location]) : null,
            row.adhoc ? el('span', { class: 'chip chip-over', text: 'Ngoài danh sách' }) : null,
            satisfied ? el('span', { class: 'chip chip-ok', text: 'Đã kiểm đủ' }) : null,
          ]),
        ]),
        el('div', { class: 'card-figures' }, [
          el('div', {}, [
            el('div', { class: 'fig-label', text: 'Sổ sách' }),
            el('div', { class: 'fig-value', text: fmt(row.bookQty) }),
          ]),
          el('div', {}, [
            el('div', { class: 'fig-label', text: 'Đã kiểm' }),
            el('div', {
              class: 'fig-value',
              style: row.counted ? `color:${STATUS[row.status].color}` : '',
              text: row.counted ? fmt(row.counted) : '–',
            }),
          ]),
        ]),
      ]),
      el('div', { class: 'card-entry' }, [
        el('label', { class: 'entry-num' }, [el('span', { text: 'Đủ' }), okIn]),
        el('label', { class: 'entry-num dmg' }, [el('span', { text: 'Hư' }), dmgIn]),
        el('div', { style: 'align-self:flex-end' }, [signBtn]),
        el('div', { class: 'note-in' }, [noteIn]),
        el('div', { class: 'add' }, [addButton]),
      ]),
      entries.length
        ? el('div', { class: 'card-history' }, [
            el('span', { class: 'small muted', text: 'Các lần nhập:' }),
            ...entries.slice(0, 8).map(e => historyChip(e, { onChange: paintAll })),
          ])
        : null,
    ]);
  }

  /** Câu đầy đủ cho tooltip: ai nhập, lúc nào, có sửa không. */
  function nhanDayDu(entry) {
    const phan = [`${entry.by || 'Không rõ người nhập'} lúc ${fmtDateTime(entry.at)}`];
    if (entry.editedAt) {
      phan.push(`sửa lần cuối bởi ${entry.editedBy || 'không rõ'} lúc ${fmtDateTime(entry.editedAt)}`);
    }
    if (entry.note) phan.push(`ghi chú: ${entry.note}`);
    return phan.join(' — ');
  }

  function historyChip(entry, { withName = false, onChange = paintAll } = {}) {
    const item = st.itemByCode(entry.code);
    const qty = el('input', {
      class: 'q-edit', type: 'number', inputmode: 'numeric', value: String(entry.ok ?? 0),
      'aria-label': 'Sửa số lượng đủ',
    });
    const commit = () => {
      const v = n(qty.value, entry.ok);
      if (v === entry.ok) return;
      st.editCount(entry._id, { ok: v });
      toast('Đã sửa số', { kind: 'ok', ms: 1600 });
      onChange();
    };
    qty.addEventListener('blur', commit);
    qty.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); qty.blur(); } });

    return el('span', { class: 'hist' }, [
      withName ? el('span', { class: 'who', text: (item?.name || entry.code) + ' ' }) : null,
      qty,
      entry.damaged ? el('span', { class: 'd', text: `+${fmt(entry.damaged)} hư` }) : null,
      entry.note ? el('i', { class: 'ph ph-note', title: entry.note }) : null,
      // Ai nhập, lúc nào. Nhiều người cùng kiểm một mã thì phải phân biệt được.
      el('span', {
        class: 'who',
        text: `${entry.by || '—'} · ${fmtTime(entry.at)}`,
        title: nhanDayDu(entry),
      }),
      el('button', {
        class: 'x', type: 'button', 'aria-label': 'Xóa lần nhập này',
        onclick: async () => {
          const okDel = await confirm({
            title: 'Xóa lần nhập',
            message: `Xóa lần nhập ${fmt(entry.ok)}${entry.damaged ? ` + ${fmt(entry.damaged)} hư` : ''} của ${item?.name || entry.code}?`,
            detail: 'Số kiểm sẽ bị trừ lại tương ứng.',
            confirmLabel: 'Xóa', danger: true,
          });
          if (!okDel) return;
          st.removeCount(entry._id);
          toast('Đã xóa lần nhập', { kind: 'ok' });
          onChange();
        },
      }, [el('i', { class: 'ph ph-x' })]),
    ]);
  }

  async function addAdhoc(seed) {
    const name = await prompt({
      title: 'Thêm hàng ngoài danh sách',
      label: 'Tên hàng',
      value: seed || '',
      placeholder: 'Ví dụ: Tủ lạnh mini',
      hint: 'Mã sẽ tự tạo từ tên. Cùng một tên thì nhiều người thêm vẫn gộp về một mã.',
      confirmLabel: 'Thêm',
    });
    if (!name) return;
    const item = st.addAdhocItem(name);
    toast(`Đã thêm "${item.name}". Nhập số rồi bấm Cộng vào.`, { kind: 'ok' });
    searchInput.value = item.name;
    query = item.name;
    clearBtn.hidden = false;
    paintAll();
  }

  function whoBanner() {
    // Đã đăng nhập thì tên lấy từ tài khoản, không hỏi nữa.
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

function metric(label, value, sub, tone) {
  return el('div', { class: 'metric' }, [
    el('div', { class: 'metric-label', text: label }),
    el('div', { class: `metric-value${tone ? ' ' + tone : ''}`, text: value }),
    sub ? el('div', { class: 'metric-sub', text: sub }) : null,
  ]);
}

export default MODULE;
