CREATE TABLE "staff_cinemas" (
    "cinema_id" UUID NOT NULL REFERENCES "cinemas"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "staff_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    PRIMARY KEY ("cinema_id", "staff_id")
);

CREATE INDEX "staff_cinemas_staff_id_idx" ON "staff_cinemas"("staff_id");

ALTER TABLE "tickets" ADD CONSTRAINT "tickets_validated_by_id_fkey"
    FOREIGN KEY ("validated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
