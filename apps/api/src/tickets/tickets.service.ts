import { ForbiddenException, Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import { BookingStatus, TicketStatus } from '../generated/prisma/enums';
import {
  requireAdmission,
  type AdmissionTicket,
  type ValidateTicketDto,
} from './ticket-admission';

@Injectable()
export class TicketsService {
  constructor(private readonly db: PrismaService) {}

  validate(staffId: string, { cinemaId, qrPayload }: ValidateTicketDto) {
    return this.db.$transaction(async (tx) => {
      // A concurrent revocation must serialize with admission, even after JWT validation.
      const [scope] = await tx.$queryRaw<{ staff_id: string }[]>`
        SELECT a.staff_id FROM staff_cinemas a
        JOIN users u ON u.id = a.staff_id
        WHERE a.cinema_id = ${cinemaId}::uuid AND a.staff_id = ${staffId}::uuid
          AND u.role = 'STAFF' AND u.status = 'ACTIVE'
        FOR SHARE OF a, u
      `;
      if (!scope) throw new ForbiddenException();

      // Admin scheduling locks the room before the showtime. Booking
      // cancellation locks the showtime before updating tickets.
      const [showtime] = await tx.$queryRaw<{ id: string }[]>`
        SELECT s.id FROM tickets t
        JOIN booking_items i ON i.id = t.booking_item_id
        JOIN bookings b ON b.id = i.booking_id
        JOIN showtimes s ON s.id = b.showtime_id
        JOIN cinema_rooms r ON r.id = s.room_id
        WHERE t.code = ${qrPayload} FOR SHARE OF r
      `;
      if (!showtime)
        throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Ticket not found.');

      await tx.$queryRaw`
        SELECT id FROM showtimes WHERE id = ${showtime.id}::uuid FOR SHARE
      `;
      const [ticket] = await tx.$queryRaw<AdmissionTicket[]>`
        SELECT t.id, t.status, b.status AS "bookingStatus", s.status AS "showtimeStatus",
               s.starts_at AS "startsAt", r.cinema_id AS "cinemaId"
        FROM tickets t
        JOIN booking_items i ON i.id = t.booking_item_id
        JOIN bookings b ON b.id = i.booking_id
        JOIN showtimes s ON s.id = b.showtime_id
        JOIN cinema_rooms r ON r.id = s.room_id
        WHERE t.code = ${qrPayload}
        FOR SHARE OF b, i FOR UPDATE OF t
      `;
      if (!ticket)
        throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Ticket not found.');

      // Sample database time after waiting for any other scanner.
      const [clock] = await tx.$queryRaw<
        { now: Date }[]
      >`SELECT clock_timestamp() AS now`;
      requireAdmission(ticket, cinemaId, clock.now);
      const [admitted] = await tx.ticket.updateManyAndReturn({
        where: {
          id: ticket.id,
          status: TicketStatus.VALID,
          admittedAt: null,
          validatedById: null,
        },
        data: {
          status: TicketStatus.ADMITTED,
          admittedAt: clock.now,
          validatedById: staffId,
        },
        select: { id: true, status: true, admittedAt: true },
      });
      if (!admitted)
        throw new ApiError(
          409,
          'TICKET_INVALID',
          'Ticket is not eligible for admission.',
        );
      return { data: admitted };
    });
  }

  async detail(userId: string, id: string) {
    const ticket = await this.db.ticket.findUnique({
      where: { id, bookingItem: { booking: { userId } } },
      select: {
        id: true,
        bookingItemId: true,
        status: true,
        code: true,
        bookingItem: { select: { booking: { select: { status: true } } } },
      },
    });
    if (!ticket)
      throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Ticket not found.');

    const { code, bookingItem, ...reference } = ticket;
    const eligible =
      ticket.status === TicketStatus.VALID &&
      bookingItem.booking.status === BookingStatus.CONFIRMED;
    return { data: { ...reference, qrPayload: eligible ? code : null } };
  }
}
