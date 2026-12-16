# Bàn giao M4 · Vé, kiểm vé và vận hành

**Đã nghiệm thu ngày 16/12/2026.** CineX phát vé khi xác nhận đơn, cho phép nhân viên được phân công kiểm vé một lần tại rạp và xử lý thông báo xác nhận qua worker có thể phục hồi sau khi khởi động lại. Khách có thể hủy đơn đủ điều kiện và xem kết quả hoàn tiền mô phỏng. Nhánh `milestone/tickets-and-operations` ghi nhận đủ bốn task tại commit `5b0cbf1`. [Bằng chứng nghiệm thu M4](milestones.md#m4--tickets-and-operations)

## Đã triển khai

| Task | Kết quả |
| --- | --- |
| M4-T01 · Phát vé | Mỗi mục của đơn đã xác nhận có một vé, kể cả đơn 0 đồng. Vé, ghế đã bán và trạng thái đơn được ghi trong cùng giao dịch. Chủ đơn xem danh sách vé qua `GET /bookings/:id` và lấy mã QR còn hiệu lực qua `GET /tickets/:id`. Mã ngẫu nhiên không chứa dữ liệu cá nhân. Migration bổ sung vé còn thiếu cho đơn M3 đủ điều kiện với suất còn lịch, chưa bắt đầu và đủ ghế đã bán thuộc đơn. [Chi tiết](tasks/M4-T01-ticket-issuance.md) |
| M4-T02 · Kiểm vé theo rạp | Admin xem, cấp và thu hồi phân công nhân viên theo từng rạp. Nhân viên gửi `cinemaId` và `qrPayload` qua `POST /tickets/validate`. Suất phải ở trạng thái `SCHEDULED`, với cửa sổ từ 30 phút trước giờ chiếu đến ngay trước mốc 15 phút sau giờ chiếu. Một lượt quét thành công lưu nhân viên và thời điểm. Lượt quét lại trả `409 TICKET_ALREADY_USED`. [Chi tiết](tasks/M4-T02-ticket-admission.md) |
| M4-T03 · Thông báo và phục hồi worker | Giao dịch xác nhận ghi một sự kiện `booking.confirmed.v1` cho mỗi đơn mới. Hàng đợi `cinex-outbox` chạy cùng tiến trình worker hiện có. Worker kiểm tra lại PostgreSQL và ghi một biên nhận thông báo mô phỏng cho mỗi đơn đủ điều kiện. Công việc tồn đọng tiếp tục sau khi worker khởi động lại. Sự kiện được thử tối đa ba lần trong mỗi đợt xử lý, có thời gian chờ tăng dần và độ lệch ngẫu nhiên. Sự kiện lỗi được lưu để theo dõi và chạy lại. [Chi tiết](tasks/M4-T03-outbox-and-workers.md) |
| M4-T04 · Hủy đơn và hoàn tiền | `POST /bookings/:id/cancel` yêu cầu `Idempotency-Key` và lý do hủy. Chỉ chủ đơn được hủy toàn bộ đơn đã xác nhận cho suất còn lịch, chưa có vé nào được dùng. Hạn hủy bao gồm đúng mốc 60 phút trước giờ chiếu. Hệ thống mô phỏng hoàn 100% số tiền đã trả sau giảm giá, không tính phí hủy. Đơn 0 đồng không phát sinh hoàn tiền. Một giao dịch ghi kết quả, vô hiệu vé, mở bán lại ghế và trả lượt voucher nếu có. Yêu cầu lặp lại trả kết quả đã lưu. [Chi tiết](tasks/M4-T04-cancellation-policy-and-flow.md) · [ADR-005](../architecture/decisions/ADR-005-cancellation-and-refunds.md) |

Khi nâng cấp từ M3, áp dụng các migration theo thứ tự trước khi khởi động worker mới. Quan sát outbox bằng `npm run outbox --prefix apps/api -- status`. Sau khi xử lý nguyên nhân lỗi, dùng `npm run outbox --prefix apps/api -- replay <event-uuid>` cho sự kiện thất bại chưa được xử lý. Thông báo và hoàn tiền trong M4 đều là mô phỏng. [Hướng dẫn nâng cấp](../../README.md#upgrading-from-m3-to-m4-t01) · [Vận hành worker](../operations.md) · [Hợp đồng API](../architecture/api-design.md#booking-cancellation)

## Kết quả kiểm thử

- **77 unit test và 161 E2E test đạt, tổng cộng 238/238, không bỏ qua test.** Lần chạy cuối dùng PostgreSQL 18 và Redis 7 cục bộ cô lập. Bộ test bao phủ phát vé khi nhận kết quả thanh toán lặp, hai lượt quét đồng thời, worker phục hồi sau khi bị dừng, hủy lặp, trả lượt voucher, bán lại ghế và hoàn tác khi đơn không còn sở hữu đủ ghế. [Bộ test PostgreSQL](../../apps/api/test/rooms-postgres.e2e-spec.ts)
- Lần rà soát độc lập phát hiện sai lệch dưới một mili giây ở hạn hủy và thứ tự khóa có thể gây deadlock giữa kiểm vé và quản trị suất chiếu. Sau khi sửa, test hồi quy xác nhận so sánh hạn hủy ở độ chính xác micro giây trong PostgreSQL và kiểm vé lấy khóa phòng trước khóa suất chiếu. [Kết quả kiểm thử lại](tasks/M4-T04-cancellation-policy-and-flow.md)
- Lint, typecheck, build API và web đều đạt. Prisma xác thực schema, áp dụng đủ 13 migration lên cơ sở dữ liệu trống và xác nhận không có sai lệch với schema. Lần nghiệm thu này dùng cơ sở dữ liệu cục bộ. Kết quả chạy trên Neon test cô lập thuộc M7-T01. [Bằng chứng nghiệm thu](milestones.md#m4--tickets-and-operations)

## Việc đã chuyển sang milestone sau

- **M5** bổ sung cache Redis, giới hạn tốc độ dùng chung, tín hiệu vận hành và kiểm tra sức khỏe dịch vụ. Số liệu và lệnh kiểm tra outbox hiện có là đầu vào cho phần giám sát. [Phạm vi M5](milestones.md#m5--system-hardening)
- **M6-T05 và M6-T07** tích hợp lịch sử đơn, vé, hủy đơn và quét vé vào giao diện khách hàng và nhân viên. [Lịch sử đơn và vé](tasks/M6-T05-booking-history-and-tickets.md) · [Giao diện kiểm vé](tasks/M6-T07-staff-ticket-admission.md)
- **M7-T01** chạy tích hợp trên Neon test cô lập và ghi bằng chứng kiểm thử trên môi trường đó. [Chi tiết](tasks/M7-T01-ci-and-clean-setup.md)
