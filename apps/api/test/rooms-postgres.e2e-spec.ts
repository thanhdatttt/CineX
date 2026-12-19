import { RateLimitService } from '../src/rate-limit/rate-limit.service';
import { allowRequests } from './rate-limit.fixture';
import { Logger } from '@nestjs/common';
import { Queue, QueueEvents } from 'bullmq';
import { startExpiryWorker } from '../src/jobs/reservation-expiry.worker';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import { sign } from 'jsonwebtoken';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AUTH_SETTINGS } from '../src/auth/auth.settings';
import { ApiError } from '../src/common/api-error';
import { readCancellationClock } from '../src/bookings/booking-cancellation';
import { runIdempotently } from '../src/common/idempotency';
import { configureHttp } from '../src/common/configure-http';
import { loadMockPaymentConfig, reservationHoldMinutes } from '../src/config';
import { PrismaService } from '../src/database/prisma.service';
import { Prisma } from '../src/generated/prisma/client';
import {
  expireActiveReservations,
  expireDueBatch,
} from '../src/reservations/reservation-expiry';
import { reconcilePaymentBatch } from '../src/payments/payment-reconciliation';
import * as confirmation from '../src/outbox/booking-confirmation';
import {
  deliverEvent,
  outboxStatus,
  pendingEvents,
  replayFailedEvent,
} from '../src/outbox/outbox';
import * as issuance from '../src/tickets/ticket-issuance';
import { SeatType, UserRole } from '../src/generated/prisma/enums';
import { ShowtimesService } from '../src/showtimes/showtimes.service';
import {
  MockPaymentGateway,
  mockPaymentReference,
} from '../src/payments/mock-payment-gateway';

const localDatabaseUrl = process.env.CINEX_ROOM_TEST_DATABASE_URL;
const neonDatabaseUrl = process.env.CINEX_NEON_TEST_DATABASE_URL;
const databaseUrl = neonDatabaseUrl ?? localDatabaseUrl;
const rateLimitRedisUrl = process.env.CINEX_RATE_LIMIT_TEST_REDIS_URL;
const suite = databaseUrl ? describe : describe.skip;
const secret = 'room-layout-e2e-test-secret-more-than-32-bytes';

suite('Room layouts against isolated PostgreSQL', () => {
  let app: NestExpressApplication;
  let db: PrismaService;
  let cinemaId: string;
  let movieId: string;
  let customerId: string;
  let adminToken: string;
  let customerToken: string;
  let staffToken: string;

  beforeAll(async () => {
    if (!databaseUrl || (localDatabaseUrl && neonDatabaseUrl)) {
      throw new Error('Select exactly one isolated PostgreSQL test target.');
    }
    const target = new URL(databaseUrl);
    if (!['postgres:', 'postgresql:'].includes(target.protocol)) {
      throw new Error('The test target must be a PostgreSQL URL.');
    }
    if (neonDatabaseUrl) {
      if (
        !target.hostname.endsWith('.neon.tech') ||
        target.hostname.includes('-pooler') ||
        target.searchParams.get('sslmode') !== 'require'
      ) {
        throw new Error(
          'Use a direct URL with sslmode=require from the isolated Neon test branch.',
        );
      }
    } else if (
      !['127.0.0.1', 'localhost'].includes(target.hostname) ||
      target.pathname !== '/cinex_room_test'
    ) {
      throw new Error(
        'Use a disposable loopback database named cinex_room_test.',
      );
    }
    // The Prisma adapter reads DATABASE_URL at construction. Restore the process
    // setting once the pool has captured the isolated target.
    const originalUrl = process.env.DATABASE_URL;
    process.env.DATABASE_URL = databaseUrl;
    try {
      db = new PrismaService();
    } finally {
      if (originalUrl === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = originalUrl;
    }

    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(RateLimitService)
      .useValue(allowRequests)
      .overrideProvider(PrismaService)
      .useValue(db)
      .overrideProvider(AUTH_SETTINGS)
      .useValue({
        jwtSecret: secret,
        jwtAccessTokenTtlSeconds: 600,
        jwtRefreshTokenTtlDays: 7,
      })
      .compile();
    app = fixture.createNestApplication<NestExpressApplication>({
      bodyParser: false,
    });
    configureHttp(app);
    await app.init();

    const cinema = await db.cinema.create({
      data: {
        name: 'Test cinema',
        address: 'Test address',
        timezone: 'Asia/Ho_Chi_Minh',
      },
    });
    cinemaId = cinema.id;
    movieId = (
      await db.movie.create({
        data: { title: 'Test movie', durationMins: 90, status: 'PUBLISHED' },
      })
    ).id;
    for (const role of [UserRole.ADMIN, UserRole.CUSTOMER, UserRole.STAFF]) {
      const { user, token } = await createTestUser(role);
      if (role === UserRole.ADMIN) adminToken = token;
      if (role === UserRole.STAFF) staffToken = token;
      if (role === UserRole.CUSTOMER) {
        customerId = user.id;
        customerToken = token;
      }
    }
  });

  async function createTestUser(role: UserRole) {
    const email = `${role.toLowerCase()}-${randomUUID()}@example.com`;
    const user = await db.user.create({
      data: {
        email,
        normalizedEmail: email,
        passwordHash: 'unused-test-fixture',
        role,
      },
    });
    const token = `Bearer ${sign({}, secret, {
      subject: user.id,
      issuer: 'cinex-api',
      audience: 'cinex-client',
      expiresIn: 600,
    })}`;
    return { user, token };
  }

  afterAll(async () => {
    if (app) await app.close();
    else await db?.$disconnect();
  });

  it('checks the isolated PostgreSQL database from the readiness endpoint', async () => {
    const response = await request(app.getHttpServer())
      .get('/ready')
      .expect(200);
    expect(response.body).toMatchObject({ dependencies: { postgres: 'ok' } });
  });

  describe.each([
    {
      resource: 'movies',
      titleField: 'title',
      editable: {
        durationMins: 125,
        synopsis: 'Persisted synopsis',
        genres: ['Drama'],
      },
      hiddenAction: 'unpublish',
      hiddenStatus: 'DRAFT',
      visibleAction: 'publish',
      visibleStatus: 'PUBLISHED',
      invalidStatus: 'ACTIVE',
    },
    {
      resource: 'cinemas',
      titleField: 'name',
      editable: { address: 'Catalogue street', timezone: 'Asia/Ho_Chi_Minh' },
      hiddenAction: 'deactivate',
      hiddenStatus: 'INACTIVE',
      visibleAction: 'activate',
      visibleStatus: 'ACTIVE',
      invalidStatus: 'PUBLISHED',
    },
  ] as const)('admin $resource catalogue reads', (catalogue) => {
    const collection = `/admin/${catalogue.resource}`;

    it('checks roles, rejects invalid input, and returns a safe not-found error', async () => {
      const server = request(app.getHttpServer());
      const missing = `${collection}/${randomUUID()}`;
      for (const path of [collection, missing]) {
        await server
          .get(path)
          .expect(401)
          .expect(({ body }) => {
            expect(body).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
          });
        for (const token of [customerToken, staffToken]) {
          await server
            .get(path)
            .set('Authorization', token)
            .expect(403)
            .expect(({ body }) => {
              expect(body).toMatchObject({ error: { code: 'FORBIDDEN' } });
            });
        }
      }
      const adminRead = (path: string) =>
        server.get(path).set('Authorization', adminToken);
      for (const path of [
        `${collection}?status=${catalogue.invalidStatus}`,
        `${collection}?status=ARCHIVED&status=${catalogue.hiddenStatus}`,
        `${collection}?page=0`,
        `${collection}?limit=101`,
        `${collection}?unknown=1`,
        `${collection}/invalid-uuid`,
        `${missing}?status=ARCHIVED`,
      ]) {
        await adminRead(path)
          .expect(400)
          .expect(({ body }) => {
            expect(body).toMatchObject({ error: { code: 'VALIDATION_ERROR' } });
          });
      }
      await adminRead(missing)
        .expect(404)
        .expect(({ body }) => {
          expect(body).toMatchObject({ error: { code: 'RESOURCE_NOT_FOUND' } });
        });
    });

    it('reopens every lifecycle state and pages by title or name and ID with TMDB disabled', async () => {
      const server = request(app.getHttpServer());
      const env = jest.replaceProperty(process, 'env', {
        ...process.env,
        TMDB_API_READ_ACCESS_TOKEN: '',
      });
      const ids: string[] = [];
      const title = `Admin read ${randomUUID()}`;
      const create = async (label: string, action: string) => {
        const created = await server
          .post(collection)
          .set('Authorization', adminToken)
          .send({ ...catalogue.editable, [catalogue.titleField]: label })
          .expect(201);
        const { id } = (created.body as { data: { id: string } }).data;
        ids.push(id);
        await server
          .post(`${collection}/${id}/${action}`)
          .set('Authorization', adminToken)
          .expect(201);
        return id;
      };
      const adminRead = (path: string) =>
        server
          .get(path)
          .set('Authorization', adminToken)
          .expect('Cache-Control', 'no-store');
      try {
        const later = await create(`${title} Z`, catalogue.hiddenAction);
        const first = await create(`${title} A`, catalogue.hiddenAction);
        const second = await create(`${title} A`, catalogue.hiddenAction);
        const archived = await create(title, 'archive');
        const visible = await create(title, catalogue.visibleAction);
        const expectedIds = [...[first, second].sort(), later];
        const filteredPath = `${collection}?status=${catalogue.hiddenStatus}`;
        const filtered = (
          await adminRead(`${filteredPath}&limit=100`).expect(200)
        ).body as {
          data: Array<{ id: string; status: string }>;
          meta: { total: number };
        };
        expect(
          filtered.data.every(
            ({ status }) => status === catalogue.hiddenStatus,
          ),
        ).toBe(true);
        const firstIndex = filtered.data.findIndex(
          ({ id }) => id === expectedIds[0],
        );
        expect(firstIndex).toBeGreaterThanOrEqual(0);
        const { total } = filtered.meta;
        for (const [offset, id] of expectedIds.entries()) {
          const page = firstIndex + offset + 1;
          await adminRead(`${filteredPath}&page=${page}&limit=1`)
            .expect(200)
            .expect(({ body }) => {
              expect(body).toMatchObject({
                data: [{ id }],
                meta: { page, limit: 1, total, totalPages: total },
              });
            });
        }
        await adminRead(`${filteredPath}&page=${total + 1}&limit=1`).expect(
          200,
          {
            data: [],
            meta: { page: total + 1, limit: 1, total, totalPages: total },
          },
        );
        await adminRead(collection)
          .expect(200)
          .expect(({ body }) => {
            expect(body).toMatchObject({ meta: { page: 1, limit: 20 } });
          });
        await adminRead(`${collection}?limit=100`)
          .expect(200)
          .expect(({ body }) => {
            const { data } = body as {
              data: Array<{ id: string; status: string }>;
            };
            expect(data.find(({ id }) => id === first)?.status).toBe(
              catalogue.hiddenStatus,
            );
            expect(data.find(({ id }) => id === archived)?.status).toBe(
              'ARCHIVED',
            );
            expect(data.find(({ id }) => id === visible)?.status).toBe(
              catalogue.visibleStatus,
            );
          });
        await adminRead(`${collection}?status=ARCHIVED&limit=100`)
          .expect(200)
          .expect(({ body }) => {
            const { data } = body as {
              data: Array<{ id: string; status: string }>;
            };
            expect(data.map(({ id }) => id)).toContain(archived);
            expect(data.every(({ status }) => status === 'ARCHIVED')).toBe(
              true,
            );
          });
        for (const [id, status, label] of [
          [first, catalogue.hiddenStatus, `${title} A`],
          [archived, 'ARCHIVED', title],
          [visible, catalogue.visibleStatus, title],
        ]) {
          await adminRead(`${collection}/${id.toUpperCase()}`)
            .expect(200)
            .expect(({ body }) => {
              expect(body).toMatchObject({
                data: {
                  id,
                  status,
                  [catalogue.titleField]: label,
                  ...catalogue.editable,
                },
              });
            });
        }
        for (const id of [first, archived])
          await server.get(`/${catalogue.resource}/${id}`).expect(404);
        await server.get(`/${catalogue.resource}/${visible}`).expect(200);
        await server
          .get(`/${catalogue.resource}?limit=100`)
          .expect(200)
          .expect(({ body }) => {
            const publicIds = (
              body as { data: Array<{ id: string }> }
            ).data.map(({ id }) => id);
            expect(publicIds).toContain(visible);
            expect(publicIds).not.toContain(archived);
            expect(publicIds).not.toContain(first);
          });
      } finally {
        env.restore();
        const where = { id: { in: ids } };
        if (catalogue.resource === 'movies')
          await db.movie.deleteMany({ where });
        else await db.cinema.deleteMany({ where });
      }
    });
  });

  it('requires admin for all management endpoints', async () => {
    const server = request(app.getHttpServer());
    const cinemaRooms = `/admin/cinemas/${cinemaId}/rooms`;
    const room = `/admin/rooms/${randomUUID()}`;
    const seat = `${room}/seats/${randomUUID()}`;
    const calls = () => [
      server.get(cinemaRooms),
      server.post(cinemaRooms).send({ name: 'Room' }),
      server.get(room),
      server.patch(room).send({ name: 'Room' }),
      server.delete(room),
      server.get(`${room}/seats`),
      server.post(`${room}/seats`).send({ rowLabel: 'A', seatNumber: 1 }),
      server.get(seat),
      server.patch(seat).send({ seatType: 'VIP' }),
      server.delete(seat),
    ];
    for (const call of calls()) await call.expect(401);
    for (const token of [customerToken, staffToken]) {
      for (const call of calls()) {
        await call.set('Authorization', token).expect(403);
      }
    }
  });

  it('validates and manages rooms and seats before inventory and scopes each seat to its room', async () => {
    const server = request(app.getHttpServer());
    const collection = `/admin/cinemas/${cinemaId}/rooms`;
    const roomName = `Room ${randomUUID()}`;
    await server
      .post(`/admin/cinemas/${randomUUID()}/rooms`)
      .set('Authorization', adminToken)
      .send({ name: roomName })
      .expect(404);

    const created = await server
      .post(collection)
      .set('Authorization', adminToken)
      .send({ name: ` ${roomName} ` })
      .expect(201);
    const room = expectRoom(created.body, {
      cinemaId,
      name: roomName,
      layoutLocked: false,
    });
    const path = `/admin/rooms/${room.id}`;
    await server.get(collection).set('Authorization', adminToken).expect(200);
    await server.get(path).set('Authorization', adminToken).expect(200);
    await server
      .post(collection)
      .set('Authorization', adminToken)
      .send({ name: roomName })
      .expect(409);
    await server
      .patch(path)
      .set('Authorization', adminToken)
      .send({ name: `${roomName} Updated` })
      .expect(200);

    const seatInput = { rowLabel: ' A ', seatNumber: 1, seatType: 'VIP' };
    for (const invalid of [
      { ...seatInput, seatType: 'INVALID' },
      { ...seatInput, seatNumber: '1' },
      { ...seatInput, roomId: room.id },
    ]) {
      await server
        .post(`${path}/seats`)
        .set('Authorization', adminToken)
        .send(invalid)
        .expect(400);
    }
    const response = await server
      .post(`${path}/seats`)
      .set('Authorization', adminToken)
      .send(seatInput)
      .expect(201);
    const seat = expectRoom(response.body, {
      roomId: room.id,
      rowLabel: 'A',
      seatType: 'VIP',
    });
    const seatPath = `${path}/seats/${seat.id}`;
    await server
      .post(`${path}/seats`)
      .set('Authorization', adminToken)
      .send(seatInput)
      .expect(409);

    const other = await db.cinemaRoom.create({
      data: { cinemaId, name: `Other ${randomUUID()}` },
    });
    const wrongPath = `/admin/rooms/${other.id}/seats/${seat.id}`;
    await server.get(wrongPath).set('Authorization', adminToken).expect(404);
    await server
      .patch(wrongPath)
      .set('Authorization', adminToken)
      .send({ seatType: 'STANDARD' })
      .expect(404);
    await server.delete(wrongPath).set('Authorization', adminToken).expect(404);

    await server
      .get(`${path}/seats`)
      .set('Authorization', adminToken)
      .expect(200);
    await server.get(seatPath).set('Authorization', adminToken).expect(200);
    const edited = await server
      .patch(seatPath)
      .set('Authorization', adminToken)
      .send({ seatNumber: 2, seatType: 'COUPLE' })
      .expect(200);
    expectRoom(edited.body, { seatNumber: 2, seatType: 'COUPLE' });
    await server.delete(seatPath).set('Authorization', adminToken).expect(204);
    await server.get(seatPath).set('Authorization', adminToken).expect(404);

    const unusedSeat = await db.seat.create({
      data: { roomId: room.id, rowLabel: 'B', seatNumber: 1 },
    });
    await server.delete(path).set('Authorization', adminToken).expect(409);
    await server
      .delete(`${path}/seats/${unusedSeat.id}`)
      .set('Authorization', adminToken)
      .expect(204);
    await server.delete(path).set('Authorization', adminToken).expect(204);
    await server.get(path).set('Authorization', adminToken).expect(404);
  });

  it('locks the layout on inventory generation and preserves booked room and seat labels', async () => {
    const server = request(app.getHttpServer());
    const { room, seat, showtime } = await layout();
    const spare = await db.seat.create({
      data: { roomId: room.id, rowLabel: 'A', seatNumber: 2 },
    });
    const inventory = await db.showtimeSeat.create({
      data: { showtimeId: showtime.id, seatId: seat.id, priceMinor: 90000 },
    });
    const reservation = await db.reservation.create({
      data: {
        userId: customerId,
        showtimeId: showtime.id,
        expiresAt: new Date('2030-01-01T11:00:00Z'),
      },
    });
    const booking = await db.booking.create({
      data: {
        userId: customerId,
        showtimeId: showtime.id,
        reservationId: reservation.id,
        totalMinor: 90000,
        status: 'CONFIRMED',
      },
    });
    await db.showtimeSeat.update({
      where: { id: inventory.id },
      data: { status: 'BOOKED', bookingId: booking.id },
    });
    const item = await db.bookingItem.create({
      data: {
        bookingId: booking.id,
        showtimeSeatId: inventory.id,
        priceMinor: 90000,
      },
    });

    const path = `/admin/rooms/${room.id}`;
    const seatPath = `${path}/seats/${seat.id}`;
    for (const call of [
      server.patch(path).send({ name: 'Rename' }),
      server.delete(path),
      server.post(`${path}/seats`).send({ rowLabel: 'B', seatNumber: 1 }),
      server.patch(seatPath).send({ rowLabel: 'B' }),
      server.patch(seatPath).send({ seatNumber: 3 }),
      server.patch(seatPath).send({ seatType: 'VIP' }),
      server.delete(`${path}/seats/${spare.id}`),
    ]) {
      await call
        .set('Authorization', adminToken)
        .expect(409)
        .expect(({ body }: { body: unknown }) => {
          expect(body).toMatchObject({ error: { code: 'ROOM_LAYOUT_LOCKED' } });
        });
    }

    await server
      .patch(path)
      .set('Authorization', adminToken)
      .send({ status: 'INACTIVE' })
      .expect(200);
    await server
      .patch(seatPath)
      .set('Authorization', adminToken)
      .send({ isEnabled: false })
      .expect(200);
    await expect(
      db.seat.update({ where: { id: seat.id }, data: { rowLabel: 'B' } }),
    ).rejects.toThrow();
    await expect(
      db.showtimeSeat.delete({ where: { id: inventory.id } }),
    ).rejects.toThrow();

    const history = await db.bookingItem.findUniqueOrThrow({
      where: { id: item.id },
      include: {
        showtimeSeat: { include: { seat: { include: { room: true } } } },
      },
    });
    expect(history.showtimeSeat).toMatchObject({
      status: 'BOOKED',
      priceMinor: 90000,
      seat: {
        id: seat.id,
        rowLabel: 'A',
        seatNumber: 1,
        room: { name: room.name, layoutLocked: true },
      },
    });
  });

  it('serializes the first inventory write against a destructive layout edit', async () => {
    const { room, seat, showtime } = await layout();
    const ready = deferred();
    const finish = deferred();
    const inventory = db.$transaction(async (tx) => {
      await tx.showtimeSeat.create({
        data: { showtimeId: showtime.id, seatId: seat.id, priceMinor: 90000 },
      });
      ready.resolve();
      await finish.promise;
    });

    try {
      await Promise.race([ready.promise, inventory]);
      const edit = request(app.getHttpServer())
        .patch(`/admin/rooms/${room.id}/seats/${seat.id}`)
        .set('Authorization', adminToken)
        .send({ rowLabel: 'B' })
        .expect(409)
        .then((response) => response);
      try {
        await waitForRoomLock();
      } finally {
        finish.resolve();
        await Promise.all([inventory, edit]);
      }
    } finally {
      finish.resolve();
      await inventory;
    }
    expect(await db.seat.findUnique({ where: { id: seat.id } })).toMatchObject({
      rowLabel: 'A',
    });
  });

  it('prevents duplicate concurrent inventory and keeps the layout lock after inventory deletion', async () => {
    const { room, seat, showtime } = await layout();
    const data = {
      showtimeId: showtime.id,
      seatId: seat.id,
      priceMinor: 90000,
    };
    const inserted = await Promise.all([
      db.showtimeSeat.createMany({ data, skipDuplicates: true }),
      db.showtimeSeat.createMany({ data, skipDuplicates: true }),
    ]);
    expect(inserted.map(({ count }) => count).sort()).toEqual([0, 1]);

    await db.showtimeSeat.deleteMany({ where: { showtimeId: showtime.id } });
    await request(app.getHttpServer())
      .delete(`/admin/rooms/${room.id}/seats/${seat.id}`)
      .set('Authorization', adminToken)
      .expect(409)
      .expect(({ body }: { body: unknown }) => {
        expect(body).toMatchObject({ error: { code: 'ROOM_LAYOUT_LOCKED' } });
      });
  });

  it('blocks deletion of an empty room that is referenced by a showtime', async () => {
    const { room, seat } = await layout();
    await db.seat.delete({ where: { id: seat.id } });
    await request(app.getHttpServer())
      .delete(`/admin/rooms/${room.id}`)
      .set('Authorization', adminToken)
      .expect(409)
      .expect(({ body }: { body: unknown }) => {
        expect(body).toMatchObject({ error: { code: 'ROOM_IN_USE' } });
      });
    expect(
      await db.cinemaRoom.findUnique({ where: { id: room.id } }),
    ).not.toBeNull();
  });

  it('rejects cross-room inventory without locking either room', async () => {
    const source = await layout();
    const target = await layout();
    await expect(
      db.showtimeSeat.create({
        data: {
          showtimeId: target.showtime.id,
          seatId: source.seat.id,
          priceMinor: 90000,
        },
      }),
    ).rejects.toThrow();
    for (const room of [source.room, target.room]) {
      expect(
        await db.cinemaRoom.findUnique({ where: { id: room.id } }),
      ).toMatchObject({ layoutLocked: false });
    }
  });

  it('keeps a showtime in the original room after inventory exists', async () => {
    const { room, seat, showtime } = await layout();
    const target = await layout();
    await db.showtimeSeat.create({
      data: { showtimeId: showtime.id, seatId: seat.id, priceMinor: 90000 },
    });
    await expect(
      db.showtime.update({
        where: { id: showtime.id },
        data: { roomId: target.room.id },
      }),
    ).rejects.toThrow();
    expect(
      await db.showtime.findUnique({ where: { id: showtime.id } }),
    ).toMatchObject({ roomId: room.id });
  });

  it('serializes schedules, creates inventory and protects occupied showtimes', async () => {
    const room = await db.cinemaRoom.create({
      data: { cinemaId, name: `Schedule ${randomUUID()}` },
    });
    await db.seat.createMany({
      data: [
        { roomId: room.id, rowLabel: 'A', seatNumber: 1, seatType: 'STANDARD' },
        { roomId: room.id, rowLabel: 'A', seatNumber: 2, seatType: 'VIP' },
        { roomId: room.id, rowLabel: 'A', seatNumber: 3, isEnabled: false },
      ],
    });
    const startsAt = new Date(Date.now() + 86400000 * 7);
    const endsAt = new Date(startsAt.getTime() + 7200000);
    const body = {
      cinemaId,
      roomId: room.id,
      movieId,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      prices: { STANDARD: 50000, VIP: 80000, COUPLE: 100000 },
    };
    const server = request(app.getHttpServer());
    const create = () =>
      server
        .post('/admin/showtimes')
        .set('Authorization', adminToken)
        .send(body);
    await server.post('/admin/showtimes').send(body).expect(401);
    await server
      .post('/admin/showtimes')
      .set('Authorization', customerToken)
      .send(body)
      .expect(403);
    await server
      .post('/admin/showtimes')
      .set('Authorization', adminToken)
      .send({ ...body, endsAt: body.startsAt })
      .expect(400);
    const results = await Promise.all([create(), create()]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    const id = (
      results.find((result) => result.status === 201)!.body as {
        data: { id: string };
      }
    ).data.id;
    const inventory = await db.showtimeSeat.findMany({
      where: { showtimeId: id },
      orderBy: { priceMinor: 'asc' },
    });
    expect(inventory.map((seat) => seat.priceMinor)).toEqual([50000, 80000]);
    expect(
      (await db.cinemaRoom.findUniqueOrThrow({ where: { id: room.id } }))
        .layoutLocked,
    ).toBe(true);
    const reservation = await db.reservation.create({
      data: {
        userId: customerId,
        showtimeId: id,
        expiresAt: new Date(Date.now() + 300000),
      },
    });
    await db.showtimeSeat.update({
      where: { id: inventory[0].id },
      data: { status: 'HELD', reservationId: reservation.id },
    });
    await server
      .patch(`/admin/showtimes/${id}`)
      .set('Authorization', adminToken)
      .send({ endsAt: new Date(endsAt.getTime() + 60000).toISOString() })
      .expect(409);
    await server
      .post(`/admin/showtimes/${id}/cancel`)
      .set('Authorization', adminToken)
      .expect(409);
    await server
      .patch(`/admin/showtimes/${id}`)
      .set('Authorization', adminToken)
      .send({ prices: { STANDARD: 60000, VIP: 90000, COUPLE: 110000 } })
      .expect(200);
    const updated = await db.showtimeSeat.findMany({
      where: { showtimeId: id },
      orderBy: { priceMinor: 'asc' },
    });
    expect(updated.map((seat) => seat.priceMinor)).toEqual([50000, 90000]);
    const booking = await db.booking.create({
      data: {
        userId: customerId,
        showtimeId: id,
        reservationId: reservation.id,
        totalMinor: 50000,
        status: 'CONFIRMED',
      },
    });
    await db.showtimeSeat.update({
      where: { id: inventory[0].id },
      data: { status: 'BOOKED', reservationId: null, bookingId: booking.id },
    });
    const bookingItem = await db.bookingItem.create({
      data: {
        bookingId: booking.id,
        showtimeSeatId: inventory[0].id,
        priceMinor: 50000,
      },
    });
    const replacement = await db.movie.create({
      data: { title: 'Replacement movie', durationMins: 90 },
    });
    for (const patch of [
      { movieId: replacement.id },
      { startsAt: new Date(startsAt.getTime() + 60000).toISOString() },
      { endsAt: new Date(endsAt.getTime() + 60000).toISOString() },
    ]) {
      await server
        .patch(`/admin/showtimes/${id}`)
        .set('Authorization', adminToken)
        .send(patch)
        .expect(409);
    }
    await server
      .post(`/admin/showtimes/${id}/cancel`)
      .set('Authorization', adminToken)
      .expect(409);
    expect(
      await db.showtime.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({
      movieId,
      startsAt,
      endsAt,
      status: 'SCHEDULED',
    });
    await server
      .patch(`/admin/showtimes/${id}`)
      .set('Authorization', adminToken)
      .send({ prices: { STANDARD: 70000, VIP: 95000, COUPLE: 110000 } })
      .expect(200);
    expect(
      await db.bookingItem.findUniqueOrThrow({ where: { id: bookingItem.id } }),
    ).toMatchObject({ priceMinor: 50000, currency: 'VND' });
    const repriced = await db.showtimeSeat.findMany({
      where: { showtimeId: id },
      orderBy: { priceMinor: 'asc' },
    });
    expect(repriced.map(({ priceMinor }) => priceMinor)).toEqual([
      50000, 95000,
    ]);

    const nextStart = new Date(endsAt.getTime() + 14 * 60000);
    await server
      .post('/admin/showtimes')
      .set('Authorization', adminToken)
      .send({
        ...body,
        startsAt: nextStart.toISOString(),
        endsAt: new Date(nextStart.getTime() + 7200000).toISOString(),
      })
      .expect(409);
    const boundary = new Date(endsAt.getTime() + 15 * 60000);
    const next = await server
      .post('/admin/showtimes')
      .set('Authorization', adminToken)
      .send({
        ...body,
        startsAt: boundary.toISOString(),
        endsAt: new Date(boundary.getTime() + 7200000).toISOString(),
      })
      .expect(201);
    const nextId = (next.body as { data: { id: string } }).data.id;
    await server
      .post(`/admin/showtimes/${nextId}/cancel`)
      .set('Authorization', adminToken)
      .expect(201);
    await server
      .patch(`/admin/showtimes/${nextId}`)
      .set('Authorization', adminToken)
      .send({ movieId })
      .expect(409);
    await server
      .post('/admin/showtimes')
      .set('Authorization', adminToken)
      .send({
        ...body,
        startsAt: boundary.toISOString(),
        endsAt: new Date(boundary.getTime() + 7200000).toISOString(),
      })
      .expect(201);
  });

  it('prevents a create and reschedule from both taking the same room slot', async () => {
    const { room, showtime } = await layout();
    const startsAt = new Date(Date.now() + 14 * 86400000).toISOString();
    const endsAt = new Date(Date.now() + 14 * 86400000 + 7200000).toISOString();
    const server = request(app.getHttpServer());
    const results = await Promise.all([
      server
        .post('/admin/showtimes')
        .set('Authorization', adminToken)
        .send({
          cinemaId,
          roomId: room.id,
          movieId,
          startsAt,
          endsAt,
          prices: { STANDARD: 50000, VIP: 80000, COUPLE: 100000 },
        }),
      server
        .patch(`/admin/showtimes/${showtime.id}`)
        .set('Authorization', adminToken)
        .send({ startsAt, endsAt }),
    ]);
    const [created, rescheduled] = results.map(({ status }) => status);
    expect([
      [201, 409],
      [409, 200],
    ]).toContainEqual([created, rescheduled]);
    expect(
      await db.showtime.count({
        where: {
          roomId: room.id,
          startsAt: new Date(startsAt),
          status: 'SCHEDULED',
        },
      }),
    ).toBe(1);
    await server
      .get('/admin/showtimes?page=1&limit=1')
      .set('Authorization', adminToken)
      .expect(200)
      .expect(({ body }: { body: unknown }) => {
        expect(body).toMatchObject({
          data: [{ id: expect.any(String) as string }],
          meta: { page: 1, limit: 1 },
        });
      });
  });

  it('revokes a replacement refresh token when logout overlaps rotation', async () => {
    const server = request(app.getHttpServer());
    const credentials = {
      email: `logout-${randomUUID()}@example.com`,
      password: 'a valid test password',
    };
    await server
      .post('/auth/register')
      .send(credentials)
      .expect(202, { accepted: true });
    await server
      .post('/auth/register')
      .send({
        ...credentials,
        email: credentials.email.toUpperCase(),
        password: 'different password',
      })
      .expect(202, { accepted: true });
    expect(
      await db.user.count({ where: { normalizedEmail: credentials.email } }),
    ).toBe(1);
    const login = await server
      .post('/auth/login')
      .send(credentials)
      .expect(200);
    const { refreshToken } = login.body as { refreshToken: string };
    const hash = createHash('sha256').update(refreshToken).digest('hex');
    const acquired = deferred();
    const release = deferred();
    const blocking = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM refresh_tokens WHERE token_hash = ${hash} FOR UPDATE`;
      acquired.resolve();
      await release.promise;
    });

    const pending: Promise<request.Response>[] = [];
    try {
      await Promise.race([acquired.promise, blocking]);
      pending.push(
        server
          .post('/auth/refresh')
          .send({ refreshToken })
          .then((result) => result),
      );
      await waitForTokenWaiters(1);
      pending.push(
        server
          .post('/auth/logout')
          .send({ refreshToken })
          .then((result) => result),
      );
      await waitForTokenWaiters(2);
    } finally {
      release.resolve();
      await blocking;
    }
    const [rotation, logout] = await Promise.all(pending);
    expect(rotation.status).toBe(200);
    expect(logout.status).toBe(200);
    const replacement = rotation.body as { refreshToken: string };
    await server
      .post('/auth/refresh')
      .send({ refreshToken: replacement.refreshToken })
      .expect(401);
  });

  describe('atomic reservations', () => {
    it('rejects cancelled and started showtimes without changing their inventory', async () => {
      const cancelled = await reservationLayout();
      await db.showtime.update({
        where: { id: cancelled.showtime.id },
        data: { status: 'CANCELLED' },
      });
      const started = await reservationLayout(new Date(Date.now() - 60_000));
      for (const { showtime, seats } of [cancelled, started]) {
        const before = await db.showtimeSeat.findMany({
          where: { showtimeId: showtime.id },
          orderBy: { id: 'asc' },
        });
        const result = await reserve(showtime.id, [seats[0].seatId]).expect(
          409,
        );
        expect(result.body).toMatchObject({
          error: { code: 'SHOWTIME_CLOSED' },
        });
        expect(
          await db.showtimeSeat.findMany({
            where: { showtimeId: showtime.id },
            orderBy: { id: 'asc' },
          }),
        ).toEqual(before);
        expect(
          await db.reservation.count({ where: { showtimeId: showtime.id } }),
        ).toBe(0);
      }
    });

    it('rolls back when the showtime starts before the inventory claim', async () => {
      const [clock] = await db.$queryRaw<
        { now: Date }[]
      >`SELECT clock_timestamp() AS now`;
      const { showtime, seats } = await reservationLayout(
        new Date(clock.now.getTime() + 2_000),
      );
      const acquired = deferred();
      const release = deferred();
      const blocker = db.$transaction(async (tx) => {
        await tx.$executeRaw`LOCK TABLE reservation_items IN SHARE MODE`;
        acquired.resolve();
        await release.promise;
      });
      let pending: Promise<request.Response> | undefined;
      try {
        await Promise.race([acquired.promise, blocker]);
        pending = reserve(showtime.id, [seats[0].seatId]).then(
          (response) => response,
        );
        for (let attempt = 0; ; attempt++) {
          const [row] = await db.$queryRaw<{ waiting: boolean }[]>`
            SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'
                AND query LIKE '%INSERT%' AND query LIKE '%reservation_items%'
            ) AS waiting
          `;
          if (row.waiting) break;
          if (attempt === 75)
            throw new Error('Reservation did not reach the blocked insert.');
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        await db.$queryRaw`
          SELECT pg_sleep(greatest(extract(epoch FROM (${showtime.startsAt}::timestamptz - clock_timestamp())), 0))::text
        `;
      } finally {
        release.resolve();
        await blocker;
      }
      const response = await pending;
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        error: { code: 'SHOWTIME_CLOSED' },
      });
      expect(
        await db.reservation.count({ where: { showtimeId: showtime.id } }),
      ).toBe(0);
      expect(
        await db.showtimeSeat.findUnique({ where: { id: seats[0].id } }),
      ).toMatchObject({ status: 'AVAILABLE', reservationId: null });
    });

    it('validates identity, key, and distinct physical seats at the HTTP boundary', async () => {
      const { showtime, seats } = await reservationLayout();
      const seatId = seats[0].seatId;
      const valid = { showtimeId: showtime.id, seatIds: [seatId] };
      const server = request(app.getHttpServer());
      await server
        .post('/reservations')
        .set('Idempotency-Key', randomUUID())
        .send(valid)
        .expect(401);
      await reserve(showtime.id, [seatId], randomUUID(), staffToken).expect(
        403,
      );
      await server
        .post('/reservations')
        .set('Authorization', customerToken)
        .send(valid)
        .expect(400);
      await reserve(showtime.id, [seatId], 'invalid,key').expect(400);
      await reserve(showtime.id, [seatId, seatId.toUpperCase()]).expect(400);
      await reserve(
        showtime.id,
        Array.from({ length: 11 }, () => randomUUID()),
      ).expect(400);
      await reserve(showtime.id, []).expect(400);
      await reserve(showtime.id, [randomUUID()]).expect(404);
      await reserve(randomUUID(), [seatId]).expect(404);
      const elsewhere = await reservationLayout();
      await reserve(showtime.id, [seatId, elsewhere.seats[0].seatId]).expect(
        404,
      );
      expect(
        await db.showtimeSeat.findUnique({ where: { id: seats[0].id } }),
      ).toMatchObject({ status: 'AVAILABLE', reservationId: null });
      expect(
        await db.reservation.count({ where: { showtimeId: showtime.id } }),
      ).toBe(0);
    });

    it('rolls back transient failures and allows the same key to succeed on retry', async () => {
      const scope = {
        principal: customerId,
        operation: 'test.retry',
        key: randomUUID(),
      };
      const where = { principal_operation_key: scope };
      const before = await db.cinema.count();
      const attempt = runIdempotently(db, scope, 'same', async (tx) => {
        await tx.cinema.create({
          data: { name: 'Rolled back', address: 'test', timezone: 'UTC' },
        });
        throw new ApiError(503, 'SERVICE_UNAVAILABLE', 'Try again.');
      });
      await expect(attempt).rejects.toMatchObject({
        code: 'SERVICE_UNAVAILABLE',
      });
      expect(await db.cinema.count()).toBe(before);
      expect(await db.idempotencyKey.findUnique({ where })).toBeNull();
      const success = jest.fn(() => Promise.resolve({ id: randomUUID() }));
      const result = await runIdempotently(db, scope, 'same', success);
      expect(await runIdempotently(db, scope, 'same', success)).toEqual(result);
      expect(success).toHaveBeenCalledTimes(1);
      // A transient failure committed by an earlier version must also be recoverable.
      await db.idempotencyKey.update({
        where,
        data: {
          status: 'FAILED',
          response: {
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
            message: 'Try again.',
          },
        },
      });
      await expect(
        runIdempotently(db, scope, 'different', success),
      ).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REUSED' });
      await runIdempotently(db, scope, 'same', success);
      expect(success).toHaveBeenCalledTimes(2);
    });

    it('isolates identical keys by principal and operation', async () => {
      const other = await db.user.findFirstOrThrow({
        where: { role: UserRole.STAFF },
        select: { id: true },
      });
      const key = randomUUID();
      const scopes = [
        { principal: customerId, operation: 'first', key },
        { principal: other.id, operation: 'first', key },
        { principal: customerId, operation: 'second', key },
      ];
      for (const scope of scopes) {
        const execute = jest.fn(() => Promise.resolve({ id: randomUUID() }));
        const result = await runIdempotently(db, scope, 'fingerprint', execute);
        expect(
          await runIdempotently(db, scope, 'fingerprint', execute),
        ).toEqual(result);
        expect(execute).toHaveBeenCalledTimes(1);
      }
      expect(await db.idempotencyKey.count({ where: { key } })).toBe(3);
    });

    it('replays a concurrent request and stores prices, ownership and expiry once', async () => {
      const { showtime, seats } = await reservationLayout();
      const ids = seats.map(({ seatId }) => seatId).sort();
      const key = randomUUID();
      const [before] = await db.$queryRaw<
        { now: Date }[]
      >`SELECT clock_timestamp() AS now`;
      const [first, replay] = await Promise.all([
        reserve(showtime.id, ids, key).expect(201),
        reserve(showtime.id, [...ids].reverse(), key).expect(201),
      ]);
      expect(replay.body).toEqual(first.body);
      expect(first.body).toMatchObject({
        data: {
          status: 'ACTIVE',
          showtimeId: showtime.id,
          seatIds: ids,
          price: { totalMinor: 130000, currency: 'VND' },
        },
      });
      const persisted = await db.reservation.findMany({
        where: { showtimeId: showtime.id },
        include: { items: { orderBy: { priceMinor: 'asc' } } },
      });
      expect(persisted).toHaveLength(1);
      expect(persisted[0].userId).toBe(customerId);
      expect(persisted[0].items.map(({ priceMinor }) => priceMinor)).toEqual([
        50000, 80000,
      ]);
      const [after] = await db.$queryRaw<
        { now: Date }[]
      >`SELECT clock_timestamp() AS now`;
      const record = await db.idempotencyKey.findUniqueOrThrow({
        where: {
          principal_operation_key: {
            principal: customerId,
            operation: 'reservation.create',
            key,
          },
        },
      });
      expect(record.status).toBe('COMPLETED');
      expect(record.response).toEqual(first.body);
      const sevenDays = 7 * 24 * 60 * 60_000;
      expect(record.expiresAt?.getTime()).toBeGreaterThanOrEqual(
        before.now.getTime() + sevenDays,
      );
      expect(record.expiresAt?.getTime()).toBeLessThanOrEqual(
        after.now.getTime() + sevenDays,
      );
      const holdMilliseconds = reservationHoldMinutes() * 60_000;
      expect(persisted[0].expiresAt.getTime()).toBeGreaterThanOrEqual(
        before.now.getTime() + holdMilliseconds,
      );
      expect(persisted[0].expiresAt.getTime()).toBeLessThanOrEqual(
        after.now.getTime() + holdMilliseconds,
      );
      const reused = await reserve(showtime.id, [ids[0]], key).expect(409);
      expect(reused.body).toMatchObject({
        error: { code: 'IDEMPOTENCY_KEY_REUSED' },
      });
      const other = await reservationLayout();
      await db.idempotencyKey.updateMany({
        where: { principal: customerId, key },
        data: { expiresAt: new Date(Date.now() - 1_000) },
      });
      await reserve(other.showtime.id, [other.seats[0].seatId], key).expect(
        201,
      );
    });

    it('retries a transaction start timeout before holding seats', async () => {
      const {
        showtime,
        seats: [target],
      } = await reservationLayout();
      const transaction = jest.spyOn(db, '$transaction');
      transaction.mockRejectedValueOnce(transactionStartTimeout());
      try {
        await reserve(showtime.id, [target.seatId]).expect(201);
        expect(transaction).toHaveBeenCalledTimes(2);
      } finally {
        transaction.mockRestore();
      }
      expect(
        await db.reservation.count({ where: { showtimeId: showtime.id } }),
      ).toBe(1);
    });

    it('returns a retryable 503 when both attempts to start a hold time out', async () => {
      const {
        showtime,
        seats: [target],
      } = await reservationLayout();
      const key = randomUUID();
      const transaction = jest.spyOn(db, '$transaction');
      transaction
        .mockRejectedValueOnce(transactionStartTimeout())
        .mockRejectedValueOnce(transactionStartTimeout());
      try {
        const response = await reserve(
          showtime.id,
          [target.seatId],
          key,
        ).expect(503);
        expect(response.body).toMatchObject({
          error: { code: 'SERVICE_UNAVAILABLE' },
        });
        expect(transaction).toHaveBeenCalledTimes(2);
      } finally {
        transaction.mockRestore();
      }
      expect(
        await db.reservation.count({ where: { showtimeId: showtime.id } }),
      ).toBe(0);
      expect(await db.idempotencyKey.count({ where: { key } })).toBe(0);
      await reserve(showtime.id, [target.seatId], key).expect(201);
    });

    it('does not restart a hold after the transaction callback has run', async () => {
      const {
        showtime,
        seats: [target],
      } = await reservationLayout();
      const key = randomUUID();
      const lock = jest.spyOn(app.get(ShowtimesService), 'lockForReservation');
      lock.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError(
          'Transaction already closed.',
          {
            code: 'P2028',
            clientVersion: 'test',
          },
        ),
      );
      try {
        await reserve(showtime.id, [target.seatId], key).expect(500);
        expect(lock).toHaveBeenCalledTimes(1);
      } finally {
        lock.mockRestore();
      }
      expect(await db.idempotencyKey.count({ where: { key } })).toBe(0);
      await reserve(showtime.id, [target.seatId], key).expect(201);
    });

    it('grants exactly one hold to 1000 concurrent customers requesting one seat', async () => {
      const {
        showtime,
        seats: [target, spare],
      } = await reservationLayout();
      const customers = await Promise.all(
        Array.from({ length: 1000 }, () => createTestUser(UserRole.CUSTOMER)),
      );
      const responses = await Promise.all(
        customers.map(({ token }) =>
          reserve(showtime.id, [target.seatId], randomUUID(), token),
        ),
      );
      const winners = responses.filter(({ status }) => status === 201);
      expect(winners.length).toBe(1);
      const conflicts = responses.filter(({ status }) => status === 409);
      expect(conflicts.length).toBe(999);
      for (const conflict of conflicts) {
        expect(conflict.body).toMatchObject({
          error: { code: 'SEAT_UNAVAILABLE' },
        });
      }
      const winner = winners[0];
      const reservationId = (winner.body as { data: { id: string } }).data.id;
      const where = { showtimeId: showtime.id };
      expect(
        await db.reservation.findMany({
          where,
          select: {
            id: true,
            userId: true,
            status: true,
            items: { select: { showtimeSeatId: true } },
          },
        }),
      ).toEqual([
        {
          id: reservationId,
          userId: customers[responses.indexOf(winner)].user.id,
          status: 'ACTIVE',
          items: [{ showtimeSeatId: target.id }],
        },
      ]);
      expect(
        await db.showtimeSeat.findUniqueOrThrow({ where: { id: target.id } }),
      ).toMatchObject({
        status: 'HELD',
        reservationId,
        bookingId: null,
        version: target.version + 1,
      });
      expect(
        await db.showtimeSeat.findUniqueOrThrow({ where: { id: spare.id } }),
      ).toEqual(spare);
      expect(await db.booking.count({ where })).toBe(0);
    }, 30000);

    it('assigns both seats to exactly one of two competing customers', async () => {
      const { showtime, seats } = await reservationLayout();
      const ids = seats.map(({ seatId }) => seatId);
      const second = await createTestUser(UserRole.CUSTOMER);
      const key = randomUUID();
      const responses = await Promise.all([
        reserve(showtime.id, ids, key),
        reserve(showtime.id, [...ids].reverse(), key, second.token),
      ]);
      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      const winner = responses[0].status === 201 ? 0 : 1;
      expect(responses[1 - winner].body).toMatchObject({
        error: { code: 'SEAT_UNAVAILABLE' },
      });
      const reservationId = (responses[winner].body as { data: { id: string } })
        .data.id;
      const where = { showtimeId: showtime.id };
      expect(
        await db.reservation.findMany({
          where,
          select: {
            id: true,
            userId: true,
            status: true,
            _count: { select: { items: true } },
          },
        }),
      ).toEqual([
        {
          id: reservationId,
          userId: [customerId, second.user.id][winner],
          status: 'ACTIVE',
          _count: { items: 2 },
        },
      ]);
      expect(
        await db.showtimeSeat.count({
          where: {
            ...where,
            seatId: { in: ids },
            reservationId,
            status: 'HELD',
            bookingId: null,
          },
        }),
      ).toBe(2);
    });

    it('allows one competing hold and rolls back all seats of a conflicting request', async () => {
      const { showtime, seats } = await reservationLayout();
      const [target, spare] = seats;
      const outcomes = await Promise.all([
        reserve(showtime.id, [target.seatId]),
        reserve(showtime.id, [target.seatId]),
      ]);
      expect(outcomes.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(
        await db.reservation.count({ where: { showtimeId: showtime.id } }),
      ).toBe(1);
      const key = randomUUID();
      for (let attempt = 0; attempt < 2; attempt++) {
        const failed = await reserve(
          showtime.id,
          [spare.seatId, target.seatId],
          key,
        ).expect(409);
        expect(failed.body).toMatchObject({
          error: { code: 'SEAT_UNAVAILABLE' },
        });
      }
      expect(
        await db.showtimeSeat.findUnique({ where: { id: spare.id } }),
      ).toMatchObject({ status: 'AVAILABLE', reservationId: null });
      expect(
        await db.reservation.count({ where: { showtimeId: showtime.id } }),
      ).toBe(1);
    });

    it('rolls back a lazy expiry on conflict and replays the same failure', async () => {
      const { showtime, seats } = await reservationLayout();
      const [due, unavailable] = seats;
      const expiredHold = await db.reservation.create({
        data: {
          userId: customerId,
          showtimeId: showtime.id,
          expiresAt: new Date(Date.now() - 60_000),
        },
      });
      await db.showtimeSeat.update({
        where: { id: due.id },
        data: { status: 'HELD', reservationId: expiredHold.id },
      });
      const occupied = await reserve(showtime.id, [unavailable.seatId]).expect(
        201,
      );
      const occupantId = (occupied.body as { data: { id: string } }).data.id;
      const key = randomUUID();
      const selected = [due.seatId, unavailable.seatId];
      const rejected = await reserve(showtime.id, selected, key).expect(409);
      expect(rejected.body).toMatchObject({
        error: { code: 'SEAT_UNAVAILABLE' },
      });
      expect(
        await db.reservation.findUnique({ where: { id: expiredHold.id } }),
      ).toMatchObject({ status: 'ACTIVE' });
      expect(
        await db.showtimeSeat.findUnique({ where: { id: due.id } }),
      ).toMatchObject({ status: 'HELD', reservationId: expiredHold.id });
      await db.$transaction([
        db.reservation.update({
          where: { id: occupantId },
          data: { status: 'CANCELLED' },
        }),
        db.showtimeSeat.update({
          where: { id: unavailable.id },
          data: { status: 'AVAILABLE', reservationId: null },
        }),
      ]);
      const replay = await reserve(showtime.id, selected, key).expect(409);
      expect(replay.body).toMatchObject({
        error: { code: 'SEAT_UNAVAILABLE' },
      });
      await reserve(showtime.id, selected).expect(201);
    });

    it('preserves a booked seat referenced by an expiring reservation item', async () => {
      const { showtime, seats } = await reservationLayout();
      const [held, sold] = seats;
      const original = await reserve(
        showtime.id,
        seats.map(({ seatId }) => seatId),
      ).expect(201);
      const originalId = (original.body as { data: { id: string } }).data.id;
      const confirmed = await db.reservation.create({
        data: {
          userId: customerId,
          showtimeId: showtime.id,
          expiresAt: new Date(),
          status: 'CONFIRMED',
        },
      });
      const booking = await db.booking.create({
        data: {
          userId: customerId,
          reservationId: confirmed.id,
          showtimeId: showtime.id,
          totalMinor: sold.priceMinor,
          status: 'CONFIRMED',
        },
      });
      await db.$transaction([
        db.reservation.update({
          where: { id: originalId },
          data: { expiresAt: new Date(0) },
        }),
        db.showtimeSeat.update({
          where: { id: sold.id },
          data: {
            status: 'BOOKED',
            reservationId: null,
            bookingId: booking.id,
          },
        }),
      ]);

      await reserve(showtime.id, [held.seatId]).expect(201);
      const conflict = await reserve(showtime.id, [sold.seatId]).expect(409);
      expect(conflict.body).toMatchObject({
        error: { code: 'SEAT_UNAVAILABLE' },
      });
      expect(
        await db.reservation.findUniqueOrThrow({ where: { id: originalId } }),
      ).toMatchObject({ status: 'EXPIRED' });
      expect(
        await db.showtimeSeat.findUniqueOrThrow({ where: { id: sold.id } }),
      ).toMatchObject({
        status: 'BOOKED',
        bookingId: booking.id,
        reservationId: null,
      });
    });

    it('reclaims only due active ownership and leaves payment-pending inventory protected', async () => {
      const expiredLayout = await reservationLayout();
      const pendingLayout = await reservationLayout();
      for (const [{ showtime, seats }, status] of [
        [expiredLayout, 'ACTIVE'],
        [pendingLayout, 'PAYMENT_PENDING'],
      ] as const) {
        const hold = await db.reservation.create({
          data: {
            userId: customerId,
            showtimeId: showtime.id,
            status,
            expiresAt: new Date(Date.now() - 60_000),
          },
        });
        await db.showtimeSeat.updateMany({
          where: { showtimeId: showtime.id },
          data: { reservationId: hold.id, status: 'HELD' },
        });
        const result = await reserve(showtime.id, [seats[0].seatId]);
        const inventory = await db.showtimeSeat.findMany({
          where: { showtimeId: showtime.id },
          orderBy: { priceMinor: 'asc' },
        });
        const original = await db.reservation.findUnique({
          where: { id: hold.id },
        });
        if (status === 'PAYMENT_PENDING') {
          expect(result.status).toBe(409);
          expect(original?.status).toBe('PAYMENT_PENDING');
          expect(inventory.map(({ reservationId }) => reservationId)).toEqual([
            hold.id,
            hold.id,
          ]);
        } else {
          expect(result.status).toBe(201);
          expect(original?.status).toBe('EXPIRED');
          const replacement = (result.body as { data: { id: string } }).data.id;
          expect(inventory).toMatchObject([
            { status: 'HELD', reservationId: replacement },
            { status: 'AVAILABLE', reservationId: null },
          ]);
        }
      }
    });

    describe('reservation lifecycle', () => {
      async function createHold() {
        const { showtime, seats } = await reservationLayout();
        const response = await reserve(
          showtime.id,
          seats.map((seat) => seat.seatId),
        ).expect(201);
        const { data } = response.body as { data: { id: string } };
        return { data, seats, showtime, path: `/reservations/${data.id}` };
      }

      it('scopes both routes to the customer and validates path, query and body', async () => {
        const { path, data } = await createHold();
        const other = await createTestUser(UserRole.CUSTOMER);
        const server = request(app.getHttpServer());
        for (const method of ['get', 'post'] as const) {
          const call = (base: string) =>
            server[method](method === 'get' ? base : base + '/release');
          await call(path).expect(401);
          await call(path).set('Authorization', staffToken).expect(403);
          for (const target of [path, '/reservations/' + randomUUID()]) {
            const missing = await call(target)
              .set('Authorization', other.token)
              .expect(404);
            expect(missing.body).toMatchObject({
              error: { code: 'RESOURCE_NOT_FOUND' },
            });
          }
          await call('/reservations/invalid')
            .set('Authorization', customerToken)
            .expect(400);
          await call(path)
            .set('Authorization', customerToken)
            .query({ userId: customerId })
            .expect(400);
          await call(path)
            .set('Authorization', customerToken)
            .send({ userId: customerId })
            .expect(400);
        }
        await server
          .get(path)
          .set('Authorization', customerToken)
          .expect(200, { data });
      });

      it('releases once across concurrent calls and preserves the original detail after resale', async () => {
        const { path, data, showtime, seats } = await createHold();
        const server = request(app.getHttpServer());
        const released = { data: { ...data, status: 'CANCELLED' } };
        const release = () =>
          server
            .post(path + '/release')
            .set('Authorization', customerToken)
            .expect(200, released);
        const before = await db.showtimeSeat.findMany({
          where: { showtimeId: showtime.id },
          orderBy: { id: 'asc' },
        });
        await Promise.all([release(), release()]);
        const after = await db.showtimeSeat.findMany({
          where: { showtimeId: showtime.id },
          orderBy: { id: 'asc' },
        });
        after.forEach((seat, i) =>
          expect(seat).toMatchObject({
            status: 'AVAILABLE',
            reservationId: null,
            version: before[i].version + 1,
          }),
        );
        await db.showtimeSeat.updateMany({
          where: { showtimeId: showtime.id },
          data: { priceMinor: 1 },
        });
        const replacement = await reserve(
          showtime.id,
          seats.map((seat) => seat.seatId),
        ).expect(201);
        await release();
        await server
          .get(path)
          .set('Authorization', customerToken)
          .expect(200, released);
        expect(
          await db.showtimeSeat.count({
            where: {
              reservationId: (replacement.body as { data: { id: string } }).data
                .id,
              status: 'HELD',
            },
          }),
        ).toBe(2);
      });

      it('reports effective expiry without writing and ignores stale expiry work after reacquisition', async () => {
        const { path, data, showtime, seats } = await createHold();
        const server = request(app.getHttpServer());
        const expiresAt = new Date(0);
        await db.reservation.update({
          where: { id: data.id },
          data: { expiresAt },
        });
        await server
          .get(path)
          .set('Authorization', customerToken)
          .expect(200, {
            data: {
              ...data,
              expiresAt: expiresAt.toISOString(),
              status: 'EXPIRED',
            },
          });
        const release = () =>
          server
            .post(path + '/release')
            .set('Authorization', customerToken)
            .expect(409);
        expect((await release()).body).toMatchObject({
          error: { code: 'RESERVATION_EXPIRED' },
        });
        expect(
          (await db.reservation.findUniqueOrThrow({ where: { id: data.id } }))
            .status,
        ).toBe('ACTIVE');
        expect(
          await db.showtimeSeat.count({
            where: { reservationId: data.id, status: 'HELD' },
          }),
        ).toBe(2);
        const newOwner = await createTestUser(UserRole.CUSTOMER);
        const replacement = await reserve(
          showtime.id,
          seats.map((seat) => seat.seatId),
          randomUUID(),
          newOwner.token,
        ).expect(201);
        await db.$transaction((tx) =>
          expireActiveReservations(tx, showtime.id, [data.id], new Date()),
        );
        expect((await release()).body).toMatchObject({
          error: { code: 'RESERVATION_EXPIRED' },
        });
        expect(
          await db.showtimeSeat.count({
            where: {
              reservationId: (replacement.body as { data: { id: string } }).data
                .id,
              status: 'HELD',
            },
          }),
        ).toBe(2);
      });

      it('keeps both seats when payment protection starts immediately before expiry', async () => {
        const { data } = await createHold();
        // Exercise the reservation side of payment start until M3 provides its HTTP endpoint.
        await db.$executeRaw`
          UPDATE reservations SET expires_at = clock_timestamp() + interval '1 second'
          WHERE id = ${data.id}::uuid
        `;
        const changed = await db.$executeRaw`
          UPDATE reservations SET status = 'PAYMENT_PENDING'
          WHERE id = ${data.id}::uuid AND status = 'ACTIVE' AND expires_at > clock_timestamp()
        `;
        expect(changed).toBe(1);
        await db.$queryRaw`
          SELECT pg_sleep(greatest(extract(epoch FROM (expires_at - clock_timestamp())), 0))::text
          FROM reservations WHERE id = ${data.id}::uuid
        `;
        await expireDueBatch(db);
        expect(
          (await db.reservation.findUniqueOrThrow({ where: { id: data.id } }))
            .status,
        ).toBe('PAYMENT_PENDING');
        expect(
          await db.showtimeSeat.count({
            where: { reservationId: data.id, status: 'HELD', bookingId: null },
          }),
        ).toBe(2);
      });

      it('protects pending payments past expiry and rejects other terminal states', async () => {
        const { data, path } = await createHold();
        const server = request(app.getHttpServer());
        for (const status of [
          'PAYMENT_PENDING',
          'CONFIRMED',
          'FAILED',
        ] as const) {
          await db.reservation.update({
            where: { id: data.id },
            data: { status, expiresAt: new Date(0) },
          });
          await expireDueBatch(db);
          const detail = await server
            .get(path)
            .set('Authorization', customerToken)
            .expect(200);
          expect(detail.body).toMatchObject({ data: { status } });
          expect(
            (
              await server
                .post(path + '/release')
                .set('Authorization', customerToken)
                .expect(409)
            ).body,
          ).toMatchObject({ error: { code: 'CONFLICT' } });
          expect(
            await db.showtimeSeat.count({
              where: { reservationId: data.id, status: 'HELD' },
            }),
          ).toBe(2);
        }
      });

      const redisUrl = process.env.CINEX_EXPIRY_TEST_REDIS_URL;
      (redisUrl ? it : it.skip)(
        'records a safe scan failure code in Redis and logs its job and attempt',
        async () => {
          const target = new URL(redisUrl!);
          if (
            target.protocol !== 'redis:' ||
            !['localhost', '127.0.0.1'].includes(target.hostname)
          )
            throw new Error('Use a disposable loopback Redis test instance.');
          const connection = { url: redisUrl! };
          const queue = new Queue('cinex-reservation-expiry', { connection });
          const events = new QueueEvents(queue.name, { connection });
          const secret = 'sensitive-test-marker';
          const query = jest.spyOn(db, '$queryRaw').mockRejectedValue(
            Object.assign(new Error(secret), {
              code: 'P2010',
              meta: { code: '40001', message: secret },
            }),
          );
          const warn = jest
            .spyOn(Logger.prototype, 'warn')
            .mockImplementation(() => {});
          let stop: (() => Promise<void>) | undefined;
          try {
            await events.waitUntilReady();
            stop = await startExpiryWorker(db, redisUrl!);
            const job = await queue.add('scan-due', {}, { attempts: 1 });
            const reason = 'Reservation expiry scan failed (P2010/40001).';
            await expect(job.waitUntilFinished(events, 10000)).rejects.toThrow(
              reason,
            );
            const failed = await queue.getJob(job.id!);
            expect(failed?.failedReason).toBe(reason);
            expect((failed?.stacktrace ?? []).join(' ')).not.toContain(secret);
            expect(warn).toHaveBeenCalledWith(
              `${reason} Job ${job.id}, attempt 1.`,
            );
            expect(JSON.stringify(warn.mock.calls)).not.toContain(secret);
          } finally {
            try {
              await stop?.();
            } finally {
              query.mockRestore();
              warn.mockRestore();
              await events.close();
              await queue.close();
            }
          }
        },
        20000,
      );
      (redisUrl ? it : it.skip)(
        'recovers overdue holds after a BullMQ worker process restart',
        async () => {
          const target = new URL(redisUrl!);
          if (
            target.protocol !== 'redis:' ||
            !['localhost', '127.0.0.1'].includes(target.hostname)
          )
            throw new Error('Use a disposable loopback Redis test instance.');
          for (let run = 0; run < 2; run++) {
            const { data, showtime } = await createHold();
            await db.reservation.update({
              where: { id: data.id },
              data: { expiresAt: new Date(0) },
            });
            await db.showtime.update({
              where: { id: showtime.id },
              data: { startsAt: new Date(0) },
            });
            const child = spawn(
              process.execPath,
              [resolve(__dirname, '../dist/expiry-worker.js')],
              {
                env: {
                  ...process.env,
                  DATABASE_URL: databaseUrl,
                  REDIS_URL: redisUrl,
                },
                stdio: 'ignore',
              },
            );
            const exited = once(child, 'exit');
            try {
              const deadline = Date.now() + 15000;
              while (
                (
                  await db.reservation.findUniqueOrThrow({
                    where: { id: data.id },
                  })
                ).status !== 'EXPIRED'
              ) {
                if (child.exitCode !== null || Date.now() > deadline)
                  throw new Error('Worker did not recover the due hold.');
                await new Promise((resolve) => setTimeout(resolve, 100));
              }
              expect(
                await db.showtimeSeat.count({
                  where: {
                    showtimeId: showtime.id,
                    status: 'AVAILABLE',
                    reservationId: null,
                  },
                }),
              ).toBe(2);
            } finally {
              child.kill(run === 0 ? 'SIGKILL' : 'SIGTERM');
              await exited;
            }
          }
        },
        40000,
      );
    });

    describe('booking creation and price snapshots', () => {
      async function holdSeats(maxPrices = false) {
        const { showtime, seats } = await reservationLayout();
        if (maxPrices) {
          await db.showtimeSeat.updateMany({
            where: { showtimeId: showtime.id },
            data: { priceMinor: 2_147_483_647 },
          });
        }
        const response = await reserve(
          showtime.id,
          seats.map(({ seatId }) => seatId),
        ).expect(201);
        const { id } = (response.body as { data: { id: string } }).data;
        return { reservationId: id, showtime, seats };
      }

      function createBooking(
        reservationId: string,
        key = randomUUID() as string,
        token = customerToken,
      ) {
        return request(app.getHttpServer())
          .post('/bookings')
          .set('Authorization', token)
          .set('Idempotency-Key', key)
          .send({ reservationId });
      }

      it('validates booking access, price fields, UUIDs, idempotency headers and pagination', async () => {
        const server = request(app.getHttpServer());
        const { reservationId } = await holdSeats();
        const body = { reservationId };
        await server.post('/bookings').send(body).expect(401);
        await server.get('/bookings').expect(401);
        await server.get(`/bookings/${reservationId}`).expect(401);
        for (const token of [staffToken, adminToken]) {
          await createBooking(reservationId, randomUUID(), token).expect(403);
          await server.get('/bookings').set('Authorization', token).expect(403);
          await server
            .get(`/bookings/${reservationId}`)
            .set('Authorization', token)
            .expect(403);
        }

        const post = () =>
          server.post('/bookings').set('Authorization', customerToken);
        await post().send(body).expect(400);
        await post()
          .set('Idempotency-Key', ['one', 'two'] as unknown as string)
          .send(body)
          .expect(400);
        await createBooking(reservationId, 'invalid,key').expect(400);
        await createBooking('invalid').expect(400);
        const key = randomUUID();
        const manipulated = await post()
          .set('Idempotency-Key', key)
          .send({ ...body, totalMinor: 1, discountMinor: 129_999 })
          .expect(400);
        expect(manipulated.body).toMatchObject({
          error: { code: 'VALIDATION_ERROR' },
        });
        expect(await db.booking.count({ where: { reservationId } })).toBe(0);
        expect(
          await db.idempotencyKey.count({
            where: { key, operation: 'booking.create' },
          }),
        ).toBe(0);
        await createBooking(reservationId.toUpperCase(), key).expect(201);
        for (const path of [
          '/bookings/invalid',
          '/bookings?limit=0',
          '/bookings?page=1&page=2',
          '/bookings?userId=other',
        ]) {
          await server
            .get(path)
            .set('Authorization', customerToken)
            .expect(400);
        }
      });

      it('uses reservation snapshots and keeps booking history and detail owner-scoped', async () => {
        const { reservationId, showtime, seats } = await holdSeats();
        const other = await createTestUser(UserRole.CUSTOMER);
        const server = request(app.getHttpServer());
        await db.showtimeSeat.updateMany({
          where: { showtimeId: showtime.id },
          data: { priceMinor: 1 },
        });
        const response = await createBooking(reservationId).expect(201);
        const body = response.body as {
          data: { id: string; items: unknown[] };
        };
        expect(body).toMatchObject({
          data: {
            reservationId,
            showtimeId: showtime.id,
            status: 'PENDING_PAYMENT',
            price: {
              subtotalMinor: 130_000,
              totalMinor: 130_000,
              currency: 'VND',
            },
            payment: null,
          },
        });
        expect(body.data.items).toHaveLength(2);
        for (const { seatId, priceMinor } of seats) {
          expect(body.data.items).toContainEqual(
            expect.objectContaining({ seatId, priceMinor, currency: 'VND' }),
          );
        }
        expect(
          await db.reservation.findUnique({ where: { id: reservationId } }),
        ).toMatchObject({ status: 'ACTIVE' });
        expect(
          await db.showtimeSeat.count({
            where: {
              showtimeId: showtime.id,
              reservationId,
              status: 'HELD',
              bookingId: null,
            },
          }),
        ).toBe(2);

        await db.showtimeSeat.updateMany({
          where: { showtimeId: showtime.id },
          data: { priceMinor: 999_000 },
        });
        await db.reservationItem.updateMany({
          where: { reservationId },
          data: { priceMinor: 222_000 },
        });
        const detailPath = `/bookings/${body.data.id}`;
        const detail = await server
          .get(detailPath)
          .set('Authorization', customerToken)
          .expect(200);
        expect(detail.body).toEqual(body);
        for (const path of [detailPath, `/bookings/${randomUUID()}`]) {
          const hidden = await server
            .get(path)
            .set('Authorization', other.token)
            .expect(404);
          expect(hidden.body).toMatchObject({
            error: {
              code: 'RESOURCE_NOT_FOUND',
              message: 'Booking not found.',
            },
          });
        }

        const newest = await holdSeats();
        const latest = await createBooking(newest.reservationId).expect(201);
        const history = await server
          .get('/bookings?limit=1')
          .set('Authorization', customerToken)
          .expect(200);
        expect(history.body).toMatchObject({
          data: [{ reservationId: newest.reservationId }],
          meta: { page: 1, limit: 1 },
        });
        const older = await server
          .get('/bookings?page=2&limit=1')
          .set('Authorization', customerToken)
          .expect(200);
        expect(older.body).toMatchObject({
          data: [
            {
              id: body.data.id,
              price: { totalMinor: 130_000, currency: 'VND' },
            },
          ],
        });
        expect((history.body as { data: unknown[] }).data).toHaveLength(1);
        expect(latest.body).toMatchObject({
          data: { reservationId: newest.reservationId },
        });
        const otherHistory = await server
          .get('/bookings')
          .set('Authorization', other.token)
          .expect(200);
        expect(otherHistory.body).toEqual({
          data: [],
          meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
        });
      });

      it('stores and returns exact totals above the seat price INTEGER limit', async () => {
        const { reservationId } = await holdSeats(true);
        const response = await createBooking(reservationId).expect(201);
        expect(response.body).toMatchObject({
          data: {
            price: {
              subtotalMinor: 4_294_967_294,
              totalMinor: 4_294_967_294,
              currency: 'VND',
            },
          },
        });
        expect(
          await db.booking.findUnique({ where: { reservationId } }),
        ).toMatchObject({ totalMinor: 4_294_967_294n });
      });

      it('rejects other owners, missing, released, expired, non-active and lost holds', async () => {
        const server = request(app.getHttpServer());
        const other = await createTestUser(UserRole.CUSTOMER);
        const released = await holdSeats();
        const expired = await holdSeats();
        const processed = await holdSeats();
        const pending = await holdSeats();
        const lost = await holdSeats();
        const closed = await holdSeats();
        const releasePath = `/reservations/${released.reservationId}/release`;
        await server
          .post(releasePath)
          .set('Authorization', customerToken)
          .expect(200);
        await db.$executeRaw`
          UPDATE reservations SET expires_at = clock_timestamp()
          WHERE id = ${expired.reservationId}::uuid
        `;
        await db.reservation.update({
          where: { id: processed.reservationId },
          data: { status: 'EXPIRED' },
        });
        await db.reservation.update({
          where: { id: pending.reservationId },
          data: { status: 'PAYMENT_PENDING' },
        });
        await db.showtimeSeat.update({
          where: { id: lost.seats[0].id },
          data: { reservationId: null, status: 'AVAILABLE' },
        });
        await db.showtime.update({
          where: { id: closed.showtime.id },
          data: { status: 'CANCELLED' },
        });

        for (const id of [released.reservationId, randomUUID()]) {
          const hidden = await createBooking(
            id,
            randomUUID(),
            other.token,
          ).expect(404);
          expect(hidden.body).toMatchObject({
            error: {
              code: 'RESOURCE_NOT_FOUND',
              message: 'Reservation not found.',
            },
          });
        }
        for (const [reservationId, code] of [
          [released.reservationId, 'CONFLICT'],
          [expired.reservationId, 'RESERVATION_EXPIRED'],
          [processed.reservationId, 'RESERVATION_EXPIRED'],
          [pending.reservationId, 'CONFLICT'],
          [lost.reservationId, 'SEAT_UNAVAILABLE'],
          [closed.reservationId, 'SHOWTIME_CLOSED'],
        ]) {
          const key = randomUUID();
          const response = await createBooking(reservationId, key).expect(409);
          expect(response.body).toMatchObject({ error: { code } });
          const retry = await createBooking(reservationId, key).expect(409);
          expect(retry.body).toMatchObject({ error: { code } });
          expect(await db.booking.count({ where: { reservationId } })).toBe(0);
        }
      });

      it('converges concurrent identical requests and replays the original result after release', async () => {
        const { reservationId } = await holdSeats();
        const second = await holdSeats();
        const key = randomUUID();
        const results = await Promise.all(
          Array.from({ length: 12 }, () =>
            createBooking(reservationId, key).expect(201),
          ),
        );
        for (const response of results)
          expect(response.body).toEqual(results[0].body);
        expect(await db.booking.count({ where: { reservationId } })).toBe(1);
        expect(
          await db.bookingItem.count({ where: { booking: { reservationId } } }),
        ).toBe(2);
        expect(
          await db.idempotencyKey.count({
            where: {
              principal: customerId,
              operation: 'booking.create',
              key,
              status: 'COMPLETED',
            },
          }),
        ).toBe(1);
        const server = request(app.getHttpServer());
        await server
          .post(`/reservations/${reservationId}/release`)
          .set('Authorization', customerToken)
          .expect(200);
        const replay = await createBooking(reservationId, key).expect(201);
        expect(replay.body).toEqual(results[0].body);
        const conflict = await createBooking(second.reservationId, key).expect(
          409,
        );
        expect(conflict.body).toMatchObject({
          error: { code: 'IDEMPOTENCY_KEY_REUSED' },
        });
        expect(
          await db.booking.count({
            where: { reservationId: second.reservationId },
          }),
        ).toBe(0);

        const other = await createTestUser(UserRole.CUSTOMER);
        await createBooking(reservationId, key, other.token).expect(404);
        const third = await reservationLayout();
        await reserve(third.showtime.id, [third.seats[0].seatId], key).expect(
          201,
        );
      });

      it('permits a single booking even when concurrent requests use different keys', async () => {
        const { reservationId } = await holdSeats();
        const results = await Promise.all(
          Array.from({ length: 12 }, () => createBooking(reservationId)),
        );
        expect(results.filter(({ status }) => status === 201)).toHaveLength(1);
        for (const result of results.filter(({ status }) => status !== 201)) {
          expect(result.status).toBe(409);
          expect(result.body).toMatchObject({
            error: { code: 'BOOKING_ALREADY_EXISTS' },
          });
        }
        expect(await db.booking.count({ where: { reservationId } })).toBe(1);
        expect(
          await db.bookingItem.count({ where: { booking: { reservationId } } }),
        ).toBe(2);
      });

      it('waits for a competing release to commit before validating the hold', async () => {
        const { reservationId, showtime } = await holdSeats();
        const locked = deferred();
        const finish = deferred();
        const releasing = db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM showtimes WHERE id = ${showtime.id}::uuid FOR UPDATE`;
          await tx.reservation.update({
            where: { id: reservationId },
            data: { status: 'CANCELLED' },
          });
          await tx.showtimeSeat.updateMany({
            where: { reservationId },
            data: { reservationId: null, status: 'AVAILABLE' },
          });
          locked.resolve();
          await finish.promise;
        });
        let pending: Promise<request.Response> | undefined;
        try {
          await Promise.race([locked.promise, releasing]);
          pending = createBooking(reservationId).then((response) => response);
          for (let attempt = 0; ; attempt++) {
            const [row] = await db.$queryRaw<{ waiting: boolean }[]>`
              SELECT EXISTS (
                SELECT 1 FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock'
                  AND query LIKE '%JOIN reservations r%' AND query LIKE '%FOR UPDATE OF s%'
              ) AS waiting
            `;
            if (row.waiting) break;
            if (attempt === 75)
              throw new Error('Booking did not wait for the release.');
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
        } finally {
          finish.resolve();
          await releasing;
        }
        const result = await pending;
        expect(result).toMatchObject({
          status: 409,
          body: { error: { code: 'CONFLICT' } },
        });
        expect(await db.booking.count({ where: { reservationId } })).toBe(0);
      });
    });

    describe('transactional voucher redemption', () => {
      function definition() {
        return {
          code: `V-${randomUUID()}`.toUpperCase(),
          discountType: 'FIXED_AMOUNT' as const,
          discountValue: 20_000,
          startsAt: new Date(Date.now() - 3_600_000).toISOString(),
          endsAt: new Date(Date.now() + 3_600_000).toISOString(),
          usageLimit: 1,
        };
      }

      async function bookableHold(token = customerToken, large = false) {
        const { showtime, seats } = await reservationLayout();
        if (large) {
          await db.showtimeSeat.updateMany({
            where: { showtimeId: showtime.id },
            data: { priceMinor: 2_147_483_647 },
          });
        }
        const response = await reserve(
          showtime.id,
          seats.map(({ seatId }) => seatId),
          randomUUID(),
          token,
        ).expect(201);
        const { id } = (response.body as { data: { id: string } }).data;
        return { id, showtime, seats };
      }

      function applyVoucher(
        reservationId: string,
        voucherCode: string,
        key = randomUUID() as string,
        token = customerToken,
      ) {
        return request(app.getHttpServer())
          .post('/bookings')
          .set('Authorization', token)
          .set('Idempotency-Key', key)
          .send({ reservationId, voucherCode });
      }

      it('limits management to admins and validates edits and normalized code uniqueness', async () => {
        const server = request(app.getHttpServer());
        const url = '/admin/vouchers';
        const input = {
          ...definition(),
          code: `ƯU ĐÃI ${randomUUID()}`.toUpperCase(),
        };
        await server.post(url).send(input).expect(401);
        for (const token of [customerToken, staffToken]) {
          await server
            .post(url)
            .set('Authorization', token)
            .send(input)
            .expect(403);
          await server.get(url).set('Authorization', token).expect(403);
          await server
            .get(`${url}/${randomUUID()}`)
            .set('Authorization', token)
            .expect(403);
          await server
            .patch(`${url}/${randomUUID()}`)
            .set('Authorization', token)
            .send({ isActive: false })
            .expect(403);
        }
        const create = () => server.post(url).set('Authorization', adminToken);
        const created = await create()
          .send({ ...input, code: ` ${input.code.toLowerCase()} ` })
          .expect(201);
        expect(created.body).toMatchObject({
          data: { code: input.code, usageCount: 0, isActive: true },
        });
        const path = `${url}/${(created.body as { data: { id: string } }).data.id}`;
        const patch = () => server.patch(path).set('Authorization', adminToken);
        const duplicate = await create().send(input).expect(409);
        expect(duplicate.body).toMatchObject({
          error: { code: 'VOUCHER_CODE_EXISTS' },
        });
        await create()
          .send({ ...input, code: '   ' })
          .expect(400);
        await create()
          .send({ ...input, usageCount: 123 })
          .expect(400);
        await create()
          .send({ ...input, startsAt: '2026-12-14T00:00:00' })
          .expect(400);
        const badWindow = await patch()
          .send({ endsAt: input.startsAt })
          .expect(400);
        expect(badWindow.body).toMatchObject({
          error: { code: 'INVALID_VOUCHER_WINDOW' },
        });
        const badPercentage = await patch()
          .send({ discountType: 'PERCENTAGE', discountValue: 101 })
          .expect(400);
        expect(badPercentage.body).toMatchObject({
          error: { code: 'INVALID_VOUCHER_DISCOUNT' },
        });
        await patch()
          .send({ isActive: false, usageLimit: null, maxDiscountMinor: null })
          .expect(200);
        const detail = await server
          .get(path)
          .set('Authorization', adminToken)
          .expect(200);
        expect(detail.body).toMatchObject({
          data: { code: input.code, isActive: false, usageLimit: null },
        });
        const list = await server
          .get(`${url}?limit=1`)
          .set('Authorization', adminToken)
          .expect(200);
        expect(list.body).toMatchObject({
          data: [{ code: input.code }],
          meta: { page: 1, limit: 1 },
        });
      });

      it('computes capped percentage pricing and snapshots the rule despite edits, while replaying a normalized code', async () => {
        const hold = await bookableHold();
        const voucher = await db.voucher.create({
          data: {
            ...definition(),
            discountType: 'PERCENTAGE',
            discountValue: 15,
            maxDiscountMinor: 10_000,
            minimumSpendMinor: 130_000,
          },
        });
        const server = request(app.getHttpServer());
        const key = randomUUID();
        await server
          .post('/bookings')
          .set('Authorization', customerToken)
          .set('Idempotency-Key', key)
          .send({
            reservationId: hold.id,
            voucherCode: voucher.code,
            discountMinor: 1,
          })
          .expect(400);
        const created = await applyVoucher(
          hold.id,
          ` ${voucher.code.toLowerCase()} `,
          key,
        ).expect(201);
        expect(created.body).toMatchObject({
          data: {
            price: {
              subtotalMinor: 130_000,
              discountMinor: 10_000,
              totalMinor: 120_000,
              currency: 'VND',
            },
            voucher: {
              rule: {
                code: voucher.code,
                discountType: 'PERCENTAGE',
                discountValue: 15,
                maxDiscountMinor: 10_000,
                minimumSpendMinor: 130_000,
              },
            },
          },
        });
        const id = (created.body as { data: { id: string } }).data.id;
        const changed = await server
          .patch(`/admin/vouchers/${voucher.id}`)
          .set('Authorization', adminToken)
          .send({
            code: definition().code,
            maxDiscountMinor: 1,
            isActive: false,
          })
          .expect(200);
        expect(changed.body).toMatchObject({ data: { usageCount: 1 } });
        const detail = await server
          .get(`/bookings/${id}`)
          .set('Authorization', customerToken)
          .expect(200);
        expect(detail.body).toEqual(created.body);
        const replay = await applyVoucher(hold.id, voucher.code, key).expect(
          201,
        );
        expect(replay.body).toEqual(created.body);
        const conflict = await applyVoucher(
          hold.id,
          definition().code,
          key,
        ).expect(409);
        expect(conflict.body).toMatchObject({
          error: { code: 'IDEMPOTENCY_KEY_REUSED' },
        });
        expect(
          await db.voucherRedemption.count({
            where: { voucherId: voucher.id },
          }),
        ).toBe(1);
      });

      it('rounds percentage discounts down in VND and supports exact totals of zero and large discounts', async () => {
        const rounded = await db.voucher.create({
          data: {
            ...definition(),
            discountType: 'PERCENTAGE',
            discountValue: 25,
          },
        });
        const layout = await reservationLayout();
        await db.showtimeSeat.update({
          where: { id: layout.seats[0].id },
          data: { priceMinor: 101 },
        });
        const hold = await reserve(layout.showtime.id, [
          layout.seats[0].seatId,
        ]).expect(201);
        const result = await applyVoucher(
          (hold.body as { data: { id: string } }).data.id,
          rounded.code,
        ).expect(201);
        expect(result.body).toMatchObject({
          data: {
            price: { subtotalMinor: 101, discountMinor: 25, totalMinor: 76 },
          },
        });

        const zero = await db.voucher.create({
          data: {
            ...definition(),
            discountType: 'PERCENTAGE',
            discountValue: 100,
          },
        });
        const large = await bookableHold(customerToken, true);
        const free = await applyVoucher(large.id, zero.code).expect(201);
        expect(free.body).toMatchObject({
          data: {
            status: 'PENDING_PAYMENT',
            price: {
              subtotalMinor: 4_294_967_294,
              discountMinor: 4_294_967_294,
              totalMinor: 0,
            },
          },
        });
        expect(
          await db.voucherRedemption.findFirst({
            where: { voucherId: zero.id },
          }),
        ).toMatchObject({ amountMinor: 4_294_967_294n });

        const cappedFixed = await db.voucher.create({
          data: {
            ...definition(),
            discountValue: 200_000,
            maxDiscountMinor: 50_000,
          },
        });
        const cappedHold = await bookableHold();
        const capped = await applyVoucher(
          cappedHold.id,
          cappedFixed.code,
        ).expect(201);
        expect(capped.body).toMatchObject({
          data: { price: { discountMinor: 50_000, totalMinor: 80_000 } },
        });
        const oversized = await db.voucher.create({
          data: { ...definition(), discountValue: 200_000 },
        });
        const fixedHold = await bookableHold();
        const fixed = await applyVoucher(fixedHold.id, oversized.code).expect(
          201,
        );
        expect(fixed.body).toMatchObject({
          data: { price: { discountMinor: 130_000, totalMinor: 0 } },
        });
      });

      it('documents distinct invalid voucher outcomes and leaves the hold and quota unchanged', async () => {
        const hold = await bookableHold();
        const input = definition();
        const inactive = await db.voucher.create({
          data: { ...input, isActive: false },
        });
        const future = await db.voucher.create({
          data: {
            ...definition(),
            startsAt: new Date(Date.now() + 60_000),
            endsAt: new Date(Date.now() + 120_000),
          },
        });
        const expired = await db.voucher.create({
          data: {
            ...definition(),
            startsAt: new Date(Date.now() - 120_000),
            endsAt: new Date(Date.now() - 60_000),
          },
        });
        const minimum = await db.voucher.create({
          data: { ...definition(), minimumSpendMinor: 130_001 },
        });
        const missing = await applyVoucher(hold.id, definition().code).expect(
          404,
        );
        expect(missing.body).toMatchObject({
          error: { code: 'VOUCHER_NOT_FOUND' },
        });
        for (const voucher of [inactive, future, expired, minimum]) {
          const result = await applyVoucher(hold.id, voucher.code).expect(409);
          expect(result.body).toMatchObject({
            error: {
              code:
                voucher === minimum
                  ? 'VOUCHER_MINIMUM_SPEND'
                  : 'VOUCHER_INACTIVE',
            },
          });
          expect(
            await db.voucher.findUnique({ where: { id: voucher.id } }),
          ).toMatchObject({ usageCount: 0 });
        }
        expect(
          await db.booking.count({ where: { reservationId: hold.id } }),
        ).toBe(0);
        expect(
          await db.showtimeSeat.count({
            where: { reservationId: hold.id, status: 'HELD' },
          }),
        ).toBe(2);
      });

      it('allows exactly one final use across different showtimes and customers', async () => {
        const other = await createTestUser(UserRole.CUSTOMER);
        const [first, second, voucher] = await Promise.all([
          bookableHold(),
          bookableHold(other.token),
          db.voucher.create({ data: definition() }),
        ]);
        const results = await Promise.all([
          applyVoucher(first.id, voucher.code),
          applyVoucher(second.id, voucher.code, randomUUID(), other.token),
        ]);
        expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
        const loser = results.find(({ status }) => status === 409);
        expect(loser?.body).toMatchObject({
          error: { code: 'VOUCHER_EXHAUSTED' },
        });
        expect(
          await db.voucher.findUnique({ where: { id: voucher.id } }),
        ).toMatchObject({ usageCount: 1 });
        expect(
          await db.voucherRedemption.count({
            where: { voucherId: voucher.id },
          }),
        ).toBe(1);
        expect(
          await db.booking.count({
            where: { reservationId: { in: [first.id, second.id] } },
          }),
        ).toBe(1);
      });

      it('checks hold expiry after waiting for the voucher lock', async () => {
        const hold = await bookableHold();
        const voucher = await db.voucher.create({ data: definition() });
        const locked = deferred();
        const unlock = deferred();
        const blocker = db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM vouchers WHERE id = ${voucher.id}::uuid FOR UPDATE`;
          locked.resolve();
          await unlock.promise;
        });
        let pending: Promise<request.Response> | undefined;
        try {
          await Promise.race([locked.promise, blocker]);
          await db.$executeRaw`
            UPDATE reservations SET expires_at = clock_timestamp() + interval '1 second'
            WHERE id = ${hold.id}::uuid
          `;
          pending = applyVoucher(hold.id, voucher.code).then(
            (response) => response,
          );
          for (let attempt = 0; ; attempt++) {
            const [row] = await db.$queryRaw<{ waiting: boolean }[]>`
              SELECT EXISTS (
                SELECT 1 FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock'
                  AND query LIKE '%SELECT id FROM vouchers WHERE code =%'
              ) AS waiting
            `;
            if (row.waiting) break;
            if (attempt === 75)
              throw new Error('Booking did not wait for the voucher lock.');
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          await db.$queryRaw`
            SELECT pg_sleep(greatest(extract(epoch FROM (expires_at - clock_timestamp())), 0))::text
            FROM reservations WHERE id = ${hold.id}::uuid
          `;
        } finally {
          unlock.resolve();
          await blocker;
        }
        expect(await pending).toMatchObject({
          status: 409,
          body: { error: { code: 'RESERVATION_EXPIRED' } },
        });
        expect(
          await db.booking.count({ where: { reservationId: hold.id } }),
        ).toBe(0);
        expect(
          await db.voucher.findUnique({ where: { id: voucher.id } }),
        ).toMatchObject({ usageCount: 0 });
      });

      it('returns the quota only once on release and preserves the historical booking discount', async () => {
        const voucher = await db.voucher.create({
          data: { ...definition(), usageLimit: 2 },
        });
        const [first, second, replacement] = await Promise.all([
          bookableHold(),
          bookableHold(),
          bookableHold(),
        ]);
        const oldBooking = await applyVoucher(first.id, voucher.code).expect(
          201,
        );
        await applyVoucher(second.id, voucher.code).expect(201);
        const server = request(app.getHttpServer());
        const quotaEdit = await server
          .patch(`/admin/vouchers/${voucher.id}`)
          .set('Authorization', adminToken)
          .send({ usageLimit: 1 })
          .expect(409);
        expect(quotaEdit.body).toMatchObject({
          error: { code: 'VOUCHER_LIMIT_BELOW_USAGE' },
        });
        const release = () =>
          server
            .post(`/reservations/${first.id}/release`)
            .set('Authorization', customerToken);
        await Promise.all([release().expect(200), release().expect(200)]);
        expect(
          await db.voucher.findUnique({ where: { id: voucher.id } }),
        ).toMatchObject({ usageCount: 1 });
        expect(
          await db.voucherRedemption.count({
            where: { voucherId: voucher.id, releasedAt: { not: null } },
          }),
        ).toBe(1);
        await applyVoucher(replacement.id, voucher.code).expect(201);
        const { id } = (oldBooking.body as { data: { id: string } }).data;
        const detail = await server
          .get(`/bookings/${id}`)
          .set('Authorization', customerToken)
          .expect(200);
        expect(detail.body).toEqual(oldBooking.body);
        await release().expect(200);
        expect(
          await db.voucher.findUnique({ where: { id: voucher.id } }),
        ).toMatchObject({ usageCount: 2 });
      });

      it('restores overdue active holds during worker scans without restoring payment-pending uses', async () => {
        const voucher = await db.voucher.create({
          data: { ...definition(), usageLimit: 2 },
        });
        const [due, protectedHold] = await Promise.all([
          bookableHold(),
          bookableHold(),
        ]);
        await applyVoucher(due.id, voucher.code).expect(201);
        await applyVoucher(protectedHold.id, voucher.code).expect(201);
        await db.reservation.update({
          where: { id: protectedHold.id },
          data: { status: 'PAYMENT_PENDING' },
        });
        await db.reservation.updateMany({
          where: { id: { in: [due.id, protectedHold.id] } },
          data: { expiresAt: new Date(0) },
        });
        await Promise.all([expireDueBatch(db), expireDueBatch(db)]);
        const redemptions = await db.voucherRedemption.findMany({
          where: { voucherId: voucher.id },
          select: {
            booking: { select: { reservationId: true } },
            releasedAt: true,
          },
        });
        expect(redemptions).toHaveLength(2);
        expect(
          redemptions.find(({ booking }) => booking.reservationId === due.id)
            ?.releasedAt,
        ).toBeInstanceOf(Date);
        expect(
          redemptions.find(
            ({ booking }) => booking.reservationId === protectedHold.id,
          )?.releasedAt,
        ).toBeNull();
        expect(
          await db.voucher.findUnique({ where: { id: voucher.id } }),
        ).toMatchObject({ usageCount: 1 });
      });

      it('restores quota when a reservation request reclaims expired inventory', async () => {
        const voucher = await db.voucher.create({ data: definition() });
        const hold = await bookableHold();
        await applyVoucher(hold.id, voucher.code).expect(201);
        await db.reservation.update({
          where: { id: hold.id },
          data: { expiresAt: new Date(0) },
        });
        const replacement = await reserve(hold.showtime.id, [
          hold.seats[0].seatId,
        ]).expect(201);
        expect(
          await db.voucher.findUnique({ where: { id: voucher.id } }),
        ).toMatchObject({ usageCount: 0 });
        await applyVoucher(
          (replacement.body as { data: { id: string } }).data.id,
          voucher.code,
        ).expect(201);
        expect(
          await db.voucherRedemption.count({
            where: { voucherId: voucher.id, releasedAt: null },
          }),
        ).toBe(1);
      });
    });

    describe('payment start and hold protection', () => {
      beforeEach(() => {
        jest.replaceProperty(process, 'env', {
          ...process.env,
          NODE_ENV: 'test',
          MOCK_PAYMENT_WEBHOOK_SECRET:
            'payment-start-e2e-fixture-secret-more-than-32-bytes',
          PAYMENT_RECONCILIATION_TIMEOUT_MINUTES: '30',
        });
      });

      afterEach(() => jest.restoreAllMocks());

      async function createPayableBooking({
        zero = false,
        large = false,
      } = {}) {
        const { showtime, seats } = await reservationLayout();
        if (large) {
          await db.showtimeSeat.updateMany({
            where: { showtimeId: showtime.id },
            data: { priceMinor: 2_147_483_647 },
          });
        }
        const hold = await reserve(
          showtime.id,
          seats.map(({ seatId }) => seatId),
        ).expect(201);
        const reservationId = (hold.body as { data: { id: string } }).data.id;
        const voucher = zero
          ? await db.voucher.create({
              data: {
                code: `ZERO-${randomUUID()}`.toUpperCase(),
                discountType: 'PERCENTAGE',
                discountValue: 100,
                startsAt: new Date(Date.now() - 60_000),
                endsAt: new Date(Date.now() + 600_000),
              },
            })
          : undefined;
        const response = await request(app.getHttpServer())
          .post('/bookings')
          .set('Authorization', customerToken)
          .set('Idempotency-Key', randomUUID())
          .send({ reservationId, voucherCode: voucher?.code })
          .expect(201);
        return {
          bookingId: (response.body as { data: { id: string } }).data.id,
          reservationId,
          showtime,
        };
      }

      function startPayment(
        bookingId: string,
        body: object = {},
        key = randomUUID() as string,
        token = customerToken,
      ) {
        return request(app.getHttpServer())
          .post(`/bookings/${bookingId}/payment`)
          .set('Authorization', token)
          .set('Idempotency-Key', key)
          .send(body);
      }

      it('validates the request and blocks foreign, expired, and released bookings', async () => {
        const first = await createPayableBooking();
        const second = await createPayableBooking();
        const other = await createTestUser(UserRole.CUSTOMER);
        const server = request(app.getHttpServer());
        await server
          .post(`/bookings/${first.bookingId}/payment`)
          .send({})
          .expect(401);
        await server
          .post(`/bookings/${first.bookingId}/payment`)
          .set('Authorization', customerToken)
          .send({})
          .expect(400);
        await startPayment(
          first.bookingId,
          {},
          randomUUID(),
          staffToken,
        ).expect(403);
        await startPayment('invalid').expect(400);
        await startPayment(first.bookingId, { amountMinor: 0 }).expect(400);
        await startPayment(first.bookingId, { scenario: 'WRONG' }).expect(400);
        for (const id of [first.bookingId, randomUUID()]) {
          const hidden = await startPayment(
            id,
            {},
            randomUUID(),
            other.token,
          ).expect(404);
          expect(hidden.body).toMatchObject({
            error: { code: 'RESOURCE_NOT_FOUND' },
          });
        }
        await db.reservation.update({
          where: { id: first.reservationId },
          data: { expiresAt: new Date(0) },
        });
        await server
          .post(`/reservations/${second.reservationId}/release`)
          .set('Authorization', customerToken)
          .expect(200);
        expect(
          (await startPayment(first.bookingId).expect(409)).body,
        ).toMatchObject({ error: { code: 'RESERVATION_EXPIRED' } });
        expect(
          (await startPayment(second.bookingId).expect(409)).body,
        ).toMatchObject({ error: { code: 'PAYMENT_NOT_STARTABLE' } });
        expect(
          await db.payment.count({
            where: { bookingId: { in: [first.bookingId, second.bookingId] } },
          }),
        ).toBe(0);
      });

      it('protects and commits the hold before gateway submission, preserving exact large totals', async () => {
        const hold = await createPayableBooking({ large: true });
        const seen = deferred();
        const finish = deferred();
        const stub = jest
          .spyOn(MockPaymentGateway.prototype, 'start')
          .mockImplementationOnce(async (payment) => {
            seen.resolve();
            await finish.promise;
            return {
              provider: 'mock',
              providerReference: mockPaymentReference(payment.attemptId),
              bookingId: payment.bookingId,
              amountMinor: payment.amountMinor,
              currency: payment.currency,
              status: 'OUTCOME_UNKNOWN',
            };
          });
        const key = randomUUID();
        const pending = startPayment(
          hold.bookingId,
          { scenario: 'TIMEOUT' },
          key,
        ).then((response) => response);
        try {
          await Promise.race([seen.promise, pending]);
          expect(stub).toHaveBeenCalledTimes(1);
          expect(stub.mock.calls[0][0].amountMinor).toBe(4_294_967_294n);
          await db.$queryRaw`SELECT id FROM showtimes WHERE id = ${hold.showtime.id}::uuid FOR UPDATE NOWAIT`;
          const attempt = await db.payment.findFirstOrThrow({
            where: { bookingId: hold.bookingId },
          });
          expect(attempt.amountMinor).toBe(4_294_967_294n);
          expect(
            attempt.reconciliationDeadline!.getTime() -
              attempt.createdAt.getTime(),
          ).toBe(30 * 60_000);
          expect(
            await db.reservation.findUnique({
              where: { id: hold.reservationId },
            }),
          ).toMatchObject({ status: 'PAYMENT_PENDING' });

          await db.reservation.update({
            where: { id: hold.reservationId },
            data: { expiresAt: new Date(0) },
          });
          await expireDueBatch(db);
          const released = await request(app.getHttpServer())
            .post(`/reservations/${hold.reservationId}/release`)
            .set('Authorization', customerToken)
            .expect(409);
          expect(released.body).toMatchObject({ error: { code: 'CONFLICT' } });
          expect(
            await db.showtimeSeat.count({
              where: { reservationId: hold.reservationId, status: 'HELD' },
            }),
          ).toBe(2);

          const concurrent = await startPayment(
            hold.bookingId,
            { scenario: 'TIMEOUT' },
            key,
          ).expect(409);
          expect(concurrent.body).toMatchObject({
            error: { code: 'IDEMPOTENCY_IN_PROGRESS' },
          });
        } finally {
          finish.resolve();
        }
        const response = await pending;
        expect(response.status).toBe(201);
        expect(response.body).toMatchObject({
          data: {
            status: 'OUTCOME_UNKNOWN',
            amountMinor: 4_294_967_294,
            provider: 'mock',
          },
        });
        const replay = await startPayment(
          hold.bookingId,
          { scenario: 'TIMEOUT' },
          key,
        ).expect(201);
        expect(replay.body).toEqual(response.body);
        expect(
          (await startPayment(hold.bookingId, {}, key).expect(409)).body,
        ).toMatchObject({
          error: { code: 'IDEMPOTENCY_KEY_REUSED' },
        });
        await startPayment(hold.bookingId).expect(409);
        expect(
          await db.payment.count({ where: { bookingId: hold.bookingId } }),
        ).toBe(1);
        expect(
          await db.payment.findFirst({ where: { bookingId: hold.bookingId } }),
        ).toMatchObject({ status: 'TIMED_OUT' });
        expect(stub).toHaveBeenCalledTimes(1);
      });

      it('records an internal zero-VND result once and preserves seats for final confirmation', async () => {
        const hold = await createPayableBooking({ zero: true });
        delete process.env.MOCK_PAYMENT_WEBHOOK_SECRET;
        const gateway = jest.spyOn(MockPaymentGateway.prototype, 'start');
        const key = randomUUID();
        const response = await startPayment(hold.bookingId, {}, key).expect(
          201,
        );
        expect(response.body).toMatchObject({
          data: { provider: 'internal', amountMinor: 0, status: 'SUCCEEDED' },
        });
        const replay = await startPayment(
          hold.bookingId,
          { scenario: 'SUCCESS' },
          key,
        ).expect(201);
        expect(replay.body).toEqual(response.body);
        expect(gateway).not.toHaveBeenCalled();
        expect(
          await db.payment.count({ where: { bookingId: hold.bookingId } }),
        ).toBe(1);
        expect(
          await db.payment.findFirst({ where: { bookingId: hold.bookingId } }),
        ).toMatchObject({
          amountMinor: 0n,
          dispatchStartedAt: null,
          startStatus: 'SUCCEEDED',
          mockScenario: null,
        });
        expect(
          await db.booking.findUnique({ where: { id: hold.bookingId } }),
        ).toMatchObject({ status: 'PENDING_PAYMENT' });
        expect(
          await db.reservation.findUnique({
            where: { id: hold.reservationId },
          }),
        ).toMatchObject({ status: 'PAYMENT_PENDING' });
      });

      it('retains a verified gateway result without applying it to the booking', async () => {
        const hold = await createPayableBooking();
        const response = await startPayment(hold.bookingId, {
          scenario: 'FAILED',
        }).expect(201);
        expect(response.body).toMatchObject({
          data: { provider: 'mock', status: 'FAILED', amountMinor: 130_000 },
        });
        expect(
          await db.payment.findFirst({ where: { bookingId: hold.bookingId } }),
        ).toMatchObject({ status: 'PENDING', startStatus: 'FAILED' });
        expect(
          await db.reservation.findUnique({
            where: { id: hold.reservationId },
          }),
        ).toMatchObject({ status: 'PAYMENT_PENDING' });
      });

      it('treats an unverified gateway result and an interrupted dispatch as unknown', async () => {
        const hold = await createPayableBooking();
        const key = randomUUID();
        const gateway = jest
          .spyOn(MockPaymentGateway.prototype, 'start')
          .mockResolvedValueOnce({
            provider: 'mock',
            providerReference: 'wrong-reference',
            bookingId: hold.bookingId,
            currency: 'VND',
            amountMinor: 130_000n,
            status: 'SUCCEEDED',
          });
        const result = await startPayment(hold.bookingId, {}, key).expect(201);
        expect(result.body).toMatchObject({
          data: { status: 'OUTCOME_UNKNOWN' },
        });
        const id = (result.body as { data: { id: string } }).data.id;
        await db.payment.update({
          where: { id },
          data: {
            startStatus: null,
            status: 'PENDING',
            dispatchStartedAt: new Date(0),
          },
        });
        const recovered = await startPayment(hold.bookingId, {}, key).expect(
          201,
        );
        expect(recovered.body).toEqual(result.body);
        expect(gateway).toHaveBeenCalledTimes(1);
        expect(await db.payment.findUnique({ where: { id } })).toMatchObject({
          status: 'TIMED_OUT',
        });
      });

      it('rejects a corrupted total and leaves a retryable hold if the gateway is disabled', async () => {
        const hold = await createPayableBooking();
        await db.booking.update({
          where: { id: hold.bookingId },
          data: { totalMinor: 1n },
        });
        const corrupt = await startPayment(hold.bookingId).expect(409);
        expect(corrupt.body).toMatchObject({
          error: { code: 'PAYMENT_TOTAL_INVALID' },
        });
        await db.booking.update({
          where: { id: hold.bookingId },
          data: { totalMinor: 130_000n },
        });
        const key = randomUUID();
        const secret = process.env.MOCK_PAYMENT_WEBHOOK_SECRET;
        delete process.env.MOCK_PAYMENT_WEBHOOK_SECRET;
        await startPayment(hold.bookingId, {}, key).expect(503);
        expect(
          await db.payment.count({ where: { bookingId: hold.bookingId } }),
        ).toBe(0);
        expect(
          await db.reservation.findUnique({
            where: { id: hold.reservationId },
          }),
        ).toMatchObject({ status: 'ACTIVE' });
        process.env.MOCK_PAYMENT_WEBHOOK_SECRET = secret;
        await startPayment(hold.bookingId, {}, key).expect(201);
      });
    });

    describe('durable mock payment webhooks', () => {
      const webhookSecret =
        'payment-webhook-e2e-fixture-secret-more-than-32-bytes';
      const webhookUrl = '/webhooks/mock-payment';

      beforeEach(() => {
        jest.replaceProperty(process, 'env', {
          ...process.env,
          NODE_ENV: 'test',
          MOCK_PAYMENT_WEBHOOK_SECRET: webhookSecret,
        });
      });

      afterEach(() => jest.restoreAllMocks());

      async function attemptWithEvent() {
        const { showtime, seats } = await reservationLayout();
        const hold = await reserve(showtime.id, [seats[0].seatId]).expect(201);
        const reservationId = (hold.body as { data: { id: string } }).data.id;
        const server = request(app.getHttpServer());
        const booking = await server
          .post('/bookings')
          .set('Authorization', customerToken)
          .set('Idempotency-Key', randomUUID())
          .send({ reservationId })
          .expect(201);
        const bookingId = (booking.body as { data: { id: string } }).data.id;
        const paymentKey = randomUUID();
        await server
          .post(`/bookings/${bookingId}/payment`)
          .set('Authorization', customerToken)
          .set('Idempotency-Key', paymentKey)
          .send({})
          .expect(201);
        const payment = await db.payment.findFirstOrThrow({
          where: { bookingId },
        });
        const gateway = new MockPaymentGateway(
          loadMockPaymentConfig(),
          'DUPLICATE',
        );
        const [event, duplicate] = gateway.events({
          attemptId: payment.id,
          bookingId,
          amountMinor: payment.amountMinor,
          currency: payment.currency,
          submittedAt: payment.createdAt,
        });
        const eventId = `mock_${payment.id}_succeeded`;
        return {
          eventId,
          payment,
          paymentKey,
          reservationId,
          event,
          duplicate,
        };
      }

      function deliver(rawBody: string, signature: string, target = app) {
        return request(target.getHttpServer())
          .post(webhookUrl)
          .set('Content-Type', 'application/json')
          .set('X-Mock-Payment-Signature', signature)
          .send(rawBody);
      }

      function signBody(rawBody: string) {
        return createHmac('sha256', webhookSecret)
          .update(rawBody)
          .digest('hex');
      }

      (rateLimitRedisUrl ? it : it.skip)(
        'keeps payment idempotency and webhook deduplication after a throttled retry',
        async () => {
          const url = new URL(rateLimitRedisUrl!);
          if (
            url.protocol !== 'redis:' ||
            !['127.0.0.1', 'localhost'].includes(url.hostname)
          ) {
            throw new Error(
              'Use a disposable loopback Redis for rate-limit tests.',
            );
          }
          process.env.REDIS_URL = rateLimitRedisUrl;
          process.env.RATE_LIMIT_PAYMENT = '1/4';
          process.env.RATE_LIMIT_WEBHOOK = '1/4';
          const limiter = new RateLimitService({
            jwtSecret: randomUUID(),
            jwtAccessTokenTtlSeconds: 600,
            jwtRefreshTokenTtlDays: 7,
          });
          try {
            const sample = { ip: '192.0.2.254' } as Request;
            let ready = false;
            for (let attempt = 0; attempt < 40; attempt++) {
              if (
                (await limiter.consume('REGISTER', sample)) !== 'unavailable'
              ) {
                ready = true;
                break;
              }
              await new Promise((resolve) => setTimeout(resolve, 50));
            }
            expect(ready).toBe(true);
            const consume = allowRequests.consume;
            jest
              .spyOn(allowRequests, 'consume')
              .mockImplementation((policy, req) =>
                policy === 'PAYMENT' || policy === 'WEBHOOK'
                  ? limiter.consume(policy, req)
                  : consume(policy, req),
              );
            const { payment, paymentKey, eventId, event, duplicate } =
              await attemptWithEvent();
            const retryPayment = () =>
              request(app.getHttpServer())
                .post(`/bookings/${payment.bookingId}/payment`)
                .set('Authorization', customerToken)
                .set('Idempotency-Key', paymentKey)
                .send({});

            const limitedPayment = await retryPayment().expect(429);
            await deliver(event.rawBody, event.signature).expect(200);
            const limitedWebhook = await deliver(
              duplicate.rawBody,
              duplicate.signature,
            ).expect(429);
            const retryAfter = Math.max(
              Number(limitedPayment.headers['retry-after']),
              Number(limitedWebhook.headers['retry-after']),
            );
            expect(retryAfter).toBeGreaterThan(0);
            await new Promise((resolve) =>
              setTimeout(resolve, retryAfter * 1000),
            );
            const replay = await retryPayment().expect(201);
            expect(replay.body).toMatchObject({ data: { id: payment.id } });
            await deliver(duplicate.rawBody, duplicate.signature).expect(200, {
              received: true,
            });
            expect(
              await db.payment.count({
                where: { bookingId: payment.bookingId },
              }),
            ).toBe(1);
            expect(
              await db.paymentWebhook.count({
                where: { providerEventId: eventId },
              }),
            ).toBe(1);
          } finally {
            limiter.onModuleDestroy();
          }
        },
        15_000,
      );

      it('commits one receipt for concurrent duplicate deliveries without applying the payment', async () => {
        const { event, duplicate, eventId, payment, reservationId } =
          await attemptWithEvent();
        const received = await Promise.all(
          Array.from({ length: 12 }, (_, i) => {
            const message = i % 2 === 0 ? event : duplicate;
            return deliver(message.rawBody, message.signature).expect(200, {
              received: true,
            });
          }),
        );
        expect(received).toHaveLength(12);
        expect(
          await db.paymentWebhook.count({
            where: { providerEventId: eventId },
          }),
        ).toBe(1);
        expect(
          await db.paymentWebhook.findUnique({
            where: { providerEventId: eventId },
          }),
        ).toMatchObject({
          paymentId: payment.id,
          status: 'RECEIVED',
          signatureValid: true,
          processedAt: null,
          payload: {
            amountMinor: '50000',
            currency: 'VND',
            status: 'SUCCEEDED',
          },
        });
        expect(
          await db.payment.findUnique({ where: { id: payment.id } }),
        ).toEqual(payment);
        expect(
          await db.booking.findUnique({ where: { id: payment.bookingId } }),
        ).toMatchObject({ status: 'PENDING_PAYMENT' });
        expect(
          await db.reservation.findUnique({ where: { id: reservationId } }),
        ).toMatchObject({ status: 'PAYMENT_PENDING' });
      });

      it('quarantines bad signatures without consuming an authentic event ID or keeping the payload', async () => {
        const { event, eventId, payment } = await attemptWithEvent();
        const badBody = event.rawBody + '\n';
        const hash = createHash('sha256').update(badBody).digest('hex');
        for (let attempt = 0; attempt < 2; attempt++) {
          const bad = await deliver(badBody, event.signature).expect(401);
          expect(bad.body).toMatchObject({
            error: { code: 'WEBHOOK_SIGNATURE_INVALID' },
          });
        }
        const quarantineKey = `WEBHOOK_SIGNATURE_INVALID:${hash}`;
        expect(
          await db.paymentWebhook.count({ where: { quarantineKey } }),
        ).toBe(1);
        expect(
          await db.paymentWebhook.findUnique({ where: { quarantineKey } }),
        ).toMatchObject({
          providerEventId: null,
          paymentId: null,
          signatureValid: false,
          status: 'REJECTED',
          payload: { reason: 'WEBHOOK_SIGNATURE_INVALID', bodySha256: hash },
        });
        expect(
          await db.paymentWebhook.findUnique({
            where: { providerEventId: eventId },
          }),
        ).toBeNull();
        await deliver(event.rawBody, event.signature).expect(200);
        expect(
          await db.paymentWebhook.findUnique({
            where: { providerEventId: eventId },
          }),
        ).toMatchObject({ paymentId: payment.id });
      });

      it('rejects signed malformed payloads and enforces the transport boundary', async () => {
        for (const rawBody of [
          '{',
          '[]',
          '{"provider":"mock","untrusted":"secret marker"}',
        ]) {
          const response = await deliver(rawBody, signBody(rawBody)).expect(
            400,
          );
          expect(response.body).toMatchObject({
            error: { code: 'WEBHOOK_PAYLOAD_INVALID' },
          });
          const hash = createHash('sha256').update(rawBody).digest('hex');
          const receipt = await db.paymentWebhook.findUnique({
            where: { quarantineKey: `WEBHOOK_PAYLOAD_INVALID:${hash}` },
          });
          expect(receipt).toMatchObject({
            providerEventId: null,
            signatureValid: true,
            status: 'REJECTED',
            payload: { reason: 'WEBHOOK_PAYLOAD_INVALID', bodySha256: hash },
          });
          expect(JSON.stringify(receipt)).not.toContain('secret marker');
        }
        const server = request(app.getHttpServer());
        await server.post(webhookUrl).expect(400);
        await server
          .post(webhookUrl)
          .type('text/plain')
          .send('{"a":1}')
          .expect(415);
        await server
          .post(`${webhookUrl}?ignored=1`)
          .type('application/json')
          .send('{}')
          .expect(400);
        const oversized = '{"padding":"' + 'a'.repeat(100 * 1024) + '"}';
        await deliver(oversized, signBody(oversized)).expect(413);
      });

      it('quarantines signed amount, currency, reference and booking mismatches', async () => {
        const { event, eventId, payment } = await attemptWithEvent();
        const variations = [
          event.rawBody.replace('"amountMinor":"50000"', '"amountMinor":"1"'),
          event.rawBody.replace('"currency":"VND"', '"currency":"USD"'),
          event.rawBody.replace(
            `"providerReference":"mock_${payment.id}"`,
            `"providerReference":"mock_${randomUUID()}"`,
          ),
          event.rawBody.replace(
            `"bookingId":"${payment.bookingId}"`,
            `"bookingId":"${randomUUID()}"`,
          ),
        ];
        for (const rawBody of variations) {
          expect(rawBody).not.toBe(event.rawBody);
          const result = await deliver(rawBody, signBody(rawBody)).expect(400);
          expect(result.body).toMatchObject({
            error: { code: 'WEBHOOK_PAYMENT_MISMATCH' },
          });
          const hash = createHash('sha256').update(rawBody).digest('hex');
          expect(
            await db.paymentWebhook.findUnique({
              where: { quarantineKey: `WEBHOOK_PAYMENT_MISMATCH:${hash}` },
            }),
          ).toMatchObject({
            providerEventId: null,
            status: 'REJECTED',
            signatureValid: true,
          });
        }
        expect(
          await db.paymentWebhook.findUnique({
            where: { providerEventId: eventId },
          }),
        ).toBeNull();
        expect(
          await db.payment.findUnique({ where: { id: payment.id } }),
        ).toEqual(payment);
        await deliver(event.rawBody, event.signature).expect(200);
      });

      it('waits for the receipt insert before returning acknowledgement', async () => {
        const { event, eventId } = await attemptWithEvent();
        const locked = deferred();
        const unlock = deferred();
        const blocker = db.$transaction(async (tx) => {
          await tx.$executeRaw`LOCK TABLE payment_webhooks IN SHARE MODE`;
          locked.resolve();
          await unlock.promise;
        });
        let pending: Promise<request.Response> | undefined;
        try {
          await Promise.race([locked.promise, blocker]);
          pending = deliver(event.rawBody, event.signature).then(
            (response) => response,
          );
          for (let attempt = 0; ; attempt++) {
            const [row] = await db.$queryRaw<{ waiting: boolean }[]>`
              SELECT EXISTS (
                SELECT 1 FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock'
                  AND query LIKE '%INSERT%' AND query LIKE '%payment_webhooks%'
              ) AS waiting
            `;
            if (row.waiting) break;
            if (attempt === 75)
              throw new Error(
                'Webhook request did not wait for the receipt insert.',
              );
            await new Promise((resolve) => setTimeout(resolve, 20));
          }
          expect(
            await db.paymentWebhook.findUnique({
              where: { providerEventId: eventId },
            }),
          ).toBeNull();
        } finally {
          unlock.resolve();
          await blocker;
        }
        expect(await pending).toMatchObject({
          status: 200,
          body: { received: true },
        });
        expect(
          await db.paymentWebhook.findUnique({
            where: { providerEventId: eventId },
          }),
        ).toMatchObject({ status: 'RECEIVED' });
      });

      it('recovers the same receipt on redelivery to a fresh server instance', async () => {
        const { event, eventId } = await attemptWithEvent();
        await deliver(event.rawBody, event.signature).expect(200);
        const original = await db.paymentWebhook.findUniqueOrThrow({
          where: { providerEventId: eventId },
        });
        const originalDatabaseUrl = process.env.DATABASE_URL;
        process.env.DATABASE_URL = databaseUrl!;
        const restartedDb = new PrismaService();
        if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = originalDatabaseUrl;
        let restarted: NestExpressApplication | undefined;
        try {
          const fixture = await Test.createTestingModule({
            imports: [AppModule],
          })
            .overrideProvider(RateLimitService)
            .useValue(allowRequests)
            .overrideProvider(PrismaService)
            .useValue(restartedDb)
            .overrideProvider(AUTH_SETTINGS)
            .useValue({
              jwtSecret: secret,
              jwtAccessTokenTtlSeconds: 600,
              jwtRefreshTokenTtlDays: 7,
            })
            .compile();
          restarted = fixture.createNestApplication<NestExpressApplication>({
            bodyParser: false,
          });
          configureHttp(restarted);
          await restarted.init();
          await deliver(event.rawBody, event.signature, restarted).expect(200, {
            received: true,
          });
          expect(
            await restartedDb.paymentWebhook.findUnique({
              where: { providerEventId: eventId },
            }),
          ).toEqual(original);
        } finally {
          if (restarted) await restarted.close();
          else await restartedDb.$disconnect();
        }
      });
    });

    describe('payment application and reconciliation', () => {
      const webhookSecret =
        'payment-application-e2e-signing-secret-more-than-32-bytes';

      beforeEach(() => {
        jest.replaceProperty(process, 'env', {
          ...process.env,
          NODE_ENV: 'test',
          MOCK_PAYMENT_WEBHOOK_SECRET: webhookSecret,
          MOCK_PAYMENT_DELAY_MS: '600000',
          MOCK_PAYMENT_TIMEOUT_RESOLUTION_MS: 'never',
        });
      });

      afterEach(() => jest.restoreAllMocks());

      async function paidAttempt(
        scenario: 'SUCCESS' | 'TIMEOUT' | 'DELAYED' | 'INVALID' | 'FAILED',
        voucherType?: 'ZERO' | 'PARTIAL',
      ) {
        const { showtime, seats } = await reservationLayout();
        const hold = await reserve(
          showtime.id,
          seats.map(({ seatId }) => seatId),
        ).expect(201);
        const reservationId = (hold.body as { data: { id: string } }).data.id;
        const voucher = voucherType
          ? await db.voucher.create({
              data: {
                code: `APPLY-${randomUUID()}`.toUpperCase(),
                discountType:
                  voucherType === 'ZERO' ? 'PERCENTAGE' : 'FIXED_AMOUNT',
                discountValue: voucherType === 'ZERO' ? 100 : 25_000,
                usageLimit: 1,
                startsAt: new Date(Date.now() - 60_000),
                endsAt: new Date(Date.now() + 600_000),
              },
            })
          : undefined;
        const server = request(app.getHttpServer());
        const created = await server
          .post('/bookings')
          .set('Authorization', customerToken)
          .set('Idempotency-Key', randomUUID())
          .send({ reservationId, voucherCode: voucher?.code })
          .expect(201);
        const bookingId = (created.body as { data: { id: string } }).data.id;
        await server
          .post(`/bookings/${bookingId}/payment`)
          .set('Authorization', customerToken)
          .set('Idempotency-Key', randomUUID())
          .send({ scenario })
          .expect(201);
        const payment = await db.payment.findFirstOrThrow({
          where: { bookingId },
        });
        return { payment, reservationId, showtime, seats, voucher };
      }

      function deliver(
        payment: Awaited<ReturnType<typeof paidAttempt>>['payment'],
        status: 'SUCCEEDED' | 'FAILED',
        eventId: string,
        amountMinor = payment.amountMinor.toString(),
      ) {
        const rawBody = JSON.stringify({
          provider: payment.provider,
          providerReference: payment.providerReference,
          providerEventId: eventId,
          bookingId: payment.bookingId,
          amountMinor,
          currency: payment.currency,
          occurredAt: new Date().toISOString(),
          status,
        });
        const signature = createHmac('sha256', webhookSecret)
          .update(rawBody)
          .digest('hex');
        return request(app.getHttpServer())
          .post('/webhooks/mock-payment')
          .type('application/json')
          .set('X-Mock-Payment-Signature', signature)
          .send(rawBody);
      }

      function bookingDetail(bookingId: string, token = customerToken) {
        return request(app.getHttpServer())
          .get(`/bookings/${bookingId}`)
          .set('Authorization', token);
      }

      function issuedTickets(bookingId: string) {
        return db.ticket.findMany({
          where: { bookingItem: { bookingId } },
          orderBy: { bookingItem: { showtimeSeatId: 'asc' } },
        });
      }

      describe('booking cancellation', () => {
        const reason = 'Change of plans';

        it('uses PostgreSQL precision on both sides of the inclusive 60-minute cutoff', async () => {
          const startsAt = new Date('2026-12-16T10:00:00.000Z');
          const readings = [
            ['2026-12-16T08:59:59.999999Z', true],
            ['2026-12-16T09:00:00.000000Z', true],
            ['2026-12-16T09:00:00.000001Z', false],
            ['2026-12-16T09:00:00.000500Z', false],
          ] as const;
          for (const [timestamp, allowed] of readings) {
            const clock = await readCancellationClock(
              db,
              startsAt,
              Prisma.sql`${timestamp}::timestamptz`,
            );
            expect(clock.withinCutoff).toBe(allowed);
          }
        });

        function cancel(
          bookingId: string,
          key: string = randomUUID(),
          token = customerToken,
        ) {
          return request(app.getHttpServer())
            .post(`/bookings/${bookingId}/cancel`)
            .set('Authorization', token)
            .set('Idempotency-Key', key);
        }

        it('records a full net refund once under concurrent retries and makes the seats bookable again', async () => {
          const { payment, voucher, seats, showtime } = await paidAttempt(
            'TIMEOUT',
            'PARTIAL',
          );
          const { bookingId } = payment;
          await deliver(payment, 'SUCCEEDED', randomUUID()).expect(200);
          await reconcilePaymentBatch(db);
          const tickets = await issuedTickets(bookingId);
          expect(tickets).toHaveLength(2);
          const key = randomUUID();
          const results = await Promise.all(
            [key, key, randomUUID()].map((requestKey) =>
              cancel(bookingId, requestKey).send({ reason }).expect(200),
            ),
          );
          for (const response of results)
            expect(response.body).toEqual(results[0].body);
          expect(results[0].body).toMatchObject({
            data: {
              bookingId,
              status: 'CANCELLED',
              reason,
              refund: {
                amountMinor: 105_000,
                currency: 'VND',
                status: 'SIMULATED_REFUNDED',
              },
            },
          });
          await cancel(bookingId, key)
            .send({ reason: 'Different' })
            .expect(409)
            .expect(({ body }) => {
              expect(body).toMatchObject({
                error: { code: 'IDEMPOTENCY_KEY_REUSED' },
              });
            });
          expect(
            (
              await cancel(bookingId)
                .send({ reason: 'Later request' })
                .expect(200)
            ).body,
          ).toEqual(results[0].body);
          expect(
            await db.bookingCancellation.findMany({ where: { bookingId } }),
          ).toMatchObject([
            {
              actorId: customerId,
              reason,
              paymentId: payment.id,
              refundAmountMinor: 105_000n,
            },
          ]);
          expect(
            await db.voucher.findUniqueOrThrow({ where: { id: voucher!.id } }),
          ).toMatchObject({ usageCount: 0 });
          const redemption = await db.voucherRedemption.findUniqueOrThrow({
            where: { bookingId },
          });
          expect(redemption.amountMinor).toBe(25_000n);
          expect(redemption.releasedAt).toBeInstanceOf(Date);

          const other = await createTestUser(UserRole.CUSTOMER);
          const newHold = await reserve(
            showtime.id,
            seats.map(({ seatId }) => seatId),
            randomUUID(),
            other.token,
          ).expect(201);
          await deliver(payment, 'SUCCEEDED', randomUUID()).expect(200);
          await deliver(payment, 'FAILED', randomUUID()).expect(200);
          await reconcilePaymentBatch(db);
          const newReservationId = (newHold.body as { data: { id: string } })
            .data.id;
          expect(
            await db.showtimeSeat.count({
              where: {
                showtimeId: showtime.id,
                reservationId: newReservationId,
                status: 'HELD',
              },
            }),
          ).toBe(2);
          const detail = await bookingDetail(bookingId).expect(200);
          expect(detail.body).toMatchObject({
            data: {
              status: 'CANCELLED',
              payment: { status: 'SUCCEEDED' },
              tickets: [{ status: 'VOID' }, { status: 'VOID' }],
            },
          });
          expect(detail.body).toMatchObject({
            data: { cancellation: (results[0].body as { data: object }).data },
          });
          expect(
            (
              await request(app.getHttpServer())
                .get(`/tickets/${tickets[0].id}`)
                .set('Authorization', customerToken)
                .expect(200)
            ).body,
          ).toMatchObject({ data: { status: 'VOID', qrPayload: null } });
          const staff = await createTestUser(UserRole.STAFF);
          await db.staffCinema.create({
            data: { cinemaId, staffId: staff.user.id },
          });
          await db.showtime.update({
            where: { id: showtime.id },
            data: { startsAt: new Date(Date.now() + 5 * 60_000) },
          });
          await request(app.getHttpServer())
            .post('/tickets/validate')
            .set('Authorization', staff.token)
            .send({ cinemaId, qrPayload: tickets[0].code })
            .expect(409)
            .expect(({ body }) => {
              expect(body).toMatchObject({ error: { code: 'TICKET_INVALID' } });
            });
        });

        it('cancels a zero-VND order without a refund and restores its voucher use', async () => {
          const { payment, voucher } = await paidAttempt('SUCCESS', 'ZERO');
          await reconcilePaymentBatch(db);
          const { bookingId } = payment;
          const other = await createTestUser(UserRole.CUSTOMER);
          await cancel(bookingId, randomUUID(), other.token)
            .send({ reason })
            .expect(404);
          await cancel(bookingId, randomUUID(), staffToken)
            .send({ reason })
            .expect(403);
          await request(app.getHttpServer())
            .post(`/bookings/${bookingId}/cancel`)
            .set('Authorization', customerToken)
            .send({ reason })
            .expect(400);
          await cancel(bookingId).send({ reason: ' ' }).expect(400);
          await cancel(bookingId)
            .send({ reason, refundAmountMinor: 1 })
            .expect(400);

          const response = await cancel(bookingId)
            .send({ reason: `  ${reason}  ` })
            .expect(200);
          expect(response.body).toMatchObject({
            data: {
              reason,
              refund: { amountMinor: 0, status: 'NOT_REQUIRED' },
            },
          });
          expect(
            await db.voucher.findUniqueOrThrow({ where: { id: voucher!.id } }),
          ).toMatchObject({ usageCount: 0 });
        });

        it('rejects pending orders, closed windows, non-scheduled showtimes and admitted tickets', async () => {
          const { payment, showtime } = await paidAttempt('TIMEOUT');
          const { bookingId } = payment;
          await cancel(bookingId).send({ reason }).expect(409);
          await deliver(payment, 'SUCCEEDED', randomUUID()).expect(200);
          await reconcilePaymentBatch(db);
          await db.showtime.update({
            where: { id: showtime.id },
            data: { startsAt: new Date(Date.now() + 59 * 60_000) },
          });
          await cancel(bookingId).send({ reason }).expect(409);
          await db.showtime.update({
            where: { id: showtime.id },
            data: { startsAt: showtime.startsAt, status: 'CANCELLED' },
          });
          await cancel(bookingId).send({ reason }).expect(409);
          await db.showtime.update({
            where: { id: showtime.id },
            data: { status: 'SCHEDULED' },
          });
          const staff = await createTestUser(UserRole.STAFF);
          const [ticket] = await issuedTickets(bookingId);
          await db.ticket.update({
            where: { id: ticket.id },
            data: {
              status: 'ADMITTED',
              admittedAt: new Date(),
              validatedById: staff.user.id,
            },
          });
          await cancel(bookingId).send({ reason }).expect(409);
          expect(
            await db.bookingCancellation.count({ where: { bookingId } }),
          ).toBe(0);
          expect(
            await db.showtimeSeat.count({
              where: { bookingId, status: 'BOOKED' },
            }),
          ).toBe(2);
        });

        it('rolls back the receipt and any partial seat release when a seat is no longer owned', async () => {
          const { payment, showtime, seats, voucher } = await paidAttempt(
            'SUCCESS',
            'ZERO',
          );
          await reconcilePaymentBatch(db);
          const { bookingId } = payment;
          await db.showtimeSeat.update({
            where: { id: seats[0].id },
            data: { status: 'AVAILABLE', bookingId: null },
          });
          await cancel(bookingId).send({ reason }).expect(409);
          expect(
            await db.bookingCancellation.count({ where: { bookingId } }),
          ).toBe(0);
          expect(
            await db.showtimeSeat.count({
              where: { showtimeId: showtime.id, bookingId, status: 'BOOKED' },
            }),
          ).toBe(1);
          expect(await issuedTickets(bookingId)).toMatchObject([
            { status: 'VALID' },
            { status: 'VALID' },
          ]);
          expect(
            await db.voucher.findUniqueOrThrow({ where: { id: voucher!.id } }),
          ).toMatchObject({ usageCount: 1 });
          expect(
            (await bookingDetail(bookingId).expect(200)).body,
          ).toMatchObject({ data: { status: 'CONFIRMED' } });
        });
      });

      describe('staff ticket admission', () => {
        const staffPath = (cinema: string) => `/admin/cinemas/${cinema}/staff`;
        const server = () => request(app.getHttpServer());

        function assign(staffId: string, cinema = cinemaId) {
          return server()
            .put(`${staffPath(cinema)}/${staffId}`)
            .set('Authorization', adminToken)
            .expect(204);
        }

        function scan(token: string, qrPayload: string, cinema = cinemaId) {
          return server()
            .post('/tickets/validate')
            .set('Authorization', token)
            .send({ cinemaId: cinema, qrPayload });
        }

        async function admissionFixture() {
          const { payment, showtime } = await paidAttempt('SUCCESS', 'ZERO');
          await reconcilePaymentBatch(db);
          const [ticket] = await issuedTickets(payment.bookingId);
          await db.showtime.update({
            where: { id: showtime.id },
            data: { startsAt: new Date(Date.now() + 5 * 60_000) },
          });
          return {
            ticket,
            showtimeId: showtime.id,
            bookingId: payment.bookingId,
          };
        }

        it('limits assignment management to admins and enforces revocation at the selected cinema', async () => {
          const { ticket } = await admissionFixture();
          const staff = await createTestUser(UserRole.STAFF);
          const other = await db.cinema.create({
            data: {
              name: 'Other gate',
              address: 'Other address',
              timezone: 'UTC',
            },
          });
          const path = staffPath(other.id);
          const member = `${path}/${staff.user.id}`;
          for (const token of [customerToken, staff.token]) {
            await server().get(path).set('Authorization', token).expect(403);
            await server().put(member).set('Authorization', token).expect(403);
            await server()
              .delete(member)
              .set('Authorization', token)
              .expect(403);
          }
          await server()
            .put(`${path}/${customerId}`)
            .set('Authorization', adminToken)
            .expect(404);
          await server()
            .put(`${path}/invalid`)
            .set('Authorization', adminToken)
            .expect(400);
          await server()
            .put(member)
            .set('Authorization', adminToken)
            .send({ role: 'ADMIN' })
            .expect(400);
          await assign(staff.user.id, other.id);
          await assign(staff.user.id, other.id);
          const list = await server()
            .get(path)
            .set('Authorization', adminToken)
            .expect(200);
          expect(list.body).toMatchObject({
            data: [{ staffId: staff.user.id }],
            meta: { total: 1 },
          });
          await scan(staff.token, ticket.code).expect(403);
          await assign(staff.user.id);
          await scan(staff.token, ticket.code, other.id).expect(403);
          const current = `${staffPath(cinemaId)}/${staff.user.id}`;
          await server()
            .delete(current)
            .set('Authorization', adminToken)
            .expect(204);
          await server()
            .delete(current)
            .set('Authorization', adminToken)
            .expect(204);
          await scan(staff.token, ticket.code).expect(403);
          expect(
            await db.staffCinema.count({ where: { staffId: staff.user.id } }),
          ).toBe(1);
          expect(
            await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } }),
          ).toEqual(ticket);
        });

        it('rejects missing authentication, other roles, malformed input and unknown codes', async () => {
          const path = '/tickets/validate';
          const code = 'f'.repeat(64);
          await server()
            .post(path)
            .send({ cinemaId, qrPayload: code })
            .expect(401);
          for (const token of [customerToken, adminToken])
            await scan(token, code).expect(403);
          const staff = await createTestUser(UserRole.STAFF);
          await assign(staff.user.id);
          for (const body of [
            { cinemaId },
            { qrPayload: code },
            { cinemaId: 'bad', qrPayload: code },
            { cinemaId, qrPayload: randomUUID() },
            { cinemaId, qrPayload: 'g'.repeat(64) },
            { cinemaId, qrPayload: code, staffId: staff.user.id },
          ])
            await server()
              .post(path)
              .set('Authorization', staff.token)
              .send(body)
              .expect(400);
          await scan(staff.token, code).expect(404);
        });

        it('admits once across two staff devices and keeps the winning audit after retry and revocation', async () => {
          const { ticket } = await admissionFixture();
          const first = await createTestUser(UserRole.STAFF);
          const second = await createTestUser(UserRole.STAFF);
          await assign(first.user.id);
          await assign(second.user.id);
          const results = await Promise.all([
            scan(first.token, ticket.code),
            scan(second.token, ticket.code),
          ]);
          expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
          const index = results.findIndex((r) => r.status === 200);
          const winner = [first, second][index];
          expect(results[1 - index].body).toMatchObject({
            error: { code: 'TICKET_ALREADY_USED' },
          });
          const saved = await db.ticket.findUniqueOrThrow({
            where: { id: ticket.id },
          });
          expect(saved).toMatchObject({
            status: 'ADMITTED',
            validatedById: winner.user.id,
          });
          expect(saved.admittedAt).toBeInstanceOf(Date);
          expect(results[index].body).toEqual({
            data: {
              id: ticket.id,
              status: 'ADMITTED',
              admittedAt: saved.admittedAt!.toISOString(),
            },
          });
          await scan(winner.token, ticket.code).expect(409);
          await server()
            .delete(`${staffPath(cinemaId)}/${winner.user.id}`)
            .set('Authorization', adminToken)
            .expect(204);
          await scan(winner.token, ticket.code).expect(403);
          expect(
            await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } }),
          ).toEqual(saved);
          const detail = await server()
            .get(`/tickets/${ticket.id}`)
            .set('Authorization', customerToken)
            .expect(200);
          expect(detail.body).toMatchObject({
            data: { status: 'ADMITTED', qrPayload: null },
          });
        });

        it('waits for the room before locking the showtime during admission', async () => {
          const { ticket, showtimeId } = await admissionFixture();
          const staff = await createTestUser(UserRole.STAFF);
          await assign(staff.user.id);
          const { roomId } = await db.showtime.findUniqueOrThrow({
            where: { id: showtimeId },
            select: { roomId: true },
          });
          let pending: Promise<request.Response> | undefined;
          try {
            await db.$transaction(async (admin) => {
              // Take the same room lock as an admin showtime change.
              await admin.$queryRaw`
                SELECT id FROM cinema_rooms WHERE id = ${roomId}::uuid
                FOR NO KEY UPDATE
              `;
              pending = scan(staff.token, ticket.code).then((result) => result);
              for (let attempt = 0; ; attempt++) {
                const [activity] = await db.$queryRaw<{ waiting: boolean }[]>`
                  SELECT EXISTS (
                    SELECT 1 FROM pg_stat_activity
                    WHERE datname = current_database()
                      AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()
                      AND query LIKE '%FROM tickets t%'
                  ) AS waiting
                `;
                if (activity.waiting) break;
                if (attempt === 75)
                  throw new Error('Admission did not wait on the room lock.');
                await new Promise((resolve) => setTimeout(resolve, 20));
              }
              // This times out if admission already holds the showtime lock.
              await admin.$executeRaw`SET LOCAL lock_timeout = '500ms'`;
              await admin.$queryRaw`
                SELECT id FROM showtimes WHERE id = ${showtimeId}::uuid FOR UPDATE
              `;
            });
          } finally {
            expect((await pending)?.status).toBe(200);
          }
        });

        it('rejects closed windows, cancelled shows and ineligible bookings without consuming the ticket', async () => {
          const { ticket, showtimeId, bookingId } = await admissionFixture();
          const staff = await createTestUser(UserRole.STAFF);
          await assign(staff.user.id);
          for (const minutes of [31, -16]) {
            await db.showtime.update({
              where: { id: showtimeId },
              data: { startsAt: new Date(Date.now() + minutes * 60_000) },
            });
            const response = await scan(staff.token, ticket.code).expect(409);
            expect(response.body).toMatchObject({
              error: { code: 'ADMISSION_WINDOW_CLOSED' },
            });
          }
          await db.showtime.update({
            where: { id: showtimeId },
            data: { startsAt: new Date(), status: 'CANCELLED' },
          });
          await scan(staff.token, ticket.code).expect(409);
          await db.showtime.update({
            where: { id: showtimeId },
            data: { status: 'SCHEDULED' },
          });
          for (const status of [
            'PAYMENT_FAILED',
            'CANCELLED',
            'PENDING_PAYMENT',
          ] as const) {
            await db.booking.update({
              where: { id: bookingId },
              data: { status },
            });
            const response = await scan(staff.token, ticket.code).expect(409);
            expect(response.body).toMatchObject({
              error: { code: 'TICKET_INVALID' },
            });
          }
          expect(
            await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } }),
          ).toEqual(ticket);
        });
      });

      it('rolls back a failed ticket write and retries the same receipt', async () => {
        const { payment, reservationId } = await paidAttempt('TIMEOUT');
        const providerEventId = randomUUID();
        await deliver(payment, 'SUCCEEDED', providerEventId).expect(200);
        const issue = issuance.issueTickets;
        jest
          .spyOn(issuance, 'issueTickets')
          .mockImplementationOnce(async (tx, items) => {
            await issue(tx, items.slice(0, 1));
            throw new Error('Injected ticket failure');
          });
        await expect(reconcilePaymentBatch(db)).rejects.toThrow(
          'Injected ticket failure',
        );
        expect(await issuedTickets(payment.bookingId)).toHaveLength(0);
        expect(
          await db.paymentWebhook.findUniqueOrThrow({
            where: { providerEventId },
          }),
        ).toMatchObject({ status: 'RECEIVED' });
        expect(
          await db.reservation.findUniqueOrThrow({
            where: { id: reservationId },
            include: { inventory: true },
          }),
        ).toMatchObject({
          status: 'PAYMENT_PENDING',
          inventory: [{ status: 'HELD' }, { status: 'HELD' }],
        });
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: { status: 'PENDING_PAYMENT', tickets: [] },
        });
        await reconcilePaymentBatch(db);
        expect(await issuedTickets(payment.bookingId)).toHaveLength(2);
      });

      it('restricts QR credentials to the owner of a valid confirmed ticket', async () => {
        const { payment } = await paidAttempt('SUCCESS', 'ZERO');
        await reconcilePaymentBatch(db);
        const [ticket] = await issuedTickets(payment.bookingId);
        const path = `/tickets/${ticket.id}`;
        const server = request(app.getHttpServer());
        const read = () => server.get(path).set('Authorization', customerToken);
        const response = await read()
          .expect(200)
          .expect('Cache-Control', /no-store/);
        expect(response.body).toEqual({
          data: {
            id: ticket.id,
            bookingItemId: ticket.bookingItemId,
            status: 'VALID',
            qrPayload: ticket.code,
          },
        });
        await server.get(path).expect(401);
        for (const token of [staffToken, adminToken])
          await server.get(path).set('Authorization', token).expect(403);
        await read().query({ extra: 1 }).expect(400);
        await server
          .get('/tickets/bad-id')
          .set('Authorization', customerToken)
          .expect(400);
        const other = await createTestUser(UserRole.CUSTOMER);
        for (const url of [path, `/tickets/${randomUUID()}`]) {
          const hidden = await server
            .get(url)
            .set('Authorization', other.token)
            .expect(404);
          expect(hidden.body).toMatchObject({
            error: { code: 'RESOURCE_NOT_FOUND', message: 'Ticket not found.' },
          });
        }

        await db.booking.update({
          where: { id: payment.bookingId },
          data: { status: 'CANCELLED' },
        });
        expect((await read().expect(200)).body).toMatchObject({
          data: { qrPayload: null },
        });
      });

      it('withholds credentials for admitted and void tickets', async () => {
        const { payment } = await paidAttempt('SUCCESS', 'ZERO');
        await reconcilePaymentBatch(db);
        const tickets = await issuedTickets(payment.bookingId);
        for (const [index, status] of (
          ['ADMITTED', 'VOID'] as const
        ).entries()) {
          const id = tickets[index].id;
          await db.ticket.update({ where: { id }, data: { status } });
          const response = await request(app.getHttpServer())
            .get(`/tickets/${id}`)
            .set('Authorization', customerToken)
            .expect(200);
          expect(response.body).toEqual({
            data: {
              id,
              bookingItemId: tickets[index].bookingItemId,
              status,
              qrPayload: null,
            },
          });
        }
      });

      it('backfills only intact upcoming sales and preserves existing credentials on rerun', async () => {
        const sale = await paidAttempt('SUCCESS', 'ZERO');
        const past = await paidAttempt('SUCCESS', 'ZERO');
        const lost = await paidAttempt('SUCCESS', 'ZERO');
        const cancelled = await paidAttempt('SUCCESS', 'ZERO');
        await reconcilePaymentBatch(db);
        const migration = Prisma.raw(
          readFileSync(
            resolve(
              __dirname,
              '../prisma/migrations/20261216090000_backfill_upcoming_tickets/migration.sql',
            ),
            'utf8',
          ),
        );
        const fixtures = [sale, past, lost, cancelled];
        const bookingIds = fixtures.map(({ payment }) => payment.bookingId);
        const where = { bookingItem: { bookingId: { in: bookingIds } } };
        const rollback = new Error('Roll back migration fixtures');
        await expect(
          db.$transaction(async (tx) => {
            expect(await tx.ticket.count({ where })).toBe(8);
            await tx.ticket.deleteMany({ where });
            await tx.showtime.update({
              where: { id: past.showtime.id },
              data: { startsAt: new Date(0), endsAt: new Date(7_200_000) },
            });
            await tx.showtime.update({
              where: { id: cancelled.showtime.id },
              data: { status: 'CANCELLED' },
            });
            await tx.showtimeSeat.update({
              where: { id: lost.seats[0].id },
              data: { status: 'AVAILABLE', bookingId: null },
            });
            await tx.$executeRaw(migration);
            const read = () =>
              tx.ticket.findMany({ where, orderBy: { id: 'asc' } });
            const issued = await read();
            expect(issued).toHaveLength(2);
            expect(
              await tx.ticket.count({
                where: { bookingItem: { bookingId: sale.payment.bookingId } },
              }),
            ).toBe(2);
            await tx.$executeRaw(migration);
            expect(await read()).toEqual(issued);
            throw rollback;
          }),
        ).rejects.toBe(rollback);
      });

      it('applies a duplicate success exactly once after the original hold deadline', async () => {
        const { payment, reservationId, showtime } =
          await paidAttempt('TIMEOUT');
        const eventId = randomUUID();
        await db.reservation.update({
          where: { id: reservationId },
          data: { expiresAt: new Date(0) },
        });
        await expireDueBatch(db);
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: {
            status: 'PENDING_PAYMENT',
            tickets: [],
            payment: {
              id: payment.id,
              status: 'OUTCOME_UNKNOWN',
              reconciliation: null,
            },
          },
        });
        const before = await db.showtimeSeat.findMany({
          where: { showtimeId: showtime.id },
          orderBy: { id: 'asc' },
        });
        expect(
          before.every(
            (seat) =>
              seat.status === 'HELD' && seat.reservationId === reservationId,
          ),
        ).toBe(true);
        await Promise.all([
          deliver(payment, 'SUCCEEDED', eventId).expect(200),
          deliver(payment, 'SUCCEEDED', eventId).expect(200),
        ]);
        await Promise.all([
          reconcilePaymentBatch(db),
          reconcilePaymentBatch(db),
        ]);
        const receipt = await db.paymentWebhook.findUniqueOrThrow({
          where: { providerEventId: eventId },
        });
        expect(receipt).toMatchObject({
          status: 'PROCESSED',
          paymentId: payment.id,
        });
        expect(receipt.processedAt).toBeInstanceOf(Date);
        const after = await db.showtimeSeat.findMany({
          where: { showtimeId: showtime.id },
          orderBy: { id: 'asc' },
        });
        expect(
          after.map(({ status, bookingId, reservationId, version }) => ({
            status,
            bookingId,
            reservationId,
            version,
          })),
        ).toEqual(
          before.map(({ version }) => ({
            status: 'BOOKED',
            bookingId: payment.bookingId,
            reservationId: null,
            version: version + 1,
          })),
        );
        expect(
          await db.reservation.findUnique({ where: { id: reservationId } }),
        ).toMatchObject({ status: 'CONFIRMED' });
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: {
            status: 'CONFIRMED',
            payment: {
              id: payment.id,
              status: 'SUCCEEDED',
              reconciliation: null,
            },
          },
        });
        const tickets = await issuedTickets(payment.bookingId);
        const items = await db.bookingItem.findMany({
          where: { bookingId: payment.bookingId },
          orderBy: { showtimeSeatId: 'asc' },
        });
        expect(tickets.map((ticket) => ticket.bookingItemId)).toEqual(
          items.map((item) => item.id),
        );
        expect(new Set(tickets.map((ticket) => ticket.code)).size).toBe(2);
        for (const ticket of tickets)
          expect(ticket.code).toMatch(/^[a-f0-9]{64}$/);
        const detail = await bookingDetail(payment.bookingId).expect(200);
        expect(
          (detail.body as { data: { tickets: unknown[] } }).data.tickets,
        ).toEqual(
          tickets.map(({ id, bookingItemId }) => ({
            id,
            bookingItemId,
            status: 'VALID',
          })),
        );
        for (const ticket of tickets)
          expect(detail.text).not.toContain(ticket.code);
        const other = await createTestUser(UserRole.CUSTOMER);
        await bookingDetail(payment.bookingId, other.token).expect(404);
        await deliver(payment, 'SUCCEEDED', randomUUID()).expect(200);
        await deliver(payment, 'FAILED', randomUUID()).expect(200);
        await reconcilePaymentBatch(db);
        expect(await issuedTickets(payment.bookingId)).toEqual(tickets);
        const events = await db.outboxEvent.findMany({
          where: { aggregateId: payment.bookingId },
        });
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({
          aggregate: 'booking',
          eventType: 'booking.confirmed.v1',
          payload: { bookingId: payment.bookingId },
        });
        await Promise.all([
          deliverEvent(db, events[0].id),
          deliverEvent(db, events[0].id),
        ]);
        const receiptAfterDelivery =
          await db.bookingNotification.findUniqueOrThrow({
            where: { bookingId: payment.bookingId },
          });
        expect(receiptAfterDelivery.eventId).toBe(events[0].id);
        await deliverEvent(db, events[0].id);
        expect(
          await db.bookingNotification.findUniqueOrThrow({
            where: { bookingId: payment.bookingId },
          }),
        ).toEqual(receiptAfterDelivery);
        expect(
          await db.outboxEvent.findUniqueOrThrow({
            where: { id: events[0].id },
          }),
        ).toMatchObject({ attempts: 1, lastError: null, failedAt: null });
        expect(await replayFailedEvent(db, events[0].id)).toBe(false);
        expect(
          await db.showtimeSeat.findMany({
            where: { showtimeId: showtime.id },
            orderBy: { id: 'asc' },
          }),
        ).toEqual(after);
        expect(
          await db.payment.findUnique({ where: { id: payment.id } }),
        ).toMatchObject({ status: 'SUCCEEDED' });
      });

      it('releases seats and restores voucher quota once after a definitive failure', async () => {
        const { payment, reservationId, voucher, showtime } = await paidAttempt(
          'FAILED',
          'PARTIAL',
        );
        const eventId = randomUUID();
        await deliver(payment, 'FAILED', eventId).expect(200);
        await Promise.all([
          reconcilePaymentBatch(db),
          reconcilePaymentBatch(db),
        ]);
        await deliver(payment, 'FAILED', randomUUID()).expect(200);
        await reconcilePaymentBatch(db);
        expect(
          await db.reservation.findUnique({ where: { id: reservationId } }),
        ).toMatchObject({ status: 'EXPIRED' });
        expect(
          await db.showtimeSeat.count({
            where: {
              showtimeId: showtime.id,
              status: 'AVAILABLE',
              reservationId: null,
              bookingId: null,
            },
          }),
        ).toBe(2);
        expect(
          await db.voucher.findUnique({ where: { id: voucher!.id } }),
        ).toMatchObject({ usageCount: 0 });
        const redemption = await db.voucherRedemption.findUniqueOrThrow({
          where: { bookingId: payment.bookingId },
        });
        expect(redemption.amountMinor).toBe(25_000n);
        expect(redemption.releasedAt).toBeInstanceOf(Date);
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: {
            status: 'PAYMENT_FAILED',
            tickets: [],
            payment: { id: payment.id, status: 'FAILED', reconciliation: null },
          },
        });
      });

      it('marks a late verified success for compensation and preserves the replacement owner', async () => {
        const { payment, showtime, seats } = await paidAttempt('TIMEOUT');
        await deliver(payment, 'FAILED', randomUUID()).expect(200);
        await reconcilePaymentBatch(db);
        const other = await createTestUser(UserRole.CUSTOMER);
        const replacement = await reserve(
          showtime.id,
          [seats[0].seatId],
          randomUUID(),
          other.token,
        ).expect(201);
        const replacementId = (replacement.body as { data: { id: string } })
          .data.id;

        await deliver(payment, 'SUCCEEDED', randomUUID()).expect(200);
        await reconcilePaymentBatch(db);
        expect(
          await db.outboxEvent.count({
            where: { aggregateId: payment.bookingId },
          }),
        ).toBe(0);
        expect(
          await db.showtimeSeat.findUnique({ where: { id: seats[0].id } }),
        ).toMatchObject({
          status: 'HELD',
          reservationId: replacementId,
          bookingId: null,
        });
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: {
            status: 'PAYMENT_FAILED',
            tickets: [],
            payment: {
              status: 'SUCCEEDED',
              reconciliation: 'COMPENSATION_REQUIRED',
            },
          },
        });
      });

      it('cannot confirm a pending booking after losing even one held seat', async () => {
        const { payment, reservationId, seats, showtime } =
          await paidAttempt('TIMEOUT');
        await db.showtimeSeat.update({
          where: { id: seats[0].id },
          data: { status: 'AVAILABLE', reservationId: null },
        });
        const other = await createTestUser(UserRole.CUSTOMER);
        const replacement = await reserve(
          showtime.id,
          [seats[0].seatId],
          randomUUID(),
          other.token,
        ).expect(201);
        const replacementId = (replacement.body as { data: { id: string } })
          .data.id;

        await deliver(payment, 'SUCCEEDED', randomUUID()).expect(200);
        await reconcilePaymentBatch(db);
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: {
            status: 'PENDING_PAYMENT',
            payment: {
              status: 'SUCCEEDED',
              reconciliation: 'COMPENSATION_REQUIRED',
            },
          },
        });
        expect(
          await db.showtimeSeat.findUnique({ where: { id: seats[0].id } }),
        ).toMatchObject({
          status: 'HELD',
          reservationId: replacementId,
          bookingId: null,
        });
        expect(
          await db.showtimeSeat.findUnique({ where: { id: seats[1].id } }),
        ).toMatchObject({
          status: 'HELD',
          reservationId,
          bookingId: null,
        });
      });

      it('marks a successful payment for compensation when the showtime has already started', async () => {
        const { payment, showtime } = await paidAttempt('TIMEOUT');
        await db.showtime.update({
          where: { id: showtime.id },
          data: { startsAt: new Date(0) },
        });
        await deliver(payment, 'SUCCEEDED', randomUUID()).expect(200);
        await reconcilePaymentBatch(db);
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: {
            status: 'PENDING_PAYMENT',
            payment: {
              status: 'SUCCEEDED',
              reconciliation: 'COMPENSATION_REQUIRED',
            },
          },
        });
        expect(
          await db.showtimeSeat.count({
            where: { showtimeId: showtime.id, status: 'BOOKED' },
          }),
        ).toBe(0);
      });

      it('escalates unresolved attempts without releasing seats or quota, then uses a late lookup result', async () => {
        const { payment, reservationId, voucher } = await paidAttempt(
          'TIMEOUT',
          'PARTIAL',
        );
        await db.payment.update({
          where: { id: payment.id },
          data: { reconciliationDeadline: new Date(0) },
        });
        await db.reservation.update({
          where: { id: reservationId },
          data: { expiresAt: new Date(0) },
        });
        await reconcilePaymentBatch(db);
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: {
            status: 'PENDING_PAYMENT',
            payment: {
              status: 'OUTCOME_UNKNOWN',
              reconciliation: 'MANUAL_REVIEW_REQUIRED',
            },
          },
        });
        expect(
          await db.showtimeSeat.count({
            where: { reservationId, status: 'HELD' },
          }),
        ).toBe(2);
        expect(
          await db.voucher.findUnique({ where: { id: voucher!.id } }),
        ).toMatchObject({ usageCount: 1 });
        await db.payment.update({
          where: { id: payment.id },
          data: {
            mockTimeoutResolutionMs: 1,
            nextReconciliationAt: new Date(0),
          },
        });
        await reconcilePaymentBatch(db);
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: {
            status: 'CONFIRMED',
            payment: { status: 'SUCCEEDED', reconciliation: null },
          },
        });
        expect(
          await db.voucher.findUnique({ where: { id: voucher!.id } }),
        ).toMatchObject({ usageCount: 1 });
      });

      it('keeps a pending attempt unconfirmed after receiving a signed mismatched amount', async () => {
        const { payment } = await paidAttempt('INVALID');
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: { payment: { status: 'PENDING', reconciliation: null } },
        });
        await deliver(payment, 'SUCCEEDED', randomUUID(), '1').expect(400);
        await reconcilePaymentBatch(db);
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: {
            status: 'PENDING_PAYMENT',
            payment: { status: 'PENDING', reconciliation: null },
          },
        });
      });

      it('confirms a zero-VND booking from its trusted internal result without a gateway or webhook', async () => {
        const gateway = jest.spyOn(MockPaymentGateway.prototype, 'lookup');
        const { payment, voucher } = await paidAttempt('SUCCESS', 'ZERO');
        const callsBefore = gateway.mock.calls.filter(
          ([attempt]) => attempt.attemptId === payment.id,
        );
        expect(callsBefore).toHaveLength(0);
        await Promise.all([
          reconcilePaymentBatch(db),
          reconcilePaymentBatch(db),
        ]);
        expect(
          gateway.mock.calls.filter(
            ([attempt]) => attempt.attemptId === payment.id,
          ),
        ).toHaveLength(0);
        expect(
          await db.paymentWebhook.count({ where: { paymentId: payment.id } }),
        ).toBe(0);
        expect(await issuedTickets(payment.bookingId)).toHaveLength(2);
        expect(
          (await bookingDetail(payment.bookingId).expect(200)).body,
        ).toMatchObject({
          data: {
            status: 'CONFIRMED',
            payment: { status: 'SUCCEEDED', reconciliation: null },
          },
        });
        expect(
          await db.voucher.findUnique({ where: { id: voucher!.id } }),
        ).toMatchObject({ usageCount: 1 });
      });

      async function pendingConfirmation() {
        const { payment } = await paidAttempt('SUCCESS', 'ZERO');
        await reconcilePaymentBatch(db);
        return db.outboxEvent.findFirstOrThrow({
          where: { aggregateId: payment.bookingId, publishedAt: null },
        });
      }

      it('rolls back confirmation, inventory, tickets and event together on outbox failure', async () => {
        const { payment, reservationId } = await paidAttempt('SUCCESS', 'ZERO');
        const record = confirmation.recordBookingConfirmation;
        jest
          .spyOn(confirmation, 'recordBookingConfirmation')
          .mockImplementationOnce(async (tx, id) => {
            await record(tx, id);
            throw new Error('Injected event failure');
          });
        await expect(reconcilePaymentBatch(db)).rejects.toThrow(
          'Injected event failure',
        );
        expect(
          await db.outboxEvent.count({
            where: { aggregateId: payment.bookingId },
          }),
        ).toBe(0);
        expect(await issuedTickets(payment.bookingId)).toHaveLength(0);
        expect(
          await db.showtimeSeat.count({
            where: { reservationId, status: 'HELD' },
          }),
        ).toBe(2);
        expect(
          await db.booking.findUniqueOrThrow({
            where: { id: payment.bookingId },
          }),
        ).toMatchObject({ status: 'PENDING_PAYMENT' });
        await reconcilePaymentBatch(db);
        expect(
          await db.outboxEvent.count({
            where: { aggregateId: payment.bookingId },
          }),
        ).toBe(1);
      });

      it('defers transient failures, stops after three attempts and replays only once', async () => {
        const event = await pendingConfirmation();
        const where = { id: event.id };
        const simulate = confirmation.simulateConfirmation;
        const fail = jest
          .spyOn(confirmation, 'simulateConfirmation')
          .mockImplementation(async (tx, row) => {
            await simulate(tx, row);
            throw Object.assign(new Error('private test detail'), {
              code: 'P2034',
            });
          });
        for (let attempt = 1; attempt <= 3; attempt++) {
          await deliverEvent(db, event.id);
          const saved = await db.outboxEvent.findUniqueOrThrow({ where });
          expect(saved).toMatchObject({
            attempts: attempt,
            lastError: 'P2034',
            publishedAt: null,
          });
          expect(
            await db.bookingNotification.count({
              where: { eventId: event.id },
            }),
          ).toBe(0);
          await deliverEvent(db, event.id);
          expect(fail).toHaveBeenCalledTimes(attempt);
          if (attempt < 3) {
            expect(saved.failedAt).toBeNull();
            expect(saved.nextAttemptAt.getTime()).toBeGreaterThan(
              event.createdAt.getTime(),
            );
            expect(await replayFailedEvent(db, event.id)).toBe(false);
            await db.outboxEvent.update({
              where,
              data: { nextAttemptAt: new Date(0) },
            });
          } else expect(saved.failedAt).toBeInstanceOf(Date);
        }
        fail.mockRestore();
        expect((await outboxStatus(db)).failed).toBeGreaterThan(0);
        expect((await pendingEvents(db)).map((row) => row.id)).not.toContain(
          event.id,
        );
        expect(await replayFailedEvent(db, event.id)).toBe(true);
        expect(await replayFailedEvent(db, event.id)).toBe(false);
        await deliverEvent(db, event.id);
        const published = await db.outboxEvent.findUniqueOrThrow({ where });
        expect(published.publishedAt).toBeInstanceOf(Date);
        expect(published).toMatchObject({
          attempts: 1,
          failedAt: null,
          lastError: null,
        });
        expect(
          await db.bookingNotification.count({ where: { eventId: event.id } }),
        ).toBe(1);
      });

      it('rereads booking eligibility and quarantines invalid events immediately', async () => {
        const stale = await pendingConfirmation();
        await db.booking.update({
          where: { id: stale.aggregateId },
          data: { status: 'CANCELLED' },
        });
        const invalid = await pendingConfirmation();
        await db.outboxEvent.update({
          where: { id: invalid.id },
          data: { payload: { bookingId: stale.aggregateId } },
        });
        for (const [event, code] of [
          [stale, 'BOOKING_NOT_CONFIRMED'],
          [invalid, 'INVALID_EVENT'],
        ] as const) {
          await deliverEvent(db, event.id);
          const saved = await db.outboxEvent.findUniqueOrThrow({
            where: { id: event.id },
          });
          expect(saved).toMatchObject({
            lastError: code,
            attempts: 1,
            publishedAt: null,
          });
          expect(saved.failedAt).toBeInstanceOf(Date);
          expect(
            await db.bookingNotification.count({
              where: { eventId: event.id },
            }),
          ).toBe(0);
        }
      });

      const redisUrl = process.env.CINEX_EXPIRY_TEST_REDIS_URL;
      (redisUrl ? it : it.skip)(
        'recovers pending zero-VND notifications after a forced worker restart',
        async () => {
          const target = new URL(redisUrl!);
          if (
            target.protocol !== 'redis:' ||
            !['localhost', '127.0.0.1'].includes(target.hostname)
          )
            throw new Error('Use a disposable loopback Redis test instance.');
          const first = await pendingConfirmation();
          for (const signal of ['SIGKILL', 'SIGTERM'] as const) {
            const event =
              signal === 'SIGKILL' ? first : await pendingConfirmation();
            const child = spawn(
              process.execPath,
              [resolve(__dirname, '../dist/expiry-worker.js')],
              {
                env: {
                  ...process.env,
                  DATABASE_URL: databaseUrl,
                  REDIS_URL: redisUrl,
                },
                stdio: 'ignore',
              },
            );
            const exited = once(child, 'exit');
            try {
              const deadline = Date.now() + 20000;
              while (
                !(
                  await db.outboxEvent.findUniqueOrThrow({
                    where: { id: event.id },
                  })
                ).publishedAt
              ) {
                if (child.exitCode !== null || Date.now() > deadline)
                  throw new Error('Notification was not recovered.');
                await new Promise((resolve) => setTimeout(resolve, 100));
              }
              expect(
                await db.bookingNotification.count({
                  where: { eventId: event.id },
                }),
              ).toBe(1);
              expect(
                await db.bookingNotification.count({
                  where: { eventId: first.id },
                }),
              ).toBe(1);
            } finally {
              child.kill(signal);
              await exited;
            }
          }
        },
        50000,
      );
      (redisUrl ? it : it.skip)(
        'applies a delayed attempt through the scheduled worker',
        async () => {
          const target = new URL(redisUrl!);
          if (
            target.protocol !== 'redis:' ||
            !['localhost', '127.0.0.1'].includes(target.hostname)
          )
            throw new Error('Use a disposable loopback Redis test instance.');
          const fetchStatus = (id: string) =>
            bookingDetail(id)
              .expect(200)
              .then(
                (result) =>
                  (result.body as { data: { status: string } }).data.status,
              );
          const { payment } = await paidAttempt('DELAYED');
          await db.payment.update({
            where: { id: payment.id },
            data: { mockDelayMs: 1 },
          });
          const stop = await startExpiryWorker(db, redisUrl!);
          try {
            for (let attempt = 0; ; attempt++) {
              if ((await fetchStatus(payment.bookingId)) === 'CONFIRMED') break;
              if (attempt === 99)
                throw new Error('Payment worker did not confirm the booking.');
              await new Promise((resolve) => setTimeout(resolve, 100));
            }
          } finally {
            await stop();
          }
        },
        15_000,
      );
    });

    function transactionStartTimeout() {
      return new Prisma.PrismaClientKnownRequestError(
        'Unable to start a transaction in the given time.',
        { code: 'P2028', clientVersion: 'test' },
      );
    }

    function reserve(
      showtimeId: string,
      seatIds: string[],
      key = randomUUID() as string,
      authorization = customerToken,
    ) {
      return request(app.getHttpServer())
        .post('/reservations')
        .set('Idempotency-Key', key)
        .set('Authorization', authorization)
        .send({ showtimeId, seatIds });
    }

    async function reservationLayout(
      startsAt = new Date(Date.now() + 86_400_000),
    ) {
      const room = await db.cinemaRoom.create({
        data: { cinemaId, name: `Reserve ${randomUUID()}` },
      });
      const showtime = await db.showtime.create({
        data: {
          roomId: room.id,
          movieId,
          startsAt,
          endsAt: new Date(startsAt.getTime() + 7_200_000),
        },
      });
      const physical = await db.seat.createManyAndReturn({
        data: [1, 2].map((seatNumber) => ({
          roomId: room.id,
          rowLabel: 'A',
          seatNumber,
        })),
      });
      const seats = await db.showtimeSeat.createManyAndReturn({
        data: physical.map((seat) => ({
          showtimeId: showtime.id,
          seatId: seat.id,
          priceMinor: seat.seatNumber === 1 ? 50000 : 80000,
        })),
      });
      seats.sort((a, b) => a.priceMinor - b.priceMinor);
      return { showtime, seats };
    }
  });

  describe('public showtimes', () => {
    it('filters by cinema-local start date and paginates by start time and ID', async () => {
      const { cinema, movie, room } = await publicCatalogue();
      const inactiveRoom = await db.cinemaRoom.create({
        data: {
          cinemaId: cinema.id,
          name: 'Inactive room',
          status: 'INACTIVE',
        },
      });
      const [before, first, second, later, next] = await Promise.all([
        screening(room.id, movie.id, '2090-01-01T16:59:59.999Z'),
        screening(room.id, movie.id, '2090-01-01T17:00:00Z'),
        screening(inactiveRoom.id, movie.id, '2090-01-01T17:00:00Z'),
        screening(room.id, movie.id, '2090-01-02T16:59:59.999Z'),
        screening(room.id, movie.id, '2090-01-02T17:00:00Z'),
      ]);
      const tied = [first.id, second.id].sort();
      const path = `/cinemas/${cinema.id}/showtimes`;
      const server = request(app.getHttpServer());

      const all: { body: unknown } = await server.get(path).expect(200);
      expect(all.body).toMatchObject({
        data: [before.id, ...tied, later.id, next.id].map((id) => ({ id })),
        meta: { page: 1, limit: 20, total: 5, totalPages: 1 },
      });
      const localDay: { body: unknown } = await server
        .get(`${path}?date=2090-01-02&limit=2`)
        .expect(200);
      expect(localDay.body).toMatchObject({
        data: tied.map((id) => ({ id })),
        meta: { page: 1, limit: 2, total: 3, totalPages: 2 },
      });
      const secondPage: { body: unknown } = await server
        .get(`${path}?date=2090-01-02&limit=2&page=2`)
        .expect(200);
      expect(secondPage.body).toMatchObject({
        data: [{ id: later.id, startsAt: '2090-01-02T16:59:59.999Z' }],
        meta: { page: 2, limit: 2, total: 3, totalPages: 2 },
      });
      await server.get(`${path}?date=2090-01-04`).expect(200, {
        data: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      });
    });

    it('uses the cinema day even when daylight saving shortens it', async () => {
      const { cinema, room, movie } = await publicCatalogue('America/New_York');
      const first = await screening(room.id, movie.id, '2090-03-12T05:00:00Z');
      const last = await screening(room.id, movie.id, '2090-03-13T03:59:59Z');
      await screening(room.id, movie.id, '2090-03-13T04:00:00Z');
      const result: { body: unknown } = await request(app.getHttpServer())
        .get(`/cinemas/${cinema.id}/showtimes?date=2090-03-12`)
        .expect(200);
      expect(result.body).toMatchObject({
        data: [{ id: first.id }, { id: last.id }],
        meta: { total: 2 },
      });
    });

    it('uses ISO offset signs for cinemas configured with fixed UTC offsets', async () => {
      const cases = [
        { timezone: '+07:00', midnight: '2090-01-01T17:00:00Z' },
        { timezone: '-0730', midnight: '2090-01-02T07:30:00Z' },
      ];
      for (const { timezone, midnight } of cases) {
        const { cinema, room, movie } = await publicCatalogue(timezone);
        const before = new Date(Date.parse(midnight) - 1).toISOString();
        await screening(room.id, movie.id, before);
        const first = await screening(room.id, movie.id, midnight);
        const result: { body: unknown } = await request(app.getHttpServer())
          .get(`/cinemas/${cinema.id}/showtimes?date=2090-01-02`)
          .expect(200);
        expect(result.body).toMatchObject({
          data: [{ id: first.id }],
          meta: { total: 1 },
        });
      }
    });

    it('applies the same visibility rules to lists, details and seat maps', async () => {
      const { cinema, movie, room } = await publicCatalogue();
      const other = await publicCatalogue();
      const start = '2090-01-01T18:00:00Z';
      const draft = await db.movie.create({
        data: { title: 'Draft movie', durationMins: 90 },
      });
      const now = Date.now();
      const [visible, unpublished, cancelled, completed, started, elsewhere] =
        await Promise.all([
          screening(room.id, movie.id, start),
          screening(room.id, draft.id, start),
          screening(room.id, movie.id, start, 'CANCELLED'),
          screening(room.id, movie.id, start, 'COMPLETED'),
          screening(room.id, movie.id, new Date(now - 60_000).toISOString()),
          screening(other.room.id, other.movie.id, start),
        ]);
      await db.cinemaRoom.update({
        where: { id: room.id },
        data: { status: 'INACTIVE' },
      });
      const server = request(app.getHttpServer());
      const path = `/cinemas/${cinema.id}/showtimes`;
      const listed: { body: unknown } = await server.get(path).expect(200);
      expect(listed.body).toMatchObject({
        data: [{ id: visible.id }],
        meta: { total: 1 },
      });
      const detail: { body: unknown } = await server
        .get(`/showtimes/${visible.id}`)
        .expect(200);
      expect(detail.body).toEqual({
        data: {
          id: visible.id,
          startsAt: '2090-01-01T18:00:00.000Z',
          endsAt: '2090-01-01T19:30:00.000Z',
          status: 'SCHEDULED',
          movie: { id: movie.id, title: movie.title },
          room: {
            id: room.id,
            name: room.name,
            cinema: {
              id: cinema.id,
              name: cinema.name,
              timezone: cinema.timezone,
            },
          },
        },
      });
      await server.get(`/showtimes/${visible.id}/seats`).expect(200);

      await db.cinema.update({
        where: { id: other.cinema.id },
        data: { status: 'INACTIVE' },
      });
      await server.get(`/cinemas/${other.cinema.id}/showtimes`).expect(404);
      await server.get(`/cinemas/${randomUUID()}/showtimes`).expect(404);
      for (const id of [
        unpublished.id,
        cancelled.id,
        completed.id,
        started.id,
        elsewhere.id,
        randomUUID(),
      ]) {
        await server.get(`/showtimes/${id}`).expect(404);
        await server.get(`/showtimes/${id}/seats`).expect(404);
      }
    });

    it('rejects malformed IDs, invalid dates, unrecognized and repeated query values', async () => {
      const { cinema, room, movie } = await publicCatalogue();
      const showtime = await screening(
        room.id,
        movie.id,
        '2090-01-01T18:00:00Z',
      );
      const path = `/cinemas/${cinema.id}/showtimes`;
      const server = request(app.getHttpServer());
      for (const url of [
        '/cinemas/not-a-uuid/showtimes',
        '/showtimes/not-a-uuid',
        '/showtimes/not-a-uuid/seats',
        `${path}?date=2090-02-30`,
        `${path}?date=0000-01-01`,
        `${path}?date=2090-01-01T00:00:00Z`,
        `${path}?date=`,
        `${path}?date=2090-01-01&date=2090-01-02`,
        `${path}?page=0`,
        `${path}?limit=101`,
        `${path}?status=SCHEDULED`,
        `/showtimes/${showtime.id}?include=reservations`,
        `/showtimes/${showtime.id}/seats?include=owner`,
      ]) {
        const response: { body: unknown } = await server.get(url).expect(400);
        expect(response.body).toMatchObject({
          error: { code: 'VALIDATION_ERROR' },
        });
      }
    });

    it('returns only showtime inventory and refreshes committed states without exposing owners', async () => {
      const { cinema, room, movie } = await publicCatalogue();
      const [late, first, second] = await Promise.all(
        [
          {
            roomId: room.id,
            rowLabel: 'B',
            seatNumber: 1,
            seatType: SeatType.COUPLE,
          },
          {
            roomId: room.id,
            rowLabel: 'A',
            seatNumber: 2,
            seatType: SeatType.STANDARD,
          },
          {
            roomId: room.id,
            rowLabel: 'A',
            seatNumber: 10,
            seatType: SeatType.VIP,
          },
          { roomId: room.id, rowLabel: 'A', seatNumber: 1, isEnabled: false },
        ].map((data) => db.seat.create({ data })),
      );
      const server = request(app.getHttpServer());
      const created: { body: unknown } = await server
        .post('/admin/showtimes')
        .set('Authorization', adminToken)
        .send({
          cinemaId: cinema.id,
          roomId: room.id,
          movieId: movie.id,
          startsAt: '2090-01-01T18:00:00Z',
          endsAt: '2090-01-01T19:30:00Z',
          prices: { STANDARD: 50000, VIP: 80000, COUPLE: 100000 },
        })
        .expect(201);
      const showtime = expectRoom(created.body, {
        roomId: room.id,
        movieId: movie.id,
      });
      const otherShowtime = await screening(
        room.id,
        movie.id,
        '2090-01-02T18:00:00Z',
      );
      await db.showtimeSeat.create({
        data: {
          showtimeId: otherShowtime.id,
          seatId: first.id,
          priceMinor: 30000,
        },
      });
      await db.seat.update({
        where: { id: first.id },
        data: { isEnabled: false },
      });
      const path = `/showtimes/${showtime.id}/seats`;
      const originalSeats = [
        {
          seatId: first.id,
          rowLabel: 'A',
          seatNumber: 2,
          seatType: 'STANDARD',
          status: 'AVAILABLE',
          priceMinor: 50000,
          currency: 'VND',
        },
        {
          seatId: second.id,
          rowLabel: 'A',
          seatNumber: 10,
          seatType: 'VIP',
          status: 'AVAILABLE',
          priceMinor: 80000,
          currency: 'VND',
        },
        {
          seatId: late.id,
          rowLabel: 'B',
          seatNumber: 1,
          seatType: 'COUPLE',
          status: 'AVAILABLE',
          priceMinor: 100000,
          currency: 'VND',
        },
      ];
      await server.get(path).expect(200, {
        data: { showtimeId: showtime.id, seats: originalSeats },
      });

      const held = await db.reservation.create({
        data: {
          userId: customerId,
          showtimeId: showtime.id,
          expiresAt: new Date(Date.now() + 300_000),
        },
      });
      const confirmed = await db.reservation.create({
        data: {
          userId: customerId,
          showtimeId: showtime.id,
          status: 'CONFIRMED',
          expiresAt: new Date(),
        },
      });
      const booking = await db.booking.create({
        data: {
          userId: customerId,
          showtimeId: showtime.id,
          reservationId: confirmed.id,
          status: 'CONFIRMED',
          totalMinor: 100000,
        },
      });
      await db.$transaction([
        db.showtimeSeat.update({
          where: {
            showtimeId_seatId: { showtimeId: showtime.id, seatId: second.id },
          },
          data: { status: 'HELD', reservationId: held.id },
        }),
        db.showtimeSeat.update({
          where: {
            showtimeId_seatId: { showtimeId: showtime.id, seatId: late.id },
          },
          data: { status: 'BOOKED', bookingId: booking.id },
        }),
      ]);
      await server
        .get(path)
        .expect('Cache-Control', 'no-store')
        .expect(200, {
          data: {
            showtimeId: showtime.id,
            seats: [
              originalSeats[0],
              { ...originalSeats[1], status: 'HELD' },
              { ...originalSeats[2], status: 'BOOKED' },
            ],
          },
        });
      await server.get(`/showtimes/${otherShowtime.id}/seats`).expect(200, {
        data: {
          showtimeId: otherShowtime.id,
          seats: [{ ...originalSeats[0], priceMinor: 30000 }],
        },
      });
    });

    async function publicCatalogue(timezone = 'Asia/Ho_Chi_Minh') {
      const cinema = await db.cinema.create({
        data: { name: 'Public cinema', address: 'Test address', timezone },
      });
      const room = await db.cinemaRoom.create({
        data: { cinemaId: cinema.id, name: 'Room 1' },
      });
      const movie = await db.movie.create({
        data: { title: 'Public movie', durationMins: 90, status: 'PUBLISHED' },
      });
      return { cinema, room, movie };
    }

    function screening(
      roomId: string,
      movieId: string,
      start: string,
      status: 'SCHEDULED' | 'CANCELLED' | 'COMPLETED' = 'SCHEDULED',
    ) {
      const startsAt = new Date(start);
      return db.showtime.create({
        data: {
          roomId,
          movieId,
          status,
          startsAt,
          endsAt: new Date(startsAt.getTime() + 90 * 60_000),
        },
      });
    }
  });

  async function waitForRoomLock() {
    for (let attempt = 0; attempt < 50; attempt++) {
      const [activity] = await db.$queryRaw<{ waiting: boolean }[]>`
        SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE datname = current_database()
            AND wait_event_type = 'Lock'
            AND query LIKE '%FOR NO KEY UPDATE%'
            AND pid <> pg_backend_pid()
        ) AS waiting
      `;
      if (activity.waiting) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error('The API did not wait on the room row lock.');
  }

  async function waitForTokenWaiters(count: number) {
    for (let attempt = 0; attempt < 75; attempt++) {
      const [activity] = await db.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'
          AND (query LIKE '%refresh_tokens%' OR query LIKE '%pg_advisory_xact_lock%')
      `;
      if (activity.waiting >= count) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(
      'Expected the token operations to wait on PostgreSQL locks.',
    );
  }

  async function layout() {
    const room = await db.cinemaRoom.create({
      data: { cinemaId, name: `Layout ${randomUUID()}` },
    });
    const seat = await db.seat.create({
      data: { roomId: room.id, rowLabel: 'A', seatNumber: 1 },
    });
    const showtime = await db.showtime.create({
      data: {
        roomId: room.id,
        movieId,
        startsAt: new Date('2030-01-01T10:00:00Z'),
        endsAt: new Date('2030-01-01T12:00:00Z'),
      },
    });
    return { room, seat, showtime };
  }
});

function expectRoom(body: unknown, fields: object) {
  expect(body).toMatchObject({
    data: { ...fields, id: expect.any(String) as string },
  });
  return (body as { data: { id: string } }).data;
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}
