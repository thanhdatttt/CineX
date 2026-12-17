import { Logger, NotFoundException } from '@nestjs/common';
import Redis from 'ioredis';
import { CatalogueCache } from './catalogue-cache.service';

jest.mock('ioredis', () => ({ __esModule: true, default: jest.fn() }));

describe('CatalogueCache', () => {
  const entries = new Map<string, string>();
  const redis = {
    status: 'ready',
    on: jest.fn(),
    disconnect: jest.fn(),
    get: jest.fn((key: string) => Promise.resolve(entries.get(key) ?? null)),
    set: jest.fn((key: string, value: string, mode: string) => {
      if (mode === 'NX' && entries.has(key)) return Promise.resolve(null);
      entries.set(key, value);
      return Promise.resolve('OK');
    }),
    del: jest.fn((key: string) => Promise.resolve(Number(entries.delete(key)))),
  };
  const key = ['movies', 'nowShowing', 1, 20] as const;
  let cache: CatalogueCache;

  beforeEach(() => {
    entries.clear();
    jest.clearAllMocks();
    jest.replaceProperty(process, 'env', {
      ...process.env,
      REDIS_URL: 'redis://cache.example.invalid:6379',
    });
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    jest.mocked(Redis).mockImplementation(() => redis as unknown as Redis);
    cache = new CatalogueCache();
  });

  afterEach(() => jest.restoreAllMocks());

  it('reuses JSON for the same query and isolates pagination and filters', async () => {
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now);
    const load = jest.fn().mockResolvedValue({ data: ['movie'] });
    await expect(cache.read(key, load)).resolves.toEqual({ data: ['movie'] });
    expect(redis.set).toHaveBeenLastCalledWith(
      expect.stringContaining(JSON.stringify(key)),
      JSON.stringify({ data: ['movie'] }),
      'PXAT',
      now + 30_000,
    );
    await expect(cache.read(key, load)).resolves.toEqual({ data: ['movie'] });
    expect(load).toHaveBeenCalledTimes(1);
    await cache.read(['movies', 'nowShowing', 2, 20], load);
    await cache.read(['movies', 'comingSoon', 1, 20], load);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('invalidates after a successful write across API instances', async () => {
    const otherApi = new CatalogueCache();
    const load = jest.fn().mockResolvedValue({ data: ['movie'] });
    await otherApi.read(key, load);
    const rejected = new Error('Transaction rejected');
    await expect(cache.afterWrite(Promise.reject(rejected))).rejects.toBe(
      rejected,
    );
    expect(redis.del).not.toHaveBeenCalled();
    await cache.afterWrite(Promise.resolve({ data: [] }));
    load.mockResolvedValue({ data: [] });
    await expect(otherApi.read(key, load)).resolves.toEqual({ data: [] });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('cannot refill the new generation with a read started before invalidation', async () => {
    let finish!: (value: { data: string[] }) => void;
    let started!: () => void;
    const loading = new Promise<void>((resolve) => {
      started = resolve;
    });
    const old = cache.read(key, () => {
      started();
      return new Promise<{ data: string[] }>((resolve) => {
        finish = resolve;
      });
    });
    await loading;
    await cache.afterWrite(Promise.resolve());
    finish({ data: ['old'] });
    await old;
    await expect(
      cache.read(key, () => Promise.resolve({ data: ['new'] })),
    ).resolves.toEqual({ data: ['new'] });
  });

  it('reads PostgreSQL when disabled or a Redis read or write fails', async () => {
    const load = jest.fn().mockResolvedValue({ data: ['movie'] });
    delete process.env.REDIS_URL;
    await expect(new CatalogueCache().read(key, load)).resolves.toEqual({
      data: ['movie'],
    });
    expect(redis.get).not.toHaveBeenCalled();

    const down = new Error('Redis command timed out');
    redis.get.mockRejectedValueOnce(down);
    await expect(cache.read(key, load)).resolves.toEqual({ data: ['movie'] });

    await cache.read(key, load);
    redis.set.mockRejectedValueOnce(down);
    await expect(cache.read(['cinema', 'cinema-id'], load)).resolves.toEqual({
      data: ['movie'],
    });
    redis.del.mockRejectedValueOnce(down);
    await expect(cache.afterWrite(Promise.resolve('committed'))).resolves.toBe(
      'committed',
    );
  });

  it('limits cache lifetime at showtime start and does not cache a 404', async () => {
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    const start = now + 1_000;
    const showtime = ['showtime', 'showtime-id'];
    const load = jest.fn().mockResolvedValueOnce({ data: { start } });
    load.mockRejectedValue(new NotFoundException());
    const read = () =>
      cache.read<{ data: { start: number } }>(
        showtime,
        load,
        ({ data }) => data.start,
      );

    await read();
    expect(redis.set).toHaveBeenLastCalledWith(
      expect.stringContaining('showtime-id'),
      JSON.stringify({ data: { start } }),
      'PXAT',
      start,
    );
    clock.mockReturnValue(start);
    await expect(read()).rejects.toBeInstanceOf(NotFoundException);
    await expect(read()).rejects.toBeInstanceOf(NotFoundException);
    expect(load).toHaveBeenCalledTimes(3);
    expect(redis.set).toHaveBeenCalledTimes(2);
  });
});
