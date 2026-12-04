# Film Photography Creative Space & Analog Lab Platform (FPDP)

![Architecture](https://img.shields.io/badge/Architecture-SOA%20%26%20Microservices-0ea5e9)
![Docker](https://img.shields.io/badge/Docker-8%20Containers-2496ed)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL%2016-GiST%20%2B%20pgvector-336791)
![Node.js](https://img.shields.io/badge/Backend-Node.js%20TS%20%2B%20FastAPI-22c55e)
![Version](https://img.shields.io/badge/Release-v1.0.0-f59e0b)

Nền tảng kết nối không gian sáng tạo nhiếp ảnh phim (**Darkroom**, **Analog Studio**, **Hybrid Lab**), thuê thiết bị chuyên dụng, quản lý vật tư hóa chất, trợ lý AI và cộng đồng nhiếp ảnh phim — xây dựng theo kiến trúc **Service-Oriented Architecture (SOA) & Microservices** đóng gói trọn bộ bằng **Docker Compose**.

---

## 1. Điểm nổi bật kỹ thuật

* **Đặt chỗ đa tài nguyên nguyên tử (Zero Double-Booking):** Kết hợp ràng buộc loại trừ `EXCLUDE USING gist` trên kiểu `tstzrange` với khóa giao dịch `pg_advisory_xact_lock` theo từng không gian trong PostgreSQL — ngăn chặn 100% trùng lịch và triệt tiêu deadlock `40P01` dưới tải đồng thời cao.
* **Kiến trúc hướng sự kiện (Event-Driven Architecture):** `catalog-booking-service` phát sự kiện (`booking.confirmed`, `session.completed`) qua **Redis Pub/Sub** để `community-service` đồng bộ doanh thu và thông báo bất đồng bộ mà không phụ thuộc chéo database.
* **Cô lập dữ liệu theo Service (Database-per-Schema):** Mỗi microservice sở hữu schema riêng biệt trên PostgreSQL 16 (`identity`, `catalog_booking`, `community`, `ai_vectors`).
* **Đa ngôn ngữ dịch vụ (Polyglot Microservices):** Node.js/TypeScript đảm nhiệm nghiệp vụ giao dịch lõi; Python/FastAPI kết hợp `pgvector` xử lý tìm kiếm ngữ nghĩa tiếng Việt, RAG công thức tráng phim và định giá động.
* **Áp dụng Design Patterns:** Composite Pattern cho gói combo (`ServicePackage`), Strategy Pattern cho thanh toán (`VNPay`), và RBAC 4 vai trò (`CUSTOMER`, `PROVIDER`, `EXPERT`, `ADMIN`).

---

## 2. Kiến trúc hệ thống (8 Containers)

Toàn bộ request từ trình duyệt đi qua duy nhất **Nginx API Gateway (`:4000`)** trên mạng nội bộ `film-soa-net`:

| Thành phần | Công nghệ | Cổng | Nhiệm vụ chính |
| :--- | :--- | :--- | :--- |
| **`api-gateway`** | Nginx 1.27 Alpine | `4000` | Reverse Proxy định tuyến `/api/v1/*`, xử lý CORS tập trung |
| **`identity-service`** | Node.js + Express + TS | `4001` | Đăng ký/Đăng nhập JWT, Google OAuth2, RBAC 4 Roles, `/internal/verify-token` |
| **`catalog-booking-service`** | Node.js + Express + TS | `4002` | Không gian, thiết bị, vật tư, gói combo, đặt lịch GiST, VNPay, QR Check-in/out |
| **`community-service`** | Node.js + Express + TS | `4003` | Bài viết cộng đồng & chuyên gia, Workshop, đánh giá, Dashboard & Redis Subscriber |
| **`ai-service`** | Python FastAPI | `8000` | Semantic Search (`pgvector`), Film Recipe RAG, phục chế ảnh & định giá động |
| **`web`** | React 18 + Vite + TS | `5173` | Giao diện 5 phân hệ (Catalog/Booking, AI Assistant, Community, Workshops, Dashboard) |
| **`postgres`** | PostgreSQL 16 + `pgvector` | `5432` | Lưu trữ quan hệ, khóa GiST chống trùng lịch và vector 1536 chiều |
| **`redis`** | Redis 7 Alpine | `6379` | Cache và Event Bus (Pub/Sub) liên kết bất đồng bộ giữa các microservices |

---

## 3. Khởi chạy nhanh bằng Docker Compose

### Bước 1: Tạo biến môi trường và dựng hệ thống

```bash
cp .env.example .env
docker compose up -d --build
docker compose ps
```

### Bước 2: Kiểm tra trạng thái hoạt động

* **API Gateway Health:** `http://localhost:4000/health`
* **AI Service Swagger Docs:** `http://localhost:8000/docs`
* **Web Application:** `http://localhost:5173`

### Tài khoản mẫu (Demo Accounts)

| Vai trò | Email | Mật khẩu |
| :--- | :--- | :--- |
| `CUSTOMER` | `huy.photo@fpdp.vn` | `Password123` |
| `PROVIDER` | `lab.owner@fpdp.vn` | `Password123` |

---

## 4. Kiểm thử chống trùng lịch đồng thời (Concurrency QA)

Script `tests/concurrency-booking.test.mjs` bắn đồng thời **20 request `POST /api/v1/bookings`** vào cùng một không gian và khung giờ, sau đó gọi `POST /api/v1/bookings/:id/cancel` để kiểm chứng cơ chế nhả khóa GiST.

```bash
node tests/concurrency-booking.test.mjs
```

### Kết quả đo thực tế (v1.0.0)

| Chỉ số kiểm thử | Trước tối ưu (GiST thuần) | Sau tối ưu (`GiST` + `pg_advisory_xact_lock`) |
| :--- | :--- | :--- |
| Tổng số request đồng thời | 20 | 20 |
| `201 Created` (Thắng cuộc) | 1 | **1** |
| `409 Conflict` (Chặn trùng lịch) | 0 (19 lỗi `40P01` / `500`) | **19** |
| Tổng thời gian phản hồi | 19.120 ms | **103 – 161 ms** |
| Giải phóng khóa sau hủy (`POST /cancel`) | N/A | **HTTP 200 (Đặt lại thành công)** |

---

## 5. Tài liệu dự án

* **Đặc tả REST API (OpenAPI 3.0.3):** `docs/api/openapi.yaml`
* **Ghi chú phát hành & Báo cáo QA:** `docs/release-v1.0.0.md`
* **Quy trình làm việc Gitflow:** `GIT_WORKFLOW.md`

---

## 6. Lộ trình triển khai (11 Phases)

- [x] **Phase 0** – Khởi động monorepo SOA/Microservices, Docker Compose, CI/CD, Jira Git workflow (`FPDP-8`, `FPDP-9`, `FPDP-10`)
- [x] **Phase 1** – SRS 6 Core Flows, Class Diagram SOLID/Patterns, Sơ đồ kiến trúc SOA Draw.io, OpenAPI 3.0 Spec (`FPDP-8`, `FPDP-9`)
- [x] **Phase 2** – Xác thực JWT + Google OAuth 2.0 & phân quyền 4 Roles (`FPDP-11` trên `identity-service`)
- [x] **Phase 3** – Quản lý `CreativeSpace`, `ReusableEquipment`, `ConsumableMaterial` (`catalog-booking-service`)
- [x] **Phase 4** – Đặt chỗ đa tài nguyên nguyên tử (`GiST` + `pg_advisory_xact_lock`) & thanh toán VNPay (`catalog-booking-service`)
- [x] **Phase 5** – Check-in QR (`ServiceSession`) & Gói dịch vụ Composite (`ServicePackage`)
- [x] **Phase 6** – Cộng đồng nhiếp ảnh phim, bài viết chuyên gia & Workshop (`community-service`)
- [x] **Phase 7** – Dashboard doanh thu Provider & Quản trị Admin (`community-service`)
- [x] **Phase 8** – Tích hợp AI Microservice (`ai-service` FastAPI + `pgvector`: Semantic Search, Film Recipe RAG, Dynamic Pricing)
- [x] **Phase 9** – Kiểm thử chịu tải đồng thời, tối ưu hiệu năng GiST & hoàn thiện OpenAPI 3.0.3 (`FPDP-25`)
- [x] **Phase 10** – Đóng gói phát hành `v1.0.0` & chuẩn bị bảo vệ đồ án