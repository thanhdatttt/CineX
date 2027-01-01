import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AcceptRequestInput, IdParamsDto } from '../common/request-validation';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CatalogueCache } from '../catalogue-cache/catalogue-cache.service';
import { PublicationStatus, UserRole } from '../generated/prisma/enums';
import {
  ImportTmdbMovieDto,
  TmdbMovieParamsDto,
  SearchTmdbMoviesQueryDto,
} from '../integrations/tmdb/tmdb.dto';
import {
  CreateMovieDto,
  ListAdminMoviesQueryDto,
  ListMoviesQueryDto,
  UpdateMovieDto,
} from './movie.dto';
import { MoviesService } from './movies.service';
import { RateLimit } from '../rate-limit/rate-limit.interceptor';

@Controller()
export class MoviesController {
  constructor(
    private readonly movies: MoviesService,
    private readonly cache: CatalogueCache,
  ) {}

  @Get('movies')
  @RateLimit('CATALOGUE')
  @AcceptRequestInput('query')
  list(@Query() query: ListMoviesQueryDto) {
    if (query.q) return this.movies.listPublic(query);
    return this.cache.read(
      ['movies', query.filter, query.page ?? 1, query.limit ?? 20],
      () => this.movies.listPublic(query),
    );
  }

  @Get('movies/:id')
  @RateLimit('CATALOGUE')
  get(@Param() { id }: IdParamsDto) {
    return this.cache.read(['movie', id], () => this.movies.getPublic(id));
  }

  @Get('admin/movies')
  @AcceptRequestInput('query')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Header('Cache-Control', 'no-store')
  listAdmin(@Query() query: ListAdminMoviesQueryDto) {
    return this.movies.listAdmin(query);
  }

  @Get('admin/movies/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Header('Cache-Control', 'no-store')
  getAdmin(@Param() { id }: IdParamsDto) {
    return this.movies.getAdmin(id);
  }

  @Get('admin/tmdb/movies')
  @AcceptRequestInput('query')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  searchTmdb(@Query() query: SearchTmdbMoviesQueryDto) {
    return this.movies.searchTmdb(query);
  }

  @Get('admin/tmdb/movies/:tmdbId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  getTmdbCandidate(@Param() { tmdbId }: TmdbMovieParamsDto) {
    return this.movies.getTmdbCandidate(tmdbId);
  }

  @Post('admin/movies/import-tmdb')
  @AcceptRequestInput('body')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  importTmdb(@Body() input: ImportTmdbMovieDto) {
    return this.cache.afterWrite(this.movies.importTmdbMovie(input));
  }

  @Post('admin/movies')
  @AcceptRequestInput('body')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  create(@Body() input: CreateMovieDto) {
    return this.cache.afterWrite(this.movies.create(input));
  }

  @Patch('admin/movies/:id')
  @AcceptRequestInput('body')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  update(@Param() { id }: IdParamsDto, @Body() input: UpdateMovieDto) {
    return this.cache.afterWrite(this.movies.update(id, input));
  }

  @Post('admin/movies/:id/publish')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  publish(@Param() { id }: IdParamsDto) {
    return this.cache.afterWrite(
      this.movies.setStatus(id, PublicationStatus.PUBLISHED),
    );
  }

  @Post('admin/movies/:id/unpublish')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  unpublish(@Param() { id }: IdParamsDto) {
    return this.cache.afterWrite(
      this.movies.setStatus(id, PublicationStatus.DRAFT),
    );
  }

  @Post('admin/movies/:id/archive')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  archive(@Param() { id }: IdParamsDto) {
    return this.cache.afterWrite(
      this.movies.setStatus(id, PublicationStatus.ARCHIVED),
    );
  }
}
