import type { RateLimitService } from '../src/rate-limit/rate-limit.service';

// Domain suites test transaction behavior independently of HTTP quotas.
export const allowRequests: Pick<
  RateLimitService,
  'consume' | 'recordLoginResult'
> = {
  consume: () => Promise.resolve(0),
  recordLoginResult: () => Promise.resolve(),
};
