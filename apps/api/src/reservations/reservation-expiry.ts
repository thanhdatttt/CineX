import { countSignal } from '../common/operational-metrics';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { InventoryStatus, ReservationStatus } from '../generated/prisma/enums';
import { restoreVoucherUses } from '../vouchers/voucher-redemption';

export async function expireDueBatch(db: PrismaService) {
  const candidates = await db.$queryRaw<{ id: string; showtime_id: string }[]>`
    SELECT id, showtime_id FROM reservations
    WHERE status = 'ACTIVE' AND expires_at <= statement_timestamp()
    ORDER BY expires_at, id LIMIT 100
  `;
  for (const candidate of candidates) {
    const expired = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM showtimes WHERE id = ${candidate.showtime_id}::uuid FOR UPDATE`;
      const [clock] = await tx.$queryRaw<
        { now: Date }[]
      >`SELECT clock_timestamp() AS now`;
      return expireActiveReservations(
        tx,
        candidate.showtime_id,
        [candidate.id],
        clock.now,
      );
    });
    countSignal('reservation.expired', expired);
  }
}

export async function expireActiveReservations(
  tx: Prisma.TransactionClient,
  showtimeId: string,
  reservationIds: string[],
  now: Date,
) {
  if (!reservationIds.length) return 0;
  const expired = await tx.reservation.updateManyAndReturn({
    where: {
      id: { in: reservationIds },
      showtimeId,
      status: ReservationStatus.ACTIVE,
      expiresAt: { lte: now },
    },
    data: { status: ReservationStatus.EXPIRED },
    select: { id: true },
  });
  await releaseHeldResources(
    tx,
    showtimeId,
    expired.map(({ id }) => id),
    now,
  );
  return expired.length;
}

export async function releaseHeldResources(
  tx: Prisma.TransactionClient,
  showtimeId: string,
  ids: string[],
  now: Date,
) {
  if (!ids.length) return;
  await tx.showtimeSeat.updateMany({
    where: {
      showtimeId,
      reservationId: { in: ids },
      status: InventoryStatus.HELD,
      bookingId: null,
    },
    data: {
      status: InventoryStatus.AVAILABLE,
      reservationId: null,
      version: { increment: 1 },
    },
  });
  await restoreVoucherUses(tx, ids, now);
}
