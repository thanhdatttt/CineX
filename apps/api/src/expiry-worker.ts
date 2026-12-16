import 'dotenv/config';
import { PrismaService } from './database/prisma.service';
import { startExpiryWorker } from './jobs/reservation-expiry.worker';
import { startOutboxWorker } from './jobs/outbox.worker';

async function main() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl || !process.env.DATABASE_URL) {
    throw new Error('Missing worker configuration.');
  }
  const db = new PrismaService();
  try {
    await db.$connect();
    const stopExpiry = await startExpiryWorker(db, redisUrl);
    const stopOutbox = await startOutboxWorker(db, redisUrl).catch(
      async (cause) => {
        await stopExpiry();
        throw cause;
      },
    );
    let stopping = false;
    const shutdown = () => {
      if (stopping) return;
      stopping = true;
      void Promise.allSettled([stopExpiry(), stopOutbox()])
        .then((results) => {
          if (results.some((result) => result.status === 'rejected'))
            process.exitCode = 1;
        })
        .finally(() => db.$disconnect())
        .catch(() => {
          process.exitCode = 1;
        });
    };
    process.once('SIGTERM', shutdown);
    process.once('SIGINT', shutdown);
  } catch (error) {
    await db.$disconnect();
    throw error;
  }
}

void main().catch(() => {
  console.error(
    'Worker startup failed. Check DATABASE_URL, REDIS_URL and service availability.',
  );
  process.exitCode = 1;
});
