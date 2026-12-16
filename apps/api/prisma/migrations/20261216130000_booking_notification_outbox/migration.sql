ALTER TABLE "outbox_events"
    ADD COLUMN "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN "failed_at" TIMESTAMPTZ(3),
    ADD COLUMN "last_error" VARCHAR(64),
    ADD CONSTRAINT "outbox_events_terminal_state_check"
        CHECK ("published_at" IS NULL OR "failed_at" IS NULL);

CREATE INDEX "outbox_events_published_at_failed_at_next_attempt_at_id_idx"
    ON "outbox_events" ("published_at", "failed_at", "next_attempt_at", "id");

-- Only the confirmation event is once per booking. Other event types may recur.
CREATE UNIQUE INDEX "outbox_booking_confirmed_once"
    ON "outbox_events" ("aggregate_id")
    WHERE "aggregate" = 'booking' AND "event_type" = 'booking.confirmed.v1';

CREATE TABLE "booking_notifications" (
    "event_id" UUID PRIMARY KEY REFERENCES "outbox_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "booking_id" UUID NOT NULL REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "delivered_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX "booking_notifications_booking_id_key" ON "booking_notifications" ("booking_id");
