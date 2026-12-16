import { Logger } from '@nestjs/common';
import { Queue, UnrecoverableError, Worker } from 'bullmq';
import { isUUID } from 'class-validator';
import type { PrismaService } from '../database/prisma.service';
import { deliverEvent, outboxStatus, pendingEvents } from '../outbox/outbox';
import { scanFailureCode } from './scan-failure-code';

const queueName = 'cinex-outbox';

export async function startOutboxWorker(db: PrismaService, redisUrl: string) {
  const logger = new Logger('Outbox');
  const connection = { url: redisUrl };
  // BullMQ retries infrastructure failures. PostgreSQL owns the per-event retry budget.
  const options = {
    attempts: 3,
    backoff: { type: 'exponential', delay: 1000, jitter: 0.5 },
    removeOnComplete: 10,
    removeOnFail: 100,
  };
  const queue = new Queue(queueName, {
    connection,
    defaultJobOptions: options,
  });
  queue.on('error', () => logger.error('Outbox queue connection failed.'));
  try {
    await queue.upsertJobScheduler(
      'dispatch',
      { every: 5000 },
      { name: 'dispatch', opts: options },
    );
    const worker = new Worker<{ eventId?: string }>(
      queueName,
      async (job) => {
        try {
          if (job.name === 'dispatch') {
            const events = await pendingEvents(db);
            if (events.length) {
              await queue.addBulk(
                events.map(({ id }) => ({
                  name: 'deliver',
                  data: { eventId: id },
                  opts: { deduplication: { id } },
                })),
              );
            }
            const counts = await queue.getJobCounts(
              'waiting',
              'active',
              'delayed',
              'failed',
            );
            logger.log({ outbox: await outboxStatus(db), queue: counts });
            return;
          }
          const id = job.data?.eventId;
          if (job.name !== 'deliver' || !id || !isUUID(id))
            throw new UnrecoverableError('INVALID_OUTBOX_JOB');
          const failure = await deliverEvent(db, id);
          if (failure) {
            logger.warn({ eventId: id, ...failure });
            if (!failure.retry) throw new UnrecoverableError(failure.errorCode);
          }
        } catch (cause) {
          if (cause instanceof UnrecoverableError) throw cause;
          const code = scanFailureCode(cause);
          logger.warn({ jobId: job.id, attempt: job.attemptsMade + 1, code });
          throw new Error(`Outbox job failed (${code}).`);
        }
      },
      { connection },
    );
    worker.on('error', () => logger.error('Outbox worker connection failed.'));
    return async () => {
      try {
        await worker.close();
      } finally {
        await queue.close();
      }
    };
  } catch (cause) {
    await queue.close();
    throw cause;
  }
}
