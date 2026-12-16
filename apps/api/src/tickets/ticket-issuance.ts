import { randomBytes } from 'node:crypto';
import type { Prisma } from '../generated/prisma/client';

// Called only by the transaction that has claimed every seat for the sale.
export async function issueTickets(
  tx: Prisma.TransactionClient,
  items: { id: string }[],
) {
  await tx.ticket.createMany({
    data: items.map(({ id }) => ({
      bookingItemId: id,
      code: randomBytes(32).toString('hex'),
    })),
  });
}
