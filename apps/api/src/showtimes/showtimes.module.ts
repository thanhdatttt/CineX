import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogueCacheModule } from '../catalogue-cache/catalogue-cache.module';
import { PublicShowtimesController } from './public-showtimes.controller';
import { ShowtimesController } from './showtimes.controller';
import { ShowtimesService } from './showtimes.service';

@Module({
  imports: [AuthModule, CatalogueCacheModule],
  controllers: [ShowtimesController, PublicShowtimesController],
  providers: [ShowtimesService],
  exports: [ShowtimesService],
})
export class ShowtimesModule {}
