import { Prisma } from '../generated/prisma/client';
import type { Payment } from '../generated/prisma/client';
import {
  BookingStatus,
  InventoryStatus,
  PaymentReconciliation,
  PaymentStatus,
  ShowtimeStatus,
} from '../generated/prisma/enums';
import { releaseHeldResources } from '../reservations/reservation-expiry';
import { nextReservationStatus } from '../reservations/reservation-state';
import { issueTickets } from '../tickets/ticket-issuance';
import { recordBookingConfirmation } from '../outbox/booking-confirmation';

export async function lockPaymentForApplication(
  tx: Prisma.TransactionClient,
  paymentId: string,
) {
  // Use the same showtime lock as payment start and inventory writers.
  const [showtime] = await tx.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM showtimes s
    JOIN bookings b ON b.showtime_id = s.id
    JOIN payments p ON p.booking_id = b.id
    WHERE p.id = ${paymentId}::uuid FOR UPDATE OF s
  `;
  if (!showtime) return null;
  await tx.$queryRaw`SELECT id FROM payments WHERE id = ${paymentId}::uuid FOR UPDATE`;
  return tx.payment.findUnique({ where: { id: paymentId } });
}

export async function applyPaymentResult(
  tx: Prisma.TransactionClient,
  payment: Payment,
  outcome: 'SUCCEEDED' | 'FAILED',
  now: Date,
) {
  if (payment.status === PaymentStatus.SUCCEEDED) return;
  if (
    outcome === 'FAILED' &&
    (payment.status === PaymentStatus.FAILED ||
      payment.status === PaymentStatus.CANCELLED)
  )
    return;

  const { booking } = await tx.payment.findUniqueOrThrow({
    where: { id: payment.id },
    select: {
      booking: {
        select: {
          id: true,
          status: true,
          userId: true,
          showtimeId: true,
          currency: true,
          totalMinor: true,
          showtime: { select: { status: true, startsAt: true, roomId: true } },
          reservation: {
            select: {
              id: true,
              status: true,
              expiresAt: true,
              showtimeId: true,
              userId: true,
              items: { select: { showtimeSeatId: true } },
            },
          },
          items: {
            select: {
              id: true,
              showtimeSeat: {
                select: {
                  id: true,
                  status: true,
                  showtimeId: true,
                  reservationId: true,
                  seat: { select: { roomId: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  const { reservation, showtime, items } = booking;
  const nextReservation = nextReservationStatus(reservation, {
    type:
      outcome === 'SUCCEEDED'
        ? 'VERIFIED_PAYMENT_SUCCESS'
        : 'VERIFIED_PAYMENT_FAILURE',
  });
  const protectedBooking =
    nextReservation !== null &&
    booking.status === BookingStatus.PENDING_PAYMENT &&
    booking.userId === reservation.userId &&
    booking.showtimeId === reservation.showtimeId;

  if (outcome === 'FAILED') {
    // A late failure on a closed or reassigned booking has no inventory effect.
    if (protectedBooking && nextReservation) {
      await tx.booking.update({
        where: { id: booking.id },
        data: { status: BookingStatus.PAYMENT_FAILED },
      });
      await tx.reservation.update({
        where: { id: reservation.id },
        data: { status: nextReservation },
      });
      await releaseHeldResources(tx, booking.showtimeId, [reservation.id], now);
    }
    await recordResult(tx, payment.id, PaymentStatus.FAILED, null, now);
    return 'FAILED';
  }

  const expectedSeats = new Set(
    reservation.items.map(({ showtimeSeatId }) => showtimeSeatId),
  );
  const fulfillable =
    payment.status !== PaymentStatus.FAILED &&
    payment.status !== PaymentStatus.CANCELLED &&
    protectedBooking &&
    booking.totalMinor === payment.amountMinor &&
    booking.currency === payment.currency &&
    showtime.status === ShowtimeStatus.SCHEDULED &&
    showtime.startsAt > now &&
    items.length > 0 &&
    items.length === expectedSeats.size &&
    items.every(
      ({ showtimeSeat }) =>
        expectedSeats.has(showtimeSeat.id) &&
        showtimeSeat.status === InventoryStatus.HELD &&
        showtimeSeat.reservationId === reservation.id &&
        showtimeSeat.showtimeId === booking.showtimeId &&
        showtimeSeat.seat.roomId === showtime.roomId,
    );

  if (!fulfillable || !nextReservation) {
    return recordUnfulfillableSuccess(tx, payment, now);
  }

  const seatIds = Prisma.join(
    [...expectedSeats].map((id) => Prisma.sql`${id}::uuid`),
  );
  // Check the database clock at the inventory write, even if earlier reads waited.
  const [claim] = await tx.$queryRaw<{ open: boolean; count: number }[]>`
    WITH availability AS MATERIALIZED (
      SELECT status = 'SCHEDULED' AND starts_at > clock_timestamp() AS open
      FROM showtimes WHERE id = ${booking.showtimeId}::uuid
    ), changed AS (
      UPDATE showtime_seats
      SET status = 'BOOKED', booking_id = ${booking.id}::uuid, reservation_id = NULL,
          version = version + 1, updated_at = clock_timestamp()
      WHERE id IN (${seatIds}) AND showtime_id = ${booking.showtimeId}::uuid
        AND reservation_id = ${reservation.id}::uuid AND status = 'HELD'
        AND booking_id IS NULL AND (SELECT open FROM availability)
      RETURNING 1
    )
    SELECT (SELECT open FROM availability) AS open, count(*)::int AS count FROM changed
  `;
  if (!claim.open) {
    return recordUnfulfillableSuccess(tx, payment, now);
  }
  if (claim.count !== expectedSeats.size)
    throw new Error('Protected seat ownership changed while applying payment.');
  await tx.reservation.update({
    where: { id: reservation.id },
    data: { status: nextReservation },
  });
  await tx.booking.update({
    where: { id: booking.id },
    data: { status: BookingStatus.CONFIRMED },
  });
  await issueTickets(tx, items);
  await recordBookingConfirmation(tx, booking.id);
  await recordResult(tx, payment.id, PaymentStatus.SUCCEEDED, null, now);
  return 'SUCCEEDED';
}

async function recordUnfulfillableSuccess(
  tx: Prisma.TransactionClient,
  payment: Payment,
  now: Date,
) {
  const reconciliation =
    payment.amountMinor > 0n
      ? PaymentReconciliation.COMPENSATION_REQUIRED
      : PaymentReconciliation.MANUAL_REVIEW_REQUIRED;
  await recordResult(
    tx,
    payment.id,
    PaymentStatus.SUCCEEDED,
    reconciliation,
    now,
  );
  return reconciliation;
}

async function recordResult(
  tx: Prisma.TransactionClient,
  id: string,
  status: PaymentStatus,
  reconciliation: PaymentReconciliation | null,
  now: Date,
) {
  await tx.payment.update({
    where: { id },
    data: {
      status,
      reconciliation,
      resolvedAt: now,
      nextReconciliationAt: null,
    },
  });
}
