import { ApiError } from '../common/api-error';
import type { Prisma, Voucher } from '../generated/prisma/client';
import { DiscountType } from '../generated/prisma/enums';

export async function lockVoucherByCode(
  tx: Prisma.TransactionClient,
  code: string,
) {
  const [locked] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM vouchers WHERE code = ${code} FOR UPDATE
  `;
  return locked
    ? tx.voucher.findUniqueOrThrow({ where: { id: locked.id } })
    : null;
}

export async function redeemVoucher(
  tx: Prisma.TransactionClient,
  voucher: Voucher | null,
  userId: string,
  subtotal: bigint,
  now: Date,
) {
  if (!voucher)
    throw new ApiError(404, 'VOUCHER_NOT_FOUND', 'Voucher code was not found.');
  if (!voucher.isActive || now < voucher.startsAt || now >= voucher.endsAt)
    throw new ApiError(
      409,
      'VOUCHER_INACTIVE',
      'Voucher is not active at this time.',
    );
  if (subtotal < BigInt(voucher.minimumSpendMinor))
    throw new ApiError(
      409,
      'VOUCHER_MINIMUM_SPEND',
      'Booking subtotal is below the voucher minimum.',
    );
  if (voucher.usageLimit !== null && voucher.usageCount >= voucher.usageLimit)
    throw new ApiError(
      409,
      'VOUCHER_EXHAUSTED',
      'Voucher has no remaining uses.',
    );

  let amountMinor =
    voucher.discountType === DiscountType.PERCENTAGE
      ? (subtotal * BigInt(voucher.discountValue)) / 100n
      : BigInt(voucher.discountValue);
  if (voucher.maxDiscountMinor !== null) {
    const cap = BigInt(voucher.maxDiscountMinor);
    if (amountMinor > cap) amountMinor = cap;
  }
  if (amountMinor > subtotal) amountMinor = subtotal;

  await tx.voucher.update({
    where: { id: voucher.id },
    data: { usageCount: { increment: 1 } },
  });
  return {
    voucherId: voucher.id,
    userId,
    amountMinor,
    ruleSnapshot: {
      code: voucher.code,
      discountType: voucher.discountType,
      discountValue: voucher.discountValue,
      maxDiscountMinor: voucher.maxDiscountMinor,
      minimumSpendMinor: voucher.minimumSpendMinor,
      usageLimit: voucher.usageLimit,
      startsAt: voucher.startsAt.toISOString(),
      endsAt: voucher.endsAt.toISOString(),
    },
  };
}

// The caller holds the showtime lock and has just transitioned these active holds.
export async function restoreVoucherUses(
  tx: Prisma.TransactionClient,
  reservationIds: string[],
  now: Date,
) {
  const restored = await tx.voucherRedemption.updateManyAndReturn({
    where: {
      releasedAt: null,
      booking: { reservationId: { in: reservationIds } },
    },
    data: { releasedAt: now },
    select: { voucherId: true },
  });
  const counts = new Map<string, number>();
  for (const { voucherId } of restored)
    counts.set(voucherId, (counts.get(voucherId) ?? 0) + 1);

  // One expiry operation can release several vouchers. Lock them in ID order.
  for (const voucherId of [...counts.keys()].sort()) {
    await tx.voucher.update({
      where: { id: voucherId },
      data: { usageCount: { decrement: counts.get(voucherId)! } },
    });
  }
}
