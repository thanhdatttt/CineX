import { UnauthorizedException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import Redis from 'ioredis';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AUTH_SETTINGS } from '../src/auth/auth.settings';
import { AuthService } from '../src/auth/auth.service';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { CinemasService } from '../src/cinemas/cinemas.service';
import { configureHttp } from '../src/common/configure-http';
import { PrismaService } from '../src/database/prisma.service';
import { MoviesService } from '../src/movies/movies.service';
import { RateLimitService } from '../src/rate-limit/rate-limit.service';
import { ReservationsService } from '../src/reservations/reservations.service';

const redisUrl = process.env.CINEX_RATE_LIMIT_TEST_REDIS_URL;
const redisSuite = redisUrl ? describe : describe.skip;
const id = '63b316d3-b197-44ed-a149-caac26a23cc4';
const login = jest.fn(({ password }: { password: string }) => {
  if (password === 'wrong') throw new UnauthorizedException();
  return { accessToken: 'test-only' };
});
const reserve = jest.fn(() => ({ data: {} }));
const apps: NestExpressApplication[] = [];
const listPublic = () => ({ data: [] });
const databaseProbe = jest.fn<Promise<unknown>, []>().mockResolvedValue([]);

async function createApp(secret: string) {
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService)
    .useValue({ $queryRaw: databaseProbe })
    .overrideProvider(AUTH_SETTINGS)
    .useValue({ jwtSecret: secret })
    .overrideProvider(AuthService)
    .useValue({ login })
    .overrideProvider(MoviesService)
    .useValue({ listPublic })
    .overrideProvider(CinemasService)
    .useValue({ listPublic })
    .overrideProvider(ReservationsService)
    .useValue({ create: reserve })
    .overrideGuard(JwtAuthGuard)
    .useValue({
      canActivate(context: ExecutionContext) {
        const req = context.switchToHttp().getRequest<Request>();
        if (!req.header('Authorization')) throw new UnauthorizedException();
        req.user = {
          id: req.header('Authorization')!,
          email: 'fixture@example.com',
          role: 'CUSTOMER',
        };
        return true;
      },
    })
    .compile();
  const app = module.createNestApplication<NestExpressApplication>({
    bodyParser: false,
  });
  apps.push(app);
  configureHttp(app);
  await app.init();
  if (process.env.REDIS_URL) {
    const limiter = app.get(RateLimitService);
    const sample = { ip: '192.0.2.254' } as Request;
    for (let attempt = 0; attempt < 40; attempt++) {
      if ((await limiter.consume('REGISTER', sample)) !== 'unavailable')
        return app;
      await wait(50);
    }
    throw new Error('Disposable Redis did not become ready.');
  }
  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  jest.restoreAllMocks();
  jest.clearAllMocks();
  databaseProbe.mockReset().mockResolvedValue([]);
});

it('continues public reads and rejects sensitive routes without Redis', async () => {
  jest.replaceProperty(process, 'env', {
    ...process.env,
    REDIS_URL: '',
    TRUSTED_PROXY_CIDRS: '',
  });
  const app = await createApp(randomUUID());
  const server = request(app.getHttpServer());
  await server.get('/health').expect(200);
  await server
    .get('/ready')
    .expect('Cache-Control', 'no-store')
    .expect(200, {
      status: 'ok',
      dependencies: { postgres: 'ok', redis: 'disabled' },
    });
  await server.get('/movies').expect(200);
  await server
    .post('/auth/login')
    .send({ email: 'fixture@example.com', password: 'wrong' })
    .expect('Retry-After', '2')
    .expect(503)
    .expect(({ body }) =>
      expect(body).toMatchObject({ error: { code: 'SERVICE_UNAVAILABLE' } }),
    );
  await server
    .post('/reservations')
    .set('Authorization', 'fixture')
    .set('Idempotency-Key', randomUUID())
    .send({ showtimeId: id, seatIds: [id] })
    .expect(503);
  await server
    .post('/webhooks/mock-payment')
    .set('Content-Type', 'application/json')
    .send('{}')
    .expect(503);
  expect(login).not.toHaveBeenCalled();
  expect(reserve).not.toHaveBeenCalled();
});

it('keeps liveness available and redacts PostgreSQL errors from readiness', async () => {
  jest.replaceProperty(process, 'env', { ...process.env, REDIS_URL: '' });
  databaseProbe.mockRejectedValue(new Error('driver-secret-marker'));
  const app = await createApp(randomUUID());
  const server = request(app.getHttpServer());
  await server.get('/ready').expect(503, {
    status: 'unavailable',
    dependencies: { postgres: 'unavailable', redis: 'disabled' },
  });
  await server.get('/health').expect(200, { status: 'ok' });
  expect(databaseProbe).toHaveBeenCalledTimes(1);
});

redisSuite('shared rate limits with disposable Redis', () => {
  beforeEach(() => {
    const url = new URL(redisUrl!);
    if (
      url.protocol !== 'redis:' ||
      !['127.0.0.1', 'localhost'].includes(url.hostname)
    ) {
      throw new Error('Use a disposable loopback Redis for rate-limit tests.');
    }
    jest.replaceProperty(process, 'env', {
      ...process.env,
      REDIS_URL: redisUrl,
      TRUSTED_PROXY_CIDRS: '',
      RATE_LIMIT_CATALOGUE: '3/60',
      RATE_LIMIT_REGISTER: '10/60',
      RATE_LIMIT_LOGIN: '30/60',
      RATE_LIMIT_LOGIN_FAILURES: '2/30',
      RATE_LIMIT_LOGIN_COOLDOWN_SECONDS: '1,2,3',
      RATE_LIMIT_RESERVATION_USER: '2/60,3/3600',
      RATE_LIMIT_RESERVATION_IP: '3/60,4/3600',
    });
  });

  it('reports Redis degradation and recovery independently of liveness', async () => {
    const app = await createApp(randomUUID());
    const server = request(app.getHttpServer());
    const healthy = {
      status: 'ok',
      dependencies: { postgres: 'ok', redis: 'ok' },
    };
    for (let attempt = 0; attempt < 40; attempt++) {
      const response = await server.get('/ready').expect(200);
      if ((response.body as { status: string }).status === 'ok') break;
      await wait(50);
    }
    await server.get('/ready').expect(200, healthy);
    jest
      .spyOn(Redis.prototype, 'ping')
      .mockRejectedValueOnce(new Error('redis-credential-marker'));
    await server.get('/ready').expect(200, {
      status: 'degraded',
      dependencies: { postgres: 'ok', redis: 'unavailable' },
    });
    await server.get('/ready').expect(200, healthy);
  });

  it('shares an atomic catalogue quota across two APIs and ignores untrusted forwarding', async () => {
    const secret = randomUUID();
    const instances = await Promise.all([createApp(secret), createApp(secret)]);
    const results = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        request(instances[index % 2].getHttpServer())
          .get(index % 2 ? '/movies' : '/cinemas')
          .set('X-Forwarded-For', '192.0.2.' + (index + 1)),
      ),
    );
    expect(results.filter(({ status }) => status === 200)).toHaveLength(3);
    const blocked = results.filter(({ status }) => status === 429);
    expect(blocked).toHaveLength(9);
    for (const { body, headers } of blocked) {
      expect(body).toMatchObject({ error: { code: 'RATE_LIMITED' } });
      expect(Number(headers['retry-after'])).toBeGreaterThan(0);
    }
  });

  it('uses the first untrusted proxy hop and enforces user and IP quotas independently', async () => {
    process.env.TRUSTED_PROXY_CIDRS = '127.0.0.1/32,::1/128';
    const app = await createApp(randomUUID());
    const hold = (user: string, ip: string) =>
      request(app.getHttpServer())
        .post('/reservations')
        .set('Authorization', user)
        .set('Idempotency-Key', randomUUID())
        .set('X-Forwarded-For', ip)
        .send({ showtimeId: id, seatIds: [id] });
    await hold('a', '198.51.100.1').expect(201);
    await hold('a', '198.51.100.2').expect(201);
    await hold('a', '198.51.100.3').expect(429);
    await hold('b', '192.0.2.11, 198.51.100.1').expect(201);
    await hold('c', '192.0.2.12, 198.51.100.1').expect(201);
    await hold('d', '192.0.2.13, 198.51.100.1').expect(429);
    await hold('d', '198.51.100.6').expect(201);
    expect(reserve).toHaveBeenCalledTimes(5);
  });

  it('normalizes login identity, escalates cooldown and resets it after success', async () => {
    const app = await createApp(randomUUID());
    const send = (email: string, password = 'wrong') =>
      request(app.getHttpServer())
        .post('/auth/login')
        .send({ email, password });
    const email = 'fixture@example.com';
    const failurePair = async () => {
      await send('  FIXTURE@Example.com ').expect(401);
      await send(email).expect(401);
    };
    await failurePair();
    await send(email).expect('Retry-After', '1').expect(429);
    await wait(1100);
    await failurePair();
    await send(email).expect('Retry-After', '2').expect(429);
    await wait(2100);
    await send(email, 'correct').expect(200);
    await failurePair();
    await send(email).expect('Retry-After', '1').expect(429);
    expect(login).toHaveBeenCalledTimes(7);
  }, 10_000);
});
