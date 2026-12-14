import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';

export async function normalizeVoucherCode(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  code: string,
) {
  // Use the database's case mapping for both lookup and the unique stored code.
  const [normalized] = await db.$queryRaw<{ code: string }[]>`
    SELECT upper(lower(${code})) AS code
  `;
  if ([...normalized.code].length > 64) throw new BadRequestException();
  return normalized.code;
}
