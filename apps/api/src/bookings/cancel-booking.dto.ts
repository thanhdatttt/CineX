import { Length } from 'class-validator';
import { IsText, Trim } from '../common/request-validation';

export class CancelBookingDto {
  @Trim()
  @IsText()
  @Length(1, 500)
  reason!: string;
}
