import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { CatalogueCache } from '../catalogue-cache/catalogue-cache.service';
import { AcceptRequestInput, IdParamsDto } from '../common/request-validation';
import { PublicShowtimesQueryDto } from './showtime.dto';
import { ShowtimesService } from './showtimes.service';

@Controller()
export class PublicShowtimesController {
  constructor(
    private readonly showtimes: ShowtimesService,
    private readonly cache: CatalogueCache,
  ) {}

  @Get('cinemas/:id/showtimes')
  @AcceptRequestInput('query')
  list(@Param() { id }: IdParamsDto, @Query() query: PublicShowtimesQueryDto) {
    return this.cache.read(
      ['showtimes', id, query.date, query.page, query.limit],
      () => this.showtimes.listPublic(id, query),
      ({ data }) => (data[0] ? showtimeStart(data[0]) : Infinity),
    );
  }

  @Get('showtimes/:id')
  detail(@Param() { id }: IdParamsDto) {
    return this.cache.read(
      ['showtime', id],
      () => this.showtimes.getPublic(id),
      ({ data }) => showtimeStart(data),
    );
  }

  @Get('showtimes/:id/seats')
  @Header('Cache-Control', 'no-store')
  seatMap(@Param() { id }: IdParamsDto) {
    return this.showtimes.getPublicSeatMap(id);
  }
}

function showtimeStart(showtime: { startsAt: Date | string }) {
  return new Date(showtime.startsAt).getTime();
}
