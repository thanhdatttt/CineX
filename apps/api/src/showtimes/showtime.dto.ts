import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsObject,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { OptionalField, Uuid } from '../common/request-validation';

export class SeatPricesDto {
  @IsInt()
  @Min(0)
  @Max(2147483647)
  STANDARD!: number;

  @IsInt()
  @Min(0)
  @Max(2147483647)
  VIP!: number;

  @IsInt()
  @Min(0)
  @Max(2147483647)
  COUPLE!: number;
}

export class CreateShowtimeDto {
  @Uuid()
  cinemaId!: string;

  @Uuid()
  roomId!: string;

  @Uuid()
  movieId!: string;

  @IsDateString({ strict: true })
  startsAt!: string;

  @IsDateString({ strict: true })
  endsAt!: string;

  @IsObject()
  @ValidateNested()
  @Type(() => SeatPricesDto)
  prices!: SeatPricesDto;
}

export class UpdateShowtimeDto {
  @OptionalField()
  @Uuid()
  movieId?: string;

  @OptionalField()
  @IsDateString({ strict: true })
  startsAt?: string;

  @OptionalField()
  @IsDateString({ strict: true })
  endsAt?: string;

  @OptionalField()
  @IsObject()
  @ValidateNested()
  @Type(() => SeatPricesDto)
  prices?: SeatPricesDto;
}
