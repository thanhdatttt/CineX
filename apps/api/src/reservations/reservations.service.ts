import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ApiError } from '../common/api-error';
import { reservationHoldMinutes } from '../config';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { InventoryStatus, ReservationStatus } from '../generated/prisma/enums';
import { ShowtimesService } from '../showtimes/showtimes.service';
import type { CreateReservationDto } from './create-reservation.dto';
import { runIdempotently } from '../common/idempotency';
import { nextReservationStatus } from './reservation-state';

@Injectable()
export class ReservationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly showtimes: ShowtimesService,
  ) {}

  create(userId: string, key: string, input: CreateReservationDto) {
    const { showtimeId } = input;
    const seatIds = [...input.seatIds].sort();
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ showtimeId, seatIds }))
      .digest('hex');
    return runIdempotently(
      this.db,
      { principal: userId, operation: 'reservation.create', key },
      requestHash,
      (tx) => this.hold(tx, userId, showtimeId, seatIds),
    );
  }

  private async hold(
    tx: Prisma.TransactionClient,
    userId: string,
    showtimeId: string,
    seatIds: string[],
  ) {
    const showtime = await this.showtimes.lockForReservation(tx, showtimeId);
    const touching = await tx.reservation.findMany({
      where: {
        showtimeId,
        inventory: {
          some: { status: InventoryStatus.HELD, seatId: { in: seatIds } },
        },
      },
      select: { id: true, status: true, expiresAt: true },
    });
    const due = touching.filter(
      (reservation) =>
        nextReservationStatus(reservation, {
          type: 'EXPIRE',
          at: showtime.now,
        }) === ReservationStatus.EXPIRED,
    );

    const seatList = Prisma.join(seatIds.map((id) => Prisma.sql`${id}::uuid`));
    const dueFilter = due.length
      ? Prisma.sql`OR reservation_id IN (${Prisma.join(due.map(({ id }) => Prisma.sql`${id}::uuid`))})`
      : Prisma.empty;
    // Lock all affected seats, including other seats from an expired hold, in one order.
    await tx.$queryRaw`
      SELECT id FROM showtime_seats
      WHERE showtime_id = ${showtimeId}::uuid AND (seat_id IN (${seatList}) ${dueFilter})
      ORDER BY seat_id FOR UPDATE
    `;
    const [clock] = await tx.$queryRaw<
      { now: Date }[]
    >`SELECT clock_timestamp() AS now`;
    if (showtime.startsAt <= clock.now) {
      throw new ApiError(409, 'SHOWTIME_CLOSED', 'Showtime is closed.');
    }

    await expireActiveReservations(
      tx,
      showtimeId,
      due.map(({ id }) => id),
      showtime.now,
    );
    const inventory = await tx.showtimeSeat.findMany({
      where: { showtimeId, seatId: { in: seatIds } },
      orderBy: { seatId: 'asc' },
      select: {
        id: true,
        seatId: true,
        status: true,
        priceMinor: true,
        currency: true,
      },
    });
    if (inventory.length !== seatIds.length) {
      throw new ApiError(
        404,
        'RESOURCE_NOT_FOUND',
        'One or more seats do not belong to this showtime.',
      );
    }
    if (inventory.some(({ status }) => status !== InventoryStatus.AVAILABLE)) {
      throw new ApiError(
        409,
        'SEAT_UNAVAILABLE',
        'One or more seats are unavailable.',
      );
    }
    if (inventory.some(({ currency }) => currency !== 'VND')) {
      throw new Error('Unsupported showtime inventory currency.');
    }

    const expiresAt = new Date(
      clock.now.getTime() + reservationHoldMinutes() * 60_000,
    );
    const reservation = await tx.reservation.create({
      data: {
        userId,
        showtimeId,
        expiresAt,
        items: {
          createMany: {
            data: inventory.map(({ id, priceMinor, currency }) => ({
              showtimeSeatId: id,
              priceMinor,
              currency,
            })),
          },
        },
      },
      select: { id: true, status: true, expiresAt: true },
    });
    const [claim] = await tx.$queryRaw<{ open: boolean; count: number }[]>`
      WITH availability AS MATERIALIZED (
        SELECT status = 'SCHEDULED' AND starts_at > clock_timestamp() AS open
        FROM showtimes WHERE id = ${showtimeId}::uuid
      ), changed AS (
        UPDATE showtime_seats
        SET status = 'HELD', reservation_id = ${reservation.id}::uuid,
            version = version + 1, updated_at = clock_timestamp()
        WHERE showtime_id = ${showtimeId}::uuid AND seat_id IN (${seatList})
          AND status = 'AVAILABLE' AND reservation_id IS NULL AND booking_id IS NULL
          AND (SELECT open FROM availability)
        RETURNING 1
      )
      SELECT (SELECT open FROM availability) AS open, count(*)::int AS count FROM changed
    `;
    if (!claim.open) {
      throw new ApiError(409, 'SHOWTIME_CLOSED', 'Showtime is closed.');
    }
    if (claim.count !== inventory.length) {
      throw new ApiError(
        409,
        'SEAT_UNAVAILABLE',
        'One or more seats are unavailable.',
      );
    }
    return {
      data: {
        id: reservation.id,
        status: reservation.status,
        showtimeId,
        seatIds,
        expiresAt: reservation.expiresAt.toISOString(),
        price: {
          totalMinor: inventory.reduce(
            (total, { priceMinor }) => total + priceMinor,
            0,
          ),
          currency: 'VND',
        },
      },
    };
  }
}

async function expireActiveReservations(
  tx: Prisma.TransactionClient,
  showtimeId: string,
  reservationIds: string[],
  now: Date,
) {
  if (!reservationIds.length) return;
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
  await tx.showtimeSeat.updateMany({
    where: {
      showtimeId,
      reservationId: { in: expired.map(({ id }) => id) },
      status: InventoryStatus.HELD,
      bookingId: null,
    },
    data: {
      status: InventoryStatus.AVAILABLE,
      reservationId: null,
      version: { increment: 1 },
    },
  });
}
