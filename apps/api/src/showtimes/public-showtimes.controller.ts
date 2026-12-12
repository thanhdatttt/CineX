import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { AcceptRequestInput, IdParamsDto } from '../common/request-validation';
import { PublicShowtimesQueryDto } from './showtime.dto';
import { ShowtimesService } from './showtimes.service';

@Controller()
export class PublicShowtimesController {
  constructor(private readonly showtimes: ShowtimesService) {}

  @Get('cinemas/:id/showtimes')
  @AcceptRequestInput('query')
  list(@Param() { id }: IdParamsDto, @Query() query: PublicShowtimesQueryDto) {
    return this.showtimes.listPublic(id, query);
  }

  @Get('showtimes/:id')
  detail(@Param() { id }: IdParamsDto) {
    return this.showtimes.getPublic(id);
  }

  @Get('showtimes/:id/seats')
  @Header('Cache-Control', 'no-store')
  seatMap(@Param() { id }: IdParamsDto) {
    return this.showtimes.getPublicSeatMap(id);
  }
}
