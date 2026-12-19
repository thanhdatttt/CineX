import { Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { observeQueue } from './queue-metrics';
import type { outboxStatus } from '../outbox/outbox';

describe('queue metrics', () => {
  it('keeps reporting fresh outbox data during a Redis stall and resumes queue counts', async () => {
    const oldest = new Date('2026-12-19T00:00:00Z');
    jest.useFakeTimers({ now: oldest });
    const log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => {});
    const jobCounts = { waiting: 1, active: 0, delayed: 0, failed: 0 };
    let resumeRedis: (counts: typeof jobCounts) => void = () => {};
    const stalled = new Promise<typeof jobCounts>((resolve) => {
      resumeRedis = resolve;
    });
    const getJobCounts = jest
      .fn<
        ReturnType<Queue['getJobCounts']>,
        Parameters<Queue['getJobCounts']>
      >()
      .mockReturnValueOnce(stalled)
      .mockResolvedValue(jobCounts);
    const readOutbox = jest
      .fn<ReturnType<typeof outboxStatus>, []>()
      .mockResolvedValueOnce({ unpublished: 2, retrying: 0, failed: 0, oldest })
      .mockResolvedValueOnce({ unpublished: 3, retrying: 1, failed: 0, oldest })
      .mockResolvedValue({
        unpublished: 0,
        retrying: 0,
        failed: 0,
        oldest: null,
      });
    const stop = observeQueue(
      'outbox',
      { getJobCounts },
      { on: jest.fn() },
      readOutbox,
    );

    try {
      await jest.advanceTimersByTimeAsync(6_000);
      expect(log).toHaveBeenNthCalledWith(1, {
        event: 'queue_metrics',
        queue: 'outbox',
        jobs: null,
        outbox: {
          unpublished: 2,
          retrying: 0,
          failed: 0,
          oldest,
          oldestAgeSeconds: 6,
        },
      });
      await jest.advanceTimersByTimeAsync(4_000);
      expect(log).toHaveBeenNthCalledWith(2, {
        event: 'queue_metrics',
        queue: 'outbox',
        jobs: null,
        outbox: {
          unpublished: 3,
          retrying: 1,
          failed: 0,
          oldest,
          oldestAgeSeconds: 10,
        },
      });
      expect(getJobCounts).toHaveBeenCalledTimes(1);
      resumeRedis(jobCounts);
      await jest.advanceTimersByTimeAsync(5_000);
      expect(log).toHaveBeenNthCalledWith(3, {
        event: 'queue_metrics',
        queue: 'outbox',
        jobs: jobCounts,
        outbox: {
          unpublished: 0,
          retrying: 0,
          failed: 0,
          oldest: null,
          oldestAgeSeconds: null,
        },
      });
      expect(getJobCounts).toHaveBeenCalledTimes(2);
    } finally {
      stop();
      log.mockRestore();
      jest.useRealTimers();
    }
  });
});
