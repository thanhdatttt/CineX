import type { Queue, Worker } from 'bullmq';
import { Logger } from '@nestjs/common';
import { countSignal } from '../common/operational-metrics';
import type { outboxStatus } from '../outbox/outbox';

const snapshotIntervalMs = 5_000;
const snapshotDeadlineMs = 1_000;

export function observeQueue(
  name: 'expiry' | 'outbox',
  queue: Pick<Queue, 'getJobCounts'>,
  worker: Pick<Worker, 'on'>,
  readOutbox?: () => ReturnType<typeof outboxStatus>,
) {
  const logger = new Logger('QueueMetrics');
  worker.on('failed', () => countSignal(`queue.${name}.failed`));

  const sampleJobs = boundedSample(() =>
    queue.getJobCounts('waiting', 'active', 'delayed', 'failed'),
  );
  const sampleOutbox = readOutbox && boundedSample(readOutbox);
  let stopped = false;
  async function sample() {
    const [jobs, outbox] = await Promise.all([sampleJobs(), sampleOutbox?.()]);
    if (stopped) return;
    logger.log({
      event: 'queue_metrics',
      queue: name,
      jobs,
      ...(sampleOutbox && {
        outbox: outbox
          ? {
              ...outbox,
              oldestAgeSeconds: outbox.oldest
                ? Math.max(
                    0,
                    Math.floor((Date.now() - outbox.oldest.getTime()) / 1000),
                  )
                : null,
            }
          : null,
      }),
    });
  }

  const timer = setInterval(() => void sample(), snapshotIntervalMs).unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

function boundedSample<T>(read: () => Promise<T>) {
  let inFlight = false;
  return async (): Promise<T | null> => {
    // A timed-out driver call can still be pending. Never queue another for this source.
    if (inFlight) return null;
    inFlight = true;
    const result = Promise.resolve()
      .then(read)
      .catch(() => null)
      .finally(() => {
        inFlight = false;
      });
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        result,
        new Promise<null>((resolve) => {
          timer = setTimeout(resolve, snapshotDeadlineMs, null);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
}
