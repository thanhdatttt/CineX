import 'dotenv/config';
import { isUUID } from 'class-validator';
import { PrismaService } from './database/prisma.service';
import { outboxStatus, replayFailedEvent } from './outbox/outbox';

async function main() {
  const [command, id, ...extra] = process.argv.slice(2);
  if (
    extra.length ||
    !(
      (command === 'status' && id === undefined) ||
      (command === 'replay' && isUUID(id))
    )
  ) {
    console.error('Usage: outbox status | outbox replay <failed-event-uuid>');
    process.exitCode = 1;
    return;
  }
  if (!process.env.DATABASE_URL)
    throw new Error('Missing database configuration.');
  const db = new PrismaService();
  try {
    if (command === 'replay') {
      if (!(await replayFailedEvent(db, id))) {
        console.error('No matching failed, unpublished event.');
        process.exitCode = 1;
        return;
      }
      console.log('Event ready for the next outbox scan.');
      return;
    }
    const events = await db.outboxEvent.findMany({
      where: { publishedAt: null, attempts: { gt: 0 } },
      select: {
        id: true,
        attempts: true,
        lastError: true,
        failedAt: true,
        nextAttemptAt: true,
      },
      orderBy: [{ failedAt: { sort: 'asc', nulls: 'last' } }, { id: 'asc' }],
      take: 100,
    });
    console.log(
      JSON.stringify({ ...(await outboxStatus(db)), events }, null, 2),
    );
  } finally {
    await db.$disconnect();
  }
}

void main().catch(() => {
  console.error(
    'Outbox command failed. Check database configuration and migrations.',
  );
  process.exitCode = 1;
});
