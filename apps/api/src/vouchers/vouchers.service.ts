import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error';
import type { PaginationQueryDto } from '../common/request-validation';
import { PrismaService } from '../database/prisma.service';
import { DiscountType, Prisma } from '../generated/prisma/client';
import { normalizeVoucherCode } from './voucher-code';
import type { CreateVoucherDto, UpdateVoucherDto } from './voucher.dto';

@Injectable()
export class VouchersService {
  constructor(private readonly db: PrismaService) {}

  async create(input: CreateVoucherDto) {
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    validateRules(input.discountType, input.discountValue, startsAt, endsAt);

    const code = await normalizeVoucherCode(this.db, input.code);
    try {
      const data = await this.db.voucher.create({
        data: { ...input, code, startsAt, endsAt },
      });
      return { data };
    } catch (error) {
      throw voucherWriteError(error);
    }
  }

  async list({ page, limit }: PaginationQueryDto) {
    const [data, total] = await this.db.$transaction(
      [
        this.db.voucher.findMany({
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        this.db.voucher.count(),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async detail(id: string) {
    const data = await this.db.voucher.findUnique({ where: { id } });
    if (!data) throw missingVoucher();
    return { data };
  }

  async update(id: string, input: UpdateVoucherDto) {
    const code =
      input.code === undefined
        ? undefined
        : await normalizeVoucherCode(this.db, input.code);
    try {
      return await this.db.$transaction(async (tx) => {
        // Serialize quota edits against redemption and restoration.
        const [locked] = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM vouchers WHERE id = ${id}::uuid FOR UPDATE
        `;
        if (!locked) throw missingVoucher();

        const current = await tx.voucher.findUniqueOrThrow({ where: { id } });
        const startsAt =
          input.startsAt === undefined
            ? current.startsAt
            : new Date(input.startsAt);
        const endsAt =
          input.endsAt === undefined ? current.endsAt : new Date(input.endsAt);
        validateRules(
          input.discountType ?? current.discountType,
          input.discountValue ?? current.discountValue,
          startsAt,
          endsAt,
        );
        if (input.usageLimit != null && input.usageLimit < current.usageCount)
          throw new ApiError(
            409,
            'VOUCHER_LIMIT_BELOW_USAGE',
            'Voucher limit is below its current usage.',
          );

        const data = await tx.voucher.update({
          where: { id },
          data: { ...input, code, startsAt, endsAt },
        });
        return { data };
      });
    } catch (error) {
      throw voucherWriteError(error);
    }
  }
}

function validateRules(
  type: DiscountType,
  value: number,
  startsAt: Date,
  endsAt: Date,
) {
  if (!(startsAt < endsAt))
    throw new ApiError(
      400,
      'INVALID_VOUCHER_WINDOW',
      'Voucher end must be after its start.',
    );
  if (type === DiscountType.PERCENTAGE && value > 100)
    throw new ApiError(
      400,
      'INVALID_VOUCHER_DISCOUNT',
      'Percentage discount cannot exceed 100.',
    );
}

function missingVoucher() {
  return new ApiError(404, 'RESOURCE_NOT_FOUND', 'Voucher not found.');
}

function voucherWriteError(error: unknown) {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  )
    return new ApiError(
      409,
      'VOUCHER_CODE_EXISTS',
      'Voucher code already exists.',
    );
  return error;
}
