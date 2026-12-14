import { loadConfig } from './config';

describe('loadConfig', () => {
  const databaseUrl =
    'postgresql://user:password@ep-example.neon.tech/cinex_dev?sslmode=require';
  const jwtSecret = 'this-is-a-test-secret-with-at-least-32-bytes';

  it('requires a valid PostgreSQL URL and gives safe defaults', () => {
    expect(() => loadConfig({})).toThrow('DATABASE_URL is required');
    expect(
      loadConfig({ DATABASE_URL: databaseUrl, JWT_SECRET: jwtSecret }),
    ).toEqual({
      databaseUrl,
      port: 3000,
      showtimeTurnoverMinutes: 15,
      reservationHoldMinutes: 5,
      paymentReconciliationTimeoutMinutes: 30,
      jwtSecret,
      jwtAccessTokenTtlSeconds: 600,
      jwtRefreshTokenTtlDays: 7,
    });
  });

  it('rejects unsafe URL schemes and invalid numeric settings', () => {
    expect(() =>
      loadConfig({
        DATABASE_URL: 'https://example.com',
        JWT_SECRET: jwtSecret,
      }),
    ).toThrow('postgres://');
    expect(() =>
      loadConfig({
        DATABASE_URL: databaseUrl,
        JWT_SECRET: jwtSecret,
        PORT: '0',
      }),
    ).toThrow('PORT must be a positive integer');
  });

  it('requires automatic reconciliation to finish within the replay window', () => {
    const config = (minutes: string) =>
      loadConfig({
        DATABASE_URL: databaseUrl,
        JWT_SECRET: jwtSecret,
        PAYMENT_RECONCILIATION_TIMEOUT_MINUTES: minutes,
      });
    expect(config('1').paymentReconciliationTimeoutMinutes).toBe(1);
    expect(config('10079').paymentReconciliationTimeoutMinutes).toBe(10079);
    for (const invalid of ['0', '-1', '1.5', '10080', '11520']) {
      expect(() => config(invalid)).toThrow(
        'PAYMENT_RECONCILIATION_TIMEOUT_MINUTES',
      );
    }
  });

  it('validates the configurable turnover interval', () => {
    const base = { DATABASE_URL: databaseUrl, JWT_SECRET: jwtSecret };
    expect(
      loadConfig({ ...base, SHOWTIME_TURNOVER_MINUTES: '0' })
        .showtimeTurnoverMinutes,
    ).toBe(0);
    expect(
      loadConfig({ ...base, SHOWTIME_TURNOVER_MINUTES: '30' })
        .showtimeTurnoverMinutes,
    ).toBe(30);
    expect(() =>
      loadConfig({ ...base, SHOWTIME_TURNOVER_MINUTES: '-1' }),
    ).toThrow('SHOWTIME_TURNOVER_MINUTES');
    expect(() =>
      loadConfig({ ...base, SHOWTIME_TURNOVER_MINUTES: '1441' }),
    ).toThrow('SHOWTIME_TURNOVER_MINUTES');
  });

  it('requires a strong JWT secret and bounds access token lifetime', () => {
    expect(() => loadConfig({ DATABASE_URL: databaseUrl })).toThrow(
      'JWT_SECRET',
    );
    expect(() =>
      loadConfig({
        DATABASE_URL: databaseUrl,
        JWT_SECRET: 'replace-with-a-real-random-secret-of-32-bytes',
      }),
    ).toThrow('JWT_SECRET');
    expect(() =>
      loadConfig({
        DATABASE_URL: databaseUrl,
        JWT_SECRET: jwtSecret,
        JWT_ACCESS_TOKEN_TTL_SECONDS: '86401',
      }),
    ).toThrow('must not exceed 86400');
    expect(() =>
      loadConfig({
        DATABASE_URL: databaseUrl,
        JWT_SECRET: jwtSecret,
        JWT_REFRESH_TOKEN_TTL_DAYS: '91',
      }),
    ).toThrow('must not exceed 90');
  });
});
