import 'dotenv/config';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureHttp, loadTrustedProxies } from './common/configure-http';
import { AppModule } from './app.module';
import { loadConfig } from './config';
import { loadRateLimits } from './rate-limit/rate-limit.config';

async function bootstrap() {
  process.env.TZ ??= 'UTC';
  const logger = new ConsoleLogger('Bootstrap', { json: true });
  let port: number;
  let proxies: ReturnType<typeof loadTrustedProxies>;
  try {
    ({ port } = loadConfig());
    loadRateLimits();
    proxies = loadTrustedProxies(process.env.TRUSTED_PROXY_CIDRS);
  } catch (error) {
    // These validators use fixed messages and configuration names only.
    logger.error(
      error instanceof Error ? error.message : 'Invalid API configuration.',
    );
    process.exitCode = 1;
    return;
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
    abortOnError: false,
    logger: false,
  });
  try {
    configureHttp(app, proxies);
    await app.init();
    app.enableShutdownHooks();
    await app.listen(port);
    app.useLogger(logger);
    logger.log({ event: 'api_started', port });
  } catch (error) {
    // Close clients and timers without logging raw dependency errors.
    await app.close().catch(() => {});
    throw error;
  }
}

bootstrap().catch(() => {
  new ConsoleLogger('Bootstrap', { json: true }).error(
    'API startup failed. Check database connectivity, proxy configuration and port availability.',
  );
  process.exitCode = 1;
});
