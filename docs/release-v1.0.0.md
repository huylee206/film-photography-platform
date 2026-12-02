# Release Notes & QA Report — v1.0.0 (FPDP-25)

## 1. Phạm vi phát hành v1.0.0
- **API Gateway (`:4000`):** Nginx định tuyến tập trung và xử lý CORS thống nhất cho 4 microservices.
- **Identity Service (`:4001`):** Đăng ký, đăng nhập JWT/OAuth2, phân quyền 4 vai trò (`CUSTOMER`, `PROVIDER`, `EXPERT`, `ADMIN`) và endpoint nội bộ `/internal/verify-token`.
- **Catalog & Booking Service (`:4002`):** Quản lý không gian, thiết bị, vật tư tiêu hao, gói combo (Composite Pattern), khóa chống trùng lịch nguyên tử bằng `PostgreSQL GiST`, thanh toán VNPay và check-in QR.
- **Community Service (`:4003`):** CRUD bài viết cộng đồng, bài chuyên gia (`EXPERT`), đăng ký Workshop, đánh giá sau phiên, bảng doanh thu và Redis Event Subscriber (`booking.confirmed`, `session.completed`).
- **AI Microservice (`:8000`):** Tìm kiếm ngữ nghĩa không gian (`pgvector`), Trợ lý công thức tráng phim (`RAG`) và Định giá động (`Dynamic Pricing`).
- **Web Frontend (`:5173`):** Giao diện React/Vite tích hợp đầy đủ 5 phân hệ (Catalog/Booking, AI Assistant, Community/Reviews, Workshops, Revenue Dashboard).

## 2. Kịch bản kiểm thử chống trùng lịch đồng thời (Concurrency QA)
- **Script kiểm thử:** `tests/concurrency-booking.test.mjs`
- **Phương pháp:** Bắn đồng thời `20` request `POST /api/v1/bookings` vào cùng `spaceId` và cùng khung giờ `14:00–17:00`.
- **Kỳ vọng đạt chuẩn:**
  - Duy nhất **1 request** trả về `201 Created`.
  - **19 request** còn lại bị ràng buộc `EXCLUDE USING gist` chặn và trả về `409 Conflict`.
  - Hủy đơn thắng cuộc qua `PATCH /api/v1/bookings/:id/cancel` giải phóng tài nguyên cho lượt đặt mới.

## 3. Tài liệu API chuẩn hóa
- Đặc tả OpenAPI 3.0.3 đầy đủ cho 4 microservices tại `docs/api/openapi.yaml`.