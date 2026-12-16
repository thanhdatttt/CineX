import { ForbiddenException } from '@nestjs/common';
import { Matches } from 'class-validator';
import { ApiError } from '../common/api-error';
import { Uuid } from '../common/request-validation';
import type {
  BookingStatus,
  ShowtimeStatus,
  TicketStatus,
} from '../generated/prisma/enums';

export class ValidateTicketDto {
  @Uuid()
  cinemaId!: string;

  @Matches(/^[0-9a-f]{64}$/)
  qrPayload!: string;
}

export interface AdmissionTicket {
  id: string;
  status: TicketStatus;
  bookingStatus: BookingStatus;
  showtimeStatus: ShowtimeStatus;
  startsAt: Date;
  cinemaId: string;
}

export function requireAdmission(
  ticket: AdmissionTicket,
  cinemaId: string,
  now: Date,
) {
  if (ticket.cinemaId !== cinemaId) throw new ForbiddenException();
  if (ticket.status === 'ADMITTED')
    throw new ApiError(409, 'TICKET_ALREADY_USED', 'Ticket already used.');
  if (
    ticket.status !== 'VALID' ||
    ticket.bookingStatus !== 'CONFIRMED' ||
    ticket.showtimeStatus !== 'SCHEDULED'
  )
    throw new ApiError(
      409,
      'TICKET_INVALID',
      'Ticket is not eligible for admission.',
    );

  const offsetMs = now.getTime() - ticket.startsAt.getTime();
  if (offsetMs < -30 * 60_000 || offsetMs >= 15 * 60_000)
    throw new ApiError(
      409,
      'ADMISSION_WINDOW_CLOSED',
      'Outside the admission window.',
    );
}
