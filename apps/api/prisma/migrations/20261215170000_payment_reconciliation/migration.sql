ALTER TYPE "BookingStatus" ADD VALUE 'PAYMENT_FAILED' BEFORE 'CONFIRMED';

CREATE TYPE "PaymentReconciliation" AS ENUM ('MANUAL_REVIEW_REQUIRED', 'COMPENSATION_REQUIRED');

ALTER TABLE "payments"
  ADD COLUMN "reconciliation" "PaymentReconciliation",
  ADD COLUMN "next_reconciliation_at" TIMESTAMPTZ(3),
  ADD COLUMN "resolved_at" TIMESTAMPTZ(3);

UPDATE "payments" SET "next_reconciliation_at" = "created_at"
WHERE "reconciliation_deadline" IS NOT NULL AND "status" IN ('PENDING', 'TIMED_OUT');

CREATE INDEX "payments_next_reconciliation_at_id_idx"
  ON "payments"("next_reconciliation_at", "id");
