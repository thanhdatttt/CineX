import { applyDecorators } from '@nestjs/common';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { IsText, OptionalField, Trim } from '../common/request-validation';
import { DiscountType } from '../generated/prisma/enums';

export function VoucherCode() {
  return applyDecorators(Trim(), IsText(), MinLength(1), MaxLength(64));
}

function VoucherInstant() {
  return applyDecorators(
    IsDateString({ strict: true }),
    Matches(/(?:Z|[+-]\d{2}:\d{2})$/i),
  );
}

function VoucherInteger(minimum: number) {
  return applyDecorators(IsInt(), Min(minimum), Max(2_147_483_647));
}

function NullableVoucherInteger(minimum: number) {
  return applyDecorators(
    ValidateIf((_, value: unknown) => value !== undefined && value !== null),
    VoucherInteger(minimum),
  );
}

export class CreateVoucherDto {
  @VoucherCode()
  code!: string;

  @IsEnum(DiscountType)
  discountType!: DiscountType;

  @VoucherInteger(1)
  discountValue!: number;

  @NullableVoucherInteger(0)
  maxDiscountMinor?: number | null;

  @OptionalField()
  @VoucherInteger(0)
  minimumSpendMinor?: number;

  @NullableVoucherInteger(1)
  usageLimit?: number | null;

  @VoucherInstant()
  startsAt!: string;

  @VoucherInstant()
  endsAt!: string;

  @OptionalField()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateVoucherDto {
  @OptionalField()
  @VoucherCode()
  code?: string;

  @OptionalField()
  @IsEnum(DiscountType)
  discountType?: DiscountType;

  @OptionalField()
  @VoucherInteger(1)
  discountValue?: number;

  @NullableVoucherInteger(0)
  maxDiscountMinor?: number | null;

  @OptionalField()
  @VoucherInteger(0)
  minimumSpendMinor?: number;

  @NullableVoucherInteger(1)
  usageLimit?: number | null;

  @OptionalField()
  @VoucherInstant()
  startsAt?: string;

  @OptionalField()
  @VoucherInstant()
  endsAt?: string;

  @OptionalField()
  @IsBoolean()
  isActive?: boolean;
}
