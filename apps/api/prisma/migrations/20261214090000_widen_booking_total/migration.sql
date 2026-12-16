-- A reservation can contain up to ten seats priced at the maximum INTEGER value.
ALTER TABLE "bookings" ALTER COLUMN "total_minor" TYPE BIGINT;
