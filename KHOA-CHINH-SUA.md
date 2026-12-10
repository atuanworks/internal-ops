# Các phần đã khóa không cho chỉnh sửa

## Mục đích
Đảm bảo tính nhất quán dữ liệu và tránh sai sót khi nhiều người dùng làm việc cùng lúc.

---

## 1. ✅ Lịch sử "Vừa nhập gần đây" (inventory/index.js)

**Khóa:**
- ❌ Không cho sửa số lượng đã nhập
- ❌ Không hiển thị nút xóa lần nhập
- ✅ Chỉ cho xem lịch sử audit log

**Lý do:**
- Đây là lịch sử audit, cần giữ nguyên để truy vết
- Tránh xung đột khi đồng bộ dữ liệu
- Đảm bảo tính minh bạch "ai làm gì khi nào"

**File:** `/assets/js/modules/inventory/index.js`
- Dòng ~250: `canEdit = false` (cứng)
- Dòng ~280: Xóa nút Delete
- Dòng ~232: Cập nhật text hướng dẫn

---

## 2. ✅ Biên bản chốt - Cột "Thanh lý" (closing/index.js)

**Khóa:**
- ❌ Không cho nhập số thanh lý trực tiếp trong bảng
- ✅ Hiển thị read-only

**Lý do:**
- Dữ liệu chốt sổ không nên sửa tùy tiện
- Cột "Thanh lý" ảnh hưởng trực tiếp đến tính toán Mất/Dư
- Đảm bảo biên bản chính xác khi in hoặc xuất Excel

**File:** `/assets/js/modules/closing/index.js`
- Dòng ~145-154: Thay input thành span read-only

---

## 3. ✅ Danh mục - Sửa/Xóa từng mã (items/index.js)

**Khóa:**
- ❌ Không hiển thị nút "Sửa" cho từng mã
- ❌ Không hiển thị nút "Xóa" cho từng mã
- ✅ Hiển thị "Chỉ xem" hoặc "—"

**Lý do:**
- Danh mục nên được quản lý tập trung qua file Excel
- Tránh sửa rời rạc gây mất đồng bộ
- Mã tài sản gắn với số đã kiểm, sửa/xóa tùy tiện gây sai lệch

**File:** `/assets/js/modules/items/index.js`
- Dòng ~171-174: Thay nút Sửa/Xóa thành text "—"
- Dòng ~208-211: Thay nút mobile thành "Chỉ xem"

---

## 4. ✅ Danh mục - Các nút thao tác (items/index.js)

**Khóa:**
- ❌ Xóa nút "Nạp thêm vào danh sách"
- ❌ Xóa nút "Thêm tay một mã"
- ❌ Xóa nút "Xóa hết"
- ✅ Chỉ giữ nút "Nạp file để xem"

**Lý do:**
- Danh mục chỉ được nạp từ file Excel chính thức
- Tránh thêm mã tùy tiện gây lộn xộn
- Đảm bảo nguồn dữ liệu duy nhất (single source of truth)

**File:** `/assets/js/modules/items/index.js`
- Dòng ~54-63: Cập nhật dropzone, chỉ giữ nút "Nạp file để xem"
- Dòng ~84-87: Xóa nút "Xóa hết", thay bằng "Chế độ chỉ xem"

---

## ⚠️ KHÔNG khóa

### ✅ Phần nhập số kiểm kê (inventory/index.js)
**Lý do:** Đây là chức năng cốt lõi của ứng dụng, nhân viên cần nhập số thực tế khi kiểm kê.

### ✅ Ghi chú khi kiểm kê
**Lý do:** Người kiểm cần ghi chú về tình trạng hàng hóa (hư, mất, v.v.)

---

## Tóm tắt

| Phần | Trạng thái | Mức độ |
|------|-----------|--------|
| Lịch sử "Vừa nhập gần đây" | 🔒 Khóa hoàn toàn | Chỉ xem |
| Biên bản chốt - Thanh lý | 🔒 Khóa hoàn toàn | Chỉ xem |
| Danh mục - Sửa/Xóa mã | 🔒 Khóa hoàn toàn | Chỉ xem |
| Danh mục - Thêm/Xóa hàng loạt | 🔒 Khóa hoàn toàn | Chỉ nạp Excel |
| Nhập số kiểm kê | ✅ Cho phép | Chức năng chính |
| Ghi chú kiểm kê | ✅ Cho phép | Cần thiết |

---

## Cách mở khóa (nếu cần sau này)

1. Tìm các comment: `// Khóa chỉnh sửa...`
2. Khôi phục code cũ từ git history
3. Hoặc liên hệ dev để được hỗ trợ

---

**Ngày cập nhật:** 2024-12-10
**Người thực hiện:** Kiro AI
