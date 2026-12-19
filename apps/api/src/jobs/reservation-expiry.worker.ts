import { Logger } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { countSignal } from '../common/operational-metrics';
import { PrismaService } from '../database/prisma.service';
import { reconcilePaymentBatch } from '../payments/payment-reconciliation';
import { expireDueBatch } from '../reservations/reservation-expiry';
import { scanFailureCode } from './scan-failure-code';
import { observeQueue } from './queue-metrics';

export async function startExpiryWorker(db: PrismaService, redisUrl: string) {
  const logger = new Logger('ReservationExpiry');
  const connection = { url: redisUrl };
  const queueName = 'cinex-reservation-expiry';
  const queue = new Queue(queueName, { connection });
  queue.on('error', () => {
    countSignal('redis.expiry.error');
    logger.error('Expiry scheduler connection failed.');
  });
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
        if (job.attemptsMade > 0) countSignal('queue.expiry.retry');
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
    worker.on('error', () => {
      countSignal('redis.expiry.error');
      logger.error('Expiry worker connection failed.');
    });
    const stopMetrics = observeQueue('expiry', queue, worker);
    return async () => {
      stopMetrics();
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
