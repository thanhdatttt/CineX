import { ApiError } from '../common/api-error';
import { Prisma, type BookingCancellation } from '../generated/prisma/client';
import {
  BookingStatus,
  InventoryStatus,
  PaymentStatus,
  ShowtimeStatus,
  TicketStatus,
} from '../generated/prisma/enums';
import { restoreVoucherUses } from '../vouchers/voucher-redemption';

export async function readCancellationClock(
  tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
  startsAt: Date,
  clock = Prisma.sql`clock_timestamp()`,
) {
  // Decide in PostgreSQL before Prisma converts the timestamp to milliseconds.
  const [reading] = await tx.$queryRaw<{ now: Date; withinCutoff: boolean }[]>`
    WITH reading AS MATERIALIZED (SELECT ${clock} AS now)
    SELECT now, now <= ${startsAt}::timestamptz - interval '60 minutes'
      AS "withinCutoff"
    FROM reading
  `;
  return reading;
}

export function cancellationResult(cancellation: BookingCancellation) {
  return {
    bookingId: cancellation.bookingId,
    status: BookingStatus.CANCELLED,
    cancelledAt: cancellation.cancelledAt.toISOString(),
    reason: cancellation.reason,
    refund: {
      amountMinor: Number(cancellation.refundAmountMinor),
      currency: cancellation.currency,
      status:
        cancellation.refundAmountMinor === 0n
          ? ('NOT_REQUIRED' as const)
          : ('SIMULATED_REFUNDED' as const),
    },
  };
}

function cancellationNotAllowed() {
  return new ApiError(
    409,
    'CANCELLATION_NOT_ALLOWED',
    'This booking is not eligible for cancellation.',
  );
}

export async function cancelConfirmedBooking(
  tx: Prisma.TransactionClient,
  userId: string,
  bookingId: string,
  reason: string,
) {
  // This lock serializes cancellation with inventory writers, payment and admission.
  const [showtime] = await tx.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM showtimes s JOIN bookings b ON b.showtime_id = s.id
    WHERE b.id = ${bookingId}::uuid AND b.user_id = ${userId}::uuid
    FOR UPDATE OF s
  `;
  if (!showtime)
    throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Booking not found.');

  const booking = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId, userId },
    select: {
      status: true,
      currency: true,
      totalMinor: true,
      reservationId: true,
      showtime: { select: { status: true, startsAt: true } },
      cancellation: true,
      items: {
        select: {
          showtimeSeatId: true,
          ticket: { select: { status: true } },
        },
      },
      payments: {
        where: { status: PaymentStatus.SUCCEEDED },
        select: { id: true, amountMinor: true, currency: true },
        take: 2,
      },
    },
  });
  if (booking.cancellation)
    return { data: cancellationResult(booking.cancellation) };

  const clock = await readCancellationClock(tx, booking.showtime.startsAt);
  const [payment] = booking.payments;
  if (
    booking.status !== BookingStatus.CONFIRMED ||
    booking.showtime.status !== ShowtimeStatus.SCHEDULED ||
    !clock.withinCutoff ||
    !booking.items.length ||
    booking.items.some(
      ({ ticket }) => ticket?.status === TicketStatus.ADMITTED,
    ) ||
    booking.payments.length !== 1 ||
    payment.amountMinor !== booking.totalMinor ||
    payment.currency !== booking.currency
  ) {
    throw cancellationNotAllowed();
  }

  const cancellation = await tx.bookingCancellation.create({
    data: {
      bookingId,
      paymentId: payment.id,
      actorId: userId,
      reason,
      cancelledAt: clock.now,
      refundAmountMinor: payment.amountMinor,
      currency: payment.currency,
    },
  });
  const released = await tx.showtimeSeat.updateMany({
    where: {
      id: { in: booking.items.map(({ showtimeSeatId }) => showtimeSeatId) },
      showtimeId: showtime.id,
      bookingId,
      status: InventoryStatus.BOOKED,
      reservationId: null,
    },
    data: {
      status: InventoryStatus.AVAILABLE,
      bookingId: null,
      version: { increment: 1 },
    },
  });
  if (released.count !== booking.items.length) throw cancellationNotAllowed();

  await tx.ticket.updateMany({
    where: { bookingItem: { bookingId }, status: TicketStatus.VALID },
    data: { status: TicketStatus.VOID },
  });
  await restoreVoucherUses(tx, [booking.reservationId], clock.now);
  await tx.booking.update({
    where: { id: bookingId },
    data: { status: BookingStatus.CANCELLED },
  });
  return { data: cancellationResult(cancellation) };
}
