ALTER TABLE "payment_webhooks"
  ALTER COLUMN "provider_event_id" DROP NOT NULL,
  ADD COLUMN "quarantine_key" VARCHAR(100),
  ADD CONSTRAINT "payment_webhooks_receipt_identity_check"
    CHECK (
      ("provider_event_id" IS NOT NULL AND "quarantine_key" IS NULL)
      OR ("provider_event_id" IS NULL AND "quarantine_key" IS NOT NULL
          AND "status" = 'REJECTED' AND "payment_id" IS NULL)
    );

CREATE UNIQUE INDEX "payment_webhooks_quarantine_key_key"
  ON "payment_webhooks"("quarantine_key");
