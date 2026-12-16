import { requireAdmission, type AdmissionTicket } from './ticket-admission';

function expectAdmissionError(check: () => void, code: string) {
  try {
    check();
  } catch (error) {
    expect(error).toMatchObject({ code });
    return;
  }
  throw new Error(`Expected admission to fail with ${code}`);
}

describe('Ticket admission', () => {
  const ticket: AdmissionTicket = {
    id: 'ticket',
    cinemaId: 'cinema',
    status: 'VALID',
    bookingStatus: 'CONFIRMED',
    showtimeStatus: 'SCHEDULED',
    startsAt: new Date('2030-01-01T00:00:00Z'),
  };

  it.each([
    [-1_800_001, false],
    [-1_800_000, true],
    [0, true],
    [899_999, true],
    [900_000, false],
  ] as const)('checks the window at offset %i ms', (offset, open) => {
    const now = new Date(ticket.startsAt.getTime() + offset);
    const check = () => requireAdmission(ticket, ticket.cinemaId, now);
    if (open) expect(check).not.toThrow();
    else expectAdmissionError(check, 'ADMISSION_WINDOW_CLOSED');
  });

  it.each<Partial<AdmissionTicket>>([
    { status: 'VOID' },
    { bookingStatus: 'CANCELLED' },
    { bookingStatus: 'PAYMENT_FAILED' },
    { bookingStatus: 'PENDING_PAYMENT' },
    { bookingStatus: 'REFUNDED' },
    { showtimeStatus: 'CANCELLED' },
    { showtimeStatus: 'COMPLETED' },
  ])('rejects ineligible state %j', (change) => {
    expectAdmissionError(
      () =>
        requireAdmission(
          { ...ticket, ...change },
          ticket.cinemaId,
          ticket.startsAt,
        ),
      'TICKET_INVALID',
    );
  });
});
