import { ReservationStatus } from '../generated/prisma/enums';

type ReservationEvent =
  | { type: 'EXPIRE' | 'RELEASE' | 'START_PAYMENT'; at: Date }
  | { type: 'VERIFIED_PAYMENT_SUCCESS' | 'VERIFIED_PAYMENT_FAILURE' };

export function nextReservationStatus(
  reservation: { status: ReservationStatus; expiresAt: Date },
  event: ReservationEvent,
): ReservationStatus | null {
  switch (event.type) {
    case 'EXPIRE':
      return reservation.status === ReservationStatus.ACTIVE &&
        reservation.expiresAt <= event.at
        ? ReservationStatus.EXPIRED
        : null;
    case 'RELEASE':
    case 'START_PAYMENT':
      if (
        reservation.status !== ReservationStatus.ACTIVE ||
        reservation.expiresAt <= event.at
      )
        return null;
      return event.type === 'RELEASE'
        ? ReservationStatus.CANCELLED
        : ReservationStatus.PAYMENT_PENDING;
    case 'VERIFIED_PAYMENT_SUCCESS':
    case 'VERIFIED_PAYMENT_FAILURE':
      if (reservation.status !== ReservationStatus.PAYMENT_PENDING) return null;
      return event.type === 'VERIFIED_PAYMENT_SUCCESS'
        ? ReservationStatus.CONFIRMED
        : ReservationStatus.EXPIRED;
  }
}
