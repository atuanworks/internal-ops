// ============================================================
//  KHAI BÁO CHỨC NĂNG CỦA WEB
//
//  Mỗi "app" là một ô ở Trang chủ. Bấm vào ô mới mở ra các màn hình bên trong.
//
//  Thêm chức năng mới, ví dụ "Đơn hàng":
//
//  1. Tạo assets/js/modules/donhang/index.js, export default một SCREEN:
//
//       export default {
//         id: 'danhsach',            // địa chỉ: #/donhang/danhsach
//         title: 'Danh sách đơn',
//         short: 'Đơn',              // nhãn ngắn cho thanh dưới điện thoại
//         icon: 'ph-receipt',        // tên icon Phosphor
//         roles: ['admin','manager'],// bỏ trống = ai cũng vào được
//         badge: () => 5,            // số nhỏ cạnh tên menu (không bắt buộc)
//         mount({ view, params, ctx, go }) {
//           view.append(...);        // vẽ giao diện
//           return () => {};         // dọn dẹp khi rời màn hình
//         },
//       };
//
//  2. Lưu dữ liệu: collection('donhang') trong core/store.js là xong.
//     Backend không cần sửa: /api/sync và /api/collection nhận mọi bảng.
//     Muốn chặn quyền ghi thì đặt biến WRITE_POLICY trên máy chủ,
//     ví dụ WRITE_POLICY=donhang:manager
//
//  3. Khai báo app ở dưới đây.
// ============================================================

import dashboard from './dashboard/index.js';
import inventory from './inventory/index.js';
import items from './items/index.js';
import closing from './closing/index.js';
import activity from './activity/index.js';
import users from './users/index.js';

export const APPS = [
  {
    id: 'kiemke',
    title: 'Kiểm kê tài sản',
    tagline: 'Đếm hàng, đối chiếu sổ sách, xuất biên bản chốt',
    icon: 'ph-clipboard-text',
    accent: 'var(--a-600)',
    // Mọi vai trò đều vào được; nhân viên chỉ thấy màn hình đếm và tổng quan.
    // Admin bật tắt chức năng này cho từng tài khoản ở mục Người dùng.
    order: 10,
    screens: [dashboard, inventory, items, closing, activity],
  },
  {
    id: 'hethong',
    title: 'Người dùng và phân quyền',
    tagline: 'Thêm tài khoản, đổi quyền, khóa người nghỉ việc',
    icon: 'ph-users-three',
    accent: '#2f6fb5',
    roles: ['admin', 'manager'],
    order: 90,
    screens: [users],
  },
];

export default APPS;
