import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ApiError } from '../common/api-error';
import { runIdempotently } from '../common/idempotency';
import type { PaginationQueryDto } from '../common/request-validation';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import {
  InventoryStatus,
  PaymentStatus,
  ReservationStatus,
  ShowtimeStatus,
} from '../generated/prisma/enums';
import {
  lockVoucherByCode,
  redeemVoucher,
} from '../vouchers/voucher-redemption';
import { normalizeVoucherCode } from '../vouchers/voucher-code';
import {
  cancelConfirmedBooking,
  cancellationResult,
} from './booking-cancellation';
import type { CreateBookingDto } from './create-booking.dto';

const summaryFields = {
  id: true,
  reservationId: true,
  showtimeId: true,
  status: true,
  totalMinor: true,
  currency: true,
  createdAt: true,
} satisfies Prisma.BookingSelect;

const detailFields = {
  ...summaryFields,
  cancellation: true,
  payments: {
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 1,
    select: { id: true, status: true, reconciliation: true },
  },
  voucherRedemption: { select: { amountMinor: true, ruleSnapshot: true } },
  items: {
    orderBy: { showtimeSeatId: 'asc' },
    select: {
      id: true,
      priceMinor: true,
      currency: true,
      showtimeSeat: { select: { seatId: true } },
      ticket: { select: { id: true, bookingItemId: true, status: true } },
    },
  },
} satisfies Prisma.BookingSelect;

type BookingSummary = Prisma.BookingGetPayload<{
  select: typeof summaryFields;
}>;
type BookingDetail = Prisma.BookingGetPayload<{ select: typeof detailFields }>;

@Injectable()
export class BookingsService {
  constructor(private readonly db: PrismaService) {}

  async create(userId: string, key: string, input: CreateBookingDto) {
    const { reservationId } = input;
    const voucherCode =
      input.voucherCode === undefined
        ? undefined
        : await normalizeVoucherCode(this.db, input.voucherCode);
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ reservationId, voucherCode }))
      .digest('hex');
    return runIdempotently(
      this.db,
      { principal: userId, operation: 'booking.create', key },
      requestHash,
      (tx) => this.createFromHold(tx, userId, reservationId, voucherCode),
      {
        RESOURCE_NOT_FOUND: 404,
        RESERVATION_EXPIRED: 409,
        CONFLICT: 409,
        SHOWTIME_CLOSED: 409,
        SEAT_UNAVAILABLE: 409,
        BOOKING_ALREADY_EXISTS: 409,
        VOUCHER_NOT_FOUND: 404,
        VOUCHER_INACTIVE: 409,
        VOUCHER_MINIMUM_SPEND: 409,
        VOUCHER_EXHAUSTED: 409,
      },
    );
  }

  cancel(userId: string, bookingId: string, key: string, reason: string) {
    const requestHash = createHash('sha256')
      .update(JSON.stringify({ bookingId, reason }))
      .digest('hex');
    return runIdempotently(
      this.db,
      { principal: userId, operation: 'booking.cancel', key },
      requestHash,
      (tx) => cancelConfirmedBooking(tx, userId, bookingId, reason),
      { RESOURCE_NOT_FOUND: 404, CANCELLATION_NOT_ALLOWED: 409 },
    );
  }

  async list(userId: string, { page, limit }: PaginationQueryDto) {
    const where = { userId };
    const [rows, total] = await this.db.$transaction(
      [
        this.db.booking.findMany({
          where,
          select: summaryFields,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        this.db.booking.count({ where }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      data: rows.map(bookingSummary),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async detail(userId: string, id: string) {
    // Read payment, booking and ticket references from one snapshot.
    const row = await this.db.$transaction(
      (tx) =>
        tx.booking.findUnique({
          where: { id, userId },
          select: detailFields,
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    if (!row)
      throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Booking not found.');
    return { data: bookingDetail(row) };
  }

  private async createFromHold(
    tx: Prisma.TransactionClient,
    userId: string,
    reservationId: string,
    voucherCode: string | undefined,
  ) {
    // Reservation creation, release, expiry and showtime updates use this lock.
    const [locked] = await tx.$queryRaw<{ id: string }[]>`
      SELECT s.id FROM showtimes s JOIN reservations r ON r.showtime_id = s.id
      WHERE r.id = ${reservationId}::uuid AND r.user_id = ${userId}::uuid
      FOR UPDATE OF s
    `;
    if (!locked)
      throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Reservation not found.');

    const hold = await tx.reservation.findUniqueOrThrow({
      where: { id: reservationId, userId },
      select: {
        status: true,
        expiresAt: true,
        showtimeId: true,
        showtime: { select: { startsAt: true, status: true, roomId: true } },
        items: {
          select: {
            showtimeSeatId: true,
            priceMinor: true,
            currency: true,
            showtimeSeat: {
              select: {
                showtimeId: true,
                reservationId: true,
                status: true,
                seat: { select: { roomId: true } },
              },
            },
          },
        },
      },
    });

    const existing = await tx.booking.findUnique({
      where: { reservationId },
      select: { id: true },
    });
    // The showtime lock comes first. Read the database clock after both locks.
    const voucher = voucherCode
      ? await lockVoucherByCode(tx, voucherCode)
      : null;
    const [clock] = await tx.$queryRaw<{ now: Date }[]>`
      SELECT clock_timestamp() AS now
    `;
    if (
      hold.status === ReservationStatus.EXPIRED ||
      (hold.status === ReservationStatus.ACTIVE && hold.expiresAt <= clock.now)
    ) {
      throw new ApiError(
        409,
        'RESERVATION_EXPIRED',
        'Reservation has expired.',
      );
    }
    if (hold.status !== ReservationStatus.ACTIVE)
      throw new ApiError(409, 'CONFLICT', 'Reservation is not active.');
    if (
      hold.showtime.status !== ShowtimeStatus.SCHEDULED ||
      hold.showtime.startsAt <= clock.now
    ) {
      throw new ApiError(409, 'SHOWTIME_CLOSED', 'Showtime is closed.');
    }
    if (
      hold.items.length === 0 ||
      hold.items.some(
        ({ showtimeSeat }) =>
          showtimeSeat.status !== InventoryStatus.HELD ||
          showtimeSeat.reservationId !== reservationId ||
          showtimeSeat.showtimeId !== hold.showtimeId ||
          showtimeSeat.seat.roomId !== hold.showtime.roomId,
      )
    ) {
      throw new ApiError(
        409,
        'SEAT_UNAVAILABLE',
        'Reservation no longer holds all of its seats.',
      );
    }
    if (existing) {
      throw new ApiError(
        409,
        'BOOKING_ALREADY_EXISTS',
        'A booking already exists for this reservation.',
      );
    }
    if (hold.items.some(({ currency }) => currency !== 'VND'))
      throw new Error('Unsupported reservation currency.');

    const subtotalMinor = subtotal(hold.items);
    const redemption = voucherCode
      ? await redeemVoucher(tx, voucher, userId, subtotalMinor, clock.now)
      : undefined;

    const booking = await tx.booking.create({
      data: {
        userId,
        reservationId,
        showtimeId: hold.showtimeId,
        totalMinor: subtotalMinor - (redemption?.amountMinor ?? 0n),
        ...(redemption && { voucherRedemption: { create: redemption } }),
        currency: 'VND',
        items: {
          createMany: {
            data: hold.items.map(
              ({ showtimeSeatId, priceMinor, currency }) => ({
                showtimeSeatId,
                priceMinor,
                currency,
              }),
            ),
          },
        },
      },
      select: detailFields,
    });
    return { data: bookingDetail(booking) };
  }
}

function subtotal(items: { priceMinor: number }[]) {
  return items.reduce(
    (total, { priceMinor }) => total + BigInt(priceMinor),
    0n,
  );
}

function bookingSummary({
  totalMinor,
  currency,
  createdAt,
  ...row
}: BookingSummary) {
  return {
    ...row,
    createdAt: createdAt.toISOString(),
    // At most ten Int-priced seats per reservation, within JS's exact integer range.
    price: { totalMinor: Number(totalMinor), currency },
  };
}

function bookingDetail({
  cancellation,
  items,
  voucherRedemption,
  payments: [payment],
  ...row
}: BookingDetail) {
  const summary = bookingSummary(row);
  const discountMinor = voucherRedemption
    ? Number(voucherRedemption.amountMinor)
    : undefined;
  return {
    ...summary,
    price: {
      ...summary.price,
      subtotalMinor: Number(subtotal(items)),
      ...(discountMinor !== undefined && { discountMinor }),
    },
    ...(voucherRedemption && {
      voucher: { rule: voucherRedemption.ruleSnapshot },
    }),
    ...(cancellation && { cancellation: cancellationResult(cancellation) }),
    tickets: items.flatMap(({ ticket }) => (ticket ? [ticket] : [])),
    items: items.map(({ id, priceMinor, currency, showtimeSeat }) => ({
      id,
      priceMinor,
      currency,
      seatId: showtimeSeat.seatId,
    })),
    payment: payment
      ? { ...payment, status: clientPaymentStatus(payment.status) }
      : null,
  };
}

function clientPaymentStatus(status: PaymentStatus) {
  switch (status) {
    case PaymentStatus.TIMED_OUT:
    case PaymentStatus.REQUIRES_RECONCILIATION:
      return 'OUTCOME_UNKNOWN';
    case PaymentStatus.CANCELLED:
      return 'FAILED';
    default:
      return status;
  }
}
