// Chart components, built in plain SVG/HTML to the dataviz spec:
//  - thin marks, 4px rounded data-ends anchored to the baseline
//  - a 2px surface gap between adjacent fills
//  - legend always present for 2+ series, with direct value labels
//  - identity never by colour alone: every mark carries a text label
//  - hover tooltip on every mark
//  - a table view is always reachable (the Danh mục and Chốt tables)

import { el, clear, fmt } from './util.js';

export const FILL = {
  ok:   'var(--c-ok)',
  low:  'var(--c-low)',
  over: 'var(--c-over)',
  none: 'var(--c-none)',
  dmg:  'var(--c-dmg)',
  accent: 'var(--a-600)',
};

/**
 * Segmented progress bar for statuses (status palette, not categorical).
 * segments: [{ key, label, value, fill }]
 */
export function statusMeter(segments, { total } = {}) {
  const sum = total ?? segments.reduce((s, x) => s + x.value, 0);
  const bar = el('div', { class: 'meter', role: 'img', 'aria-label':
    segments.map(s => `${s.label}: ${fmt(s.value)}`).join(', ') });

  const live = segments.filter(s => s.value > 0);
  live.forEach((s, i) => {
    const pct = sum ? (s.value / sum) * 100 : 0;
    bar.append(el('span', {
      style: `width:${pct}%;background:${s.fill};${i < live.length - 1 ? 'margin-right:2px;' : ''}`,
      title: `${s.label}: ${fmt(s.value)}`,
    }));
  });
  if (!live.length) bar.append(el('span', { style: 'width:100%;background:var(--c-none)' }));

  const legend = el('div', { class: 'meter-legend' }, segments.map(s =>
    el('span', {}, [
      el('span', { class: 'swatch', style: `background:${s.fill}`, 'aria-hidden': 'true' }),
      el('span', { text: s.label + ' ' }),
      el('b', { class: 'num', text: fmt(s.value) }),
    ])));

  return el('div', {}, [bar, legend]);
}

/**
 * Horizontal bars, one row per entity. Single measure, so no legend box:
 * the panel title names it. Values are direct-labelled at the row end.
 * rows: [{ label, sub, value, fill, note }]
 */
export function barRows(rows, { max, formatValue = fmt, emptyText = 'Chưa có số liệu' } = {}) {
  if (!rows.length) return el('p', { class: 'muted small', text: emptyText });
  const peak = max ?? Math.max(...rows.map(r => Math.abs(r.value)), 1);

  return el('div', { class: 'bars' }, rows.map(r => {
    const pct = Math.min(100, (Math.abs(r.value) / peak) * 100);
    return el('div', { class: 'bar-row', title: `${r.label}: ${formatValue(r.value)}` }, [
      el('div', { class: 'bar-label' }, [
        el('span', { class: 'bar-name', text: r.label }),
        r.sub ? el('span', { class: 'bar-sub', text: r.sub }) : null,
      ]),
      el('div', { class: 'bar-track' }, [
        el('div', { class: 'bar-fill', style: `width:${pct}%;background:${r.fill || FILL.accent}` }),
      ]),
      el('div', { class: 'bar-value num', text: formatValue(r.value) }),
    ]);
  }));
}

/**
 * Diverging bars around a zero baseline: polarity, not magnitude.
 * Thiếu goes left (warm), thừa goes right (cool), midpoint is a neutral rule.
 * rows: [{ label, sub, value }]  value < 0 = thiếu, > 0 = thừa
 */
export function divergingRows(rows, { emptyText = 'Không có mã nào lệch' } = {}) {
  if (!rows.length) return el('p', { class: 'muted small', text: emptyText });
  const peak = Math.max(...rows.map(r => Math.abs(r.value)), 1);

  const body = rows.map(r => {
    const pct = Math.min(50, (Math.abs(r.value) / peak) * 50);
    const negative = r.value < 0;
    return el('div', {
      class: 'bar-row',
      title: `${r.label}: ${negative ? 'thiếu' : 'thừa'} ${fmt(Math.abs(r.value))}`,
    }, [
      el('div', { class: 'bar-label' }, [
        el('span', { class: 'bar-name', text: r.label }),
        r.sub ? el('span', { class: 'bar-sub', text: r.sub }) : null,
      ]),
      el('div', { class: 'bar-track diverging' }, [
        el('div', { class: 'zero-rule', 'aria-hidden': 'true' }),
        el('div', {
          class: `bar-fill ${negative ? 'to-left' : 'to-right'}`,
          style: `width:${pct}%;background:${negative ? FILL.low : FILL.over}`,
        }),
      ]),
      el('div', {
        class: 'bar-value num',
        style: `color:${negative ? 'var(--low-fg)' : 'var(--over-fg)'}`,
        text: (r.value > 0 ? '+' : '') + fmt(r.value),
      }),
    ]);
  });

  return el('div', {}, [
    el('div', { class: 'bars' }, body),
    el('div', { class: 'meter-legend' }, [
      el('span', {}, [
        el('span', { class: 'swatch', style: `background:${FILL.low}`, 'aria-hidden': 'true' }),
        'Thiếu so với sổ sách (bên trái)',
      ]),
      el('span', {}, [
        el('span', { class: 'swatch', style: `background:${FILL.over}`, 'aria-hidden': 'true' }),
        'Thừa so với sổ sách (bên phải)',
      ]),
    ]),
  ]);
}

/** Big single number. Not a chart: the headline form. */
export function hero(value, { label, sub, tone } = {}) {
  return el('div', {}, [
    label ? el('div', { class: 'metric-label', text: label }) : null,
    el('div', { class: 'hero-num' + (tone ? ' ' + tone : ''), text: value }),
    sub ? el('div', { class: 'metric-sub', text: sub }) : null,
  ]);
}

export { clear };
