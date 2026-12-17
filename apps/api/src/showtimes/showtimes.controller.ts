import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { CatalogueCache } from '../catalogue-cache/catalogue-cache.service';
import {
  AcceptRequestInput,
  IdParamsDto,
  PaginationQueryDto,
} from '../common/request-validation';
import { UserRole } from '../generated/prisma/enums';
import { CreateShowtimeDto, UpdateShowtimeDto } from './showtime.dto';
import { ShowtimesService } from './showtimes.service';

@Controller('admin/showtimes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class ShowtimesController {
  constructor(
    private readonly showtimes: ShowtimesService,
    private readonly cache: CatalogueCache,
  ) {}

  @Get()
  @AcceptRequestInput('query')
  list(@Query() query: PaginationQueryDto) {
    return this.showtimes.list(query);
  }

  @Post()
  @AcceptRequestInput('body')
  create(@Body() input: CreateShowtimeDto) {
    return this.cache.afterWrite(this.showtimes.create(input));
  }

  @Patch(':id')
  @AcceptRequestInput('body')
  update(@Param() { id }: IdParamsDto, @Body() input: UpdateShowtimeDto) {
    return this.cache.afterWrite(this.showtimes.update(id, input));
  }

  @Post(':id/cancel')
  cancel(@Param() { id }: IdParamsDto) {
    return this.cache.afterWrite(this.showtimes.cancel(id));
  }
}
