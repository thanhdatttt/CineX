import { loadMockPaymentConfig } from '../config';
import {
  MockPaymentGateway,
  verifyMockPaymentSignature,
} from './mock-payment-gateway';
import type { GatewayPayment, PaymentGateway } from './payment-gateway';

const webhookSecret = 'mock-payment-jest-fixture-key-with-more-than-32-bytes';
const config = { webhookSecret, delayMs: 5_000, timeoutResolutionMs: 10_000 };
const payment: GatewayPayment = {
  attemptId: 'attempt-1',
  bookingId: 'booking-1',
  amountMinor: 4_294_967_294n,
  currency: 'VND',
  submittedAt: new Date('2026-12-15T11:00:00Z'),
};
const submittedAt = payment.submittedAt.getTime();

describe('MockPaymentGateway', () => {
  it.each(['SUCCESS', 'FAILED'] as const)(
    'returns a definitive result and a signed event for %s',
    async (scenario) => {
      const mock = new MockPaymentGateway(config, scenario, () => submittedAt);
      const gateway: PaymentGateway = mock;
      const status = scenario === 'SUCCESS' ? 'SUCCEEDED' : 'FAILED';

      const result = await gateway.start(payment);
      expect(result).toEqual({
        provider: 'mock',
        providerReference: 'mock_attempt-1',
        bookingId: payment.bookingId,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        status,
      });
      await expect(
        gateway.lookup(payment, result.providerReference),
      ).resolves.toEqual(result);
      await expect(
        gateway.lookup(payment, 'mock_another-attempt'),
      ).resolves.toBeNull();

      const events = mock.events(payment);
      expect(events).toHaveLength(1);
      const [{ rawBody, signature }] = events;
      expect(
        verifyMockPaymentSignature(
          Buffer.from(rawBody),
          signature,
          webhookSecret,
        ),
      ).toBe(true);
      expect(JSON.parse(rawBody)).toEqual({
        ...result,
        providerEventId: `mock_attempt-1_${status.toLowerCase()}`,
        amountMinor: '4294967294',
        occurredAt: payment.submittedAt.toISOString(),
      });
    },
  );

  it('keeps a timeout unknown until an authoritative result is due', async () => {
    let now = submittedAt;
    const gateway = new MockPaymentGateway(config, 'TIMEOUT', () => now);
    const { providerReference, status } = await gateway.start(payment);
    expect(status).toBe('OUTCOME_UNKNOWN');
    now += config.timeoutResolutionMs - 1;
    await expect(
      gateway.lookup(payment, providerReference),
    ).resolves.toMatchObject({ status: 'OUTCOME_UNKNOWN' });
    expect(gateway.events(payment)).toEqual([]);

    now++;
    await expect(
      gateway.lookup(payment, providerReference),
    ).resolves.toMatchObject({ status: 'SUCCEEDED' });
    expect(gateway.events(payment)).toHaveLength(1);
    expect(gateway.events(payment)[0].rawBody).toContain(
      '2026-12-15T11:00:10.000Z',
    );
  });

  it('can keep a timeout unresolved past the reconciliation deadline', async () => {
    const gateway = new MockPaymentGateway(
      { ...config, timeoutResolutionMs: null },
      'TIMEOUT',
      () => submittedAt + 31 * 60_000,
    );
    const { providerReference, status } = await gateway.start(payment);
    expect(status).toBe('OUTCOME_UNKNOWN');
    await expect(
      gateway.lookup(payment, providerReference),
    ).resolves.toMatchObject({ status: 'OUTCOME_UNKNOWN' });
    expect(gateway.events(payment)).toEqual([]);
  });

  it('rebuilds the same delayed event from the original attempt after restart', async () => {
    let now = submittedAt;
    const delayedConfig = { ...config, delayMs: 6 * 60_000 };
    const gateway = new MockPaymentGateway(delayedConfig, 'DELAYED', () => now);
    const { providerReference, status } = await gateway.start(payment);
    expect(status).toBe('PENDING');

    now = submittedAt + 5 * 60_000;
    await expect(
      gateway.lookup(payment, providerReference),
    ).resolves.toMatchObject({ status: 'PENDING' });
    expect(gateway.events(payment)).toEqual([]);

    now = submittedAt + delayedConfig.delayMs;
    const restarted = new MockPaymentGateway(
      delayedConfig,
      'DELAYED',
      () => now,
    );
    await expect(
      restarted.lookup(payment, providerReference),
    ).resolves.toMatchObject({ status: 'SUCCEEDED' });
    expect(restarted.events(payment)).toHaveLength(1);
    expect(restarted.events(payment)).toEqual(gateway.events(payment));
  });

  it('repeats the same event and signature for duplicate delivery', async () => {
    const gateway = new MockPaymentGateway(
      config,
      'DUPLICATE',
      () => submittedAt,
    );
    await expect(gateway.start(payment)).resolves.toMatchObject({
      status: 'SUCCEEDED',
    });
    const events = gateway.events(payment);
    expect(events).toHaveLength(2);
    expect(events[0]).toEqual(events[1]);
    expect(
      verifyMockPaymentSignature(
        events[0].rawBody,
        events[0].signature,
        webhookSecret,
      ),
    ).toBe(true);
  });

  it('emits an invalid signature while the authoritative result remains pending', async () => {
    const gateway = new MockPaymentGateway(
      config,
      'INVALID',
      () => submittedAt,
    );
    const { providerReference, status } = await gateway.start(payment);
    expect(status).toBe('PENDING');
    const [{ rawBody, signature }] = gateway.events(payment);
    expect(signature).toMatch(/^[a-f0-9]{64}$/);
    expect(verifyMockPaymentSignature(rawBody, signature, webhookSecret)).toBe(
      false,
    );
    await expect(
      gateway.lookup(payment, providerReference),
    ).resolves.toMatchObject({ status: 'PENDING' });
  });

  it('verifies exactly the original bytes and rejects invalid signature encodings', () => {
    const gateway = new MockPaymentGateway(
      config,
      'SUCCESS',
      () => submittedAt,
    );
    const [{ rawBody, signature }] = gateway.events({
      ...payment,
      amountMinor: 0n,
    });
    expect(rawBody).toContain('"amountMinor":"0"');
    expect(verifyMockPaymentSignature(rawBody, signature, webhookSecret)).toBe(
      true,
    );
    expect(
      verifyMockPaymentSignature(rawBody + '\n', signature, webhookSecret),
    ).toBe(false);
    expect(
      verifyMockPaymentSignature(rawBody, signature, webhookSecret + 'other'),
    ).toBe(false);
    for (const invalid of [
      undefined,
      [],
      signature + '\n',
      signature.slice(2),
      'g'.repeat(64),
    ]) {
      expect(verifyMockPaymentSignature(rawBody, invalid, webhookSecret)).toBe(
        false,
      );
    }
  });
});

describe('loadMockPaymentConfig', () => {
  const env = { NODE_ENV: 'test', MOCK_PAYMENT_WEBHOOK_SECRET: webhookSecret };

  it('validates explicit dev/test mode and an independent signing key', () => {
    expect(() =>
      loadMockPaymentConfig({ ...env, NODE_ENV: 'production' }),
    ).toThrow('NODE_ENV');
    expect(() => loadMockPaymentConfig({ NODE_ENV: 'development' })).toThrow(
      'MOCK_PAYMENT_WEBHOOK_SECRET',
    );
    expect(() =>
      loadMockPaymentConfig({ ...env, JWT_SECRET: webhookSecret }),
    ).toThrow('must differ');
    expect(loadMockPaymentConfig(env)).toEqual({
      webhookSecret,
      delayMs: 5_000,
      timeoutResolutionMs: 5_000,
    });
  });

  it('loads custom delays and rejects invalid durations', () => {
    expect(
      loadMockPaymentConfig({
        ...env,
        MOCK_PAYMENT_DELAY_MS: '300000',
        MOCK_PAYMENT_TIMEOUT_RESOLUTION_MS: 'never',
      }),
    ).toMatchObject({
      delayMs: 300_000,
      timeoutResolutionMs: null,
    });
    expect(
      loadMockPaymentConfig({
        ...env,
        MOCK_PAYMENT_TIMEOUT_RESOLUTION_MS: '10',
      }).timeoutResolutionMs,
    ).toBe(10);
    expect(() =>
      loadMockPaymentConfig({ ...env, MOCK_PAYMENT_DELAY_MS: '0' }),
    ).toThrow('MOCK_PAYMENT_DELAY_MS');
    expect(() =>
      loadMockPaymentConfig({
        ...env,
        MOCK_PAYMENT_TIMEOUT_RESOLUTION_MS: '2147483648',
      }),
    ).toThrow('MOCK_PAYMENT_TIMEOUT_RESOLUTION_MS');
  });
});
