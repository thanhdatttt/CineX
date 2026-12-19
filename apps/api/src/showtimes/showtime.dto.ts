import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsObject,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  OffsetInstant,
  OptionalField,
  PaginationQueryDto,
  Uuid,
} from '../common/request-validation';

export class PublicShowtimesQueryDto extends PaginationQueryDto {
  @OptionalField()
  @IsDateString({ strict: true })
  @Matches(/^(?!0000)\d{4}-\d{2}-\d{2}$/)
  date?: string;
}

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

  @OffsetInstant()
  startsAt!: string;

  @OffsetInstant()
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
  @OffsetInstant()
  startsAt?: string;

  @OptionalField()
  @OffsetInstant()
  endsAt?: string;

  @OptionalField()
  @IsObject()
  @ValidateNested()
  @Type(() => SeatPricesDto)
  prices?: SeatPricesDto;
}
