import { Uuid } from '../common/request-validation';

export class CreateBookingDto {
  @Uuid()
  reservationId!: string;
}
