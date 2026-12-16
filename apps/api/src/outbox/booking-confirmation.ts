import type { OutboxEvent, Prisma } from '../generated/prisma/client';

const eventType = 'booking.confirmed.v1';

export async function recordBookingConfirmation(
  tx: Prisma.TransactionClient,
  bookingId: string,
) {
  await tx.outboxEvent.create({
    data: {
      aggregate: 'booking',
      aggregateId: bookingId,
      eventType,
      payload: { bookingId },
    },
  });
}

// A returned code is a permanent rejection. Database failures propagate for retry.
export async function simulateConfirmation(
  tx: Prisma.TransactionClient,
  event: OutboxEvent,
) {
  const { payload, aggregateId: bookingId } = event;
  if (
    event.aggregate !== 'booking' ||
    event.eventType !== eventType ||
    !payload ||
    typeof payload !== 'object' ||
    Array.isArray(payload) ||
    payload.bookingId !== bookingId
  )
    return 'INVALID_EVENT';

  const [booking] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM bookings WHERE id = ${bookingId}::uuid AND status = 'CONFIRMED' FOR SHARE
  `;
  if (!booking) return 'BOOKING_NOT_CONFIRMED';

  // The durable receipt is the simulated delivery. A replay must preserve its timestamp.
  await tx.bookingNotification.upsert({
    where: { eventId: event.id },
    create: { eventId: event.id, bookingId },
    update: {},
  });
  return null;
}
