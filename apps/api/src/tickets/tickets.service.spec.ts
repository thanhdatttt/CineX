import type { PrismaService } from '../database/prisma.service';
import { BookingStatus, TicketStatus } from '../generated/prisma/enums';
import { TicketsService } from './tickets.service';

describe('Ticket detail', () => {
  const findUnique = jest.fn();
  const service = new TicketsService({
    ticket: { findUnique },
  } as unknown as PrismaService);

  it.each([
    [TicketStatus.VALID, BookingStatus.CONFIRMED, 'opaque'],
    [TicketStatus.VALID, BookingStatus.PENDING_PAYMENT, null],
    [TicketStatus.VALID, BookingStatus.PAYMENT_FAILED, null],
    [TicketStatus.VALID, BookingStatus.CANCELLED, null],
    [TicketStatus.VALID, BookingStatus.REFUNDED, null],
    [TicketStatus.ADMITTED, BookingStatus.CONFIRMED, null],
    [TicketStatus.VOID, BookingStatus.CONFIRMED, null],
  ])(
    'scopes %s tickets on %s bookings to their owner',
    async (status, bookingStatus, qrPayload) => {
      findUnique.mockResolvedValueOnce({
        id: 'ticket',
        bookingItemId: 'item',
        status,
        code: 'opaque',
        bookingItem: { booking: { status: bookingStatus } },
      });
      expect(await service.detail('owner', 'ticket')).toEqual({
        data: { id: 'ticket', bookingItemId: 'item', status, qrPayload },
      });
      expect(findUnique).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: {
            id: 'ticket',
            bookingItem: { booking: { userId: 'owner' } },
          },
        }),
      );
    },
  );
});
