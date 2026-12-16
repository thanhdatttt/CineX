# Bàn giao M3 · Đặt vé, voucher và thanh toán

**Đã nghiệm thu ngày 15/12/2026.** Khách có thể tạo đơn từ ghế đang giữ, áp dụng voucher, thanh toán qua cổng mô phỏng và xem kết quả sau khi tải lại. Khi xác nhận đơn, hệ thống ghi nhận toàn bộ ghế đã bán trong cùng giao dịch. Nhánh `milestone/booking-voucher-payment` kết thúc tại commit `44e20ea`. [Tiêu chí nghiệm thu M3](milestones.md#m3--booking-and-payment)

## Đã triển khai

| Task | Kết quả |
| --- | --- |
| M3-T01 · Đơn đặt vé và giá | Mỗi lượt giữ còn hiệu lực tạo tối đa một đơn `PENDING_PAYMENT`. Máy chủ tính tổng bằng số nguyên VND từ giá từng ghế đã lưu khi giữ. Khách chỉ xem được lịch sử và chi tiết đơn của mình. [Chi tiết](tasks/M3-T01-booking-and-price-snapshots.md) |
| M3-T02 · Voucher | Admin quản lý voucher. Khi tạo đơn, API kiểm tra thời hạn, mức chi tối thiểu và hạn mức sử dụng, rồi lưu quy tắc cùng số tiền giảm. Khi khách trả ghế hoặc hệ thống xử lý lượt giữ hết hạn trước thanh toán, hạn mức được hoàn lại đúng một lần. [Chi tiết](tasks/M3-T02-voucher-redemption.md) |
| M3-T03 · Cổng thanh toán mô phỏng | Cổng hỗ trợ khởi tạo và tra cứu giao dịch, mô phỏng thành công, thất bại, quá thời gian và kết quả đến muộn. Bộ test dùng sự kiện có chữ ký để kiểm tra cả trường hợp gửi trùng và sai chữ ký. [Chi tiết](tasks/M3-T03-mock-payment-adapter.md) |
| M3-T04 · Bắt đầu thanh toán | `POST /bookings/:id/payment` kiểm tra lại đơn và toàn bộ ghế, chuyển lượt giữ sang `PAYMENT_PENDING` và lưu lần thanh toán cùng hạn đối soát. API gọi cổng sau khi giao dịch đã ghi thành công. Đơn 0 đồng dùng kết quả nội bộ. [Chi tiết](tasks/M3-T04-payment-start-and-protection.md) |
| M3-T05 · Tiếp nhận webhook | API xác minh HMAC-SHA256 trên nội dung gốc, đối chiếu nhà cung cấp, mã tham chiếu, đơn, số tiền và tiền tệ. API lưu sự kiện hợp lệ trước khi phản hồi, loại trùng theo mã sự kiện và lưu riêng lý do cùng mã băm của yêu cầu bị từ chối. [Chi tiết](tasks/M3-T05-webhook-receipt-and-verification.md) |
| M3-T06 · Áp dụng kết quả và đối soát | Worker xử lý webhook, tra cứu cổng hoặc đọc kết quả nội bộ. Nếu suất còn mở và lượt giữ vẫn sở hữu đủ ghế, thành công đã xác minh chuyển đơn sang `CONFIRMED` và ghế sang `BOOKED`. Thất bại xác định chuyển đơn đang được bảo vệ sang `PAYMENT_FAILED`, trả ghế còn giữ và hoàn lượt voucher một lần. [Chi tiết](tasks/M3-T06-payment-application-and-reconciliation.md) |

Khi chưa rõ kết quả, hệ thống tiếp tục bảo vệ ghế và lượt voucher. Đến hạn đối soát mặc định 30 phút, worker ghi `MANUAL_REVIEW_REQUIRED` và tiếp tục tra cứu. Nếu thanh toán thành công nhưng đã mất ghế hoặc suất đã đóng, hệ thống ghi `COMPENSATION_REQUIRED` cho khoản đã thu hoặc `MANUAL_REVIEW_REQUIRED` cho đơn 0 đồng. **M4 chỉ phát vé cho đơn đã xác nhận có đủ ghế đã bán.** Trạng thái thanh toán `SUCCEEDED` cũng xuất hiện ở các trường hợp cần xử lý này. [Luồng thanh toán và phục hồi](../payment-and-idempotency.md) · [Giao dịch xác nhận](../../apps/api/src/payments/payment-application.ts)

## Kết quả kiểm thử

- **57 unit test và 143 test HTTP đạt** trên PostgreSQL 18 và Redis 7 cô lập. Các ca kiểm thử bao gồm tranh lượt voucher cuối, gửi trùng webhook, thất bại đến sau thành công, mất quyền giữ ghế, sai số tiền, đơn 0 đồng và worker khôi phục giao dịch chậm. [Bộ test PostgreSQL](../../apps/api/test/rooms-postgres.e2e-spec.ts)
- Typecheck, build, lint web, ESLint API trừ mã Prisma sinh tự động và đọc YAML OpenAPI đều đạt. Prisma xác thực schema, áp dụng đủ 9 migration và xác nhận cấu trúc cơ sở dữ liệu khớp schema. Khi chạy E2E vẫn có cảnh báo về khả năng tương thích với `pg` 9. [Bằng chứng M3-T06](tasks/M3-T06-payment-application-and-reconciliation.md)

## Việc đã chuyển sang milestone sau

- **M4-T01** phát một vé có mã QR khó đoán cho mỗi `BookingItem` đã xác nhận, bổ sung danh sách vé vào chi tiết đơn và giới hạn quyền xem vé theo chủ đơn. [Chi tiết](tasks/M4-T01-ticket-issuance.md)
- **M4-T02** kiểm tra quyền nhân viên theo rạp và khung giờ vào rạp, chỉ cho phép một lần quét thành công và lưu người kiểm vé cùng thời điểm. [Chi tiết](tasks/M4-T02-ticket-admission.md)
- **M4-T03** ghi sự kiện outbox cùng giao dịch nghiệp vụ, xử lý gửi lại an toàn và phục hồi công việc sau khi worker khởi động lại. [Chi tiết](tasks/M4-T03-outbox-and-workers.md)
- **M4-T04** giữ chức năng hủy đơn và hoàn tiền ở trạng thái tắt đến khi chốt hạn hủy, số tiền hoàn, cách tính phí, xử lý voucher và thời điểm trả ghế. [ADR-005](../architecture/decisions/ADR-005-cancellation-and-refunds.md)
