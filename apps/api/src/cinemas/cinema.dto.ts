import { IsEnum, IsTimeZone, MaxLength, MinLength } from 'class-validator';
import {
  IsText,
  OptionalField,
  PaginationQueryDto,
  Trim,
} from '../common/request-validation';
import { RecordStatus } from '../generated/prisma/enums';

export class CreateCinemaDto {
  @Trim()
  @IsText()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @Trim()
  @IsText()
  @MinLength(1)
  @MaxLength(500)
  address!: string;

  @Trim()
  @IsText()
  @MinLength(1)
  @MaxLength(100)
  @IsTimeZone()
  timezone!: string;
}

export class UpdateCinemaDto {
  @OptionalField()
  @Trim()
  @IsText()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @OptionalField()
  @Trim()
  @IsText()
  @MinLength(1)
  @MaxLength(500)
  address?: string;

  @OptionalField()
  @Trim()
  @IsText()
  @MinLength(1)
  @MaxLength(100)
  @IsTimeZone()
  timezone?: string;
}

export class ListAdminCinemasQueryDto extends PaginationQueryDto {
  @OptionalField()
  @IsEnum(RecordStatus)
  status?: RecordStatus;
}
