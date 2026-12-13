import { Logger } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import { PrismaService } from '../database/prisma.service';
import { expireDueBatch } from '../reservations/reservation-expiry';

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
      async () => {
        try {
          await expireDueBatch(db);
        } catch {
          // BullMQ persists failed reasons in Redis.
          throw new Error('Reservation expiry scan failed.');
        }
      },
      {
        connection,
      },
    );
    worker.on('error', () => logger.error('Expiry worker connection failed.'));
    worker.on('failed', (job) =>
      logger.warn(`Expiry scan failed (attempt ${job?.attemptsMade}).`),
    );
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
