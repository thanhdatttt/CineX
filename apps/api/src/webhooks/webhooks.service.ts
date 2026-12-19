import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ApiError } from '../common/api-error';
import { countSignal } from '../common/operational-metrics';
import { mockPaymentWebhookSecret } from '../config';
import { PrismaService } from '../database/prisma.service';
import { WebhookProcessingStatus } from '../generated/prisma/enums';
import { verifyMockPaymentSignature } from '../payments/mock-payment-gateway';
import { decodeMockPaymentEvent } from '../payments/mock-payment-event';

const PROVIDER = 'mock';
type Rejection =
  | 'WEBHOOK_SIGNATURE_INVALID'
  | 'WEBHOOK_PAYLOAD_INVALID'
  | 'WEBHOOK_PAYMENT_MISMATCH';

@Injectable()
export class WebhooksService {
  constructor(private readonly db: PrismaService) {}

  async receive(rawBody: Buffer, signature: string | undefined) {
    if (!verifyMockPaymentSignature(rawBody, signature, signingSecret())) {
      await this.quarantine(rawBody, 'WEBHOOK_SIGNATURE_INVALID', false);
      throw new ApiError(
        401,
        'WEBHOOK_SIGNATURE_INVALID',
        'Webhook signature is invalid.',
      );
    }

    const event = decodeMockPaymentEvent(rawBody);
    if (!event) {
      await this.quarantine(rawBody, 'WEBHOOK_PAYLOAD_INVALID', true);
      throw new ApiError(
        400,
        'WEBHOOK_PAYLOAD_INVALID',
        'Webhook payload is invalid.',
      );
    }
    const payment = await this.db.payment.findUnique({
      where: {
        id: event.providerReference.slice(5),
        provider: PROVIDER,
        providerReference: event.providerReference,
        bookingId: event.bookingId,
        amountMinor: BigInt(event.amountMinor),
        currency: event.currency,
      },
      select: { id: true },
    });
    if (!payment) {
      await this.quarantine(rawBody, 'WEBHOOK_PAYMENT_MISMATCH', true);
      throw new ApiError(
        400,
        'WEBHOOK_PAYMENT_MISMATCH',
        'Webhook does not match a payment attempt.',
      );
    }

    const { count } = await this.db.paymentWebhook.createMany({
      skipDuplicates: true,
      data: {
        provider: PROVIDER,
        providerEventId: event.providerEventId,
        paymentId: payment.id,
        signatureValid: true,
        status: WebhookProcessingStatus.RECEIVED,
        payload: { ...event },
      },
    });
    if (!count) countSignal('webhook.duplicate');
    return { received: true };
  }

  private async quarantine(
    rawBody: Buffer,
    reason: Rejection,
    signatureValid: boolean,
  ) {
    // Only a signed and matched event may occupy a provider event ID.
    const bodySha256 = createHash('sha256').update(rawBody).digest('hex');
    await this.db.paymentWebhook.createMany({
      skipDuplicates: true,
      data: {
        provider: PROVIDER,
        quarantineKey: `${reason}:${bodySha256}`,
        signatureValid,
        status: WebhookProcessingStatus.REJECTED,
        payload: { reason, bodySha256 },
      },
    });
  }
}

function signingSecret() {
  try {
    return mockPaymentWebhookSecret();
  } catch {
    throw new ApiError(
      503,
      'PAYMENT_GATEWAY_UNAVAILABLE',
      'Payment gateway is unavailable.',
    );
  }
}
