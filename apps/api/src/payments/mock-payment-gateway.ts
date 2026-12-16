import { createHmac, timingSafeEqual } from 'node:crypto';
import type { MockPaymentConfig } from '../config';
import type {
  GatewayPayment,
  GatewayResult,
  PaymentGateway,
} from './payment-gateway';

export const mockPaymentScenarios = [
  'SUCCESS',
  'FAILED',
  'TIMEOUT',
  'DELAYED',
  'DUPLICATE',
  'INVALID',
] as const;

export type MockPaymentScenario = (typeof mockPaymentScenarios)[number];

const initialStatus = {
  SUCCESS: 'SUCCEEDED',
  FAILED: 'FAILED',
  TIMEOUT: 'OUTCOME_UNKNOWN',
  DELAYED: 'PENDING',
  DUPLICATE: 'SUCCEEDED',
  INVALID: 'PENDING',
} satisfies Record<MockPaymentScenario, GatewayResult['status']>;

interface SignedMockPaymentEvent {
  rawBody: string;
  signature: string;
}

export class MockPaymentGateway implements PaymentGateway {
  constructor(
    private readonly config: MockPaymentConfig,
    private readonly scenario: MockPaymentScenario = 'SUCCESS',
    private readonly now: () => number = Date.now,
  ) {}

  start(payment: GatewayPayment): Promise<GatewayResult> {
    return Promise.resolve(this.result(payment, initialStatus[this.scenario]));
  }

  lookup(
    payment: GatewayPayment,
    providerReference: string,
  ): Promise<GatewayResult | null> {
    if (providerReference !== mockPaymentReference(payment.attemptId))
      return Promise.resolve(null);

    const dueAt = this.dueAt(payment);
    if (dueAt === null || this.now() < dueAt || this.scenario === 'INVALID') {
      const pending =
        this.scenario === 'TIMEOUT' ? 'OUTCOME_UNKNOWN' : 'PENDING';
      return Promise.resolve(this.result(payment, pending));
    }
    return Promise.resolve(
      this.result(payment, this.scenario === 'FAILED' ? 'FAILED' : 'SUCCEEDED'),
    );
  }

  events(payment: GatewayPayment): SignedMockPaymentEvent[] {
    const dueAt = this.dueAt(payment);
    if (dueAt === null || this.now() < dueAt) return [];

    const status = this.scenario === 'FAILED' ? 'FAILED' : 'SUCCEEDED';
    const result = this.result(payment, status);
    const rawBody = JSON.stringify({
      ...result,
      providerEventId: `${result.providerReference}_${status.toLowerCase()}`,
      amountMinor: result.amountMinor.toString(),
      occurredAt: new Date(dueAt).toISOString(),
    });
    const signedBody = this.scenario === 'INVALID' ? rawBody + '\n' : rawBody;
    const signature = signatureDigest(
      signedBody,
      this.config.webhookSecret,
    ).toString('hex');
    const event = { rawBody, signature };
    return this.scenario === 'DUPLICATE' ? [event, { ...event }] : [event];
  }

  private dueAt({ submittedAt }: GatewayPayment) {
    const delay =
      this.scenario === 'TIMEOUT'
        ? this.config.timeoutResolutionMs
        : this.scenario === 'DELAYED'
          ? this.config.delayMs
          : 0;
    return delay === null ? null : submittedAt.getTime() + delay;
  }

  private result(
    payment: GatewayPayment,
    status: GatewayResult['status'],
  ): GatewayResult {
    return {
      provider: 'mock',
      providerReference: mockPaymentReference(payment.attemptId),
      bookingId: payment.bookingId,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      status,
    };
  }
}

export function verifyMockPaymentSignature(
  rawBody: Buffer | string,
  signature: unknown,
  secret: string,
): boolean {
  if (
    typeof signature !== 'string' ||
    signature.length !== 64 ||
    !/^[a-f0-9]{64}$/i.test(signature)
  )
    return false;
  const expected = signatureDigest(rawBody, secret);
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

export function mockPaymentReference(attemptId: string) {
  return `mock_${attemptId}`;
}

function signatureDigest(rawBody: Buffer | string, secret: string) {
  return createHmac('sha256', secret).update(rawBody).digest();
}
