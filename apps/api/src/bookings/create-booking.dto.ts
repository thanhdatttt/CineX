import { OptionalField, Uuid } from '../common/request-validation';
import { VoucherCode } from '../vouchers/voucher.dto';

export class CreateBookingDto {
  @Uuid()
  reservationId!: string;

  @OptionalField()
  @VoucherCode()
  voucherCode?: string;
}
