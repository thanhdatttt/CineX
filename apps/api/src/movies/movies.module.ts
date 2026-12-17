import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CatalogueCacheModule } from '../catalogue-cache/catalogue-cache.module';
import { DatabaseModule } from '../database/database.module';
import { TmdbModule } from '../integrations/tmdb/tmdb.module';
import { MoviesController } from './movies.controller';
import { MoviesService } from './movies.service';

@Module({
  imports: [DatabaseModule, AuthModule, TmdbModule, CatalogueCacheModule],
  controllers: [MoviesController],
  providers: [MoviesService],
})
export class MoviesModule {}
