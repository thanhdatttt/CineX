import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import { openRedis } from '../common/redis';
import { countSignal } from '../common/operational-metrics';

const prefix = 'cinex:catalogue:v1';
const generationKey = `${prefix}:generation`;
const ttlMs = 30_000;

@Injectable()
export class CatalogueCache implements OnModuleDestroy {
  private readonly logger = new Logger(CatalogueCache.name);
  private readonly redis?: Redis;
  private nextWarningAt = 0;

  constructor() {
    try {
      this.redis = openRedis(() => this.warn());
    } catch {
      this.warn();
    }
  }

  onModuleDestroy() {
    this.redis?.disconnect();
  }

  // Used by HTTP handlers, where dates have the same JSON representation on hits and misses.
  async read<T extends { data: unknown }>(
    dimensions: readonly (string | number | undefined)[],
    load: () => Promise<T>,
    validUntil?: (value: T) => number,
  ): Promise<T> {
    const redis = this.redis;
    if (!redis || redis.status !== 'ready') return load();

    const deadline = Date.now() + ttlMs;
    let key: string;
    try {
      let generation = await redis.get(generationKey);
      if (generation === null) {
        const candidate = randomUUID();
        // Never reuse a generation, including after Redis evicts this key.
        if ((await redis.set(generationKey, candidate, 'NX')) !== 'OK')
          return load();
        generation = candidate;
      }
      key = `${prefix}:${generation}:${JSON.stringify(dimensions)}`;
      const cached = await redis.get(key);
      if (cached !== null) {
        try {
          const value = JSON.parse(cached) as T | null;
          if (value && typeof value === 'object' && 'data' in value) {
            if (!validUntil || validUntil(value) > Date.now()) return value;
          }
        } catch {
          // Replace an unreadable entry from PostgreSQL.
        }
      }
    } catch {
      this.warn();
      return load();
    }

    const value = await load();
    const expiresAt = Math.min(deadline, validUntil?.(value) ?? deadline);
    if (expiresAt > Date.now()) {
      try {
        // Keep the generation read before the DB query, even if a write committed meanwhile.
        await redis.set(key, JSON.stringify(value), 'PXAT', expiresAt);
      } catch {
        this.warn();
      }
    }
    return value;
  }

  async afterWrite<T>(write: Promise<T>): Promise<T> {
    const result = await write;
    if (this.redis) {
      try {
        await this.redis.del(generationKey);
      } catch {
        this.warn();
      }
    }
    return result;
  }

  private warn() {
    countSignal('redis.catalogue.error');
    const now = Date.now();
    if (now < this.nextWarningAt) return;
    this.nextWarningAt = now + ttlMs;
    this.logger.warn(
      'Catalogue cache unavailable. Falling back to PostgreSQL.',
    );
  }
}
