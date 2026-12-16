# Bàn giao M2 · Giữ ghế an toàn

**Đã nghiệm thu ngày 13/12/2026, bổ sung bằng chứng ngày 14/12/2026.** Khách có thể giữ nhiều ghế trong một lần, xem và trả ghế của mình. Khi 1.000 khách cùng yêu cầu một ghế, chỉ một người giữ được ghế đó. Nhánh `milestone/safe-reservations` kết thúc tại commit `71f8957`. [Tiêu chí nghiệm thu M2](milestones.md#m2--safe-reservations)

## Đã triển khai

| Task | Kết quả |
| --- | --- |
| M2-T01 · Vòng đời giữ ghế | Hệ thống lưu chủ sở hữu, giá từng ghế và hạn giữ mặc định 5 phút. Chỉ lượt giữ `ACTIVE` mới hết hạn theo đồng hồ PostgreSQL. Ghế đang chờ thanh toán được bảo vệ sau hạn giữ ban đầu. [Chi tiết](tasks/M2-T01-reservation-state-and-data.md) |
| M2-T02 · Thử lại yêu cầu | PostgreSQL lưu `Idempotency-Key` theo người dùng và thao tác. Trong 7 ngày, cùng khóa và cùng nội dung đã chuẩn hóa trả lại kết quả ban đầu. Đổi nội dung trả `409 IDEMPOTENCY_KEY_REUSED`. Khách có thể dùng lại khóa sau lỗi tạm thời. [Chi tiết](tasks/M2-T02-idempotency-foundation.md) |
| M2-T03 · Giữ nhiều ghế | `POST /reservations` nhận 1–10 ghế khác nhau. API khóa suất chiếu rồi khóa ghế theo thứ tự mã ghế, kiểm tra lại suất, giá và tình trạng ghế. Nếu một ghế không còn trống, toàn bộ yêu cầu thất bại. [Chi tiết](tasks/M2-T03-atomic-seat-reservation.md) |
| M2-T04 · Trả ghế và xử lý hết hạn | Chỉ chủ lượt giữ được xem chi tiết và trả ghế. Trả trước hạn chuyển lượt giữ sang `CANCELLED`. Worker BullMQ quét tối đa 100 lượt quá hạn mỗi 5 giây và chỉ giải phóng ghế còn thuộc lượt giữ đó. [Chi tiết](tasks/M2-T04-release-and-expiry.md) |
| M2-T05 · Tranh chấp ghế | Bộ test gửi đồng thời các yêu cầu có khóa riêng, rồi đối chiếu chủ sở hữu, số dòng giữ ghế và phiên bản tồn kho trong PostgreSQL. Bộ test cũng kiểm tra yêu cầu trùng khóa và tác vụ hết hạn chạy sau khi ghế đã đổi chủ. [Chi tiết](tasks/M2-T05-reservation-correctness-evidence.md) |

Khi worker tạm dừng, `GET /reservations/:id` vẫn trả trạng thái hết hạn theo giờ cơ sở dữ liệu. Yêu cầu giữ mới có thể thu hồi lượt giữ quá hạn liên quan. Khi khởi động lại, worker tiếp tục xử lý các lượt còn tồn trong PostgreSQL. [Vòng đời giữ ghế](../architecture/api-design.md#reservation-detail-and-release) · [Vận hành worker](../../README.md#docker-compose)

## Kết quả kiểm thử

- **13/12 · 47 unit test và 104 test HTTP đạt.** API build thành công trên môi trường thử nghiệm với PostgreSQL 18 cô lập, 4 migration và Redis 7. Trong 100 khách tranh một ghế, 1 yêu cầu nhận `201` và 99 yêu cầu nhận `409 SEAT_UNAVAILABLE`. Worker xử lý tiếp các lượt quá hạn sau khi bị dừng đột ngột. [Biên bản nghiệm thu](milestones.md#m2--safe-reservations)
- **14/12 · 47 unit test và 106 test HTTP đạt.** Lần đầu tăng lên 1.000 khách có 191 lỗi HTTP 500 do chờ mở giao dịch. Sau khi tăng thời gian chờ lấy kết nối lên 10 giây, cả khi bật và tắt Redis đều có 1 lần giữ thành công, 999 xung đột, đúng 1 chủ ghế và phiên bản tồn kho tăng 1 lần. Khi tắt Redis, cả 17 test giữ ghế được chọn đều đạt. [Bằng chứng M2-T05](tasks/M2-T05-reservation-correctness-evidence.md) · [Bộ test PostgreSQL](../../apps/api/test/rooms-postgres.e2e-spec.ts)

## Việc đã chuyển sang milestone sau

- **M3-T01, M3-T04 và M3-T06** đã tiếp nối lượt giữ để tạo đơn, bảo vệ ghế khi bắt đầu thanh toán và xử lý kết quả đã xác minh. [Bàn giao M3](m3-handover.md)
- **M7-T01 và M7-T02** sẽ chạy tích hợp trên Neon test cô lập và ghi nhận kết quả đo tải bằng k6. [Tích hợp Neon](tasks/M7-T01-ci-and-clean-setup.md) · [Đo tải](tasks/M7-T02-k6-contention-and-load.md)
