import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { readIdempotencyKey } from '../common/idempotency';
import {
  AcceptRequestInput,
  IdParamsDto,
  PaginationQueryDto,
} from '../common/request-validation';
import { UserRole } from '../generated/prisma/enums';
import { BookingsService } from './bookings.service';
import { CreateBookingDto } from './create-booking.dto';

@Controller('bookings')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CUSTOMER)
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post()
  @AcceptRequestInput('body')
  create(@Req() request: Request, @Body() { reservationId }: CreateBookingDto) {
    return this.bookings.create(
      request.user!.id,
      readIdempotencyKey(request),
      reservationId,
    );
  }

  @Get()
  @AcceptRequestInput('query')
  list(@Req() request: Request, @Query() query: PaginationQueryDto) {
    return this.bookings.list(request.user!.id, query);
  }

  @Get(':id')
  detail(@Req() request: Request, @Param() { id }: IdParamsDto) {
    return this.bookings.detail(request.user!.id, id);
  }
}
