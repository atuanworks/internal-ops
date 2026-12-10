// Trang chủ: tổng quan nhanh, hướng dẫn quy trình 3 bước, và lối tắt các chức năng.

import { el, mount, fmt } from '../../core/util.js';
import * as auth from '../../core/auth.js';
import * as perms from '../../core/perms.js';
import * as config from '../../core/config.js';
import * as st from '../../domain/stocktake.js';

export function renderHome({ view, apps, go }) {
  const me = auth.user();
  const branch = config.get('branch');
  const hasKiemKe = apps.some(a => a.id === 'kiemke');

  if (!apps.length) {
    mount(view,
      el('div', { class: 'home-hero' }, [
        el('div', { class: 'home-hero-copy' }, [
          el('h2', { class: 'home-hello', text: me?.name ? `Chào ${me.name}` : 'Chào bạn' }),
          el('p', { class: 'home-hero-sub', text: 'Tài khoản của bạn chưa được mở chức năng nào. Nhờ quản trị cấp quyền giúp.' }),
        ]),
      ]),
      el('div', { class: 'empty' }, [
        el('i', { class: 'ph ph-lock-key' }),
        el('strong', { text: 'Chưa có chức năng nào mở cho bạn' }),
        el('p', { text: 'Quản trị vào mục Người dùng để cấp quyền cho tài khoản này.' }),
      ]),
    );
    return;
  }

  const rows = hasKiemKe ? st.summary() : [];
  const t = hasKiemKe ? st.totals(rows) : null;
  const dupeGroups = hasKiemKe ? st.sameNameMap(rows).size : 0;
  const pct = t?.items ? Math.round(t.progress * 100) : 0;

  const primaryAction = hasKiemKe
    ? (t.items
        ? el('button', { class: 'btn btn-primary', type: 'button', onclick: () => go('kiemke/kiemke') }, [
            el('i', { class: 'ph ph-list-magnifying-glass' }), 'Tiếp tục kiểm kê',
          ])
        : el('button', { class: 'btn btn-primary', type: 'button', onclick: () => go('kiemke/danhmuc') }, [
            el('i', { class: 'ph ph-upload-simple' }), 'Nạp danh mục Excel',
          ]))
    : null;

  const secondaryAction = hasKiemKe && t.items
    ? el('button', { class: 'btn', type: 'button', onclick: () => go('kiemke/chot') }, [
        el('i', { class: 'ph ph-seal-check' }), 'Biên bản chốt',
      ])
    : null;

  mount(view,
    el('section', { class: 'home-hero' }, [
      el('div', { class: 'home-hero-copy' }, [
        el('h2', { class: 'home-hello', text: me?.name ? `Chào ${me.name}` : 'Chào bạn' }),
        el('p', {
          class: 'home-hero-sub',
          text: hasKiemKe
            ? (t.items
                ? `${branch ? branch + ' · ' : ''}Đã kiểm ${fmt(t.checked)}/${fmt(t.items)} mã (${pct}%). Chọn nhanh một bước bên dưới để tiếp tục.`
                : `${branch ? branch + ' · ' : ''}Bắt đầu bằng việc nạp danh mục Excel, sau đó đi kiểm kê và xuất biên bản chốt.`)
            : 'Chọn chức năng bên dưới để bắt đầu làm việc.',
        }),
      ]),
      (primaryAction || secondaryAction) ? el('div', { class: 'home-hero-actions' }, [
        primaryAction,
        secondaryAction,
      ]) : null,
    ]),

    hasKiemKe ? el('section', {}, [
      el('div', { class: 'section-head' }, [
        el('h3', { text: 'Quy trình kiểm kê 3 bước' }),
        el('span', { text: 'Bấm vào từng bước để mở nhanh' }),
      ]),
      el('div', { class: 'workflow-grid' }, [
        stepCard({
          step: 'Bước 1',
          icon: 'ph-list-dashes',
          title: 'Nạp danh mục hàng',
          desc: 'Tải lên file Excel sổ sách hoặc thêm tay từng mã hàng cần kiểm.',
          statLeft: t.items ? `${fmt(t.items)} mã · ${fmt(t.book)} sổ sách` : 'Chưa có danh sách',
          chip: t.items ? { cls: 'chip-ok', text: 'Đã có danh mục' } : { cls: 'chip-warn', text: 'Cần nạp' },
          onClick: () => go('kiemke/danhmuc'),
        }),
        stepCard({
          step: 'Bước 2',
          icon: 'ph-list-magnifying-glass',
          title: 'Kiểm kê thực tế',
          desc: 'Tìm nhanh theo mã hoặc tên, nhập số đủ, số hư và xử lý các mã trùng tên.',
          statLeft: t.items ? `${fmt(t.checked)}/${fmt(t.items)} mã (${pct}%)` : 'Chờ danh mục',
          chip: t.items && t.checked === t.items
            ? { cls: 'chip-ok', text: 'Hoàn thành' }
            : t.checked > 0
              ? { cls: 'chip-accent', text: 'Đang kiểm' }
              : { cls: 'chip-none', text: 'Chưa bắt đầu' },
          onClick: () => go('kiemke/kiemke'),
        }),
        stepCard({
          step: 'Bước 3',
          icon: 'ph-seal-check',
          title: 'Đối chiếu & Chốt sổ',
          desc: 'Xem số mất/dư, nhập thanh lý, gộp theo tên và xuất file Excel biên bản.',
          statLeft: t.items
            ? `${fmt(t.low + t.over)} mã lệch${dupeGroups ? ` · ${fmt(dupeGroups)} nhóm trùng tên` : ''}`
            : 'Chưa có số liệu',
          chip: t.checked > 0 ? { cls: 'chip-accent', text: 'Sẵn sàng chốt' } : { cls: 'chip-none', text: 'Chờ kiểm kê' },
          onClick: () => go('kiemke/chot'),
        }),
      ]),
    ]) : null,

    el('section', {}, [
      el('div', { class: 'section-head' }, [
        el('h3', { text: 'Tất cả chức năng' }),
        el('span', { text: 'Truy cập trực tiếp từng màn hình' }),
      ]),
      el('div', { class: 'app-grid' }, [
        ...(hasKiemKe ? [
          shortcutTile({
            title: 'Tổng quan tiến độ',
            tagline: 'Biểu đồ trạng thái, mã lệch nhiều nhất và năng suất theo người',
            icon: 'ph-chart-donut',
            accent: 'var(--a-600)',
            badge: t.items ? `${pct}%` : null,
            onClick: () => go('kiemke/tongquan'),
          }),
          ...(perms.can('nhatky') ? [shortcutTile({
            title: 'Nhật ký thao tác',
            tagline: 'Lịch sử ai nạp danh mục, nhập số, sửa hoặc xóa lúc nào',
            icon: 'ph-clock-counter-clockwise',
            accent: '#5d388f',
            onClick: () => go('kiemke/nhatky'),
          })] : []),
        ] : []),
        ...apps.filter(a => a.id !== 'kiemke').map(app => shortcutTile({
          title: app.title,
          tagline: app.tagline,
          icon: app.icon,
          accent: app.accent,
          onClick: () => go(app.id),
        })),
      ]),
    ]),
  );
}

function stepCard({ step, icon, title, desc, statLeft, chip, onClick }) {
  return el('button', { class: 'step-card', type: 'button', onclick: onClick }, [
    el('div', { class: 'step-top' }, [
      el('span', { class: 'step-num' }, [el('i', { class: `ph-bold ${icon}` }), step]),
      chip ? el('span', { class: `chip ${chip.cls}`, text: chip.text }) : null,
    ]),
    el('div', { class: 'step-title', text: title }),
    el('div', { class: 'step-desc', text: desc }),
    el('div', { class: 'step-stat' }, [
      el('span', { text: statLeft }),
      el('i', { class: 'ph ph-arrow-right', 'aria-hidden': 'true' }),
    ]),
  ]);
}

function shortcutTile({ title, tagline, icon, accent, badge, onClick }) {
  return el('button', {
    class: 'app-tile', type: 'button',
    onclick: onClick,
    style: accent ? `--tile-accent:${accent}` : null,
  }, [
    el('span', { class: 'tile-icon', 'aria-hidden': 'true' }, [el('i', { class: `ph-bold ${icon || 'ph-squares-four'}` })]),
    el('span', { class: 'tile-body' }, [
      el('span', { class: 'tile-title', text: title }),
      tagline ? el('span', { class: 'tile-tagline', text: tagline }) : null,
      badge ? el('span', { class: 'chip chip-accent', text: badge }) : null,
    ]),
    el('i', { class: 'ph ph-arrow-right tile-go', 'aria-hidden': 'true' }),
  ]);
}

export default renderHome;
