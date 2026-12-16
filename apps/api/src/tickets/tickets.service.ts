import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error';
import { PrismaService } from '../database/prisma.service';
import { BookingStatus, TicketStatus } from '../generated/prisma/enums';

@Injectable()
export class TicketsService {
  constructor(private readonly db: PrismaService) {}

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
