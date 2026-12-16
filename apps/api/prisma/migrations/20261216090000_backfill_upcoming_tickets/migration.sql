-- Stop M3 payment workers before deploying. Only backfill complete sales.
WITH eligible AS (
    SELECT b.id
    FROM bookings b
    JOIN showtimes s ON s.id = b.showtime_id
    WHERE b.status = 'CONFIRMED'
      AND s.status = 'SCHEDULED'
      AND s.starts_at > statement_timestamp()
      AND NOT EXISTS (
          SELECT 1
          FROM booking_items i
          JOIN showtime_seats seat ON seat.id = i.showtime_seat_id
          WHERE i.booking_id = b.id
            AND (seat.status <> 'BOOKED'
                 OR seat.booking_id IS DISTINCT FROM b.id
                 OR seat.showtime_id <> b.showtime_id)
      )
)
INSERT INTO tickets (id, booking_item_id, code)
SELECT gen_random_uuid(), i.id,
       replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
FROM eligible
JOIN booking_items i ON i.booking_id = eligible.id
ON CONFLICT (booking_item_id) DO NOTHING;
