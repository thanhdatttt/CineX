# Bàn giao M1 · Xác thực và danh mục rạp phim

**Đã nghiệm thu ngày 10/12/2026.** Admin có thể quản lý phim, rạp, phòng, ghế và suất chiếu qua API. Khách có thể xem danh mục, suất chiếu và sơ đồ ghế theo suất. Bằng chứng cuối được ghi trên nhánh `feat/public-showtimes-and-seat-map` tại commit `7ef8bc8`. [Tiêu chí nghiệm thu M1](milestones.md#m1--identity-and-catalogue)

## Đã triển khai

| Task | Kết quả |
| --- | --- |
| M1-T01 · Dữ liệu | Schema Prisma, bốn migration và dữ liệu mẫu cho môi trường phát triển. PostgreSQL bảo đảm mỗi email chuẩn hóa và mỗi cặp suất chiếu–ghế là duy nhất. [Chi tiết](tasks/M1-T01-domain-schema.md) |
| M1-T02 · Xác thực | Đăng ký luôn tạo tài khoản `CUSTOMER` khi email còn mới. Email mới và email đã có cùng nhận `202`. Đăng nhập riêng để nhận token. API kiểm tra vai trò và quyền truy cập hồ sơ. Đăng xuất đồng thời với làm mới phiên vẫn thu hồi token vừa cấp. [Chi tiết](tasks/M1-T02-auth-and-authorization.md) |
| M1-T03 · Phim và rạp | Admin quản lý phim và rạp. API công khai có phân trang, chỉ hiển thị phim đã công bố và rạp đang hoạt động. Admin có thể nhập dữ liệu TMDB tùy chọn. API công khai đọc từ cơ sở dữ liệu CineX. [Chi tiết](tasks/M1-T03-catalogue-management.md) |
| M1-T04 · Phòng và ghế | Admin quản lý phòng và ghế. Khi đã tạo tồn kho ghế cho suất chiếu, bố cục vật lý được khóa để giữ nguyên mã ghế và tham chiếu lịch sử. [Chi tiết](tasks/M1-T04-rooms-and-layout-policy.md) |
| M1-T05 · Suất chiếu và tồn kho | Admin tạo, đổi lịch, hủy và xem suất chiếu. Hệ thống chặn trùng lịch phòng, tạo một bản ghi tồn kho cho mỗi ghế đủ điều kiện và bảo toàn giá đã đặt. Suất đã hủy hoặc đã bắt đầu trả `409 SHOWTIME_CLOSED` khi khách giữ ghế, đồng thời tồn kho giữ nguyên. [Chi tiết](tasks/M1-T05-showtime-and-inventory.md) |
| M1-T06 · Duyệt suất và sơ đồ ghế | Khách xem danh sách và chi tiết suất sắp chiếu, có thể lọc theo ngày địa phương của rạp. Sơ đồ ghế hiển thị giá và trạng thái `AVAILABLE`, `HELD`, `BOOKED`, đồng thời giữ kín thông tin chủ ghế. [Chi tiết](tasks/M1-T06-public-catalogue-and-seat-map.md) |

Để nghiệm thu M1-T05 qua luồng thật, CineX đã mở `POST /reservations` theo M2-T01–T03. Mỗi yêu cầu giữ từ 1 đến 10 ghế trong một giao dịch, mặc định 5 phút. Trong 7 ngày, thử lại cùng nội dung và `Idempotency-Key` sẽ nhận lại kết quả ban đầu. [Hợp đồng API và OpenAPI](../architecture/api-design.md#reservation-creation)

## Kết quả kiểm thử

- **42 unit test và 94 test HTTP đạt.** Các ca tích hợp chạy trên PostgreSQL 18 cục bộ cô lập, bao gồm tranh chấp cùng ghế, hoàn tác khi giữ nhiều ghế thất bại, thử lại cùng khóa, bảo toàn lịch sử và thu hồi token đồng thời. [Bộ test PostgreSQL](../../apps/api/test/rooms-postgres.e2e-spec.ts)
- Lint, typecheck, build, xác thực Prisma và kiểm tra YAML cùng các tham chiếu OpenAPI đều đạt. Chủ dự án xác nhận đã áp dụng thành công cả bốn migration trên Neon. [Bằng chứng nghiệm thu](milestones.md#m1--identity-and-catalogue)

## Việc đã chuyển sang milestone sau

- **M2-T04:** API trả ghế và tiến trình định kỳ dọn lượt giữ hết hạn. [Chi tiết](tasks/M2-T04-release-and-expiry.md)
- **M7-T01:** Chạy bộ test tích hợp PostgreSQL trên nhánh Neon test cô lập và ghi kết quả. [Chi tiết](tasks/M7-T01-ci-and-clean-setup.md)
