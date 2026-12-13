# Trường học và phân quyền ứng dụng trong Edu AI

Hiệu trưởng khởi tạo trường. Giáo viên gắn tài khoản Edu AI vào trường. Ban giám hiệu duyệt thành viên và phân quyền ứng dụng. Quản trị hệ thống chỉ xác minh trường.

## Vai trò

| Vai trò | Phạm vi | Việc chính |
|---|---|---|
| Quản trị hệ thống | Toàn nền tảng | Xác minh trường, đặt gói ứng dụng tối đa (`appCeiling`) |
| Hiệu trưởng (chủ trường, `ownerUid`) | Toàn trường | Như phó hiệu trưởng; thêm/sửa phó hiệu trưởng, chuyển quyền chủ trường |
| Phó hiệu trưởng (`vice_principal`) | Toàn trường | Duyệt yêu cầu, chia tổ, phân quyền ứng dụng, mở/khóa kỳ KPI, phê duyệt KPI |
| Tổ trưởng (`reviewer`) | Tổ của mình | Xét duyệt KPI của tổ |
| Giáo viên / Nhân viên (`teacher` / `staff`) | Cá nhân | Dùng ứng dụng được cấp, tự đánh giá KPI |

Vai trò được hệ thống **tự nhận diện**. Người dùng không còn phải chọn chức vụ khi vào EduKPI.

## Luồng sử dụng

1. **Hiệu trưởng** khởi tạo trường theo một trong hai cách:
   - Tài khoản chờ duyệt: đăng ký, đăng nhập, rồi chọn "Tôi là hiệu trưởng – khởi tạo trường mới".
   - Tài khoản đã hoạt động: vào EduKPI, chọn "Thiết lập trường mới".

   Trường mới ở trạng thái `pending`.
2. **Quản trị hệ thống** mở Quản lý giáo viên, vào mục "Trường học trong hệ sinh thái" và bấm **Xác minh**. Thao tác này kích hoạt luôn tài khoản hiệu trưởng.
3. Hiệu trưởng vào EduKPI, chọn **Quản trị trường**, rồi mở tab **Mời giáo viên** để gửi link hoặc QR (`?join=MÃ_TRƯỜNG`).
4. **Giáo viên** mở link mời. Có hai trường hợp:
   - Chưa có tài khoản: đăng ký (mã trường được điền sẵn). Yêu cầu được gửi ngay khi đăng ký.
   - Đã có tài khoản: đăng nhập rồi gửi yêu cầu.
5. Ban giám hiệu chọn tổ và vai trò rồi bấm **Duyệt** (hoặc "Duyệt tất cả"). Một lần ghi sẽ:
   - tạo hồ sơ thành viên;
   - gắn `teachers/{uid}.schoolId`;
   - cấp `allowedApps` theo vai trò;
   - kích hoạt tài khoản (chỉ khi trường đã xác minh).

   Giáo viên đang mở màn hình chờ sẽ vào thẳng hệ sinh thái.

## Đăng nhập một lần

- Mọi vai trò (hiệu trưởng, phó hiệu trưởng, tổ trưởng, giáo viên, nhân viên) chỉ đăng nhập **một lần** ở cổng Edu AI. Không còn form đăng nhập riêng của EduKPI.
- Mở EduKPI là vào thẳng trường. Trường được chọn theo thứ tự ưu tiên:
  1. link mời;
  2. `teachers/{uid}.schoolId`;
  3. trường đã vào gần nhất trên thiết bị.
- Tài khoản được gắn `schoolId` khi:
  - được duyệt vào trường;
  - được thêm trực tiếp làm thành viên;
  - tự khởi tạo trường.
- Thành viên cũ chưa có `schoolId` được gắn tự động khi ban giám hiệu mở EduKPI. Mỗi thiết bị làm một lần.

## Phân quyền ứng dụng

```
Quyền thực tế = Gói tối đa của trường ∩ (Gói theo vai trò + Cấp thêm riêng − Thu hồi riêng)
```

- **Gói theo vai trò** (`kpiSchools/{mã}.roleApps`) được chỉnh trong tab "Phân quyền ứng dụng". Mặc định:
  - giáo viên, tổ trưởng, phó hiệu trưởng: dùng mọi ứng dụng;
  - nhân viên: EduKPI, Trợ lý AI, Gộp Excel, Gộp PDF.
- **Ngoại lệ cá nhân** (`members/{uid}.grantApps` / `revokeApps`) được chỉnh bằng nút "Chỉnh sửa" trên từng thành viên.
- Khi một tài khoản dùng được mọi ứng dụng và trường không giới hạn gói, `allowedApps` bị xóa. Ứng dụng thêm sau này nhờ vậy tự mở được.
- Tài khoản không thuộc trường nào giữ nguyên hành vi cũ: không có `allowedApps` thì dùng mọi ứng dụng.

## Kiểm tra ở máy chủ (Firestore rules)

- `appAllowed([...])` kiểm tra `teachers/{uid}.allowedApps` khi:
  - tạo đề thi (`exam-manager` / `question-studio`);
  - tạo bài đăng hoặc chuyên mục tường học tập (`learning-wall` / `plicker`);
  - tự chấm KPI (`kpi-manager`).
- Ban giám hiệu chỉ sửa được 3 trường `status`, `schoolId`, `allowedApps` của hồ sơ giáo viên, và chỉ khi:
  - giáo viên đã gửi yêu cầu, đã là thành viên, hoặc đang thuộc trường đó;
  - `allowedApps` nằm trong gói tối đa;
  - nếu kích hoạt (`status: active`): trường đã được xác minh.

  Ban giám hiệu không khóa được tài khoản và không động được tới tài khoản của trường khác.
- Mã trường không phải mật khẩu. Người có mã chỉ gửi được yêu cầu.
- Nhật ký phân quyền (`kpiSchools/{mã}/auditLog`) chỉ cho ghi thêm, không cho sửa hay xóa.

## Kiểm thử

```bash
npm run test:school-access
npx firebase-tools emulators:exec --project demo-learning-wall --config firebase.learning-wall.json --only firestore "npm run test:school-rules && npm run test:kpi-rules"
```

Workflow `.github/workflows/deploy-school-rules.yml` chạy toàn bộ kiểm thử rules trong emulator rồi mới triển khai lên Firestore. Workflow cần secret `FIREBASE_SERVICE_ACCOUNT_JSON`.

## Giới hạn hiện tại

- Mỗi tài khoản do một trường quản lý quyền ứng dụng (`schoolId`). Tài khoản vẫn có thể là thành viên KPI của nhiều trường.
- Chưa có nhập danh sách giáo viên từ Excel. Giáo viên tham gia qua link mời và được duyệt nhanh hàng loạt.
- Quyền ứng dụng mới chỉ được kiểm tra ở máy chủ cho các thao tác ghi kể trên. Các ứng dụng chạy hoàn toàn trên trình duyệt (trò chơi, công cụ) chỉ được chặn ở giao diện.
