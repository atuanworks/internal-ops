# Quản lý nội bộ

Web nội bộ nhiều chức năng. Trang chủ là một lưới ô chức năng; bấm vào ô nào thì
mở ra các màn hình của chức năng đó. Chức năng đầu tiên đã làm xong là **Kiểm kê
tài sản**; phần **Người dùng và phân quyền** đi kèm sẵn.

- Frontend tĩnh, không cần build, chạy được trên GitHub Pages hoặc Vercel.
- Chạy được offline: dữ liệu lưu ngay trên máy, có mạng thì tự đồng bộ.
- Backend là serverless function + MongoDB Atlas, dùng chung số liệu nhiều người.
- Đăng nhập bằng tên đăng nhập hoặc Google, phân 3 mức quyền.

---

## 1. Chạy thử trên máy

```bash
npx serve . -l 4173        # hoặc: python3 -m http.server 4173
```

Mở http://127.0.0.1:4173. Không cần máy chủ: web chạy chế độ "một mình", dữ liệu
nằm trong trình duyệt của máy đó.

---

## 2. Triển khai bản dùng chung

### 2.1. MongoDB Atlas (miễn phí)

1. Tạo tài khoản ở <https://www.mongodb.com/cloud/atlas>, tạo cluster **M0 (free)**.
2. **Database Access**: tạo user, đặt mật khẩu.
3. **Network Access**: thêm `0.0.0.0/0` (serverless không có IP cố định).
4. **Connect → Drivers**: copy chuỗi `mongodb+srv://...`.

### 2.2. Backend trên Vercel (miễn phí)

```bash
npm i -g vercel
vercel          # lần đầu: link project
vercel --prod
```

Vào Vercel → Project → **Settings → Environment Variables**, điền:

| Biến | Bắt buộc | Ví dụ |
|---|---|---|
| `MONGODB_URI` | có | `mongodb+srv://user:pass@cluster0.xxx.mongodb.net/` |
| `MONGODB_DB` | không | `quanly` |
| `AUTH_SECRET` | có | chuỗi ngẫu nhiên ≥ 24 ký tự (`openssl rand -hex 32`) |
| `ALLOWED_ORIGINS` | nên có | `https://TEN.github.io` |
| `JOIN_CODES` | nên có | `451ntt:ma-moi-nhan-vien` |
| `DEFAULT_ROLE` | không | `staff` (mặc định) |
| `WRITE_POLICY` | không | `items:manager,counts:staff` |
| `GOOGLE_CLIENT_ID` | nếu dùng Google | `...apps.googleusercontent.com` |
| `GOOGLE_ALLOWED_DOMAINS` | không | `congty.com` |
| `GOOGLE_OPEN_SIGNUP` | không | `1` cho phép mọi tài khoản Google tự vào |
| `ORG_NAME` | không | `Nhà hàng 451 NTT` |
| `ALLOW_KEY_AUTH` | không | `1` chỉ khi chưa có tài khoản nào |

Kiểm tra: mở `https://<api>.vercel.app/api/health`, phải thấy `"db":"ok"`.

### 2.3. Frontend trên GitHub Pages

```bash
git init && git add . && git commit -m "init"
git remote add origin https://github.com/TEN/kiem-ke.git
git push -u origin main
```

Repo → **Settings → Pages → Branch: main / root → Save**.
Link có dạng `https://TEN.github.io/kiem-ke/`.

> Cách đang dùng: cả web và API cùng trên Vercel (`vercel --prod`), region
> `sin1`. Bản chạy thật: https://kiemke-web-five.vercel.app

### 2.4. Nối hai bên

Web và API cùng trên Vercel thì **không cần điền gì**: app tự dùng tên miền đang
mở. Chỉ khi web để chỗ khác (GitHub Pages) mới vào **Cài đặt** → điền **Địa chỉ
máy chủ** = link Vercel → **Thử kết nối**.
Người đầu tiên đăng ký sẽ thành **Quản trị** của nhóm.

### 2.5. Đăng nhập Google (tùy chọn)

1. <https://console.cloud.google.com> → **APIs & Services → Credentials**
   → **Create OAuth client ID** → *Web application*.
2. **Authorized JavaScript origins**: thêm đúng gốc tên miền của web, ví dụ
   `https://TEN.github.io` (và `http://localhost:4173` khi chạy thử).
   Không cần điền *redirect URI*: cách đăng nhập này không chuyển trang.
3. Copy **Client ID** → dán vào biến `GOOGLE_CLIENT_ID` trên Vercel.
   Web tự lấy về qua `/api/config`, **không phải đi dán vào từng máy**.
4. Chọn cách cho người mới vào nhóm:
   - `JOIN_CODES="451ntt:ma-moi"` → ai có mã mời thì tự vào được.
   - `GOOGLE_OPEN_SIGNUP="1"` → cứ có tài khoản Google hợp lệ là vào được.
   - Không đặt gì cả → chỉ quản trị thêm tài khoản mới, an toàn nhất.
5. Muốn chặn theo công ty: `GOOGLE_ALLOWED_DOMAINS="congty.com"`.

**Gộp tài khoản theo email.** Ai đã có tài khoản mật khẩu, nếu trong hồ sơ có
email trùng với email Google, thì bấm nút Google sẽ vào thẳng tài khoản cũ,
giữ nguyên quyền, không tạo tài khoản thứ hai. Quản trị cũng có thể tạo trước
tài khoản và điền sẵn email Google của nhân viên.

**Cách máy chủ kiểm tra.** Mỗi lần đăng nhập, Google gửi về một ID token có chữ
ký. Máy chủ tải khóa công khai của Google (có nhớ lại nên không gọi lại mỗi
lần), tự kiểm chữ ký, rồi kiểm nơi phát hành, đúng ứng dụng, chưa hết hạn và
email đã xác minh. Token sửa ruột, token của ứng dụng khác, token ký bằng khóa
lạ đều bị từ chối. Phần này có kiểm thử tự động: `npm test`.

### 2.6. Trên iPhone

Mở link bằng Safari → nút **Chia sẻ → Thêm vào Màn hình chính**. Dùng như một app,
dữ liệu giữ lâu hơn. File `.html` tải về **không** chạy được trên iPhone, phải dùng link.

---

## 3. Phân quyền

| Quyền | Làm được gì |
|---|---|
| `admin` | Toàn quyền, thêm và khóa tài khoản, đổi quyền người khác |
| `manager` | Sửa danh mục, nhập thanh lý, chốt biên bản, xem báo cáo, xem danh sách người dùng |
| `staff` | Chỉ nhập số kiểm kê và ghi chú |

Chặn theo hai lớp:

- **Giao diện**: app và màn hình khai báo `roles: [...]`, ai không đủ quyền thì
  không thấy ô đó ở trang chủ và không vào được bằng đường dẫn.
- **Máy chủ**: `WRITE_POLICY` quyết định bảng nào cần quyền gì mới ghi được.
  Mặc định `items:manager, adjust:manager, users:admin`, còn lại `staff`.
  Lớp này mới là lớp thật; lớp giao diện chỉ để đỡ rối mắt.

---

## 4. Thêm chức năng mới

Hai bước, không đụng vào backend.

**Bước 1.** Tạo `assets/js/modules/donhang/index.js`:

```js
import { el } from '../../core/util.js';
import { panel, toast } from '../../core/ui.js';
import { collection } from '../../core/store.js';

const orders = collection('donhang');   // bảng mới, tự đồng bộ

export default {
  id: 'danhsach',                 // địa chỉ: #/donhang/danhsach
  title: 'Danh sách đơn',
  short: 'Đơn',                   // nhãn ngắn cho thanh dưới điện thoại
  icon: 'ph-receipt',             // tên icon Phosphor
  roles: ['admin', 'manager'],    // bỏ trống = ai cũng vào được
  badge: () => orders.size,       // số nhỏ cạnh tên menu
  mount({ view, go }) {
    view.append(panel({ title: 'Đơn hàng', body: [ el('p', { text: 'Nội dung' }) ] }));
    const off = orders.subscribe(() => { /* vẽ lại */ });
    return off;                   // dọn dẹp khi rời màn hình
  },
};
```

**Bước 2.** Khai báo trong `assets/js/modules/index.js`:

```js
import donhang from './donhang/index.js';

export const APPS = [
  // ...
  {
    id: 'donhang',
    title: 'Đơn hàng',
    tagline: 'Tạo đơn, theo dõi giao hàng',
    icon: 'ph-receipt',
    roles: ['admin', 'manager'],
    order: 20,
    screens: [donhang],           // màn hình đầu là mặc định
  },
];
```

Xong. Ô mới hiện ở trang chủ, có menu riêng, dữ liệu tự đồng bộ qua MongoDB.
Muốn chặn quyền ghi bảng mới thì thêm vào `WRITE_POLICY`, ví dụ `donhang:manager`.

---

## 5. Cấu trúc thư mục

```
index.html                 vỏ trang: thanh bên, thanh trên, thanh dưới điện thoại
assets/css/tokens.css      màu, bo góc, bóng đổ, nền sáng và tối
assets/css/app.css         thành phần giao diện
assets/js/core/
  registry.js   đăng ký app + màn hình, định tuyến, vẽ menu
  store.js      kho dữ liệu offline + bộ đồng bộ delta
  db.js         lưu xuống localStorage
  api.js        gọi REST, tự gắn token
  auth.js       phiên đăng nhập, vai trò, quyền
  login.js      màn hình đăng nhập
  settings.js   hộp thoại cài đặt, sao lưu, khôi phục
  ui.js         toast, hộp thoại, trạng thái trống và đang tải
  charts.js     biểu đồ
  excel.js      đọc và ghi file Excel
  util.js       hàm dùng chung
assets/js/domain/
  stocktake.js  nghiệp vụ kiểm kê: mã hàng, lần đếm, tổng hợp
assets/js/modules/
  index.js      KHAI BÁO CHỨC NĂNG
  home/         trang chủ
  dashboard/ inventory/ items/ closing/   các màn hình của Kiểm kê
  users/        người dùng và phân quyền
api/
  _lib.js       kết nối Mongo, CORS, kiểm tra quyền ghi
  _auth.js      băm mật khẩu, ký token, xác thực Google
  auth.js       đăng ký, đăng nhập, quản lý tài khoản
  collection.js CRUD cho mọi bảng
  sync.js       đồng bộ delta tất cả bảng một lượt
  health.js     kiểm tra máy chủ
```

---

## 6. Cách dữ liệu đồng bộ

Mỗi bản ghi có `_id`, `updatedAt`, và cờ `deleted` khi xóa. Máy nào sửa sau thì
bản đó thắng, trừ một ngoại lệ: thay đổi vừa gõ trên máy mà chưa kịp gửi đi thì
không bị bản từ máy chủ đè lên. Mỗi lần đồng bộ, máy đẩy phần chưa gửi và kéo về
mọi thứ mới hơn mốc lần trước, nên gói tin nhỏ và dùng được trên mạng yếu.

Mất mạng vẫn nhập bình thường; có mạng lại thì tự gửi. Đồng bộ chạy sau mỗi thay
đổi (gộp trong 2,5 giây), mỗi 30 giây, và khi quay lại tab.

---

## 7. Kiểm thử

```bash
npm install
npm test
```

Chạy 15 bài: băm mật khẩu, ký và đọc token, chặn theo vai trò, lọc tên miền,
và sáu tình huống token Google (hợp lệ, sai ứng dụng, sửa ruột, ký bằng khóa
lạ, hết hạn, email chưa xác minh), cộng một bài lấy khóa thật từ Google.

---


### File Excel mẫu để thử

`mau/danh-muc-mau.xlsx` dựng lại đúng kiểu file xuất từ phần mềm kế toán, kèm
các tình huống hay làm hỏng việc nạp:

| Trong file | App phải xử lý |
|---|---|
| 3 dòng tiêu đề công ty trước dòng tên cột | tự dò đúng dòng tên cột |
| Cột STT đứng trước cột mã | lấy đúng cột mã, không lấy số thứ tự |
| `NTT-004` xuất hiện 2 lần | gộp lại, cộng số lượng |
| `Hộp 2030`, `Hộp 2000x30` | tên nhìn như số vẫn giữ nguyên, không lẫn nhau |
| Ô số lượng bỏ trống | tính là 0, không làm hỏng tổng |
| Dòng `TỔNG CỘNG` cuối bảng | bỏ qua, nếu không tổng sẽ gấp đôi |

Nạp đúng phải ra **28 mã, tổng sổ sách 2.868**.

## 8. Giới hạn cần biết

- Chưa thử trên iPhone thật, chỉ thử trên trình duyệt máy tính thu nhỏ.
- Chưa có kiểm thử tự động.
- Đã chạy thật trên Vercel + MongoDB Atlas. Deploy xong nhớ mở `/api/health`,
  phải thấy `"db":"ok"`.
- Luồng bấm nút Google thật chưa thử được vì cần Client ID thật.
- Dữ liệu đã đồng bộ lên MongoDB **không** tự xóa sau 5 ngày; mốc 5 ngày chỉ áp
  dụng cho dữ liệu trên máy. Đổi hoặc tắt trong Cài đặt.
- Ai biết link và có tài khoản đều vào được. Khóa bí mật dự phòng
  (`ALLOW_KEY_AUTH`) nên tắt ngay khi đã có tài khoản.
