import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import type Redis from 'ioredis';
import ipaddr from 'ipaddr.js';
import { createHmac, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { AUTH_SETTINGS } from '../auth/auth.settings';
import type { AuthSettings } from '../auth/auth.settings';
import { openRedis } from '../common/redis';
import { loadRateLimits } from './rate-limit.config';
import type { RateLimitPolicy } from './rate-limit.config';
import { consumeQuota, recordLogin } from './rate-limit.scripts';

type Decision = 'allowed' | 'blocked' | 'redis_error';
const prefix = 'cinex:ratelimit:v1';

@Injectable()
export class RateLimitService implements OnModuleDestroy {
  private readonly config = loadRateLimits();
  private readonly logger = new Logger(RateLimitService.name);
  private readonly redis?: Redis;
  private readonly decisions = new Map<string, number>();
  private readonly metricsTimer = setInterval(
    () => this.flushMetrics(),
    60_000,
  ).unref();

  constructor(@Inject(AUTH_SETTINGS) private readonly auth: AuthSettings) {
    try {
      this.redis = openRedis(() => {});
    } catch {
      this.logger.warn('Rate limiter could not configure Redis.');
    }
  }

  onModuleDestroy() {
    clearInterval(this.metricsTimer);
    this.flushMetrics();
    this.redis?.disconnect();
  }

  async consume(
    policy: RateLimitPolicy,
    request: Request,
  ): Promise<number | 'unavailable'> {
    try {
      if (!this.redis || this.redis.status !== 'ready') throw new Error();
      const ip = clientIp(request);
      const user = request.user?.id ?? '';
      const { quotas } = this.config;
      const buckets =
        policy === 'RESERVATION'
          ? [
              {
                key: this.key('RESERVATION_USER', [user]),
                windows: quotas.RESERVATION_USER,
              },
              {
                key: this.key('RESERVATION_IP', [ip]),
                windows: quotas.RESERVATION_IP,
              },
            ]
          : [
              {
                key: this.key(policy, this.identity(policy, request, ip)),
                windows: quotas[policy],
              },
            ];

      const keys: string[] = [];
      const rules: number[] = [];
      for (const { key, windows } of buckets) {
        for (const [index, { limit, windowMs }] of windows.entries()) {
          keys.push(`${key}:${index}:${windowMs}`);
          rules.push(limit, windowMs);
        }
      }
      if (policy === 'LOGIN') keys.push(`${buckets[0].key}:cooldown`);

      const wait = await this.redis.eval(
        consumeQuota,
        keys.length,
        ...keys,
        randomUUID(),
        ...rules,
      );
      if (typeof wait !== 'number' || !Number.isSafeInteger(wait) || wait < 0)
        throw new Error();
      this.count(policy, wait ? 'blocked' : 'allowed');
      return Math.ceil(wait / 1000);
    } catch {
      this.count(policy, 'redis_error');
      return 'unavailable';
    }
  }

  async recordLoginResult(request: Request, success: boolean) {
    try {
      if (!this.redis || this.redis.status !== 'ready') throw new Error();
      const key = this.key(
        'LOGIN',
        this.identity('LOGIN', request, clientIp(request)),
      );
      const { failures, durationsMs } = this.config;
      await this.redis.eval(
        recordLogin,
        2,
        `${key}:failures`,
        `${key}:cooldown`,
        success ? 'success' : 'failure',
        randomUUID(),
        failures.limit,
        failures.windowMs,
        ...durationsMs,
      );
    } catch {
      // The login already completed. Report tracking failures without changing its result.
      this.count('LOGIN', 'redis_error');
    }
  }

  private identity(
    policy: RateLimitPolicy,
    request: Request,
    ip: string,
  ): string[] {
    const user = request.user?.id ?? '';
    switch (policy) {
      case 'LOGIN': {
        const { email } = (request.body ?? {}) as { email?: unknown };
        const normalized =
          typeof email === 'string' ? email.trim().toLowerCase() : '';
        return [ip, normalized.length <= 320 ? normalized : ''];
      }
      case 'PAYMENT':
      case 'CANCELLATION': {
        const id = request.params.id;
        return [
          user,
          typeof id === 'string' && isUUID(id) ? id.toLowerCase() : '',
        ];
      }
      case 'BOOKING':
      case 'RELEASE':
        return [user];
      case 'TICKET':
        return [user, ip];
      case 'WEBHOOK':
        return ['mock', ip];
      default:
        return [ip];
    }
  }

  private key(policy: string, identity: string[]) {
    const digest = createHmac('sha256', this.auth.jwtSecret.trim())
      .update(JSON.stringify([prefix, policy, ...identity]))
      .digest('hex');
    return `${prefix}:${policy.toLowerCase()}:${digest}`;
  }

  private count(policy: RateLimitPolicy, decision: Decision) {
    const key = `${policy.toLowerCase()}:${decision}`;
    this.decisions.set(key, (this.decisions.get(key) ?? 0) + 1);
  }

  private flushMetrics() {
    if (!this.decisions.size) return;
    this.logger.log({
      event: 'rate_limit_decisions',
      counts: Object.fromEntries(this.decisions),
    });
    this.decisions.clear();
  }
}

function clientIp(request: Request) {
  const ip = request.ip;
  if (ip && isIP(ip)) return ipaddr.process(ip.split('%')[0]).toString();
  const peer = request.socket.remoteAddress;
  return peer && isIP(peer)
    ? ipaddr.process(peer.split('%')[0]).toString()
    : 'unknown';
}
