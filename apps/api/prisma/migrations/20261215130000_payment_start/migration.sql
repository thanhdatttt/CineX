ALTER TYPE "PaymentStatus" ADD VALUE 'TIMED_OUT' BEFORE 'PENDING';

CREATE TYPE "PaymentStartStatus" AS ENUM ('PENDING', 'OUTCOME_UNKNOWN', 'SUCCEEDED', 'FAILED');

ALTER TABLE "payments"
  ALTER COLUMN "amount_minor" TYPE BIGINT,
  ADD COLUMN "reconciliation_deadline" TIMESTAMPTZ(3),
  ADD COLUMN "dispatch_started_at" TIMESTAMPTZ(3),
  ADD COLUMN "start_status" "PaymentStartStatus",
  ADD COLUMN "mock_scenario" VARCHAR(16),
  ADD COLUMN "mock_delay_ms" INTEGER,
  ADD COLUMN "mock_timeout_resolution_ms" INTEGER;
