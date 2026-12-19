import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { ApiError } from '../common/api-error';
import { runIdempotently } from '../common/idempotency';
import { countSignal } from '../common/operational-metrics';
import {
  loadMockPaymentConfig,
  paymentReconciliationTimeoutMinutes,
} from '../config';
import { PrismaService } from '../database/prisma.service';
import type { Payment, Prisma } from '../generated/prisma/client';
import {
  BookingStatus,
  InventoryStatus,
  PaymentStartStatus,
  PaymentStatus,
  ReservationStatus,
  ShowtimeStatus,
} from '../generated/prisma/enums';
import { nextReservationStatus } from '../reservations/reservation-state';
import { mockPaymentReference } from './mock-payment-gateway';
import {
  gatewayTimeoutMs,
  mockAttempt,
  validGatewayResult,
} from './mock-payment-attempt';
import type { MockPaymentScenario } from './mock-payment-gateway';
import type { GatewayResult } from './payment-gateway';
import type { StartPaymentDto } from './payment-start.dto';

@Injectable()
export class PaymentsService {
  constructor(private readonly db: PrismaService) {}

  async start(
    userId: string,
    bookingId: string,
    key: string,
    input: StartPaymentDto,
  ) {
    const scenario = input.scenario ?? 'SUCCESS';
    const hash = createHash('sha256')
      .update(JSON.stringify({ bookingId, scenario }))
      .digest('hex');
    const { paymentId } = await runIdempotently(
      this.db,
      { principal: userId, operation: 'payment.start', key },
      hash,
      (tx) => this.prepare(tx, userId, bookingId, input.scenario),
      {
        RESOURCE_NOT_FOUND: 404,
        RESERVATION_EXPIRED: 409,
        PAYMENT_NOT_STARTABLE: 409,
        SHOWTIME_CLOSED: 409,
        SEAT_UNAVAILABLE: 409,
        PAYMENT_TOTAL_INVALID: 409,
        MOCK_SCENARIO_NOT_APPLICABLE: 400,
      },
    );

    const payment = await this.db.payment.findUniqueOrThrow({
      where: { id: paymentId },
    });
    const status = payment.startStatus ?? (await this.dispatch(payment));
    countSignal(`payment.start.${status}`);
    return {
      data: {
        id: payment.id,
        bookingId,
        provider: payment.provider,
        providerReference: payment.providerReference,
        status,
        amountMinor: Number(payment.amountMinor),
        currency: payment.currency,
        reconciliationDeadline:
          payment.reconciliationDeadline?.toISOString() ?? null,
      },
    };
  }

  private async prepare(
    tx: Prisma.TransactionClient,
    userId: string,
    bookingId: string,
    scenario: MockPaymentScenario | undefined,
  ) {
    // Use the same lock as expiry, release, booking creation and showtime edits.
    const [locked] = await tx.$queryRaw<{ id: string }[]>`
      SELECT s.id FROM showtimes s JOIN bookings b ON b.showtime_id = s.id
      WHERE b.id = ${bookingId}::uuid AND b.user_id = ${userId}::uuid
      FOR UPDATE OF s
    `;
    if (!locked)
      throw new ApiError(404, 'RESOURCE_NOT_FOUND', 'Booking not found.');

    const booking = await tx.booking.findUniqueOrThrow({
      where: { id: bookingId, userId },
      select: {
        totalMinor: true,
        currency: true,
        status: true,
        showtime: {
          select: { id: true, roomId: true, startsAt: true, status: true },
        },
        reservation: {
          select: {
            id: true,
            status: true,
            expiresAt: true,
            userId: true,
            showtimeId: true,
            items: { select: { showtimeSeatId: true } },
          },
        },
        items: {
          select: {
            priceMinor: true,
            currency: true,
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
        voucherRedemption: { select: { amountMinor: true, releasedAt: true } },
        payments: { take: 1, select: { id: true } },
      },
    });
    const [clock] = await tx.$queryRaw<
      { now: Date }[]
    >`SELECT clock_timestamp() AS now`;
    const { reservation, showtime, items, voucherRedemption } = booking;
    if (
      reservation.status === ReservationStatus.EXPIRED ||
      (reservation.status === ReservationStatus.ACTIVE &&
        reservation.expiresAt <= clock.now)
    ) {
      throw new ApiError(
        409,
        'RESERVATION_EXPIRED',
        'Reservation has expired.',
      );
    }
    const nextStatus = nextReservationStatus(reservation, {
      type: 'START_PAYMENT',
      at: clock.now,
    });
    if (
      booking.status !== BookingStatus.PENDING_PAYMENT ||
      !nextStatus ||
      booking.payments.length ||
      reservation.userId !== userId ||
      reservation.showtimeId !== showtime.id
    ) {
      throw new ApiError(
        409,
        'PAYMENT_NOT_STARTABLE',
        'Payment cannot start for this booking.',
      );
    }
    if (
      showtime.status !== ShowtimeStatus.SCHEDULED ||
      showtime.startsAt <= clock.now
    )
      throw new ApiError(409, 'SHOWTIME_CLOSED', 'Showtime is closed.');

    const reservedSeats = new Set(
      reservation.items.map(({ showtimeSeatId }) => showtimeSeatId),
    );
    if (
      !items.length ||
      items.length !== reservedSeats.size ||
      items.some(
        ({ showtimeSeat }) =>
          !reservedSeats.has(showtimeSeat.id) ||
          showtimeSeat.status !== InventoryStatus.HELD ||
          showtimeSeat.reservationId !== reservation.id ||
          showtimeSeat.showtimeId !== showtime.id ||
          showtimeSeat.seat.roomId !== showtime.roomId,
      )
    ) {
      throw new ApiError(
        409,
        'SEAT_UNAVAILABLE',
        'Reservation no longer holds all of its seats.',
      );
    }
    const subtotal = items.reduce(
      (total, item) => total + BigInt(item.priceMinor),
      0n,
    );
    if (
      booking.currency !== 'VND' ||
      items.some(({ currency }) => currency !== booking.currency) ||
      voucherRedemption?.releasedAt ||
      booking.totalMinor !==
        subtotal - (voucherRedemption?.amountMinor ?? 0n) ||
      booking.totalMinor < 0n
    ) {
      throw new ApiError(
        409,
        'PAYMENT_TOTAL_INVALID',
        'Booking total is invalid.',
      );
    }

    const internal = booking.totalMinor === 0n;
    if (internal && scenario && scenario !== 'SUCCESS')
      throw new ApiError(
        400,
        'MOCK_SCENARIO_NOT_APPLICABLE',
        'A booking with no amount due does not use the mock gateway.',
      );

    const mockConfig = internal ? null : configuredMockGateway();
    const paymentId = randomUUID();
    const reconciliationDeadline = new Date(
      clock.now.getTime() + paymentReconciliationTimeoutMinutes() * 60_000,
    );
    await tx.reservation.update({
      where: { id: reservation.id },
      data: { status: nextStatus },
    });
    await tx.payment.create({
      data: {
        id: paymentId,
        bookingId,
        provider: internal ? 'internal' : 'mock',
        providerReference: internal
          ? `internal_${paymentId}`
          : mockPaymentReference(paymentId),
        amountMinor: booking.totalMinor,
        currency: booking.currency,
        reconciliationDeadline,
        nextReconciliationAt: clock.now,
        createdAt: clock.now,
        startStatus: internal ? PaymentStartStatus.SUCCEEDED : null,
        mockScenario: mockConfig ? (scenario ?? 'SUCCESS') : null,
        mockDelayMs: mockConfig?.delayMs,
        mockTimeoutResolutionMs: mockConfig?.timeoutResolutionMs,
      },
    });
    return { paymentId };
  }

  private async dispatch(payment: Payment): Promise<PaymentStartStatus> {
    // One process gets to call the gateway. A crash never authorizes another call.
    const [claimed] = await this.db.$queryRaw<{ id: string }[]>`
      UPDATE payments SET dispatch_started_at = clock_timestamp(), updated_at = clock_timestamp()
      WHERE id = ${payment.id}::uuid AND start_status IS NULL
        AND dispatch_started_at IS NULL AND reconciliation_deadline > clock_timestamp()
      RETURNING id
    `;

    if (!claimed) {
      await this.db.$executeRaw`
        UPDATE payments
        SET start_status = 'OUTCOME_UNKNOWN',
            status = CASE WHEN status = 'PENDING' THEN 'TIMED_OUT'::"PaymentStatus" ELSE status END,
            updated_at = clock_timestamp()
        WHERE id = ${payment.id}::uuid AND start_status IS NULL
          AND (reconciliation_deadline <= clock_timestamp()
               OR dispatch_started_at + ${gatewayTimeoutMs}::int * interval '1 millisecond' <= clock_timestamp())
      `;
      const current = await this.db.payment.findUniqueOrThrow({
        where: { id: payment.id },
      });
      if (current.startStatus) return current.startStatus;
      throw new ApiError(
        409,
        'IDEMPOTENCY_IN_PROGRESS',
        'Payment is still being initiated.',
      );
    }

    const result = await submitToMockGateway(payment);
    const status = validGatewayResult(payment, result)
      ? result.status
      : PaymentStartStatus.OUTCOME_UNKNOWN;
    return this.db.$transaction(async (tx) => {
      await tx.payment.updateMany({
        where: { id: payment.id, startStatus: null },
        data: { startStatus: status },
      });
      const recorded = await tx.payment.findUniqueOrThrow({
        where: { id: payment.id },
      });
      if (recorded.startStatus === PaymentStartStatus.OUTCOME_UNKNOWN) {
        await tx.payment.updateMany({
          where: { id: payment.id, status: PaymentStatus.PENDING },
          data: { status: PaymentStatus.TIMED_OUT },
        });
      }
      return recorded.startStatus!;
    });
  }
}

function configuredMockGateway() {
  try {
    return loadMockPaymentConfig();
  } catch {
    throw new ApiError(
      503,
      'PAYMENT_GATEWAY_UNAVAILABLE',
      'Payment gateway is unavailable.',
    );
  }
}

async function submitToMockGateway(
  payment: Payment,
): Promise<GatewayResult | null> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const attempt = mockAttempt(payment, configuredMockGateway());
    if (!attempt) return null;
    return await Promise.race([
      attempt.gateway.start(attempt.input),
      new Promise<null>((resolve) => {
        timeout = setTimeout(() => resolve(null), gatewayTimeoutMs);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
