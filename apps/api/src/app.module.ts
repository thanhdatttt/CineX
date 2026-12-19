import { Module, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ApiExceptionFilter } from './common/api-exception.filter';
import { startOperationalMetrics } from './common/operational-metrics';
import {
  RequestInputInterceptor,
  RequestValidationPipe,
} from './common/request-validation';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { MoviesModule } from './movies/movies.module';
import { CinemasModule } from './cinemas/cinemas.module';
import { RoomsModule } from './rooms/rooms.module';
import { ShowtimesModule } from './showtimes/showtimes.module';
import { ReservationsModule } from './reservations/reservations.module';
import { BookingsModule } from './bookings/bookings.module';
import { VouchersModule } from './vouchers/vouchers.module';
import { PaymentsModule } from './payments/payments.module';
import { WebhooksModule } from './webhooks/webhooks.module';
import { TicketsModule } from './tickets/tickets.module';
import { RateLimitInterceptor } from './rate-limit/rate-limit.interceptor';
import { RateLimitService } from './rate-limit/rate-limit.service';
import { ReadinessService } from './health/readiness.service';

@Module({
  imports: [
    DatabaseModule,
    AuthModule,
    UsersModule,
    MoviesModule,
    CinemasModule,
    RoomsModule,
    ShowtimesModule,
    ReservationsModule,
    BookingsModule,
    VouchersModule,
    PaymentsModule,
    WebhooksModule,
    TicketsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    ReadinessService,
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: RequestInputInterceptor },
    RateLimitService,
    { provide: APP_INTERCEPTOR, useClass: RateLimitInterceptor },
    { provide: APP_PIPE, useClass: RequestValidationPipe },
  ],
})
export class AppModule implements OnModuleInit, OnApplicationShutdown {
  private stopMetrics?: () => void;

  onModuleInit() {
    this.stopMetrics = startOperationalMetrics('api');
  }

  onApplicationShutdown() {
    this.stopMetrics?.();
  }
}
