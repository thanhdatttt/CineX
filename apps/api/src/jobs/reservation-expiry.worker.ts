import { Logger } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { PrismaService } from '../database/prisma.service';
import { reconcilePaymentBatch } from '../payments/payment-reconciliation';
import { expireDueBatch } from '../reservations/reservation-expiry';

// Only emit recognized diagnostic codes. Driver messages can contain SQL or credentials.
function scanFailureCode(error: unknown): string {
  if (!error || typeof error !== 'object') return 'UNKNOWN';
  const code =
    'code' in error
      ? error.code
      : 'errorCode' in error
        ? error.errorCode
        : null;
  if (typeof code === 'string' && /^P[0-9]{4}$/.test(code)) {
    if (code === 'P2010' && 'meta' in error) {
      const meta = error.meta;
      if (
        meta &&
        typeof meta === 'object' &&
        'code' in meta &&
        typeof meta.code === 'string' &&
        /^[0-9A-Z]{5}$/.test(meta.code)
      ) {
        return code + '/' + meta.code;
      }
    }
    return code;
  }
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'ETIMEDOUT')
    return code;
  return 'UNKNOWN';
}

export async function startExpiryWorker(db: PrismaService, redisUrl: string) {
  const logger = new Logger('ReservationExpiry');
  const connection = { url: redisUrl };
  const queueName = 'cinex-reservation-expiry';
  const queue = new Queue(queueName, { connection });
  queue.on('error', () => logger.error('Expiry scheduler connection failed.'));
  try {
    await queue.upsertJobScheduler(
      'scan-due',
      { every: 5000 },
      {
        name: 'scan-due',
        opts: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000, jitter: 0.5 },
          removeOnComplete: 10,
          removeOnFail: 100,
        },
      },
    );
    const worker = new Worker(
      queueName,
      async (job) => {
        try {
          await expireDueBatch(db);
        } catch (cause) {
          const reason = `Reservation expiry scan failed (${scanFailureCode(cause)}).`;
          logger.warn(
            `${reason} Job ${job.id}, attempt ${job.attemptsMade + 1}.`,
          );
          throw new Error(reason);
        }
        try {
          await reconcilePaymentBatch(db);
        } catch (cause) {
          const reason = `Payment reconciliation scan failed (${scanFailureCode(cause)}).`;
          logger.warn(
            `${reason} Job ${job.id}, attempt ${job.attemptsMade + 1}.`,
          );
          throw new Error(reason);
        }
      },
      {
        connection,
      },
    );
    worker.on('error', () => logger.error('Expiry worker connection failed.'));
    return async () => {
      try {
        await worker.close();
      } finally {
        await queue.close();
      }
    };
  } catch (error) {
    await queue.close();
    throw error;
  }
}
