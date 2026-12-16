import type { MockPaymentConfig } from '../config';
import type { Payment } from '../generated/prisma/client';
import {
  MockPaymentGateway,
  mockPaymentScenarios,
} from './mock-payment-gateway';
import type {
  GatewayPayment,
  GatewayResult,
  PaymentGateway,
} from './payment-gateway';

export const gatewayTimeoutMs = 5_000;

export function mockAttempt(payment: Payment, config: MockPaymentConfig) {
  const scenario = mockPaymentScenarios.find(
    (value) => value === payment.mockScenario,
  );
  if (payment.provider !== 'mock' || !scenario || payment.mockDelayMs === null)
    return null;
  const gateway: PaymentGateway = new MockPaymentGateway(
    {
      ...config,
      delayMs: payment.mockDelayMs,
      timeoutResolutionMs: payment.mockTimeoutResolutionMs,
    },
    scenario,
  );
  const input: GatewayPayment = {
    attemptId: payment.id,
    bookingId: payment.bookingId,
    amountMinor: payment.amountMinor,
    currency: payment.currency,
    submittedAt: payment.createdAt,
  };
  return { gateway, input };
}

export function validGatewayResult(
  payment: Payment,
  result: GatewayResult | null,
): result is GatewayResult {
  return (
    !!result &&
    result.provider === payment.provider &&
    result.providerReference === payment.providerReference &&
    result.bookingId === payment.bookingId &&
    result.amountMinor === payment.amountMinor &&
    result.currency === payment.currency
  );
}
