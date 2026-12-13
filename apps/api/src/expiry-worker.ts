import 'dotenv/config';
import { PrismaService } from './database/prisma.service';
import { startExpiryWorker } from './jobs/reservation-expiry.worker';

async function main() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl || !process.env.DATABASE_URL) {
    throw new Error('Missing worker configuration.');
  }
  const db = new PrismaService();
  try {
    await db.$connect();
    const stop = await startExpiryWorker(db, redisUrl);
    let stopping = false;
    const shutdown = () => {
      if (stopping) return;
      stopping = true;
      void stop()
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
    'Expiry worker startup failed. Check DATABASE_URL, REDIS_URL and service availability.',
  );
  process.exitCode = 1;
});
