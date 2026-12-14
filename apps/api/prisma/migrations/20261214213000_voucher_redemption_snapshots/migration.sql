BEGIN;

UPDATE "vouchers" SET "code" = upper(lower(regexp_replace("code", '^[[:space:]]+|[[:space:]]+$', '', 'g')))
WHERE "code" <> upper(lower(regexp_replace("code", '^[[:space:]]+|[[:space:]]+$', '', 'g')));

ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_code_normalized_check"
  CHECK ("code" <> ''
    AND "code" = upper(lower(regexp_replace("code", '^[[:space:]]+|[[:space:]]+$', '', 'g'))));

ALTER TABLE "voucher_redemptions"
  ALTER COLUMN "amount_minor" TYPE BIGINT,
  ADD COLUMN "rule_snapshot" JSONB,
  ADD COLUMN "released_at" TIMESTAMPTZ(3);

COMMIT;
