CREATE TABLE "booking_cancellations" (
    "booking_id" UUID PRIMARY KEY REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "payment_id" UUID NOT NULL UNIQUE REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "actor_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "reason" VARCHAR(500) NOT NULL CHECK (length(btrim("reason")) > 0),
    "cancelled_at" TIMESTAMPTZ(3) NOT NULL,
    "refund_amount_minor" BIGINT NOT NULL CHECK ("refund_amount_minor" >= 0),
    "currency" CHAR(3) NOT NULL CHECK ("currency" = 'VND')
);
