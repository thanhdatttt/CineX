import type { PrismaService } from '../database/prisma.service';
import { scanFailureCode } from '../jobs/scan-failure-code';
import { simulateConfirmation } from './booking-confirmation';

// Equal jitter with a 10s first ceiling and a 20s second ceiling.
export function retryDelayMs(attempt: number): number | null {
  if (attempt >= 3) return null;
  const minimum = 5000 * 2 ** (attempt - 1);
  return minimum + Math.floor(minimum * Math.random());
}

export function pendingEvents(db: PrismaService) {
  return db.$queryRaw<{ id: string }[]>`
    SELECT id FROM outbox_events
    WHERE published_at IS NULL AND failed_at IS NULL AND next_attempt_at <= statement_timestamp()
    ORDER BY next_attempt_at, id LIMIT 100
  `;
}

export function deliverEvent(db: PrismaService, id: string) {
  return db.$transaction(async (tx) => {
    // Another worker may already have finished, deferred or quarantined this event.
    const [locked] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM outbox_events WHERE id = ${id}::uuid
        AND published_at IS NULL AND failed_at IS NULL AND next_attempt_at <= statement_timestamp()
      FOR UPDATE SKIP LOCKED
    `;
    if (!locked) return;
    const event = await tx.outboxEvent.findUniqueOrThrow({ where: { id } });
    const attempts = event.attempts + 1;
    let errorCode: string | null;
    let delay: number | null = null;
    // Roll back a partial delivery without releasing the event lock or losing its failure count.
    await tx.$executeRaw`SAVEPOINT notification_delivery`;
    try {
      errorCode = await simulateConfirmation(tx, event);
    } catch (cause) {
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT notification_delivery`;
      errorCode = scanFailureCode(cause);
      delay = retryDelayMs(attempts);
    }
    const [clock] = await tx.$queryRaw<
      { now: Date }[]
    >`SELECT clock_timestamp() AS now`;
    if (!errorCode) {
      await tx.outboxEvent.update({
        where: { id },
        data: { publishedAt: clock.now, attempts, lastError: null },
      });
      return;
    }

    await tx.outboxEvent.update({
      where: { id },
      data: {
        attempts,
        lastError: errorCode,
        failedAt: delay === null ? clock.now : null,
        nextAttemptAt:
          delay === null ? undefined : new Date(clock.now.getTime() + delay),
      },
    });
    return { attempts, errorCode, retry: delay !== null };
  });
}

export async function replayFailedEvent(db: PrismaService, id: string) {
  const count = await db.$executeRaw`
    UPDATE outbox_events SET failed_at = NULL, attempts = 0, last_error = NULL,
      next_attempt_at = statement_timestamp()
    WHERE id = ${id}::uuid AND failed_at IS NOT NULL AND published_at IS NULL
  `;
  return count === 1;
}

export async function outboxStatus(db: PrismaService) {
  const [summary] = await db.$queryRaw<
    {
      unpublished: number;
      oldest: Date | null;
      retrying: number;
      failed: number;
    }[]
  >`
    SELECT count(*)::int AS unpublished, min(created_at) AS oldest,
      count(*) FILTER (WHERE failed_at IS NULL AND attempts > 0)::int AS retrying,
      count(*) FILTER (WHERE failed_at IS NOT NULL)::int AS failed
    FROM outbox_events WHERE published_at IS NULL
  `;
  return summary;
}
