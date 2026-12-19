import { Logger } from '@nestjs/common';
import type { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { observeHttp } from './operational-metrics';

const logger = new Logger('HttpRequest');
const methods = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
]);

export function requestLog(req: Request, res: Response, next: NextFunction) {
  const requestId = randomUUID();
  const start = performance.now();
  res.setHeader('X-Request-Id', requestId);
  res.once('finish', () => {
    // Express exposes the matched route template. Never log the client's URL.
    const matchedRoute = req.route as { path?: unknown } | undefined;
    const path = matchedRoute?.path;
    const route = typeof path === 'string' ? path : 'unmatched';
    const method = methods.has(req.method) ? req.method : 'OTHER';
    const status = res.statusCode;
    const durationMs = Math.round(performance.now() - start);
    observeHttp(method, route, status, durationMs);
    logger.log({
      event: 'http_request',
      requestId,
      method,
      route,
      status,
      durationMs,
    });
  });
  next();
}
