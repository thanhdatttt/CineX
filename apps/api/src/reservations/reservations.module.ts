import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ShowtimesModule } from '../showtimes/showtimes.module';
import { ReservationsController } from './reservations.controller';
import { ReservationsService } from './reservations.service';

@Module({
  imports: [AuthModule, ShowtimesModule],
  controllers: [ReservationsController],
  providers: [ReservationsService],
})
export class ReservationsModule {}
