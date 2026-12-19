import Redis from 'ioredis';

export function openRedis(onError: () => void) {
  const url = process.env.REDIS_URL?.trim();
  if (!url) return undefined;
  if (!['redis:', 'rediss:'].includes(new URL(url).protocol)) {
    throw new Error('REDIS_URL must use redis:// or rediss://.');
  }

  const redis = new Redis(url, {
    connectTimeout: 500,
    commandTimeout: 150,
    socketTimeout: 500,
    enableOfflineQueue: false,
    autoResendUnfulfilledCommands: false,
    maxRetriesPerRequest: 0,
    retryStrategy: () => 2_000,
  });
  redis.on('error', onError);
  return redis;
}
