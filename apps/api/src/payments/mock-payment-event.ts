import { isUUID } from 'class-validator';

interface MockPaymentEvent {
  provider: 'mock';
  providerEventId: string;
  providerReference: string;
  bookingId: string;
  amountMinor: string;
  currency: string;
  status: 'SUCCEEDED' | 'FAILED';
  occurredAt: string;
}

export function decodeMockPaymentEvent(
  rawBody: Buffer,
): MockPaymentEvent | null {
  let payload: unknown;
  try {
    payload = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(rawBody),
    );
  } catch {
    return null;
  }
  return parseMockPaymentEvent(payload);
}

export function parseMockPaymentEvent(
  payload: unknown,
): MockPaymentEvent | null {
  if (
    !payload ||
    typeof payload !== 'object' ||
    Array.isArray(payload) ||
    Object.keys(payload).length !== 8
  )
    return null;

  const {
    provider,
    providerEventId,
    providerReference,
    bookingId,
    amountMinor,
    currency,
    status,
    occurredAt,
  } = payload as Record<string, unknown>;

  if (
    provider !== 'mock' ||
    typeof providerEventId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,255}$/.test(providerEventId) ||
    typeof providerReference !== 'string' ||
    !providerReference.startsWith('mock_') ||
    !isUUID(providerReference.slice(5)) ||
    typeof bookingId !== 'string' ||
    !isUUID(bookingId) ||
    typeof amountMinor !== 'string' ||
    !/^(0|[1-9][0-9]{0,18})$/.test(amountMinor) ||
    BigInt(amountMinor) > 9_223_372_036_854_775_807n ||
    typeof currency !== 'string' ||
    !/^[A-Z]{3}$/.test(currency) ||
    (status !== 'SUCCEEDED' && status !== 'FAILED') ||
    typeof occurredAt !== 'string' ||
    !canonicalTimestamp(occurredAt)
  )
    return null;

  return {
    provider,
    providerEventId,
    providerReference,
    bookingId,
    amountMinor,
    currency,
    status,
    occurredAt,
  };
}

function canonicalTimestamp(value: string) {
  const instant = new Date(value);
  return Number.isFinite(instant.getTime()) && instant.toISOString() === value;
}
