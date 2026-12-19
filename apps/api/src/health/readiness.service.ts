import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type Redis from 'ioredis';
import { countSignal } from '../common/operational-metrics';
import { openRedis } from '../common/redis';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class ReadinessService implements OnModuleDestroy {
  private readonly redisConfigured = Boolean(process.env.REDIS_URL?.trim());
  private readonly redis?: Redis;
  private databaseProbe?: Promise<boolean>;

  constructor(private readonly db: PrismaService) {
    try {
      this.redis = openRedis(() => {});
    } catch {
      // Treat a configured but unusable URL as an unavailable dependency.
    }
  }

  onModuleDestroy() {
    this.redis?.disconnect();
  }

  async check() {
    const [database, redis] = await Promise.all([
      this.checkDatabase(),
      this.checkRedis(),
    ]);
    return {
      status: !database
        ? 'unavailable'
        : redis === 'unavailable'
          ? 'degraded'
          : 'ok',
      dependencies: { postgres: database ? 'ok' : 'unavailable', redis },
    };
  }

  private async checkDatabase() {
    // Keep at most one database probe outstanding even if its driver stalls.
    this.databaseProbe ??= Promise.resolve()
      .then(() => this.db.$queryRaw`SELECT 1`)
      .then(
        () => true,
        () => false,
      )
      .finally(() => {
        this.databaseProbe = undefined;
      });
    let timeout: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        this.databaseProbe,
        new Promise<false>((resolve) => {
          timeout = setTimeout(resolve, 500, false);
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  private async checkRedis() {
    if (!this.redisConfigured) return 'disabled';
    if (this.redis?.status === 'ready') {
      try {
        if ((await this.redis.ping()) === 'PONG') return 'ok';
      } catch {
        // The bounded Redis command failed. Report status without driver details.
      }
    }
    countSignal('redis.readiness.error');
    return 'unavailable';
  }
}
