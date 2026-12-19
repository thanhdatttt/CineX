import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogueCacheModule } from '../catalogue-cache/catalogue-cache.module';
import { DatabaseModule } from '../database/database.module';
import { CinemasController } from './cinemas.controller';
import { CinemaStaffController } from './cinema-staff.controller';
import { CinemasService } from './cinemas.service';

@Module({
  imports: [DatabaseModule, AuthModule, CatalogueCacheModule],
  controllers: [CinemasController, CinemaStaffController],
  providers: [CinemasService],
})
export class CinemasModule {}
