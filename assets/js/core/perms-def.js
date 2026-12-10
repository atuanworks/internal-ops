// Danh sách quyền trong nhóm, dùng chung cho app (trình duyệt) và máy chủ (api/).
// File này không được import gì của trình duyệt hay của Node: hai bên cùng đọc.
//
// Mỗi quyền có một mức tối thiểu: 'staff' (nhân viên trở lên), 'manager'
// (quản lý trở lên) hoặc 'admin' (chỉ quản trị). Quản trị chỉnh ở mục Người dùng.
// Việc của riêng quản trị (tạo tài khoản, chi nhánh, phân quyền) không nằm ở đây.

export const ROLE_RANK = { admin: 3, manager: 2, staff: 1 };
export const LEVELS = ['staff', 'manager', 'admin'];

export const PERMS = [
  { id: 'kiem',       nhom: 'Kiểm kê',   label: 'Nhập số kiểm, trừ bớt, đếm lại', help: 'Việc chính khi đi đếm hàng.', def: 'staff' },
  { id: 'hangmoi',    nhom: 'Kiểm kê',   label: 'Thêm hàng ngoài danh sách',       help: 'Gặp món không có trong sổ sách thì thêm vào để đếm.', def: 'staff' },
  { id: 'sualannhap', nhom: 'Kiểm kê',   label: 'Sửa, xóa lần nhập của người khác', help: 'Mọi lần sửa đều ghi vào Nhật ký.', def: 'manager' },
  { id: 'danhmuc',    nhom: 'Danh mục',  label: 'Nạp file và sửa danh mục',          help: 'Nạp Excel, thêm, sửa, xóa mã trong sổ sách.', def: 'manager' },
  { id: 'bienban',    nhom: 'Chốt sổ',   label: 'Xem biên bản chốt, xuất Excel',     help: 'Bảng đối chiếu mất, dư, hư hủy.', def: 'manager' },
  { id: 'thanhly',    nhom: 'Chốt sổ',   label: 'Ghi số thanh lý',                    help: 'Nhập ở bảng biên bản chốt.', def: 'manager' },
  { id: 'chot',       nhom: 'Chốt sổ',   label: 'Chốt và mở lại đợt kiểm',            help: 'Chốt xong mọi người chỉ xem.', def: 'manager' },
  { id: 'nhatky',     nhom: 'Theo dõi',  label: 'Xem nhật ký hoạt động',              help: 'Ai làm gì, lúc nào.', def: 'manager' },
  { id: 'nguoidung',  nhom: 'Theo dõi',  label: 'Xem danh sách người dùng',           help: 'Chỉ xem. Tạo, khóa tài khoản vẫn là việc của quản trị.', def: 'manager' },
];

export const PERM_IDS = new Set(PERMS.map(p => p.id));

/** Gộp phần đã lưu với mặc định. Giá trị lạ thì dùng mặc định. */
export function resolvePerms(stored) {
  const out = {};
  for (const p of PERMS) {
    const v = stored && typeof stored === 'object' ? stored[p.id] : undefined;
    out[p.id] = LEVELS.includes(v) ? v : p.def;
  }
  return out;
}

/** Vai trò này có được làm việc này không. Quản trị luôn được. */
export function roleAllowed(perms, role, id) {
  if (role === 'admin') return true;
  const need = (perms && perms[id]) || PERMS.find(p => p.id === id)?.def || 'admin';
  return (ROLE_RANK[role] ?? 0) >= (ROLE_RANK[need] ?? 99);
}
