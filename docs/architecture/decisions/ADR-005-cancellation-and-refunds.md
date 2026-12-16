# ADR-005 — Cancellation and Refund Policy

**Status** — Accepted on 2026-12-16 by the project owner.

## Decision

- Only the customer who owns the booking can cancel it. Cancellation applies
  to the whole confirmed booking for a scheduled showtime. It is unavailable
  if any ticket has been admitted.
- Cancellation is allowed up to and including 60 minutes before the showtime
  starts. Evaluate the cutoff using PostgreSQL time inside the transaction.
- Refund 100% of the amount actually paid in VND after discounts. CineX currently
  has no service fee and charges no cancellation fee. A zero-VND booking can
  be cancelled and needs no refund.
- Return one usage to the voucher quota if the booking used a voucher, including
  zero-VND bookings. Keep the original redemption and discount snapshot.
  Normal voucher eligibility rules still apply to future bookings.
- In one transaction, record the simulated refund or zero-VND outcome, cancel
  the booking, void its tickets and release its booked seats for sale. Record
  the actor, reason, time and amount alongside the original payment reference.

## Consequences

The mock flow records a completed simulated refund without calling a gateway.
The original payment success and confirmed reservation remain historical
records. Booking detail reports cancellation separately. Repeated requests
return the recorded result without changing the refund, tickets, seats or
voucher again. Real refunds and partial-booking cancellations are outside
this decision.
