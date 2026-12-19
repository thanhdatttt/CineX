import { Logger } from '@nestjs/common';
import type { PaymentStartStatus } from '../generated/prisma/enums';

type Counter =
  | `reservation.${'attempt' | 'success' | 'conflict' | 'expired'}`
  | `payment.start.${PaymentStartStatus}`
  | `payment.apply.${'SUCCEEDED' | 'FAILED' | 'TIMED_OUT' | 'MANUAL_REVIEW_REQUIRED' | 'COMPENSATION_REQUIRED'}`
  | `idempotency.${'replay' | 'conflict' | 'in_progress'}`
  | 'webhook.duplicate'
  | `queue.${'expiry' | 'outbox'}.${'retry' | 'failed'}`
  | `redis.${'catalogue' | 'readiness' | 'expiry' | 'outbox'}.error`;

interface HttpTotals {
  requests: number;
  clientErrors: number;
  serverErrors: number;
  durationMs: number;
  maxDurationMs: number;
}

const logger = new Logger('OperationalMetrics');
const counts = new Map<Counter, number>();
const http = new Map<string, HttpTotals>();

export function countSignal(counter: Counter, amount = 1) {
  if (amount) counts.set(counter, (counts.get(counter) ?? 0) + amount);
}

export function observeHttp(
  method: string,
  route: string,
  status: number,
  durationMs: number,
) {
  const key = `${method} ${route}`;
  let totals = http.get(key);
  if (!totals) {
    totals = {
      requests: 0,
      clientErrors: 0,
      serverErrors: 0,
      durationMs: 0,
      maxDurationMs: 0,
    };
    http.set(key, totals);
  }
  totals.requests++;
  if (status >= 400 && status < 500) totals.clientErrors++;
  if (status >= 500) totals.serverErrors++;
  totals.durationMs += durationMs;
  totals.maxDurationMs = Math.max(totals.maxDurationMs, durationMs);
}

export function startOperationalMetrics(processRole: 'api' | 'worker') {
  const flush = () => {
    if (!counts.size && !http.size) return;
    logger.log({
      event: 'operational_metrics',
      processRole,
      counters: Object.fromEntries(counts),
      http: Object.fromEntries(http),
    });
    counts.clear();
    http.clear();
  };
  const timer = setInterval(flush, 60_000).unref();
  return () => {
    clearInterval(timer);
    flush();
  };
}
