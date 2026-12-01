# Software Requirements Specification (SRS)
## Film Photography Creative Space & Analog Lab Platform (`FPDP-8`)

### 1. Vai trò người dùng (4 Roles RBAC)
1. **CUSTOMER (Nhiếp ảnh gia / Khách hàng)**: Tìm kiếm phòng tối, studio phim; đặt lịch kết hợp không gian + thiết bị + hóa chất; thanh toán VNPay; nhận mã QR check-in; tham gia cộng đồng và workshop.
2. **PROVIDER (Chủ Lab / Chủ Studio)**: Đăng ký và vận hành `CreativeSpace`, quản lý kho thiết bị/vật tư, tạo gói dịch vụ (`ServicePackage`), quét QR check-in/out khách và theo dõi doanh thu.
3. **EXPERT (Chuyên gia nhiếp ảnh phim)**: Đăng bài hướng dẫn kỹ thuật tráng/rọi, công thức hóa chất (`Film Recipe`) và tổ chức Workshop thực hành tại Lab.
4. **ADMIN (Quản trị viên nền tảng)**: Kiểm duyệt Provider, giám sát giao dịch, xử lý tranh chấp và quản lý toàn hệ thống.

### 2. Đặc tả 6 Luồng Nghiệp Vụ Cốt Lõi (6 Core Flows - `FPDP-8`)
1. **Core Flow 1 — Định danh, Xác thực & Phân quyền RBAC (`identity-service`)**: Đăng ký tài khoản, đăng nhập Email/Password hoặc Google OAuth 2.0, cấp phát cặp JWT Access/Refresh Token và phân quyền 4 vai trò (`CUSTOMER`, `PROVIDER`, `EXPERT`, `ADMIN`).
2. **Core Flow 2 — Khám phá & Quản lý Không gian Sáng tạo (`catalog-booking-service` & `ai-service`)**: Tìm kiếm và lọc `DARKROOM`, `ANALOG_STUDIO`, `HYBRID_LAB` theo thông số ánh sáng/thông gió hoặc tìm kiếm ngữ nghĩa tiếng Việt (`pgvector`); Provider đăng và cập nhật không gian, thiết bị tái sử dụng (`ReusableEquipment`), vật tư (`ConsumableMaterial`).
3. **Core Flow 3 — Đặt chỗ Đa Tài nguyên Nguyên tử & Thanh toán VNPay (`catalog-booking-service`)**: Khách hàng chọn khung giờ (`TSTZRANGE`) cho phòng + thiết bị/gói dịch vụ; hệ thống khóa chống trùng lịch mức DB bằng `PostgreSQL GiST` (`WHERE status IN (...)` và `WHERE is_active = TRUE`), tạo URL thanh toán VNPay và tự động nhả toàn bộ phòng + thiết bị nếu hủy đơn (`CANCELLED`).
4. **Core Flow 4 — Phiên Sử dụng & Check-in/out Bằng Mã QR (`catalog-booking-service`)**: Sau khi thanh toán thành công (`CONFIRMED`), hệ thống sinh mã `qr_token` duy nhất trong `service_sessions`; nhân viên Lab quét QR tại quầy để chuyển trạng thái `CHECKED_IN` và ghi nhận biên bản bàn giao thiết bị khi `COMPLETED`.
5. **Core Flow 5 — Cộng đồng Phim, Công thức Hóa chất AI & Workshop (`community-service` & `ai-service`)**: Chia sẻ cuộn phim/đánh giá sau buổi chụp (`reviews`); Expert xuất bản bài viết chuyên sâu, công thức tráng phim (`Film Recipe RAG`), chẩn đoán lỗi phim âm bản và mở đăng ký Workshop thực hành.
6. **Core Flow 6 — Thống kê Doanh thu Provider & Quản trị Nền tảng (`community-service` & `identity-service`)**: Tổng hợp tỷ lệ lấp đầy phòng tối, doanh thu theo tháng cho Provider và bảng điều khiển duyệt hồ sơ Lab/xử lý vi phạm cho Admin.
