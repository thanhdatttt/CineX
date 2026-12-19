import {
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import { idempotencyRetentionMinutes } from '../config';
import { ApiError } from './api-error';
import { countSignal } from './operational-metrics';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { IdempotencyStatus } from '../generated/prisma/enums';

const retentionMilliseconds = idempotencyRetentionMinutes * 60_000;

type Failure = { status: number; code: string; message: string };

export async function runIdempotently<Result extends Prisma.InputJsonObject>(
  db: PrismaService,
  scope: { principal: string; operation: string; key: string },
  requestHash: string,
  run: (tx: Prisma.TransactionClient) => Promise<Result>,
  replayableFailures: Readonly<Record<string, number>> = {},
): Promise<Result> {
  const outcome = await runIdempotentTransaction(db, async (tx) => {
    // Serialize a key before checking the durable record or locking inventory.
    const lockKey = JSON.stringify([
      'idempotency',
      scope.principal,
      scope.operation,
      scope.key,
    ]);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`;
    const [clock] = await tx.$queryRaw<{ now: Date }[]>`
      SELECT clock_timestamp() AS now
    `;
    const where = { principal_operation_key: scope };
    const existing = await tx.idempotencyKey.findUnique({ where });
    if (
      existing &&
      (existing.expiresAt === null || existing.expiresAt > clock.now)
    ) {
      if (existing.requestHash !== requestHash) {
        countSignal('idempotency.conflict');
        throw new ApiError(
          409,
          'IDEMPOTENCY_KEY_REUSED',
          'This key was used for a different request.',
        );
      }
      if (existing.status === IdempotencyStatus.PROCESSING) {
        countSignal('idempotency.in_progress');
        throw new ApiError(
          409,
          'IDEMPOTENCY_IN_PROGRESS',
          'This request is still in progress.',
        );
      }
      if (existing.status === IdempotencyStatus.FAILED) {
        const failure = existing.response as Failure;
        if (replayableFailures[failure.code] === failure.status) {
          countSignal('idempotency.replay');
          return { error: failure };
        }
        // Older versions also stored transient errors. Retry the same request.
      } else {
        countSignal('idempotency.replay');
        return { data: existing.response as Result };
      }
    }

    if (existing) await tx.idempotencyKey.delete({ where });
    await tx.idempotencyKey.create({
      data: {
        ...scope,
        userId: scope.principal,
        requestHash,
        expiresAt: new Date(clock.now.getTime() + retentionMilliseconds),
      },
    });
    // Keep a deterministic error for replay while rolling back its domain work.
    await tx.$executeRaw`SAVEPOINT idempotent_operation`;
    let data: Result;
    try {
      data = await run(tx);
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        replayableFailures[error.code] !== error.getStatus()
      )
        throw error;
      await tx.$executeRaw`ROLLBACK TO SAVEPOINT idempotent_operation`;
      const failure: Failure = {
        status: error.getStatus(),
        code: error.code,
        message: error.publicMessage,
      };
      await tx.idempotencyKey.update({
        where,
        data: { status: IdempotencyStatus.FAILED, response: failure },
      });
      return { error: failure };
    }
    await tx.idempotencyKey.update({
      where,
      data: { status: IdempotencyStatus.COMPLETED, response: data },
    });
    return { data };
  });

  if (outcome.error) {
    throw new ApiError(
      outcome.error.status,
      outcome.error.code,
      outcome.error.message,
    );
  }
  return outcome.data;
}

async function runIdempotentTransaction<T>(
  db: PrismaService,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let started = false;
    try {
      return await db.$transaction(
        (tx) => {
          started = true;
          return run(tx);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 10_000,
        },
      );
    } catch (error) {
      // P2028 can also mean an active transaction expired. Retry only before domain work starts.
      if (
        started ||
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2028'
      ) {
        throw error;
      }
    }
  }

  throw new ServiceUnavailableException();
}

export function readIdempotencyKey(request: Request) {
  const values = request.headersDistinct['idempotency-key'];
  const key = values?.[0];
  if (
    values?.length !== 1 ||
    !key ||
    !/^[\x21-\x7e]{1,255}$/.test(key) ||
    key.includes(',')
  ) {
    throw new BadRequestException();
  }
  return key;
}
