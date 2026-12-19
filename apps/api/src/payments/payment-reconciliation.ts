import { loadMockPaymentConfig } from '../config';
import { countSignal } from '../common/operational-metrics';
import type { PrismaService } from '../database/prisma.service';
import type { Payment, Prisma } from '../generated/prisma/client';
import {
  PaymentReconciliation,
  PaymentStartStatus,
  PaymentStatus,
  WebhookProcessingStatus,
} from '../generated/prisma/enums';
import {
  gatewayTimeoutMs,
  mockAttempt,
  validGatewayResult,
} from './mock-payment-attempt';
import { parseMockPaymentEvent } from './mock-payment-event';
import {
  applyPaymentResult,
  lockPaymentForApplication,
} from './payment-application';
import type { GatewayResult } from './payment-gateway';

const scanIntervalMs = 5_000;

export async function reconcilePaymentBatch(db: PrismaService) {
  const receipts = await db.paymentWebhook.findMany({
    where: { status: WebhookProcessingStatus.RECEIVED },
    select: { id: true, paymentId: true },
    orderBy: [{ receivedAt: 'asc' }, { id: 'asc' }],
    take: 100,
  });
  for (const receipt of receipts)
    await applyReceipt(db, receipt.id, receipt.paymentId);

  const now = await databaseClock(db);
  const attempts = await db.payment.findMany({
    where: { nextReconciliationAt: { lte: now } },
    orderBy: [{ nextReconciliationAt: 'asc' }, { id: 'asc' }],
    take: 100,
  });
  for (const attempt of attempts) {
    // Provider calls stay outside the application transaction and its locks.
    const lookup = await lookupMock(attempt, now);
    await reconcileAttempt(db, attempt.id, lookup);
  }
}

async function applyReceipt(
  db: PrismaService,
  receiptId: string,
  paymentId: string | null,
) {
  const applied = await db.$transaction(async (tx) => {
    const payment = paymentId
      ? await lockPaymentForApplication(tx, paymentId)
      : null;
    const receipt = await tx.paymentWebhook.findUniqueOrThrow({
      where: { id: receiptId },
    });
    if (receipt.status !== WebhookProcessingStatus.RECEIVED) return;

    const now = await databaseClock(tx);
    const event = parseMockPaymentEvent(receipt.payload);
    const matches =
      payment &&
      event &&
      receipt.signatureValid &&
      receipt.provider === event.provider &&
      receipt.providerEventId === event.providerEventId &&
      receipt.paymentId === payment.id &&
      validGatewayResult(payment, {
        ...event,
        amountMinor: BigInt(event.amountMinor),
      });
    const result = matches
      ? await applyPaymentResult(tx, payment, event.status, now)
      : undefined;

    await tx.paymentWebhook.updateMany({
      where: { id: receiptId, status: WebhookProcessingStatus.RECEIVED },
      data: {
        status: matches
          ? WebhookProcessingStatus.PROCESSED
          : WebhookProcessingStatus.REJECTED,
        processedAt: now,
      },
    });
    return result;
  });
  if (applied) countSignal(`payment.apply.${applied}`);
}

async function lookupMock(
  payment: Payment,
  now: Date,
): Promise<GatewayResult | null> {
  if (
    !payment.dispatchStartedAt ||
    !payment.providerReference ||
    payment.provider !== 'mock'
  )
    return null;
  // Leave time for an in-flight start to return before reconciling it.
  if (
    !payment.startStatus &&
    payment.dispatchStartedAt.getTime() + gatewayTimeoutMs > now.getTime()
  )
    return null;

  try {
    const attempt = mockAttempt(payment, loadMockPaymentConfig());
    return attempt
      ? await attempt.gateway.lookup(attempt.input, payment.providerReference)
      : null;
  } catch {
    return null;
  }
}

async function reconcileAttempt(
  db: PrismaService,
  paymentId: string,
  outcome: GatewayResult | null,
) {
  let timedOut = false;
  const applied = await db.$transaction(async (tx) => {
    const payment = await lockPaymentForApplication(tx, paymentId);
    if (!payment?.nextReconciliationAt) return;
    const now = await databaseClock(tx);
    if (payment.nextReconciliationAt > now) return;
    if (
      payment.provider === 'internal' &&
      payment.amountMinor === 0n &&
      payment.providerReference === `internal_${payment.id}` &&
      payment.startStatus === PaymentStartStatus.SUCCEEDED
    ) {
      return applyPaymentResult(tx, payment, 'SUCCEEDED', now);
    }

    const status = validGatewayResult(payment, outcome)
      ? outcome.status
      : undefined;
    if (status === 'SUCCEEDED' || status === 'FAILED') {
      return applyPaymentResult(tx, payment, status, now);
    }

    const deadlineReached =
      payment.reconciliationDeadline !== null &&
      payment.reconciliationDeadline <= now;
    const interruptedDispatch =
      payment.dispatchStartedAt !== null &&
      payment.dispatchStartedAt.getTime() + gatewayTimeoutMs <= now.getTime() &&
      !payment.startStatus;
    const nextStatus =
      deadlineReached || interruptedDispatch || status === 'OUTCOME_UNKNOWN'
        ? PaymentStatus.TIMED_OUT
        : payment.status;
    timedOut =
      nextStatus === PaymentStatus.TIMED_OUT && payment.status !== nextStatus;
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        nextReconciliationAt: new Date(now.getTime() + scanIntervalMs),
        status: nextStatus,
        reconciliation: deadlineReached
          ? PaymentReconciliation.MANUAL_REVIEW_REQUIRED
          : payment.reconciliation,
      },
    });
    if (
      deadlineReached &&
      payment.reconciliation !== PaymentReconciliation.MANUAL_REVIEW_REQUIRED
    ) {
      return 'MANUAL_REVIEW_REQUIRED';
    }
  });
  if (timedOut) countSignal('payment.apply.TIMED_OUT');
  if (applied) countSignal(`payment.apply.${applied}`);
}

async function databaseClock(db: Pick<Prisma.TransactionClient, '$queryRaw'>) {
  const [clock] = await db.$queryRaw<
    { now: Date }[]
  >`SELECT clock_timestamp() AS now`;
  return clock.now;
}
