// Tổng quan: tiến độ kiểm kê, mã lệch nhiều nhất, khối lượng theo người.

import { el, clear, fmt, fmtSigned, fmtDateTime, STATUS } from '../../core/util.js';
import { panel, empty } from '../../core/ui.js';
import { statusMeter, barRows, divergingRows, FILL } from '../../core/charts.js';
import * as st from '../../domain/stocktake.js';
import { on } from '../../core/bus.js';
import { go } from '../../core/registry.js';

const MODULE = {
  id: 'tongquan',
  title: 'Tổng quan',
  short: 'Tổng quan',
  icon: 'ph-chart-donut',
  order: 5,
  inTabBar: true,
  mount,
};

function mount({ view }) {
  const host = el('div', { class: 'stack' });
  view.append(host);

  function paint() {
    clear(host);
    const rows = st.summary();
    const t = st.totals(rows);

    if (!rows.length) {
      host.append(empty({
        icon: 'ph-chart-bar',
        title: 'Chưa có số liệu để tổng hợp',
        text: 'Nạp danh mục hàng rồi bắt đầu kiểm kê. Màn hình này sẽ tự cập nhật.',
        action: { label: 'Mở Danh mục', icon: 'ph-arrow-right', onClick: () => go('kiemke/danhmuc') },
      }));
      return;
    }

    /* Tiến độ: status palette, mỗi khúc đều có nhãn chữ và số */
    const meter = statusMeter([
      { key: 'ok',   label: 'Đủ',        value: t.ok,   fill: FILL.ok },
      { key: 'low',  label: 'Thiếu',     value: t.low,  fill: FILL.low },
      { key: 'over', label: 'Thừa',      value: t.over + (t.adhoc || 0), fill: FILL.over },
      { key: 'none', label: 'Chưa kiểm', value: t.none, fill: FILL.none },
    ], { total: t.items });

    /* Mã lệch nhiều nhất: phân cực quanh mốc 0 */
    const worst = rows
      .filter(r => r.counted > 0 && r.diff !== 0)
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
      .slice(0, 10)
      .map(r => ({ label: r.name, sub: r.code, value: r.diff }));

    /* Khối lượng theo người: một chỉ số, một màu */
    const perPerson = new Map();
    for (const c of st.counts.all()) {
      const who = c.by || 'Không rõ';
      const cur = perPerson.get(who) || { label: who, value: 0, entries: 0 };
      cur.value += (c.ok || 0) + (c.damaged || 0);
      cur.entries += 1;
      perPerson.set(who, cur);
    }
    const people = [...perPerson.values()]
      .sort((a, b) => b.value - a.value)
      .map(p => ({ ...p, sub: `${fmt(p.entries)} lần nhập`, fill: FILL.accent }));

    const damaged = rows.filter(r => r.damaged > 0)
      .sort((a, b) => b.damaged - a.damaged).slice(0, 8)
      .map(r => ({ label: r.name, sub: r.code, value: r.damaged, fill: FILL.dmg }));

    host.append(
      el('div', { class: 'metrics' }, [
        metric('Tiến độ', `${Math.round(t.progress * 100)}%`, `${fmt(t.checked)}/${fmt(t.items)} mã đã kiểm`),
        metric('Đếm được', fmt(t.counted), `Sổ sách ${fmt(t.book)}`),
        metric('Lệch tổng', fmtSigned(t.diff), t.diff === 0 ? 'Khớp sổ sách' : t.diff > 0 ? 'Nhiều hơn sổ sách' : 'Ít hơn sổ sách',
          t.diff === 0 ? 'ok' : t.diff > 0 ? 'over' : 'low'),
        metric('Hư hủy', fmt(t.damaged), `${fmt(t.withNote)} mã có ghi chú`),
        metric('Người kiểm', fmt(t.people.length), t.people.join(', ') || 'Chưa ai nhập'),
        metric('Lần nhập', fmt(t.entries), t.lastAt ? `Gần nhất ${fmtDateTime(t.lastAt)}` : 'Chưa có'),
      ]),

      panel({ title: 'Tiến độ theo trạng thái', body: [meter] }),

      el('div', { class: 'grid-2' }, [
        panel({
          title: 'Lệch nhiều nhất so với sổ sách',
          body: [divergingRows(worst)],
        }),
        panel({
          title: 'Khối lượng đã đếm theo người',
          body: [barRows(people, { emptyText: 'Chưa có lần nhập nào' })],
        }),
      ]),

      panel({
        title: 'Hàng hư hủy',
        body: [barRows(damaged, { emptyText: 'Chưa ghi nhận hàng hư hủy' })],
      }),

      panel({
        title: 'Mã trùng tên, khác mã',
        body: [nameTable(st.byName(rows))],
      }),
    );
  }

  function nameTable(groups) {
    const dupes = groups.filter(g => g.codeCount > 1);
    if (!dupes.length) {
      return el('p', { class: 'muted small', text: 'Mỗi tên hàng đang ứng với đúng một mã.' });
    }
    return el('div', { class: 'table-scroll' }, [
      el('table', { class: 'grid' }, [
        el('thead', {}, [el('tr', {}, [
          el('th', { text: 'Tên hàng' }),
          el('th', { class: 'n', text: 'Số mã' }),
          el('th', { class: 'n', text: 'Sổ sách' }),
          el('th', { class: 'n', text: 'Đã kiểm' }),
          el('th', { class: 'n', text: 'Lệch' }),
          el('th', { text: 'Ghi nhận' }),
        ])]),
        el('tbody', {}, dupes.slice(0, 25).map(g => el('tr', {}, [
          el('td', {}, [
            el('div', { class: 'cell-title', text: g.name }),
            el('div', { class: 'cell-sub', text: g.codes.join(', ') }),
          ]),
          el('td', { class: 'n num', text: fmt(g.codeCount) }),
          el('td', { class: 'n num', text: fmt(g.bookQty) }),
          el('td', { class: 'n num', text: fmt(g.counted) }),
          el('td', { class: 'n num', text: g.diff === 0 ? '0' : fmtSigned(g.diff) }),
          el('td', { class: 'small' }, [
            g.mismatchByCode
              ? el('span', { class: 'chip chip-over', text: 'Khớp theo tên, lệch theo mã' })
              : el('span', { class: `chip ${STATUS[g.diff === 0 ? 'ok' : g.diff > 0 ? 'over' : 'low'].chip}`,
                  text: g.diff === 0 ? 'Khớp' : g.diff > 0 ? 'Thừa' : 'Thiếu' }),
          ]),
        ]))),
      ]),
    ]);
  }

  paint();
  const off = on('store:changed', paint);
  return () => off();
}

function metric(label, value, sub, tone) {
  return el('div', { class: 'metric' }, [
    el('div', { class: 'metric-label', text: label }),
    el('div', { class: `metric-value${tone ? ' ' + tone : ''}`, text: value }),
    sub ? el('div', { class: 'metric-sub', text: sub }) : null,
  ]);
}

export default MODULE;
