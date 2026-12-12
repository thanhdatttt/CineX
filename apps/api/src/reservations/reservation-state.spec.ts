import { ReservationStatus } from '../generated/prisma/enums';
import { nextReservationStatus } from './reservation-state';

describe('reservation state transitions', () => {
  const expiresAt = new Date('2030-01-01T12:00:00.000Z');
  const beforeExpiry = new Date(expiresAt.getTime() - 1);
  const afterExpiry = new Date(expiresAt.getTime() + 1);
  const active = { status: ReservationStatus.ACTIVE, expiresAt };
  const pending = { status: ReservationStatus.PAYMENT_PENDING, expiresAt };

  it('expires an active hold at the deadline and protects pending payments', () => {
    expect(
      nextReservationStatus(active, { type: 'EXPIRE', at: beforeExpiry }),
    ).toBeNull();
    expect(
      nextReservationStatus(active, { type: 'EXPIRE', at: expiresAt }),
    ).toBe(ReservationStatus.EXPIRED);
    expect(
      nextReservationStatus(pending, { type: 'EXPIRE', at: afterExpiry }),
    ).toBeNull();
    expect(
      nextReservationStatus(pending, { type: 'RELEASE', at: beforeExpiry }),
    ).toBeNull();
  });

  it('allows release or payment start only for a current active hold', () => {
    expect(
      nextReservationStatus(active, { type: 'RELEASE', at: beforeExpiry }),
    ).toBe(ReservationStatus.CANCELLED);
    expect(
      nextReservationStatus(active, {
        type: 'START_PAYMENT',
        at: beforeExpiry,
      }),
    ).toBe(ReservationStatus.PAYMENT_PENDING);
    expect(
      nextReservationStatus(active, { type: 'RELEASE', at: afterExpiry }),
    ).toBeNull();
    expect(
      nextReservationStatus(active, { type: 'START_PAYMENT', at: expiresAt }),
    ).toBeNull();
  });

  it.each([
    ReservationStatus.CONFIRMED,
    ReservationStatus.CANCELLED,
    ReservationStatus.EXPIRED,
    ReservationStatus.FAILED,
  ])('rejects every event for terminal state %s', (status) => {
    const reservation = { status, expiresAt };
    for (const event of [
      { type: 'EXPIRE', at: afterExpiry },
      { type: 'RELEASE', at: beforeExpiry },
      { type: 'START_PAYMENT', at: beforeExpiry },
      { type: 'VERIFIED_PAYMENT_SUCCESS' },
      { type: 'VERIFIED_PAYMENT_FAILURE' },
    ] as const) {
      expect(nextReservationStatus(reservation, event)).toBeNull();
    }
  });

  it('allows a verified outcome only for payment-pending reservations', () => {
    expect(
      nextReservationStatus(pending, { type: 'VERIFIED_PAYMENT_SUCCESS' }),
    ).toBe(ReservationStatus.CONFIRMED);
    expect(
      nextReservationStatus(pending, { type: 'VERIFIED_PAYMENT_FAILURE' }),
    ).toBe(ReservationStatus.EXPIRED);
    for (const status of [
      ReservationStatus.ACTIVE,
      ReservationStatus.CONFIRMED,
      ReservationStatus.EXPIRED,
      ReservationStatus.CANCELLED,
      ReservationStatus.FAILED,
    ]) {
      expect(
        nextReservationStatus(
          { status, expiresAt },
          { type: 'VERIFIED_PAYMENT_SUCCESS' },
        ),
      ).toBeNull();
    }
  });
});
